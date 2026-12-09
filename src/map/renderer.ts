import type { Character, Province, Terrain, World } from '../world/types';
import { countryAnchor, countryById } from '../world/data';
import { scaleOf, worldToScreen, type Camera } from './camera';

export type Layer = 'all' | 'friends' | 'one' | 'none';
export interface Selection {
  kind: 'province' | 'city' | 'character';
  id: number;
}

export interface ViewState {
  camera: Camera;
  hover: Selection | null;
  selected: Selection | null;
  layer: Layer;
  focusId: number | null;
}

export interface FrameStats {
  provinces: number;
  characters: number;
  ms: number;
}

const TERRAIN_MIX: Record<Terrain, [string, number]> = {
  plains: ['#c2b072', 0.1],
  hills: ['#a89064', 0.16],
  mountains: ['#9aa4ab', 0.24],
  forest: ['#2f5a45', 0.24],
  marsh: ['#41675f', 0.16],
  desert: ['#cfab68', 0.32],
  tundra: ['#b9c8cd', 0.26]
};

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgbString(v: [number, number, number], mul = 1): string {
  return `rgb(${Math.round(v[0] * mul)},${Math.round(v[1] * mul)},${Math.round(v[2] * mul)})`;
}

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

export class MapRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly world: World;
  private dpr = 1;
  private viewW = 1;
  private viewH = 1;

  private provincePaths = new Map<number, Path2D>();
  private provinceFills = new Map<number, string>();
  private provinceBorders = new Path2D();
  private countryPath = new Path2D();
  private landPath = new Path2D();
  private oceanGradient: CanvasGradient | null = null;

  constructor(canvas: HTMLCanvasElement, world: World) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.canvas = canvas;
    this.ctx = ctx;
    this.world = world;
    this.buildGeometry();
    this.resize();
  }

  private buildGeometry(): void {
    for (const country of this.world.countries) {
      this.countryPath.addPath(pathFromLoops(country.loops));
    }
    this.landPath = pathFromLoops(this.world.landLoops);

    for (const p of this.world.provinces) {
      const path = pathFromLoops(p.loops);
      this.provincePaths.set(p.id, path);
      this.provinceBorders.addPath(path);

      const country = countryById.get(p.countryId);
      const base = mixRgb(hexToRgb(country?.color ?? '#6b7b88'), hexToRgb('#101a22'), 0.55);
      const [tint, amount] = TERRAIN_MIX[p.terrain] ?? TERRAIN_MIX.plains;
      const jitter = 0.94 + ((p.id * 37) % 11) / 100;
      this.provinceFills.set(p.id, rgbString(mixRgb(base, hexToRgb(tint), amount), jitter));
    }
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
    this.oceanGradient = null;
  }

  get width(): number {
    return this.viewW;
  }

  get height(): number {
    return this.viewH;
  }

  private ocean(): CanvasGradient {
    if (this.oceanGradient) return this.oceanGradient;
    const g = this.ctx.createLinearGradient(0, 0, this.viewW * 0.8, this.viewH);
    g.addColorStop(0, '#0b1720');
    g.addColorStop(0.5, '#08131b');
    g.addColorStop(1, '#050c12');
    this.oceanGradient = g;
    return g;
  }

  private applyWorldTransform(s: number, cam: Camera): void {
    const { dpr, viewW, viewH } = this;
    this.ctx.setTransform(
      dpr * s,
      0,
      0,
      dpr * s,
      dpr * (viewW / 2 - cam.x * s),
      dpr * (viewH / 2 - cam.y * s)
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
    ctx.fillStyle = this.ocean();
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    this.drawGraticule(cam, s);

    const pad = 80 / s;
    const left = cam.x - this.viewW / (2 * s) - pad;
    const right = cam.x + this.viewW / (2 * s) + pad;
    const top = cam.y - this.viewH / (2 * s) - pad;
    const bottom = cam.y + this.viewH / (2 * s) + pad;

    const visible: Province[] = [];
    for (const p of world.provinces) {
      const b = p.bbox;
      if (b[2] < left || b[0] > right || b[3] < top || b[1] > bottom) continue;
      visible.push(p);
    }

    // land silhouette and its shadow, then the provinces on top
    this.applyWorldTransform(s, cam);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#0b151c';
    ctx.fill(this.landPath, 'evenodd');
    ctx.restore();

    for (const p of visible) {
      const path = this.provincePaths.get(p.id);
      if (!path) continue;
      ctx.fillStyle = this.provinceFills.get(p.id) ?? '#28343c';
      ctx.fill(path, 'evenodd');
    }

    // province borders
    ctx.lineWidth = Math.max(0.6 / s, 0.35);
    ctx.strokeStyle = 'rgba(7,13,18,0.45)';
    ctx.lineJoin = 'round';
    ctx.stroke(this.provinceBorders);

    // country borders sit on top and are heavier
    ctx.lineWidth = Math.max(2 / s, 1.1);
    ctx.strokeStyle = 'rgba(6,11,15,0.9)';
    ctx.stroke(this.countryPath);
    ctx.lineWidth = Math.max(0.8 / s, 0.5);
    ctx.strokeStyle = 'rgba(158,182,196,0.22)';
    ctx.stroke(this.countryPath);

    // shallow water near the coast, two soft bands
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(110,170,200,0.05)';
    ctx.lineWidth = Math.max(26 / s, 6);
    ctx.stroke(this.landPath);
    ctx.strokeStyle = 'rgba(110,170,200,0.06)';
    ctx.lineWidth = Math.max(12 / s, 3);
    ctx.stroke(this.landPath);

    // coast
    ctx.save();
    ctx.shadowColor = 'rgba(96,150,180,0.45)';
    ctx.shadowBlur = 10;
    ctx.lineWidth = Math.max(1.6 / s, 0.9);
    ctx.strokeStyle = 'rgba(125,150,165,0.75)';
    ctx.stroke(this.landPath);
    ctx.restore();

    // selection and hover tint
    const highlight = (sel: Selection | null, alpha: number) => {
      if (!sel || sel.kind !== 'province') return;
      const path = this.provincePaths.get(sel.id);
      if (!path) return;
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.fill(path, 'evenodd');
      ctx.lineWidth = Math.max(1.4 / s, 0.7);
      ctx.strokeStyle = 'rgba(255,240,214,0.85)';
      ctx.stroke(path);
    };
    highlight(view.selected, 0.1);
    highlight(view.hover, 0.05);

    this.applyScreenTransform();
    this.drawCityLabels(cam, s);
    const drawn = this.drawCharacters(view, s, cam) + this.drawPersonalMarkers(view, s, cam, now);
    this.drawProvinceLabels(cam, s);
    this.drawCountryLabels(cam, s);

    return {
      provinces: visible.length,
      characters: drawn,
      ms: performance.now() - started
    };
  }

  private drawGraticule(cam: Camera, s: number): void {
    const { ctx } = this;
    const step = 200;
    const left = cam.x - this.viewW / (2 * s);
    const right = cam.x + this.viewW / (2 * s);
    const top = cam.y - this.viewH / (2 * s);
    const bottom = cam.y + this.viewH / (2 * s);
    this.applyScreenTransform();
    ctx.strokeStyle = 'rgba(150,190,215,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(left / step) * step; x < right; x += step) {
      const [sx] = worldToScreen(cam, s, this.viewW, this.viewH, x, 0);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, this.viewH);
    }
    for (let y = Math.floor(top / step) * step; y < bottom; y += step) {
      const [, sy] = worldToScreen(cam, s, this.viewW, this.viewH, 0, y);
      ctx.moveTo(0, Math.max(0, Math.min(this.viewH, sy)));
      ctx.lineTo(this.viewW, Math.max(0, Math.min(this.viewH, sy)));
    }
    ctx.stroke();
  }

  private drawProvinceLabels(cam: Camera, s: number): void {
    if (s < 0.34) return;
    const { ctx, world } = this;
    const taken: Array<[number, number, number, number]> = [];
    const overlaps = (x: number, y: number, w: number, h: number) => {
      for (const r of taken) {
        if (x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]) return true;
      }
      return false;
    };

    ctx.font = '500 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of world.provinces) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, p.x, p.y);
      if (sx < -60 || sy < -20 || sx > this.viewW + 60 || sy > this.viewH + 20) continue;
      const width = ctx.measureText(p.name).width;
      if (s < 0.6 && p.pop < 200000) continue;
      if (overlaps(sx - width / 2, sy - 7, width, 14)) continue;
      taken.push([sx - width / 2, sy - 7, width, 14]);

      ctx.fillStyle = 'rgba(9,16,21,0.55)';
      ctx.fillText(p.name, sx + 0.8, sy + 0.8);
      ctx.fillStyle = 'rgba(232,238,242,0.82)';
      ctx.fillText(p.name, sx, sy);
    }
  }

  private drawCountryLabels(cam: Camera, s: number): void {
    const { ctx, world } = this;
    if (s > 0.95) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = Math.max(13, Math.min(26, 22 * s + 9));
    ctx.font = `600 ${size}px Georgia, "Iowan Old Style", "Times New Roman", serif`;
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${Math.round(size * 0.24)}px`;

    for (const c of world.countries) {
      const anchor = countryAnchor.get(c.id);
      if (!anchor) continue;
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, anchor.x, anchor.y);
      if (sx < -100 || sy < -40 || sx > this.viewW + 100 || sy > this.viewH + 40) continue;
      const label = c.name.toUpperCase();
      const half = ctx.measureText(label).width / 2;
      const x = Math.max(half + 10, Math.min(this.viewW - half - 10, sx));
      ctx.fillStyle = 'rgba(6,11,15,0.6)';
      ctx.fillText(label, x + 1.4, sy + 1.4);
      ctx.fillStyle = 'rgba(244,240,230,0.9)';
      ctx.fillText(label, x, sy);
    }
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
  }

  private drawCityLabels(cam: Camera, s: number): void {
    const { ctx, world } = this;
    const showNames = s > 0.95;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const c of world.cities) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, c.x, c.y);
      if (sx < -20 || sy < -20 || sx > this.viewW + 20 || sy > this.viewH + 20) continue;
      if (s < 0.4 && !c.capital && c.pop < 15000) continue;

      const r = Math.max(1.4, Math.min(3.4, 1.1 + Math.sqrt(c.pop) / 150));
      ctx.beginPath();
      if (c.capital) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#f4e3bd';
        ctx.strokeStyle = 'rgba(8,13,18,0.9)';
        ctx.lineWidth = 1.4;
        ctx.fillRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
        ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
        ctx.restore();
      } else {
        // towns are squares, people are round, so the two layers read apart
        ctx.fillStyle = 'rgba(240,228,198,0.8)';
        ctx.strokeStyle = 'rgba(8,13,18,0.7)';
        ctx.lineWidth = 1;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
      }

      if (showNames || (c.capital && s > 0.45)) {
        ctx.font = c.capital
          ? '600 11px "Segoe UI", system-ui, sans-serif'
          : '400 10px "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(7,12,17,0.8)';
        ctx.fillText(c.name, sx + r + 4.8, sy + 1);
        ctx.fillStyle = c.capital ? 'rgba(250,246,235,0.96)' : 'rgba(226,232,236,0.82)';
        ctx.fillText(c.name, sx + r + 4, sy);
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

    const cluster = s < 1.05;
    const cell = 30;
    const buckets = new Map<string, { x: number; y: number; n: number; friend: boolean; id: number }>();

    if (cluster) {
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
          buckets.set(key, { x: sx, y: sy, n: 1, friend: c.friend, id: c.id });
        }
      }
    }

    let drawn = 0;

    if (cluster) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const b of buckets.values()) {
        drawn++;
        if (b.n === 1) {
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.friend ? 3.2 : 2.2, 0, Math.PI * 2);
          ctx.fillStyle = b.friend ? '#f2c14e' : 'rgba(234,243,250,0.85)';
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(8,13,18,0.65)';
          ctx.stroke();
          continue;
        }
        const radius = Math.min(9, 2.4 + Math.sqrt(b.n) * 1.35);
        ctx.beginPath();
        ctx.arc(b.x, b.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = b.friend ? 'rgba(242,193,78,0.4)' : 'rgba(232,241,248,0.2)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = b.friend ? 'rgba(242,193,78,0.8)' : 'rgba(232,241,248,0.42)';
        ctx.stroke();
        if (s > 0.8) {
          ctx.font = '600 9.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = b.friend ? '#f7e4b8' : 'rgba(240,246,250,0.92)';
          ctx.fillText(String(b.n), b.x, b.y + 0.5);
        }
      }
    } else {
      for (const c of visible) {
        if (c.player) continue;
        const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, c.x, c.y);
        if (sx < -10 || sy < -10 || sx > this.viewW + 10 || sy > this.viewH + 10) continue;
        const focused = view.selected?.kind === 'character' && view.selected.id === c.id;
        ctx.beginPath();
        ctx.arc(sx, sy, c.friend ? 3.6 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = c.friend ? '#f2c14e' : 'rgba(236,245,251,0.92)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(8,13,18,0.7)';
        ctx.stroke();
        if (focused) {
          ctx.beginPath();
          ctx.arc(sx, sy, 8, 0, Math.PI * 2);
          ctx.strokeStyle = '#f2c14e';
          ctx.lineWidth = 1.6;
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

    if (player) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, player.x, player.y);
      const pulse = (Math.sin(now / 520) + 1) / 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 9 + pulse * 9, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(140,214,255,${0.42 - pulse * 0.3})`;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#eaf6ff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(12,26,38,0.95)';
      ctx.stroke();

      const label = 'YOU  ' + player.name;
      ctx.font = '600 10.5px "Segoe UI", system-ui, sans-serif';
      const w = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(9,17,23,0.82)';
      roundRect(ctx, sx + 12, sy - 10, w + 12, 19, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,214,255,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#eaf6ff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sx + 18, sy);
      drawn++;
    }

    const focus = view.layer === 'one' ? world.characters.find((c) => c.id === view.focusId) : null;
    if (focus && focus.id !== player?.id) {
      const [sx, sy] = worldToScreen(cam, s, this.viewW, this.viewH, focus.x, focus.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#f2c14e';
      ctx.fill();

      const label = focus.name;
      ctx.font = '600 10.5px "Segoe UI", system-ui, sans-serif';
      const w = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(9,17,23,0.82)';
      roundRect(ctx, sx + 13, sy - 10, w + 12, 19, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(242,193,78,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#f7e4b8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sx + 19, sy);
      drawn++;
    }

    return drawn;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
