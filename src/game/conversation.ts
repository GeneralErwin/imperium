// AI conversation system: talk to any character, with history.
// A conversation has consequences: trust moves with what the player says,
// the words are remembered, and a promise or threat is kept as a goal.

import type { GameState } from './model';
import type { World } from '../world/types';
import { mind, cleanLine } from './mind';
import { remember, learn, addObjective } from './memory';
import { clamp } from './rng';

export interface Conversation {
  id: number;
  personId: number;
  lines: { speaker: string; text: string; month: number }[];
}

export function startConversation(_state: GameState, personId: number): Conversation {
  return { id: Date.now(), personId, lines: [] };
}

const FRIENDLY = ['thank', 'please', 'friend', 'help', 'glad', 'hope', 'good', 'well done', 'sorry'];
const HOSTILE = ['fool', 'stupid', 'hate', 'threat', 'kill', 'shut up', 'idiot', 'lie', 'traitor'];

export async function talkTo(state: GameState, personId: number, prompt: string, world?: World): Promise<string> {
  const character = world?.characters[personId];
  const person = state.people[personId];
  const name = character?.name ?? `Person ${personId}`;
  const countryId = character?.countryId ?? 0;
  const text = (prompt ?? '').trim();

  // The words land first. Kind words raise trust; harsh words lower it.
  if (person && text) {
    const lower = text.toLowerCase();
    const friendly = FRIENDLY.some((w) => lower.includes(w));
    const hostile = HOSTILE.some((w) => lower.includes(w));
    if (friendly && !hostile) person.trust = clamp((person.trust ?? 50) + 2, 0, 100);
    if (hostile) person.trust = clamp((person.trust ?? 50) - 4, 0, 100);
    remember(person, `You said: ${text.slice(0, 80)}`);
    if (/promise|will do|shall|must|help you|support you/.test(lower)) {
      addObjective(person, 'hold the player to their word');
    }
    if (/if you|unless|or else/.test(lower)) {
      person.resentment = clamp((person.resentment ?? 0) + 3, 0, 100);
    }
    learn(person, `met the player in month ${state.month}`);
  }

  if (!mind.ready) {
    // Rules still answer: the person speaks in their own temperament.
    const line = rulerReply(person, name, text);
    state.log.push({ month: state.month, kind: 'personal', text: `${name}: ${line}`, countryId });
    return line;
  }
  const system = `You are ${name}${character ? `, a ${character.occupation}` : ''}. Reply in one or two short sentences, plainly, as a person of that place and time. Never mention being an AI.`;
  const raw = await mind.ask(system, text, 60);
  const line = cleanLine(raw, 200) || rulerReply(person, name, text);
  state.log.push({ month: state.month, kind: 'personal', text: `${name}: ${line}`, countryId });
  return line;
}

function rulerReply(person: GameState['people'][number] | undefined, _name: string, text: string): string {
  const lower = text.toLowerCase();
  const trust = person?.trust ?? 50;
  if (trust < 30) return `I have little to say to you. Leave me in peace.`;
  if (/work|job|money|pay/.test(lower)) return `Work is work. We do what we must and hope for better times.`;
  if (/town|home|live/.test(lower)) return `This town is home. Folk look out for their own here.`;
  if (/war|fight|blood/.test(lower)) return `War is a hard master. Plenty will talk big until the drums start.`;
  if (/help|thank/.test(lower)) return `Well, that is kind of you. We will remember it.`;
  if ((person?.sociability ?? 0.5) > 0.65) return `Good to talk. Come by again when the month turns.`;
  return `Aye. Times are as they are.`;
}
