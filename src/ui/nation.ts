// Your world: the people you know, the town you live in, its workplaces and
// meetings, your own journal, and the few public things a seat in Congress
// puts in your hands. The country is context, not a control panel.

import { fmtMoney, fmtPercent, regimeName, shortMonth, type CountrySim } from '../game/model';
import type { Simulation } from '../game/sim';
import { cessionLeft, cessionNames, scenarioWarActive } from '../game/scenario';
import { mind, MODEL_FILE } from '../game/mind';
import { tierName } from '../game/town';
import { warOf } from '../game/worldsim';
import { commandReadiness } from '../game/military';
import { LAW_AREAS } from '../game/constitution';
import { cityById, formatNumber } from '../world/data';

type Tab = 'people' | 'town' | 'meetings' | 'journal' | 'congress' | 'country' | 'world';
type LogFilter = 'life' | 'headlines';

function meterRow(label: string, pct: number, suffix = ''): string {
  const value = Math.round(Math.min(100, Math.max(0, pct)));
  return `<div class="meter-row"><span class="meter-label">${label}</span><span class="meter-bar"><i style="width:${value}%"></i></span><b>${value}${suffix}</b></div>`;
}

function statCard(label: string, value: string, sub = '', wide = false): string {
  return `<div class="stat-card${wide ? ' wide' : ''}"><small>${label}</small><b>${value}</b>${sub ? `<span class="stat-sub">${sub}</span>` : ''}</div>`;
}

const SUPPLY_ICON: Record<string, string> = {
  grain: 'grain',
  cloth: 'cloth',
  iron: 'iron',
  timber: 'timber',
  coal: 'coal'
};

export interface PanelHandlers {
  onCountry: (id: number) => void;
  onPerson: (id: number) => void;
  onBusiness?: (id: number) => void;
}

function row(label: string, value: string): string {
  return `<div class="stat"><dt>${label}</dt><dd>${value}</dd></div>`;
}


export class NationPanel {
  private tab: Tab = 'people';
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
        this.tab = (button.getAttribute('data-tab') ?? 'people') as Tab;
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
    this.tag.textContent = city ? city.name : '';

    this.body.innerHTML = this.mindBar() + this.tabBody();
    this.wire();
  }

  private tabBody(): string {
    if (this.tab === 'people') return this.people();
    if (this.tab === 'town') return this.town();
    if (this.tab === 'meetings') return this.meetings();
    if (this.tab === 'journal') return this.journal();
    if (this.tab === 'congress') return this.congress();
    if (this.tab === 'world') return this.worldTab();
    return this.country(this.sim.playerCountry());
  }

  // ------------------------------------------------------------ the minds

  private mindBar(): string {
    if (mind.state === 'loading') {
      const pct = Math.round(mind.progress * 100);
      return `<div class="mind-line"><span class="mind-dot loading"></span>${mind.message}<span class="mind-pct">${pct}%</span></div>`;
    }
    if (mind.ready) {
      return `<div class="mind-line"><span class="mind-dot on"></span>${mind.voices} local ${
        mind.voices === 1 ? 'mind' : 'minds'
      } awake, one per person as their turn comes.<button class="ghost tiny" id="mind-stop">Off</button></div>`;
    }
    if (mind.state === 'error') {
      return `<div class="mind-line"><span class="mind-dot error"></span>${mind.message}<button class="ghost tiny" id="mind-start">Try again</button></div>`;
    }
    return `<div class="mind-line"><span class="mind-dot"></span>People live by the rules.<button class="ghost tiny" id="mind-start">Wake the local minds</button><button class="ghost tiny" id="mind-file">Model file</button></div>`;
  }

  // ------------------------------------------------------------ people

  private people(): string {
    const list = this.sim.relationsList();
    if (!list.length) {
      return `<div class="tab-section"><p class="tab-note">You know nobody here yet. Use Meet people at home or go to a meeting.</p></div>`;
    }
    const rows = list
      .map(
        (p) => `
        <li>
          <button class="circle-person" data-person="${p.id}">
            <span class="circle-head"><span class="circle-name">${p.name}</span><span class="circle-kind">${p.kind}</span></span>
            <span class="circle-meta">${p.occupation}${p.office !== 'none' ? ' - ' + this.officeText(p.office) : ''}</span>
            <span class="meter-bar circle-meter"><i style="width:${p.affinity}%"></i></span>
          </button>
          <span class="circle-actions">
            <button class="ghost tiny" data-visit="${p.id}">Visit</button>
            <button class="ghost tiny" data-help="${p.id}">Help</button>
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

  // ------------------------------------------------------------ town

  private town(): string {
    const state = this.sim.state;
    const info = this.sim.townInfo();
    if (!info) return '<div class="tab-section"><p class="tab-note">You have no town.</p></div>';
    const { city, tier, workplaces } = info;
    const province = this.sim.world.provinces[this.sim.world.characters[state.player.characterId].provinceId];
    const country = this.sim.world.countries[city.countryId];
    const player = state.player;
    const busy = player.actionMonth === state.month;

    const jobs = workplaces
      .map(
        (w) => `
        <li class="job">
          <div class="job-main">
            <span class="job-name">${w.name}</span>
            <span class="job-line">${w.line}</span>
            <span class="job-meta">${w.workers} hands - ${fmtMoney(w.wage)} a month - ${w.job}</span>
          </div>
          <button class="ghost tiny" data-job="${w.id}" ${
            busy || player.workplaceId === w.id ? 'disabled' : ''
          }>${player.workplaceId === w.id ? 'Your place' : 'Work here'}</button>
        </li>`
      )
      .join('');

    const figures = this.sim
      .townFigures()
      .map(
        (p) => `<li><button class="link-person" data-person="${p.id}">${p.name}</button><span class="muted">${p.occupation}</span></li>`
      )
      .join('');

    return `
      <div class="town-head">
        <div class="town-name">${city.name}</div>
        <div class="town-sub">${tierName(tier)} in ${province?.name ?? '?'}, ${country?.name ?? '?'}</div>
        <div class="town-sub">${formatNumber(Math.round(city.pop))} people</div>
      </div>
      <div class="tab-section">
        <div class="stat-grid">
          ${player.workplace ? statCard('Workplace', player.workplace, `${fmtMoney(player.monthly)} a month`, true) : ''}
          ${statCard('Household', `${fmtMoney(this.sim.householdCost())}/mo`)}
          ${statCard('Wage', `${fmtMoney(player.monthly)}/mo`)}
        </div>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Work in ${city.name}</h3>
        <ul class="job-list">${jobs}</ul>
        <p class="tab-note">A new place changes your trade and your pay. It costs the month.</p>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Faces in ${city.name}</h3>
        <ul class="town-list">${figures || '<li class="empty">Nobody of note.</li>'}</ul>
      </div>`;
  }

  // ------------------------------------------------------------ meetings

  private meetings(): string {
    const info = this.sim.townInfo();
    if (!info) return '<div class="tab-section"><p class="tab-note">No meetings here.</p></div>';
    const done = this.sim.meetingDone();
    const rows = info.meetings
      .map(
        (m) => `
        <li class="meeting">
          <div class="meeting-main">
            <span class="meeting-name">${m.name}</span>
            <span class="meeting-place">${m.place} - about ${m.people} people</span>
            <span class="meeting-about">${m.about}</span>
          </div>
          <button class="ghost tiny" data-meeting="${m.id}" ${done ? 'disabled' : ''}>Go</button>
        </li>`
      )
      .join('');
    return `
      <div class="tab-section">
        <h3 class="tab-title">This month in ${info.city.name}</h3>
        <ul class="meeting-list">${rows}</ul>
        <p class="tab-note">${
          done ? 'You have been out once this month.' : 'One meeting a month. You meet neighbours and gain a little standing.'
        }</p>
      </div>`;
  }

  // ------------------------------------------------------------ journal

  private journal(): string {
    const state = this.sim.state;
    const events = state.log
      .filter((e) => (this.filter === 'life' ? e.kind === 'personal' : e.kind !== 'personal'))
      .slice(-80)
      .reverse();
    // Headlines: newest first, however many older entries the log holds.
    const shown =
      this.filter === 'headlines'
        ? [...state.log].reverse().filter((e) => e.kind !== 'personal').slice(0, 80)
        : events;

    const list = shown.length
      ? shown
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
            ([key, label]) => `<button class="chip${this.filter === key ? ' active' : ''}" data-log="${key}">${label}</button>`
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
              `<li><div><b>${b.name}</b><small>${b.desc}</small></div><span class="muted">${b.support} for, ${b.against} against, ${b.monthsLeft} month${b.monthsLeft === 1 ? '' : 's'} left</span></li>`
          )
          .join('')
      : '<li class="empty">No bill is before Congress.</li>';

    const movementRows = movements.length
      ? movements
          .map(
            (m) =>
              `<li><div><b>${m.name}</b><small>Demands ${m.demand}</small></div><span class="muted">Strength ${Math.round(m.strength * 100)}%</span></li>`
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
                   <input id="offer-amount" type="number" min="1" max="500" step="1" value="${Math.round(meta.offer / 1e6)}" />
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

    const system = country.electoralSystem ?? 'proportional';
    const seatRows = country.parties
      .map((id) => state.parties[id])
      .filter(Boolean)
      .sort((a, b) => b.support - a.support)
      .map((p) => {
        const share = Math.round((p.support / Math.max(0.0001, country.parties.reduce((s, id) => s + (state.parties[id]?.support ?? 0), 0))) * 100);
        const fairSeats = Math.round((p.support / Math.max(0.0001, country.parties.reduce((s, id) => s + (state.parties[id]?.support ?? 0), 0))) * country.seatsTotal);
        const diff = p.seats - fairSeats;
        const tag = diff === 0 ? '' : diff > 0 ? ` (+${diff} over its share)` : ` (${diff} under its share)`;
        return `<li><div><b>${p.name}</b><small>${share}% support</small></div><span class="muted">${p.seats} of ${country.seatsTotal} seats${tag}</span></li>`;
      })
      .join('');

    return `
      <div class="tab-section">
        <h3 class="tab-title">Seats in Congress</h3>
        <p class="tab-note">Elected by ${system}. ${system === 'proportional' ? 'Seats follow support closely.' : 'The winner takes more seats than its share of the vote.'} Law: ${country.laws?.political ?? 'No political law on record.'}</p>
        <ul class="event-list">${seatRows}</ul>
      </div>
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

  // ------------------------------------------------------------ country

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
    const seatsTotal = parties.reduce((sum, p) => sum + p.seats, 0);
    const seatsBar = seatsTotal > 0
      ? parties.map((p) => `<span style="background:${p.color};width:${Math.round((p.seats / seatsTotal) * 100)}%"></span>`).join('')
      : '';
    const armyPct = Math.min(100, (c.army / Math.max(1, definition.pop)) * 100 * 20);

    return `
      <div class="tab-section">
        <h3 class="tab-title">The country at a glance</h3>
        <div class="stat-grid">
          ${statCard('Population', formatNumber(Math.round(definition.pop)))}
          ${statCard('Economy', fmtMoney(c.gdp))}
          ${statCard('Growth', fmtPercent(c.growth))}
          ${statCard('Inflation', fmtPercent(c.inflation))}
          ${statCard('Unemployment', fmtPercent(c.unemployment))}
          ${statCard('Debt', `${fmtMoney(c.debt)} (${fmtPercent(c.debt / Math.max(1, c.gdp), 0)})`)}
        </div>
      </div>
      <div class="tab-section">
        ${meterRow('Stability', c.stability * 100, '%')}
        ${meterRow('Legitimacy', c.legitimacy * 100, '%')}
        ${meterRow('Unrest', c.unrest * 100, '%')}
        ${meterRow('Army', armyPct, '')}
        <div class="tab-note">${formatNumber(Math.round(c.army))} soldiers. At war: ${war ? this.sim.world.countries[war.a === c.id ? war.b : war.a].name : 'nobody'}.</div>
      </div>
      <div class="tab-section">
        ${row('Regime', regimeName(c.regime))}
        ${row('Ruling party', ruling.name)}
        ${row('Next election', monthsToElection >= 0 ? this.sim.label(state.month + monthsToElection) : 'None')}
        <div class="seats-bar">${seatsBar}</div>
        <ul class="party-list">${partyRows}</ul>
      </div>`;
  }

  // ------------------------------------------------------------ world tab

  private worldTab(): string {
    const state = this.sim.state;
    const home = this.sim.playerCountry().id;

    const marketCards = state.countries
      .slice(0, 6)
      .map((c) => {
        const name = this.sim.world.countries[c.id].name;
        const isHome = c.id === home;
        return `
        <div class="world-card${isHome ? ' is-home' : ''}">
          <div class="world-card-top"><span class="world-card-name">${name}</span>${isHome ? '<span class="world-card-tag">Home</span>' : ''}</div>
          <div class="world-card-line">Prices ${Math.round(c.prices)} &middot; wages ${fmtMoney(c.wages)} &middot; jobless ${fmtPercent(c.unemployment)}</div>
        </div>`;
      })
      .join('');

    const orgCards = [
      ...(state.organizations ?? []).slice(0, 6).map((o: any) => {
        const influencePct = Math.round((o.influence ?? 0) * 100);
        return `
        <div class="world-card">
          <div class="world-card-top"><span class="world-card-name">${o.name}</span><span class="world-card-tag">${formatNumber(o.members.length)} members</span></div>
          <div class="world-card-line">${o.purpose}</div>
          ${meterRow('Influence', influencePct, '%')}
        </div>`;
      }),
      ...(state.socialOrgs ?? [])
        .filter((o: any) => o.countryId === home)
        .slice(0, 6)
        .map((o: any) => {
          const members = Math.round(o.members ?? 0);
          return `
        <div class="world-card">
          <div class="world-card-top"><span class="world-card-name">${o.name}</span><span class="world-card-tag">${formatNumber(members)} members</span></div>
          <div class="world-card-line">${o.kind} at home</div>
          ${meterRow('Members', Math.min(100, Math.round((members / 3000) * 100)), '')}
        </div>`;
        }),
      ...(state.movements ?? [])
        .filter((m) => m.countryId === home)
        .slice(0, 6)
        .map((m) => {
          const strengthPct = Math.round(m.strength * 100);
          return `
        <div class="world-card">
          <div class="world-card-top"><span class="world-card-name">${m.name}</span><span class="world-card-tag">${strengthPct}% strong</span></div>
          <div class="world-card-line">Wants ${m.demand}.</div>
          ${meterRow('Strength', strengthPct, '%')}
        </div>`;
        })
    ].join('');

    const supplies = this.sim.playerCountry().supplies ?? [];
    const supplyRows = supplies
      .map((g) => {
        const ratio = g.demand > 0 ? Math.min(100, Math.round((g.supply / g.demand) * 100)) : 100;
        const icon = SUPPLY_ICON[g.name] ?? g.name;
        return `
        <div class="supply-row">
          <span class="supply-name">${icon}</span>
          <span class="supply-bar"><i style="width:${ratio}%"></i></span>
          <span class="supply-val">${Math.round(g.supply)}/${Math.round(g.demand)} &middot; ${Math.round(g.price)}</span>
        </div>`;
      })
      .join('');

    const armyCard = (() => {
      const c = this.sim.playerCountry();
      const readiness = Math.round(commandReadiness(c) * 100);
      const logistics = Math.round((c.logistics ?? 0.5) * 100);
      const opinion = c.publicOpinion != null ? Math.round(c.publicOpinion * 100) : null;
      const opinionRow = opinion != null ? meterRow('Opinion', opinion, '%') : '';
      return `
        <div class="world-card army-card">
          <div class="world-card-top"><span class="world-card-name">Army</span><span class="world-card-tag">${c.doctrine ?? 'defensive'} doctrine</span></div>
          <div class="world-card-line">${formatNumber(Math.round(c.army))} soldiers at home.</div>
          <div class="army-meters">
            ${meterRow('Ready', readiness, '%')}
            ${meterRow('Supply', logistics, '%')}
            ${opinionRow}
          </div>
        </div>`;
    })();

    const convoEntries = state.log.filter((e) => e.kind === 'personal').slice(-6).reverse();
    const convo = convoEntries.length
      ? convoEntries
          .map((e) => {
            const text = e.text.replace(/^You[^.!?]*[.!?]\s*/, '');
            return `<div class="speech">${text}</div>`;
          })
          .join('')
      : '<div class="speech empty">Nobody has spoken yet.</div>';

    const history = (state.actionHistory ?? []).slice(-10).reverse().map((h) => `<li>${h}</li>`).join('');
    const relations = this.sim.relationsList();
    const talkFriends = relations
      .map((p) => `<option value="${p.id}">${p.name}</option>`)
      .join('');
    const playerId = state.player.characterId;
    const talkOptions = `<option value="${playerId}">Myself (${this.sim.world.characters[playerId]?.name ?? 'You'})</option>${talkFriends}`;

    return `
      <div class="tab-section">
        <h3 class="tab-title">Markets</h3>
        <div class="world-cards">${marketCards || '<div class="speech empty">No data.</div>'}</div>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Organizations at home</h3>
        <div class="world-cards">${orgCards || '<div class="speech empty">Quiet.</div>'}</div>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Businesses</h3>
        ${this.businessCards()}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Laws and constitution at home</h3>
        ${this.lawCards()}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Food, cloth and iron at home</h3>
        ${supplyRows ? `<div class="supply-list">${supplyRows}</div>` : '<div class="speech empty">No word yet.</div>'}
        ${armyCard}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Last words to you</h3>
        ${convo}
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Talk to someone</h3>
        <div class="talk-box">
          <div class="offer-row">
            <span class="talk-label">Who</span>
            <select id="conv-person-sel">${talkOptions}</select>
          </div>
          <div class="offer-row">
            <input id="conv-person" type="number" min="0" value="${playerId}" hidden />
            <input id="conv-text" type="text" placeholder="Say something" />
            <button id="conv-send" class="ghost">Send</button>
          </div>
        </div>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Describe an action</h3>
        <div class="offer-row">
          <input id="action-text" type="text" placeholder="work, study, rest..." />
          <button id="action-run" class="ghost">Run</button>
        </div>
        <ul class="event-list action-history">${history || '<li class="empty">No actions yet.</li>'}</ul>
      </div>`;
  }

  private businessCards(): string {
    const state = this.sim.state;
    const pid = state.player.characterId;
    const mine = (state.businesses ?? []).filter((b) => b.ownerId === pid);
    const home = (state.businesses ?? []).filter((b) => b.countryId === this.sim.playerCountry().id).slice(0, 6);
    const rowFor = (b: any) => {
      const profitPct = b.capital > 0 ? Math.round((b.profit / Math.max(1, b.capital)) * 100) : 0;
      const city = b.cityId != null ? (cityById.get(b.cityId)?.name ?? '') : '';
      return `<div class="world-card${b.ownerId === pid ? ' is-home' : ''}">
        <div class="world-card-top"><span class="world-card-name">${b.name}</span><span class="world-card-tag">${b.sector}${b.ownerId === pid ? ' - yours' : ''}</span></div>
        <button class="link" data-business="${b.id}">Show on map</button>
        <div class="world-card-line">${city ? city + ' - ' : ''}${b.employees} hands - capital ${fmtMoney(b.capital)} - ${b.months} months old</div>
        ${meterRow('Profit', 50 + profitPct, '%')}
      </div>`;
    };
    const mineHtml = mine.length ? `<p class="tab-note">Your firms</p><div class="world-cards">${mine.map(rowFor).join('')}</div>` : '';
    const homeHtml = home.length ? `<div class="world-cards">${home.map(rowFor).join('')}</div>` : '<div class="speech empty">No firm has opened yet. Describe one: start a bakery.</div>';
    return mineHtml + homeHtml;
  }

  private lawCards(): string {
    const c = this.sim.playerCountry();
    const areas = LAW_AREAS.map((a) => {
      const text = c.laws?.[a] ?? 'No law on record.';
      return `<div class="world-card"><div class="world-card-top"><span class="world-card-name">${a[0].toUpperCase() + a.slice(1)} law</span></div><div class="world-card-line">${text}</div></div>`;
    }).join('');
    const amendments = (c.amendments ?? []).slice(-3).map((a) => `<li>${a}</li>`).join('');
    return `<div class="world-cards">${areas}</div>
      <div class="world-card"><div class="world-card-top"><span class="world-card-name">Constitution</span></div><div class="world-card-line">${c.constitution ?? 'Unwritten.'}</div></div>
      ${amendments ? `<ul class="event-list">${amendments}</ul>` : ''}`;
  }

  // ------------------------------------------------------------ wiring

  private wire(): void {
    this.body.querySelectorAll<HTMLButtonElement>('[data-person]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = Number(button.getAttribute('data-person'));
        if (Number.isFinite(id)) this.handlers.onPerson(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-business]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = Number(button.getAttribute('data-business'));
        if (Number.isFinite(id)) this.handlers.onBusiness?.(id);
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

    this.body.querySelectorAll<HTMLButtonElement>('[data-job]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.getAttribute('data-job');
        if (id) this.sim.takeJob(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-meeting]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.getAttribute('data-meeting');
        if (id) this.sim.attendMeeting(id);
      });
    });

    this.body.querySelectorAll<HTMLButtonElement>('[data-log]').forEach((button) => {
      button.addEventListener('click', () => {
        this.filter = (button.getAttribute('data-log') ?? 'life') as LogFilter;
        this.render();
      });
    });

    const start = this.body.querySelector<HTMLButtonElement>('#mind-start');
    if (start) {
      start.addEventListener('click', () => {
        mind.remember(true);
        void mind.start();
      });
    }

    const file = this.body.querySelector<HTMLButtonElement>('#mind-file');
    if (file) {
      file.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.gguf,application/octet-stream';
        input.addEventListener('change', () => {
          const chosen = input.files?.[0];
          if (!chosen) return;
          mind.useFile(chosen);
          mind.remember(true);
          void mind.start();
        });
        input.click();
      });
    }

    const stop = this.body.querySelector<HTMLButtonElement>('#mind-stop');
    if (stop) {
      stop.addEventListener('click', () => {
        mind.stop();
        this.render();
      });
    }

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
      warButton.addEventListener('click', () => this.sim.declareWar());
    }

    const convSend = this.body.querySelector<HTMLButtonElement>('#conv-send');
    const convPerson = this.body.querySelector<HTMLInputElement>('#conv-person');
    const convSel = this.body.querySelector<HTMLSelectElement>('#conv-person-sel');
    const convText = this.body.querySelector<HTMLInputElement>('#conv-text');
    if (convSend && convPerson && convText) {
      const send = () => {
        const raw = convSel ? convSel.value : convPerson.value;
        const id = Number(raw);
        if (Number.isFinite(id)) { this.sim.talkToPerson(id, convText.value); this.render(); }
      };
      convSend.addEventListener('click', send);
      convText.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') { event.preventDefault(); send(); }
      });
      convSel?.addEventListener('change', () => { convPerson.value = convSel.value; });
    }

    const actionRun = this.body.querySelector<HTMLButtonElement>('#action-run');
    const actionText = this.body.querySelector<HTMLInputElement>('#action-text');
    if (actionRun && actionText) {
      actionRun.addEventListener('click', () => {
        if (actionText.value.trim()) this.sim.runNaturalAction(actionText.value);
      });
    }
  }
}

export const MODEL_LABEL = MODEL_FILE.replace('.gguf', '');
