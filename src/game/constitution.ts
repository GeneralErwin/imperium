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

export function validateConstitution(country: CountrySim): boolean {
  const c = country.constitution ?? '';
  return c.length > 10 && (country.legitimacy ?? 0) > 0.1;
}

export function setLaw(country: CountrySim, area: string, text: string): void {
  country.laws = country.laws ?? {};
  country.laws[area] = text;
}

export function getLaw(country: CountrySim, area: string): string {
  return country.laws?.[area] ?? 'No law on record.';
}
