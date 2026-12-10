// Constitutional framework and amendments.

import type { CountrySim, GameState } from './model';

export function proposeAmendment(_state: GameState, country: CountrySim, text: string): void {
  country.amendments = country.amendments ?? [];
  country.amendments.push(text);
  if (country.amendments.length > 20) country.amendments.shift();
}

export function applyAmendment(country: CountrySim, text: string): void {
  country.constitution = (country.constitution ?? '') + ' ' + text;
  country.amendments = country.amendments ?? [];
  if (!country.amendments.includes(text)) country.amendments.push(text);
}

export function rewriteConstitution(country: CountrySim, newConstitution: string): void {
  country.constitution = newConstitution;
  country.amendments = country.amendments ?? [];
  country.amendments.push(`Rewritten: ${newConstitution.slice(0, 60)}`);
}

export const LAW_AREAS = ['civil', 'criminal', 'economic', 'political', 'citizenship', 'administrative'] as const;

export function validateConstitution(country: CountrySim): boolean {
  const c = (country.constitution ?? '').trim();
  if (c.length < 20) return false;
  // A workable text says who rules and how laws are made or disputes are settled.
  const says = /(rule|govern|parliament|congress|präsident|president|king|monarch|people|court|law|election|constitution)/i.test(c);
  return says && (country.legitimacy ?? 0.5) > 0.05;
}

/** Laws evolve: a country drifts toward its ruling party's taste each year. */
export function stepLaws(country: CountrySim, rng: { chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  country.laws ??= {};
  for (const area of LAW_AREAS) {
    if (!country.laws[area] && rng.chance(0.3)) {
      country.laws[area] = 'A basic law stands.';
    }
  }
  void rng;
  return events;
}

/** Institutional AI: the state watches its own health and says so. */
export function institutionalAI(country: CountrySim, countryName: string): string[] {
  const events: string[] = [];
  if ((country.legitimacy ?? 0.5) < 0.25) events.push(`Courts and ministries in ${countryName} warn the constitution is in peril.`);
  if ((country.stability ?? 0.5) < 0.3 && (country.unrest ?? 0) > 0.5) events.push(`Officials in ${countryName} fear the state cannot hold.`);
  return events;
}

export function setLaw(country: CountrySim, area: string, text: string): void {
  country.laws = country.laws ?? {};
  country.laws[area] = text;
}

export function getLaw(country: CountrySim, area: string): string {
  return country.laws?.[area] ?? 'No law on record.';
}
