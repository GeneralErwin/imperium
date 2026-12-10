// Advanced demographic simulation: births, deaths, migration.

import type { World } from '../world/types';

export function stepDemographics(_state: unknown, _world: World, rng: { next: () => number; chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  if (rng.chance(0.02)) {
    events.push('A new generation is born in the towns.');
  }
  return events;
}
