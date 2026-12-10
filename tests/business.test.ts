import { describe, it, expect } from 'vitest';
import { createBusiness, stepBusinesses, businessAI } from '../src/game/business';

describe('business', () => {
  it('uses the owner country and makes profit', () => {
    const state: any = {
      countries: [{ id: 0, wages: 100 }, { id: 1, wages: 100 }, { id: 2, wages: 100 }],
      people: [{ savings: 0 }, { savings: 9000 }],
      businesses: [],
      nextBusinessId: 1
    };
    const rng: any = { next: () => 0.5, chance: () => false };
    const b = createBusiness(state, 1, 'Mill', 'food', 2000, 2);
    expect(b.countryId).toBe(2);
    const events = stepBusinesses(state, rng, () => 2);
    expect(Array.isArray(events)).toBe(true);
    expect(b.revenue).toBeGreaterThan(0);
    expect(state.businesses.length).toBe(1);
  });
  it('AI opens firms for people with savings', () => {
    const state: any = {
      countries: [{ id: 0, wages: 100 }],
      people: Array.from({ length: 10 }, () => ({ savings: 9000, memory: [] })),
      businesses: [],
      nextBusinessId: 1
    };
    const rng: any = { next: () => 0.5, chance: () => true };
    const events = businessAI(state, rng, () => 0);
    expect(events.length).toBeGreaterThan(0);
    expect(state.businesses.length).toBeGreaterThan(0);
  });
});
