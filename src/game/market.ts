// Markets and supply chains: simple supply and demand per country.

import type { CountrySim, SupplyGood } from './model';

export interface MarketGood {
  name: string;
  price: number;
  supply: number;
  demand: number;
}

export function stepMarket(country: CountrySim, rng: { gauss: () => number }): void {
  const pressure = (country.unemployment - 0.1) * 0.5 + (country.inflation - 0.02) * 0.3;
  country.prices = Math.max(20, country.prices * (1 + pressure / 12 + rng.gauss() * 0.002));
  country.wages = Math.max(20, country.wages * (1 + (country.growth - country.inflation) / 12));
}

export function marketPrice(country: CountrySim, base: number): number {
  return base * (country.prices / 100);
}

const GOOD_BASE: { name: string; supply: number; demand: number; priceMul: number }[] = [
  { name: 'grain', supply: 100, demand: 92, priceMul: 1 },
  { name: 'cloth', supply: 62, demand: 66, priceMul: 1.2 },
  { name: 'iron', supply: 42, demand: 46, priceMul: 1.5 },
  { name: 'timber', supply: 55, demand: 50, priceMul: 0.9 },
  { name: 'coal', supply: 48, demand: 52, priceMul: 1.1 }
];

/**
 * Production and consumption. A shortage pushes prices up and drags down
 * living costs and unrest; a surplus does the reverse. The result is kept
 * on the country so the World tab and later months can see it.
 */
export function stepSupplyChain(country: CountrySim, rng: { gauss: () => number }): SupplyGood[] {
  const goods = (country.supplies ??= []);
  if (!goods.length) {
    for (const base of GOOD_BASE) {
      goods.push({ name: base.name, supply: base.supply, demand: base.demand, price: country.prices * base.priceMul });
    }
  }
  let worstShortage = 0;
  let worstSurplus = 0;
  for (const g of goods) {
    const base = GOOD_BASE.find((b) => b.name === g.name);
    if (!base) continue;
    // Supply follows the economy; demand follows mouths and jobs.
    const supplyTarget = base.supply * (1 + country.growth * 0.4 + rng.gauss() * 0.006);
    const demandTarget = base.demand * (1 + country.unemployment * 0.15 + rng.gauss() * 0.005);
    g.supply += (supplyTarget - g.supply) * 0.25;
    g.demand += (demandTarget - g.demand) * 0.25;
    const pressure = (g.demand - g.supply) / Math.max(1, g.supply);
    g.price = Math.max(1, g.price * (1 + pressure * 0.12 + rng.gauss() * 0.008));
    if (pressure > worstShortage) worstShortage = pressure;
    if (pressure < worstSurplus) worstSurplus = pressure;
  }
  // Shortages hurt. Surpluses help a little.
  if (worstShortage > 0.06) {
    country.inflation = Math.min(0.4, country.inflation + worstShortage * 0.01);
    country.unrest = Math.min(1, country.unrest + worstShortage * 0.02);
  } else if (worstSurplus < -0.08) {
    country.prices = Math.max(20, country.prices * (1 + worstSurplus * 0.01));
    country.unrest = Math.max(0, country.unrest + worstSurplus * 0.01);
  }
  return goods;
}
