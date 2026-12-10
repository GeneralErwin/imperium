// Builds src/world/world-1845.json: a small 1846 scenario with only the United
// States and Mexico. The northern Mexican provinces are the land the United
// States bought in 1848 and fought over in 1846.
//
// Run `node scripts/scenario-1845.mjs` after the main world exists.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src', 'world', 'world.json');
const OUT = path.join(HERE, '..', 'src', 'world', 'world-1845.json');

const source = JSON.parse(fs.readFileSync(SRC, 'utf8'));

const round1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const USA = source.countries.find((c) => c.name === 'United States of America');
const MEX = source.countries.find((c) => c.name === 'Mexico');
if (!USA || !MEX) throw new Error('United States and Mexico are missing from world.json');

const CESSION = ['California', 'Nevada', 'Utah', 'Arizona', 'New Mexico'];
// Alaska was Russian and Hawaii was its own kingdom in 1846.
const EXCLUDE = ['Alaska', 'Hawaii'];

// ---------------------------------------------------------------- provinces

const usaProvinces = USA.provinces
  .map((id) => source.provinces[id])
  .filter((p) => !EXCLUDE.includes(p.name));
const mexProvinces = MEX.provinces.map((id) => source.provinces[id]);
const ceded = usaProvinces.filter((p) => CESSION.includes(p.name));
const usaKept = usaProvinces.filter((p) => !CESSION.includes(p.name));

const provinceOrder = [...usaKept, ...mexProvinces, ...ceded];
const provinceId = new Map();
provinceOrder.forEach((p, i) => provinceId.set(p.id, i));

const cessionNew = ceded.map((p) => provinceId.get(p.id));

// ---------------------------------------------------------------- cities

const allCities = [...USA.cities.map((id) => source.cities[id]), ...MEX.cities.map((id) => source.cities[id])]
  .map((c) => ({ ...c, newProvince: provinceId.get(c.provinceId) }))
  .filter((c) => c.newProvince !== undefined)
  .sort((a, b) => a.id - b.id);

const cityId = new Map();
allCities.forEach((c, i) => cityId.set(c.id, i));

const cityPopScale = (oldCountryId) => (oldCountryId === USA.id ? 0.02 : 0.015);

const cities = allCities.map((c, i) => {
  const province = provinceOrder[c.newProvince];
  const isCeded = ceded.some((p) => p.id === c.provinceId);
  const countryId = isCeded ? 1 : province.countryId === USA.id ? 0 : 1;
  return {
    id: i,
    name: c.name,
    provinceId: c.newProvince,
    countryId,
    x: c.x,
    y: c.y,
    pop: Math.max(90, Math.round(c.pop * cityPopScale(c.countryId))),
    capital: c.capital
  };
});

// The capital is Washington, which Natural Earth leaves out as its own place.
const baltimore = cities.find((c) => c.name === 'Baltimore');
if (!baltimore) throw new Error('Baltimore is missing, cannot place Washington');
const washingtonDC = {
  id: cities.length,
  name: 'Washington',
  provinceId: baltimore.provinceId,
  countryId: 0,
  x: 1171.5,
  y: 581.5,
  pop: 23000,
  capital: true
};
cities.push(washingtonDC);

// ---------------------------------------------------------------- provinces out

const provinces = provinceOrder.map((p, i) => {
  const isCeded = ceded.some((c) => c.id === p.id);
  const countryId = isCeded ? 1 : p.countryId === USA.id ? 0 : 1;
  const provinceCities = cities.filter((c) => c.provinceId === i).map((c) => c.id);
  return {
    id: i,
    name: p.name,
    countryId,
    terrain: p.terrain,
    capital: p.capital,
    pop: Math.max(400, Math.round(p.pop * (p.countryId === USA.id ? 0.02 : 0.015))),
    x: p.x,
    y: p.y,
    bbox: p.bbox,
    cities: provinceCities,
    loops: p.loops
  };
});

// ---------------------------------------------------------------- countries

const usaProvinceIds = provinces.filter((p) => p.countryId === 0).map((p) => p.id);
const mexProvinceIds = provinces.filter((p) => p.countryId === 1).map((p) => p.id);
const usaCityIds = cities.filter((c) => c.countryId === 0).map((c) => c.id);
const mexCityIds = cities.filter((c) => c.countryId === 1).map((c) => c.id);

const findCity = (names) => {
  for (const name of names) {
    const city = cities.find((c) => c.name === name);
    if (city) return city;
  }
  return cities[0];
};

const washington = findCity(['Washington']);
const mexicoCity = findCity(['Mexico City', 'Ciudad de México', 'Distrito Federal', 'Puebla']);

const usaCapitalProvince = provinces[washington.provinceId];

const isContinental = (loop) => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < loop.length; i += 2) {
    x0 = Math.min(x0, loop[i]);
    x1 = Math.max(x1, loop[i]);
    y0 = Math.min(y0, loop[i + 1]);
    y1 = Math.max(y1, loop[i + 1]);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return cx > 600 && cx < 1310 && cy > 455 && cy < 765;
};

const countries = [
  {
    ...USA,
    id: 0,
    name: 'United States',
    adjective: 'American',
    color: '#7d93a9',
    capitalCityId: washington.id,
    capitalProvinceId: washington.provinceId,
    pop: 17120000,
    provinces: usaProvinceIds,
    cities: usaCityIds,
    loops: USA.loops.filter(isContinental),
    labelX: 990,
    labelY: 610
  },
  {
    ...MEX,
    id: 1,
    name: 'Mexico',
    adjective: 'Mexican',
    color: '#ab7d63',
    capitalCityId: mexicoCity.id,
    capitalProvinceId: mexicoCity.provinceId,
    pop: 7000000,
    provinces: mexProvinceIds,
    cities: mexCityIds,
    loops: MEX.loops,
    labelX: mexicoCity.x + 60,
    labelY: mexicoCity.y + 40
  }
];

// ---------------------------------------------------------------- people

const ANGLO = {
  given: [
    'John', 'William', 'James', 'Henry', 'Thomas', 'Samuel', 'Robert', 'George', 'Charles', 'Edward',
    'Daniel', 'Joseph', 'Andrew', 'Benjamin', 'Isaac', 'Nathan', 'Elias', 'Jacob', 'Michael', 'Peter',
    'Francis', 'Alexander', 'Silas', 'Levi'
  ],
  family: [
    'Smith', 'Brown', 'Davis', 'Miller', 'Wilson', 'Clark', 'Harris', 'Turner', 'Walker', 'Reed',
    'Brooks', 'Carter', 'Hughes', 'Foster', 'Gray', 'Bennett', 'Cooper', 'Morgan', 'Parker', 'Ward',
    'Ellis', 'Hayes', 'Stone', 'Pierce'
  ]
};

const MEXICAN = {
  given: [
    'José', 'Juan', 'Antonio', 'Francisco', 'Manuel', 'Pedro', 'Miguel', 'Rafael', 'Ramón', 'Agustín',
    'Mariano', 'Vicente', 'Ignacio', 'Lorenzo', 'Salvador', 'Diego', 'Andrés', 'Joaquín', 'Lucas', 'Emilio',
    'Nicolás', 'Valentín', 'Benito', 'Guadalupe'
  ],
  family: [
    'García', 'Hernández', 'López', 'Martínez', 'González', 'Pérez', 'Sánchez', 'Ramírez', 'Torres', 'Flores',
    'Rivera', 'Gómez', 'Díaz', 'Vázquez', 'Romero', 'Mendoza', 'Castillo', 'Herrera', 'Ortega', 'Aguilar',
    'Castro', 'Vargas', 'Rojas', 'Salazar'
  ]
};

const OCCUPATIONS = [
  ['farmer', 18], ['labourer', 10], ['clerk', 7], ['shopkeeper', 5], ['servant', 6],
  ['soldier', 6], ['teacher', 4], ['blacksmith', 4], ['merchant', 4], ['carpenter', 4],
  ['sailor', 3], ['doctor', 2], ['lawyer', 2], ['printer', 2], ['surveyor', 2],
  ['politician', 2], ['student', 3], ['retired', 3]
];

let seed = 0x51a7c3d9;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(rnd() * list.length)];
const gauss = () => {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const weightedCity = (countryId) => {
  const pool = cities.filter((c) => c.countryId === countryId);
  const total = pool.reduce((a, b) => a + b.pop, 0);
  let r = rnd() * total;
  for (const city of pool) {
    r -= city.pop;
    if (r <= 0) return city;
  }
  return pool[pool.length - 1];
};

const people = [];
const usedNames = new Set();

function person(city, countryId, isPlayer) {
  const pool = countryId === 0 ? ANGLO : MEXICAN;
  let name = '';
  for (let tries = 0; tries < 20; tries++) {
    const candidate = `${pick(pool.given)} ${pick(pool.family)}`;
    if (!usedNames.has(candidate)) {
      name = candidate;
      usedNames.add(candidate);
      break;
    }
  }
  if (!name) name = `${pick(pool.given)} ${pick(pool.family)} ${people.length}`;

  const province = provinces[city.provinceId];
  let x = city.x;
  let y = city.y;
  if (!isPlayer) {
    for (let tries = 0; tries < 8; tries++) {
      const px = city.x + gauss() * 16;
      const py = city.y + gauss() * 16;
      const b = province.bbox;
      if (px > b[0] && px < b[2] && py > b[1] && py < b[3]) {
        x = px;
        y = py;
        break;
      }
    }
  }
  return {
    id: -1,
    name,
    age: isPlayer ? 31 : 18 + Math.floor(rnd() * 46),
    occupation: isPlayer ? 'lawyer' : weightedOccupation(),
    cityId: city.id,
    provinceId: city.provinceId,
    countryId,
    x: round1(x),
    y: round1(y),
    wealth: Math.round(clamp(0.08 + gauss() * 0.18 + (isPlayer ? 0.2 : 0), 0.02, 0.95) * 100) / 100,
    friend: false,
    player: isPlayer
  };
}

function weightedOccupation() {
  const total = OCCUPATIONS.reduce((a, b) => a + b[1], 0);
  let r = rnd() * total;
  for (const [name, weight] of OCCUPATIONS) {
    r -= weight;
    if (r <= 0) return name;
  }
  return OCCUPATIONS[0][0];
}

const player = person(washington, washington.countryId, true);
people.push(player);

// A small circle in the capital and nearby towns.
const nearby = cities
  .filter((c) => c.id !== washington.id && c.countryId === washington.countryId)
  .sort((a, b) => Math.hypot(a.x - washington.x, a.y - washington.y) - Math.hypot(b.x - washington.x, b.y - washington.y));
let friendsMade = 0;
for (const city of [washington, ...nearby.slice(0, 3)]) {
  const count = city.id === washington.id ? 5 : 1;
  for (let i = 0; i < count && friendsMade < 8; i++) {
    const friend = person(city, city.countryId, false);
    friend.friend = true;
    friend.age = clamp(player.age + Math.floor(gauss() * 7), 20, 62);
    people.push(friend);
    friendsMade++;
  }
}

while (people.length < 1200) {
  const countryId = rnd() < 0.72 ? 0 : 1;
  people.push(person(weightedCity(countryId), countryId, false));
}

people.forEach((p, i) => {
  p.id = i;
});

// ---------------------------------------------------------------- scenery

const BOX = { x0: 60, x1: 1500, y0: 300, y1: 950 };
const inBox = (x, y) => x > BOX.x0 && x < BOX.x1 && y > BOX.y0 && y < BOX.y1;

const lakes = source.lakes.filter((lake) => inBox(lake.x, lake.y));
const seas = source.seas.filter((sea) => inBox(sea.x, sea.y));
const regions = source.regions.filter((region) => {
  const loop = region.loops[0];
  if (!loop || loop.length < 2) return false;
  return inBox(loop[0], loop[1]);
});

// ---------------------------------------------------------------- output

const world = {
  version: 2,
  source: 'Natural Earth 10m/50m, 1846 scenario',
  seed: 18460301,
  name: 'The United States and Mexico',
  year: 1846,
  month: 'March',
  width: 4096,
  height: 2048,
  playerId: 0,
  scenario: {
    id: '1845',
    startYear: 1846,
    startMonth: 2,
    cession: cessionNew,
    offer: 15000000,
    buyer: 0,
    seller: 1,
    economyScale: 0.002,
    moneyScale: 0.05
  },
  countries,
  provinces,
  cities,
  characters: people,
  lakes,
  regions,
  seas,
  landLoops: [...countries[0].loops, ...countries[1].loops]
};

fs.writeFileSync(OUT, JSON.stringify(world));

const size = fs.statSync(OUT).size;
console.log(
  `wrote ${path.basename(OUT)}: ${countries.length} countries, ${provinces.length} provinces, ` +
    `${cities.length} towns, ${people.length} people, ${lakes.length} lakes, ${regions.length} regions, ` +
    `${(size / 1024 / 1024).toFixed(2)} MB`
);
console.log('cession provinces:', ceded.map((p) => `${p.name} (#${provinceId.get(p.id)})`).join(', '));
console.log('player in', washington.name, 'at', washington.x.toFixed(0), washington.y.toFixed(0), 'capital province', usaCapitalProvince.name);
