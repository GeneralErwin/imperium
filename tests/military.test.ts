import { describe, it, expect } from 'vitest';
import { stepMilitary } from '../src/game/military';

describe('military', () => {
  it('steps military and returns events', () => {
    const state: any = { countries: [{ id: 0, army: 1000, militaryShare: 0.05, morale: 0.5, stability: 0.5, unemployment: 0.1 }] };
    const events = stepMilitary(state, { next: () => 0.5, gauss: () => 0 });
    expect(Array.isArray(events)).toBe(true);
    expect(state.countries[0].army).toBeGreaterThanOrEqual(1000);
  });
});
