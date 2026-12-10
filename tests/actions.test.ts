import { describe, it, expect } from 'vitest';
import { parseAction, ActionQueue } from '../src/game/actions';

describe('actions', () => {
  it('parses keywords', () => {
    expect(parseAction('I want to work hard')).toBe('work');
    expect(parseAction('campaign for party')).toBe('campaign');
    expect(parseAction('zzz')).toBeNull();
  });
  it('queue runs', () => {
    const q = new ActionQueue();
    q.push({ kind: 'rest', note: 'x' });
    const sim: any = { doAction: (k: string) => `done ${k}` };
    const res = q.run(sim);
    expect(res).toEqual(['done rest']);
    expect(q.steps.length).toBe(0);
  });
});
