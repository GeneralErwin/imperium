// People update themselves each month: income, wellbeing, stress, friendships
// and, for the notable ones, decisions that touch the wider world.

import type { World } from '../world/types';
import { occupationPay, type GameState, type LogKind, type PersonSim, type Relation } from './model';
import { createBill } from './politics';
import { clamp, type Rng } from './rng';

export interface SimEvent {
  kind: LogKind;
  text: string;
  countryId: number;
  important?: boolean;
}

export function relationOf(person: PersonSim, id: number): Relation | undefined {
  return person.relations.find((r) => r.id === id);
}

export function addRelation(person: PersonSim, id: number, kind: Relation['kind'], affinity: number): void {
  const existing = relationOf(person, id);
  if (existing) {
    existing.affinity = clamp(existing.affinity + 10, 0, 100);
    if (existing.affinity > 70 && existing.kind === 'acquaintance') existing.kind = 'friend';
    if (existing.affinity < 15) existing.kind = 'rival';
    return;
  }
  person.relations.push({ id, affinity, kind });
}

export function stepPeople(
  state: GameState,
  world: World,
  peopleByCountry: number[][],
  rng: Rng
): SimEvent[] {
  const events: SimEvent[] = [];
  const playerId = state.player.characterId;
  const notables = new Set(state.notableIds);

  for (const person of state.people) {
    if (person.id === playerId) continue;
    const character = world.characters[person.id];
    const country = state.countries[character.countryId];

    const target = occupationPay(character.occupation) * country.wages * (0.7 + person.skill / 180);
    person.income += (target - person.income) * 0.25;

    const living = Math.max(20, country.wages) * (country.prices / 100) * 0.55;
    person.savings += Math.max(0, person.income * 0.08 - living * 0.1);
    const comfort = clamp((person.income / Math.max(20, country.wages) - 0.8) * 0.5, -0.4, 0.4);
    person.wellbeing += ((0.55 + comfort - country.unrest * 0.25) * 100 - person.wellbeing) * 0.04;
    person.stress +=
      ((0.22 + country.unrest * 0.3 + country.unemployment * 0.5) * 100 - person.stress) * 0.03;
    person.wellbeing = clamp(person.wellbeing, 2, 99);
    person.stress = clamp(person.stress, 0, 99);

    if (notables.has(person.id) && rng.chance(0.06)) {
      const event = decide(state, world, person, character.countryId, peopleByCountry, rng);
      if (event) events.push(event);
    }
  }

  events.push(...stepRelationships(state, rng));
  events.push(...circleNews(state, world, rng));
  return events;
}

function decide(
  state: GameState,
  world: World,
  person: PersonSim,
  countryId: number,
  peopleByCountry: number[][],
  rng: Rng
): SimEvent | null {
  const character = world.characters[person.id];
  const country = state.countries[countryId];
  const name = character.name;
  const roll = rng.next();

  const changed = (key: string): boolean => {
    if (person.lastDecision === key) return false;
    person.lastDecision = key;
    return true;
  };

  if (person.office === 'head') {
    if (country.unrest > 0.4 && person.caution < 0.65 && roll < 0.5 && changed('crackdown')) {
      country.unrest = clamp(country.unrest - 0.025, 0, 1);
      country.legitimacy = clamp(country.legitimacy - 0.02, 0.02, 0.99);
      return { kind: 'nation', text: `${name} sends the police against the protests.`, countryId };
    }
    if (person.ambition > 0.55 && roll < 0.8 && changed('invest')) {
      country.growthBase = clamp(country.growthBase + 0.0008, -0.02, 0.06);
      return { kind: 'nation', text: `${name} announces a public investment programme.`, countryId };
    }
    return null;
  }

  if (person.office === 'minister' && person.ambition > 0.5 && roll < 0.4 && changed('bill')) {
    const partyId = person.partyId >= 0 ? person.partyId : country.ruling;
    const party = state.parties[partyId];
    const active = state.bills.filter((b) => b.countryId === countryId).length;
    if (party && active < 3) {
      const bill = createBill(state, country, party, rng);
      if (bill) {
        return {
          kind: 'nation',
          text: `${name}, a minister, brings the ${bill.name} to parliament.`,
          countryId
        };
      }
    }
  }

  if (
    (person.office === 'leader' || person.office === 'mp') &&
    person.ambition > 0.5 &&
    roll < 0.6 &&
    changed('attack')
  ) {
    const rival = state.parties[country.ruling];
    if (rival) rival.support = clamp(rival.support - 0.0015, 0.005, 0.96);
    return { kind: 'nation', text: `${name} attacks the government in a floor debate.`, countryId };
  }

  if (person.econ > 35 && person.savings > 60000 && person.ambition > 0.55 && changed('workshop')) {
    country.growthBase = clamp(country.growthBase + 0.0006, -0.02, 0.06);
    return {
      kind: 'nation',
      text: `${name} opens a new workshop and hires local hands.`,
      countryId
    };
  }

  const pool = peopleByCountry[countryId] ?? [];
  if (pool.length > 1 && rng.chance(person.sociability * 0.5)) {
    const otherId = rng.pick(pool);
    if (otherId !== person.id) {
      addRelation(person, otherId, 'colleague', rng.int(25, 60));
      addRelation(state.people[otherId], person.id, 'colleague', rng.int(20, 55));
      if (rng.chance(0.12)) {
        return {
          kind: 'nation',
          text: `${name} and ${world.characters[otherId].name} are seen together often.`,
          countryId
        };
      }
    }
  }
  return null;
}

const CIRCLE_NEWS = [
  'gets a new post at the custom house',
  'marries into a merchant family',
  'falls ill with fever and recovers slowly',
  'is seen arguing with a creditor',
  'takes a room closer to the docks',
  'is praised in the newspaper',
  'loses a brother at sea',
  'buys a horse and thinks himself a gentleman',
  'is dismissed without notice',
  'opens a small shop with a cousin'
];

/** Small things happen to the people you know. They keep the world personal. */
function circleNews(state: GameState, world: World, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  const player = state.people[state.player.characterId];
  for (const relation of player.relations.slice(0, 12)) {
    if (!rng.chance(0.04)) continue;
    const character = world.characters[relation.id];
    if (!character) continue;
    events.push({
      kind: 'personal',
      text: `${character.name} ${rng.pick(CIRCLE_NEWS)}.`,
      countryId: character.countryId
    });
    relation.affinity = clamp(relation.affinity + rng.gauss() * 3, 0, 100);
  }
  return events;
}

function stepRelationships(state: GameState, rng: Rng): SimEvent[] {
  const player = state.people[state.player.characterId];

  for (const person of state.people) {
    if (person.relations.length === 0) continue;
    const drift = person.id === player.id ? 1 : 3;
    for (const relation of person.relations) {
      relation.affinity = clamp(relation.affinity + rng.gauss() * drift - 0.1, 0, 100);
      if (relation.affinity < 15) relation.kind = 'rival';
      else if (relation.affinity > 72 && relation.kind === 'acquaintance') relation.kind = 'friend';
    }
  }
  return [];
}

export function stepPlayer(state: GameState, world: World, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  const player = state.player;
  const character = world.characters[player.characterId];
  const country = state.countries[character.countryId];

  const officePay =
    player.office === 'head' ? 3 : player.office === 'minister' ? 2.2 : player.office === 'leader' ? 1.6 : player.office === 'mp' ? 1.4 : 1;
  const pay =
    occupationPay(character.occupation) *
    country.wages *
    (0.75 + player.skill / 200) *
    (1 + player.reputation / 400) *
    (1 + (player.wageBonus ?? 0)) *
    officePay;
  player.monthly = Math.max(60, Math.round(pay));
  const living = Math.round(country.wages * 0.55 * (country.prices / 100));
  player.money += player.monthly - living;

  // Money tied up in firms lives in state.businesses; player.business is a
  // plain pointer kept for old saves and the money cell in the life panel.
  if (player.business > 0) {
    const mine = (state.businesses ?? []).filter((b) => b.ownerId === player.characterId);
    // Legacy book money (no firm record yet) still pays out a little.
    const legacy = player.business - mine.reduce((sum, b) => sum + b.capital, 0);
    if (legacy > 50) {
      player.money += Math.round(legacy * (0.004 + country.growth / 24 + rng.gauss() * 0.003));
    }
  }

  const stressTarget = clamp(
    22 + country.unrest * 45 + country.unemployment * 30 + (player.money < 400 ? 20 : 0) + (player.office !== 'none' ? 8 : 0),
    5,
    95
  );
  player.stress += (stressTarget - player.stress) * 0.15;
  const wellbeingTarget = clamp(
    68 - player.stress * 0.5 + (player.money > 3000 ? 8 : 0) - country.unrest * 20,
    5,
    95
  );
  player.wellbeing += (wellbeingTarget - player.wellbeing) * 0.12;
  player.reputation = clamp(player.reputation - 0.15, 0, 100);

  if (player.money < 0) {
    player.money = 0;
    player.stress = clamp(player.stress + 9, 0, 99);
    player.wellbeing = clamp(player.wellbeing - 6, 0, 99);
    events.push({
      kind: 'personal',
      text: 'Money runs out before the month ends. You sell what you can.',
      countryId: character.countryId
    });
  }

  if (state.month % 12 === 0) player.age++;

  return events;
}

export function syncFriends(state: GameState, world: World): void {
  const playerPerson = state.people[state.player.characterId];
  const ids = new Set<number>();
  for (const relation of playerPerson.relations) {
    if (relation.kind === 'friend' || relation.kind === 'family') ids.add(relation.id);
  }
  state.friendIds = [...ids];
  for (const character of world.characters) character.friend = ids.has(character.id);
}


