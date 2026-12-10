import { describe, it, expect } from 'vitest';
import { stepMilitary, commandReadiness, setDoctrine } from '../src/game/military';

describe('military', () => {
  it('steps military and returns events', () => {
    const state: any = { countries: [{ id: 0, army: 1000, militaryShare: 0.05, morale: 0.5, stability: 0.5, unemployment: 0.1 }] };
    const events = stepMilitary(state, { next: () => 0.5, gauss: () => 0 });
    expect(Array.isArray(events)).toBe(true);
    expect(state.countries[0].army).toBeGreaterThanOrEqual(1000);
    expect(state.countries[0].doctrine).toBeDefined();
    expect(state.countries[0].logistics).toBeDefined();
    expect(commandReadiness(state.countries[0])).toBeGreaterThanOrEqual(0);
    setDoctrine(state.countries[0], 'offensive');
    expect(state.countries[0].doctrine).toBe('offensive');
  });
});
