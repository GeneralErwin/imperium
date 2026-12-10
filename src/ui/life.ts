// The player's own panel: money, health, standing, party and the monthly action.

import { cityById } from '../world/data';
import { fmtMoney, monthLabel, officeName, type PersonSim } from '../game/model';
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
              `<option value="${p.id}">${p.name} - ${Math.round(p.support * 100)}%</option>`
          )
          .join('')}
      </select>
      <button id="join-party-go" class="ghost">Join</button>
    </div>`;

  root.innerHTML = `
    <div class="panel-head">
      <h2>Your life</h2>
      <span class="muted">${monthLabel(state.month)}</span>
    </div>
    <div class="life-body">
      <div class="life-head">
        <div class="life-name">${character.name}</div>
        <div class="life-sub">${player.age} years old, ${character.occupation}</div>
        <div class="life-sub">${city ? city.name : ''}, ${sim.world.countries[character.countryId].name}</div>
      </div>
      <div class="life-money">
        <div><span class="muted">Balance</span><b>${fmtMoney(player.money)}</b></div>
        <div><span class="muted">Monthly</span><b>${fmtMoney(player.monthly)}</b></div>
        ${player.business > 0 ? `<div><span class="muted">Business</span><b>${fmtMoney(player.business)}</b></div>` : ''}
      </div>
      ${meter('Skill', player.skill)}
      ${meter('Standing', player.reputation)}
      ${meter('Wellbeing', player.wellbeing)}
      ${meter('Stress', player.stress, true)}
      <div class="life-lines">
        <div><span class="muted">Party</span><em>${party ? party.name : 'None'}</em></div>
        <div><span class="muted">Office</span><em>${officeName(player.office)}</em></div>
        <div><span class="muted">Temper</span><em>${traitsOf(person)}</em></div>
      </div>
      ${partyPicker}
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
