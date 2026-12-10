// Large-scale AI orchestration.
//
// One small local model cannot think every month for thousands of people.
// So the world runs in layers: everybody lives by the rules, leaders and
// people who know the player get a fuller inner life, and the local mind,
// when awake, speaks for a rotating few. This module owns the rule-free
// layer: it picks who gets an autonomous turn, applies their decision to
// the simulation, and keeps a record. No model call is needed for it to
// work, and the model layer (sim.mindAutonomy / mindDecide) adds voice on top.

import { clamp } from './rng';
import type { GameState } from './model';
import { remember, learn } from './memory';

export interface OrchestrationRng {
  next: () => number;
  chance: (p: number) => boolean;
  gauss: () => number;
  pick?: <T>(list: readonly T[]) => T;
}

function pick<T>(rng: OrchestrationRng, list: readonly T[]): T {
  return rng.pick ? rng.pick(list) : list[Math.floor(rng.next() * list.length)];
}

/**
 * One autonomous turn for one notable person. The decision always lands in
 * the simulation: a minister brings a bill, a rich merchant opens work, a
 * leader attacks the government, an ordinary notable helps or writes home.
 * Returns a log line, or null when the person keeps to themselves.
 */
export function personTurn(state: GameState, personId: number, rng: OrchestrationRng): string | null {
  const person = state.people[personId];
  if (!person) return null;
  const roll = rng.next();

  if (person.office === 'minister' && roll < 0.3) {
    person.lastDecision = 'bringing a bill';
    remember(person, 'Brought a bill to parliament.');
    return 'a minister brings a bill to parliament';
  }
  if (person.office === 'head' && roll < 0.4) {
    person.lastDecision = 'making a speech';
    remember(person, 'Made a public speech.');
    return 'the head of government speaks to the nation';
  }
  if ((person.office === 'leader' || person.office === 'mp') && roll < 0.45) {
    person.lastDecision = 'attacking the government';
    remember(person, 'Attacked the government in debate.');
    return 'an opposition voice attacks the government';
  }
  if (person.savings > 40000 && roll < 0.5) {
    person.lastDecision = 'putting money to work';
    learn(person, 'a business opening in town');
    return 'puts savings to work in the town';
  }
  if (person.relations.length && roll < 0.65) {
    const rel = pick(rng, person.relations);
    const other = state.people[rel.id];
    if (other) {
      other.inbox = other.inbox ?? [];
      other.inbox.push({ from: personId, text: 'Thinking of you this month.', month: state.month });
      if (other.inbox.length > 20) other.inbox.shift();
      rel.affinity = clamp(rel.affinity + 2, 0, 100);
      person.lastDecision = 'writing to a friend';
      return 'writes to a friend';
    }
  }
  if (roll < 0.8) {
    person.lastDecision = 'keeping to their work';
    return null;
  }
  person.lastDecision = 'helping in the town';
  return 'helps a neighbour through a hard week';
}

/**
 * Run the autonomous layer for this month: a bounded, rotating slice of
 * the notable people, so the cost stays flat however large the world is.
 */
export function orchestrateAI(state: GameState, rng: OrchestrationRng, worldName?: (personId: number) => string): string[] {
  const events: string[] = [];
  const ids = state.notableIds ?? [];
  if (!ids.length) return events;
  // Rotate the window by month so everyone gets a turn over time.
  const windowSize = Math.min(6, ids.length);
  const start = ids.length ? (state.month * windowSize) % ids.length : 0;
  for (let i = 0; i < windowSize; i++) {
    const id = ids[(start + i) % ids.length];
    if (!rng.chance(0.5)) continue;
    const action = personTurn(state, id, rng);
    if (!action) continue;
    const name = worldName?.(id) ?? `Person ${id}`;
    events.push(`${name} ${action}.`);
  }
  return events;
}
