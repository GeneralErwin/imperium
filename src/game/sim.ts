// The simulation itself: one turn is one month. The world moves first, then the
// people in it, then your own household.

import type { World } from '../world/types';
import { cityById } from '../world/data';
import { cleanLine, mind } from './mind';
import { meetingsFor, tierOf, workplacesFor } from './town';
import { stepArmy, stepEconomy, stepSociety } from './economy';
import { stepBusinesses, businessAI, createBusiness as makeBusiness } from './business';
import { stepDiplomacy, foreignPolicyAI } from './diplomacy';
import { recordHistory, publishNews, remember, addObjective } from './memory';
import { proposeAmendment, rewriteConstitution, validateConstitution, setLaw, stepLaws, lawEffects, constitutionEffects, institutionalAI } from './constitution';
import { signTreaty, recognize } from './diplomacy';
import { talkTo } from './conversation';
import { stepMarket, stepSupplyChain } from './market';
import { stepInstitutions } from './constitution';
import { stepOrganizations, ensureSocialOrgs, ensureInternationalOrgs, createInternationalOrg as makeOrg } from './organizations';
import { stepDemographics, socialMobility } from './demographics';
import { stepAutonomy } from './autonomy';
import { parseAction, splitActionText } from './actions';
import { setDoctrine, type Doctrine } from './military';
import { stepMilitary } from './military';
import { orchestrateAI } from './orchestration';
import { hasElections, monthLabel, type CountrySim, type GameState, type Office } from './model';
import { addRelation, stepPeople, stepPlayer, syncFriends, type SimEvent } from './people';
import {
  BILL_TEMPLATES,
  createBill,
  runElection,
  stepBills,
  stepMovements,
  stepParties,
  stepPartyLeadership
} from './politics';
import { clamp, Rng } from './rng';
import { applyTerritory, buyCession, declareWarOnMexico, stepScenario } from './scenario';
import { createState } from './setup';
import { stepWorld, warOf } from './worldsim';

export type ActionKind =
  | 'work'
  | 'study'
  | 'rest'
  | 'mingle'
  | 'partywork'
  | 'campaign'
  | 'stand'
  | 'bill'
  | 'business'
  | 'invest'
  | 'rally'
  | 'lead'
  | 'raise';

export interface ActionInfo {
  kind: ActionKind;
  label: string;
  hint: string;
  available: boolean;
  reason: string;
}

const ACTIONS: { kind: ActionKind; label: string; hint: string }[] = [
  { kind: 'work', label: 'Work hard', hint: 'More pay, more stress' },
  { kind: 'rest', label: 'Rest', hint: 'Calm the nerves' },
  { kind: 'study', label: 'Study', hint: 'Books and evening classes' },
  { kind: 'mingle', label: 'Meet people', hint: 'A new face in town' },
  { kind: 'partywork', label: 'Party work', hint: 'Build your standing' },
  { kind: 'campaign', label: 'Campaign', hint: 'Win votes for your party' },
  { kind: 'stand', label: 'Stand for parliament', hint: 'Needs an election soon' },
  { kind: 'bill', label: 'Propose a bill', hint: 'Needs a seat' },
  { kind: 'business', label: 'Start a business', hint: '$3,000 down' },
  { kind: 'invest', label: 'Invest', hint: '$500 into the firm' },
  { kind: 'rally', label: 'Speak at a rally', hint: 'Stirs the crowd' },
  { kind: 'lead', label: 'Lead the party', hint: 'Take the empty chair' },
  { kind: 'raise', label: 'Ask for a raise', hint: 'Wages, if they listen' }
];

const SAVE_KEY = 'imperium.save.v1';

function indexByCountry(world: World): number[][] {
  const list: number[][] = world.countries.map(() => []);
  for (const character of world.characters) {
    (list[character.countryId] ??= []).push(character.id);
  }
  return list;
}

export class Simulation {
  readonly world: World;
  state: GameState;
  private rng: Rng;
  private peopleByCountry: number[][];
  readonly startYear: number;
  onTick: (() => void) | null = null;
  onNews: (() => void) | null = null;
  onTerritoryChange: (() => void) | null = null;
  private mindBusy = false;

  constructor(world: World, seed?: number) {
    this.world = world;
    this.state = createState(world, seed);
    this.rng = new Rng((seed ?? this.state.seed) ^ 0x5bf03635);
    this.peopleByCountry = indexByCountry(world);
    this.startYear = world.scenario?.startYear ?? 2026;
  }

  get dateLabel(): string {
    return this.label();
  }

  label(month = this.state.month): string {
    return monthLabel(month, this.startYear);
  }

  playerCountry(): CountrySim {
    const character = this.world.characters[this.state.player.characterId];
    return this.state.countries[character.countryId];
  }

  playerParty() {
    const id = this.state.player.partyId;
    return id >= 0 ? this.state.parties[id] : null;
  }

  person(id: number) {
    return this.state.people[id];
  }

  /** Everyone you know, closest first. */
  relationsList(): {
    id: number;
    name: string;
    kind: string;
    affinity: number;
    occupation: string;
    office: Office;
  }[] {
    const s = this.state;
    const player = s.people[s.player.characterId];
    const list: {
      id: number;
      name: string;
      kind: string;
      affinity: number;
      occupation: string;
      office: Office;
    }[] = [];
    for (const relation of player.relations) {
      const character = this.world.characters[relation.id];
      if (!character) continue;
      list.push({
        id: relation.id,
        name: character.name,
        kind: relation.kind,
        affinity: Math.round(relation.affinity),
        occupation: character.occupation,
        office: s.people[relation.id]?.office ?? 'none'
      });
    }
    return list.sort((a, b) => b.affinity - a.affinity);
  }

  /** The people of your own town, richest first. */
  townFigures(): { id: number; name: string; occupation: string; office: Office; wealth: number }[] {
    const s = this.state;
    const home = this.world.characters[s.player.characterId];
    return this.world.characters
      .filter((c) => c.cityId === home.cityId && c.id !== home.id)
      .sort((a, b) => b.wealth - a.wealth)
      .slice(0, 8)
      .map((c) => ({
        id: c.id,
        name: c.name,
        occupation: c.occupation,
        office: s.people[c.id]?.office ?? 'none',
        wealth: c.wealth
      }));
  }

  /** What you pay each month to live where you live. */
  householdCost(): number {
    const country = this.playerCountry();
    return Math.max(1, Math.round(country.wages * 0.55 * (country.prices / 100)));
  }

  log(kind: 'personal' | 'nation' | 'world', text: string, countryId: number): void {
    this.state.log.push({ month: this.state.month, kind, text, countryId });
    if (this.state.log.length > 500) this.state.log.splice(0, this.state.log.length - 500);
  }

  // ------------------------------------------------------------ the month

  tick(): void {
    const s = this.state;
    s.month++;
    const home = this.playerCountry().id;
    // A queued plain-words step runs now that a new month has room for it.
    if ((s.actionQueue?.length ?? 0) > 0 && s.player.actionMonth !== s.month) {
      const next = s.actionQueue!.shift()!;
      const kind = parseAction(next);
      if (kind) { const r = this.doAction(kind); s.actionHistory = [...(s.actionHistory ?? []), `${this.label()}: ${next} -> ${r}`]; }
    }

    for (const country of s.countries) {
      // Institutions first, so a political law set this month is the law the
      // election below is held under, not last month's system.
      for (const text of stepInstitutions(country, this.world.countries[country.id ?? 0]?.name ?? 'A country')) this.log('nation', text, home);
      stepEconomy(country, this.rng);
      stepSociety(country, this.rng);
      stepArmy(country, this.rng, warOf(s, country.id) !== null);
      for (const text of stepParties(s, country, this.rng)) this.log('nation', text, country.id);

      for (const text of stepBills(s, country, this.rng)) this.log('nation', text, country.id);
      for (const text of stepPartyLeadership(s, country, this.rng)) this.log('nation', text, country.id);
      for (const text of stepMovements(s, country, this.peopleByCountry, this.rng)) {
        this.log('nation', text, country.id);
      }

      if (country.nextElection >= 0 && country.nextElection <= s.month && hasElections(country.regime)) {
        const text = runElection(s, country, this.rng);
        this.log('nation', text, country.id);
        if (country.id === home) this.playerElection(country);
      }
    }

    for (const event of stepWorld(s, this.world, this.rng)) {
      this.log(event.kind, event.text, event.countryId);
    }

    const scenarioEvents = stepScenario(s, this.world, this.rng);
    for (const event of scenarioEvents) {
      this.log(event.kind, event.text, event.countryId);
    }
    if (scenarioEvents.length) this.onTerritoryChange?.();

    for (const event of stepPeople(s, this.world, this.peopleByCountry, this.rng)) {
      if (event.countryId === home || s.majors.includes(event.countryId)) {
        this.log(event.kind, event.text, event.countryId);
      }
    }

    for (const event of stepPlayer(s, this.world, this.rng)) {
      this.log('personal', event.text, event.countryId);
    }

    const playerPerson = s.people[s.player.characterId];
    if (playerPerson.office === 'head' && s.player.office !== 'head') {
      s.player.office = 'head';
      this.log('personal', 'You are now head of government.', home);
    }

    for (const country of s.countries) {
      stepMarket(country, this.rng);
      const tradeLines = stepSupplyChain(country, s.countries, this.rng);
      for (const text of tradeLines) this.log('world', text, home);
    }
    const countryOf = (personId: number) => this.world.characters[personId]?.countryId ?? 0;
    for (const text of stepBusinesses(s, this.rng, countryOf)) this.log('world', text, home);
    ensureSocialOrgs(s, this.rng);
    ensureInternationalOrgs(s, this.rng);
    for (const text of stepOrganizations(s, this.rng)) this.log('world', text, home);
    // Written law and constitution push the numbers, a little each month.
    for (const c of s.countries) {
      for (const text of stepLaws(c, this.rng)) this.log('world', text, c.id);
      const law = lawEffects(c);
      c.growthBase = clamp(c.growthBase + law.growthNudge, -0.02, 0.06);
      const con = constitutionEffects(c);
      c.growthBase = clamp(c.growthBase + con.growthNudge, -0.02, 0.06);
      c.legitimacy = clamp((c.legitimacy ?? 0.5) + con.legitimacyNudge, 0.02, 0.99);
    }
    for (const text of institutionalAI(s.countries[home], this.world.countries[home].name)) this.log('nation', text, home);
    for (const text of stepDemographics(s, this.world, this.rng)) this.log('world', text, home);
    for (const text of socialMobility(s, this.world, this.rng)) this.log('world', text, home);
    for (const text of businessAI(s, this.rng, countryOf)) this.log('world', text, home);
    for (const text of stepDiplomacy(s, this.rng)) this.log('world', text, home);
    for (const text of stepMilitary(s, this.rng)) this.log('world', text, home);
    for (const text of orchestrateAI(s, this.rng, (id) => this.world.characters[id]?.name ?? `Person ${id}`)) this.log('world', text, home);
    for (const text of foreignPolicyAI(s, this.rng)) this.log('world', text, home);
    for (const text of stepAutonomy(s, this.rng)) this.log('personal', text, home);

    this.recordWorldNews(home);
    for (const c of s.countries) {
      c.publicOpinion = clamp((c.publicOpinion ?? c.legitimacy) + (c.legitimacy - (c.publicOpinion ?? c.legitimacy)) * 0.15 + this.rng.gauss() * 0.002, 0.02, 0.99);
    }

    syncFriends(s, this.world);
    if (s.month % 12 === 0) this.saveLocal();
    this.mindDecide();
    this.mindAutonomy();
    this.onTick?.();
  }

  /** History and news with real content: the month's wars, elections and laws. */
  private recordWorldNews(home: number): void {
    const s = this.state;
    const nameOf = (id: number) => this.world.countries[id]?.name ?? `Country ${id}`;
    const entries: { countryId: number; text: string }[] = [];
    for (const war of s.wars) entries.push({ countryId: war.a, text: `${nameOf(war.a)} is at war with ${nameOf(war.b)}.` });
    for (const c of s.countries) {
      if (c.lastElection === s.month) entries.push({ countryId: c.id, text: `${nameOf(c.id)} holds an election.` });
      if (c.unrest > 0.75) entries.push({ countryId: c.id, text: `Unrest grows in ${nameOf(c.id)}.` });
    }
    for (const [countryId, text] of (s.pendingActions ?? []).map((t) => [home, t] as const)) {
      entries.push({ countryId, text });
    }
    s.pendingActions = [];
    if (!entries.length) entries.push({ countryId: home, text: `Month ${s.month} passes quietly.` });
    for (const e of entries.slice(0, 12)) {
      recordHistory(s, { month: s.month, countryId: e.countryId, text: e.text });
      publishNews(s, { month: s.month, countryId: e.countryId, headline: e.text });
    }
  }

  private playerElection(country: CountrySim): void {
    const s = this.state;
    const player = s.player;
    const party = this.playerParty();
    if (!party) return;

    if (party.leaderId === player.characterId && s.parties[country.ruling].id === party.id) {
      player.office = 'head';
      player.officeSince = s.month;
      this.log('personal', `The ${party.name} forms the government. You are head of government.`, country.id);
      return;
    }

    if (!player.candidate) return;

    const chance = clamp(0.1 + party.support * 2.2 + player.reputation / 250 + player.campaign * 0.04, 0.05, 0.95);
    player.candidate = false;
    player.campaign = 0;

    if (this.rng.chance(chance)) {
      player.office = 'mp';
      player.officeSince = s.month;
      s.people[player.characterId].office = 'mp';
      this.log('personal', `You win a seat for the ${party.name}. You are now a member of parliament.`, country.id);
      if (country.ruling === party.id && player.reputation > 55 && this.rng.chance(0.4)) {
        player.office = 'minister';
        s.people[player.characterId].office = 'minister';
        this.log('personal', 'The prime minister gives you a post in the cabinet.', country.id);
      }
    } else {
      this.log('personal', `You lose the race. The ${party.name} sends another candidate.`, country.id);
    }
  }

  // ------------------------------------------------------------ the player

  actionInfo(): ActionInfo[] {
    return ACTIONS.map((action) => {
      const state = this.actionState(action.kind);
      return { ...action, available: state.available, reason: state.reason };
    });
  }

  actionState(kind: ActionKind): { available: boolean; reason: string } {
    const s = this.state;
    const player = s.player;
    const country = this.playerCountry();
    const party = this.playerParty();
    const monthsToElection = country.nextElection >= 0 ? country.nextElection - s.month : -1;

    if (player.actionMonth === s.month) return { available: false, reason: 'Already acted this month' };

    switch (kind) {
      case 'study':
        return player.money >= 60 ? { available: true, reason: '' } : { available: false, reason: 'Needs $60' };
      case 'mingle':
        return { available: true, reason: '' };
      case 'partywork':
      case 'campaign':
      case 'rally':
        return party ? { available: true, reason: '' } : { available: false, reason: 'Join a party first' };
      case 'stand':
        if (!party) return { available: false, reason: 'Join a party first' };
        if (player.reputation < 25) return { available: false, reason: 'Reputation 25 needed' };
        if (monthsToElection < 0 || monthsToElection > 24) {
          return { available: false, reason: 'No election within two years' };
        }
        if (player.candidate) return { available: false, reason: 'You are already standing' };
        return { available: true, reason: '' };
      case 'bill':
        return player.office === 'mp' || player.office === 'minister'
          ? { available: true, reason: '' }
          : { available: false, reason: 'Needs a seat in parliament' };
      case 'business': {
        const cost = 3000 + lawEffects(country).businessCost;
        return player.money >= cost ? { available: true, reason: '' } : { available: false, reason: `Needs $${Math.max(0, cost).toLocaleString('en-US')}` };
      }
      case 'invest':
        if (!(s.businesses ?? []).some((b) => b.ownerId === player.characterId)) return { available: false, reason: 'You have no business' };
        return player.money >= 500 ? { available: true, reason: '' } : { available: false, reason: 'Needs $500' };
      case 'lead': {
        if (!party) return { available: false, reason: 'Join a party first' };
        if (party.leaderId === player.characterId) return { available: false, reason: 'You lead the party' };
        if (party.leaderId >= 0 && player.reputation < 85) {
          return { available: false, reason: 'The leader will not step aside' };
        }
        return { available: true, reason: '' };
      }
      case 'raise': {
        if ((player.wageBonus ?? 0) >= 0.3) return { available: false, reason: 'You are paid well already' };
        if (player.reputation < 20) return { available: false, reason: 'Nobody will listen yet' };
        return { available: true, reason: '' };
      }
      default:
        return { available: true, reason: '' };
    }
  }

  doAction(kind: ActionKind): string {
    const check = this.actionState(kind);
    if (!check.available) return check.reason || 'You cannot do that now.';

    const s = this.state;
    const player = s.player;
    const character = this.world.characters[player.characterId];
    const country = s.countries[character.countryId];
    const party = this.playerParty();
    const city = cityById.get(character.cityId);
    let message = '';
    let logKind: 'personal' | 'nation' | 'world' = 'personal';

    switch (kind) {
      case 'work':
        player.money += Math.round(player.monthly * 0.2);
        player.skill = clamp(player.skill + 1.2, 0, 100);
        player.reputation = clamp(player.reputation + 0.8, 0, 100);
        player.stress = clamp(player.stress + 6, 0, 99);
        message = 'You put in long hours. The pay is a little better this month.';
        break;
      case 'study':
        player.money -= 60;
        player.skill = clamp(player.skill + 4, 0, 100);
        player.stress = clamp(player.stress - 2, 0, 99);
        message = 'You spend the month with books and evening classes.';
        break;
      case 'rest':
        player.money += Math.round(player.monthly * 0.5);
        player.stress = clamp(player.stress - 14, 0, 99);
        player.wellbeing = clamp(player.wellbeing + 7, 0, 100);
        message = 'You take the month slowly. Work can wait.';
        break;
      case 'mingle': {
        const others = this.world.characters.filter(
          (c) => c.cityId === character.cityId && c.id !== character.id
        );
        const target = others.length ? this.rng.pick(others) : null;
        if (target) {
          addRelation(s.people[player.characterId], target.id, 'acquaintance', 40 + this.rng.int(0, 25));
          addRelation(s.people[target.id], player.characterId, 'acquaintance', 35 + this.rng.int(0, 20));
          player.reputation = clamp(player.reputation + 1, 0, 100);
          player.stress = clamp(player.stress - 2, 0, 99);
          syncFriends(s, this.world);
          message = `You meet ${target.name}, ${target.occupation}.`;
        } else {
          message = 'The month passes without a new face.';
        }
        break;
      }
      case 'partywork':
        if (party) {
          player.reputation = clamp(player.reputation + 3, 0, 100);
          party.support = clamp(party.support + 0.0015, 0.003, 0.96);
          player.stress = clamp(player.stress + 3, 0, 99);
          message = `You spend evenings at ${party.name} headquarters.`;
        }
        break;
      case 'campaign':
        if (party) {
          player.campaign += 1;
          player.reputation = clamp(player.reputation + 2, 0, 100);
          party.support = clamp(party.support + 0.002, 0.003, 0.96);
          player.stress = clamp(player.stress + 4, 0, 99);
          message = `You campaign on doorsteps for the ${party.name}.`;
        }
        break;
      case 'stand':
        if (party) {
          player.candidate = true;
          message = `You will stand for the ${party.name} at the next election.`;
        }
        break;
      case 'bill':
        if (party) {
          const template = this.rng.pick(BILL_TEMPLATES);
          const bill = createBill(s, country, party, this.rng, template);
          if (bill) {
            this.log('nation', `The ${bill.name} reaches the floor of parliament.`, country.id);
            message = `You introduce the ${bill.name}.`;
            player.reputation = clamp(player.reputation + 2, 0, 100);
          }
        }
        break;
      case 'business': {
        const cost = Math.max(300, 3000 + lawEffects(country).businessCost);
        player.money -= cost;
        const firm = makeBusiness(s, player.characterId, city ? `${city.name} Workshop` : 'Your Workshop', 'craft', cost, character.countryId, character.cityId);
        firm.cityId = character.cityId;
        player.business += cost;
        message = `You rent a workshop in ${city?.name ?? 'town'} and register ${firm.name}. It becomes part of the town economy.`;
        break;
      }
      case 'invest': {
        player.money -= 500;
        const mine = (s.businesses ?? []).find((b) => b.ownerId === player.characterId);
        let message2 = 'You put money back into the business.';
        if (mine) { mine.capital += 500; player.business += 500; message2 = `You put $500 into ${mine.name}. The firm now runs on $${Math.round(mine.capital).toLocaleString('en-US')}.`; }
        message = message2;
        break;
      }
      case 'rally':
        if (party) {
          country.unrest = clamp(country.unrest + 0.02, 0, 1);
          party.support = clamp(party.support + 0.003, 0.003, 0.96);
          player.reputation = clamp(player.reputation + 2.5, 0, 100);
          player.stress = clamp(player.stress + 5, 0, 99);
          message = `You speak to a crowd of party supporters in ${this.world.countries[country.id].name}.`;
        }
        break;
      case 'raise': {
        const chance = clamp(0.15 + player.reputation / 160 + player.skill / 320, 0.08, 0.9);
        if (this.rng.chance(chance)) {
          player.wageBonus = clamp((player.wageBonus ?? 0) + 0.06, 0, 0.3);
          message = 'They agree to better wages. Your pay rises a little each month.';
        } else {
          player.stress = clamp(player.stress + 5, 0, 99);
          message = 'The answer is no. Your master says times are hard.';
        }
        break;
      }
      case 'lead':
        if (party) {
          party.leaderId = player.characterId;
          player.partyId = party.id;
          player.office = 'leader';
          player.officeSince = s.month;
          player.reputation = clamp(player.reputation + 5, 0, 100);
          message = `You take the chair of the ${party.name}.`;
        }
        break;
    }

    player.actionMonth = s.month;
    player.lastAction = kind;
    if (message) this.log(logKind, message, country.id);
    this.onTick?.();
    return message || 'Nothing comes of it.';
  }

  /** Your town, its workplaces and this month's meetings. */
  townInfo() {
    const character = this.world.characters[this.state.player.characterId];
    const city = cityById.get(character.cityId);
    if (!city) return null;
    const country = this.playerCountry();
    return {
      city,
      tier: tierOf(city.pop),
      workplaces: workplacesFor(city, country.wages),
      meetings: meetingsFor(city, this.state.month)
    };
  }

  /** Take a place at a workplace. The pay follows the job. */
  takeJob(workplaceId: string): string {
    const s = this.state;
    const player = s.player;
    const info = this.townInfo();
    if (!info) return 'You have no town to work in.';
    if (player.actionMonth === s.month) return 'You have already acted this month.';
    const job = info.workplaces.find((w) => w.id === workplaceId);
    if (!job) return 'That workplace has closed.';
    const character = this.world.characters[player.characterId];
    character.occupation = job.job;
    player.workplace = job.name;
    player.workplaceId = job.id;
    const base = Math.max(1, Math.round(s.countries[character.countryId].wages));
    player.wageBonus = clamp(job.wage / base - 1, -0.4, 0.4);
    player.actionMonth = s.month;
    player.lastAction = 'job';
    player.stress = clamp(player.stress + 2, 0, 99);
    this.log('personal', `You take a place at ${job.name} as a ${job.job}.`, character.countryId);
    this.onTick?.();
    return `You take a place at ${job.name}.`;
  }

  /** Attend a meeting in your town: new faces, a little standing. */
  attendMeeting(meetingId: string): string {
    const s = this.state;
    const player = s.player;
    const info = this.townInfo();
    if (!info) return 'There is no meeting here.';
    if (player.meetingMonth === s.month) return 'You have been to a meeting this month.';
    const meeting = info.meetings.find((m) => m.id === meetingId);
    if (!meeting) return 'That meeting was last week.';
    const character = this.world.characters[player.characterId];
    const neighbours = this.world.characters.filter(
      (c) => c.cityId === character.cityId && c.id !== character.id
    );
    const met: string[] = [];
    for (let i = 0; i < 2 && neighbours.length; i++) {
      const other = this.rng.pick(neighbours);
      if (met.includes(other.name)) continue;
      met.push(other.name);
      addRelation(s.people[player.characterId], other.id, 'acquaintance', 44);
      addRelation(s.people[other.id], player.characterId, 'acquaintance', 38);
    }
    player.meetingMonth = s.month;
    player.reputation = clamp(player.reputation + 1.5, 0, 100);
    player.stress = clamp(player.stress - 4, 0, 99);
    syncFriends(s, this.world);
    const text = `You go to the ${meeting.name.toLowerCase()} at ${meeting.place}${
      met.length ? ` and fall into talk with ${met.join(' and ')}` : ''
    }.`;
    this.log('personal', text, character.countryId);
    this.mindTalk(
      character.id,
      `You speak to a neighbour at the ${meeting.name.toLowerCase()}. ${meeting.about} Say one or two short sentences about the town.`,
      55
    );
    this.onTick?.();
    return text;
  }

  meetingDone(): boolean {
    return this.state.player.meetingMonth === this.state.month;
  }

  talkToPerson(id: number, text: string): void {
    void talkTo(this.state, id, text, this.world).then(() => this.onNews?.());
  }

  /** Move the player to another town of the same country when the roads allow it. Plain words: "move to Chicago". */
  moveTo(cityId: number): string {
    const s = this.state;
    const player = s.player;
    const character = this.world.characters[player.characterId];
    const city = cityById.get(cityId);
    if (!city) return 'There is no such town.';
    if (city.id === character.cityId) return 'You already live there.';
    if (city.countryId !== character.countryId) return 'The border is closed to a plain move. Naturalisation takes longer.';
    const cost = 120;
    if (player.money < cost) return 'A move needs $120 for the wagon and a room.';
    player.money -= cost;
    character.cityId = city.id;
    character.provinceId = city.provinceId;
    character.countryId = city.countryId;
    character.x = city.x;
    character.y = city.y;
    player.workplace = undefined;
    player.workplaceId = undefined;
    this.log('personal', `You move to ${city.name} and take a room near the market.`, city.countryId);
    this.onTerritoryChange?.();
    return `You move to ${city.name}.`;
  }

  signTreatySim(a: number, b: number, name: string): string {
    signTreaty(this.state, a, b, name);
    this.state.pendingActions = [...(this.state.pendingActions ?? []), `${this.world.countries[a]?.name} and ${this.world.countries[b]?.name} sign ${name}.`];
    return `${name} is signed.`;
  }

  setRecognitionSim(a: number, b: number, yes: boolean): string {
    recognize(this.state, a, b, yes);
    return yes ? 'Recognition is given.' : 'Recognition is withdrawn.';
  }

  proposeAmendment(countryId: number, text: string): string {
    const c = this.state.countries[countryId];
    if (!c) return 'No such country.';
    proposeAmendment(this.state, c, text);
    return `Amendment proposed in ${this.world.countries[countryId].name}.`;
  }

  conveneConvention(countryId: number): string {
    const c = this.state.countries[countryId];
    if (!c) return 'No such country.';
    (c.amendments ??= []).push('Constitutional convention convened.');
    c.legitimacy = Math.min(0.99, (c.legitimacy ?? 0.5) + 0.05);
    c.stability = clamp(c.stability + 0.03, 0.02, 0.99);
    this.state.pendingActions = [...(this.state.pendingActions ?? []), `A constitutional convention meets in ${this.world.countries[countryId].name}.`];
    this.log('nation', `A constitutional convention meets in ${this.world.countries[countryId].name}.`, countryId);
    return 'A constitutional convention is called.';
  }

  setLaw(countryId: number, area: string, text: string): string {
    const c = this.state.countries[countryId];
    if (!c) return 'No such country.';
    setLaw(c, area, text);
    this.log('nation', `A new ${area} law: ${text}`, countryId);
    return `The ${area} law changes.`;
  }

  rewriteConstitution(countryId: number, text: string): string {
    const c = this.state.countries[countryId];
    if (!c) return 'No such country.';
    if (!validateConstitution({ ...c, constitution: text })) return 'That text is not a workable constitution.';
    rewriteConstitution(c, text);
    c.legitimacy = clamp((c.legitimacy ?? 0.5) - 0.04, 0.02, 0.99);
    this.state.pendingActions = [...(this.state.pendingActions ?? []), `${this.world.countries[countryId].name} adopts a new constitution.`];
    this.log('nation', `${this.world.countries[countryId].name} adopts a new constitution.`, countryId);
    return 'The country has a new constitution.';
  }

  renameCountry(countryId: number, name: string): string {
    const def = this.world.countries[countryId];
    if (!def) return 'No such country.';
    def.name = name;
    this.onTerritoryChange?.();
    return `The country is now called ${name}.`;
  }

  setFlag(countryId: number, color: string): string {
    const def = this.world.countries[countryId];
    if (!def) return 'No such country.';
    def.color = color;
    this.onTerritoryChange?.();
    return 'The flag is changed.';
  }

  negotiate(a: number, b: number): string {
    const state = this.state;
    const before = (state.diplomatic ?? []).find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
    const cur = before?.opinion ?? 0;
    if (before) before.opinion = Math.min(100, cur + 10);
    else state.diplomatic = [...(state.diplomatic ?? []), { a, b, opinion: cur + 10, treaty: null, recognized: true }];
    return 'Negotiations improve relations.';
  }

  createInternationalOrg(name: string, members: number[], purpose: string): string {
    makeOrg(this.state, name, members, purpose);
    return `International organization ${name} created for ${purpose}.`;
  }

  runNaturalAction(text: string): string[] {
    const s = this.state;
    s.actionHistory = s.actionHistory ?? [];
    const parts = splitActionText(text);
    const results: string[] = [];
    for (const part of parts) {
      const kind = parseAction(part);
      if (!kind) {
        // World-changing asks get a world answer, not a shrug.
        const world = this.worldAction(part);
        results.push(world ?? `Could not understand: ${part}`);
        s.actionHistory.push(`${this.label()}: ${part} -> ${results[results.length - 1]}`);
        continue;
      }
      // One action a month is the rule; later steps wait in the queue.
      if (this.state.player.actionMonth === s.month) {
        (s.actionQueue ??= []).push(part);
        results.push(`Queued for next month: ${part}`);
        s.actionHistory.push(`${this.label()}: ${part} -> queued`);
        continue;
      }
      const r = this.doAction(kind);
      results.push(r);
      s.actionHistory.push(`${this.label()}: ${part} -> ${r}`);
    }
    if (s.actionHistory.length > 200) s.actionHistory.splice(0, s.actionHistory.length - 200);
    this.onTick?.();
    return results;
  }

  /** Plain words that change the country itself: name, flag, law, doctrine, treaty. */
  private worldAction(part: string): string | null {
    const home = this.playerCountry().id;
    const lower = part.toLowerCase();
    const rename = lower.match(/rename[^.]*?to\s+(.+)$/i) ?? lower.match(/call (?:it|the country)\s+(.+)$/i) ?? lower.match(/^(?:the country|our country) is now\s+(.+)$/i);
    if (rename) {
      const name = rename[1].trim().replace(/\.$/, '');
      if (name) return this.renameCountry(home, name);
    }
    const colour = lower.match(/(?:flag|colour|color)[^.]*?(#(?:[0-9a-f]{6})|red|blue|green|white|black|gold|purple)/i);
    if (colour) {
      const named: Record<string, string> = { red: '#a8443a', blue: '#4c6b8a', green: '#5d7a55', white: '#e8e2d2', black: '#3b3125', gold: '#c2a03f', purple: '#6d5a78' };
      const value = colour[1].startsWith('#') ? colour[1] : named[colour[1].toLowerCase()];
      if (value) return this.setFlag(home, value);
    }
    const biz = this.worldBusiness(part);
    if (biz) return biz;
    if (/convention/.test(lower)) return this.conveneConvention(home);
    if (/amend/.test(lower)) return this.proposeAmendment(home, part);
    const treaty = lower.match(/(?:sign|make) (?:a )?(?:treaty|pact|agreement)(?: with)?\s*(.*)$/i);
    if (treaty) {
      const other = this.state.majors.find((id) => id !== home);
      if (other !== undefined) return this.signTreatySim(home, other, part.slice(0, 60));
    }
    const law = lower.match(/new (civil|criminal|economic|political|citizenship|administrative) law\s*:?\s*(.*)$/i);
    if (law) return this.setLaw(home, law[1], law[2] || part);
    const doctrine = lower.match(/(defensive|offensive|mobile|attrition)/i);
    if (doctrine && /doctrine|army|military/.test(lower)) {
      const c = this.playerCountry();
      setDoctrine(c, doctrine[1].toLowerCase() as Doctrine);
      return `The army now follows a ${doctrine[1].toLowerCase()} doctrine.`;
    }
    if (/^move to\b|^relocate to\b/.test(lower)) {
      const cityName = part.replace(/^\s*(move|relocate)\s+to\s+/i, '').trim().replace(/\.$/, '');
      const city = [...cityById.values()].find((c) => c.name.toLowerCase() === cityName.toLowerCase());
      if (city) return this.moveTo(city.id);
      // A town we cannot place yet: tell the player plainly.
      return `I cannot find a town called ${cityName}.`;
    }
    return null;
  }

  createBusiness(name: string, sector: string, capital: number): string {
    const s = this.state;
    const player = s.player;
    const character = this.world.characters[player.characterId];
    const cost = capital + lawEffects(this.playerCountry()).businessCost;
    if (player.money < cost) return 'Not enough money.';
    player.money -= cost;
    const b = makeBusiness(s, player.characterId, name, sector, cost, character.countryId, character.cityId);
    b.cityId = character.cityId;
    player.business += cost;
    this.log('personal', `You start ${name} in ${cityById.get(character.cityId)?.name ?? 'town'}: ${sector}, $${Math.round(cost).toLocaleString('en-US')} in firm capital.`, character.countryId);
    this.onTick?.();
    return `You start ${name}.`;
  }

  /** Plain-words business asks: "start a bakery in Chicago" or "open a firm called Smith & Sons". */
  private worldBusiness(part: string): string | null {
    const lower = part.toLowerCase();
    if (!/(business|firm|company|bakery|foundry|mill|shop|factory|brewery|workshop|store)/.test(lower)) return null;
    const named = lower.match(/(?:called|named|call it)\s+([^,.;]+)/i) ?? lower.match(/establish (?:a|an|the)?\s*(?:\w+\s+){0,2}(?:in\s+\w+\s*)?.*?called\s+([^,.;]+)/i);
    const cityMatch = /in\s+([A-Z][A-Za-z ]{2,30})\s*$/.exec(part.trim());
    const sectorMatch = lower.match(/(bakery|foundry|mill|brewery|factory|workshop|store|shipping|trade|cloth)/);
    const sector = sectorMatch?.[1] ?? 'craft';
    const capital = 3000;
    const name = named ? named[1].trim().replace(/\.$/, '') : `${sector.replace(/^./, (c) => c.toUpperCase())} of ${this.world.characters[this.state.player.characterId].name.split(' ').pop() ?? 'yours'}`;
    const result = this.createBusiness(name, sector, capital);
    void cityMatch;
    return result === 'Not enough money.' ? 'A firm needs $3,000 in capital first.' : result;
  }

  private mindTalk(id: number, situation: string, maxTokens = 55): void {
    if (!mind.ready) return;
    const character = this.world.characters[id];
    if (!character) return;
    const person = this.state.people[id];
    const country = this.world.countries[character.countryId];
    const city = cityById.get(character.cityId);
    const system = `You are ${character.name}, ${character.age} years old, a ${character.occupation} in ${
      city?.name ?? 'a small town'
    }, ${country.name}, in ${this.label()}. You are ${
      person.ambition > 0.65 ? 'ambitious' : 'unhurried'
    } and ${person.sociability > 0.6 ? 'sociable' : 'reserved'}. Speak like a real person of that time, plainly, in one or two short sentences. No quotation marks. Never mention being an AI.`;
    void mind.ask(system, situation, maxTokens).then((raw) => {
      const line = cleanLine(raw, 160);
      if (!line) return;
      this.log('personal', `${character.name}: ${line}`, character.countryId);
      this.onNews?.();
    });
  }

  /** The head of your country sometimes thinks with the model instead of the rules. */
  private mindDecide(): void {
    if (!mind.ready || this.mindBusy || !this.rng.chance(0.55)) return;
    const country = this.playerCountry();
    const head = this.state.people[country.headId];
    const character = this.world.characters[country.headId];
    if (!head || !character || head.office !== 'head') return;
    this.mindBusy = true;
    const countryName = this.world.countries[country.id].name;
    const system = `You are ${character.name}, head of government of ${countryName} in ${this.label()}. Choose one action for this month: invest, crackdown, reform, or wait. Answer with one word only.`;
    const situation = `Stability ${Math.round(country.stability * 100)}, unrest ${Math.round(
      country.unrest * 100
    )}, treasury ${Math.round(country.treasury / 1e6)} million, unemployment ${Math.round(
      country.unemployment * 100
    )} percent. What do you do?`;
    void mind.ask(system, situation, 8).then((raw) => {
      this.mindBusy = false;
      const word = (raw ?? '').toLowerCase();
      const stillHead = this.state.people[country.headId]?.office === 'head';
      if (!stillHead) return;
      let text = '';
      if (word.includes('crack')) {
        country.unrest = clamp(country.unrest - 0.03, 0, 1);
        country.legitimacy = clamp(country.legitimacy - 0.02, 0.02, 0.99);
        text = `${character.name} orders the police into the streets.`;
      } else if (word.includes('reform')) {
        country.welfare = clamp(country.welfare + 0.01, 0, 0.4);
        country.unrest = clamp(country.unrest - 0.012, 0, 1);
        country.treasury -= country.gdp * 0.002;
        text = `${character.name} announces a modest reform and pays for it from the treasury.`;
      } else if (word.includes('invest')) {
        country.growthBase = clamp(country.growthBase + 0.0008, -0.02, 0.06);
        text = `${character.name} puts public money into roads and works.`;
      } else if (word.includes('wait')) {
        country.legitimacy = clamp(country.legitimacy - 0.004, 0.02, 0.99);
        text = `${character.name} lets the month pass without a move.`;
      }
      if (text) {
        this.log('nation', text, country.id);
        this.onNews?.();
      }
    });
  }

  /** Notable people sometimes think with the model about their next move. */
  private mindAutonomy(): void {
    if (!mind.ready || !this.rng.chance(0.25)) return;
    const s = this.state;
    const notable = s.notableIds[Math.floor(this.rng.next() * s.notableIds.length)];
    if (notable === undefined) return;
    const character = this.world.characters[notable];
    const person = s.people[notable];
    if (!character || !person) return;
    const system = `You are ${character.name}, a ${character.occupation}. Say one short sentence about what you will do this month.`;
    const situation = `Ambition ${Math.round(person.ambition * 100)}, wellbeing ${Math.round(person.wellbeing)}.`;
    void mind.ask(system, situation, 40).then((raw) => {
      const line = cleanLine(raw, 140);
      if (!line) return;
      person.lastDecision = line;
      this.log('nation', `${character.name}: ${line}`, character.countryId);
      this.onNews?.();
    });
  }

  /** Visit someone you know. A month goes by. */
  visitPerson(id: number): string {
    const s = this.state;
    const player = s.player;
    const character = this.world.characters[id];
    if (!character) return 'There is nobody there.';
    if (player.actionMonth === s.month) return 'You have already acted this month.';
    const person = s.people[player.characterId];
    addRelation(person, id, 'acquaintance', 50);
    const relation = person.relations.find((r) => r.id === id);
    if (relation) relation.affinity = clamp(relation.affinity + 9, 0, 100);
    const back = s.people[id];
    addRelation(back, player.characterId, 'acquaintance', 40);
    player.stress = clamp(player.stress - 6, 0, 99);
    player.wellbeing = clamp(player.wellbeing + 3, 0, 100);
    player.actionMonth = s.month;
    player.lastAction = 'visit';
    syncFriends(s, this.world);
    this.log('personal', `You spend an evening with ${character.name}.`, character.countryId);
    remember(s.people[player.characterId], `Visited ${character.name}.`);
    remember(s.people[id], `Visited by ${this.world.characters[player.characterId].name}.`);
    addObjective(s.people[player.characterId], 'strengthen ties');
    this.mindTalk(
      id,
      `A friend, ${this.world.characters[s.player.characterId].name}, visits you at your workplace. Tell them one small thing about your life just now.`
    );
    this.onTick?.();
    return `You spend an evening with ${character.name}.`;
  }

  /** Help someone with money or time. */
  helpPerson(id: number): string {
    const s = this.state;
    const player = s.player;
    const character = this.world.characters[id];
    const cost = this.world.scenario ? 8 : 120;
    if (!character) return 'There is nobody there.';
    if (player.actionMonth === s.month) return 'You have already acted this month.';
    if (player.money < cost) return 'You cannot spare the money.';
    player.money -= cost;
    const person = s.people[player.characterId];
    addRelation(person, id, 'acquaintance', 55);
    const relation = person.relations.find((r) => r.id === id);
    if (relation) relation.affinity = clamp(relation.affinity + 14, 0, 100);
    addRelation(s.people[id], player.characterId, 'acquaintance', 55);
    player.reputation = clamp(player.reputation + 1.5, 0, 100);
    player.actionMonth = s.month;
    player.lastAction = 'help';
    syncFriends(s, this.world);
    this.log('personal', `You help ${character.name} through a hard month.`, character.countryId);
    this.mindTalk(
      id,
      `A friend, ${this.world.characters[s.player.characterId].name}, helps you through a hard month. Thank them in one or two short sentences and say what the help means to you.`
    );
    this.onTick?.();
    return `You help ${character.name} through a hard month.`;
  }

  /** A congressman can send the offer or declare war. */
  declareWar(): string {
    const s = this.state;
    const player = s.player;
    if (!this.world.scenario) return 'There is no war to declare.';
    const result = declareWarOnMexico(s, this.world, this.rng);
    if (result.ok) {
      player.actionMonth = s.month;
      this.log('world', result.text, this.playerCountry().id);
    }
    this.onTick?.();
    return result.text;
  }

  /** Send a specific price for the Mexican lands. One offer a month. */
  sendOffer(amount: number): string {
    const s = this.state;
    const player = s.player;
    if (!this.world.scenario) return 'There is nobody to offer money to.';
    if (player.office === 'none') return 'Only a member of Congress can send the offer.';
    if (player.actionMonth === s.month) return 'You have already acted this month.';
    const result = buyCession(s, this.world, this.rng, amount);
    player.actionMonth = s.month;
    player.lastAction = 'offer';
    this.log(result.ok ? 'world' : 'nation', result.text, this.playerCountry().id);
    if (result.ok) this.onTerritoryChange?.();
    this.onTick?.();
    return result.text;
  }

  joinParty(partyId: number): string {
    const s = this.state;
    const player = s.player;
    if (player.partyId >= 0) return 'You are already in a party.';
    if (!lawEffects(this.playerCountry()).canJoinParties && this.rng.chance(0.85)) return 'The political law closes its doors: parties are not open to join.';
    const party = s.parties[partyId];
    if (!party) return 'That party does not exist.';
    player.partyId = partyId;
    s.people[player.characterId].partyId = partyId;
    party.support = clamp(party.support + 0.0005, 0.003, 0.96);
    player.reputation = clamp(player.reputation + 1, 0, 100);
    this.log('personal', `You join the ${party.name}.`, party.countryId);
    this.onTick?.();
    return `You join the ${party.name}.`;
  }

  // ------------------------------------------------------------ saving

  saveLocal(): boolean {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
      return true;
    } catch {
      return false;
    }
  }

  hasSave(): boolean {
    try {
      return Boolean(localStorage.getItem(SAVE_KEY));
    } catch {
      return false;
    }
  }

  loadLocal(): boolean {
    try {
      const text = localStorage.getItem(SAVE_KEY);
      if (!text) return false;
      return this.loadJson(text);
    } catch {
      return false;
    }
  }

  loadJson(text: string): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return false;
    }
    const state = parsed as GameState;
    if (!state || state.version !== 2 || !Array.isArray(state.countries) || !Array.isArray(state.people)) {
      return false;
    }
    this.state = state;
    this.rng = new Rng(state.seed ^ 0x5bf03635 ^ state.month * 7919);
    applyTerritory(state, this.world);
    syncFriends(this.state, this.world);
    this.onTerritoryChange?.();
    this.onTick?.();
    return true;
  }

  loadFile(): Promise<boolean> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json,.json';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return resolve(false);
        resolve(this.loadJson(await file.text()));
      });
      input.click();
    });
  }

  exportFile(): void {
    const blob = new Blob([JSON.stringify(this.state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `imperium-${this.state.month}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  countries(): CountrySim[] {
    return this.state.countries;
  }

  officeLabel(office: Office): string {
    if (office === 'head') return 'Head of government';
    if (office === 'minister') return 'Minister';
    if (office === 'leader') return 'Party leader';
    if (office === 'mp') return 'MP';
    return 'Private citizen';
  }

  events(countryId: number): SimEvent[] {
    return this.state.log
      .filter((e) => e.countryId === countryId)
      .slice(-40)
      .reverse()
      .map((e) => ({ kind: e.kind, text: e.text, countryId: e.countryId }));
  }
}
