// The simulation itself: one turn is one month. The world moves first, then the
// people in it, then your own household.

import type { World } from '../world/types';
import { stepArmy, stepEconomy, stepSociety } from './economy';
import { hasElections, monthLabel, type CountrySim, type GameState, type Office } from './model';
import { addRelation, stepPeople, stepPlayer, syncFriends, type SimEvent } from './people';
import {
  BILL_TEMPLATES,
  createBill,
  runElection,
  stepBills,
  stepMovements,
  stepParties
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
  onTerritoryChange: (() => void) | null = null;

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

    for (const country of s.countries) {
      stepEconomy(country, this.rng);
      stepSociety(country, this.rng);
      stepArmy(country, this.rng, warOf(s, country.id) !== null);
      for (const text of stepParties(s, country, this.rng)) this.log('nation', text, country.id);

      for (const text of stepBills(s, country, this.rng)) this.log('nation', text, country.id);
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

    syncFriends(s, this.world);
    if (s.month % 12 === 0) this.saveLocal();
    this.onTick?.();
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
      case 'business':
        return player.money >= 3000 ? { available: true, reason: '' } : { available: false, reason: 'Needs $3,000' };
      case 'invest':
        if (player.business <= 0) return { available: false, reason: 'You have no business' };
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
      case 'business':
        player.money -= 3000;
        player.business += 3000;
        message = 'You rent a workshop and register the firm.';
        break;
      case 'invest':
        player.money -= 500;
        player.business += 500;
        message = 'You put money back into the business.';
        break;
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
