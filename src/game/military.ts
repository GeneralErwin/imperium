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

const DOCTRINES: Doctrine[] = ['defensive', 'offensive', 'mobile', 'attrition'];

export function stepMilitary(state: GameState, rng: { next: () => number; gauss: () => number; chance?: (p: number) => boolean }): string[] {
  const events: string[] = [];
  for (const c of state.countries) {
    c.doctrine ??= DOCTRINES[Math.floor(rng.next() * DOCTRINES.length)];
    // Recruitment is cheap when jobs are scarce, dear when the shops are full.
    const recruit = Math.round(c.army * 0.0012 * (1 - c.unemployment * 0.6));
    c.army += recruit;
    // Logistics turn budget share into readiness; a starved army rots.
    const logisticsTarget = clamp(c.militaryShare * 8 - 0.25, 0.08, 0.98);
    c.logistics = clamp((c.logistics ?? logisticsTarget) + (logisticsTarget - (c.logistics ?? logisticsTarget)) * 0.12 + rng.gauss() * 0.002, 0.05, 1);
    const readinessTarget = clamp((c.morale * 0.55 + (c.logistics ?? 0.5) * 0.45) * (c.doctrine === 'defensive' ? 0.94 : 1.02), 0.05, 0.99);
    c.readiness = clamp((c.readiness ?? readinessTarget) + (readinessTarget - (c.readiness ?? readinessTarget)) * 0.15, 0.05, 0.99);
    // A well run army steadies the country; a hungry one grumbles.
    c.stability = clamp(c.stability + (c.readiness - 0.55) * 0.002, 0.02, 0.99);
    if (rng.next() < 0.008) {
      events.push(`The army of country ${c.id} drills under its ${c.doctrine} doctrine.`);
    } else if (c.militaryShare > 0.14 && rng.next() < 0.004) {
      events.push(`Generals in country ${c.id} press for a larger share of the budget.`);
    }
  }
  return events;
}

export function setDoctrine(country: CountrySim, doctrine: Doctrine): void {
  country.doctrine = doctrine;
}

export function commandReadiness(country: CountrySim): number {
  if (typeof country.readiness === 'number') return clamp(country.readiness, 0, 1);
  return clamp((country.morale + country.stability) / 2, 0, 1);
}

export function commandStructure(country: CountrySim): CommandStructure {
  return {
    countryId: country.id,
    doctrine: (country.doctrine as Doctrine) ?? 'defensive',
    officers: Math.round(country.army / 90),
    readiness: commandReadiness(country),
    logistics: country.logistics ?? 0.5
  };
}
