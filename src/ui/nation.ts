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
import { cityById, formatNumber } from '../world/data';

type Tab = 'people' | 'town' | 'meetings' | 'journal' | 'congress' | 'country' | 'world';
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
        ${row('Your household', `${fmtMoney(this.sim.householdCost())} a month`)}
        ${row('Your workplace', player.workplace ?? 'none yet')}
        ${row('Your wage', `${fmtMoney(player.monthly)} a month`)}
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
        ${row('At war', war ? this.sim.world.countries[war.a === c.id ? war.b : war.a].name : 'No')}
      </div>
      <div class="tab-section">
        ${row('Regime', regimeName(c.regime))}
        ${row('Ruling party', ruling.name)}
        ${row('Next election', monthsToElection >= 0 ? this.sim.label(state.month + monthsToElection) : 'None')}
        <ul class="party-list">${partyRows}</ul>
      </div>`;
  }

  // ------------------------------------------------------------ world tab

  private worldTab(): string {
    const state = this.sim.state;
    const markets = state.countries
      .slice(0, 6)
      .map((c) => `<li><b>${this.sim.world.countries[c.id].name}</b> - prices ${Math.round(c.prices)}, wages ${fmtMoney(c.wages)}, unemployment ${fmtPercent(c.unemployment)}</li>`)
      .join('');
    const home = this.sim.playerCountry().id;
    const orgs = [
      ...(state.organizations ?? []).slice(0, 6).map((o: any) => `<li><b>${o.name}</b> - ${o.purpose} (influence ${Math.round((o.influence ?? 0) * 100)}%, ${o.members.length} members)</li>`),
      ...(state.socialOrgs ?? []).filter((o: any) => o.countryId === home).slice(0, 6).map((o: any) => `<li><b>${o.name}</b> - ${o.kind}, ${o.members} members</li>`),
      ...(state.movements ?? []).filter((m) => m.countryId === home).slice(0, 6).map((m) => `<li><b>${m.name}</b> - ${m.demand} (strength ${Math.round(m.strength * 100)}%)</li>`)
    ].filter(Boolean).join('');
    const supplies = this.sim.playerCountry().supplies ?? [];
    const supplyRows = supplies
      .map((g) => `<li><b>${g.name}</b> - supply ${Math.round(g.supply)}, demand ${Math.round(g.demand)}, price ${Math.round(g.price)}</li>`)
      .join('');
    const armyRow = (() => {
      const c = this.sim.playerCountry();
      return `<li><b>Army</b> - ${formatNumber(Math.round(c.army))} soldiers, ${c.doctrine ?? 'defensive'} doctrine, readiness ${Math.round(commandReadiness(c) * 100)}%, logistics ${Math.round((c.logistics ?? 0.5) * 100)}%</li>`;
    })();
    const convo = state.log.filter((e) => e.kind === 'personal').slice(-6).reverse().map((e) => `<li>${e.text}</li>`).join('');
    const history = (state.actionHistory ?? []).slice(-10).reverse().map((h) => `<li>${h}</li>`).join('');
    return `
      <div class="tab-section">
        <h3 class="tab-title">Markets</h3>
        <ul class="event-list">${markets || '<li class="empty">No data.</li>'}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Organizations at home</h3>
        <ul class="event-list">${orgs || '<li class="empty">Quiet.</li>'}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Food, cloth and iron at home</h3>
        <ul class="event-list">${supplyRows || '<li class="empty">No word yet.</li>'}</ul>
        <ul class="event-list">${armyRow}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Last words to you</h3>
        <ul class="event-list">${convo || '<li class="empty">Nobody has spoken yet.</li>'}</ul>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Talk to someone</h3>
        <div class="offer-row">
          <input id="conv-person" type="number" min="0" value="${state.player.characterId}" />
          <input id="conv-text" type="text" placeholder="Say something" />
          <button id="conv-send" class="ghost">Send</button>
        </div>
      </div>
      <div class="tab-section">
        <h3 class="tab-title">Describe an action</h3>
        <div class="offer-row">
          <input id="action-text" type="text" placeholder="work, study, rest..." />
          <button id="action-run" class="ghost">Run</button>
        </div>
        <ul class="event-list">${history || '<li class="empty">No actions yet.</li>'}</ul>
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
    const convText = this.body.querySelector<HTMLInputElement>('#conv-text');
    if (convSend && convPerson && convText) {
      convSend.addEventListener('click', () => {
        const id = Number(convPerson.value);
        if (Number.isFinite(id)) { this.sim.talkToPerson(id, convText.value); this.render(); }
      });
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
