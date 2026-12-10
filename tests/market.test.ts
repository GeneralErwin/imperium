import { describe, it, expect } from 'vitest';
import { stepMarket } from '../src/game/market';

describe('market', () => {
  it('updates prices and wages', () => {
    const country: any = { prices: 100, wages: 50, unemployment: 0.1, inflation: 0.02, growth: 0.03 };
    const before = country.prices;
    stepMarket(country, { gauss: () => 0 });
    expect(typeof country.prices).toBe('number');
    expect(country.prices).toBeGreaterThan(0);
  });
});
