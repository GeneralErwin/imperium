import { describe, it, expect } from 'vitest';
import { orchestrateAI } from '../src/game/orchestration';

describe('orchestration', () => {
  it('returns array', () => {
    const state: any = { notableIds: [1, 2, 3] };
    const events = orchestrateAI(state, { chance: () => false });
    expect(Array.isArray(events)).toBe(true);
  });
});
