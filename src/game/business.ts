// Independent businesses: ownership, monthly production and simple AI.
// A world character's country comes from the world data, passed in by the
// caller through `countryOf` so this module needs no world import cycle.

import type { Business, GameState } from './model';
import { SECTOR_INPUTS } from './market';

export function stepBusinesses(
  state: GameState,
  rng: { next: () => number; chance: (p: number) => boolean },
  countryOf?: (personId: number) => number
): string[] {
  const events: string[] = [];
  const businesses = state.businesses ?? (state.businesses = []);
  for (const b of businesses) {
    const country = state.countries[b.countryId];
    // Keep the record honest if the owner moved or the country was guessed.
    if (countryOf) b.countryId = countryOf(b.ownerId);
    if (!country) continue;
    const owner = state.people[b.ownerId];
    // A hand makes more than his wage; capital adds a little output too.
    // Input costs follow the goods this sector needs; a shortage of any one
    // raises costs and can turn a profit into a loss for that month.
    const inputs = SECTOR_INPUTS[b.sector.toLowerCase()] ?? SECTOR_INPUTS['workshop'];
    let inputCost = 0;
    for (const goodName of inputs) {
      const good = (country.supplies ?? []).find((g) => g.name === goodName);
      if (good) inputCost += good.price * 10;
    }
    const shortage = (country.supplies ?? []).some(
      (g) => inputs.includes(g.name) && g.supply < g.demand * 0.7
    );
    b.revenue = Math.max(0, b.capital * 0.03 + b.employees * country.wages * 1.3);
    const wages = b.employees * country.wages;
    const upkeep = b.capital * 0.005 + inputCost;
    if (shortage) b.capital = Math.max(0, b.capital - Math.round(b.capital * 0.01));
    b.profit = b.revenue - wages - upkeep;
    b.capital = Math.max(0, b.capital + b.profit);
    b.months++;
    if (owner) owner.savings += Math.max(0, b.profit * 0.5);
    // The player's own firm pays the player's purse directly.
    if (state.player && b.ownerId === state.player.characterId) {
      state.player.money = Math.max(0, Math.round(state.player.money + b.profit * 0.5));
      state.player.business = Math.max(0, (state.player.business ?? 0) + Math.round(b.profit * 0.2));
    }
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
  capital: number,
  countryId?: number,
  cityId?: number
): Business {
  countryId ??= 0;
  const business: Business = {
    id: state.nextBusinessId ?? 1,
    countryId,
    cityId,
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

export function businessAI(
  state: GameState,
  rng: { next: () => number; chance: (p: number) => boolean },
  countryOf?: (personId: number) => number
): string[] {
  const events: string[] = [];
  const businesses = state.businesses ?? [];
  const owned = new Set(businesses.map((b) => b.ownerId));
  const sectors = ['craft', 'trade', 'food', 'ironwork', 'shipping', 'cloth'];
  for (let i = 0; i < state.people.length; i++) {
    const p = state.people[i];
    if (!p || p.savings < 5000 || owned.has(i)) continue;
    if (rng.chance(0.002)) {
      const name = `Workshop of ${i}`;
      const capital = 1000;
      createBusiness(state, i, name, sectors[Math.floor(rng.next() * sectors.length)], capital, countryOf?.(i) ?? 0);
      p.savings -= capital;
      owned.add(i);
      events.push(`A new business opens: ${name}.`);
    }
  }
  // Expansion: a profitable firm buys machines and hires.
  for (const b of businesses) {
    if (b.profit > b.capital * 0.05 && rng.chance(0.03)) {
      b.capital += Math.round(b.profit * 0.4);
      b.employees += 1;
      events.push(`${b.name} expands.`);
    }
  }
  // Competition: firms in the same sector and country squeeze each other.
  const bySector = new Map<string, Business[]>();
  for (const b of businesses) {
    const key = `${b.countryId}:${b.sector}`;
    const list = bySector.get(key) ?? [];
    list.push(b);
    bySector.set(key, list);
  }
  for (const list of bySector.values()) {
    if (list.length < 2) continue;
    const sortedFirms = [...list].sort((x, y) => y.profit - x.profit);
    const weakest = sortedFirms[sortedFirms.length - 1];
    if (weakest.profit < 0 && rng.chance(0.1)) {
      weakest.capital = Math.max(0, weakest.capital - Math.round(weakest.capital * 0.05));
      events.push(`${weakest.name} loses ground to rivals.`);
    }
  }
  return events;
}

export function investInBusiness(state: GameState, businessId: number, amount: number): string {
  const b = (state.businesses ?? []).find((x) => x.id === businessId);
  if (!b) return 'No such business.';
  b.capital += amount;
  return `${b.name} takes the investment.`;
}
