import { describe, it, expect } from 'vitest';
import { opinion, setOpinion, signTreaty, recognize, applySanction, stepDiplomacy, tradeBetween } from '../src/game/diplomacy';

describe('diplomacy', () => {
  it('tracks opinion, treaties, recognition and trade', () => {
    const state: any = { diplomatic: [], treaties: [], majors: [0, 1] };
    setOpinion(state, 0, 1, 80);
    expect(opinion(state, 1, 0)).toBe(80);
    signTreaty(state, 0, 1, 'Peace of the River');
    expect(state.treaties).toContain('Peace of the River');
    recognize(state, 0, 1, false);
    const rel = state.diplomatic.find((r: any) => r.a === 0 && r.b === 1);
    expect(rel.recognized).toBe(false);
    const events = stepDiplomacy(state, { next: () => 0.5, gauss: () => 0, chance: () => false });
    expect(Array.isArray(events)).toBe(true);
    expect(tradeBetween(state, 0, 1)).toBeGreaterThan(0);
    applySanction(state, 0, 1);
    expect(rel.sanctioned).toBe(true);
  });
});
