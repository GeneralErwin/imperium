import { MapRenderer, type Layer, type Selection } from './map/renderer';
import { centerOn, scaleOf, screenToWorld, zoomAt, type Camera } from './map/camera';
import { provinceAt } from './map/geo';
import { cityById, countryAnchor, world } from './world/data';
import { buildPersonList, selectionCard, selectionTitle } from './ui/hud';
import { Simulation } from './game/sim';
import { renderLife } from './ui/life';
import { NationPanel } from './ui/nation';
import { mind } from './game/mind';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const sim = new Simulation(world);
const playerId = sim.state.player.characterId;
const playerCharacter = world.characters[playerId];

const canvas = $<HTMLCanvasElement>('map');
const renderer = new MapRenderer(canvas, world);

const cam: Camera = world.scenario
  ? { x: 1190, y: 610, zoom: 3 }
  : { x: playerCharacter.x, y: playerCharacter.y, zoom: 16 };

const state: {
  layer: Layer;
  focusId: number;
  selected: Selection | null;
  hover: Selection | null;
  perf: boolean;
} = {
  layer: 'friends',
  focusId: sim.state.friendIds[0] ?? playerId,
  selected: null,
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
const dateLabel = $<HTMLElement>('world-date');
const saveState = $<HTMLElement>('save-state');
const lifePanel = $<HTMLElement>('life-panel');
const peoplePanel = $<HTMLElement>('people-panel');
const peopleMode = $<HTMLElement>('people-mode');

$<HTMLElement>('world-name').textContent = world.name;
dateLabel.textContent = sim.dateLabel;

// ---------------------------------------------------------------- panels

function peopleShown(): number {
  if (state.layer === 'all') return sim.state.people.length;
  if (state.layer === 'friends') return sim.state.friendIds.length + 1;
  if (state.layer === 'one') return state.focusId === playerId ? 1 : 2;
  return 1;
}

const LAYER_LABEL: Record<Layer, string> = {
  all: 'Everyone',
  friends: 'Friends',
  one: 'One person',
  none: 'Only you'
};

function refreshPeopleLabel(): void {
  peopleCount.textContent = `${peopleShown()} on the map`;
  peopleMode.textContent = LAYER_LABEL[state.layer];
}

$<HTMLElement>('people-toggle').addEventListener('click', () => {
  peoplePanel.classList.toggle('folded');
});

function refreshInspect(): void {
  if (!state.selected) {
    inspect.hidden = true;
    return;
  }
  inspect.hidden = false;
  inspectTitle.textContent = selectionTitle(state.selected);
  inspectBody.innerHTML = selectionCard(state.selected, sim);
}

function focusOnCharacter(id: number, zoom = 40): void {
  const person = world.characters[id];
  if (!person) return;
  centerOn(cam, person.x, person.y);
  cam.zoom = Math.max(cam.zoom, zoom);
}

function firmMarks() {
  const pid = sim.state.player.characterId;
  const marks = [];
  for (const b of sim.state.businesses ?? []) {
    const city = b.cityId !== undefined ? cityById.get(b.cityId) : undefined;
    if (city) {
      marks.push({ id: b.id, x: city.x, y: city.y, name: b.name, own: b.ownerId === pid });
      continue;
    }
    const owner = world.characters[b.ownerId];
    if (owner) marks.push({ id: b.id, x: owner.x, y: owner.y, name: b.name, own: b.ownerId === pid });
  }
  return marks;
}

function focusOnBusiness(id: number): void {
  const firm = (sim.state.businesses ?? []).find((b) => b.id === id);
  if (!firm) return;
  const city = firm.cityId !== undefined ? cityById.get(firm.cityId) : undefined;
  const owner = world.characters[firm.ownerId];
  const anchor = city ?? owner;
  if (anchor) {
    centerOn(cam, anchor.x, anchor.y);
    cam.zoom = Math.max(cam.zoom, 25);
  }
  state.selected = { kind: 'business', id };
  refreshInspect();
}

function flash(text: string): void {
  saveState.textContent = text;
  window.setTimeout(() => {
    if (saveState.textContent === text) saveState.textContent = '';
  }, 2600);
}

// The minds start only after the player wakes them once. The choice is kept.
const params = new URLSearchParams(location.search);
if (params.get('minds') !== '0' && localStorage.getItem('imperium.mind.on') === '1') {
  void mind.start();
}

const nation = new NationPanel($<HTMLElement>('nation-panel'), sim, {
  onCountry: (countryId) => {
    const capitalProvince = world.provinces.find((p) => p.countryId === countryId && p.capital);
    const anchor = countryAnchor.get(countryId);
    const province = capitalProvince ?? world.provinces.find((p) => p.countryId === countryId);
    if (province) {
      centerOn(cam, province.x, province.y);
      cam.zoom = Math.max(1.9, Math.min(cam.zoom, 2.6));
      state.selected = { kind: 'province', id: province.id };
    } else if (anchor) {
      centerOn(cam, anchor.x, anchor.y);
    }
    refreshInspect();
  },
  onPerson: (id) => {
    state.focusId = id;
    focusOnCharacter(id, 30);
    state.selected = { kind: 'character', id };
    refreshInspect();
  },
  onBusiness: (id) => focusOnBusiness(id)
});

function refreshAll(): void {
  dateLabel.textContent = sim.dateLabel;
  refreshPeopleLabel();
  renderLife(lifePanel, sim);
  nation.render();
  refreshInspect();
}

sim.onTick = refreshAll;
sim.onNews = refreshAll;
mind.subscribe(refreshAll);
sim.onTerritoryChange = () => {
  renderer.refresh();
  refreshAll();
};

// layer radios
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="layer"]')) {
  input.addEventListener('change', () => {
    if (!input.checked) return;
    state.layer = input.value as Layer;
    oneBox.hidden = state.layer !== 'one';
    if (state.layer === 'one') {
      peoplePanel.classList.remove('folded');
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
  focusOnCharacter(playerId, 45);
  state.selected = { kind: 'character', id: playerId };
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
  peoplePanel.classList.remove('folded');
  oneBox.hidden = false;
  buildPersonList(personSelect, personSearch.value);
  personSelect.value = id;
  focusOnCharacter(state.focusId);
  refreshPeopleLabel();
  state.selected = { kind: 'character', id: state.focusId };
  refreshInspect();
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

// ---------------------------------------------------------------- clock

const SPEEDS = [0, 1600, 700, 200];
let speed = 0;

function setSpeed(next: number): void {
  speed = next;
  for (const [id, value] of [
    ['speed-pause', 0],
    ['speed-1', 1],
    ['speed-2', 2],
    ['speed-3', 3]
  ] as const) {
    $(id).classList.toggle('active', value === speed);
  }
}

$<HTMLElement>('speed-pause').addEventListener('click', () => setSpeed(0));
$<HTMLElement>('speed-1').addEventListener('click', () => setSpeed(1));
$<HTMLElement>('speed-2').addEventListener('click', () => setSpeed(2));
$<HTMLElement>('speed-3').addEventListener('click', () => setSpeed(3));

$<HTMLElement>('save-game').addEventListener('click', () => {
  flash(sim.saveLocal() ? 'Game saved' : 'Save failed');
});

$<HTMLElement>('load-game').addEventListener('click', () => {
  if (!sim.hasSave()) {
    flash('No save found');
    return;
  }
  const ok = sim.loadLocal();
  flash(ok ? 'Game loaded' : 'Load failed');
  if (ok) {
    setSpeed(0);
    focusOnCharacter(sim.state.player.characterId, 30);
    state.selected = { kind: 'character', id: sim.state.player.characterId };
    refreshAll();
  }
});

$<HTMLElement>('export-game').addEventListener('click', () => {
  sim.exportFile();
  flash('Save file exported');
});

$<HTMLElement>('import-game').addEventListener('click', () => {
  void sim.loadFile().then((ok) => {
    flash(ok ? 'Game loaded' : 'Import failed');
    if (ok) {
      setSpeed(0);
      focusOnCharacter(sim.state.player.characterId, 30);
      refreshAll();
    }
  });
});

// ---------------------------------------------------------------- picking

function businessAt(wx: number, wy: number, s: number): Selection | null {
  const tol = 11 / s;
  let best: Selection | null = null;
  let bestD = tol * tol;
  for (const mark of firmMarks()) {
    const dx = mark.x + 7 / s - wx;
    const dy = mark.y - 7 / s - wy;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = { kind: 'business', id: mark.id };
    }
  }
  return best;
}

function pickAt(sx: number, sy: number): Selection | null {
  const s = scaleOf(cam, renderer.width, renderer.height, world.width, world.height);
  const [wx, wy] = screenToWorld(cam, s, renderer.width, renderer.height, sx, sy);
  const firmHit = businessAt(wx, wy, s);
  if (firmHit) return firmHit;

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
  if (sel.kind === 'business') {
    const firm = (sim.state.businesses ?? []).find((b) => b.id === sel.id);
    if (!firm) return '';
    const city = firm.cityId !== undefined ? cityById.get(firm.cityId) : undefined;
    return `<strong>${firm.name}</strong><small>${firm.sector}${city ? ' - ' + city.name : ''} - ${firm.employees} hands</small>`;
  }
  if (sel.kind === 'character') {
    const c = world.characters[sel.id];
    const person = sim.state.people[c.id];
    const party = person && person.partyId >= 0 ? sim.state.parties[person.partyId].name : '';
    return `<strong>${c.name}</strong><small>${c.occupation}${party ? ' - ' + party : ''}${
      c.friend ? ' - your friend' : ''
    }</small>`;
  }
  if (sel.kind === 'city') {
    const c = cityById.get(sel.id);
    if (!c) return '';
    return `<strong>${c.name}</strong><small>${c.pop.toLocaleString('en-US')} people${
      c.capital ? ' - capital' : ''
    }</small>`;
  }
  const p = world.provinces.find((pr) => pr.id === sel.id);
  if (!p) return '';
  const country = world.countries[p.countryId];
  const countrySim = sim.state.countries[p.countryId];
  const ruling = countrySim ? sim.state.parties[countrySim.ruling].name : '';
  return `<strong>${p.name}</strong><small>${country?.name ?? ''} - ${p.terrain}${
    ruling ? ' - ' + ruling : ''
  }</small>`;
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
    return;
  }
  const typing =
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLTextAreaElement;
  if (event.code === 'Space' && !typing) {
    event.preventDefault();
    setSpeed(speed === 0 ? 2 : 0);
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
let tickAccum = 0;

function frame(now: number): void {
  const delta = now - lastFrame;
  lastFrame = now;

  const stats = renderer.draw(
    {
      camera: cam,
      hover: state.hover,
      selected: state.selected,
      layer: state.layer,
      focusId: state.focusId,
      firms: firmMarks()
    },
    now
  );

  zoomReadout.textContent = `${cam.zoom.toFixed(1)}x`;

  if (speed > 0 && !document.hidden) {
    tickAccum += delta;
    const step = SPEEDS[speed];
    let guard = 0;
    while (tickAccum >= step && guard < 4) {
      tickAccum -= step;
      sim.tick();
      guard++;
    }
  } else {
    tickAccum = 0;
  }

  frameCount++;
  frameAccum += delta;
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

refreshAll();
requestAnimationFrame(frame);

// small handle for the console and for future tooling, harmless in production
(window as unknown as { imperium: unknown }).imperium = {
  world,
  sim,
  mind,
  camera: cam,
  state,
  focusOnCharacter,
  pickAt,
  setSpeed,
  redraw: () =>
    renderer.draw(
      {
        camera: cam,
        hover: state.hover,
        selected: state.selected,
        layer: state.layer,
        focusId: state.focusId,
        firms: firmMarks()
      },
      performance.now()
    )
};
