// The market: prices that move with supply and demand, and a supply
// chain that links goods together. A good needs other goods to be made,
// and a country short of something it cannot make will buy the surplus
// from a country that has it, which is how trade becomes real.

import type { CountrySim } from './model';

export interface MarketResult {
  price: number;
  inflation: number;
}

export function stepMarket(country: CountrySim, rng: { gauss: () => number }): MarketResult {
  country.inflation = clamp(country.inflation * 0.8 + rng.gauss() * 0.0002 + (country.unrest > 0.4 ? 0.0008 : 0), 0, 0.3);
  country.prices = clamp(country.prices * (1 + country.inflation * 0.04), 20, 2000);
  country.growth = clamp(
    country.growth * 0.7 + rng.gauss() * 0.0004 + (country.inflation < 0.02 ? 0.0004 : country.inflation > 0.08 ? -0.0008 : 0),
    -0.04,
    0.04
  );
  return { price: country.prices, inflation: country.inflation };
}

const GOOD_BASE: Array<[string, string[]]> = [
  ['grain', []],
  ['cloth', ['grain']],
  ['timber', []],
  ['coal', ['timber']],
  ['iron', ['coal', 'timber']]
];

/** Monthly production, chained inputs and trade between countries. */
export function stepSupplyChain(
  country: CountrySim,
  countries: CountrySim[],
  rng: { gauss: () => number }
): string[] {
  const events: string[] = [];
  const goods = (country.supplies ??= []);
  if (!goods.length) {
    for (const [name, inputs] of GOOD_BASE) {
      goods.push({ name, supply: 100, demand: 100, price: 10, inputs, imports: 0 });
    }
  }
  const inputCost = new Map<string, number>();
  for (const good of goods) {
    good.imports = 0;
    const produced = clamp(100 + rng.gauss() * 12, 20, 200);
    const starved = (good.inputs ?? []).some((inputName) => {
      const input = goods.find((g) => g.name === inputName);
      return !input || input.supply < input.demand * 0.7;
    });
    good.supply = starved ? produced * 0.4 : produced;
    good.demand = clamp(good.demand * 0.9 + 10 + rng.gauss() * 6, 20, 200);
    let cost = 0;
    for (const inputName of good.inputs ?? []) {
      const input = goods.find((g) => g.name === inputName);
      if (input) cost += input.price * 0.3;
    }
    inputCost.set(good.name, cost);
  }
  // Trade: a short country buys surplus from the cheapest seller with stock.
  for (const good of goods) {
    let shortBy = good.demand - good.supply;
    if (shortBy <= 0) continue;
    const sellers = countries
      .filter((c) => c !== country)
      .map((c) => ({ country: c, good: c.supplies?.find((g) => g.name === good.name) }))
      .filter((x) => x.good && x.good.supply > x.good.demand + 10)
      .sort((a, b) => (a.good?.price ?? 99) - (b.good?.price ?? 99));
    const taken = Math.min(shortBy, sellers.reduce((s, x) => s + ((x.good?.supply ?? 0) - (x.good?.demand ?? 0)), 0));
    if (taken <= 0) continue;
    let left = taken;
    for (const seller of sellers) {
      if (left <= 0) break;
      const surplus = (seller.good?.supply ?? 0) - (seller.good?.demand ?? 0);
      const bought = Math.min(left, Math.max(0, surplus));
      if (bought <= 0) continue;
      seller.good!.supply -= bought;
      good.imports = (good.imports ?? 0) + bought;
      good.supply += bought;
      const sellerCountry = seller.country;
      sellerCountry.treasury = clamp((sellerCountry.treasury ?? 0) + bought * (seller.good?.price ?? 10) * 0.02, -1e6, 1e7);
      left -= bought;
    }
    if ((good.imports ?? 0) > 0) {
      events.push(`Country ${country.id} buys ${Math.round(good.imports ?? 0)} ${good.name} from abroad to cover its shortage.`);
    }
    shortBy = good.demand - good.supply;
  }
  let shortagePressure = 0;
  for (const good of goods) {
    const ratio = good.demand / Math.max(1, good.supply);
    const baseCost = 10 + (inputCost.get(good.name) ?? 0);
    good.price = clamp(baseCost * (0.7 + ratio * 0.5), 1, 500);
    shortagePressure += Math.max(0, ratio - 1);
  }
  const pressure = clamp(shortagePressure * 0.6, 0, 5);
  country.inflation = clamp(country.inflation + pressure * 0.3, 0, 30);
  if (pressure > 1) {
    country.unrest = clamp(country.unrest + pressure * 0.005, 0, 1);
  }
  return events;
}

export function supplyShortages(country: CountrySim): string[] {
  return (country.supplies ?? [])
    .filter((g) => g.supply < g.demand)
    .map((g) => `${g.name} short by ${Math.round(g.demand - g.supply)} (imports ${Math.round(g.imports ?? 0)})`);
}

/** Firm sector sensitivity to each good, used by stepBusinesses. */
export const SECTOR_INPUTS: Record<string, string[]> = {
  bakery: ['grain'],
  farm: ['grain'],
  mill: ['grain', 'timber'],
  textile: ['cloth', 'grain'],
  clothes: ['cloth'],
  forge: ['iron', 'coal'],
  ironworks: ['iron', 'coal', 'timber'],
  mine: ['coal', 'timber'],
  lumber: ['timber'],
  workshop: ['timber', 'iron'],
  craft: ['timber', 'iron']
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
}
