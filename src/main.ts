import { MapRenderer, type Layer, type Selection } from './map/renderer';
import { centerOn, scaleOf, screenToWorld, zoomAt, type Camera } from './map/camera';
import { provinceAt } from './map/geo';
import { cityById, countryAnchor, friends, player, world } from './world/data';
import { buildPersonList, fillLegend, selectionCard, selectionTitle } from './ui/hud';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('map');
const renderer = new MapRenderer(canvas, world);

const cam: Camera = { x: player.x, y: player.y, zoom: 2.9 };

const state: {
  layer: Layer;
  focusId: number;
  selected: Selection | null;
  hover: Selection | null;
  perf: boolean;
} = {
  layer: 'all',
  focusId: friends[0]?.id ?? world.characters[1]?.id ?? -1,
  selected: { kind: 'character', id: player.id },
  hover: null,
  perf: false
};

const inspect = $<HTMLElement>('inspect');
const inspectTitle = $<HTMLElement>('inspect-title');
const inspectBody = $<HTMLElement>('inspect-body');
const tooltip = $<HTMLElement>('tooltip');
const peopleCount = $<HTMLElement>('people-count');
const oneBox = $<HTMLElement>('one-person-box');
const personSelect = $<HTMLSelectElement>('person-select');
const personSearch = $<HTMLInputElement>('person-search');
const perfReadout = $<HTMLElement>('perf-readout');
const zoomReadout = $<HTMLElement>('zoom-readout');
const cursorPos = $<HTMLElement>('cursor-pos');

$<HTMLElement>('world-name').textContent = world.name;
$<HTMLElement>('world-date').textContent = `${world.month} ${world.year}`;

// ---------------------------------------------------------------- panels

function peopleShown(): number {
  if (state.layer === 'all') return world.characters.length;
  if (state.layer === 'friends') return friends.length + 1;
  if (state.layer === 'one') return state.focusId === player.id ? 1 : 2;
  return 1;
}

function refreshPeopleLabel(): void {
  peopleCount.textContent = `${peopleShown()} on the map`;
}

function refreshInspect(): void {
  if (!state.selected) {
    inspect.hidden = true;
    return;
  }
  inspect.hidden = false;
  inspectTitle.textContent = selectionTitle(state.selected);
  inspectBody.innerHTML = selectionCard(state.selected);
}

function focusOnCharacter(id: number, zoom = 4.4): void {
  const person = world.characters[id];
  if (!person) return;
  centerOn(cam, person.x, person.y);
  cam.zoom = Math.max(cam.zoom, zoom);
}

// layer radios
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="layer"]')) {
  input.addEventListener('change', () => {
    if (!input.checked) return;
    state.layer = input.value as Layer;
    oneBox.hidden = state.layer !== 'one';
    if (state.layer === 'one') {
      buildPersonList(personSelect, personSearch.value);
      personSelect.value = String(state.focusId);
      focusOnCharacter(state.focusId);
    }
    refreshPeopleLabel();
  });
}

buildPersonList(personSelect, '');
personSelect.value = String(state.focusId);
personSelect.addEventListener('change', () => {
  const id = Number(personSelect.value);
  if (Number.isFinite(id)) {
    state.focusId = id;
    focusOnCharacter(id);
    refreshPeopleLabel();
  }
});

personSearch.addEventListener('input', () => {
  buildPersonList(personSelect, personSearch.value);
  personSelect.value = String(state.focusId);
  const first = personSelect.querySelector('option');
  if (first && !personSelect.value) {
    personSelect.value = first.getAttribute('value') ?? '';
  }
});

$<HTMLElement>('find-me').addEventListener('click', () => {
  focusOnCharacter(player.id, 4.6);
  state.selected = { kind: 'character', id: player.id };
  refreshInspect();
});

$<HTMLElement>('inspect-close').addEventListener('click', () => {
  state.selected = null;
  refreshInspect();
});

inspectBody.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  const id = target.getAttribute('data-focus');
  if (!id) return;
  state.focusId = Number(id);
  (document.querySelector('input[name="layer"][value="one"]') as HTMLInputElement).checked = true;
  state.layer = 'one';
  oneBox.hidden = false;
  buildPersonList(personSelect, personSearch.value);
  personSelect.value = id;
  focusOnCharacter(state.focusId);
  refreshPeopleLabel();
  state.selected = { kind: 'character', id: state.focusId };
  refreshInspect();
});

// legend
const legendList = $<HTMLElement>('legend-list');
fillLegend(legendList);
legendList.addEventListener('click', (event) => {
  const li = (event.target as HTMLElement).closest('li');
  if (!li) return;
  const id = Number(li.getAttribute('data-country'));
  const country = world.countries[id];
  if (!country) return;
  const anchor = countryAnchor.get(id);
  const province = world.provinces.find((p) => p.countryId === id && p.capital);
  if (province) {
    centerOn(cam, province.x, province.y);
    cam.zoom = Math.max(cam.zoom, 1.9);
    state.selected = { kind: 'province', id: province.id };
  } else if (anchor) {
    centerOn(cam, anchor.x, anchor.y);
  }
  refreshInspect();
});

$<HTMLElement>('legend-toggle').addEventListener('click', () => {
  $<HTMLElement>('legend').classList.toggle('collapsed');
});

// zoom buttons
const midX = () => renderer.width / 2;
const midY = () => renderer.height / 2;
$<HTMLElement>('zoom-in').addEventListener('click', () =>
  zoomAt(cam, renderer.width, renderer.height, world.width, world.height, 1.45, midX(), midY())
);
$<HTMLElement>('zoom-out').addEventListener('click', () =>
  zoomAt(cam, renderer.width, renderer.height, world.width, world.height, 1 / 1.45, midX(), midY())
);

$<HTMLElement>('toggle-perf').addEventListener('click', () => {
  state.perf = !state.perf;
  perfReadout.hidden = !state.perf;
});

// ---------------------------------------------------------------- picking

function pickAt(sx: number, sy: number): Selection | null {
  const s = scaleOf(cam, renderer.width, renderer.height, world.width, world.height);
  const [wx, wy] = screenToWorld(cam, s, renderer.width, renderer.height, sx, sy);

  const charTol = 9 / s;
  let best: Selection | null = null;
  let bestD = charTol * charTol;

  for (const c of world.characters) {
    if (state.layer === 'none' && !c.player) continue;
    if (state.layer === 'friends' && !c.friend && !c.player) continue;
    if (state.layer === 'one' && !c.player && c.id !== state.focusId) continue;
    const dx = c.x - wx;
    const dy = c.y - wy;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = { kind: 'character', id: c.id };
    }
  }
  if (best) return best;

  const cityTol = 7 / s;
  let bestCity = -1;
  let bestCityD = cityTol * cityTol;
  for (const c of world.cities) {
    const dx = c.x - wx;
    const dy = c.y - wy;
    const d = dx * dx + dy * dy;
    if (d < bestCityD) {
      bestCityD = d;
      bestCity = c.id;
    }
  }
  if (bestCity >= 0) return { kind: 'city', id: bestCity };

  const province = provinceAt(wx, wy);
  return province ? { kind: 'province', id: province.id } : null;
}

function tooltipText(sel: Selection): string {
  if (sel.kind === 'character') {
    const c = world.characters[sel.id];
    return `<strong>${c.name}</strong><small>${c.occupation}${c.friend ? ' - your friend' : ''}</small>`;
  }
  if (sel.kind === 'city') {
    const c = cityById.get(sel.id);
    if (!c) return '';
    return `<strong>${c.name}</strong><small>${c.pop.toLocaleString('en-US')} people${c.capital ? ' - capital' : ''}</small>`;
  }
  const p = world.provinces.find((pr) => pr.id === sel.id);
  if (!p) return '';
  const country = world.countries[p.countryId];
  return `<strong>${p.name}</strong><small>${country?.name ?? ''} - ${p.terrain}</small>`;
}

// ---------------------------------------------------------------- input

let drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean; id: number } | null = null;

canvas.addEventListener('pointerdown', (event) => {
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // synthetic pointers have no capture, the drag still works without it
  }
  drag = {
    sx: event.offsetX,
    sy: event.offsetY,
    cx: cam.x,
    cy: cam.y,
    moved: false,
    id: event.pointerId
  };
  canvas.classList.add('dragging');
});

canvas.addEventListener('pointermove', (event) => {
  const s = scaleOf(cam, renderer.width, renderer.height, world.width, world.height);

  if (drag && drag.id === event.pointerId) {
    const dx = event.offsetX - drag.sx;
    const dy = event.offsetY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) {
      cam.x = drag.cx - dx / s;
      cam.y = drag.cy - dy / s;
      tooltip.hidden = true;
    }
    return;
  }

  const [wx, wy] = screenToWorld(cam, s, renderer.width, renderer.height, event.offsetX, event.offsetY);
  cursorPos.textContent = `${Math.round(wx)}, ${Math.round(wy)}`;

  const hit = pickAt(event.offsetX, event.offsetY);
  state.hover = hit;
  if (hit) {
    tooltip.innerHTML = tooltipText(hit);
    tooltip.style.left = event.offsetX + 'px';
    tooltip.style.top = event.offsetY + 'px';
    tooltip.hidden = false;
  } else {
    tooltip.hidden = true;
  }
});

function endDrag(event: PointerEvent): void {
  if (!drag || drag.id !== event.pointerId) return;
  const wasClick = !drag.moved;
  drag = null;
  canvas.classList.remove('dragging');
  if (wasClick) {
    state.selected = pickAt(event.offsetX, event.offsetY);
    refreshInspect();
  }
}

canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', () => {
  drag = null;
  canvas.classList.remove('dragging');
});

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0016);
    zoomAt(cam, renderer.width, renderer.height, world.width, world.height, factor, event.offsetX, event.offsetY);
    tooltip.hidden = true;
  },
  { passive: false }
);

canvas.addEventListener('pointerleave', () => {
  tooltip.hidden = true;
  state.hover = null;
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    state.selected = null;
    refreshInspect();
  }
});

// ---------------------------------------------------------------- loop

function resize(): void {
  renderer.resize();
}

window.addEventListener('resize', resize);

let lastFrame = performance.now();
let frameCount = 0;
let frameAccum = 0;

function frame(now: number): void {
  const stats = renderer.draw(
    {
      camera: cam,
      hover: state.hover,
      selected: state.selected,
      layer: state.layer,
      focusId: state.focusId
    },
    now
  );

  zoomReadout.textContent = `${cam.zoom.toFixed(1)}x`;

  frameCount++;
  frameAccum += now - lastFrame;
  lastFrame = now;
  if (frameAccum > 400) {
    if (state.perf) {
      const fps = (frameCount * 1000) / frameAccum;
      perfReadout.textContent =
        `${fps.toFixed(0)} fps / ${stats.ms.toFixed(1)} ms / ` +
        `${stats.provinces} provinces / ${stats.characters} markers`;
    }
    frameCount = 0;
    frameAccum = 0;
  }

  requestAnimationFrame(frame);
}

refreshInspect();
refreshPeopleLabel();
requestAnimationFrame(frame);

// small handle for the console and for future tooling, harmless in production
(window as unknown as { imperium: unknown }).imperium = {
  world,
  camera: cam,
  state,
  focusOnCharacter,
  pickAt,
  redraw: () =>
    renderer.draw(
      {
        camera: cam,
        hover: state.hover,
        selected: state.selected,
        layer: state.layer,
        focusId: state.focusId
      },
      performance.now()
    )
};
