// AI conversation system: talk to any character, with history.

import type { GameState } from './model';
import { mind, cleanLine } from './mind';

export interface Conversation {
  id: number;
  personId: number;
  lines: { speaker: string; text: string; month: number }[];
}

export function startConversation(_state: GameState, personId: number): Conversation {
  const conv: Conversation = { id: Date.now(), personId, lines: [] };
  return conv;
}

export async function talkTo(state: GameState, personId: number, prompt: string): Promise<string> {
  const character = (globalThis as any)?.imperium?.world?.characters?.[personId];
  const name = character?.name ?? `Person ${personId}`;
  if (!mind.ready) {
    state.log.push({ month: state.month, kind: 'personal', text: `${name}: The mind is asleep.`, countryId: character?.countryId ?? 0 });
    return 'The mind is asleep.';
  }
  const system = `You are ${name}. Reply in one or two short sentences.`;
  const raw = await mind.ask(system, prompt, 60);
  const line = cleanLine(raw, 200);
  state.log.push({ month: state.month, kind: 'personal', text: `${name}: ${line}`, countryId: character?.countryId ?? 0 });
  return line;
}
