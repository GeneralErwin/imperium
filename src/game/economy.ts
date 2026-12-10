// Monthly economic and social step for one country. Everything here is cheap:
// a handful of numbers per country per month.

import type { CountrySim } from './model';
import { clamp, type Rng } from './rng';

export function stepEconomy(c: CountrySim, rng: Rng): void {
  const debtBurden = c.debt / Math.max(1, c.gdp);
  const growthTarget =
    c.growthBase +
    (c.stability - 0.5) * 0.035 +
    (c.welfare - 0.4) * 0.008 -
    Math.max(0, debtBurden - 0.7) * 0.025 -
    Math.max(0, c.inflation - 0.08) * 0.15;

  c.growth += (growthTarget - c.growth) * 0.18 + rng.gauss() * 0.002;
  c.growth = clamp(c.growth, -0.09, 0.1);
  c.gdp *= 1 + c.growth / 12;

  const shock = rng.chance(0.008) ? rng.gauss() * 0.04 : 0;
  const inflationTarget =
    0.012 +
    Math.max(0, c.growth - 0.02) * 0.6 +
    Math.max(0, debtBurden - 0.5) * 0.03 +
    shock;
  c.inflation += (inflationTarget - c.inflation) * 0.25;
  c.inflation = clamp(c.inflation, -0.03, 0.4);
  c.prices *= 1 + c.inflation / 12;

  const revenue = (c.gdp * c.taxRate) / 12;
  const interest = (c.debt * 0.045) / 12;
  const spend = (c.gdp * c.spendRate) / 12 + interest;
  c.treasury += revenue - spend;
  if (c.treasury < 0) {
    c.debt -= c.treasury;
    c.treasury = 0;
  } else if (c.treasury > c.gdp * 0.03) {
    const repay = Math.min(c.treasury - c.gdp * 0.02, c.debt);
    c.treasury -= repay;
    c.debt -= repay;
  }

  const natural = clamp(0.045 - c.growth * 0.25 + (c.gdp < 5e10 ? 0.015 : 0), 0.02, 0.22);
  c.unemployment += (natural - c.unemployment) * 0.06 + rng.gauss() * 0.0015;
  c.unemployment = clamp(c.unemployment, 0.008, 0.42);

  c.wages = Math.max(20, c.wages * (1 + (c.growth - c.inflation) / 12));
}

export function stepSociety(c: CountrySim, rng: Rng): void {
  const debtBurden = clamp(c.debt / Math.max(1, c.gdp), 0, 2);
  const grievance =
    (0.1 +
      c.unemployment * 0.75 +
      Math.max(0, c.inflation) * 0.7 +
      Math.max(0, debtBurden - 0.5) * 0.25 +
      (0.55 - c.welfare) * 0.3) *
    c.hardship;

  // A bad harvest, a price spike, a scandal. Grievance comes in bursts.
  if (rng.chance(0.015)) c.unrest = clamp(c.unrest + 0.05 + rng.next() * 0.1, 0, 1);

  const repression = c.regime === 'one-party' || c.regime === 'military' ? 0.012 : 0;
  c.unrest += (grievance * 0.55 - c.unrest) * 0.12 + rng.gauss() * 0.004 - repression;
  c.unrest = clamp(c.unrest, 0, 1);

  const legitimacyTarget =
    0.86 - c.unrest * 0.7 + (c.regime === 'monarchy' ? -0.02 : 0.02) + (c.growth > 0.03 ? 0.02 : -0.02);
  c.legitimacy += (legitimacyTarget - c.legitimacy) * 0.03;
  c.legitimacy = clamp(c.legitimacy, 0.02, 0.98);

  const stabilityTarget =
    1 - c.unrest * 0.75 - (1 - c.legitimacy) * 0.35 + (c.regime === 'military' ? 0.05 : 0);
  c.stability += (stabilityTarget - c.stability) * 0.2;
  c.stability = clamp(c.stability, 0.02, 0.99);
}

/** Army pay and equipment come out of the budget; a thin budget lowers morale. */
export function stepArmy(c: CountrySim, rng: Rng, atWar: boolean): void {
  const need = 0.035 + (c.gdp > 1e12 ? 0.01 : 0) + (atWar ? 0.02 : 0);
  const funding = c.militaryShare + (c.regime === 'military' ? 0.02 : 0);
  const moraleTarget = clamp(0.45 + (funding - need) * 6, 0.15, 0.95);
  c.morale += (moraleTarget - c.morale) * 0.08 + rng.gauss() * 0.004;
  c.morale = clamp(c.morale, 0.05, 0.99);
}

export function taxRevenue(c: CountrySim): number {
  return (c.gdp * c.taxRate) / 12;
}

export function spending(c: CountrySim): number {
  return (c.gdp * c.spendRate) / 12 + (c.debt * 0.045) / 12;
}

export function gdpPerHead(c: CountrySim, pop: number): number {
  return c.gdp / Math.max(1, pop);
}
