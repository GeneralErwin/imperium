// Autonomous individual activity: people act on their own objectives.
// Objectives are born from a person's nature, pursued, and sometimes done.
// Friends hear about it in their inbox. Trust and resentment drift slowly
// with how the person is treated.

import type { GameState } from './model';
import { clamp } from './rng';
import { remember } from './memory';

const OBJECTIVES = [
  'rise in the town',
  'join a party',
  'make a fortune',
  'protect their family',
  'see the country change',
  'keep their head down',
  'learn a trade',
  'help their neighbours'
] as const;

export function stepAutonomy(state: GameState, rng: { next: () => number; chance: (p: number) => boolean; gauss: () => number }): string[] {
  const events: string[] = [];
  for (const person of state.people) {
    person.objectives ??= [];
    person.inbox ??= [];
    // New goals grow from character when a person has none.
    if (!person.objectives.length && rng.chance(0.06)) {
      const goal =
        person.ambition > 0.65
          ? (rng.chance(0.5) ? 'rise in the town' : 'seek influence')
          : person.idealism > 0.6
            ? 'see the country change'
            : person.sociability > 0.65
              ? 'help their neighbours'
              : OBJECTIVES[Math.floor(rng.next() * OBJECTIVES.length)];
      if (!person.objectives.includes(goal)) person.objectives.push(goal);
      if (person.objectives.length > 4) person.objectives.shift();
      person.motivation = goal;
    }
    if (!person.objectives.length) continue;

    if (rng.chance(0.05)) {
      person.lastDecision = `pursuing ${person.objectives[0]}`;
      if (person.relations.length && rng.chance(0.3)) {
        const rel = person.relations[Math.floor(rng.next() * person.relations.length)];
        const target = state.people[rel.id];
        if (target) {
          target.inbox ??= [];
          target.inbox.push({ from: person.id, text: `I am working on: ${person.objectives[0]}.`, month: state.month });
          if (target.inbox.length > 20) target.inbox.shift();
          rel.affinity = clamp(rel.affinity + 1, 0, 100);
        }
      }
    }
    // An old goal can be finished: wellbeing rises, the goal is let go.
    if (rng.chance(0.008) && person.objectives.length) {
      const done = person.objectives.shift()!;
      person.wellbeing = clamp(person.wellbeing + 4, 0, 100);
      remember(person, `Achieved: ${done}.`);
      events.push(`Someone in town settles their goal: ${done}.`);
    }
    if (rng.chance(0.02)) {
      person.motivation = person.ambition > 0.6 ? 'seek influence' : 'live quietly';
    }
    person.trust = clamp((person.trust ?? 50) + rng.gauss() * 0.4, 0, 100);
    person.resentment = clamp((person.resentment ?? 0) + rng.gauss() * 0.25, 0, 100);
  }
  return events;
}
