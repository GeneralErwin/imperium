// The nation panel: your country, its politics, the wider world, the chronicle
// of what happened, and the list of countries.

import { fmtMoney, fmtPercent, regimeName, shortMonth, type CountrySim } from '../game/model';
import type { Simulation } from '../game/sim';
import { cessionLeft, cessionNames, scenarioWarActive } from '../game/scenario';
import { relationBetween, warOf } from '../game/worldsim';
import { formatNumber } from '../world/data';
import { fillLegend } from './hud';

type Tab = 'realm' | 'politics' | 'world' | 'chronicle' | 'countries';
type LogFilter = 'all' | 'personal' | 'nation' | 'world';

function row(label: string, value: string, wide = false): string {
  return `<div class="stat${wide ? ' stat-wide' : ''}"><dt>${label}</dt><dd>${value}</dd></div>`;
}

function bar(label: string, value: number, tone = ''): string {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return `<div class="meter ${tone}"><span class="meter-label">${label}</span><span class="meter-bar"><i style="width:${pct}%"></i></span><b>${pct}</b></div>`;
}

export class NationPanel {
  private tab: Tab = 'realm';
  private filter: LogFilter = 'all';
  private title: HTMLElement;
  private tag: HTMLElement;
  private body: HTMLElement;

  constructor(private root: HTMLElement, private sim: Simulation, private onCountry: (id: number) => void) {
    this.title = root.querySelector('#nation-title') as HTMLElement;
    this.tag = root.querySelector('#nation-tag') as HTMLElement;
    this.body = root.querySelector('#tab-body') as HTMLElement;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        this.tab = (button.getAttribute('data-tab') ?? 'realm') as Tab;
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
    const country = this.sim.playerCountry();
    const definition = this.sim.world.countries[country.id];
    this.title.textContent = definition.name;
    this.tag.textContent = regimeName(country.regime);

    if (this.tab === 'realm') this.body.innerHTML = this.realm(country);
    else if (this.tab === 'politics') this.body.innerHTML = this.politics(country);
    else if (this.tab === 'world') this.body.innerHTML = this.world(country);
    else if (this.tab === 'chronicle') this.body.innerHTML = this.chronicle(country);
    else this.body.innerHTML = this.countriesTab();

    this.wire();
  }

  private realm(c: CountrySim): string {
    const definition = this.sim.world.countries[c.id];
    const perHead = c.gdp / Math.max(1, definition.pop);
    const debtShare = c.debt / Math.max(1, c.gdp);
    const war = warOf(this.sim.state, c.id);
    return `
      ${this.mexicanLands(c)}
      <div class="tab-section">
        ${row('Population', formatNumber(definition.pop))}
        ${row('Economy', fmtMoney(c.gdp))}
        ${row('Per head', fmtMoney(perHead))}
        ${row('Growth', fmtPercent(c.growth))}
        ${row('Unemployment', fmtPercent(c.unemployment))}
        ${row('Inflation', fmtPercent(c.inflation))}
        ${row('Treasury', fmtMoney(c.treasury))}
        ${row('Debt', `${fmtMoney(c.debt)} (${fmtPercent(debtShare, 0)} of GDP)`)}
      </div>
      <div class="tab-section">
        ${bar('Stability', c.stability)}
        ${bar('Legitimacy', c.legitimacy)}
        ${bar('Unrest', c.unrest, 'meter-warn')}
      </div>
      <div class="tab-section">
        ${row('Army', formatNumber(Math.round(c.army)))}
        ${row('Army morale', fmtPercent(c.morale, 0))}
        ${row('Defence share', fmtPercent(c.militaryShare))}
        ${row('At war', war ? this.sim.world.countries[war.a === c.id ? war.b : war.a].name : 'No')}
      </div>`;
  }

  private mexicanLands(c: CountrySim): string {
    const meta = this.sim.world.scenario;
    if (!meta) return '';
    const left = cessionLeft(this.sim.world, this.sim.state);
    const names = cessionNames(this.sim.world);
    const atWar = scenarioWarActive(this.sim.state, this.sim.world);
    const status = left.length
      ? `${left.length} of ${names.length} regions still fly the Mexican flag.`
      : 'All of it is American now.';
    return `
      <div class="tab-section">
        <h3 class="tab-title">The Mexican lands</h3>
        <p class="tab-note">${names.join(', ')}. ${status}</p>
        ${left.length ? row('Asking price', fmtMoney(meta.offer)) : ''}
        ${row('Treasury', fmtMoney(c.treasury))}
        ${row('At war with Mexico', atWar ? 'Yes' : 'No')}
        ${
          left.length
            ? `<div class="offer-row">
                 <input id="offer-amount" type="number" min="1" max="500" step="1" value="${Math.round(
                   meta.offer / 1e6
                 )}" />
                 <span class="muted">million dollars</span>
                 <button id="send-offer" class="ghost">Send</button>
               </div>`
            : ''
        }
      </div>`;
  }

  private politics(c: CountrySim): string {
    const state = this.sim.state;
    const parties = c.parties.map((id) => state.parties[id]).sort((a, b) => b.seats - a.seats);
    const ruling = state.parties[c.ruling];
    const bills = state.bills.filter((b) => b.countryId === c.id);
    const movements = state.movements.filter((m) => m.countryId === c.id);
    const monthsToElection = c.nextElection >= 0 ? c.nextElection - state.month : -1;

    const seatBar = parties
      .map((p) => `<span style="width:${(p.seats / c.seatsTotal) * 100}%;background:${p.color}"></span>`)
      .join('');

    const partyRows = parties
      .map(
        (p) => `
        <li>
          <span class="swatch" style="background:${p.color}"></span>
          <span class="party-name">${p.name}</span>
          <span class="party-leader muted">${
            p.leaderId >= 0 ? this.sim.world.characters[p.leaderId].name : 'No leader'
          }</span>
          <span class="party-seats">${p.seats}</span>
        </li>`
      )
      .join('');

    const factionRows = ruling.factions
      .map((f) => `<li><span>${f.name}</span><span class="muted">${Math.round(f.weight * 100)}% of the party</span></li>`)
      .join('');

    const billRows = bills.length
      ? bills
          .map(
            (b) =>
              `<li><div><b>${b.name}</b><small>${b.desc}</small></div><span class="muted">${b.support} for, ${
                b.against
              } against, ${b.monthsLeft} month${b.monthsLeft === 1 ? '' : 's'} left</span></li>`
          )
          .join('')
      : '<li class="empty">No bill is before parliament.</li>';

    const movementRows = movements.length
      ? movements
          .map(
            (m) =>
              `<li><div><b>${m.name}</b><small>Demands ${m.demand}</small></div><span class="muted">Strength ${Math.round(
                m.strength * 100
              )}%${
                m.leaderId >= 0 ? `, led by ${this.sim.world.characters[m.leaderId].name}` : ''
              }</span></li>`
          )
          .join('')
      : '<li class="empty">The streets are quiet.</li>';

    return `
      <div class="tab-section">
        <div class="seats-bar">${seatBar}</div>
        ${row('Ruling party', ruling.name)}
        ${row('Seats', `${ruling.seats} of ${c.seatsTotal}`)}
        ${row(
          'Next election',
          monthsToElection >= 0
            ? `${this.sim.label(state.month + monthsToElection)} (in ${monthsToElection} months)`
            : 'None'
        )}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Parties</h3>
        <ul class="party-list">${partyRows}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Factions of the ${ruling.name}</h3>
        <ul class="faction-list">${factionRows}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Bills</h3>
        <ul class="event-list">${billRows}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Movements</h3>
        <ul class="event-list">${movementRows}</ul>
      </div>`;
  }

  private world(c: CountrySim): string {
    const state = this.sim.state;
    const powers = [...state.countries].sort((a, b) => b.gdp - a.gdp).slice(0, 10);
    const powerRows = powers
      .map((p) => {
        const definition = this.sim.world.countries[p.id];
        const relation = p.id === c.id ? 100 : relationBetween(state, c.id, p.id);
        const tone = relation < -30 ? 'bad' : relation > 30 ? 'good' : '';
        return `<li><span>${definition.name}</span><span class="muted">${fmtMoney(p.gdp)}</span><span class="rel ${tone}">${
          p.id === c.id ? 'you' : relation > 0 ? `+${Math.round(relation)}` : Math.round(relation)
        }</span></li>`;
      })
      .join('');

    const wars = state.wars
      .filter((w) => w.a === c.id || w.b === c.id)
      .map((w) => {
        const other = w.a === c.id ? w.b : w.a;
        return `<li><div><b>War with ${this.sim.world.countries[other].name}</b><small>Over ${
          w.cause
        }, ${w.months} months in</small></div><span class="muted">${w.dead.toLocaleString('en-US')} dead</span></li>`;
      })
      .join('');

    const treaties = state.treaties
      .map((key) => key.split(':').map(Number))
      .filter((pair) => pair.includes(c.id))
      .map((pair) => {
        const other = pair[0] === c.id ? pair[1] : pair[0];
        return `<li><span>Trade agreement with ${this.sim.world.countries[other].name}</span></li>`;
      })
      .join('');

    return `
      <div class="tab-section">
        <h3 class="tab-title">Your standing abroad</h3>
        <ul class="power-list">${powerRows}</ul>
        <p class="tab-note">The number is how friendly that government is with yours.</p>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Wars</h3>
        <ul class="event-list">${wars || '<li class="empty">Your country is at peace.</li>'}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Agreements</h3>
        <ul class="event-list">${treaties || '<li class="empty">No trade agreements.</li>'}</ul>
      </div>`;
  }

  private chronicle(c: CountrySim): string {
    const events = this.sim.state.log
      .filter((e) => e.kind === 'world' || e.countryId === c.id || e.kind === 'personal')
      .filter((e) => this.filter === 'all' || e.kind === this.filter)
      .slice(-50)
      .reverse();

    const list = events.length
      ? events
          .map(
            (e) =>
              `<li class="log-${e.kind}"><span class="log-when">${shortMonth(e.month, this.sim.startYear)}</span><span>${e.text}</span></li>`
          )
          .join('')
      : '<li class="empty">Nothing has happened yet.</li>';

    const filters: [LogFilter, string][] = [
      ['all', 'All'],
      ['personal', 'You'],
      ['nation', 'Nation'],
      ['world', 'World']
    ];

    return `
      <div class="log-filter">
        ${filters
          .map(
            ([key, label]) =>
              `<button class="chip${this.filter === key ? ' active' : ''}" data-log="${key}">${label}</button>`
          )
          .join('')}
      </div>
      <ul class="chronicle">${list}</ul>`;
  }

  private countriesTab(): string {
    return '<ul id="legend-list"></ul>';
  }

  private wire(): void {
    const offer = this.body.querySelector<HTMLButtonElement>('#send-offer');
    const amount = this.body.querySelector<HTMLInputElement>('#offer-amount');
    if (offer && amount) {
      offer.addEventListener('click', () => {
        const millions = Number(amount.value);
        if (Number.isFinite(millions) && millions > 0) {
          this.sim.sendOffer(Math.round(millions * 1_000_000));
        }
      });
    }

    this.body.querySelectorAll<HTMLButtonElement>('[data-log]').forEach((button) => {
      button.addEventListener('click', () => {
        this.filter = (button.getAttribute('data-log') ?? 'all') as LogFilter;
        this.render();
      });
    });

    const legend = this.body.querySelector<HTMLElement>('#legend-list');
    if (legend) {
      fillLegend(legend);
      legend.addEventListener('click', (event) => {
        const item = (event.target as HTMLElement).closest('li');
        if (!item) return;
        const id = Number(item.getAttribute('data-country'));
        if (Number.isFinite(id)) this.onCountry(id);
      });
    }
  }
}
