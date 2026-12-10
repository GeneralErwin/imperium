// Natural-language action interface and multi-step execution.

import type { ActionKind, Simulation } from './sim';

const KEYWORDS: Record<string, ActionKind> = {
  work: 'work',
  study: 'study',
  rest: 'rest',
  meet: 'mingle',
  mingle: 'mingle',
  party: 'partywork',
  campaign: 'campaign',
  stand: 'stand',
  bill: 'bill',
  business: 'business',
  invest: 'invest',
  rally: 'rally',
  lead: 'lead',
  raise: 'raise'
};

export function parseAction(text: string): ActionKind | null {
  const lower = text.toLowerCase();
  const keys = Object.keys(KEYWORDS).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (lower.includes(key)) return KEYWORDS[key];
  }
  return null;
}

/** Split a sentence of requests into steps: "work, then rest; then study". */
export function splitActionText(text: string): string[] {
  return text
    .split(/[,;]+|\bthen\b|\band then\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
}

export interface ActionStep {
  kind: ActionKind;
  note: string;
}

export class ActionQueue {
  steps: ActionStep[] = [];
  push(step: ActionStep): void {
    this.steps.push(step);
  }
  run(sim: Simulation): string[] {
    const results: string[] = [];
    for (const step of this.steps) {
      results.push(sim.doAction(step.kind));
    }
    this.steps = [];
    return results;
  }
}
