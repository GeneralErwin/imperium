// Advanced military institutions: doctrines, command, recruitment, logistics.

import type { CountrySim, GameState } from './model';
import { clamp } from './rng';

export type Doctrine = 'defensive' | 'offensive' | 'mobile' | 'attrition';

export interface CommandStructure {
  countryId: number;
  doctrine: Doctrine;
  officers: number;
  readiness: number;
  logistics: number;
}

export function stepMilitary(state: GameState, rng: { next: () => number; gauss: () => number }): string[] {
  const events: string[] = [];
  for (const c of state.countries) {
    // recruitment
    const recruit = Math.round(c.army * 0.001 * (1 - c.unemployment));
    c.army += recruit;
    // logistics and readiness
    const funding = c.militaryShare;
    c.morale = clamp(c.morale + (funding - 0.05) * 0.1 + rng.gauss() * 0.002, 0.05, 0.99);
    if (rng.next() < 0.01) {
      events.push(`The army of country ${c.id} drills and rearms.`);
    }
  }
  return events;
}

export function setDoctrine(country: CountrySim, doctrine: Doctrine): void {
  // stored on country via a simple property bag
  (country as any).doctrine = doctrine;
}

export function commandReadiness(country: CountrySim): number {
  return clamp((country.morale + country.stability) / 2, 0, 1);
}
