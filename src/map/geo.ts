import type { City, Province, World } from '../world/types';
import { world } from '../world/data';

export function pointInLoop(loop: number[], x: number, y: number): boolean {
  let inside = false;
  const n = loop.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = loop[i];
    const yi = loop[i + 1];
    const xj = loop[j];
    const yj = loop[j + 1];
    if (yi > y !== yj > y) {
      const xCross = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (x < xCross) inside = !inside;
    }
  }
  return inside;
}

export function pointInProvince(province: Province, x: number, y: number): boolean {
  const [bx0, by0, bx1, by1] = province.bbox;
  if (x < bx0 || x > bx1 || y < by0 || y > by1) return false;
  // provinces can have holes (lakes), so test every loop and flip on each hit
  let inside = false;
  for (const loop of province.loops) {
    if (pointInLoop(loop, x, y)) inside = !inside;
  }
  return inside;
}

export function provinceAt(x: number, y: number): Province | null {
  for (const p of world.provinces) {
    if (pointInProvince(p, x, y)) return p;
  }
  return null;
}

export function cityAt(x: number, y: number, radius: number): City | null {
  let best: City | null = null;
  let bestD = radius * radius;
  for (const c of world.cities) {
    const dx = c.x - x;
    const dy = c.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

export function findCity(w: World, id: number): City | undefined {
  return w.cities.find((c) => c.id === id);
}
