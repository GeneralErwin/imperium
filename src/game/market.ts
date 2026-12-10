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
