// Markets and supply chains: simple supply and demand per country.

import type { CountrySim } from './model';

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

export interface SupplyGood {
  name: string;
  supply: number;
  demand: number;
  price: number;
}

export function stepSupplyChain(country: CountrySim, rng: { gauss: () => number }): SupplyGood[] {
  const goods: SupplyGood[] = [
    { name: 'grain', supply: 100 + rng.gauss() * 10, demand: 90 + rng.gauss() * 8, price: country.prices },
    { name: 'cloth', supply: 60 + rng.gauss() * 6, demand: 65 + rng.gauss() * 6, price: country.prices * 1.2 },
    { name: 'iron', supply: 40 + rng.gauss() * 5, demand: 45 + rng.gauss() * 5, price: country.prices * 1.5 }
  ];
  for (const g of goods) {
    const pressure = (g.demand - g.supply) / Math.max(1, g.supply);
    g.price = Math.max(1, g.price * (1 + pressure * 0.1 + rng.gauss() * 0.01));
  }
  return goods;
}
