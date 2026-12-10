import { describe, it, expect } from 'vitest';
import { stepSupplyChain } from '../src/game/market';

describe('supply chain', () => {
  it('returns goods with positive prices', () => {
    const country: any = { name: 'Testland', prices: 100, wages: 50, growth: 0.02, unemployment: 0.08, inflation: 0.02, unrest: 0.1 };
    stepSupplyChain(country, [country], { gauss: () => 0 });
    const goods = country.supplies;
    expect(Array.isArray(goods)).toBe(true);
    expect(goods.length).toBe(5);
    for (const g of goods) expect(g.price).toBeGreaterThan(0);
  });
});
