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

function relOf(state: GameState, a: number, b: number) {
  return (state.diplomatic ?? []).find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

export function tradeBetween(state: GameState, a: number, b: number): number {
  return relOf(state, a, b)?.trade ?? 0;
}

export function stepDiplomacy(state: GameState, rng: { next: () => number; gauss: () => number; chance?: (p: number) => boolean }): string[] {
  const events: string[] = [];
  const majors = state.majors ?? [];
  const chance = (p: number) => (rng.chance ? rng.chance(p) : rng.next() < p);
  for (let i = 0; i < majors.length; i++) {
    for (let j = i + 1; j < majors.length; j++) {
      const a = majors[i];
      const b = majors[j];
      const rel = relOf(state, a, b);
      const current = rel?.opinion ?? 0;
      const drift = rng.gauss() * 2 - current * 0.01;
      setOpinion(state, a, b, current + drift);
      const now = relOf(state, a, b) ?? rel;
      if (!now) continue;
      // Trade follows friendship; sanctions cut it.
      const tradeTarget = now.sanctioned ? 0 : Math.max(0, now.opinion) * 0.6;
      now.trade = Math.max(0, (now.trade ?? 0) + (tradeTarget - (now.trade ?? 0)) * 0.15 + rng.gauss() * 1.5);
      if (now.opinion > 55 && !now.treaty && chance(0.008)) {
        events.push(`Countries ${a} and ${b} talk of a formal pact.`);
      }
      if (now.opinion < -55 && chance(0.006)) {
        events.push(`Relations between countries ${a} and ${b} sour.`);
      }
    }
  }
  // Recognition spreads slowly: unrecognised states seek it.
  for (const rel of state.diplomatic ?? []) {
    if (!rel.recognized && chance(0.01)) rel.opinion = clamp(rel.opinion + 2, -100, 100);
  }
  return events;
}

export function applySanction(state: GameState, a: number, b: number): string {
  const rel = relOf(state, a, b);
  if (rel) rel.sanctioned = true;
  setOpinion(state, a, b, opinion(state, a, b) - 20);
  return `Country ${a} sanctions country ${b}.`;
}

export function liftSanction(state: GameState, a: number, b: number): void {
  const rel = relOf(state, a, b);
  if (rel) rel.sanctioned = false;
}

export function foreignPolicyAI(state: GameState, rng: { next: () => number; chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  const majors = state.majors ?? [];
  for (const a of majors) {
    if (!rng.chance(0.02)) continue;
    const b = majors[Math.floor(rng.next() * majors.length)];
    if (b === a) continue;
    const o = opinion(state, a, b);
    const ca = state.countries[a];
    const cb = state.countries[b];
    if (o < -40) {
      events.push(`Tension rises between countries ${a} and ${b}.`);
      if (rng.chance(0.15)) events.push(applySanction(state, a, b));
    } else if (o > 60) {
      if (!relOf(state, a, b)?.treaty) {
        signTreaty(state, a, b, `Friendship pact ${a}-${b}`);
        events.push(`A friendship pact is signed between countries ${a} and ${b}.`);
      }
    } else if (ca && cb && ca.stability > 0.7 && cb.stability > 0.7 && rng.chance(0.2)) {
      setOpinion(state, a, b, o + 5);
      events.push(`Countries ${a} and ${b} exchange envoys.`);
    }
  }
  return events;
}
