import { describe, it, expect } from 'vitest';
import { orchestrateAI, personTurn } from '../src/game/orchestration';

describe('orchestration', () => {
  it('returns array', () => {
    const state: any = { notableIds: [1, 2, 3], month: 0, people: [] };
    const events = orchestrateAI(state, { chance: () => false, next: () => 0.5, gauss: () => 0 } as any);
    expect(Array.isArray(events)).toBe(true);
  });
  it('gives a minister, a minister turn and writes home', () => {
    const state: any = {
      month: 1,
      notableIds: [0],
      people: [
        { id: 0, office: 'minister', savings: 0, relations: [], objectives: [], memory: [], inbox: [], knowledge: [], lastDecision: '' },
        { id: 1, office: 'none', savings: 0, relations: [], inbox: [], lastDecision: '' }
      ]
    };
    const rng: any = { next: () => 0.1, chance: () => true, gauss: () => 0 };
    const action = personTurn(state, 0, rng);
    expect(action).toContain('bill');
    expect(state.people[0].memory.length).toBeGreaterThan(0);
  });
});
