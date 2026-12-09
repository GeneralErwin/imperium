import type { Character, City, Province } from '../world/types';
import type { Selection } from '../map/renderer';
import { cityById, countryById, formatNumber, provinceById, world } from '../world/data';

const TEMPERATURE: Record<string, string> = {
  plains: 'Open plains',
  hills: 'Rolling hills',
  mountains: 'High mountains',
  forest: 'Thick forest',
  marsh: 'Marshland',
  desert: 'Dry desert',
  tundra: 'Cold tundra',
  rainforest: 'Rainforest'
};

export function formatPop(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k';
  return String(Math.round(n));
}

function row(label: string, value: string): string {
  return `<div class="stat"><dt>${label}</dt><dd>${value}</dd></div>`;
}

function provinceCard(p: Province): string {
  const country = countryById.get(p.countryId);
  const cities = p.cities
    .map((id) => cityById.get(id))
    .filter((c): c is City => Boolean(c))
    .map((c) => c.name)
    .join(', ');
  return `
    <div class="kicker">Province of ${country?.name ?? '?'}</div>
    <h3>${p.name}${p.capital ? ' <span class="tag">Capital district</span>' : ''}</h3>
    <dl>
      ${row('Population', formatNumber(p.pop))}
      ${row('Terrain', TEMPERATURE[p.terrain] ?? p.terrain)}
      ${row('Towns', cities || 'None')}
    </dl>`;
}

function cityCard(c: City): string {
  const province = provinceById.get(c.provinceId);
  const country = countryById.get(c.countryId);
  return `
    <div class="kicker">${country?.name ?? '?'}</div>
    <h3>${c.name}${c.capital ? ' <span class="tag">Capital</span>' : ''}</h3>
    <dl>
      ${row('Population', formatNumber(c.pop))}
      ${row('Province', province?.name ?? '?')}
      ${row('Terrain', province ? TEMPERATURE[province.terrain] ?? province.terrain : '?')}
    </dl>`;
}

function wealthBar(value: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return `<div class="wealth"><div class="bar"><span style="width:${pct}%"></span></div><span>${pct}</span></div>`;
}

function characterCard(c: Character): string {
  const city = cityById.get(c.cityId);
  const province = provinceById.get(c.provinceId);
  const country = countryById.get(c.countryId);
  const relation = c.player ? '<span class="tag tag-you">This is you</span>' : c.friend ? '<span class="tag tag-friend">Friend</span>' : '';
  return `
    <div class="kicker">${country?.name ?? '?'}${c.player ? '' : ', not in your circle'}</div>
    <h3>${c.name} ${relation}</h3>
    <dl>
      ${row('Age', String(c.age))}
      ${row('Occupation', c.occupation)}
      ${row('Lives in', city ? city.name : province?.name ?? '?')}
      ${row('Province', province?.name ?? '?')}
    </dl>
    ${row('Standing', wealthBar(c.wealth)).replace('<dt>Standing</dt>', '').replace('<dd>', '<dd class="wide">')}
    ${c.player ? '' : `<button class="link" data-focus="${c.id}">Show only this person on the map</button>`}`;
}

export function selectionCard(sel: Selection): string {
  if (sel.kind === 'character') {
    const c = world.characters[sel.id];
    return c ? characterCard(c) : '';
  }
  if (sel.kind === 'city') {
    const c = cityById.get(sel.id);
    return c ? cityCard(c) : '';
  }
  const p = provinceById.get(sel.id);
  return p ? provinceCard(p) : '';
}

export function selectionTitle(sel: Selection): string {
  if (sel.kind === 'character') return 'Person';
  if (sel.kind === 'city') return 'City';
  return 'Province';
}

export function fillLegend(list: HTMLElement): void {
  const countries = [...world.countries].sort((a, b) => b.pop - a.pop);
  list.innerHTML = countries
    .map(
      (c) => `
      <li data-country="${c.id}">
        <span class="swatch" style="background:${c.color}"></span>
        <span class="legend-name">${c.name}</span>
        <span class="legend-pop">${formatPop(c.pop)}</span>
      </li>`
    )
    .join('');
}

export function buildPersonList(select: HTMLSelectElement, filter: string): void {
  const needle = filter.trim().toLowerCase();
  const groups = new Map<number, Character[]>();
  for (const c of world.characters) {
    if (needle && !c.name.toLowerCase().includes(needle)) continue;
    if (c.player) continue;
    if (!groups.has(c.countryId)) groups.set(c.countryId, []);
    groups.get(c.countryId)?.push(c);
  }
  const parts: string[] = [];
  for (const [countryId, people] of groups) {
    people.sort((a, b) => a.name.localeCompare(b.name));
    const country = countryById.get(countryId);
    const shown = people.slice(0, 60);
    parts.push(`<optgroup label="${country?.name ?? '?'}">`);
    for (const c of shown) {
      const city = cityById.get(c.cityId);
      parts.push(
        `<option value="${c.id}">${c.name} ${c.friend ? '*' : ''} ${city ? '- ' + city.name : ''}</option>`
      );
    }
    parts.push('</optgroup>');
  }
  select.innerHTML = parts.join('');
}
