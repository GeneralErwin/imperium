import type { Character, Country, Province, World } from '../world/types';
import { scaleOf, worldToScreen, type Camera } from './camera';

export type Layer = 'all' | 'friends' | 'one' | 'none';
export interface Selection {
  kind: 'province' | 'city' | 'character' | 'country' | 'business';
  id: number;
}

export interface FirmMark {
  id: number;
  x: number;
  y: number;
  name: string;
  own: boolean;
}

export interface ViewState {
  camera: Camera;
  hover: Selection | null;
  selected: Selection | null;
  layer: Layer;
  focusId: number | null;
  firms?: FirmMark[];
}

export interface FrameStats {
  provinces: number;
  characters: number;
  ms: number;
}

// An old atlas: layered teal sea, warm parchment land, dusty country tints,
// sepia ink. The sea carries the scene, so the land reads against it.
const SEA_TOP = '#4c7268';
const SEA_MID = '#33565a';
const SEA_BOTTOM = '#1f363d';
const SEA_SHADOW = 'rgba(24,40,44,0.55)';
const COAST_INK = 'rgba(52,38,20,0.92)';
const HALO = 'rgba(247,238,216,0.75)';
const SEA_EDGE = 'rgba(168,199,176,0.55)';
const SAND_EDGE = 'rgba(238,220,172,0.38)';
const LAND = '#d9c49a';

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function shade(hex: string, mul: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * mul)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// Tints for the named physical regions, kept faint so the political colours
// stay readable.
const REGION_TINT: Record<string, string> = {
  'Range/mtn': 'rgba(94,70,40,0.22)',
  Desert: 'rgba(216,172,96,0.26)',
  Plateau: 'rgba(166,138,90,0.16)',
  Tundra: 'rgba(224,230,220,0.3)',
  Plain: 'rgba(196,184,112,0.09)',
  Basin: 'rgba(132,114,80,0.12)',
  Wetlands: 'rgba(74,124,94,0.2)',
  Foothills: 'rgba(124,98,62,0.14)',
  Valley: 'rgba(104,118,78,0.11)',
  Lowland: 'rgba(134,152,96,0.1)'
};

function pathFromLoops(loops: number[][]): Path2D {
  const path = new Path2D();
  for (const loop of loops) {
    if (loop.length < 4) continue;
    path.moveTo(loop[0], loop[1]);
    for (let i = 2; i < loop.length; i += 2) path.lineTo(loop[i], loop[i + 1]);
    path.closePath();
  }
  return path;
}

/** Small seeded random, used once for the paper grain. */
function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MapRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: World;
  private dpr = 1;
  private viewW = 1;
  private viewH = 1;

  private provincePaths = new Map<number, Path2D>();
  private provinceFills = new Map<number, string>();
  private countryPaths = new Map<number, Path2D>();
  private countryBoxes = new Map<number, number[]>();
  private provinceBorderPath = new Path2D();
  private countryBorderPath = new Path2D();
  private lakePath = new Path2D();
  private landPath = new Path2D();
  private regionShapes: Array<{ path: Path2D; tint: string; bbox: number[] }> = [];

  private seaGradient: CanvasGradient | null = null;
  private vignette: CanvasGradient | null = null;
  private grain: CanvasPattern | null = null;

  constructor(canvas: HTMLCanvasElement, world: World) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.canvas = canvas;
    this.ctx = ctx;
    this.world = world;
    this.buildGeometry();
    this.grain = this.makeGrain();
    this.resize();
  }

  private buildGeometry(): void {
    const rand = seededRandom(9);

    for (const country of this.world.countries) {
      const path = pathFromLoops(country.loops);
      this.countryPaths.set(country.id, path);
      this.countryBorderPath.addPath(path);
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const loop of country.loops) {
        const p = new Path2D();
        p.moveTo(loop[0], loop[1]);
        for (let i = 2; i < loop.length; i += 2) p.lineTo(loop[i], loop[i + 1]);
        p.closePath();
        this.landPath.addPath(p);
        for (let i = 0; i < loop.length; i += 2) {
          box[0] = Math.min(box[0], loop[i]);
          box[1] = Math.min(box[1], loop[i + 1]);
          box[2] = Math.max(box[2], loop[i]);
          box[3] = Math.max(box[3], loop[i + 1]);
        }
      }
      this.countryBoxes.set(country.id, box);
    }

    for (const province of this.world.provinces) {
      const path = pathFromLoops(province.loops);
      this.provincePaths.set(province.id, path);
      this.provinceBorderPath.addPath(path);
      const country = this.world.countries[province.countryId];
      // provinces of one country share its colour, with a small tonal step so
      // internal borders read on the political map
      const step = 0.935 + rand() * 0.13;
      this.provinceFills.set(province.id, shade(country?.color ?? '#b9b09a', step));
    }

    for (const lake of this.world.lakes) {
      this.lakePath.addPath(pathFromLoops(lake.loops));
    }

    // all regions of one kind go into one path, so relief costs a handful of
    // fills instead of one per named region
    const byKind = new Map<string, { loops: number[][]; bbox: number[] }>();
    for (const region of this.world.regions) {
      if (!REGION_TINT[region.kind]) continue;
      let entry = byKind.get(region.kind);
      if (!entry) {
        entry = { loops: [], bbox: [Infinity, Infinity, -Infinity, -Infinity] };
        byKind.set(region.kind, entry);
      }
      for (const loop of region.loops) {
        entry.loops.push(loop);
        for (let i = 0; i < loop.length; i += 2) {
          entry.bbox[0] = Math.min(entry.bbox[0], loop[i]);
          entry.bbox[1] = Math.min(entry.bbox[1], loop[i + 1]);
          entry.bbox[2] = Math.max(entry.bbox[2], loop[i]);
          entry.bbox[3] = Math.max(entry.bbox[3], loop[i + 1]);
        }
      }
    }
    for (const [kind, entry] of byKind) {
      this.regionShapes.push({
        path: pathFromLoops(entry.loops),
        tint: REGION_TINT[kind],
        bbox: entry.bbox
      });
    }
  }

  /** Rebuild paths after land changes hands. */
  refresh(): void {
    this.provincePaths.clear();
    this.provinceFills.clear();
    this.countryPaths.clear();
    this.countryBoxes.clear();
    this.provinceBorderPath = new Path2D();
    this.countryBorderPath = new Path2D();
    this.lakePath = new Path2D();
    this.landPath = new Path2D();
    this.regionShapes = [];
    this.buildGeometry();
  }

  private makeGrain(): CanvasPattern | null {
    const size = 96;
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const g = tile.getContext('2d');
    if (!g) return null;
    const img = g.createImageData(size, size);
    const rand = seededRandom(1234);
    for (let i = 0; i < size * size; i++) {
      const v = 168 + rand() * 70;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v * 0.99;
      img.data[i * 4 + 2] = v * 0.94;
      img.data[i * 4 + 3] = 16 + rand() * 10;
    }
    g.putImageData(img, 0, 0);
    return this.ctx.createPattern(tile, 'repeat');
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(1, rect.width);
    this.viewH = Math.max(1, rect.height);
    const w = Math.round(this.viewW * this.dpr);
    const h = Math.round(this.viewH * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.seaGradient = null;
    this.vignette = null;
  }

  get width(): number {
    return this.viewW;
  }

  get height(): number {
    return this.viewH;
  }

  private sea(): CanvasGradient {
    if (this.seaGradient) return this.seaGradient;
    const g = this.ctx.createLinearGradient(0, 0, this.viewW * 0.35, this.viewH);
    g.addColorStop(0, SEA_TOP);
    g.addColorStop(0.45, SEA_MID);
    g.addColorStop(1, SEA_BOTTOM);
    this.seaGradient = g;
    return g;
  }

  private applyWorldTransform(s: number, cam: Camera): void {
    this.ctx.setTransform(
      this.dpr * s,
      0,
      0,
      this.dpr * s,
      this.dpr * (this.viewW / 2 - cam.x * s),
      this.dpr * (this.viewH / 2 - cam.y * s)
    );
  }

  private applyScreenTransform(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  draw(view: ViewState, now: number): FrameStats {
    const started = performance.now();
    const { ctx, world } = this;
    const cam = view.camera;
    const s = scaleOf(cam, this.viewW, this.viewH, world.width, world.height);

    this.applyScreenTransform();
    ctx.fillStyle = this.sea();
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    if (this.grain) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = this.grain;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      ctx.globalAlpha = 1;
    }

    this.drawGraticule(cam, s);

    const left = cam.x - this.viewW / (2 * s);
    const right = cam.x + this.viewW / (2 * s);
    const top = cam.y - this.viewH / (2 * s);
    const bottom = cam.y + this.viewH / (2 * s);
    const pad = 60 / s;

    const visibleProvinces: Province[] = [];
    const visibleCountries: Country[] = world.countries.filter((c) => {
      if (!c.loops.length) return false;
      const b = this.countryBoxes.get(c.id);
      if (!b) return true;
      return !(b[2] < left - pad || b[0] > right + pad || b[3] < top - pad || b[1] > bottom + pad);
    });
    for (const p of world.provinces) {
      const b = p.bbox;
      if (b[2] < left - pad || b[0] > right + pad || b[3] < top - pad || b[1] > bottom + pad) continue;
      visibleProvinces.push(p);
    }

    this.applyWorldTransform(s, cam);

    // soft shadow under the land, but a blur over the whole world is far too
    // slow on weak hardware, so it only runs when the view is closer
    if (s > 0.8 && s < 5) {
      ctx.save();
      ctx.shadowColor = SEA_SHADOW;
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = LAND;
      ctx.fill(this.landPath, 'evenodd');
      ctx.restore();
    } else {
      ctx.fillStyle = LAND;
      ctx.fill(this.landPath, 'evenodd');
    }
    // warm sand edge inside the coast, then a pale glow so land lifts off sea
    ctx.strokeStyle = SAND_EDGE;
    ctx.lineWidth = 3.4 / s;
    ctx.lineJoin = 'round';
    ctx.stroke(this.landPath);
    ctx.strokeStyle = SEA_EDGE;
    ctx.lineWidth = 2 / s;
    ctx.stroke(this.landPath);

    // countries carry the political colour, provinces add the tonal step
    for (const c of visibleCountries) {
      const path = this.countryPaths.get(c.id);
      if (!path) continue;
      ctx.fillStyle = c.color;
      ctx.fill(path, 'evenodd');
    }

    // at world scale the country colour is enough, the tonal step between
    // provinces only pays off once the view is closer
    if (s > 0.6) {
      for (const p of visibleProvinces) {
        const b = p.bbox;
        if ((b[2] - b[0]) * s < 3 || (b[3] - b[1]) * s < 3) continue;
        const path = this.provincePaths.get(p.id);
        if (!path) continue;
        ctx.fillStyle = this.provinceFills.get(p.id) ?? '#c0b6a0';
        ctx.fill(path, 'evenodd');
      }
    }

    // relief inside the land only
    if (this.regionShapes.length && s > 0.25) {
      ctx.save();
      ctx.clip(this.landPath, 'evenodd');
      for (const region of this.regionShapes) {
        const b = region.bbox;
        if (b[2] < left || b[0] > right || b[3] < top || b[1] > bottom) continue;
        ctx.fillStyle = region.tint;
        ctx.fill(region.path, 'evenodd');
      }
      ctx.restore();
    }

    if (this.world.lakes.length) {
      ctx.fillStyle = 'rgba(96,142,146,0.95)';
      ctx.fill(this.lakePath, 'evenodd');
      ctx.lineWidth = 0.9 / s;
      ctx.strokeStyle = 'rgba(52,64,54,0.55)';
      ctx.stroke(this.lakePath);
      ctx.strokeStyle = 'rgba(190,214,196,0.4)';
      ctx.lineWidth = 1.8 / s;
      ctx.stroke(this.lakePath);
    }

    // highlight sits under the borders so lines stay crisp
    const highlight = (sel: Selection | null, alpha: number) => {
      if (!sel) return;
      if (sel.kind === 'province') {
        const path = this.provincePaths.get(sel.id);
        if (!path) return;
        ctx.fillStyle = `rgba(255,250,232,${alpha})`;
        ctx.fill(path, 'evenodd');
        ctx.lineWidth = 1.6 / s;
        ctx.strokeStyle = 'rgba(120,90,40,0.9)';
        ctx.stroke(path);
      } else if (sel.kind === 'country') {
        const path = this.countryPaths.get(sel.id);
        if (!path) return;
        ctx.fillStyle = `rgba(255,250,232,${alpha * 0.7})`;
        ctx.fill(path, 'evenodd');
        ctx.lineWidth = 2.2 / s;
        ctx.strokeStyle = 'rgba(120,90,40,0.8)';
        ctx.stroke(path);
      }
    };
    highlight(view.selected, 0.22);
    highlight(view.hover, 0.12);

    ctx.lineJoin = 'round';

    // province borders fade out when the whole world is on screen
    if (s > 0.35) {
      ctx.lineWidth = 0.7 / s;
      ctx.strokeStyle = 'rgba(70,58,38,0.36)';
      ctx.stroke(this.provinceBorderPath);
    }

    ctx.lineWidth = 1.7 / s;
    ctx.strokeStyle = 'rgba(58,44,26,0.78)';
    ctx.stroke(this.countryBorderPath);

    // one narrow shallow band, skipped at world scale where it is both slow
    // and too wide for narrow seas
    if (s > 0.55 && s < 8) {
      ctx.strokeStyle = 'rgba(122,156,142,0.17)';
      ctx.lineWidth = 5 / s;
      ctx.stroke(this.landPath);
    }

    ctx.lineWidth = 1.1 / s;
    ctx.strokeStyle = COAST_INK;
    ctx.stroke(this.landPath);

    this.applyScreenTransform();

    const placed: Array<[number, number, number, number]> = [];
    const free = (x: number, y: number, w: number, h: number) => {
      for (const r of placed) {
        if (x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]) return false;
      }
      placed.push([x, y, w, h]);
      return true;
    };

    this.drawCityMarks(cam, s, free);
    this.drawFirmMarks(view, s, cam);
    const drawn = this.drawCharacters(view, s, cam) + this.drawPersonalMarkers(view, s, cam, now);
    this.drawProvinceLabels(cam, s, free);
    this.drawCountryLabels(cam, s, free);
    this.drawSeaLabels(cam, s, free);
    this.drawVignette();

    return {
      provinces: visibleProvinces.length,
      characters: drawn,
      ms: performance.now() - started
    };
  }

  private drawGraticule(cam: Camera, s: number): void {
    const { ctx } = this;
    this.applyScreenTransform();
    ctx.strokeStyle = 'rgba(104,86,54,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const step = 30; // degrees
    const x0 = cam.x - this.viewW / (2 * s);
    const x1 = cam.x + this.viewW / (2 * s);
    const y0 = cam.y - this.viewH / (2 * s);
    const y1 = cam.y + this.viewH / (2 * s);
    const world = this.world;
    for (let lon = -180; lon <= 180; lon += step) {
      const sx = ((lon + 180) / 360) * world.width;
      const [px] = worldToScreen(cam, s, this.viewW, this.viewH, sx, 0);
      if (px < x0 || px > x1) continue;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, this.viewH);
    }
    for (let lat = -90; lat <= 90; lat += step) {
      const sy = ((90 - lat) / 180) * world.height;
      const [, py] = worldToScreen(cam, s, this.viewW, this.viewH, 0, sy);
      if (py < y0 - 40 || py > y1 + 40) continue;
      ctx.moveTo(0, py);
      ctx.lineTo(this.viewW, py);
    }
    ctx.stroke();
  }

  private drawVignette(): void {
    const { ctx } = this;
    if (!this.vignette) {
      const g = ctx.createRadialGradient(
        this.viewW / 2,
        this.viewH / 2,
        Math.min(this.viewW, this.viewH) * 0.45,
        this.viewW / 2,
        this.viewH / 2,
        Math.max(this.viewW, this.viewH) * 0.78
      );
      g.addColorStop(0, 'rgba(84,62,32,0)');
      g.addColorStop(0.72, 'rgba(74,54,26,0.12)');
      g.addColorStop(1, 'rgba(66,48,24,0.4)');
      this.vignette = g;
    }
    this.applyScreenTransform();
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }

  private drawSeaLabels(cam: Camera, s: number, free: (x: number, y: number, w: number, h: number) => boolean): void {
    const { ctx, world } = this;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const sea of world.seas) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, sea.x, sea.y);
      if (sx < -80 || sy < -20 || sx > this.viewW + 80 || sy > this.viewH + 20) continue;
      if (s > 3 && sea.rank > 6) continue;
      if (s < 0.55 && sea.rank > 1) continue;
      if (s < 1.6 && sea.rank > 4) continue;
      const size = Math.min(15, 8.5 + (7 - Math.min(6, sea.rank)) * 1.05);
      ctx.font = `italic ${size}px Georgia, "Palatino Linotype", serif`;
      const text = sea.name.toUpperCase();
      const w = ctx.measureText(text).width;
      if (!free(sx - w / 2, sy - size, w, size * 2)) continue;
      ctx.strokeStyle = 'rgba(19,32,36,0.45)';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, sx, sy);
      ctx.fillStyle = 'rgba(196,226,204,0.92)';
      ctx.fillText(text, sx, sy);
    }
  }

  private drawCountryLabels(cam: Camera, s: number, free: (x: number, y: number, w: number, h: number) => boolean): void {
    const { ctx, world } = this;
    if (s > 3.5) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const country of world.countries) {
      if (!country.labelX) continue;
      if (s < 1.2 && country.pop < 4_000_000) continue;
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, country.labelX, country.labelY);
      if (sx < -100 || sy < -30 || sx > this.viewW + 100 || sy > this.viewH + 30) continue;

      const size = Math.max(11, Math.min(19, 7 + Math.log10(Math.max(1e5, country.pop)) * 1.2));
      ctx.font = `600 ${size}px Georgia, "Palatino Linotype", serif`;
      const spacing = Math.round(size * 0.16);
      const labelStyle = ctx as CanvasRenderingContext2D & { letterSpacing: string };
      labelStyle.letterSpacing = spacing + 'px';
      const text = country.name.toUpperCase();
      const w = ctx.measureText(text).width;
      if (!free(sx - w / 2, sy - size, w, size * 2)) {
        labelStyle.letterSpacing = '0px';
        continue;
      }

      ctx.strokeStyle = HALO;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, sx, sy);
      ctx.fillStyle = 'rgba(42,32,20,0.92)';
      ctx.fillText(text, sx, sy);
      labelStyle.letterSpacing = '0px';
    }
  }

  private drawProvinceLabels(cam: Camera, s: number, free: (x: number, y: number, w: number, h: number) => boolean): void {
    if (s < 6.5) return;
    const { ctx, world } = this;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 11.5px Georgia, "Palatino Linotype", serif';

    for (const p of world.provinces) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, p.x, p.y);
      if (sx < -60 || sy < -16 || sx > this.viewW + 60 || sy > this.viewH + 16) continue;
      if ((p.bbox[2] - p.bbox[0]) * s < 60) continue;
      // skip when a town in the province already carries the same name
      if (p.cities.some((id) => world.cities[id]?.name.toLowerCase() === p.name.toLowerCase())) continue;
      const label = p.name;
      const w = ctx.measureText(label).width;
      if (!free(sx - w / 2, sy - 7, w, 13)) continue;

      ctx.strokeStyle = HALO;
      ctx.lineWidth = 2.4;
      ctx.strokeText(label, sx, sy);
      ctx.fillStyle = 'rgba(58,47,32,0.72)';
      ctx.fillText(label, sx, sy);
    }
  }

  private drawCityMarks(
    cam: Camera,
    s: number,
    free: (x: number, y: number, w: number, h: number) => boolean
  ): void {
    const { ctx, world } = this;
    const showNames = s > 2.4;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const c of world.cities) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, c.x, c.y);
      if (sx < -20 || sy < -20 || sx > this.viewW + 20 || sy > this.viewH + 20) continue;
      if (s < 0.45 && !c.capital && c.pop < 2_000_000) continue;

      const r = Math.min(4.6, Math.max(1.6, 1 + Math.sqrt(c.pop) / 2200) * (1 + Math.min(0.6, s * 0.04)));
      if (c.capital) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#a67c2e';
        ctx.fillRect(-r, -r, r * 2, r * 2);
        ctx.strokeStyle = 'rgba(250,243,222,0.95)';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(-r, -r, r * 2, r * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(64,54,38,0.85)';
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      }

      if (showNames || (c.capital && s > 1.1)) {
        const fs2 = Math.min(16.5, 11 + Math.max(0, s - 1) * 0.4);
        ctx.font = c.capital
          ? `600 ${fs2 + 0.5}px Georgia, "Palatino Linotype", serif`
          : `400 ${fs2}px Georgia, "Palatino Linotype", serif`;
        const dx = r + 3.5;
        const w = ctx.measureText(c.name).width;
        if (!free(sx + dx - 1, sy - fs2, w + 3, fs2 * 2)) continue;
        ctx.strokeStyle = HALO;
        ctx.lineWidth = 2.2;
        ctx.strokeText(c.name, sx + dx, sy);
        ctx.fillStyle = c.capital ? 'rgba(42,32,20,0.95)' : 'rgba(56,44,28,0.88)';
        ctx.fillText(c.name, sx + dx, sy);
      }
    }
  }

  private drawFirmMarks(view: ViewState, s: number, cam: Camera): void {
    const firms = view.firms ?? [];
    if (!firms.length) return;
    const { ctx } = this;
    this.applyScreenTransform();
    const selectedId = view.selected?.kind === 'business' ? view.selected.id : -1;
    const hoverId = view.hover?.kind === 'business' ? view.hover.id : -1;
    for (const firm of firms) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, firm.x, firm.y);
      if (sx < -20 || sy < -20 || sx > this.viewW + 20 || sy > this.viewH + 20) continue;
      const own = firm.own;
      const active = firm.id === selectedId || firm.id === hoverId;
      // A small gold-roofed square offset from the town mark so firm and
      // town stay two different things the player can click.
      const ox = 7;
      const oy = -7;
      ctx.beginPath();
      ctx.moveTo(sx + ox, sy + oy - 4.5);
      ctx.lineTo(sx + ox + 5, sy + oy);
      ctx.lineTo(sx + ox, sy + oy + 4.5);
      ctx.lineTo(sx + ox - 5, sy + oy);
      ctx.closePath();
      ctx.fillStyle = own ? '#14655a' : 'rgba(20,101,90,0.85)';
      ctx.fill();
      ctx.strokeStyle = active ? '#e8b64c' : 'rgba(246,239,220,0.95)';
      ctx.lineWidth = active ? 2 : 1.1;
      ctx.stroke();
      if (own || active) {
        this.chip(sx + ox + 8, sy + oy - 9, firm.name, '#f6efdc', '#3b3125', own ? 'rgba(20,101,90,0.9)' : 'rgba(140,96,30,0.8)');
      }
    }
  }

  private drawCharacters(view: ViewState, s: number, cam: Camera): number {
    const { ctx, world } = this;
    this.applyScreenTransform();

    const visible: Character[] = [];
    for (const c of world.characters) {
      if (view.layer === 'none' && !c.player) continue;
      if (view.layer === 'friends' && !c.friend && !c.player) continue;
      if (view.layer === 'one' && !c.player && c.id !== view.focusId) continue;
      visible.push(c);
    }

    let drawn = 0;
    const cluster = s < 2.2;
    const cell = 26;

    if (cluster) {
      const buckets = new Map<string, { x: number; y: number; n: number; friend: boolean }>();
      for (const c of visible) {
        if (c.player) continue;
        const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, c.x, c.y);
        if (sx < -20 || sy < -20 || sx > this.viewW + 20 || sy > this.viewH + 20) continue;
        const key = Math.floor(sx / cell) + ':' + Math.floor(sy / cell);
        const b = buckets.get(key);
        if (b) {
          b.n++;
          b.friend = b.friend || c.friend;
        } else {
          buckets.set(key, { x: sx, y: sy, n: 1, friend: c.friend });
        }
      }
      for (const b of buckets.values()) {
        drawn++;
        const r = Math.min(5.5, 1.6 + Math.sqrt(b.n) * 0.8);
        ctx.beginPath();
        ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        ctx.fillStyle = b.friend ? 'rgba(150,98,34,0.55)' : 'rgba(60,52,38,0.3)';
        ctx.fill();
        ctx.strokeStyle = b.friend ? 'rgba(140,90,28,0.8)' : 'rgba(70,60,42,0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else {
      for (const c of visible) {
        if (c.player) continue;
        const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, c.x, c.y);
        if (sx < -10 || sy < -10 || sx > this.viewW + 10 || sy > this.viewH + 10) continue;
        const focused = view.selected?.kind === 'character' && view.selected.id === c.id;
        ctx.beginPath();
        ctx.arc(sx, sy, c.friend ? 3.2 : 2.4, 0, Math.PI * 2);
        ctx.fillStyle = c.friend ? '#9a6420' : 'rgba(52,44,32,0.72)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(246,239,220,0.8)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        if (focused) {
          ctx.beginPath();
          ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#8a5a18';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        drawn++;
      }
    }
    return drawn;
  }

  private drawPersonalMarkers(view: ViewState, s: number, cam: Camera, now: number): number {
    const { ctx, world } = this;
    this.applyScreenTransform();
    let drawn = 0;
    const player = world.characters[world.playerId];

    const chipScale = Math.min(1.5, 1 + Math.max(0, s - 1) * 0.03);

    if (player) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, player.x, player.y);
      const pulse = (Math.sin(now / 640) + 1) / 2;

      ctx.beginPath();
      ctx.arc(sx, sy, 10 + pulse * 10, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(148,50,40,${0.35 - pulse * 0.22})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = '#9c372c';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(248,240,222,0.95)';
      ctx.stroke();

      this.chip(sx + 12, sy - 10, 'YOU  ' + player.name, '#f6efdc', '#3b3125', 'rgba(150,60,45,0.8)', chipScale);
      drawn++;
    }

    const focus = view.layer === 'one' ? world.characters.find((c) => c.id === view.focusId) : null;
    if (focus && focus.id !== player?.id) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, focus.x, focus.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#8a6420';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(248,240,222,0.95)';
      ctx.stroke();

      this.chip(sx + 12, sy - 10, focus.name, '#f6efdc', '#3b3125', 'rgba(140,96,30,0.8)');
      drawn++;
    }

    return drawn;
  }

  private chip(x: number, y: number, text: string, bg: string, fg: string, border: string, scale = 1): void {
    const { ctx } = this;
    ctx.font = `600 ${10.5 * scale}px Georgia, "Palatino Linotype", serif`;
    const w = ctx.measureText(text).width;
    const h = 19 * scale;
    ctx.beginPath();
    ctx.moveTo(x + 3, y);
    ctx.lineTo(x + w + 9, y);
    ctx.quadraticCurveTo(x + w + 12, y, x + w + 12, y + 3);
    ctx.lineTo(x + w + 12, y + h - 3);
    ctx.quadraticCurveTo(x + w + 12, y + h, x + w + 9, y + h);
    ctx.lineTo(x + 3, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - 3);
    ctx.lineTo(x, y + 3);
    ctx.quadraticCurveTo(x, y, x + 3, y);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + h / 2 + 0.5);
  }
}
