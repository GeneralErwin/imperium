// The 1846 scenario: the Mexican lands west of Texas. Congress can buy them or
// take them by force. Everything else in the simulation runs as usual.

import type { World } from '../world/types';
import type { GameState } from './model';
import type { SimEvent } from './people';
import { clamp, type Rng } from './rng';
import { pairKey, relationBetween, startWar, warOf } from './worldsim';

export function isScenario(world: World): boolean {
  return Boolean(world.scenario);
}

export function cessionLeft(world: World, _state: GameState): number[] {
  const meta = world.scenario;
  if (!meta) return [];
  return meta.cession.filter((id) => world.provinces[id].countryId === meta.seller);
}

export function cessionHeld(world: World, _state: GameState): number {
  const meta = world.scenario;
  if (!meta) return 0;
  return meta.cession.filter((id) => world.provinces[id].countryId === meta.buyer).length;
}

export function cessionNames(world: World): string[] {
  return (world.scenario?.cession ?? []).map((id) => world.provinces[id].name);
}

/** Move provinces, their towns and their people from one country to another. */
export function transferProvinces(state: GameState, world: World, ids: number[], toId: number): number {
  const meta = world.scenario;
  if (!meta) return 0;
  const fromId = toId === meta.buyer ? meta.seller : meta.buyer;
  const from = state.countries[fromId];
  const to = state.countries[toId];
  const fromWorld = world.countries[fromId];
  const toWorld = world.countries[toId];
  if (!from || !to) return 0;

  state.territory ??= {};
  let movedPop = 0;

  for (const id of ids) {
    const province = world.provinces[id];
    if (!province || province.countryId !== fromId) continue;
    province.countryId = toId;
    movedPop += province.pop;
    state.territory[id] = toId;

    fromWorld.provinces = fromWorld.provinces.filter((p) => p !== id);
    if (!toWorld.provinces.includes(id)) toWorld.provinces.push(id);

    for (const cityId of province.cities) {
      const city = world.cities[cityId];
      if (city) city.countryId = toId;
    }
    for (const character of world.characters) {
      if (character.provinceId === id) character.countryId = toId;
    }
  }

  fromWorld.cities = world.cities.filter((c) => c.countryId === fromId).map((c) => c.id);
  toWorld.cities = world.cities.filter((c) => c.countryId === toId).map((c) => c.id);

  const share = clamp(movedPop / Math.max(1, fromWorld.pop), 0, 1);
  const gdpMove = from.gdp * share;
  from.gdp -= gdpMove;
  to.gdp += gdpMove;
  fromWorld.pop = Math.max(1000, fromWorld.pop - movedPop);
  toWorld.pop += movedPop;

  return movedPop;
}

/** Reapply saved ownership after a load. */
export function applyTerritory(state: GameState, world: World): void {
  if (!state.territory) return;
  for (const [key, owner] of Object.entries(state.territory)) {
    const province = world.provinces[Number(key)];
    if (!province) continue;
    province.countryId = owner;
    for (const cityId of province.cities) {
      const city = world.cities[cityId];
      if (city) city.countryId = owner;
    }
    for (const character of world.characters) {
      if (character.provinceId === province.id) character.countryId = owner;
    }
  }
  for (const country of world.countries) {
    country.provinces = world.provinces.filter((p) => p.countryId === country.id).map((p) => p.id);
    country.cities = world.cities.filter((c) => c.countryId === country.id).map((c) => c.id);
  }
}

export interface DealResult {
  ok: boolean;
  text: string;
  moved?: number;
}

export function buyCession(state: GameState, world: World, rng: Rng, amount?: number): DealResult {
  const meta = world.scenario;
  if (!meta) return { ok: false, text: 'There is no deal to make here.' };

  const buyer = state.countries[meta.buyer];
  const seller = state.countries[meta.seller];
  const left = cessionLeft(world, state);
  const offer = Math.max(1, Math.round(amount ?? meta.offer));
  if (!left.length) return { ok: false, text: 'The Mexican lands are already part of the Union.' };
  if (buyer.treasury < offer) {
    return { ok: false, text: 'The treasury cannot cover the offer. Raise taxes or borrow first.' };
  }

  const relations = relationBetween(state, meta.buyer, meta.seller);
  const greed = offer / Math.max(1, seller.gdp);
  const chance = clamp(0.18 + greed * 3.5 + relations / 250, 0.14, 0.92);

  if (!rng.chance(chance)) {
    state.relations[pairKey(meta.buyer, meta.seller)] = clamp(relations - 15, -100, 100);
    state.countries[meta.buyer].unrest = clamp(state.countries[meta.buyer].unrest + 0.02, 0, 1);
    return {
      ok: false,
      text: `Mexico refuses the offer of $${offer.toLocaleString('en-US')}. The newspapers call it an insult.`
    };
  }

  buyer.treasury -= offer;
  seller.treasury += offer;
  const moved = transferProvinces(state, world, left, meta.buyer);
  state.relations[pairKey(meta.buyer, meta.seller)] = clamp(relations + 12, -100, 100);
  buyer.legitimacy = clamp(buyer.legitimacy + 0.05, 0.02, 0.99);
  seller.legitimacy = clamp(seller.legitimacy - 0.04, 0.02, 0.99);

  return {
    ok: true,
    text: `Mexico accepts $${offer.toLocaleString('en-US')} for ${left
      .map((id) => world.provinces[id].name)
      .join(', ')}. ${moved.toLocaleString('en-US')} people change flags.`,
    moved
  };
}

export function declareWarOnMexico(state: GameState, world: World, rng: Rng): DealResult {
  const meta = world.scenario;
  if (!meta) return { ok: false, text: 'There is no war to declare here.' };
  if (warOf(state, meta.buyer) && warOf(state, meta.buyer)?.b === meta.seller) {
    return { ok: false, text: 'The war goes on already.' };
  }
  const left = cessionLeft(world, state);
  if (!left.length) return { ok: false, text: 'There is nothing left to fight over.' };

  startWar(state, world, meta.buyer, meta.seller, rng, 'the border of Texas');
  state.relations[pairKey(meta.buyer, meta.seller)] = -85;
  state.countries[meta.buyer].unrest = clamp(state.countries[meta.buyer].unrest + 0.05, 0, 1);
  return {
    ok: true,
    text: `Congress declares war on Mexico over the border of Texas. The army marches south.`
  };
}

export function stepScenario(state: GameState, world: World, rng: Rng): SimEvent[] {
  const meta = world.scenario;
  if (!meta) return [];
  const events: SimEvent[] = [];
  const key = pairKey(meta.buyer, meta.seller);
  const left = cessionLeft(world, state);

  if (left.length) {
    // The claim does not go away. Poor neighbours, loud newspapers.
    const relations = state.relations[key] ?? 0;
    state.relations[key] = clamp(relations - 0.3 + rng.gauss() * 0.4, -100, 100);
  }

  const war = state.wars.find(
    (w) => (w.a === meta.buyer && w.b === meta.seller) || (w.a === meta.seller && w.b === meta.buyer)
  );

  if (war && left.length && war.months >= 2) {
    const seller = state.countries[meta.seller];
    if (seller.morale < 0.42) {
      const moved = transferProvinces(state, world, left, meta.buyer);
      state.wars = state.wars.filter((w) => w.id !== war.id);
      state.relations[key] = -55;
      state.countries[meta.buyer].legitimacy = clamp(state.countries[meta.buyer].legitimacy + 0.06, 0.02, 0.99);
      seller.stability = clamp(seller.stability - 0.15, 0.02, 0.99);
      seller.legitimacy = clamp(seller.legitimacy - 0.12, 0.02, 0.99);
      events.push({
        kind: 'world',
        text: `Mexico surrenders. The United States takes ${left
          .map((id) => world.provinces[id].name)
          .join(', ')} and ${moved.toLocaleString('en-US')} people.`,
        countryId: meta.buyer,
        important: true
      });
    }
  }

  const last = state.lastWar;
  if (last && last.month >= state.month && last.winner === meta.buyer && last.loser === meta.seller && left.length) {
    const moved = transferProvinces(state, world, left, meta.buyer);
    events.push({
      kind: 'world',
      text: `At the peace table Mexico gives up ${left
        .map((id) => world.provinces[id].name)
        .join(', ')}. ${moved.toLocaleString('en-US')} people change flags.`,
      countryId: meta.buyer,
      important: true
    });
  }

  return events;
}

export function scenarioWarActive(state: GameState, world: World): boolean {
  const meta = world.scenario;
  if (!meta) return false;
  return Boolean(
    state.wars.find(
      (w) => (w.a === meta.buyer && w.b === meta.seller) || (w.a === meta.seller && w.b === meta.buyer)
    )
  );
}
