import type { World } from './types';
import raw from './world.json';
import raw1845 from './world-1845.json';

// The 1846 scenario is a small separate world: the United States and Mexico.
// The desktop build of it sets VITE_SCENARIO=1845; the browser can ask for it
// with ?year=1845.
const params = new URLSearchParams(window.location.search);
const wants1845 = import.meta.env.VITE_SCENARIO === '1845' || params.get('year') === '1845';

export const world = (wants1845 ? raw1845 : raw) as unknown as World;
export const is1845 = Boolean(world.scenario);

export const provinceById = new Map(world.provinces.map((p) => [p.id, p]));
export const cityById = new Map(world.cities.map((c) => [c.id, c]));
export const countryById = new Map(world.countries.map((c) => [c.id, c]));

export const player = world.characters.find((c) => c.player) ?? world.characters[0];

export const friends = world.characters.filter((c) => c.friend);

export function provinceOf(id: number): string {
  return provinceById.get(id)?.name ?? 'Unknown';
}

export function countryOf(id: number): string {
  return countryById.get(id)?.name ?? 'Unknown';
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-US');
}

/** Rough label anchor for a country: population weighted centre of its provinces. */
export const countryAnchor = new Map(
  world.countries.map((c) => {
    let sx = 0;
    let sy = 0;
    let total = 0;
    for (const id of c.provinces) {
      const p = provinceById.get(id);
      if (!p) continue;
      sx += p.x * p.pop;
      sy += p.y * p.pop;
      total += p.pop;
    }
    return [c.id, { x: total ? sx / total : 0, y: total ? sy / total : 0 }] as const;
  })
);
