// Large-scale AI orchestration: batch decisions for notable people.

import type { GameState } from './model';
import { mind } from './mind';

export function orchestrateAI(state: GameState, rng: { chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  if (!mind.ready) return events;
  const batch = state.notableIds.slice(0, 5);
  for (const id of batch) {
    if (rng.chance(0.1)) {
      events.push(`AI considers person ${id}.`);
    }
  }
  return events;
}
