// Every town has a character of its own: a size, a set of workplaces, the jobs
// in them, and the meetings that fill its evenings. The data is built from the
// town id so the same town always looks the same, without adding files.

import type { City } from '../world/types';

export type Tier = 'village' | 'town' | 'city';

export interface Workplace {
  id: string;
  name: string;
  kind: string;
  job: string;
  workers: number;
  wage: number;
  line: string;
}

export interface Meeting {
  id: string;
  name: string;
  kind: string;
  place: string;
  about: string;
  people: number;
}

export function tierOf(pop: number): Tier {
  if (pop >= 120000) return 'city';
  if (pop >= 15000) return 'town';
  return 'village';
}

export function tierName(tier: Tier): string {
  if (tier === 'city') return 'City';
  if (tier === 'town') return 'Town';
  return 'Village';
}

function hash(id: number, salt: number): number {
  let x = Math.imul(id ^ salt, 2654435761);
  x ^= x >>> 13;
  x = Math.imul(x, 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function int(id: number, salt: number, min: number, max: number): number {
  return Math.floor(min + hash(id, salt) * (max - min + 1));
}

interface Template {
  kind: string;
  name: (town: string) => string;
  job: string;
  wage: number;
  line: string;
}

const MILL: Template = {
  kind: 'mill',
  name: (t) => `${t} Cotton Mill`,
  job: 'factory worker',
  wage: 1.15,
  line: 'Looms run from first light. The air is thick with lint.'
};
const FOUNDRY: Template = {
  kind: 'foundry',
  name: (t) => `${t} Iron Foundry`,
  job: 'labourer',
  wage: 1.25,
  line: 'Furnaces, rails and engine parts for the new age.'
};
const SHIPYARD: Template = {
  kind: 'shipyard',
  name: (t) => `${t} Shipyard`,
  job: 'carpenter',
  wage: 1.2,
  line: 'Frames of oak on the stocks, bound for the coastal trade.'
};
const DOCKS: Template = {
  kind: 'docks',
  name: () => 'The Docks',
  job: 'labourer',
  wage: 1.0,
  line: 'Stevedores, crates of cotton and a hundred small boats.'
};
const BANK: Template = {
  kind: 'bank',
  name: (t) => `The Bank of ${t}`,
  job: 'clerk',
  wage: 1.35,
  line: 'Discounts, notes and quiet money on the second floor.'
};
const COURT: Template = {
  kind: 'court',
  name: () => 'The Court House',
  job: 'clerk',
  wage: 1.1,
  line: 'Deeds, debts and the county bench.'
};
const CHURCH: Template = {
  kind: 'church',
  name: (t) => `${t} Meeting House`,
  job: 'teacher',
  wage: 0.95,
  line: 'Sermons on Sunday, a school on weekdays.'
};
const MARKET: Template = {
  kind: 'market',
  name: (t) => `${t} Market`,
  job: 'shopkeeper',
  wage: 1.05,
  line: 'Stalls of produce, cloth and salted fish.'
};
const TAVERN: Template = {
  kind: 'tavern',
  name: (t) => `The ${t} Tavern`,
  job: 'shopkeeper',
  wage: 0.9,
  line: 'News, drink and arguments until midnight.'
};
const SCHOOL: Template = {
  kind: 'school',
  name: (t) => `${t} Academy`,
  job: 'teacher',
  wage: 0.95,
  line: 'Latin, arithmetic and a few paying pupils.'
};
const PAPER: Template = {
  kind: 'newspaper',
  name: (t) => `The ${t} Gazette`,
  job: 'printer',
  wage: 1.0,
  line: 'A hand press, a crowded office, opinions daily.'
};
const STORE: Template = {
  kind: 'store',
  name: (t) => `Dry Goods${t ? ' of ' + t : ''}`,
  job: 'shopkeeper',
  wage: 1.05,
  line: 'Cloth, tools and coffee behind a long counter.'
};
const FARM: Template = {
  kind: 'farm',
  name: () => 'The Outlying Farms',
  job: 'farmer',
  wage: 0.85,
  line: 'Field hands paid by the day, plus a share at harvest.'
};
const CITY_SET = [MILL, DOCKS, BANK, COURT, MARKET, TAVERN, PAPER, SHIPYARD, STORE, CHURCH, SCHOOL, FOUNDRY];
const TOWN_SET = [MILL, COURT, MARKET, TAVERN, STORE, CHURCH, SCHOOL, BANK];
const VILLAGE_SET = [CHURCH, FARM, TAVERN, STORE, SCHOOL];

export function workplacesFor(city: City, wages: number): Workplace[] {
  const tier = tierOf(city.pop);
  const pool = tier === 'city' ? CITY_SET : tier === 'town' ? TOWN_SET : VILLAGE_SET;
  const wanted = tier === 'city' ? 10 : tier === 'town' ? 6 : 4;
  const shift = Math.floor(hash(city.id, 7) * pool.length);
  const chosen: Template[] = [];
  for (let i = 0; i < wanted; i++) {
    const t = pool[(shift + i) % pool.length];
    if (!chosen.includes(t)) chosen.push(t);
  }
  const base = Math.max(12, wages);
  return chosen.map((t, i) => ({
    id: `${city.id}-${t.kind}-${i}`,
    name: t.name(city.name),
    kind: t.kind,
    job: t.job,
    workers: int(city.id, i + 11, 6, 40) * (tier === 'city' ? 12 : tier === 'town' ? 4 : 1),
    wage: Math.round(base * t.wage),
    line: t.line
  }));
}

const MEETINGS: { kind: string; name: string; place: string; about: string }[] = [
  {
    kind: 'town',
    name: 'Town meeting',
    place: 'the town hall',
    about: 'Roads, taxes, the poor house, and who will pay for the school.'
  },
  {
    kind: 'party',
    name: 'Party meeting',
    place: 'the party rooms',
    about: 'The next election, the candidates, and old quarrels.'
  },
  {
    kind: 'union',
    name: 'Trade meeting',
    place: 'the tavern',
    about: 'Hours, wages and the price of bread.'
  },
  {
    kind: 'auction',
    name: 'Auction',
    place: 'the market square',
    about: 'Tools, a wagon, livestock and household goods.'
  },
  {
    kind: 'sermon',
    name: 'Sermon',
    place: 'the meeting house',
    about: 'Two hours of scripture and a long prayer for the republic.'
  },
  {
    kind: 'militia',
    name: 'Militia muster',
    place: 'the green',
    about: 'Muskets, drill and a speech about the border.'
  },
  {
    kind: 'lecture',
    name: 'Public lecture',
    place: 'the academy',
    about: 'A travelling speaker on science, steam and the westward course.'
  }
];

export function meetingsFor(city: City, month: number): Meeting[] {
  const tier = tierOf(city.pop);
  const count = tier === 'city' ? 4 : tier === 'town' ? 3 : 1;
  const shift = Math.floor(hash(city.id, month + 3) * MEETINGS.length);
  const chosen: typeof MEETINGS = [];
  for (let i = 0; i < count; i++) {
    const m = MEETINGS[(shift + i) % MEETINGS.length];
    if (!chosen.includes(m)) chosen.push(m);
  }
  if ((tier === 'city' || tier === 'town') && !chosen.some((m) => m.kind === 'town')) {
    chosen[0] = MEETINGS[0];
  }
  return chosen.map((m) => ({
    id: `${city.id}:${m.kind}:${month}`,
    name: m.name,
    kind: m.kind,
    place: m.place,
    about: m.about,
    people: Math.max(6, Math.round(city.pop * (tier === 'city' ? 0.0011 : 0.0016)) + int(city.id, month, 0, 12))
  }));
}
