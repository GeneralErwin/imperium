// Builds the starting state of the simulation from the generated world.

import type { Country, World } from '../world/types';
import { clamp, Rng } from './rng';
import {
  hasElections,
  occupationPay,
  type Bill,
  type CountrySim,
  type Faction,
  type GameState,
  type Movement,
  type Party,
  type PersonSim,
  type Regime,
  type War
} from './model';

interface PartyTemplate {
  noun: string;
  econ: number;
  social: number;
  color: string;
  weight: number;
  factions: [string, string];
}

const TEMPLATES: PartyTemplate[] = [
  {
    noun: 'Workers Party',
    econ: -62,
    social: -18,
    color: '#a8443a',
    weight: 0.16,
    factions: ['Young Socialists', 'Trade Union Wing']
  },
  {
    noun: 'Social Democratic Party',
    econ: -24,
    social: -8,
    color: '#c0744a',
    weight: 0.22,
    factions: ['Reformists', 'Old Labour']
  },
  {
    noun: 'Liberal Party',
    econ: 18,
    social: -30,
    color: '#c2a03f',
    weight: 0.2,
    factions: ['Free Traders', 'Civic Liberals']
  },
  {
    noun: 'Conservative Party',
    econ: 34,
    social: 30,
    color: '#4f6b86',
    weight: 0.24,
    factions: ['Traditionalists', 'Modernisers']
  },
  {
    noun: 'National Front',
    econ: 22,
    social: 58,
    color: '#6d5a78',
    weight: 0.18,
    factions: ['Hardliners', 'Populists']
  }
];

const ROYALIST: PartyTemplate = {
  noun: 'Royalist Union',
  econ: 30,
  social: 44,
  color: '#8a6a3a',
  weight: 0.14,
  factions: ['Court Circle', 'Country Gentry']
};

const SCENARIO_PARTIES: Record<number, PartyTemplate[]> = {
  0: [
    {
      noun: 'Democratic Party',
      econ: 12,
      social: 32,
      color: '#4c6b8a',
      weight: 0.44,
      factions: ['Young America', 'Old Guard']
    },
    {
      noun: 'Whig Party',
      econ: 34,
      social: 8,
      color: '#b08a4a',
      weight: 0.4,
      factions: ['Conscience Whigs', 'Cotton Whigs']
    },
    {
      noun: 'Liberty Party',
      econ: -8,
      social: -62,
      color: '#5d7a55',
      weight: 0.1,
      factions: ['Abolitionists', 'Free Soilers']
    },
    {
      noun: 'Native American Party',
      econ: 20,
      social: 44,
      color: '#7a6b5a',
      weight: 0.06,
      factions: ['Lodges', 'Moderates']
    }
  ],
  1: [
    {
      noun: 'Liberal Party',
      econ: -6,
      social: -35,
      color: '#8a5a4a',
      weight: 0.52,
      factions: ['Federalists', 'Radicals']
    },
    {
      noun: 'Conservative Party',
      econ: 30,
      social: 46,
      color: '#6b7a5a',
      weight: 0.48,
      factions: ['Church Party', 'Centralists']
    }
  ]
};

const ONE_PARTY: PartyTemplate = {
  noun: 'National Unity Party',
  econ: 10,
  social: 40,
  color: '#8a4a3a',
  weight: 0.9,
  factions: ['Party Cadres', 'Reform Faction']
};

// A few real economies, so the big countries do not get silly numbers.
const GDP_PER_HEAD: Record<string, number> = {
  'United States of America': 65000,
  'United States': 65000,
  China: 10200,
  India: 2100,
  Japan: 40200,
  Germany: 48500,
  'United Kingdom': 42300,
  France: 40500,
  Italy: 34800,
  Brazil: 8900,
  Canada: 46300,
  Russia: 11500,
  Mexico: 9900,
  Australia: 51800,
  'South Korea': 31800,
  Spain: 29600,
  Indonesia: 4100,
  Turkey: 9600,
  'Saudi Arabia': 23100,
  Netherlands: 52300,
  Switzerland: 82800,
  Sweden: 51600,
  Poland: 15600,
  Argentina: 9900,
  Egypt: 3000,
  Nigeria: 2100,
  Pakistan: 1300,
  Iran: 7900,
  Ukraine: 3700,
  Greece: 20200,
  Portugal: 23200
};

const ONE_PARTY_STATES = ['China', 'North Korea', 'Cuba', 'Vietnam', 'Laos', 'Eritrea'];

function regimeFor(country: Country, rng: Rng): Regime {
  if (ONE_PARTY_STATES.includes(country.name)) return 'one-party';
  if (/Kingdom|Emirate|Sultanate|Duchy|Principality|Papal/.test(country.name)) return 'monarchy';
  const roll = rng.next();
  if (roll < 0.08) return 'military';
  if (roll < 0.52) return 'parliamentary';
  return 'republic';
}

function perHead(country: Country, rng: Rng): number {
  const known = GDP_PER_HEAD[country.name];
  if (known) return known;
  return Math.exp(rng.range(Math.log(900), Math.log(28000)));
}

function pickLeader(
  candidates: number[],
  used: Set<number>,
  rng: Rng,
  wealthOf: (id: number) => number
): number {
  const free = candidates.filter((id) => !used.has(id));
  if (!free.length) return -1;
  free.sort((a, b) => wealthOf(b) - wealthOf(a));
  const top = free.slice(0, Math.max(1, Math.ceil(free.length * 0.6)));
  const id = rng.pick(top);
  used.add(id);
  return id;
}

export function createState(world: World, seed?: number): GameState {
  const scenario = world.scenario ?? null;
  const stateSeed =
    seed ?? (scenario ? scenario.startYear * 10000 + (scenario.startMonth + 1) * 100 : 20260101);
  const rng = new Rng(stateSeed);

  const people: PersonSim[] = world.characters.map((c) => {
    const sociability = clamp(rng.gauss() * 0.22 + 0.5, 0.05, 0.95);
    const ambition = clamp(rng.gauss() * 0.24 + 0.5, 0.05, 0.98);
    return {
      id: c.id,
      ambition,
      sociability,
      discipline: clamp(rng.gauss() * 0.2 + 0.5, 0.05, 0.95),
      caution: clamp(rng.gauss() * 0.2 + 0.5, 0.05, 0.95),
      idealism: clamp(rng.gauss() * 0.25 + 0.5, 0.02, 0.98),
      econ: clamp(rng.gauss() * 30, -80, 80),
      social: clamp(rng.gauss() * 30, -80, 80),
      skill: clamp(20 + rng.gauss() * 12 + (c.wealth > 0.6 ? 12 : 0), 5, 95),
      income: 0,
      savings: c.wealth * 4000 * (1 + rng.next() * 2),
      wellbeing: clamp(58 + rng.gauss() * 12, 5, 98),
      stress: clamp(30 + rng.gauss() * 12, 0, 95),
      partyId: -1,
      office: 'none',
      relations: [],
      lastDecision: '',
      background: 'ordinary citizen',
      birthplace: 'home town',
      traits: [],
      motivation: 'get by',
      trust: 50,
      resentment: 0,
      inbox: [],
      memory: [],
      objectives: [],
      knowledge: []
    };
  });

  const parties: Party[] = [];
  const countries: CountrySim[] = [];
  let partyId = 0;
  const headUsed = new Set<number>();
  const wealthOf = (id: number) => world.characters[id]?.wealth ?? 0;

  for (const country of world.countries) {
    const regime = scenario ? 'republic' : regimeFor(country, rng);
    const gdp = country.pop * perHead(country, rng) * (scenario?.economyScale ?? 1);
    const seatTotal = scenario
      ? country.id === scenario.buyer
        ? 227
        : 100
      : Math.round(clamp(90 + Math.sqrt(country.pop) / 55, 100, 640));
    const seats = { total: seatTotal };

    const local = world.characters
      .filter((c) => c.countryId === country.id)
      .map((c) => c.id);

    const headId = local.length ? pickLeader(local, headUsed, rng, wealthOf) : -1;
    const scenarioParties = scenario ? SCENARIO_PARTIES[country.id] : undefined;
    const templateList = scenarioParties
      ? scenarioParties
      : regime === 'one-party'
        ? [ONE_PARTY]
        : regime === 'monarchy'
          ? [...TEMPLATES, ROYALIST]
          : TEMPLATES;

    const raw = templateList.map((t) => t.weight * (0.6 + rng.next() * 0.8));
    const total = raw.reduce((a, b) => a + b, 0);
    const support = raw.map((v) => v / total);

    const ids: number[] = [];
    templateList.forEach((t, i) => {
      const leaderId = local.length ? pickLeader(local, headUsed, rng, wealthOf) : -1;
      if (leaderId >= 0) people[leaderId].partyId = partyId;
      const factions: Faction[] = [
        { name: t.factions[0], econ: t.econ - 18, social: t.social - 12, weight: 0.5 + rng.next() * 0.3 },
        { name: t.factions[1], econ: t.econ + 18, social: t.social + 12, weight: 0.3 + rng.next() * 0.3 }
      ];
      const partyName = scenarioParties
        ? t.noun
        : country.adjective && country.adjective !== country.name
          ? `${country.adjective} ${t.noun}`
          : `${t.noun} of ${country.name}`;
      parties.push({
        id: partyId,
        countryId: country.id,
        name: partyName,
        color: t.color,
        econ: t.econ,
        social: t.social,
        support: support[i],
        seats: Math.round(support[i] * seats.total),
        leaderId,
        factions
      });
      ids.push(partyId);
      partyId++;
    });

    const ruling = ids.reduce((best, id) => (parties[id].support > parties[best].support ? id : best), ids[0]);
    const unemployment = clamp(0.035 + rng.next() * 0.11, 0.01, 0.25);

    countries.push({
      id: country.id,
      regime,
      gdp,
      growth: 0.02 + rng.next() * 0.02,
      growthBase: 0.012 + rng.next() * 0.025,
      treasury: gdp * (0.02 + rng.next() * 0.05),
      debt: gdp * (0.15 + rng.next() * 0.7),
      taxRate: clamp(0.18 + rng.next() * 0.22, 0.1, 0.5),
      spendRate: clamp(0.2 + rng.next() * 0.22, 0.12, 0.5),
      prices: 100,
      inflation: 0.01 + rng.next() * 0.05,
      unemployment,
      wages: gdp / Math.max(1, country.pop) / 12,
      stability: clamp(0.55 + rng.gauss() * 0.14, 0.2, 0.95),
      legitimacy: clamp(0.6 + rng.gauss() * 0.16, 0.15, 0.98),
      unrest: clamp(0.08 + rng.next() * 0.16 + unemployment * 0.4, 0.01, 0.7),
      army: country.pop * clamp(0.002 + rng.next() * 0.014, 0.001, 0.02),
      morale: clamp(0.55 + rng.gauss() * 0.12, 0.2, 0.95),
      militaryShare: 0.05 + rng.next() * 0.08,
      welfare: clamp(0.2 + rng.next() * 0.45, 0.05, 0.85),
      hardship: 0.7 + rng.next() * 0.9,
      parties: ids,
      ruling,
      seatsTotal: seats.total,
      nextElection: scenario
        ? country.id === scenario.buyer
          ? 34
          : rng.int(6, 26)
        : hasElections(regime)
          ? rng.int(6, 54)
          : -1,
      lastElection: -1,
      headId,
      movements: [],
      constitution: regime === 'monarchy'
        ? 'Constitutional monarchy: a crowned head above an elected parliament.'
        : regime === 'republic'
          ? 'Presidential republic: a president elected by the people.'
          : regime === 'parliamentary'
            ? 'Parliamentary republic: a prime minister answerable to parliament.'
            : regime === 'one-party'
              ? 'One party state: the party leads, the people follow.'
              : 'Military government: order first, elections later.',
      amendments: [],
      laws: {
        civil: 'Basic civil rights are recognised.',
        criminal: 'Common law courts handle crime.',
        economic: 'Markets are free within the law.',
        political: 'Elections are held where the regime allows.',
        citizenship: 'Birth and naturalisation confer citizenship.',
        administrative: 'Ministries carry out the laws.'
      }
    });
  }

  // Early elections for a handful of countries, so the first years have news.
  if (!scenario) {
    for (const c of countries) {
      if (c.nextElection > 30 && rng.chance(0.25)) c.nextElection = rng.int(3, 30);
    }
  }

  // People's income comes from their country's wage level.
  for (const person of people) {
    const character = world.characters[person.id];
    const country = countries[character.countryId];
    person.income = country.wages * occupationPay(character.occupation) * (0.7 + person.skill / 180);
  }

  // Your friends are real relations, and so is your family.
  const playerCharacter = world.characters[world.playerId];
  const friendIds = world.characters.filter((c) => c.friend).map((c) => c.id);
  const playerPerson = people[playerCharacter.id];
  playerPerson.relations = friendIds.map((id) => ({
    id,
    affinity: 45 + rng.int(0, 35),
    kind: rng.chance(0.2) ? 'family' : 'friend'
  }));
  for (const id of friendIds) {
    people[id].relations.push({ id: playerCharacter.id, affinity: 55 + rng.int(0, 30), kind: 'friend' });
  }

  for (const c of countries) {
    if (c.headId >= 0) people[c.headId].office = 'head';
    for (const id of c.parties) {
      const leader = parties[id].leaderId;
      if (leader >= 0 && people[leader].office === 'none') people[leader].office = 'leader';
    }
  }

  const notableIds = new Set<number>(friendIds);
  notableIds.add(world.playerId);
  for (const party of parties) if (party.leaderId >= 0) notableIds.add(party.leaderId);
  for (const c of countries) if (c.headId >= 0) notableIds.add(c.headId);

  // The biggest economies are the ones that act on the world stage.
  const majors = [...countries]
    .sort((a, b) => b.gdp - a.gdp)
    .slice(0, 20)
    .map((c) => c.id);

  const relations: Record<string, number> = {};
  for (let i = 0; i < majors.length; i++) {
    for (let j = i + 1; j < majors.length; j++) {
      relations[`${majors[i]}:${majors[j]}`] = Math.round(rng.gauss() * 35);
    }
  }

  // A few old rivalries, so the world stage starts with real tension.
  for (let i = 0; i < 14; i++) {
    const a = rng.pick(majors);
    const b = rng.pick(majors);
    if (a === b) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    relations[key] = Math.round(-55 - rng.next() * 30);
  }

  if (scenario) {
    // The border of Texas is already in dispute.
    relations[`${scenario.buyer}:${scenario.seller}`] = -42;
  }

  const bills: Bill[] = [];
  const movements: Movement[] = [];
  const wars: War[] = [];

  const playerCountry = countries[playerCharacter.countryId];
  const player = {
    characterId: playerCharacter.id,
    money: Math.round((2200 + rng.next() * 1800) * (scenario?.moneyScale ?? 1)),
    monthly: Math.round(playerCountry.wages * occupationPay(playerCharacter.occupation)),
    skill: 42,
    reputation: 12,
    wellbeing: 64,
    stress: 34,
    partyId: -1,
    office: 'none' as const,
    officeSince: -1,
    business: 0,
    campaign: 0,
    candidate: false,
    actionMonth: -1,
    lastAction: '',
    age: playerCharacter.age
  };
  player.monthly = Math.max(scenario ? 6 : 180, player.monthly);

  const opening: string[] = [
    `You are ${playerCharacter.name}, ${playerCharacter.occupation}, living in your home town.`
  ];
  if (scenario) {
    opening.push(
      'It is 1846. The United States and Mexico both claim the land west of Texas. Congress is in session.'
    );
  }

  return {
    version: 2,
    seed: stateSeed,
    month: scenario?.startMonth ?? 0,
    people,
    countries,
    parties,
    bills,
    movements,
    wars,
    relations,
    treaties: [],
    organizations: [],
    businesses: [],
    history: [],
    news: opening.map((text) => ({
      month: scenario?.startMonth ?? 0,
      countryId: playerCharacter.countryId,
      headline: text
    })),
    diplomatic: majors.flatMap((a, i) =>
      majors.slice(i + 1).map((b) => ({
        a,
        b,
        opinion: relations[`${a < b ? a : b}:${a < b ? b : a}`] ?? 0,
        treaty: null,
        recognized: true
      }))
    ),
    log: opening.map((text) => ({
      month: scenario?.startMonth ?? 0,
      kind: 'personal' as const,
      text,
      countryId: playerCharacter.countryId
    })),
    player,
    friendIds,
    notableIds: [...notableIds],
    majors,
    nextBillId: 1,
    nextMovementId: 1,
    nextWarId: 1,
    nextBusinessId: 1,
    nextOrgId: 1
  };
}

