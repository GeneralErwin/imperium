// Parties, elections, legislation and movements.

import type { Bill, BillKind, CountrySim, GameState, Movement, Party } from './model';
import { clamp, type Rng } from './rng';

export interface PartyVote {
  party: Party;
  seats: number;
}

export function partiesOf(state: GameState, c: CountrySim): Party[] {
  return c.parties.map((id) => state.parties[id]);
}

export function rulingParty(state: GameState, c: CountrySim): Party {
  return state.parties[c.ruling];
}

export function normalizeSupport(parties: Party[]): void {
  let total = 0;
  for (const p of parties) total += p.support;
  if (total <= 0) return;
  for (const p of parties) p.support /= total;
}

/**
 * Monthly support drift. Bad times cost the ruling party votes. Anger helps the
 * parties that shout loudest: nationalists when order fails, the left when jobs
 * disappear.
 */
export function stepParties(state: GameState, c: CountrySim, rng: Rng): string[] {
  const events: string[] = [];
  const parties = partiesOf(state, c);
  const ruling = state.parties[c.ruling];
  const mood =
    (c.stability - 0.55) * 0.05 +
    (c.growth - 0.02) * 0.45 -
    Math.max(0, c.inflation - 0.03) * 0.2 -
    Math.max(0, c.unemployment - 0.08) * 0.1;

  const shift = mood * (0.2 + rng.next() * 0.4) + rng.gauss() * 0.0008;
  ruling.support = clamp(ruling.support + shift, 0.005, 0.96);

  const others = parties.filter((p) => p.id !== ruling.id);
  let otherTotal = 0;
  for (const p of others) otherTotal += p.support;
  if (otherTotal <= 0) otherTotal = 1;

  const anger = clamp((c.unrest - 0.25) * 2, 0, 1);
  const jobless = clamp((c.unemployment - 0.06) * 4, 0, 1);

  for (const p of others) {
    let pull = -shift * (p.support / otherTotal);
    if (anger > 0 && p.social > 40) pull += anger * 0.0012;
    if (jobless > 0 && p.econ < -30) pull += jobless * 0.0012;
    p.support = clamp(p.support + pull, 0.003, 0.96);
  }
  normalizeSupport(parties);

  // An unhappy party can tear itself apart.
  const rulingPartyNow = state.parties[c.ruling];
  if (rulingPartyNow && rulingPartyNow.support < 0.3 && rulingPartyNow.factions.length && rng.chance(0.025)) {
    const faction = rng.pick(rulingPartyNow.factions);
    rulingPartyNow.support = clamp(rulingPartyNow.support - 0.02, 0.005, 0.9);
    rulingPartyNow.factions = rulingPartyNow.factions.filter((f) => f.name !== faction.name);
    const partner = rng.pick(others);
    if (partner) partner.support = clamp(partner.support + 0.02, 0.003, 0.96);
    normalizeSupport(parties);
    events.push(`${faction.name} walks out of the ${rulingPartyNow.name} and joins the ${partner.name}.`);
  }

  return events;
}

export function electoralSystemOf(c: CountrySim): 'proportional' | 'first-past-the-post' | 'ranked' | 'mixed' {
  if (c.electoralSystem) return c.electoralSystem;
  const pol = (c.laws?.political ?? '').toLowerCase();
  if (pol.includes('first-past-the-post') || pol.includes('winner takes')) return 'first-past-the-post';
  if (pol.includes('ranked') || pol.includes('preferential')) return 'ranked';
  if (pol.includes('mixed')) return 'mixed';
  return 'proportional';
}

export function runElection(state: GameState, c: CountrySim, rng: Rng): string {
  const parties = partiesOf(state, c);
  normalizeSupport(parties);
  const system = electoralSystemOf(c);

  let seats: Array<{ party: Party; seats: number }>;
  if (system === 'first-past-the-post') {
    // Winner takes the most local seats: big parties gain, small ones lose.
    seats = parties.map((p) => ({ party: p, seats: Math.round(Math.pow(p.support, 1.7) * c.seatsTotal) }));
    const total = seats.reduce((s, x) => s + x.seats, 0) || 1;
    const scaled = seats.map((s) => ({ party: s.party, seats: Math.round((s.seats / total) * c.seatsTotal) }));
    let given = scaled.reduce((s, x) => s + x.seats, 0);
    const winnerFirst = [...scaled].sort((a, b) => b.party.support - a.party.support)[0];
    if (winnerFirst) winnerFirst.seats += c.seatsTotal - given;
    seats = scaled;
    if (given < 0) {
      const loser = [...scaled].sort((a, b) => a.party.support - b.party.support)[0];
      if (loser) loser.seats = Math.max(0, loser.seats + (c.seatsTotal - given));
    }
  } else if (system === 'ranked') {
    // Second preferences lift the most liked compromise parties.
    const closenessBonus = parties.map((p) => {
      const dist = parties.reduce((s, o) => s + (Math.abs(o.econ - p.econ) + Math.abs(o.social - p.social)), 0) / Math.max(1, parties.length);
      return { party: p, weight: p.support * (1 + (140 - dist) / 800) };
    });
    const totalWeight = closenessBonus.reduce((s, x) => s + x.weight, 0) || 1;
    seats = closenessBonus.map((x) => ({ party: x.party, seats: Math.round((x.weight / totalWeight) * c.seatsTotal) }));
    const diff = c.seatsTotal - seats.reduce((s, x) => s + x.seats, 0);
    const top = [...seats].sort((a, b) => b.party.support - a.party.support)[0];
    if (top) top.seats += diff;
  } else {
    const exact = parties.map((p) => ({ party: p, value: p.support * c.seatsTotal }));
    let given = 0;
    const prSeats = exact.map((e) => {
      const whole = Math.floor(e.value);
      given += whole;
      return { party: e.party, seats: whole, rest: e.value - whole };
    });
    prSeats.sort((a, b) => b.rest - a.rest);
    for (let i = 0; i < c.seatsTotal - given && prSeats.length; i++) prSeats[i % prSeats.length].seats++;
    seats = prSeats.map((s) => ({ party: s.party, seats: s.seats }));
    if (system === 'mixed') {
      // Half the seats are local winner-takes-all, half proportional.
      const fptp = parties.map((p) => ({ party: p, seats: Math.round(Math.pow(p.support, 1.7) * (c.seatsTotal / 2)) }));
      const total = fptp.reduce((s, x) => s + x.seats, 0) || 1;
      const scaledHalf = Math.round(c.seatsTotal / 2);
      for (const f of fptp) {
        const target = seats.find((s) => s.party.id === f.party.id);
        if (target) target.seats = Math.round(target.seats / 2) + Math.round((f.seats / total) * scaledHalf);
      }
      const diff = c.seatsTotal - seats.reduce((s, x) => s + x.seats, 0);
      const top = [...seats].sort((a, b) => b.party.support - a.party.support)[0];
      if (top) top.seats += diff;
    }
  }

  for (const s of seats) s.party.seats = s.seats;

  const sorted = [...parties].sort((a, b) => b.seats - a.seats);
  const winner = sorted[0];
  // Coalition: partners are chosen by closeness, not just size.
  const coalition = [winner.id];
  let coalitionSeats = winner.seats;
  const rest = sorted.slice(1).sort((a, b) => {
    const da = Math.abs(a.econ - winner.econ) + Math.abs(a.social - winner.social);
    const db = Math.abs(b.econ - winner.econ) + Math.abs(b.social - winner.social);
    return da - db;
  });
  for (const p of rest) {
    if (coalitionSeats >= c.seatsTotal / 2) break;
    coalition.push(p.id);
    coalitionSeats += p.seats;
  }
  c.coalition = coalition;
  const previous = state.parties[c.ruling];
  c.ruling = winner.id;
  c.lastElection = state.month;
  c.nextElection = state.month + 48;
  c.legitimacy = clamp(c.legitimacy + 0.04, 0.02, 0.99);
  c.unrest = clamp(c.unrest * 0.9, 0, 1);

  for (const p of parties) {
    if (p.leaderId < 0) continue;
    const person = state.people[p.leaderId];
    if (!person) continue;
    person.office = p.id === winner.id ? 'head' : 'leader';
  }
  if (winner.leaderId >= 0) c.headId = winner.leaderId;

  const coalitionText = coalition.length > 1 ? ` Coalition with ${coalition.length - 1} partner${coalition.length > 2 ? 's' : ''}.` : '';
  const changed = previous.id !== winner.id ? ' Power changes hands.' : ' The government keeps its majority.';
  const turnout = clamp(0.55 + c.legitimacy * 0.35 - rng.next() * 0.08, 0.3, 0.95);
  return `${winner.name} wins the election by ${system} with ${winner.seats} of ${c.seatsTotal} seats.${coalitionText} Turnout ${Math.round(
    turnout * 100
  )}%.${changed}`;
}

interface BillTemplate {
  kind: BillKind;
  name: string;
  desc: string;
  econ: number;
  social: number;
}

export const BILL_TEMPLATES: BillTemplate[] = [
  {
    kind: 'tax',
    name: 'Fiscal Consolidation Act',
    desc: 'Higher taxes to pay down the national debt.',
    econ: 45,
    social: 25
  },
  { kind: 'tax', name: 'Tax Relief Bill', desc: 'Lower taxes for households and small firms.', econ: 55, social: 20 },
  {
    kind: 'spending',
    name: 'Public Works Bill',
    desc: 'Roads, ports and housing paid by the state.',
    econ: -25,
    social: -10
  },
  { kind: 'labour', name: 'Labour Rights Act', desc: 'Shorter hours and stronger unions.', econ: -55, social: -25 },
  { kind: 'civil', name: 'Civil Liberties Act', desc: 'Free speech, free press and fair courts.', econ: -10, social: -55 },
  { kind: 'military', name: 'Defence Expansion Bill', desc: 'More money for the army and its suppliers.', econ: 20, social: 55 },
  { kind: 'trade', name: 'Open Trade Bill', desc: 'Lower tariffs and room for foreign investment.', econ: 60, social: -20 },
  { kind: 'pension', name: 'Pension Reform', desc: 'A wider and better funded pension.', econ: -40, social: -5 },
  { kind: 'education', name: 'Schools and Skills Bill', desc: 'Money for schools, colleges and training.', econ: -30, social: -15 }
];

function closeness(p: Party, b: BillTemplate): number {
  return Math.abs(p.econ - b.econ) + Math.abs(p.social - b.social);
}

export function createBill(
  state: GameState,
  c: CountrySim,
  party: Party,
  rng: Rng,
  template?: BillTemplate
): Bill | null {
  const pool = template
    ? [template]
    : BILL_TEMPLATES.filter((b) => closeness(party, b) < 100);
  const chosen = template ?? rng.pick(pool.length ? pool : BILL_TEMPLATES);
  const bill: Bill = {
    id: state.nextBillId++,
    countryId: c.id,
    partyId: party.id,
    name: chosen.name,
    desc: chosen.desc,
    kind: chosen.kind,
    monthsLeft: rng.int(2, 5),
    support: 0,
    against: 0
  };
  state.bills.push(bill);
  return bill;
}

export function voteCount(state: GameState, c: CountrySim, bill: Bill): { yes: number; no: number } {
  let yes = 0;
  let no = 0;
  const template = BILL_TEMPLATES.find((b) => b.kind === bill.kind && b.name === bill.name);
  // Coalition partners vote with the government.
  const coalition = new Set(c.coalition ?? [c.ruling]);
  bill.votes = bill.votes ?? {};
  for (const p of partiesOf(state, c)) {
    const close = template ? closeness(p, template) < 95 : true;
    const withGov = coalition.has(p.id) || p.id === bill.partyId;
    const partyYes = withGov || close;
    bill.votes[p.id] = partyYes;
    if (partyYes) yes += p.seats;
    else no += p.seats;
  }
  return { yes, no };
}

/** One person's vote, by party and closeness to the bill. */
export function personVotesBill(state: GameState, personId: number, bill: Bill): boolean {
  const person = state.people[personId];
  if (!person) return false;
  const template = BILL_TEMPLATES.find((b) => b.kind === bill.kind && b.name === bill.name);
  if (!template) return person.partyId === bill.partyId;
  const closeToBill =
    Math.abs(person.econ - template.econ) + Math.abs(person.social - template.social) < 95;
  return closeToBill || person.partyId === bill.partyId;
}

/** Party leaders who fall far behind step down. The chair rarely stays empty. */
export function stepPartyLeadership(state: GameState, c: CountrySim, rng: Rng): string[] {
  const events: string[] = [];
  for (const p of partiesOf(state, c)) {
    if (p.leaderId < 0) continue;
    const leader = state.people[p.leaderId];
    if (!leader) continue;
    const hopeless = p.support < 0.08 && rng.chance(0.02);
    const rebelled =
      (leader.office === 'leader' || leader.office === 'head') &&
      p.factions.some((f) => f.weight > 0.75) &&
      rng.chance(0.01);
    if (!hopeless && !rebelled) continue;
    leader.office = leader.office === 'head' ? 'none' : 'none';
    if (c.headId === leader.id && p.id === c.ruling) {
      c.headId = -1;
    }
    const pool = p.factions.length ? p.factions : [];
    void pool;
    // The strongest faction names the next leader from the party's own people.
    const members = state.people.filter((x) => x.partyId === p.id && x.id !== leader.id);
    const next = members.length ? members.reduce((a, b) => (b.ambition > a.ambition ? b : a), members[0]) : null;
    p.leaderId = next ? next.id : -1;
    if (next) {
      next.office = p.id === c.ruling ? 'head' : 'leader';
      if (p.id === c.ruling) c.headId = next.id;
    }
    events.push(
      hopeless
        ? `The ${p.name} loses faith in its leader and chooses a new one.`
        : `A faction in the ${p.name} forces a new leader.`
    );
  }
  return events;
}

export function applyBill(c: CountrySim, bill: Bill): void {
  if (bill.kind === 'tax') {
    c.taxRate = clamp(c.taxRate + (bill.name.includes('Relief') ? -0.025 : 0.02), 0.08, 0.6);
    c.unrest = clamp(c.unrest + (bill.name.includes('Relief') ? -0.02 : 0.02), 0, 1);
  } else if (bill.kind === 'spending') {
    c.spendRate = clamp(c.spendRate + 0.025, 0.1, 0.6);
    c.welfare = clamp(c.welfare + 0.04, 0, 0.95);
  } else if (bill.kind === 'labour') {
    c.welfare = clamp(c.welfare + 0.08, 0, 0.95);
    c.taxRate = clamp(c.taxRate + 0.01, 0.08, 0.6);
    c.unrest = clamp(c.unrest - 0.05, 0, 1);
    c.growthBase = clamp(c.growthBase + 0.0005, -0.02, 0.05);
  } else if (bill.kind === 'civil') {
    c.legitimacy = clamp(c.legitimacy + 0.06, 0.02, 0.99);
    c.unrest = clamp(c.unrest - 0.04, 0, 1);
  } else if (bill.kind === 'military') {
    c.militaryShare = clamp(c.militaryShare + 0.02, 0.01, 0.25);
    c.spendRate = clamp(c.spendRate + 0.015, 0.1, 0.6);
    c.welfare = clamp(c.welfare - 0.02, 0, 0.95);
  } else if (bill.kind === 'trade') {
    c.growthBase = clamp(c.growthBase + 0.002, -0.02, 0.06);
    c.prices = Math.max(20, c.prices - 1);
  } else if (bill.kind === 'pension') {
    c.welfare = clamp(c.welfare + 0.06, 0, 0.95);
    c.spendRate = clamp(c.spendRate + 0.012, 0.1, 0.6);
    c.unrest = clamp(c.unrest - 0.03, 0, 1);
  } else if (bill.kind === 'education') {
    c.growthBase = clamp(c.growthBase + 0.0025, -0.02, 0.06);
    c.spendRate = clamp(c.spendRate + 0.01, 0.1, 0.6);
  }
}

export function stepBills(state: GameState, c: CountrySim, rng: Rng): string[] {
  const events: string[] = [];
  const local = state.bills.filter((b) => b.countryId === c.id);

  if (local.length < 3 && rng.chance(0.05)) {
    const parties = partiesOf(state, c);
    const sponsor = rng.chance(0.55) ? state.parties[c.ruling] : rng.pick(parties);
    createBill(state, c, sponsor, rng);
  }

  for (const bill of [...local]) {
    if (bill.monthsLeft > 0) {
      bill.monthsLeft--;
      const count = voteCount(state, c, bill);
      bill.support = count.yes;
      bill.against = count.no;
      continue;
    }
    const count = voteCount(state, c, bill);
    bill.support = count.yes;
    bill.against = count.no;
    // The player's own vote counts when they hold a seat.
    const playerPerson = state.people[state.player.characterId];
    if (playerPerson && (playerPerson.office === 'mp' || playerPerson.office === 'minister' || playerPerson.office === 'head')) {
      if (personVotesBill(state, playerPerson.id, bill)) bill.support += 1;
      else bill.against += 1;
    }
    const passed = bill.support > bill.against;
    if (passed) {
      applyBill(c, bill);
      events.push(`Parliament passes the ${bill.name}.`);
    } else {
      events.push(`Parliament rejects the ${bill.name}.`);
    }
    state.bills = state.bills.filter((b) => b.id !== bill.id);
  }
  return events;
}

const MOVEMENT_KINDS: { name: string; demand: string }[] = [
  { name: 'Workers Movement', demand: 'jobs, wages and the right to organise' },
  { name: 'Bread March', demand: 'cheaper food and lower prices' },
  { name: 'Reform Movement', demand: 'a new constitution and clean courts' },
  { name: 'Freedom Movement', demand: 'free elections and an end to the emergency' },
  { name: 'Veterans League', demand: 'pensions and honour for former soldiers' }
];

export function stepMovements(
  state: GameState,
  c: CountrySim,
  peopleByCountry: number[][],
  rng: Rng
): string[] {
  const events: string[] = [];
  const local = state.movements.filter((m) => m.countryId === c.id);

  if (local.length < 2 && c.unrest > 0.2 && rng.chance(0.07)) {
    const kind = c.regime === 'military' || c.regime === 'one-party'
      ? rng.pick([MOVEMENT_KINDS[2], MOVEMENT_KINDS[3]])
      : rng.pick(MOVEMENT_KINDS);
    const pool = peopleByCountry[c.id] ?? [];
    const leader = pool.length
      ? pool.reduce((best, id) => (state.people[id].ambition > state.people[best].ambition ? id : best), pool[0])
      : -1;
    const movement: Movement = {
      id: state.nextMovementId++,
      countryId: c.id,
      name: kind.name,
      demand: kind.demand,
      strength: clamp(c.unrest * 0.8, 0.1, 0.7),
      leaderId: leader,
      months: 0
    };
    state.movements.push(movement);
    c.movements.push(movement.id);
    events.push(`A ${movement.name} forms, demanding ${movement.demand}.`);
    if (leader >= 0 && state.people[leader].office === 'none' && rng.chance(0.5)) {
      state.people[leader].office = 'leader';
    }
  }

  for (const m of [...local]) {
    m.months++;
    m.strength += (c.unrest - 0.3) * 0.12 + rng.gauss() * 0.01;
    m.strength = clamp(m.strength, 0, 1);
    if (m.strength > 0.35) c.unrest = clamp(c.unrest + m.strength * 0.008, 0, 1);

    if (m.leaderId >= 0) {
      const leader = state.people[m.leaderId];
      leader.lastDecision = 'organising the movement';
    }

    if (m.strength > 0.85 && c.stability < 0.3 && rng.chance(0.25)) {
      events.push(revolution(state, c, m, rng));
      state.movements = state.movements.filter((x) => x.id !== m.id);
      c.movements = c.movements.filter((id) => id !== m.id);
    } else if (m.strength < 0.12 && m.months > 10) {
      state.movements = state.movements.filter((x) => x.id !== m.id);
      c.movements = c.movements.filter((id) => id !== m.id);
    }
  }
  return events;
}

function revolution(state: GameState, c: CountrySim, m: Movement, rng: Rng): string {
  const before = c.regime;
  if (before === 'monarchy') c.regime = 'parliamentary';
  else if (before === 'one-party' || before === 'military') c.regime = 'republic';

  const parties = partiesOf(state, c);
  const popular = [...parties].sort((a, b) => b.support - a.support)[0];
  c.ruling = popular.id;
  c.stability = 0.45 + rng.next() * 0.2;
  c.unrest = clamp(c.unrest * 0.5, 0.05, 0.6);
  c.legitimacy = 0.5 + rng.next() * 0.2;
  c.taxRate = clamp(c.taxRate + 0.02, 0.08, 0.6);
  c.welfare = clamp(c.welfare + 0.05, 0, 0.95);
  c.nextElection = state.month + rng.int(6, 18);
  if (m.leaderId >= 0) c.headId = m.leaderId;

  const regimeText = before === c.regime ? 'The old order falls' : `The ${before} gives way to a ${c.regime}`;
  return `${regimeText}. The ${m.name} brings ${popular.name} to power.`;
}
