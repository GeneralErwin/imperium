// Autonomous individual activity: people act on their own objectives.

import type { GameState } from './model';
import { clamp } from './rng';

export function stepAutonomy(state: GameState, rng: { next: () => number; chance: (p: number) => boolean; gauss: () => number }): string[] {
  const events: string[] = [];
  for (const person of state.people) {
    if (!person.objectives || person.objectives.length === 0) continue;
    if (rng.chance(0.05)) {
      person.lastDecision = `pursuing ${person.objectives[0]}`;
      // communicate with a friend
      if (person.relations.length && rng.chance(0.3)) {
        const rel = person.relations[Math.floor(rng.next() * person.relations.length)];
        const target = state.people[rel.id];
        if (target) {
          target.inbox = target.inbox ?? [];
          target.inbox.push({ from: person.id, text: 'Hello.', month: state.month });
          if (target.inbox.length > 20) target.inbox.shift();
        }
      }
    }
    // motivation drift
    if (rng.chance(0.02)) {
      person.motivation = person.ambition > 0.6 ? 'seek influence' : 'live quietly';
    }
    person.trust = clamp((person.trust ?? 50) + rng.gauss() * 0.5, 0, 100);
    person.resentment = clamp((person.resentment ?? 0) + rng.gauss() * 0.3, 0, 100);
  }
  return events;
}
