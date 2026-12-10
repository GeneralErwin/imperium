import { describe, it, expect } from 'vitest';
import { validateConstitution, proposeAmendment, setLaw, getLaw, rewriteConstitution } from '../src/game/constitution';

describe('constitution', () => {
  it('accepts a workable text and rejects an empty one', () => {
    expect(validateConstitution({ constitution: 'The people elect a parliament and courts settle disputes under the law.', legitimacy: 0.6 } as any)).toBe(true);
    expect(validateConstitution({ constitution: 'short', legitimacy: 0.9 } as any)).toBe(false);
  });
  it('keeps amendments and laws', () => {
    const country: any = { amendments: [], laws: {} };
    proposeAmendment({} as any, country, 'Free press guaranteed.');
    expect(country.amendments.length).toBe(1);
    setLaw(country, 'civil', 'Speech is free.');
    expect(getLaw(country, 'civil')).toBe('Speech is free.');
    rewriteConstitution(country, 'A new charter for the people.');
    expect(country.constitution).toContain('new charter');
  });
});
