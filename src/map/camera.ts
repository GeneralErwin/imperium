// Camera and projection. Zoom 1 means the whole world fits the viewport.

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

// The world map is 360 degrees wide, so a useful close view sits near 200x.
export const MIN_ZOOM = 0.8;
export const MAX_ZOOM = 50;

export function fitScale(viewW: number, viewH: number, worldW: number, worldH: number): number {
  return Math.min(viewW / worldW, viewH / worldH);
}

export function scaleOf(cam: Camera, viewW: number, viewH: number, worldW: number, worldH: number): number {
  return fitScale(viewW, viewH, worldW, worldH) * cam.zoom;
}

export function worldToScreen(
  cam: Camera,
  s: number,
  viewW: number,
  viewH: number,
  x: number,
  y: number
): [number, number] {
  return [(x - cam.x) * s + viewW / 2, (y - cam.y) * s + viewH / 2];
}

export function screenToWorld(
  cam: Camera,
  s: number,
  viewW: number,
  viewH: number,
  sx: number,
  sy: number
): [number, number] {
  return [(sx - viewW / 2) / s + cam.x, (sy - viewH / 2) / s + cam.y];
}

export function clampCamera(cam: Camera, worldW: number, worldH: number): void {
  const halfW = Math.min(worldW / 2, worldW * 0.5);
  const halfH = Math.min(worldH / 2, worldH * 0.5);
  cam.x = Math.max(-halfW * 0.15, Math.min(worldW + halfW * 0.15, cam.x));
  cam.y = Math.max(-halfH * 0.15, Math.min(worldH + halfH * 0.15, cam.y));
}

/** Zoom keeping the world point under the cursor fixed. */
export function zoomAt(
  cam: Camera,
  viewW: number,
  viewH: number,
  worldW: number,
  worldH: number,
  factor: number,
  sx: number,
  sy: number
): void {
  const s0 = scaleOf(cam, viewW, viewH, worldW, worldH);
  const before = screenToWorld(cam, s0, viewW, viewH, sx, sy);
  cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
  const s1 = scaleOf(cam, viewW, viewH, worldW, worldH);
  const after = screenToWorld(cam, s1, viewW, viewH, sx, sy);
  cam.x += before[0] - after[0];
  cam.y += before[1] - after[1];
  clampCamera(cam, worldW, worldH);
}

export function centerOn(cam: Camera, x: number, y: number): void {
  cam.x = x;
  cam.y = y;
}
