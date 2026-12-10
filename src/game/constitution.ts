// Constitutional framework and amendments.

import type { CountrySim, GameState } from './model';

export function proposeAmendment(_state: GameState, country: CountrySim, text: string): void {
  country.amendments = country.amendments ?? [];
  country.amendments.push(text);
  if (country.amendments.length > 20) country.amendments.shift();
}

export function applyAmendment(country: CountrySim, text: string): void {
  country.constitution = (country.constitution ?? '') + ' ' + text;
  country.amendments = country.amendments ?? [];
  if (!country.amendments.includes(text)) country.amendments.push(text);
}

export function rewriteConstitution(country: CountrySim, newConstitution: string): void {
  country.constitution = newConstitution;
  country.amendments = country.amendments ?? [];
  country.amendments.push(`Rewritten: ${newConstitution.slice(0, 60)}`);
}

export const LAW_AREAS = ['civil', 'criminal', 'economic', 'political', 'citizenship', 'administrative'] as const;

export function validateConstitution(country: CountrySim): boolean {
  const c = (country.constitution ?? '').trim();
  if (c.length < 20) return false;
  // A workable text says who rules and how laws are made or disputes are settled.
  const says = /(rule|govern|parliament|congress|präsident|president|king|monarch|people|court|law|election|constitution)/i.test(c);
  return says && (country.legitimacy ?? 0.5) > 0.05;
}

const BASIC_LAWS: Record<string, string> = {
  civil: 'Basic civil rights are recognised.',
  criminal: 'Common law courts handle crime.',
  economic: 'Markets are free within the law.',
  political: 'Elections are held where the regime allows.',
  citizenship: 'Birth and naturalisation confer citizenship.',
  administrative: 'Ministries carry out the laws.'
};

/** Laws evolve: a country drifts toward its ruling party's taste each year. */
export function stepLaws(country: CountrySim, rng: { chance: (p: number) => boolean }): string[] {
  const events: string[] = [];
  country.laws ??= {};
  for (const area of LAW_AREAS) {
    if (!country.laws[area] && rng.chance(0.3)) {
      country.laws[area] = BASIC_LAWS[area];
    }
    // A long standing law can be amended by the state itself now and then.
    if (country.laws[area] && rng.chance(0.004)) {
      events.push(`In ${country.id}, the ${area} law is amended.`);
    }
  }
  return events;
}

/**
 * What the written laws and constitution do to the monthly numbers.
 * Economic law bites through a plain registration cost on new firms and a
 * small nudge to growth. Criminal law changes unrest directly. Citizenship
 * and political law open or close the party gate. Administrative law helps
 * when it promises order. Unknown texts stay neutral.
 */
export function lawEffects(country: CountrySim): { businessCost: number; canJoinParties: boolean; growthNudge: number } {
  const t = (area: string) => (country.laws?.[area] ?? '').toLowerCase();
  let businessCost = 0;
  let canJoinParties = true;
  let growthNudge = 0;
  const econ = t('economic');
  if (/free|open|light|low tax/i.test(econ)) { businessCost -= 250; growthNudge += 0.0006; }
  if (/strict|heavy|ban|state control|no private/i.test(econ)) { businessCost += 900; growthNudge -= 0.0004; }
  const crim = t('criminal');
  if (/lenient|rehabilitation|mercy/i.test(crim)) country.unrest = Math.max(0, (country.unrest ?? 0) + 0.0004);
  if (/harsh|severe|death|strict/i.test(crim)) country.unrest = Math.max(0, (country.unrest ?? 0) - 0.0006);
  const pol = t('political');
  if (/one party|party state|parties banned|no parties/i.test(pol)) canJoinParties = false;
  const civ = t('citizenship');
  if (/open|free movement|welcome/i.test(civ)) country.unrest = Math.max(0, (country.unrest ?? 0) - 0.0003);
  if (/closed|strict|few/i.test(civ)) country.unrest = Math.min(1, (country.unrest ?? 0) + 0.0003);
  const adm = t('administrative');
  if (/efficient|modern|reform/i.test(adm)) country.stability = Math.min(0.99, (country.stability ?? 0.5) + 0.0004);
  return { businessCost, canJoinParties, growthNudge };
}

/** Constitutional provisions with real monthly effects. */
export function constitutionEffects(country: CountrySim): { growthNudge: number; legitimacyNudge: number } {
  const c = (country.constitution ?? '').toLowerCase();
  let growthNudge = 0;
  let legitimacyNudge = 0;
  if (/people|elected|democr|republic/i.test(c)) legitimacyNudge += 0.0006;
  if (/king|monarch|crown/i.test(c)) legitimacyNudge += 0.0002;
  if (/military|army rules|order first/i.test(c)) legitimacyNudge -= 0.0008;
  if (/free trade|markets|industry/i.test(c)) growthNudge += 0.0004;
  if (/rights|protections|freedom/i.test(c)) legitimacyNudge += 0.0004;
  return { growthNudge, legitimacyNudge };
}

/** Institutions at work each month, not only warnings.
 * Parliament passes and buries bills. Courts settle disputes under the
 * criminal law. Ministries spend the treasury and keep supply roads open.
 * Each action moves real country numbers and says so in the log. */
export function stepInstitutions(country: CountrySim, countryName: string): string[] {
  const events: string[] = [];
  const name = countryName ?? 'The state';
  // Parliament: a sitting means bills were considered; legitimacy follows.
  if ((country.stability ?? 0.5) > 0.3) {
    country.legitimacy = Math.min(1, (country.legitimacy ?? 0.5) + 0.002);
    if ((country.legitimacy ?? 0) > 0.75 && (country.unrest ?? 0) > 0.3) {
      country.unrest = Math.max(0, (country.unrest ?? 0) - 0.001);
      events.push(`${name} parliament passes relief bills and calm grows.`);
    } else if ((country.legitimacy ?? 0) < 0.4) {
      events.push(`${name} parliament stalls; trust in the state falls.`);
      country.legitimacy = Math.max(0, (country.legitimacy ?? 0.5) - 0.002);
    }
  }
  // Courts: a working judiciary under a criminal law lowers unrest slowly.
  const crim = (country.laws?.criminal ?? '').toLowerCase();
  if (/court|law|justice|common/i.test(crim) || !(country.laws?.criminal)) {
    country.unrest = Math.max(0, (country.unrest ?? 0) - 0.0005);
    country.stability = Math.min(0.99, (country.stability ?? 0.5) + 0.0005);
  }
  if (/no courts|mob|vigilante/i.test(crim)) {
    country.unrest = Math.min(1, (country.unrest ?? 0) + 0.001);
    events.push(`${name} courts fail; the streets settle scores.`);
  }
  // Ministries: they spend a little treasury to keep goods moving.
  const adm = (country.laws?.administrative ?? '').toLowerCase();
  if (/efficient|modern|reform|ministr/i.test(adm) || !(country.laws?.administrative)) {
    const spend = Math.min(Math.max(0, country.treasury ?? 0) * 0.02, 500);
    if (spend > 10) {
      country.treasury = (country.treasury ?? 0) - spend;
      events.push(`${name} ministries spend $${Math.round(spend)} keeping supply roads open.`);
    }
  } else {
    country.growthBase = Math.max(-0.02, (country.growthBase ?? 0.02) - 0.0003);
  }
  const pol = (country.laws?.political ?? '').toLowerCase();
  const system = pol.includes('first-past-the-post') || pol.includes('winner takes')
    ? 'first-past-the-post'
    : pol.includes('ranked') || pol.includes('preferential')
      ? 'ranked'
      : pol.includes('mixed')
        ? 'mixed'
        : 'proportional';
  if (country.electoralSystem !== system) {
    country.electoralSystem = system as CountrySim['electoralSystem'];
    events.push(`${name} now elects by ${system} under its political law.`);
  }
  return events;
}

/** Institutional AI: the state watches its own health and says so. */
export function institutionalAI(country: CountrySim, countryName: string): string[] {
  const events: string[] = [];
  if ((country.legitimacy ?? 0.5) < 0.25) events.push(`Courts and ministries in ${countryName} warn the constitution is in peril.`);
  if ((country.stability ?? 0.5) < 0.3 && (country.unrest ?? 0) > 0.5) events.push(`Officials in ${countryName} fear the state cannot hold.`);
  return events;
}

export function setLaw(country: CountrySim, area: string, text: string): void {
  country.laws = country.laws ?? {};
  country.laws[area] = text;
}

export function getLaw(country: CountrySim, area: string): string {
  return country.laws?.[area] ?? 'No law on record.';
}
