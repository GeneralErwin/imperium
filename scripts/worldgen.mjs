// Builds src/world/world.json.
// The same seed always gives the same world, so the map is stable between runs.
//
// Pipeline: land mask from noise -> province seeds -> warped nearest seed
// labelling -> boundary tracing (crack following) -> simplify + smooth ->
// cities, provinces, countries, people.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'src', 'world', 'world.json');

const SEED = 0x51eed1;
const W = 2400;
const H = 1500;
const CELL = 4;
const GW = W / CELL;
const GH = H / CELL;

// ---------------------------------------------------------------- random

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = mulberry32(SEED);

function makeNoise(seed) {
  const r = mulberry32(seed);
  const SIZE = 512;
  const MASK = SIZE - 1;
  const grid = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < grid.length; i++) grid[i] = r();

  const fade = (t) => t * t * (3 - 2 * t);
  const at = (xi, yi) => grid[(yi & MASK) * SIZE + (xi & MASK)];

  function noise(x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = fade(x - x0);
    const ty = fade(y - y0);
    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c = at(x0, y0 + 1);
    const d = at(x0 + 1, y0 + 1);
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  function fbm(x, y, octaves = 4) {
    let sum = 0;
    let norm = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  return { noise, fbm };
}

const nLand = makeNoise(SEED ^ 0x1);
const nWarp = makeNoise(SEED ^ 0x2);
const nElev = makeNoise(SEED ^ 0x3);
const nUrban = makeNoise(SEED ^ 0x4);
const nDense = makeNoise(SEED ^ 0x5);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- countries

// Naming pools are per country so places in the same country read alike.
const COUNTRIES = [
  {
    name: 'Angren',
    adjective: 'Angren',
    color: '#4a7fb5',
    at: [0.245, 0.40],
    stems: ['Ash', 'Wren', 'Thorn', 'Black', 'Marrow', 'Salt', 'Grey', 'Holl', 'Fen', 'Elm'],
    provinceSuffix: ['ford', 'bury', 'wick', 'moor', 'stead', 'gate'],
    citySuffix: ['mouth', 'cross', 'haven', 'ford', 'wick', 'by'],
    given: ['Alfred', 'Edmund', 'Harriet', 'Maud', 'Percival', 'Rowena', 'Silas', 'Tamsin', 'Walter', 'Edith', 'Corin', 'Nell', 'Rowan', 'Bram'],
    family: ['Ashcombe', 'Bellamy', 'Carver', 'Dunmore', 'Faircloth', 'Hargreave', 'Loft', 'Marston', 'Pike', 'Rookwood', 'Sayer', 'Vellacott', 'Wend']
  },
  {
    name: 'Valcourt',
    adjective: 'Valcourtois',
    color: '#8c5aa6',
    at: [0.335, 0.575],
    stems: ['Mont', 'Val', 'Beau', 'Clair', 'Font', 'Roche', 'Ver', 'Lune', 'Peyre', 'Aub'],
    provinceSuffix: ['court', 'mont', 'ville', 'euil', 'ac', 'oise'],
    citySuffix: ['fort', 'veil', 'ville', 'eux', 'ard', 'ois'],
    given: ['Anselme', 'Baptiste', 'Clarisse', 'Edouard', 'Felicie', 'Gustave', 'Henriette', 'Laurent', 'Margot', 'Octave', 'Rosalie', 'Theodore', 'Lucie', 'Hugo'],
    family: ['Aubert', 'Beranger', 'Chastel', 'Dufresne', 'Fabre', 'Gerard', 'Lemaire', 'Mercier', 'Pichon', 'Rousseau', 'Tissot', 'Vaugelas', 'Colin']
  },
  {
    name: 'Ostmark',
    adjective: 'Ostmarker',
    color: '#a8a04a',
    at: [0.505, 0.315],
    stems: ['Stein', 'Eisen', 'Hoch', 'Wald', 'Kirch', 'Brunn', 'Reut', 'Falk', 'Sund', 'Markt'],
    provinceSuffix: ['berg', 'burg', 'feld', 'hafen', 'dorf', 'stein'],
    citySuffix: ['au', 'heim', 'stadt', 'bach', 'tal', 'ring'],
    given: ['Albrecht', 'Bertha', 'Claus', 'Dietrich', 'Elke', 'Friedrich', 'Greta', 'Heinrich', 'Ilse', 'Klaus', 'Lotte', 'Otto', 'Klara', 'Emil'],
    family: ['Bachmann', 'Drescher', 'Eichel', 'Fuhrmann', 'Grimmer', 'Hollstein', 'Kappel', 'Leitner', 'Mauer', 'Nebel', 'Reuter', 'Wenzel', 'Stoll']
  },
  {
    name: 'Moryska',
    adjective: 'Moryskan',
    color: '#a4524c',
    at: [0.665, 0.255],
    stems: ['Veliko', 'Novi', 'Belo', 'Zlato', 'Kamen', 'Vran', 'Mirn', 'Dobro', 'Ostro', 'Svetlo'],
    provinceSuffix: ['grad', 'ov', 'sk', 'ovka', 'ica', 'ino'],
    citySuffix: ['grad', 'mir', 'vets', 'pol', 'shka', 'evo'],
    given: ['Bogdan', 'Dobrila', 'Goran', 'Ivana', 'Jaromir', 'Katarina', 'Milena', 'Nikola', 'Petra', 'Radoslav', 'Svetlana', 'Vlasta', 'Milos', 'Zora'],
    family: ['Babic', 'Cvetko', 'Draganov', 'Hrvatin', 'Jovanic', 'Kral', 'Lukic', 'Markov', 'Novak', 'Radic', 'Stanko', 'Zoric', 'Pavlic']
  },
  {
    name: 'Sorento',
    adjective: 'Sorentine',
    color: '#4f9370',
    at: [0.44, 0.685],
    stems: ['Monte', 'Val', 'Cas', 'Sor', 'Fen', 'Pon', 'Ter', 'Vel', 'Ost', 'Marz'],
    provinceSuffix: ['ento', 'ano', 'ino', 'ara', 'ezza', 'ola'],
    citySuffix: ['uno', 'ale', 'etto', 'ara', 'ino', 'ora'],
    given: ['Alessio', 'Bianca', 'Cesare', 'Delfina', 'Emilio', 'Fiora', 'Gianni', 'Lucia', 'Matteo', 'Orsola', 'Renzo', 'Vittoria', 'Elena', 'Paolo'],
    family: ['Amato', 'Bertoli', 'Cavalli', 'Donati', 'Ferraro', 'Grimaldi', 'Landi', 'Moretti', 'Pagani', 'Rinaldi', 'Sartori', 'Vitale', 'Corda']
  },
  {
    name: 'Kharven',
    adjective: 'Kharveni',
    color: '#93613f',
    at: [0.665, 0.475],
    stems: ['Szek', 'Varas', 'Tis', 'Maro', 'Hegy', 'Duna', 'Tar', 'Bors', 'Pusz', 'Kere'],
    provinceSuffix: ['var', 'patak', 'halom', 'mez', 'falva', 'to'],
    citySuffix: ['var', 'halom', 'patak', 'mez', 'kert', 'volgy'],
    given: ['Attila', 'Bence', 'Csilla', 'Dorottya', 'Ferenc', 'Gizella', 'Istvan', 'Jolan', 'Laszlo', 'Marta', 'Sandor', 'Zsofia', 'Tibor', 'Rebeka'],
    family: ['Balogh', 'Csordas', 'Danko', 'Fekete', 'Gabor', 'Hajdu', 'Illes', 'Katona', 'Molnar', 'Nemeth', 'Orban', 'Szabo', 'Varga']
  },
  {
    name: 'Norvald',
    adjective: 'Norvaldic',
    color: '#4f8f9c',
    at: [0.155, 0.225],
    stems: ['Hald', 'Vik', 'Skan', 'Nord', 'Fjell', 'Stor', 'Ravn', 'Holm', 'Tind', 'Sne'],
    provinceSuffix: ['vik', 'fjord', 'dal', 'stad', 'haug', 'ness'],
    citySuffix: ['vik', 'fjord', 'stad', 'haug', 'ness', 'bo'],
    given: ['Anders', 'Astrid', 'Birger', 'Dagny', 'Eirik', 'Freja', 'Gunnar', 'Hilda', 'Ingmar', 'Liv', 'Rolf', 'Sigrid', 'Tove', 'Halvar'],
    family: ['Aaker', 'Bjornsen', 'Dahl', 'Eklund', 'Fjeld', 'Hagen', 'Iversen', 'Krogh', 'Lund', 'Nyberg', 'Strand', 'Thorsen', 'Vik']
  },
  {
    name: 'Tarsia',
    adjective: 'Tarsian',
    color: '#b87333',
    at: [0.795, 0.575],
    stems: ['Kar', 'Sar', 'Al', 'Boz', 'Yeni', 'Dem', 'Uz', 'Tas', 'Kizil', 'Gul'],
    provinceSuffix: ['yaka', 'kent', 'hisar', 'koy', 'dag', 'lar'],
    citySuffix: ['kent', 'hisar', 'koy', 'dag', 'lar', 'su'],
    given: ['Bahar', 'Cem', 'Deniz', 'Emre', 'Fatma', 'Hakan', 'Leyla', 'Murat', 'Nazli', 'Orhan', 'Selin', 'Yavuz', 'Defne', 'Kerem'],
    family: ['Acar', 'Bilgin', 'Celik', 'Demir', 'Ersoy', 'Kaplan', 'Kaya', 'Ozturk', 'Sahin', 'Tekin', 'Uzun', 'Yildiz', 'Aydin']
  },
  {
    name: 'Aurelia',
    adjective: 'Aurelian',
    color: '#b45f7a',
    at: [0.27, 0.645],
    stems: ['Cor', 'Sal', 'Alm', 'Gua', 'Tera', 'Riba', 'Mora', 'Cast', 'Ave', 'Vale'],
    provinceSuffix: ['una', 'ada', 'eja', 'ora', 'illa', 'ares'],
    citySuffix: ['una', 'illa', 'ores', 'eja', 'ada', 'onte'],
    given: ['Alonso', 'Beatriz', 'Cristobal', 'Dulce', 'Esteban', 'Filipa', 'Ignacio', 'Ines', 'Joaquin', 'Leonor', 'Ramiro', 'Teresa', 'Francisco', 'Amalia'],
    family: ['Alvarez', 'Barros', 'Cortes', 'Duarte', 'Espinosa', 'Fonseca', 'Guzman', 'Herrera', 'Iglesias', 'Lucero', 'Marino', 'Peralta', 'Serrano']
  }
];

// ---------------------------------------------------------------- land

const BLOBS = [
  { x: 0.30, y: 0.38, rx: 0.20, ry: 0.27, w: 1.0 },
  { x: 0.52, y: 0.32, rx: 0.24, ry: 0.24, w: 0.95 },
  { x: 0.72, y: 0.45, rx: 0.20, ry: 0.28, w: 0.95 },
  { x: 0.46, y: 0.60, rx: 0.22, ry: 0.22, w: 0.9 },
  { x: 0.44, y: 0.79, rx: 0.10, ry: 0.12, w: 0.75 },
  { x: 0.86, y: 0.72, rx: 0.085, ry: 0.10, w: 0.6 },
  { x: 0.13, y: 0.72, rx: 0.075, ry: 0.09, w: 0.55 },
  { x: 0.66, y: 0.16, rx: 0.14, ry: 0.10, w: 0.6 },
  // islands out in the western and eastern seas
  { x: 0.925, y: 0.30, rx: 0.048, ry: 0.062, w: 0.52 },
  { x: 0.095, y: 0.315, rx: 0.05, ry: 0.07, w: 0.46 },
  { x: 0.20, y: 0.545, rx: 0.055, ry: 0.075, w: 0.44 },
  // bites taken out of the coast so it is not one smooth ring
  { x: 0.375, y: 0.205, rx: 0.105, ry: 0.062, w: -0.6 },
  { x: 0.575, y: 0.155, rx: 0.08, ry: 0.05, w: -0.42 },
  { x: 0.245, y: 0.505, rx: 0.07, ry: 0.09, w: -0.36 }
];

function landValue(nx, ny) {
  let sum = 0;
  for (const b of BLOBS) {
    const dx = (nx - b.x) / b.rx;
    const dy = (ny - b.y) / b.ry;
    sum += b.w * Math.exp(-(dx * dx + dy * dy) * 1.55);
  }
  const detail = nLand.fbm(nx * 5.2, ny * 5.2, 5);
  const rough = nLand.fbm(nx * 16 + 40, ny * 16 + 40, 3);
  return sum * 0.95 + (detail - 0.5) * 0.85 + (rough - 0.5) * 0.22;
}

// ---------------------------------------------------------------- grids

const isWater = new Uint8Array(GW * GH);
const elev = new Float32Array(GW * GH);
const urban = new Float32Array(GW * GH);
const provLab = new Int16Array(GW * GH).fill(-1);
const countryLab = new Int16Array(GW * GH).fill(-1);

const cxOf = (i) => (i % GW) * CELL + CELL / 2;
const cyOf = (i) => Math.floor(i / GW) * CELL + CELL / 2;

for (let gy = 0; gy < GH; gy++) {
  for (let gx = 0; gx < GW; gx++) {
    const i = gy * GW + gx;
    const nx = (gx + 0.5) / GW;
    const ny = (gy + 0.5) / GH;
    const wx = (gx + 0.5) * CELL;
    const wy = (gy + 0.5) * CELL;
    if (landValue(nx, ny) < 0.52) {
      isWater[i] = 1;
      continue;
    }
    elev[i] = nElev.fbm(wx * 0.0021 + 90, wy * 0.0021 + 90, 4);
    urban[i] = nUrban.fbm(wx * 0.0038 + 12, wy * 0.0038 + 12, 3);
  }
}

// ---------------------------------------------------------------- seeds

const countrySeeds = COUNTRIES.map((c, i) => ({ id: i, x: c.at[0] * W, y: c.at[1] * H }));

function isLandAtWorld(x, y) {
  const gx = clamp(Math.floor(x / CELL), 0, GW - 1);
  const gy = clamp(Math.floor(y / CELL), 0, GH - 1);
  return !isWater[gy * GW + gx];
}

/** Snap a point to the nearest land cell center, or null if nothing near. */
function snapToLand(x, y, maxRadius = 26) {
  if (isLandAtWorld(x, y)) return { x, y };
  for (let r = CELL; r <= maxRadius; r += CELL) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const px = x + Math.cos(ang) * r;
      const py = y + Math.sin(ang) * r;
      if (isLandAtWorld(px, py)) return { x: px, y: py };
    }
  }
  return null;
}

const placedCountries = countrySeeds.map((s) => {
  const p = snapToLand(s.x, s.y, 120) ?? { x: s.x, y: s.y };
  return { ...s, x: p.x, y: p.y };
});

// Province seeds: poisson style rejection with a minimum spacing.
const MIN_SPACING = 96;
const seeds = [];
for (let attempt = 0; attempt < 90000 && seeds.length < 210; attempt++) {
  const x = rnd() * W;
  const y = rnd() * H;
  if (!isLandAtWorld(x, y)) continue;
  let ok = true;
  for (const s of seeds) {
    const dx = s.x - x;
    const dy = s.y - y;
    if (dx * dx + dy * dy < MIN_SPACING * MIN_SPACING) {
      ok = false;
      break;
    }
  }
  if (ok) seeds.push({ x, y });
}

// ---------------------------------------------------------------- labelling

const warped = new Float32Array(GW * GH * 2);
for (let gy = 0; gy < GH; gy++) {
  for (let gx = 0; gx < GW; gx++) {
    const i = gy * GW + gx;
    if (isWater[i]) continue;
    const wx = (gx + 0.5) * CELL;
    const wy = (gy + 0.5) * CELL;
    const ax = (nWarp.fbm(wx * 0.0024, wy * 0.0024, 4) - 0.5) * 150;
    const ay = (nWarp.fbm(wx * 0.0024 + 57.3, wy * 0.0024 + 57.3, 4) - 0.5) * 150;
    warped[i * 2] = wx + ax;
    warped[i * 2 + 1] = wy + ay;
  }
}

for (let gy = 0; gy < GH; gy++) {
  for (let gx = 0; gx < GW; gx++) {
    const i = gy * GW + gx;
    if (isWater[i]) continue;
    const px = warped[i * 2];
    const py = warped[i * 2 + 1];
    let best = -1;
    let bestD = Infinity;
    for (let s = 0; s < seeds.length; s++) {
      const dx = seeds[s].x - px;
      const dy = seeds[s].y - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    provLab[i] = best;
  }
}

// Province to country by the nearest country seed to the province centroid.
const provCellCount = new Int32Array(seeds.length);
const provSumX = new Float64Array(seeds.length);
const provSumY = new Float64Array(seeds.length);
for (let i = 0; i < provLab.length; i++) {
  const p = provLab[i];
  if (p < 0) continue;
  provCellCount[p]++;
  provSumX[p] += cxOf(i);
  provSumY[p] += cyOf(i);
}

const provCentroid = seeds.map((s, i) => {
  const n = provCellCount[i] || 1;
  return { x: provSumX[i] / n, y: provSumY[i] / n };
});

const provCountry = new Int16Array(seeds.length);
for (let p = 0; p < seeds.length; p++) {
  let best = 0;
  let bestD = Infinity;
  for (const c of placedCountries) {
    const dx = c.x - provCentroid[p].x;
    const dy = c.y - provCentroid[p].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  provCountry[p] = best;
}

for (let i = 0; i < provLab.length; i++) {
  const p = provLab[i];
  if (p < 0) continue;
  countryLab[i] = provCountry[p];
}

// ---------------------------------------------------------------- geometry

function vertexKey(x, y) {
  return y * (GW + 1) + x;
}

/**
 * Trace boundaries of a label grid. Cells with the same label that touch are
 * one region. Returns a map label -> array of loops in world coordinates.
 */
function traceGrid(lab) {
  const segsByLabel = new Map();

  const push = (label, ax, ay, bx, by) => {
    let list = segsByLabel.get(label);
    if (!list) {
      list = [];
      segsByLabel.set(label, list);
    }
    list.push(vertexKey(ax, ay), vertexKey(bx, by));
  };

  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const i = gy * GW + gx;
      const l = lab[i];
      if (l < 0) continue;
      const right = gx + 1 < GW ? lab[i + 1] : -1;
      const left = gx > 0 ? lab[i - 1] : -1;
      const up = gy > 0 ? lab[i - GW] : -1;
      const down = gy + 1 < GH ? lab[i + GW] : -1;
      if (right !== l) push(l, gx + 1, gy, gx + 1, gy + 1);
      if (left !== l) push(l, gx, gy, gx, gy + 1);
      if (up !== l) push(l, gx, gy, gx + 1, gy);
      if (down !== l) push(l, gx, gy + 1, gx + 1, gy + 1);
    }
  }

  const out = new Map();
  for (const [label, flat] of segsByLabel) {
    const count = flat.length / 2;
    const used = new Uint8Array(count);
    const atVertex = new Map();
    for (let s = 0; s < count; s++) {
      for (const key of [flat[s * 2], flat[s * 2 + 1]]) {
        let list = atVertex.get(key);
        if (!list) {
          list = [];
          atVertex.set(key, list);
        }
        list.push(s);
      }
    }

    const loops = [];
    const toWorld = (key) => {
      const vy = Math.floor(key / (GW + 1));
      const vx = key - vy * (GW + 1);
      return [vx * CELL, vy * CELL];
    };

    for (let s = 0; s < count; s++) {
      if (used[s]) continue;
      used[s] = 1;
      const startKey = flat[s * 2];
      let key = flat[s * 2 + 1];
      const pts = [toWorld(startKey)];
      let guard = 0;
      while (key !== startKey && guard++ < count + 4) {
        pts.push(toWorld(key));
        const options = atVertex.get(key) ?? [];
        let next = -1;
        for (const candidate of options) {
          if (!used[candidate]) {
            next = candidate;
            break;
          }
        }
        if (next < 0) break;
        used[next] = 1;
        const a = flat[next * 2];
        const b = flat[next * 2 + 1];
        key = a === key ? b : a;
      }
      if (pts.length > 3) loops.push(pts);
    }
    out.set(label, loops);
  }
  return out;
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return a / 2;
}

function simplifyOpen(pts, epsilon) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const epsSq = epsilon * epsilon;

  while (stack.length) {
    const [first, last] = stack.pop();
    const ax = pts[first][0];
    const ay = pts[first][1];
    const bx = pts[last][0];
    const by = pts[last][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      let d;
      if (lenSq < 1e-9) {
        d = px * px + py * py;
      } else {
        const t = clamp((px * dx + py * dy) / lenSq, 0, 1);
        const qx = px - dx * t;
        const qy = py - dy * t;
        d = qx * qx + qy * qy;
      }
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > epsSq && idx > 0) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function simplifyClosed(pts, epsilon) {
  if (pts.length < 5) return pts;
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[0][0];
    const dy = pts[i][1] - pts[0][1];
    const d = dx * dx + dy * dy;
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = simplifyOpen(pts.slice(0, far + 1), epsilon);
  const b = simplifyOpen(pts.slice(far).concat([pts[0]]), epsilon);
  return a.slice(0, -1).concat(b.slice(0, -1));
}

function smoothClosed(pts, iterations = 2) {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    // each pass replaces every corner with two points near it, which rounds
    // the staircase that comes out of boundary tracing
    const expanded = [];
    for (let i = 0; i < cur.length; i++) {
      const p = cur[i];
      const q = cur[(i + 1) % cur.length];
      expanded.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25]);
      expanded.push([p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]);
    }
    cur = expanded;
  }
  return cur;
}

function toFlatLoop(pts) {
  const flat = [];
  for (const [x, y] of pts) {
    flat.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  }
  return flat;
}

/** Simplified polygons for rendering, one entry per loop. */
function cleanLoops(rawLoops, minArea) {
  const loops = [];
  for (const loop of rawLoops) {
    if (Math.abs(polyArea(loop)) < minArea) continue;
    let pts = simplifyClosed(loop, 2.4);
    pts = smoothClosed(pts, 2);
    pts = simplifyClosed(pts, 1.1);
    if (pts.length >= 3) loops.push(toFlatLoop(pts));
  }
  return loops;
}

const provShapes = traceGrid(provLab);
const countryShapes = traceGrid(countryLab);
const landLab = new Int16Array(GW * GH);
for (let i = 0; i < GW * GH; i++) landLab[i] = isWater[i] ? -1 : 0;
const landShapes = traceGrid(landLab);

// ---------------------------------------------------------------- names

class NamePool {
  constructor(country) {
    this.country = country;
    this.used = new Set();
  }

  province() {
    const { stems, provinceSuffix } = this.country;
    for (let tries = 0; tries < 40; tries++) {
      const name = pick(stems) + pick(provinceSuffix);
      if (!this.used.has(name)) {
        this.used.add(name);
        return name;
      }
    }
    const fallback = 'Upper ' + pick(stems) + pick(provinceSuffix);
    this.used.add(fallback);
    return fallback;
  }

  city() {
    const { stems, citySuffix } = this.country;
    for (let tries = 0; tries < 60; tries++) {
      const name = pick(stems) + pick(citySuffix);
      if (!this.used.has(name)) {
        this.used.add(name);
        return name;
      }
    }
    const fallback = 'Little ' + pick(stems) + pick(citySuffix);
    this.used.add(fallback);
    return fallback;
  }
}

function pick(arr) {
  return arr[Math.floor(rnd() * arr.length)];
}

const pools = COUNTRIES.map((c) => new NamePool(c));

// ---------------------------------------------------------------- terrain

function classifyTerrain(provinceId) {
  let sumElev = 0;
  let sumUrban = 0;
  let n = 0;
  for (let i = 0; i < provLab.length; i++) {
    if (provLab[i] !== provinceId) continue;
    n++;
    sumElev += elev[i];
    sumUrban += urban[i];
  }
  if (!n) return { terrain: 'plains', meanElev: 0.5, meanUrban: 0.5 };
  const meanElev = sumElev / n;
  const meanUrban = sumUrban / n;
  const gy = Math.floor(seedIndexOf(provinceId) / GW);
  const lat = gy / GH;

  let terrain = 'plains';
  if (lat < 0.16) terrain = 'tundra';
  else if (lat > 0.78) terrain = 'desert';
  else if (meanElev > 0.615) terrain = 'mountains';
  else if (meanElev > 0.545) terrain = 'hills';
  else if (meanUrban < 0.40) terrain = 'forest';
  else if (meanElev < 0.40) terrain = 'marsh';
  else terrain = 'plains';

  return { terrain, meanElev, meanUrban };
}

function seedIndexOf(provinceId) {
  const s = seeds[provinceId];
  return Math.floor(s.y / CELL) * GW + Math.floor(s.x / CELL);
}

const DENSITY = {
  plains: 1.0,
  hills: 0.62,
  mountains: 0.22,
  forest: 0.7,
  marsh: 0.35,
  desert: 0.12,
  tundra: 0.15
};

// Cities: best urban cells in the province, kept apart from each other.
const cities = [];
const provinceCities = new Map();
const cityIdByProvince = new Map();

for (let p = 0; p < seeds.length; p++) {
  const info = classifyTerrain(p);
  const cells = [];
  for (let i = 0; i < provLab.length; i++) {
    if (provLab[i] !== p) continue;
    const x = cxOf(i);
    const y = cyOf(i);
    let coastal = false;
    const gx = i % GW;
    const gy = Math.floor(i / GW);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ]) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || isWater[ny * GW + nx]) coastal = true;
    }
    const score = urban[i] + (coastal ? 0.22 : 0) + nDense.noise(x * 0.01, y * 0.01) * 0.15;
    cells.push({ x, y, score, coastal });
  }
  cells.sort((a, b) => b.score - a.score);
  const want = cells.length > 900 ? 3 : cells.length > 420 ? 2 : 1;
  const chosen = [];
  for (const cell of cells) {
    if (chosen.length >= want) break;
    let ok = true;
    for (const c of chosen) {
      const dx = c.x - cell.x;
      const dy = c.y - cell.y;
      if (dx * dx + dy * dy < 130 * 130) {
        ok = false;
        break;
      }
    }
    if (ok) chosen.push(cell);
  }

  const ids = [];
  chosen.forEach((cell, idx) => {
    const density = DENSITY[info.terrain] ?? 0.5;
    const base = 3200 + Math.round(cell.score * 9000) + Math.round(provCellCount[p] * 12);
    const pop = Math.round(base * (idx === 0 ? 1.7 : 0.75) * (0.7 + density * 0.6));
    const city = {
      id: cities.length,
      name: '',
      provinceId: p,
      countryId: provCountry[p],
      x: Math.round(cell.x * 10) / 10,
      y: Math.round(cell.y * 10) / 10,
      pop,
      capital: false
    };
    cities.push(city);
    ids.push(city.id);
  });
  provinceCities.set(p, ids);
}

// Capital: the province closest to the country seed, and its biggest city.
const countryCapitalProvince = new Int16Array(COUNTRIES.length).fill(-1);
for (const c of placedCountries) {
  let best = -1;
  let bestD = Infinity;
  for (let p = 0; p < seeds.length; p++) {
    if (provCountry[p] !== c.id) continue;
    const dx = provCentroid[p].x - c.x;
    const dy = provCentroid[p].y - c.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  countryCapitalProvince[c.id] = best;
}

for (let ci = 0; ci < COUNTRIES.length; ci++) {
  const p = countryCapitalProvince[ci];
  if (p < 0) continue;
  const ids = provinceCities.get(p) ?? [];
  let best = -1;
  let bestPop = -1;
  for (const id of ids) {
    if (cities[id].pop > bestPop) {
      bestPop = cities[id].pop;
      best = id;
    }
  }
  if (best >= 0) {
    cities[best].capital = true;
    countryCapitalProvince[ci] = p;
  }
}

const provinces = [];
for (let p = 0; p < seeds.length; p++) {
  const loops = cleanLoops(provShapes.get(p) ?? [], 220);
  if (!loops.length) continue;
  const info = classifyTerrain(p);
  const density = DENSITY[info.terrain] ?? 0.5;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i += 2) {
      x0 = Math.min(x0, loop[i]);
      x1 = Math.max(x1, loop[i]);
      y0 = Math.min(y0, loop[i + 1]);
      y1 = Math.max(y1, loop[i + 1]);
    }
  }
  const pop = Math.round(provCellCount[p] * 26 * (0.55 + density * 0.9) * (0.8 + nDense.fbm(provCentroid[p].x * 0.004, provCentroid[p].y * 0.004, 3) * 0.6));
  const cityIds = provinceCities.get(p) ?? [];
  provinces.push({
    id: p,
    name: '',
    countryId: provCountry[p],
    terrain: info.terrain,
    capital: countryCapitalProvince[provCountry[p]] === p,
    pop,
    x: Math.round(provCentroid[p].x * 10) / 10,
    y: Math.round(provCentroid[p].y * 10) / 10,
    bbox: [x0, y0, x1, y1],
    cities: cityIds,
    loops
  });
}

// Province names, biggest first, so the good short names land on big provinces.
const byCountry = new Map();
for (const p of provinces) {
  if (!byCountry.has(p.countryId)) byCountry.set(p.countryId, []);
  byCountry.get(p.countryId).push(p);
}
for (const [countryId, list] of byCountry) {
  list.sort((a, b) => b.pop - a.pop);
  for (const p of list) p.name = pools[countryId].province();
}

const provinceById = new Map(provinces.map((p) => [p.id, p]));
for (const city of cities) {
  const province = provinceById.get(city.provinceId);
  if (!province) continue;
  city.name = pools[city.countryId].city();
}

// ---------------------------------------------------------------- people

const OCCUPATIONS = [
  ['farmhand', 14], ['labourer', 12], ['clerk', 9], ['shopkeeper', 8],
  ['weaver', 6], ['miner', 5], ['sailor', 4], ['teacher', 3],
  ['clergyman', 3], ['merchant', 5], ['clerk of the court', 3],
  ['soldier', 6], ['officer', 2], ['journalist', 2], ['lawyer', 2],
  ['physician', 2], ['landowner', 3], ['factory hand', 7], ['student', 3],
  ['politician', 2], ['artisan', 5], ['servant', 5], ['stable hand', 3]
];

function pickWeighted(list) {
  let total = 0;
  for (const [, w] of list) total += w;
  let r = rnd() * total;
  for (const [value, w] of list) {
    r -= w;
    if (r <= 0) return value;
  }
  return list[0][0];
}

const gauss = () => {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const citiesByCountry = COUNTRIES.map(() => []);
for (const city of cities) citiesByCountry[city.countryId].push(city);

const countryWeight = citiesByCountry.map((list) => list.reduce((sum, c) => sum + c.pop, 0));

const totalWeight = countryWeight.reduce((a, b) => a + b, 0);
const playersCountry = 0;
const playerCityPool = citiesByCountry[playersCountry].filter((c) => !c.capital && c.pop > 9000);
const playerHome = playerCityPool.length ? pick(playerCityPool) : citiesByCountry[playersCountry][0];

const characters = [];
const CHAR_COUNT = 1400;

function makePerson(countryId, city, isPlayer) {
  const country = COUNTRIES[countryId];
  const name = pick(country.given) + ' ' + pick(country.family);
  const age = isPlayer ? 26 : 16 + Math.floor(rnd() * 55);
  const spread = isPlayer ? 14 : Math.min(26, 6 + city.pop / 9000);
  let x = city.x;
  let y = city.y;
  // nudge people around their town, but never into the water
  for (let tries = 0; tries < 14; tries++) {
    const px = city.x + gauss() * spread;
    const py = city.y + gauss() * spread;
    if (isLandAtWorld(px, py)) {
      x = px;
      y = py;
      break;
    }
  }
  if (isPlayer) {
    // keep the player just off the town centre so the marker reads clearly
    x = city.x + 6;
    y = city.y - 4;
    if (!isLandAtWorld(x, y)) {
      x = city.x;
      y = city.y;
    }
  }
  return {
    id: -1,
    name,
    age,
    occupation: isPlayer ? 'clerk of the court' : pickWeighted(OCCUPATIONS),
    cityId: city.id,
    provinceId: city.provinceId,
    countryId,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    wealth: Math.round(clamp(0.08 + gauss() * 0.18 + (isPlayer ? 0.12 : 0), 0.02, 1) * 100) / 100,
    friend: false,
    player: isPlayer
  };
}

const player = makePerson(playersCountry, playerHome, true);
characters.push(player);

// A handful of people around the player count as friends, the rest are strangers.
const neighbours = [];
for (const city of citiesByCountry[playersCountry]) {
  const dx = city.x - playerHome.x;
  const dy = city.y - playerHome.y;
  neighbours.push({ city, d: Math.sqrt(dx * dx + dy * dy) });
}
neighbours.sort((a, b) => a.d - b.d);
let friendsMade = 0;
for (const { city } of neighbours) {
  if (friendsMade >= 9) break;
  const howMany = city.id === playerHome.id ? 5 : 1;
  for (let i = 0; i < howMany && friendsMade < 9; i++) {
    const person = makePerson(playersCountry, city, false);
    person.friend = true;
    person.age = clamp(player.age + Math.floor(gauss() * 7), 18, 70);
    characters.push(person);
    friendsMade++;
  }
}

for (let i = characters.length; i < CHAR_COUNT; i++) {
  let r = rnd() * totalWeight;
  let countryId = 0;
  for (let c = 0; c < countryWeight.length; c++) {
    r -= countryWeight[c];
    if (r <= 0) {
      countryId = c;
      break;
    }
  }
  const pool = citiesByCountry[countryId];
  const weights = pool.map((c) => c.pop);
  const city = pickWeighted(pool.map((c, idx) => [idx, weights[idx]]));
  const chosen = pool[city];
  const person = makePerson(countryId, chosen, false);
  if (rnd() < 0.16) {
    // some country folk live outside the towns
    const province = provinceById.get(chosen.provinceId);
    if (province) {
      const loop = province.loops[0];
      const i2 = Math.floor(rnd() * (loop.length / 2)) * 2;
      const px = loop[i2] + gauss() * 30;
      const py = loop[i2 + 1] + gauss() * 30;
      if (isLandAtWorld(px, py)) {
        person.x = Math.round(px * 10) / 10;
        person.y = Math.round(py * 10) / 10;
      }
    }
  }
  characters.push(person);
}

characters.forEach((c, i) => {
  c.id = i;
});

// ---------------------------------------------------------------- countries out

const countryOut = COUNTRIES.map((c, i) => {
  const provinceIds = provinces.filter((p) => p.countryId === i).map((p) => p.id);
  const cityIds = cities.filter((ci) => ci.countryId === i).map((ci) => ci.id);
  const capitalCity = cities.find((ci) => ci.countryId === i && ci.capital);
  const pop = provinceIds.reduce((sum, id) => sum + (provinceById.get(id)?.pop ?? 0), 0);
  const shapes = countryShapes.get(i) ?? [];
  return {
    id: i,
    name: c.name,
    adjective: c.adjective,
    color: c.color,
    capitalCityId: capitalCity ? capitalCity.id : -1,
    capitalProvinceId: countryCapitalProvince[i],
    pop,
    provinces: provinceIds,
    cities: cityIds,
    loops: cleanLoops(shapes, 4000)
  };
});

const landLoops = cleanLoops(landShapes.get(0) ?? [], 2600);

const out = {
  version: 1,
  seed: SEED,
  name: 'The Old World',
  year: 1846,
  month: 'May',
  width: W,
  height: H,
  playerId: player.id,
  countries: countryOut,
  provinces: provinces.map((p) => ({
    id: p.id,
    name: p.name,
    countryId: p.countryId,
    terrain: p.terrain,
    capital: p.capital,
    pop: p.pop,
    x: p.x,
    y: p.y,
    bbox: p.bbox.map((v) => Math.round(v * 10) / 10),
    cities: p.cities,
    loops: p.loops
  })),
  cities: cities.map((c) => ({
    id: c.id,
    name: c.name,
    provinceId: c.provinceId,
    countryId: c.countryId,
    x: c.x,
    y: c.y,
    pop: c.pop,
    capital: c.capital
  })),
  characters,
  landLoops
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));

const size = fs.statSync(OUT).size;
console.log('world written');
console.log('  provinces: ' + provinces.length);
console.log('  cities:    ' + cities.length);
console.log('  characters:' + characters.length);
console.log('  countries: ' + countryOut.length);
console.log('  size:      ' + (size / 1024).toFixed(0) + ' KB');
console.log('  player:    ' + player.name + ' in ' + (cities[playerHome.id]?.name ?? '?') + ' (' + out.countries[playersCountry].name + ')');
