// The player's own panel: money, health, standing, party and the monthly action.

import { cityById } from '../world/data';
import { fmtMoney, officeName, type PersonSim } from '../game/model';
import type { ActionKind, Simulation } from '../game/sim';

function meter(label: string, value: number, inverted = false): string {
  const pct = Math.round(Math.min(100, Math.max(0, value)));
  return `
    <div class="meter${inverted ? ' meter-warn' : ''}">
      <span class="meter-label">${label}</span>
      <span class="meter-bar"><i style="width:${pct}%"></i></span>
      <b>${pct}</b>
    </div>`;
}

function ambitionOf(person: PersonSim): string {
  if (person.ambition > 0.7 && person.idealism > 0.6) return 'to make your name';
  if (person.ambition > 0.7) return 'to rise in the world';
  if (person.idealism > 0.65) return 'to set things right';
  if (person.sociability > 0.65) return 'to keep good company';
  return 'to live in peace';
}

const WORKPLACE: Record<string, string> = {
  lawyer: 'your own law office',
  clerk: 'a counting house',
  teacher: 'the school house',
  doctor: 'a surgery on the square',
  merchant: 'your shop',
  shopkeeper: 'your shop',
  farmer: 'your farm outside town',
  labourer: 'the docks',
  soldier: 'the garrison',
  servant: 'a house on the hill',
  printer: 'the newspaper office',
  journalist: 'the newspaper office',
  'civil servant': 'the custom house',
  politician: 'the party rooms',
  surveyor: 'the land office',
  blacksmith: 'the forge',
  carpenter: 'the yard',
  sailor: 'the harbour',
  'factory worker': 'the mill',
  'police officer': 'the watch house',
  nurse: 'the hospital',
  engineer: 'the works',
  'software developer': 'an office',
  accountant: 'an office',
  driver: 'the yard',
  mechanic: 'the workshop',
  'construction worker': 'a building site',
  'shop assistant': 'a shop',
  student: 'the college',
  retired: 'home'
};

function traitsOf(person: PersonSim): string {
  const list: [string, number][] = [
    ['ambitious', person.ambition],
    ['sociable', person.sociability],
    ['disciplined', person.discipline],
    ['cautious', person.caution],
    ['idealistic', person.idealism]
  ];
  list.sort((a, b) => b[1] - a[1]);
  return `${list[0][0]}, ${list[1][0]}`;
}

export function renderLife(root: HTMLElement, sim: Simulation): void {
  const state = sim.state;
  const player = state.player;
  const character = sim.world.characters[player.characterId];
  const country = sim.playerCountry();
  const city = cityById.get(character.cityId);
  const party = sim.playerParty();
  const person = sim.person(player.characterId);
  const actions = sim.actionInfo();

  const partyPicker = party
    ? ''
    : `
    <div class="party-pick">
      <select id="join-party">
        ${country.parties
          .map((id) => state.parties[id])
          .sort((a, b) => b.support - a.support)
          .map(
            (p) =>
              `<option value="${p.id}">${p.name} - ${Math.round(Math.min(0.96, Math.max(0, p.support)) * 100)}%</option>`
          )
          .join('')}
      </select>
      <button id="join-party-go" class="ghost">Join</button>
    </div>`;

  const partyName = party ? party.name : 'No party';
  const officeLabel = officeName(player.office);
  const chips: string[] = [];
  chips.push(`<span class="life-chip">${traitsOf(person)}</span>`);
  chips.push(`<span class="life-chip">${ambitionOf(person)}</span>`);
  if (party) chips.push(`<span class="life-chip gold">${partyName}</span>`);
  if (officeLabel && officeLabel !== 'Private citizen')
    chips.push(`<span class="life-chip gold">${officeLabel}</span>`);

  root.innerHTML = `
    <div class="panel-head">
      <h2>Your life</h2>
      <span class="muted">${sim.label()}</span>
    </div>
    <div class="life-body">
      <div class="life-hero">
        <div class="life-hero-name">${character.name}</div>
        <div class="life-hero-sub">${player.age} years old, ${character.occupation}. ${city ? city.name : ''}, ${sim.world.countries[character.countryId].name}.</div>
        <div class="life-hero-sub">Work: ${player.workplace ?? WORKPLACE[character.occupation] ?? 'a firm in town'}.</div>
        <div class="life-chips">${chips.join('')}</div>
      </div>
      <div class="life-money">
        <div class="money-cell"><span class="muted">Balance</span><b>${fmtMoney(player.money)}</b></div>
        <div class="money-cell"><span class="muted">Wage</span><b>${fmtMoney(player.monthly)}</b></div>
        <div class="money-cell"><span class="muted">Household</span><b>${fmtMoney(sim.householdCost())}</b></div>
        ${player.business > 0 ? `<div class="money-cell wide"><span class="muted">Business</span><b>${fmtMoney(player.business)}</b></div>` : ''}
      </div>
      <div class="life-sep">${meter('Skill', player.skill)}</div>
      ${meter('Standing', player.reputation)}
      ${meter('Wellbeing', player.wellbeing)}
      ${meter('Stress', player.stress, true)}
      <div class="life-lines">
        <div><span class="muted">Party</span><em>${party ? party.name : 'None'}</em></div>
        <div><span class="muted">Office</span><em>${officeName(player.office)}</em></div>
        <div><span class="muted">Nature</span><em>${traitsOf(person)}</em></div>
        <div><span class="muted">Ambition</span><em>${ambitionOf(person)}</em></div>
      </div>
      ${party ? '' : partyPicker}
      <div class="life-actions">
        ${actions
          .map(
            (a) => `
          <button class="act" data-action="${a.kind}" ${a.available ? '' : 'disabled'} title="${
              a.available ? a.hint : a.reason
            }">
            <span>${a.label}</span>
            <small>${a.available ? a.hint : a.reason}</small>
          </button>`
          )
          .join('')}
      </div>
      <p class="life-note">One action each month. Time moves with the clock at the top.</p>
    </div>`;

  root.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const kind = button.getAttribute('data-action') as ActionKind | null;
      if (kind) sim.doAction(kind);
    });
  });

  const joinGo = root.querySelector<HTMLButtonElement>('#join-party-go');
  const joinSelect = root.querySelector<HTMLSelectElement>('#join-party');
  if (joinGo && joinSelect) {
    joinGo.addEventListener('click', () => {
      const id = Number(joinSelect.value);
      if (Number.isFinite(id)) sim.joinParty(id);
    });
  }
}
