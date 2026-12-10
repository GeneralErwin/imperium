// The world stage: opinion between the great powers, treaties, and war.

import type { World } from '../world/types';
import type { GameState } from './model';
import type { SimEvent } from './people';
import { clamp, type Rng } from './rng';

export function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function relationBetween(state: GameState, a: number, b: number): number {
  return state.relations[pairKey(a, b)] ?? 0;
}

export function warOf(state: GameState, countryId: number) {
  return state.wars.find((w) => w.a === countryId || w.b === countryId) ?? null;
}

const CAUSES = [
  'a border dispute',
  'a broken trade deal',
  'a fight over shipping lanes',
  'an old grievance',
  'a disputed election in a border town'
];

export function startWar(state: GameState, world: World, a: number, b: number, rng: Rng, cause?: string): SimEvent {
  const war = {
    id: state.nextWarId++,
    a,
    b,
    months: 0,
    aMorale: state.countries[a].morale,
    bMorale: state.countries[b].morale,
    cause: cause ?? rng.pick(CAUSES),
    dead: 0
  };
  state.wars.push(war);
  state.countries[a].stability = clamp(state.countries[a].stability - 0.08, 0.02, 0.99);
  state.countries[b].stability = clamp(state.countries[b].stability - 0.08, 0.02, 0.99);
  return {
    kind: 'world',
    text: `${world.countries[a].name} declares war on ${world.countries[b].name} over ${war.cause}.`,
    countryId: a,
    important: true
  };
}

export function stepWorld(state: GameState, world: World, rng: Rng): SimEvent[] {
  const events: SimEvent[] = [];
  const majors = state.majors;

  // Incidents: a sunk fishing boat, an expelled diplomat, a border patrol that
  // shoots first. They push two powers apart.
  if (majors.length > 2 && rng.chance(0.07)) {
    const a = rng.pick(majors);
    const b = rng.pick(majors);
    if (a !== b) {
      const key = pairKey(a, b);
      state.relations[key] = clamp((state.relations[key] ?? 0) - (10 + rng.next() * 25), -100, 100);
    }
  }

  for (let i = 0; i < majors.length; i++) {
    for (let j = i + 1; j < majors.length; j++) {
      const a = majors[i];
      const b = majors[j];
      const key = pairKey(a, b);
      let value = state.relations[key] ?? 0;
      value += rng.gauss() * 1.4 - value * 0.012;
      value = clamp(value, -100, 100);
      state.relations[key] = value;

      const atWar = state.wars.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a));
      if (!atWar && value < -68 && warOf(state, a) === null && warOf(state, b) === null && rng.chance(0.01)) {
        events.push(startWar(state, world, a, b, rng));
        continue;
      }

      if (!atWar && value > 70 && !state.treaties.includes(key) && rng.chance(0.004)) {
        state.treaties.push(key);
        state.countries[a].growthBase = clamp(state.countries[a].growthBase + 0.0008, -0.02, 0.06);
        state.countries[b].growthBase = clamp(state.countries[b].growthBase + 0.0008, -0.02, 0.06);
        events.push({
          kind: 'world',
          text: `${world.countries[a].name} and ${world.countries[b].name} sign a trade agreement.`,
          countryId: a
        });
      }
    }
  }

  for (const war of [...state.wars]) {
    war.months++;
    const ca = state.countries[war.a];
    const cb = state.countries[war.b];
    const powerA = ca.army * ca.morale * (0.7 + Math.min(1, ca.gdp / 1e12) * 0.3);
    const powerB = cb.army * cb.morale * (0.7 + Math.min(1, cb.gdp / 1e12) * 0.3);
    const shareA = powerA / Math.max(1, powerA + powerB);

    const deadA = Math.round(ca.army * 0.0035 * (1 - shareA) * 2);
    const deadB = Math.round(cb.army * 0.0035 * shareA * 2);
    war.dead += deadA + deadB;
    ca.army = Math.max(1000, ca.army - deadA);
    cb.army = Math.max(1000, cb.army - deadB);

    war.aMorale = clamp(war.aMorale - (0.5 - shareA) * 0.08, 0.02, 1);
    war.bMorale = clamp(war.bMorale - (shareA - 0.5) * 0.08, 0.02, 1);
    ca.morale = war.aMorale;
    cb.morale = war.bMorale;

    ca.treasury -= ca.gdp * 0.006;
    cb.treasury -= cb.gdp * 0.006;
    ca.stability = clamp(ca.stability - 0.004, 0.02, 0.99);
    cb.stability = clamp(cb.stability - 0.004, 0.02, 0.99);
    ca.unrest = clamp(ca.unrest + 0.004, 0, 1);
    cb.unrest = clamp(cb.unrest + 0.004, 0, 1);

    if (war.months % 4 === 0) {
      const battle = war.months % 8 === 0 ? ca : cb;
      events.push({
        kind: 'world',
        text: `Heavy fighting on the ${world.countries[battle.id].name} front. ${war.dead.toLocaleString(
          'en-US'
        )} dead so far.`,
        countryId: battle.id
      });
    }

    const exhausted = war.aMorale < 0.25 || war.bMorale < 0.25 || war.months > 24;
    if (exhausted) {
      state.wars = state.wars.filter((w) => w.id !== war.id);
      const loser = war.aMorale < war.bMorale ? war.a : war.b;
      const winner = loser === war.a ? war.b : war.a;
      const lc = state.countries[loser];
      const wc = state.countries[winner];
      lc.legitimacy = clamp(lc.legitimacy - 0.08, 0.02, 0.99);
      lc.stability = clamp(lc.stability - 0.05, 0.02, 0.99);
      wc.legitimacy = clamp(wc.legitimacy + 0.04, 0.02, 0.99);
      state.relations[pairKey(war.a, war.b)] = -60;
      state.lastWar = { a: war.a, b: war.b, winner, loser, month: state.month };
      events.push({
        kind: 'world',
        text: `${world.countries[war.a].name} and ${world.countries[war.b].name} sign a ceasefire. ${
          world.countries[winner].name
        } comes out stronger. ${war.dead.toLocaleString('en-US')} dead in all.`,
        countryId: winner,
        important: true
      });
    }
  }

  return events;
}
