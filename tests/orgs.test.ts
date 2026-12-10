import { describe, it, expect } from 'vitest';
import { createInternationalOrg, stepOrganizations } from '../src/game/organizations';

describe('organizations', () => {
  it('creates and steps an international organization', () => {
    const state: any = { nextOrgId: 1, organizations: [] };
    const org = createInternationalOrg(state, 'League', [1, 2], 'peace');
    expect(org.name).toBe('League');
    expect(state.organizations.length).toBe(1);
    const events = stepOrganizations(state);
    expect(Array.isArray(events)).toBe(true);
  });
});
