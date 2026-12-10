import { describe, it, expect } from 'vitest';
import { stepDemographics } from '../src/game/demographics';

describe('demographics', () => {
  it('returns an array', () => {
    const state: any = {};
    const world: any = {};
    const res = stepDemographics(state, world, { next: () => 0.5, chance: () => false });
    expect(Array.isArray(res)).toBe(true);
  });
});
