import { describe, it, expect } from 'vitest';
import { stepSupplyChain } from '../src/game/market';

describe('supply chain', () => {
  it('returns goods with positive prices', () => {
    const country: any = { prices: 100, wages: 50 };
    const goods = stepSupplyChain(country, { gauss: () => 0 });
    expect(Array.isArray(goods)).toBe(true);
    expect(goods.length).toBe(3);
    for (const g of goods) expect(g.price).toBeGreaterThan(0);
  });
});
