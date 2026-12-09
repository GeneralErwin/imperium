// Builds src/world/world.json from Natural Earth data (public domain).
// Countries, first level provinces, lakes and seas come from the 10m and 50m
// vector sets. Cities come from the populated places set. People are generated
// around those cities.
//
// Run `node scripts/worldgen.mjs` after the .cache files are in place. They are
// not committed because they are large and easy to download again.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache');
const OUT = path.join(HERE, '..', 'src', 'world', 'world.json');

const W = 4096;
const H = 2048;

const read = (name) => JSON.parse(fs.readFileSync(path.join(CACHE, name), 'utf8'));

const round1 = (v) => Math.round(v * 10) / 10;
const projX = (lon) => ((lon + 180) / 360) * W;
const projY = (lat) => ((90 - lat) / 180) * H;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ---------------------------------------------------------------- geometry

function rdp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const tolSq = tol * tol;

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
      if (lenSq < 1e-12) {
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
    if (maxD > tolSq && idx > 0) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function ringToWorld(ring, tolerance) {
  const pts = [];
  for (const c of ring) pts.push([c[0], c[1]]);
  if (pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) pts.pop();
  }
  if (pts.length < 3) return null;
  const simple = rdp(pts.concat([pts[0]]), tolerance);
  const flat = [];
  let lastX = NaN;
  let lastY = NaN;
  for (const [lon, lat] of simple) {
    const x = round1(projX(lon));
    const y = round1(projY(lat));
    if (x === lastX && y === lastY) continue;
    flat.push(x, y);
    lastX = x;
    lastY = y;
  }
  return flat.length >= 6 ? flat : null;
}

function ringArea(flat) {
  let a = 0;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    a += flat[j] * flat[i + 1] - flat[i] * flat[j + 1];
  }
  return a / 2;
}

function bboxOf(loops) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i += 2) {
      if (loop[i] < x0) x0 = loop[i];
      if (loop[i] > x1) x1 = loop[i];
      if (loop[i + 1] < y0) y0 = loop[i + 1];
      if (loop[i + 1] > y1) y1 = loop[i + 1];
    }
  }
  return [x0, y0, x1, y1];
}

function geometryRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return geometry.coordinates;
  if (geometry.type === 'MultiPolygon') {
    const out = [];
    for (const poly of geometry.coordinates) for (const ring of poly) out.push(ring);
    return out;
  }
  return [];
}

function shapesFor(geometry, tolerance, minArea) {
  const loops = [];
  for (const ring of geometryRings(geometry)) {
    const flat = ringToWorld(ring, tolerance);
    if (!flat) continue;
    if (Math.abs(ringArea(flat)) < minArea) continue;
    loops.push(flat);
  }
  return loops;
}

function pointInLoops(loops, x, y) {
  let inside = false;
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
      const xi = loop[i];
      const yi = loop[i + 1];
      const xj = loop[j];
      const yj = loop[j + 1];
      if (yi > y !== yj > y) {
        const xc = ((xj - xi) * (y - yi)) / (yj - yi) + xi;
        if (x < xc) inside = !inside;
      }
    }
  }
  return inside;
}

function centroidOf(loops) {
  // area weighted centroid of the biggest ring is good enough for labels
  let best = null;
  let bestArea = -1;
  for (const loop of loops) {
    const a = Math.abs(ringArea(loop));
    if (a > bestArea) {
      bestArea = a;
      best = loop;
    }
  }
  if (!best) return [0, 0];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = best.length - 2; i < best.length; j = i, i += 2) {
    const cross = best[j] * best[i + 1] - best[i] * best[j + 1];
    a += cross;
    cx += (best[j] + best[i]) * cross;
    cy += (best[j + 1] + best[i + 1]) * cross;
  }
  if (Math.abs(a) < 1e-9) return [best[0], best[1]];
  return [cx / (3 * a), cy / (3 * a)];
}

// ---------------------------------------------------------------- data

console.log('reading natural earth');
const countriesGeo = read('ne_10m_admin_0_countries.geojson');
const provincesGeo = read('ne_10m_admin_1_states_provinces.geojson');
const citiesGeo = read('ne_50m_populated_places.geojson');
const lakesGeo = read('ne_50m_lakes.geojson');
const seasGeo = read('ne_50m_geography_marine_polys.geojson');
const regionsGeo = read('ne_50m_geography_regions_polys.geojson');

// Muted political tones, the sort of palette a printed atlas would use.
const PALETTE = [
  '#8ea3bb',
  '#a99bc0',
  '#c0a878',
  '#ad8079',
  '#93ab8b',
  '#7d9f99',
  '#b0b083',
  '#c6b198',
  '#96879f',
  '#8898a4',
  '#c4a869',
  '#b89191',
  '#93a18c'
];

// ---------------------------------------------------------------- countries

const countries = [];
const countryByCode = new Map();

for (const f of countriesGeo.features) {
  const p = f.properties;
  const loops = shapesFor(f.geometry, 0.03, 30);
  if (!loops.length) continue;
  const code = p.ADM0_A3 || p.ISO_A3 || String(countries.length);
  const id = countries.length;
  const isIce = /Antarctica/i.test(p.NAME || '');
  const color = isIce
    ? '#e0e1d6'
    : PALETTE[(Number(p.MAPCOLOR13) || 1) - 1] ?? PALETTE[0];
  const country = {
    id,
    code,
    name: p.NAME || p.ADMIN || code,
    continent: p.CONTINENT || '',
    subregion: p.SUBREGION || '',
    color,
    pop: Math.max(0, Number(p.POP_EST) || 0),
    labelX: p.LABEL_X != null ? round1(projX(p.LABEL_X)) : 0,
    labelY: p.LABEL_Y != null ? round1(projY(p.LABEL_Y)) : 0,
    loops,
    bbox: bboxOf(loops),
    provinces: [],
    cities: []
  };
  countries.push(country);
  if (!countryByCode.has(code)) countryByCode.set(code, country);
}

// Some first level units point at a code with no admin-0 feature (breakaways,
// small dependencies). Give those their own entry so every province has an owner.
function countryForUnit(props) {
  const code = props.adm0_a3 || props.sov_a3;
  const found = code ? countryByCode.get(code) : null;
  if (found) return found;
  const id = countries.length;
  const country = {
    id,
    code: code || 'UNK' + id,
    name: props.admin || props.geonunit || 'Unclaimed',
    continent: '',
    subregion: '',
    color: PALETTE[(id * 5) % PALETTE.length],
    pop: 0,
    labelX: 0,
    labelY: 0,
    loops: [],
    bbox: [0, 0, 0, 0],
    provinces: [],
    cities: []
  };
  countries.push(country);
  countryByCode.set(code || country.code, country);
  return country;
}

// ---------------------------------------------------------------- provinces

const provinces = [];
for (const f of provincesGeo.features) {
  const p = f.properties;
  const loops = shapesFor(f.geometry, 0.032, 12);
  if (!loops.length) continue;
  const country = countryForUnit(p);
  const bbox = bboxOf(loops);
  const name = (p.name || p.name_alt || p.admin || 'District').trim();
  provinces.push({
    id: provinces.length,
    name,
    countryId: country.id,
    terrain: 'plains',
    capital: false,
    pop: 0,
    x: p.longitude != null ? round1(projX(p.longitude)) : round1((bbox[0] + bbox[2]) / 2),
    y: p.latitude != null ? round1(projY(p.latitude)) : round1((bbox[1] + bbox[3]) / 2),
    bbox,
    cities: [],
    loops
  });
  country.provinces.push(provinces.length - 1);
}

// ---------------------------------------------------------------- cities

const cityFeatures = citiesGeo.features
  .map((f) => f.properties)
  .filter((p) => p.LATITUDE != null && p.LONGITUDE != null)
  .filter((p) => (Number(p.POP_MAX) || 0) > 0 || Number(p.ADM0CAP) === 1);

const cities = [];
const provinceBoxes = provinces.map((p) => p.bbox);

function provinceAt(x, y) {
  for (let i = 0; i < provinces.length; i++) {
    const b = provinceBoxes[i];
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    if (pointInLoops(provinces[i].loops, x, y)) return provinces[i];
  }
  return null;
}

const seenCity = new Set();

for (const p of cityFeatures) {
  const name = (p.NAME || p.NAMEASCII || '').trim();
  if (!name) continue;
  const x = round1(projX(p.LONGITUDE));
  const y = round1(projY(p.LATITUDE));
  const province = provinceAt(x, y);
  if (!province) continue;

  const key = name + ':' + province.id;
  if (seenCity.has(key)) continue;
  seenCity.add(key);

  const isCapital = Number(p.ADM0CAP) === 1;
  const pop = Math.max(2000, Math.round(Number(p.POP_MAX) || 12000));
  const city = {
    id: cities.length,
    name,
    provinceId: province.id,
    countryId: province.countryId,
    x,
    y,
    pop,
    capital: isCapital
  };
  cities.push(city);
  province.cities.push(city.id);
  countries[province.countryId].cities.push(city.id);
  if (province.cities.length === 1) province.pop = 0;
}

// ---------------------------------------------------------------- numbers

const TERRAIN_BY_LAT = (lat) => {
  const a = Math.abs(lat);
  if (a > 66) return 'tundra';
  if (a > 55) return 'forest';
  if (a > 42) return 'plains';
  if (a > 33) return 'hills';
  if (a > 20) return 'desert';
  return 'rainforest';
};

for (const province of provinces) {
  const lat = 90 - ((province.y / H) * 180);
  province.terrain = TERRAIN_BY_LAT(lat);
  const area = Math.abs(ringArea(province.loops[0] ?? [])) / (W * H);
  const own = province.cities.reduce((sum, id) => sum + cities[id].pop, 0);
  province.pop = own > 0 ? Math.round(own * 2.4) : Math.round(area * 240e6);
}

for (const country of countries) {
  if (country.pop <= 0) {
    country.pop = country.provinces.reduce((sum, id) => sum + provinces[id].pop, 0);
  }
  if (!country.provinces.length) continue;
  // capital province: the one holding the capital city, else the biggest
  const capitalCity = country.cities.map((id) => cities[id]).find((c) => c.capital);
  const holder = capitalCity ? provinces[capitalCity.provinceId] : null;
  const fallback = country.provinces
    .map((id) => provinces[id])
    .sort((a, b) => b.pop - a.pop)[0];
  const chosen = holder ?? fallback;
  if (chosen) chosen.capital = true;
  country.capitalCityId = capitalCity ? capitalCity.id : -1;
  country.capitalProvinceId = chosen ? chosen.id : -1;
  if (!country.labelX) {
    const big = country.provinces.map((id) => provinces[id]).sort((a, b) => b.pop - a.pop)[0];
    if (big) {
      country.labelX = big.x;
      country.labelY = big.y;
    }
  }
}

// ---------------------------------------------------------------- water

const lakes = [];
for (const f of lakesGeo.features) {
  const loops = shapesFor(f.geometry, 0.02, 40);
  if (!loops.length) continue;
  const c = centroidOf(loops);
  lakes.push({ name: f.properties.name || '', x: round1(c[0]), y: round1(c[1]), loops });
}

// Named physical regions: mountains, deserts, plateaus. They give the land
// some relief without a heightmap.
const REGION_KINDS = new Set([
  'Range/mtn', 'Desert', 'Plateau', 'Tundra', 'Plain', 'Basin',
  'Wetlands', 'Foothills', 'Valley', 'Lowland'
]);

const regions = [];
for (const f of regionsGeo.features) {
  const kind = f.properties.FEATURECLA;
  if (!REGION_KINDS.has(kind)) continue;
  const loops = shapesFor(f.geometry, 0.06, 90);
  if (!loops.length) continue;
  regions.push({ kind, loops });
}

const seas = [];
for (const f of seasGeo.features) {
  const p = f.properties;
  if (!p.name) continue;
  const c = centroidOf(shapesFor(f.geometry, 0.2, 0));
  const lx = p.label_x != null ? projX(p.label_x) : c[0];
  const ly = p.label_y != null ? projY(p.label_y) : c[1];
  seas.push({
    name: p.name,
    x: round1(lx),
    y: round1(ly),
    rank: Number(p.scalerank) || 6
  });
}

// ---------------------------------------------------------------- people

const NAME_POOLS = {
  anglo: {
    given: ['James', 'Margaret', 'Oliver', 'Charlotte', 'Thomas', 'Eleanor', 'William', 'Grace', 'Daniel', 'Ruth', 'Patrick', 'Alice', 'Sean', 'Nora'],
    family: ['Whitfield', 'Hale', 'Brennan', 'Carter', 'Mercer', 'Doyle', 'Foster', 'Quinn', 'Lambert', 'Sutton', 'Hayes', 'Barlow', 'Reid', 'Mason']
  },
  latin: {
    given: ['Mateo', 'Sofía', 'Luis', 'Camila', 'Diego', 'Valeria', 'Andrés', 'Lucía', 'Carlos', 'Mariana', 'Javier', 'Paula', 'Rafael', 'Elena'],
    family: ['Navarro', 'Rivera', 'Fuentes', 'Cabrera', 'Ortiz', 'Salazar', 'Ibarra', 'Pineda', 'Cordero', 'Vargas', 'Aguilar', 'Reyes', 'Molina', 'Castro']
  },
  germanic: {
    given: ['Lukas', 'Anna', 'Felix', 'Klara', 'Moritz', 'Johanna', 'Stefan', 'Greta', 'Tobias', 'Lena', 'Matthias', 'Ida', 'Jonas', 'Emma'],
    family: ['Brandt', 'Keller', 'Vogel', 'Hartmann', 'Schulz', 'Wagner', 'Krause', 'Neumann', 'Berger', 'Fischer', 'Lorenz', 'Seidel', 'Busch', 'Roth']
  },
  slavic: {
    given: ['Marek', 'Zofia', 'Piotr', 'Ivana', 'Tomáš', 'Lena', 'Dmitri', 'Katya', 'Andrei', 'Milena', 'Pavel', 'Olena', 'Nikola', 'Svetla'],
    family: ['Kowalski', 'Novak', 'Petrov', 'Horák', 'Ivanov', 'Mazur', 'Dvořák', 'Sokolov', 'Babič', 'Zielinski', 'Kováč', 'Popov', 'Jurić', 'Witek']
  },
  nordic: {
    given: ['Erik', 'Ingrid', 'Lars', 'Sigrid', 'Nils', 'Astrid', 'Anders', 'Freja', 'Magnus', 'Linnea', 'Johan', 'Tove', 'Henrik', 'Maja'],
    family: ['Lindqvist', 'Berg', 'Sandvik', 'Holm', 'Nyholm', 'Dahl', 'Strand', 'Ek', 'Aalto', 'Hedlund', 'Vik', 'Sørensen', 'Lund', 'Björk']
  },
  turkic: {
    given: ['Emre', 'Zeynep', 'Kerem', 'Elif', 'Burak', 'Selin', 'Mert', 'Deniz', 'Onur', 'Ayşe', 'Cem', 'Defne', 'Tolga', 'İpek'],
    family: ['Yılmaz', 'Demir', 'Kaya', 'Şahin', 'Çelik', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Koç', 'Kurt', 'Polat', 'Erdem', 'Aksoy']
  },
  arabic: {
    given: ['Omar', 'Layla', 'Yousef', 'Nour', 'Karim', 'Salma', 'Tariq', 'Hana', 'Faris', 'Rania', 'Zaid', 'Mariam', 'Sami', 'Dalia'],
    family: ['Haddad', 'Nasser', 'Khalil', 'Saleh', 'Mansour', 'Aziz', 'Rahman', 'Farah', 'Hamdan', 'Sabbagh', 'Darwish', 'Fahmy', 'Barakat', 'Jaber']
  },
  african: {
    given: ['Kwame', 'Amara', 'Tunde', 'Nia', 'Sipho', 'Zola', 'Kofi', 'Imani', 'Chidi', 'Thandi', 'Musa', 'Ayo', 'Femi', 'Lindiwe'],
    family: ['Mensah', 'Okafor', 'Dlamini', 'Nkosi', 'Adebayo', 'Mwangi', 'Diallo', 'Traoré', 'Banda', 'Owusu', 'Mbeki', 'Kamau', 'Sow', 'Nnamdi']
  },
  south_asian: {
    given: ['Aarav', 'Priya', 'Rohan', 'Ananya', 'Vikram', 'Meera', 'Aditya', 'Kavya', 'Nikhil', 'Isha', 'Rahul', 'Divya', 'Sanjay', 'Neha'],
    family: ['Sharma', 'Iyer', 'Patel', 'Gupta', 'Reddy', 'Nair', 'Chowdhury', 'Bose', 'Rao', 'Mehta', 'Singh', 'Kulkarni', 'Das', 'Joshi']
  },
  east_asian: {
    given: ['Wei', 'Mei', 'Hiroshi', 'Yuki', 'Jun', 'Aiko', 'Minho', 'Sora', 'Chen', 'Lian', 'Haruto', 'Yuna', 'Kai', 'Rin'],
    family: ['Zhang', 'Wang', 'Tanaka', 'Sato', 'Kim', 'Park', 'Li', 'Liu', 'Wu', 'Yamamoto', 'Choi', 'Xu', 'Nakamura', 'Han']
  },
  se_asia: {
    given: ['Arif', 'Sari', 'Nguyen', 'Linh', 'Somchai', 'Mali', 'Bayu', 'Thao', 'Ahmad', 'Putri', 'Minh', 'Anh', 'Rizal', 'Dewi'],
    family: ['Santos', 'Rahman', 'Tran', 'Nguyen', 'Susanto', 'Chai', 'Putra', 'Pham', 'Hakim', 'Wijaya', 'Le', 'Sukarno', 'Lim', 'Boonmee']
  }
};

function poolFor(country) {
  const iso = country.code;
  const sub = country.subregion;
  const cont = country.continent;
  if (['GBR', 'IRL', 'USA', 'CAN', 'AUS', 'NZL'].includes(iso)) return NAME_POOLS.anglo;
  if (['DEU', 'AUT', 'CHE', 'NLD', 'BEL', 'LUX'].includes(iso)) return NAME_POOLS.germanic;
  if (['SWE', 'NOR', 'DNK', 'FIN', 'ISL'].includes(iso)) return NAME_POOLS.nordic;
  if (['TUR', 'AZE', 'KAZ', 'UZB', 'TKM', 'KGZ', 'TJK', 'MNG'].includes(iso)) return NAME_POOLS.turkic;
  if (/South America|Central America|Caribbean/.test(sub)) return NAME_POOLS.latin;
  if (['ESP', 'PRT', 'ITA', 'FRA', 'ROU', 'MDA', 'GRC'].includes(iso)) return NAME_POOLS.latin;
  if (/Eastern Europe|Central Europe/.test(sub)) return NAME_POOLS.slavic;
  if (/Western Asia|Northern Africa/.test(sub)) return NAME_POOLS.arabic;
  if (/Southern Asia/.test(sub)) return NAME_POOLS.south_asian;
  if (/Eastern Asia/.test(sub)) return NAME_POOLS.east_asian;
  if (/South-Eastern Asia/.test(sub)) return NAME_POOLS.se_asia;
  if (/Africa/.test(cont)) return NAME_POOLS.african;
  if (/Europe/.test(cont)) return NAME_POOLS.germanic;
  return NAME_POOLS.anglo;
}

const OCCUPATIONS = [
  ['teacher', 6], ['clerk', 8], ['shopkeeper', 6], ['nurse', 5], ['driver', 6],
  ['engineer', 4], ['student', 6], ['civil servant', 4], ['accountant', 3],
  ['mechanic', 5], ['doctor', 2], ['lawyer', 2], ['journalist', 2],
  ['factory worker', 7], ['farmer', 9], ['soldier', 4], ['police officer', 3],
  ['software developer', 3], ['politician', 2], ['shop assistant', 5],
  ['construction worker', 5], ['retired', 4]
];

// Deterministic seed for people too, so the same world gives the same cast.
let seedState = 0x9e3779b9;
function rnd() {
  seedState |= 0;
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pick(list) {
  return list[Math.floor(rnd() * list.length)];
}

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

function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const characters = [];
const CHAR_COUNT = 1400;

const cityWeights = cities.map((c) => c.pop);
const cityTotal = cityWeights.reduce((a, b) => a + b, 0);

function randomCity() {
  let r = rnd() * cityTotal;
  for (let i = 0; i < cities.length; i++) {
    r -= cityWeights[i];
    if (r <= 0) return cities[i];
  }
  return cities[cities.length - 1];
}

function personAt(city, isPlayer) {
  const country = countries[city.countryId];
  const pool = poolFor(country);
  const name = pick(pool.given) + ' ' + pick(pool.family);
  const province = provinces[city.provinceId];
  let x = city.x;
  let y = city.y;
  if (!isPlayer) {
    for (let tries = 0; tries < 8; tries++) {
      const px = city.x + gauss() * 14;
      const py = city.y + gauss() * 14;
      const b = province.bbox;
      if (px > b[0] && px < b[2] && py > b[1] && py < b[3]) {
        x = px;
        y = py;
        break;
      }
    }
  } else {
    x = city.x + 6;
    y = city.y - 5;
  }
  return {
    id: -1,
    name,
    age: isPlayer ? 27 : 18 + Math.floor(rnd() * 50),
    occupation: isPlayer ? 'civil servant' : pickWeighted(OCCUPATIONS),
    cityId: city.id,
    provinceId: city.provinceId,
    countryId: city.countryId,
    x: round1(x),
    y: round1(y),
    wealth: Math.round(clamp(0.1 + gauss() * 0.16 + (isPlayer ? 0.1 : 0), 0.02, 1) * 100) / 100,
    friend: false,
    player: isPlayer
  };
}

// The player starts in Istanbul. Change this line to start somewhere else.
const homeCity =
  cities.find((c) => c.name === 'Istanbul') ??
  cities.find((c) => c.name === 'Ankara') ??
  cities.find((c) => c.capital) ??
  cities[0];

const player = personAt(homeCity, true);
characters.push(player);

// friends are people from the same town, then nearby towns
const homeProvince = provinces[homeCity.provinceId];
const nearby = cities
  .filter((c) => c.id !== homeCity.id)
  .map((c) => {
    const p = provinces[c.provinceId];
    const d = p.countryId === homeProvince.countryId ? 1 : 0;
    return { city: c, score: d * 1e9 - Math.hypot(c.x - homeCity.x, c.y - homeCity.y) };
  })
  .sort((a, b) => b.score - a.score);

let friendsMade = 0;
for (const { city } of nearby) {
  if (friendsMade >= 9) break;
  const count = city.id === homeCity.id ? 4 : 1;
  for (let i = 0; i < count && friendsMade < 9; i++) {
    const p = personAt(city, false);
    p.friend = true;
    p.age = clamp(player.age + Math.floor(gauss() * 7), 20, 68);
    characters.push(p);
    friendsMade++;
  }
}

while (characters.length < CHAR_COUNT) {
  characters.push(personAt(randomCity(), false));
}

characters.forEach((c, i) => {
  c.id = i;
});

// ---------------------------------------------------------------- output

const landLoops = [];
for (const country of countries) for (const loop of country.loops) landLoops.push(loop);

const out = {
  version: 2,
  source: 'Natural Earth',
  name: 'The World',
  year: 2026,
  month: 'January',
  width: W,
  height: H,
  playerId: player.id,
  countries: countries.map((c) => ({
    id: c.id,
    name: c.name,
    adjective: c.name,
    color: c.color,
    capitalCityId: c.capitalCityId ?? -1,
    capitalProvinceId: c.capitalProvinceId ?? -1,
    pop: Math.round(c.pop),
    provinces: c.provinces,
    cities: c.cities,
    loops: c.loops,
    labelX: c.labelX,
    labelY: c.labelY
  })),
  provinces: provinces.map((p) => ({
    id: p.id,
    name: p.name,
    countryId: p.countryId,
    terrain: p.terrain,
    capital: p.capital,
    pop: p.pop,
    x: p.x,
    y: p.y,
    bbox: p.bbox.map(round1),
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
  lakes: lakes.map((l) => ({ name: l.name, x: l.x, y: l.y, loops: l.loops })),
  regions,
  seas,
  landLoops
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));

const size = fs.statSync(OUT).size;
const points = provinces.reduce((n, p) => n + p.loops.reduce((m, l) => m + l.length / 2, 0), 0);
console.log('world written');
console.log('  countries: ' + countries.length);
console.log('  provinces: ' + provinces.length + ' (' + points + ' points)');
console.log('  cities:    ' + cities.length);
console.log('  people:    ' + characters.length);
console.log('  lakes:     ' + lakes.length + '  seas: ' + seas.length + '  regions: ' + regions.length);
console.log('  size:      ' + (size / 1024 / 1024).toFixed(2) + ' MB');
console.log('  player:    ' + player.name + ' in ' + homeCity.name + ', ' + countries[homeCity.countryId].name);
