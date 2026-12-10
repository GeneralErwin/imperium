// Social organizations and international organizations.

import type { GameState } from './model';

export interface SocialOrg {
  id: number;
  countryId: number;
  name: string;
  kind: string;
  members: number;
  influence: number;
}

export interface InternationalOrg {
  id: number;
  name: string;
  members: number[];
  purpose: string;
}

export function stepOrganizations(_state: GameState): string[] {
  const events: string[] = [];
  // placeholder: organizations already represented by movements and treaties
  return events;
}

export function createInternationalOrg(state: GameState, name: string, members: number[], purpose: string): InternationalOrg {
  return { id: (state.nextMovementId ?? 1) + 1000, name, members, purpose };
}
