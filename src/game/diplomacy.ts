// Diplomatic relations, treaties and recognition.

import type { GameState } from './model';
import { clamp } from './rng';

export function opinion(state: GameState, a: number, b: number): number {
  const rel = (state.diplomatic ?? []).find(
    (r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)
  );
  return rel?.opinion ?? 0;
}

export function setOpinion(state: GameState, a: number, b: number, value: number): void {
  let rel = (state.diplomatic ?? []).find(
    (r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)
  );
  if (!rel) {
    rel = { a, b, opinion: 0, treaty: null, recognized: true };
    state.diplomatic = state.diplomatic ?? [];
    state.diplomatic.push(rel);
  }
  rel.opinion = clamp(value, -100, 100);
}

export function adjustOpinion(state: GameState, a: number, b: number, delta: number): void {
  setOpinion(state, a, b, opinion(state, a, b) + delta);
}

export function signTreaty(state: GameState, a: number, b: number, name: string): void {
  let rel = (state.diplomatic ?? []).find(
    (r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)
  );
  if (!rel) {
    rel = { a, b, opinion: 0, treaty: null, recognized: true };
    state.diplomatic = state.diplomatic ?? [];
    state.diplomatic.push(rel);
  }
  rel.treaty = name;
  rel.opinion = clamp(rel.opinion + 15, -100, 100);
  if (!state.treaties.includes(name)) state.treaties.push(name);
}

export function recognize(state: GameState, a: number, b: number, yes: boolean): void {
  let rel = (state.diplomatic ?? []).find(
    (r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)
  );
  if (!rel) {
    rel = { a, b, opinion: 0, treaty: null, recognized: yes };
    state.diplomatic = state.diplomatic ?? [];
    state.diplomatic.push(rel);
  }
  rel.recognized = yes;
}

export function stepDiplomacy(state: GameState, rng: { next: () => number; gauss: () => number }): string[] {
  const events: string[] = [];
  const majors = state.majors ?? [];
  for (let i = 0; i < majors.length; i++) {
    for (let j = i + 1; j < majors.length; j++) {
      const a = majors[i];
      const b = majors[j];
      const current = opinion(state, a, b);
      const drift = rng.gauss() * 2;
      setOpinion(state, a, b, current + drift);
    }
  }
  return events;
}

export function foreignPolicyAI(state: GameState, rng: { next: () => number; chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  const majors = state.majors ?? [];
  for (const a of majors) {
    if (rng.chance(0.02)) {
      const b = majors[Math.floor(rng.next() * majors.length)];
      if (b === a) continue;
      const o = opinion(state, a, b);
      if (o < -40) {
        events.push(`Tension rises between countries ${a} and ${b}.`);
      } else if (o > 60) {
        signTreaty(state, a, b, `Friendship pact ${a}-${b}`);
        events.push(`A friendship pact is signed between countries ${a} and ${b}.`);
      }
    }
  }
  return events;
}
