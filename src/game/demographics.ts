// Advanced demographic simulation: population growth, ageing, migration,
// towns growing or shrinking. Populations live on the map countries and
// cities, so the map numbers move each month.

import type { World } from '../world/types';
import { clamp, type Rng } from './rng';
import type { GameState } from './model';

const MIN_POP = 200;

export function stepDemographics(state: GameState, world: World, rng: Rng): string[] {
  const events: string[] = [];
  for (const country of state.countries) {
    const def = world.countries[country.id];
    if (!def) continue;
    // Births minus deaths: better fed and richer countries grow faster.
    const rate =
      0.00055 +
      clamp(country.welfare - 0.4, -0.3, 0.5) * 0.0004 -
      clamp(country.unrest, 0, 0.6) * 0.0006;
    const delta = def.pop * rate;
    def.pop = Math.round(Math.max(MIN_POP, def.pop + delta));

    // Army deaths come back as smaller towns: link population to unrest.
    if (country.unrest > 0.6 && rng.chance(0.01)) {
      events.push(`Hard times empty streets in ${def.name}.`);
    }
    if (country.stability > 0.8 && country.growth > 0.04 && rng.chance(0.01)) {
      events.push(`Families move to ${def.name} for work.`);
    }
  }

  // Towns grow with their country's mood; the player town can shrink.
  for (const city of world.cities) {
    const country = state.countries[city.countryId];
    if (!country) continue;
    const growth = (country.growth - 0.015) * 0.02 + rng.gauss() * 0.00014;
    city.pop = Math.round(Math.max(120, city.pop * (1 + growth)));
  }
  return events;
}

export function socialMobility(state: GameState, world: World, rng: Rng): string[] {
  const events: string[] = [];
  for (const person of state.people) {
    const character = world.characters[person.id];
    if (!character) continue;
    // Skill and savings slowly move people up the ladder.
    const gain = (person.skill - 45) * 0.02 + rng.gauss() * 0.4;
    if (gain > 1.5 && rng.chance(0.01)) {
      person.savings = Math.round((person.savings ?? 0) + gain * 40);
      events.push(`${character.name} rises in the town.`);
    } else if (gain < -2 && rng.chance(0.008)) {
      person.savings = Math.max(0, Math.round((person.savings ?? 0) + gain * 30));
      events.push(`${character.name} slides down.`);
    }
  }
  return events;
}
