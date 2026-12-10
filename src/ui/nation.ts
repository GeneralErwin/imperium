// Your world, not the state's. The right panel is about the people you know,
// the town you live in, your own journal, and the few public things you can
// touch once you hold a seat.

import { fmtMoney, fmtPercent, regimeName, shortMonth, type CountrySim } from '../game/model';
import type { Simulation } from '../game/sim';
import { cessionLeft, cessionNames, scenarioWarActive } from '../game/scenario';
import { warOf } from '../game/worldsim';
import { cityById, formatNumber } from '../world/data';
import { fillLegend } from './hud';

type Tab = 'circle' | 'town' | 'journal' | 'congress' | 'country';
type LogFilter = 'life' | 'headlines';

export interface PanelHandlers {
  onCountry: (id: number) => void;
  onPerson: (id: number) => void;
}

function row(label: string, value: string): string {
  return `<div class="stat"><dt>${label}</dt><dd>${value}</dd></div>`;
}

function bar(label: string, value: number, tone = ''): string {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return `<div class="meter ${tone}"><span class="meter-label">${label}</span><span class="meter-bar"><i style="width:${pct}%"></i></span><b>${pct}</b></div>`;
}

export class NationPanel {
  private tab: Tab = 'circle';
  private filter: LogFilter = 'life';
  private title: HTMLElement;
  private tag: HTMLElement;
  private body: HTMLElement;

  constructor(
    private root: HTMLElement,
    private sim: Simulation,
    private handlers: PanelHandlers
  ) {
    this.title = root.querySelector('#nation-title') as HTMLElement;
    this.tag = root.querySelector('#nation-tag') as HTMLElement;
    this.body = root.querySelector('#tab-body') as HTMLElement;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        this.tab = (button.getAttribute('data-tab') ?? 'circle') as Tab;
        this.syncTabs();
        this.render();
      });
    });
    this.syncTabs();
  }

  private syncTabs(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
      button.classList.toggle('active', button.getAttribute('data-tab') === this.tab);
    });
  }

  render(): void {
    const state = this.sim.state;
    const character = this.sim.world.characters[state.player.characterId];
    const city = cityById.get(character.cityId);
    this.title.textContent = 'Your world';
    this.tag.textContent = city ? `${city.name}` : '';

    if (this.tab === 'circle') this.body.innerHTML = this.circle();
    else if (this.tab === 'town') this.body.innerHTML = this.town();
    else if (this.tab === 'journal') this.body.innerHTML = this.journal();
    else if (this.tab === 'congress') this.body.innerHTML = this.congress();
    else this.body.innerHTML = this.country(this.sim.playerCountry());

    this.wire();
  }

  // ------------------------------------------------------------ your circle

  private circle(): string {
    const people = this.sim.relationsList();
    if (!people.length) {
      return `<div class="tab-section"><p class="tab-note">You know nobody here yet. Use Meet people at home or in town.</p></div>`;
    }
    const rows = people
      .map(
        (p) => `
        <li>
          <button class="circle-person" data-person="${p.id}">
            <span class="circle-head"><span class="circle-name">${p.name}</span><span class="circle-kind">${p.kind}</span></span>
            <span class="circle-meta">${p.occupation}${p.office !== 'none' ? ' · ' + this.officeText(p.office) : ''}</span>
            <span class="meter-bar circle-meter"><i style="width:${p.affinity}%"></i></span>
          </button>
          <span class="circle-actions">
            <button class="ghost" data-visit="${p.id}">Visit</button>
            <button class="ghost" data-help="${p.id}">Help</button>
          </span>
        </li>`
      )
      .join('');
    return `
      <div class="tab-section">
        <h3 class="tab-title">People you know</h3>
        <ul class="circle-list">${rows}</ul>
        <p class="tab-note">Visit or help one person a month. Click a name to find them on the map.</p>
      </div>`;
  }

  private officeText(office: string): string {
    if (office === 'head') return 'head of government';
    if (office === 'minister') return 'minister';
    if (office === 'leader') return 'party leader';
    if (office === 'mp') return 'member of Congress';
    return '';
  }

  // ------------------------------------------------------------ your town

  private town(): string {
    const state = this.sim.state;
    const character = this.sim.world.characters[state.player.characterId];
    const city = cityById.get(character.cityId);
    const province = this.sim.world.provinces[character.provinceId];
    const country = this.sim.world.countries[character.countryId];
    if (!city) return '<div class="tab-section"><p class="tab-note">You have no town.</p></div>';

    const figures = this.sim
      .townFigures()
      .map(
        (p) => `<li><button class="link-person" data-person="${p.id}">${p.name}</button><span class="muted">${p.occupation}</span></li>`
      )
      .join('');

    return `
      <div class="tab-section">
        ${row('Town', city.name)}
        ${row('Province', province?.name ?? '?')}
        ${row('Country', country?.name ?? '?')}
        ${row('People', formatNumber(Math.round(city.pop)))}
        ${row('Your household', `${fmtMoney(this.sim.householdCost())} a month`)}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Faces in ${city.name}</h3>
        <ul class="town-list">${figures || '<li class="empty">Nobody of note.</li>'}</ul>
        <p class="tab-note">The better off people of your own town. Click one to find them on the map.</p>
      </div>`;
  }

  // ------------------------------------------------------------ your journal

  private journal(): string {
    const state = this.sim.state;
    const events = state.log
      .filter((e) => (this.filter === 'life' ? e.kind === 'personal' : e.kind !== 'personal'))
      .slice(-60)
      .reverse();

    const list = events.length
      ? events
          .map(
            (e) =>
              `<li class="log-${e.kind}"><span class="log-when">${shortMonth(e.month, this.sim.startYear)}</span><span>${e.text}</span></li>`
          )
          .join('')
      : '<li class="empty">Nothing yet.</li>';

    const chips: [LogFilter, string][] = [
      ['life', 'Your life'],
      ['headlines', 'Headlines']
    ];

    return `
      <div class="log-filter">
        ${chips
          .map(
            ([key, label]) =>
              `<button class="chip${this.filter === key ? ' active' : ''}" data-log="${key}">${label}</button>`
          )
          .join('')}
      </div>
      <ul class="chronicle">${list}</ul>`;
  }

  // ------------------------------------------------------------ congress

  private congress(): string {
    const state = this.sim.state;
    const country = this.sim.playerCountry();
    const player = state.player;
    const inCongress = player.office !== 'none';
    const meta = this.sim.world.scenario;
    const bills = state.bills.filter((b) => b.countryId === country.id);
    const movements = state.movements.filter((m) => m.countryId === country.id);

    const billRows = bills.length
      ? bills
          .map(
            (b) =>
              `<li><div><b>${b.name}</b><small>${b.desc}</small></div><span class="muted">${b.support} for, ${
                b.against
              } against, ${b.monthsLeft} month${b.monthsLeft === 1 ? '' : 's'} left</span></li>`
          )
          .join('')
      : '<li class="empty">No bill is before Congress.</li>';

    const movementRows = movements.length
      ? movements
          .map(
            (m) =>
              `<li><div><b>${m.name}</b><small>Demands ${m.demand}</small></div><span class="muted">Strength ${Math.round(
                m.strength * 100
              )}%</span></li>`
          )
          .join('')
      : '<li class="empty">The streets are quiet.</li>';

    let mexican = '';
    if (meta) {
      const left = cessionLeft(this.sim.world, state);
      const names = cessionNames(this.sim.world);
      const atWar = scenarioWarActive(state, this.sim.world);
      const canSend = inCongress && player.actionMonth !== state.month && left.length > 0;
      mexican = `
        <div class="tab-section">
          <h3 class="tab-title">The Mexican lands</h3>
          <p class="tab-note">${names.join(', ')}. ${
            left.length ? `${left.length} still fly the Mexican flag.` : 'All of it is American now.'
          }</p>
          ${left.length ? row('Asking price', fmtMoney(meta.offer)) : ''}
          ${row('Treasury', fmtMoney(country.treasury))}
          ${row('At war with Mexico', atWar ? 'Yes' : 'No')}
          ${
            left.length
              ? `<div class="offer-row">
                   <input id="offer-amount" type="number" min="1" max="500" step="1" value="${Math.round(
                     meta.offer / 1e6
                   )}" />
                   <span class="muted">million dollars</span>
                   <button id="send-offer" class="ghost" ${canSend ? '' : 'disabled'}>Send</button>
                 </div>
                 <div class="offer-row">
                   <button id="declare-war" class="ghost" ${canSend && !atWar ? '' : 'disabled'}>Declare war</button>
                 </div>`
              : ''
          }
          <p class="tab-note">${
            inCongress
              ? 'One motion a month. The offer needs money in the treasury.'
              : 'You need a seat in Congress to move on this. Until then the country carries on without you.'
          }</p>
        </div>`;
    }

    return `
      ${mexican}
      <div class="tab-section">
        <h3 class="tab-title">Bills in Congress</h3>
        <ul class="event-list">${billRows}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Movements</h3>
        <ul class="event-list">${movementRows}</ul>
      </div>`;
  }

  // ------------------------------------------------------------ the country

  private country(c: CountrySim): string {
    const state = this.sim.state;
    const definition = this.sim.world.countries[c.id];
    const parties = c.parties.map((id) => state.parties[id]).sort((a, b) => b.seats - a.seats);
    const ruling = state.parties[c.ruling];
    const monthsToElection = c.nextElection >= 0 ? c.nextElection - state.month : -1;
    const war = warOf(state, c.id);

    const partyRows = parties
      .map(
        (p) => `
        <li>
          <span class="swatch" style="background:${p.color}"></span>
          <span class="party-name">${p.name}</span>
          <span class="party-seats">${p.seats}</span>
        </li>`
      )
      .join('');

    return `
      <div class="tab-section">
        ${row('Population', formatNumber(definition.pop))}
        ${row('Economy', fmtMoney(c.gdp))}
        ${row('Growth', fmtPercent(c.growth))}
        ${row('Unemployment', fmtPercent(c.unemployment))}
        ${row('Inflation', fmtPercent(c.inflation))}
        ${row('Debt', `${fmtMoney(c.debt)} (${fmtPercent(c.debt / Math.max(1, c.gdp), 0)})`)}
      </div>
      <div class="tab-section">
        ${bar('Stability', c.stability)}
        ${bar('Legitimacy', c.legitimacy)}
        ${bar('Unrest', c.unrest, 'meter-warn')}
        ${row('Army', formatNumber(Math.round(c.army)))}
        ${row(
          'At war',
          war ? this.sim.world.countries[war.a === c.id ? war.b : war.a].name : 'No'
        )}
      </div>
      <div class="tab-section">
        ${row('Regime', regimeName(c.regime))}
        ${row('Ruling party', ruling.name)}
        ${row(
          'Next election',
          monthsToElection >= 0 ? `${this.sim.label(state.month + monthsToElection)}` : 'None'
        )}
        <ul class="party-list">${partyRows}</ul>
      </div>`;
  }

  // ------------------------------------------------------------ wiring

  private wire(): void {
    this.body.querySelectorAll<HTMLButtonElement>('[data-person]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = Number(button.getAttribute('data-person'));
        if (Number.isFinite(id)) this.handlers.onPerson(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-visit]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = Number(button.getAttribute('data-visit'));
        if (Number.isFinite(id)) this.sim.visitPerson(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-help]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = Number(button.getAttribute('data-help'));
        if (Number.isFinite(id)) this.sim.helpPerson(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-log]').forEach((button) => {
      button.addEventListener('click', () => {
        this.filter = (button.getAttribute('data-log') ?? 'life') as LogFilter;
        this.render();
      });
    });

    const offer = this.body.querySelector<HTMLButtonElement>('#send-offer');
    const amount = this.body.querySelector<HTMLInputElement>('#offer-amount');
    if (offer && amount) {
      offer.addEventListener('click', () => {
        const millions = Number(amount.value);
        if (Number.isFinite(millions) && millions > 0) this.sim.sendOffer(Math.round(millions * 1_000_000));
      });
    }

    const warButton = this.body.querySelector<HTMLButtonElement>('#declare-war');
    if (warButton) {
      warButton.addEventListener('click', () => {
        this.sim.declareWar();
      });
    }
  }
}

// The legend is no longer a tab, but other code may still ask for it.
export function fillLegendInto(list: HTMLElement): void {
  fillLegend(list);
}
