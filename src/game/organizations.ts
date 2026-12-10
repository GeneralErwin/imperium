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
  influence: number;
  resolutions?: string[];
  votes?: Record<number, boolean>;
  sanctions?: number[];
}

export function stepOrganizations(state: GameState): string[] {
  const events: string[] = [];
  const orgs = (state.organizations ?? []) as InternationalOrg[];
  for (const org of orgs) {
    org.influence = Math.min(1, (org.influence ?? 0) + 0.01);
    if (org.influence > 0.5 && Math.random() < 0.02) {
      events.push(`The ${org.name} grows in influence.`);
    }
    // resolutions: occasionally pass a resolution affecting members
    if (Math.random() < 0.01) {
      const resolution = `Resolution on trade and peace`;
      org.resolutions = org.resolutions ?? [];
      org.resolutions.push(resolution);
      if (org.resolutions.length > 10) org.resolutions.shift();
      events.push(`The ${org.name} passes a resolution.`);
    }
  }
  return events;
}

export function voteInOrg(org: InternationalOrg, memberId: number, yes: boolean): void {
  org.votes = org.votes ?? {};
  org.votes[memberId] = yes;
}

export function applySanctions(org: InternationalOrg, targetId: number): string {
  org.sanctions = org.sanctions ?? [];
  if (!org.sanctions.includes(targetId)) org.sanctions.push(targetId);
  return `Sanctions applied to country ${targetId} by ${org.name}.`;
}

export function createInternationalOrg(state: GameState, name: string, members: number[], purpose: string): InternationalOrg {
  const org: InternationalOrg = {
    id: state.nextOrgId ?? 1,
    name,
    members,
    purpose,
    influence: 0.1
  };
  state.nextOrgId = (state.nextOrgId ?? 1) + 1;
  state.organizations = [...(state.organizations ?? []), org];
  return org;
}
