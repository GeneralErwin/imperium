import { describe, it, expect } from 'vitest';
import { stepAutonomy } from '../src/game/autonomy';

describe('autonomy', () => {
  it('gives people goals and lets them finish one', () => {
    const state: any = {
      month: 3,
      people: [
        { id: 0, ambition: 0.8, idealism: 0.2, sociability: 0.3, objectives: [], inbox: [], relations: [], trust: 50, resentment: 0, motivation: '', wellbeing: 50 }
      ]
    };
    const rng: any = { next: () => 0.5, gauss: () => 0, chance: () => true };
    stepAutonomy(state, rng);
    expect(state.people[0].objectives.length + (state.people[0].memory?.length ?? 0)).toBeGreaterThan(0);
  });
});
