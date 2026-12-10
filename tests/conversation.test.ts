import { describe, it, expect } from 'vitest';
import { talkTo } from '../src/game/conversation';

describe('conversation', () => {
  it('records a line when mind is asleep', async () => {
    const state: any = { month: 1, log: [], people: [] };
    const line = await talkTo(state, 5, 'hello');
    expect(typeof line).toBe('string');
    expect(state.log.length).toBe(1);
  });
});
