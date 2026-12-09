export type Terrain = 'plains' | 'hills' | 'mountains' | 'forest' | 'marsh' | 'desert' | 'tundra';

export interface Country {
  id: number;
  name: string;
  adjective: string;
  color: string;
  capitalCityId: number;
  capitalProvinceId: number;
  pop: number;
  provinces: number[];
  cities: number[];
  loops: number[][];
}

export interface Province {
  id: number;
  name: string;
  countryId: number;
  terrain: Terrain;
  capital: boolean;
  pop: number;
  x: number;
  y: number;
  bbox: [number, number, number, number];
  cities: number[];
  loops: number[][];
}

export interface City {
  id: number;
  name: string;
  provinceId: number;
  countryId: number;
  x: number;
  y: number;
  pop: number;
  capital: boolean;
}

export interface Character {
  id: number;
  name: string;
  age: number;
  occupation: string;
  cityId: number;
  provinceId: number;
  countryId: number;
  x: number;
  y: number;
  wealth: number;
  friend: boolean;
  player: boolean;
}

export interface World {
  version: number;
  seed: number;
  name: string;
  year: number;
  month: string;
  width: number;
  height: number;
  playerId: number;
  countries: Country[];
  provinces: Province[];
  cities: City[];
  characters: Character[];
  landLoops: number[][];
}
