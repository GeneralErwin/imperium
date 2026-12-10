// Persistent memory and historical records for individuals and countries.

import type { GameState, HistoryEntry, NewsEntry, PersonSim } from './model';

export function remember(person: PersonSim | undefined, text: string): void {
  if (!person) return;
  person.memory = person.memory ?? [];
  if (person.memory.length >= 40) person.memory.shift();
  person.memory.push(text);
}

export function addObjective(person: PersonSim | undefined, objective: string): void {
  if (!person) return;
  person.objectives = person.objectives ?? [];
  if (!person.objectives.includes(objective)) person.objectives.push(objective);
  if (person.objectives.length > 8) person.objectives.shift();
}

export function learn(person: PersonSim | undefined, fact: string): void {
  if (!person) return;
  person.knowledge = person.knowledge ?? [];
  if (!person.knowledge.includes(fact)) person.knowledge.push(fact);
  if (person.knowledge.length > 40) person.knowledge.shift();
}

export function recordHistory(state: GameState, entry: HistoryEntry): void {
  state.history = state.history ?? [];
  state.history.push(entry);
  if (state.history.length > 500) state.history.splice(0, state.history.length - 500);
}

export function publishNews(state: GameState, entry: NewsEntry): void {
  state.news = state.news ?? [];
  state.news.push(entry);
  if (state.news.length > 200) state.news.splice(0, state.news.length - 200);
}
