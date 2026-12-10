// Social organizations and international organizations.
//
// International bodies have members, influence, resolutions, votes and
// sanctions. Social bodies (unions, clubs, churches, parties' auxiliaries)
// live inside one country and shift public opinion and unrest.

import { clamp } from './rng';
import type { GameState, InternationalOrg, SocialOrg } from './model';

export type { InternationalOrg, SocialOrg };

const SOCIAL_KINDS = ['Trades union', 'Church group', 'Merchants guild', 'Sports club', 'Newspaper circle', 'Charity'] as const;

export function ensureSocialOrgs(state: GameState, rng: { next: () => number }): SocialOrg[] {
  const orgs = (state.socialOrgs ??= []);
  for (const c of state.countries) {
    const mine = orgs.filter((o) => o.countryId === c.id);
    const want = 2 + Math.floor(rng.next() * 2);
    while (mine.length < want) {
      const kind = SOCIAL_KINDS[Math.floor(rng.next() * SOCIAL_KINDS.length)];
      const org: SocialOrg = {
        id: state.nextSocialOrgId ?? 1,
        countryId: c.id,
        name: `${kind} ${mine.length + 1}`,
        kind,
        members: Math.round(120 + rng.next() * 4000),
        influence: 0.1 + rng.next() * 0.3
      };
      state.nextSocialOrgId = (state.nextSocialOrgId ?? 1) + 1;
      orgs.push(org);
      mine.push(org);
    }
  }
  return orgs;
}

export function stepOrganizations(state: GameState, rng?: { next: () => number; gauss: () => number }): string[] {
  const events: string[] = [];
  const rand = rng ?? { next: Math.random, gauss: () => (Math.random() - 0.5) * 2 };
  const orgs = state.organizations ?? (state.organizations = []);
  for (const org of orgs) {
    org.influence = clamp((org.influence ?? 0) + 0.01 + rand.gauss() * 0.002, 0, 1);
    if (org.influence > 0.5 && rand.next() < 0.02) {
      events.push(`The ${org.name} grows in influence.`);
    }
    if (org.influence > 0.3 && rand.next() < 0.015) {
      const resolution = `Resolution on trade and peace`;
      org.resolutions = org.resolutions ?? [];
      org.resolutions.push(resolution);
      if (org.resolutions.length > 10) org.resolutions.shift();
      events.push(`The ${org.name} passes a resolution.`);
    }
    // A sanctioned country feels it: trade suffers a little each month.
    for (const targetId of org.sanctions ?? []) {
      const target = state.countries[targetId];
      if (target) target.growthBase = clamp(target.growthBase - 0.0002, -0.02, 0.06);
    }
  }

  // Social organizations: members drift, influence follows unrest and growth.
  const socials = state.socialOrgs ?? [];
  for (const org of socials) {
    const c = state.countries[org.countryId];
    if (!c) continue;
    org.influence = clamp(org.influence + (c.unrest - 0.5) * 0.004 + rand.gauss() * 0.002, 0.02, 0.95);
    org.members = Math.max(10, Math.round(org.members * (1 + (org.influence - 0.5) * 0.01)));
    // Organised people calm or stir their country a little.
    if (org.kind === 'Trades union' && c.unemployment > 0.12) {
      c.unrest = clamp(c.unrest + 0.0015, 0, 1);
    } else if (org.kind === 'Charity') {
      c.unrest = clamp(c.unrest - 0.001, 0, 1);
    }
  }
  return events;
}

export function voteInOrg(org: InternationalOrg, memberId: number, yes: boolean): void {
  org.votes = org.votes ?? {};
  org.votes[memberId] = yes;
}

export function orgVoteResult(org: InternationalOrg): { yes: number; no: number; passed: boolean } {
  const votes = Object.values(org.votes ?? {});
  const yes = votes.filter(Boolean).length;
  const no = votes.length - yes;
  return { yes, no, passed: yes > no };
}

export function applySanctions(org: InternationalOrg, targetId: number): string {
  org.sanctions = org.sanctions ?? [];
  if (!org.sanctions.includes(targetId)) org.sanctions.push(targetId);
  return `Sanctions applied to country ${targetId} by ${org.name}.`;
}

export function liftSanctions(org: InternationalOrg, targetId: number): void {
  org.sanctions = (org.sanctions ?? []).filter((id) => id !== targetId);
}

export function createInternationalOrg(state: GameState, name: string, members: number[], purpose: string): InternationalOrg {
  const org: InternationalOrg = {
    id: state.nextOrgId ?? 1,
    name,
    members: [...members],
    purpose,
    influence: 0.1,
    resolutions: [],
    votes: {},
    sanctions: []
  };
  state.nextOrgId = (state.nextOrgId ?? 1) + 1;
  state.organizations = [...(state.organizations ?? []), org];
  return org;
}

export function joinOrg(org: InternationalOrg, countryId: number): void {
  if (!org.members.includes(countryId)) org.members.push(countryId);
}

/** Found the great-power bodies this era needs, once. Called every tick; cheap after that. */
export function ensureInternationalOrgs(state: GameState, rng: { next: () => number }): InternationalOrg[] {
  const orgs = (state.organizations ??= []);
  const majors = state.majors ?? [];
  if (!majors.length) return orgs;
  const want: { name: string; purpose: string; size: number }[] = [
    { name: 'League of Nations', purpose: 'peace and arbitration among the great powers', size: 8 },
    { name: 'World Trade Council', purpose: 'open commerce and fair dealing', size: 12 }
  ];
  for (const w of want) {
    if (orgs.some((o) => o.name === w.name)) continue;
    const pool = [...majors];
    const members: number[] = [];
    // Shuffle lightly with the sim rng so the founding differs by world.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    members.push(...pool.slice(0, Math.min(w.size, pool.length)));
    createInternationalOrg(state, w.name, members, w.purpose);
  }
  return orgs;
}

export function leaveOrg(org: InternationalOrg, countryId: number): void {
  org.members = org.members.filter((id) => id !== countryId);
}
