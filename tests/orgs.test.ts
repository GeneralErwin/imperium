import { describe, it, expect } from 'vitest';
import { createInternationalOrg, stepOrganizations, voteInOrg, orgVoteResult, applySanctions, liftSanctions, ensureSocialOrgs } from '../src/game/organizations';

describe('organizations', () => {
  it('creates and steps an international organization', () => {
    const state: any = { nextOrgId: 1, organizations: [], countries: [{ id: 0, unrest: 0.2, unemployment: 0.05 }], socialOrgs: [], nextSocialOrgId: 1 };
    const org = createInternationalOrg(state, 'League', [1, 2], 'peace');
    expect(org.name).toBe('League');
    expect(state.organizations.length).toBe(1);
    const events = stepOrganizations(state, { next: () => 0.5, gauss: () => 0 });
    expect(Array.isArray(events)).toBe(true);
    voteInOrg(org, 1, true);
    voteInOrg(org, 2, false);
    expect(orgVoteResult(org).yes).toBe(1);
    applySanctions(org, 9);
    expect(org.sanctions).toContain(9);
    liftSanctions(org, 9);
    expect(org.sanctions).not.toContain(9);
    const socials = ensureSocialOrgs(state, { next: () => 0.5 });
    expect(socials.length).toBeGreaterThan(0);
    expect(typeof socials[0].kind).toBe('string');
  });
});
