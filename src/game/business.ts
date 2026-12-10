// Independent businesses: ownership, monthly production and simple AI.

import type { Business, GameState } from './model';

export function stepBusinesses(state: GameState, rng: { next: () => number; chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  const businesses = state.businesses ?? (state.businesses = []);
  for (const b of businesses) {
    const country = state.countries[b.countryId];
    if (!country) continue;
    const owner = state.people[b.ownerId];
    b.revenue = Math.max(0, b.capital * 0.02 + b.employees * country.wages * 0.5);
    const wages = b.employees * country.wages;
    const upkeep = b.capital * 0.005;
    b.profit = b.revenue - wages - upkeep;
    b.capital = Math.max(0, b.capital + b.profit);
    b.months++;
    if (owner) owner.savings += Math.max(0, b.profit * 0.5);
    if (b.profit < 0 && rng.chance(0.15)) {
      b.employees = Math.max(0, b.employees - 1);
      events.push(`${b.name} lays off a worker.`);
    } else if (b.profit > 0 && rng.chance(0.2)) {
      b.employees += 1;
      events.push(`${b.name} hires another hand.`);
    }
    if (b.capital < 100 && b.months > 6) {
      events.push(`${b.name} closes its doors.`);
    }
  }
  state.businesses = businesses.filter((b) => !(b.capital < 100 && b.months > 6));
  return events;
}

export function createBusiness(
  state: GameState,
  ownerId: number,
  name: string,
  sector: string,
  capital: number
): Business {
  const owner = state.people[ownerId];
  const countryId = owner ? 0 : 0;
  const business: Business = {
    id: state.nextBusinessId ?? 1,
    countryId,
    ownerId,
    name,
    sector,
    capital,
    employees: 1,
    revenue: 0,
    profit: 0,
    months: 0
  };
  state.nextBusinessId = (state.nextBusinessId ?? 1) + 1;
  state.businesses = [...(state.businesses ?? []), business];
  return business;
}

export function businessAI(state: GameState, rng: { next: () => number; chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  const people = state.people;
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (!p || p.savings < 5000 || (p.memory?.length ?? 0) < 0) continue;
    if (rng.chance(0.002)) {
      const name = `Workshop of ${i}`;
      createBusiness(state, i, name, 'craft', 1000);
      p.savings -= 1000;
      events.push(`A new business opens: ${name}.`);
    }
  }
  return events;
}
