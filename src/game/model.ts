// The shape of the simulated world. The map data is static (coastlines and
// names); everything here changes as months pass.

export type Regime = 'monarchy' | 'republic' | 'parliamentary' | 'one-party' | 'military';
export type Office = 'none' | 'mp' | 'minister' | 'leader' | 'head';
export type LogKind = 'personal' | 'nation' | 'world';
export type BillKind = 'tax' | 'spending' | 'labour' | 'civil' | 'military' | 'trade' | 'pension' | 'education';

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

export const START_YEAR = 2026;

export interface Faction {
  name: string;
  econ: number;
  social: number;
  weight: number;
}

export interface Party {
  id: number;
  countryId: number;
  name: string;
  color: string;
  econ: number;
  social: number;
  support: number;
  seats: number;
  leaderId: number;
  factions: Faction[];
}

export interface SupplyGood {
  name: string;
  supply: number;
  demand: number;
  price: number;
  /** Goods this one needs in order to be made (ironworks need coal and timber). */
  inputs?: string[];
  /** Amount brought in from a surplus country this month. */
  imports?: number;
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

export interface SocialOrg {
  id: number;
  countryId: number;
  name: string;
  kind: string;
  members: number;
  influence: number;
}

export interface Bill {
  id: number;
  countryId: number;
  partyId: number;
  name: string;
  desc: string;
  kind: BillKind;
  monthsLeft: number;
  support: number;
  against: number;
  votes?: Record<number, boolean>;
}

export interface Movement {
  id: number;
  countryId: number;
  name: string;
  demand: string;
  strength: number;
  leaderId: number;
  months: number;
}

export interface War {
  id: number;
  a: number;
  b: number;
  months: number;
  aMorale: number;
  bMorale: number;
  cause: string;
  dead: number;
}

export type RelationKind = 'friend' | 'family' | 'colleague' | 'rival' | 'acquaintance';

export interface Relation {
  id: number;
  affinity: number;
  kind: RelationKind;
  history?: number[];
}

export interface PersonSim {
  id: number;
  ambition: number;
  sociability: number;
  discipline: number;
  caution: number;
  idealism: number;
  econ: number;
  social: number;
  skill: number;
  income: number;
  savings: number;
  wellbeing: number;
  stress: number;
  partyId: number;
  office: Office;
    relations: Relation[];
  lastDecision: string;
  background?: string;
  birthplace?: string;
  traits?: string[];
  motivation?: string;
  trust?: number;
  resentment?: number;
  inbox?: { from: number; text: string; month: number }[];
  memory?: string[];
  objectives?: string[];
  knowledge?: string[];
}

export interface CountrySim {
  id: number;
  regime: Regime;
  gdp: number;
  growth: number;
  growthBase: number;
  treasury: number;
  debt: number;
  taxRate: number;
  spendRate: number;
  prices: number;
  inflation: number;
  unemployment: number;
  wages: number;
  stability: number;
  legitimacy: number;
  unrest: number;
  army: number;
  morale: number;
  militaryShare: number;
  welfare: number;
  hardship: number;
  parties: number[];
  ruling: number;
  seatsTotal: number;
  nextElection: number;
  lastElection: number;
    headId: number;
  movements: number[];
  constitution?: string;
  amendments?: string[];
  laws?: Record<string, string>;
  supplies?: SupplyGood[];
  doctrine?: string;
  logistics?: number;
  readiness?: number;
  /** How seats are won: set by regime and political law. */
  electoralSystem?: 'proportional' | 'first-past-the-post' | 'ranked' | 'mixed';
  publicOpinion?: number;
  coalition?: number[];
}

export interface PlayerState {
  characterId: number;
  money: number;
  monthly: number;
  skill: number;
  reputation: number;
  wellbeing: number;
  stress: number;
  partyId: number;
  office: Office;
  officeSince: number;
  business: number;
  wageBonus?: number;
  workplace?: string;
  workplaceId?: string;
  meetingMonth?: number;
  campaign: number;
  candidate: boolean;
  actionMonth: number;
  lastAction: string;
  age: number;
}

export interface LogEntry {
  month: number;
  kind: LogKind;
  text: string;
  countryId: number;
}

export interface Business {
  id: number;
  countryId: number;
  cityId?: number;
  ownerId: number;
  name: string;
  sector: string;
  capital: number;
  employees: number;
  revenue: number;
  profit: number;
  months: number;
}

export interface HistoryEntry {
  month: number;
  countryId: number;
  text: string;
}

export interface NewsEntry {
  month: number;
  countryId: number;
  headline: string;
}

export interface DiplomaticRelation {
  a: number;
  b: number;
  opinion: number;
  treaty: string | null;
  recognized: boolean;
  trade?: number;
  sanctioned?: boolean;
}

export interface GameState {
  version: number;
  seed: number;
  month: number;
  people: PersonSim[];
  countries: CountrySim[];
  parties: Party[];
  bills: Bill[];
  movements: Movement[];
  wars: War[];
  relations: Record<string, number>;
    treaties: string[];
  actionHistory?: string[];
  organizations?: InternationalOrg[];
  socialOrgs?: SocialOrg[];
  businesses?: Business[];
  history?: HistoryEntry[];
  news?: NewsEntry[];
  diplomatic?: DiplomaticRelation[];
  log: LogEntry[];
  player: PlayerState;
  friendIds: number[];
  notableIds: number[];
  majors: number[];
    nextBillId: number;
  nextMovementId: number;
  nextWarId: number;
  nextBusinessId?: number;
  nextOrgId?: number;
  nextSocialOrgId?: number;
  pendingActions?: string[];
  actionQueue?: string[];
  /** Province id to country id, kept when land changes hands. */
  territory?: Record<number, number>;
  lastWar?: { a: number; b: number; winner: number; loser: number; month: number };
}

export function monthLabel(month: number, startYear = START_YEAR): string {
  const year = startYear + Math.floor(month / 12);
  const name = MONTHS[((month % 12) + 12) % 12];
  return `${name} ${year}`;
}

export function shortMonth(month: number, startYear = START_YEAR): string {
  return `${MONTHS[((month % 12) + 12) % 12].slice(0, 3)} ${startYear + Math.floor(month / 12)}`;
}

export const OCCUPATION_PAY: Record<string, number> = {
  doctor: 3.2,
  lawyer: 3,
  'software developer': 3.4,
  engineer: 2.5,
  accountant: 1.9,
  politician: 2.7,
  journalist: 1.2,
  teacher: 1.2,
  nurse: 1.15,
  'civil servant': 1.3,
  'police officer': 1.1,
  soldier: 1,
  clerk: 1,
  shopkeeper: 1.05,
  'shop assistant': 0.85,
  driver: 0.95,
  mechanic: 1.05,
  'factory worker': 0.8,
  'construction worker': 0.8,
  farmer: 0.6,
  student: 0.35,
  retired: 0.5
};

export function occupationPay(occupation: string): number {
  return OCCUPATION_PAY[occupation] ?? 1;
}

export function fmtMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(v / 1e3).toFixed(1)}k`;
  return `$${Math.round(v)}`;
}

export function fmtPercent(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

export function regimeName(regime: Regime): string {
  if (regime === 'monarchy') return 'Constitutional monarchy';
  if (regime === 'republic') return 'Presidential republic';
  if (regime === 'parliamentary') return 'Parliamentary republic';
  if (regime === 'one-party') return 'One party state';
  return 'Military government';
}

export function hasElections(regime: Regime): boolean {
  return regime !== 'one-party' && regime !== 'military';
}

export function officeName(office: Office): string {
  if (office === 'mp') return 'Member of parliament';
  if (office === 'minister') return 'Minister';
  if (office === 'leader') return 'Party leader';
  if (office === 'head') return 'Head of government';
  return 'Private citizen';
}
