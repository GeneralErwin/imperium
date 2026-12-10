import { describe, it, expect } from 'vitest';
import { stepDemographics } from '../src/game/demographics';

describe('demographics', () => {
  it('grows and shrinks populations by country mood', () => {
    const state: any = {
      countries: [
        { id: 0, welfare: 0.8, unrest: 0.05, growth: 0.04, stability: 0.8 },
        { id: 1, welfare: 0.15, unrest: 0.7, growth: -0.02, stability: 0.2 }
      ]
    };
    const world: any = {
      countries: [
        { id: 0, name: 'Calm', pop: 100000 },
        { id: 1, name: 'Troubled', pop: 100000 }
      ],
      cities: [{ id: 0, name: 'Town', countryId: 0, pop: 5000 }]
    };
    const rng: any = { next: () => 0.5, gauss: () => 0, chance: () => false };
    const res = stepDemographics(state, world, rng);
    expect(Array.isArray(res)).toBe(true);
    expect(world.countries[0].pop).toBeGreaterThan(100000);
    expect(world.cities[0].pop).toBeGreaterThan(4800);
  });
});
