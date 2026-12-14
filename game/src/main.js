// main.js — the game's loop and the turn's flow. It reads the state, takes what the player
// asks for, hands the enemy its turn, and draws the frame. One file, one job: running play.

import { render, cellRect, pointToCell } from './render.js';
import { bindInput, keyDirection } from './input.js';
import { enemyTurn, enemiesInOrder } from './ai.js';
import {
  newSkirmish, currentUnit, endTurn, pushLog, checkOutcome, roster,
} from './state.js';
import {
  chebyshev, effectiveRange, previewStrike, resolveStrike, splashTargets, strikeability, TERRAIN,
} from './rules.js';
import { charAt } from './map.js';
import { pathTo, reachableCells, strikeCells } from './pathing.js';

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const turnLabel = document.getElementById('turn-label');
const orderStrip = document.getElementById('order-strip');
const unitPanel = document.getElementById('unit-panel');
const logBox = document.getElementById('log');
const overlay = document.getElementById('overlay');
const objectiveLabel = document.getElementById('objective');

const state = newSkirmish(readSeed());

let reach = new Map();
let hovered = null;
let hoverPath = [];
let strikeTargets = [];
let strikeHover = null;
let preview = null;
let previewTarget = null;
let floats = [];
let animating = false;

/** A seed from the URL (?seed=7) or the clock, so a reload is a new skirmish by default. */
function readSeed() {
  const p = new URLSearchParams(location.search);
  const n = Number(p.get('seed'));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

const terrainAt = (x, y) => TERRAIN[charAt(state.map, x, y)];

/** Recompute the overlays for whoever holds the turn. Called after every state change. */
function refreshOverlays() {
  const unit = currentUnit(state);
  reach = new Map();
  strikeTargets = [];
  hoverPath = [];
  preview = null;
  previewTarget = null;
  strikeHover = null;
  if (!unit || state.over) return;

  if (unit.side === 'ally') {
    if (!unit.hasMoved) reach = reachableCells(state.map, state.units, unit);
    if (!unit.hasActed) strikeTargets = strikeCells(state.map, state.units, unit);
  }
}

/** The HTML the turn's own panel shows: who is in hand and what it can still do. */
function paintHud() {
  const unit = currentUnit(state);
  const { warden, allies } = roster(state);
  const standing = allies.filter((u) => u.alive).length;

  if (state.over) {
    turnLabel.textContent = state.win ? 'Line broken — the ridge is yours' : 'The squad is lost';
  } else if (unit) {
    turnLabel.textContent = unit.side === 'ally'
      ? `Turn ${state.round} — ${unit.name} (${unit.hasActed ? 'acted' : unit.hasMoved ? 'move spent' : 'your move'})`
      : `Turn ${state.round} — the Warden's line moves`;
  } else {
    turnLabel.textContent = `Turn ${state.round}`;
  }

  objectiveLabel.textContent = warden
    ? `Objective: break the Warden (${warden.alive ? `${warden.hp}/${warden.maxHp} hp` : 'down'}) · squad ${standing}/${allies.length}`
    : 'Objective: break the Warden';

  // The turn order strip: every living unit once, this round's order, the acting one marked.
  orderStrip.textContent = '';
  for (const u of state.queue) {
    const chip = document.createElement('div');
    chip.className = `order-chip ${u.side}${unit && unit.id === u.id ? ' now' : ''}${!u.alive ? ' down' : ''}`;
    chip.textContent = u.side === 'ally' ? u.name.slice(0, 1) : 'E';
    chip.title = `${u.name} · ${u.cls} · initiative ${u.initiative}${u.alive ? '' : ' (down)'}`;
    orderStrip.appendChild(chip);
  }

  // The unit panel: the class, the reach, the strike, and what is left this turn.
  if (unit && unit.side === 'ally') {
    const p = preview && previewTarget ? preview : null;
    unitPanel.classList.add('show');
    unitPanel.innerHTML = `
      <div class="name">${unit.name} · ${unit.cls}</div>
      <div class="row"><span>hp</span><b>${unit.hp}/${unit.maxHp}</b></div>
      <div class="row"><span>move</span><b>${unit.hasMoved ? 'spent' : `${unit.move} cells`}</b></div>
      <div class="row"><span>reach</span><b>${effectiveRange(unit, terrainAt)} cells</b></div>
      <div class="row"><span>strike</span><b>${unit.dmg} dmg · ${Math.round(unit.acc * 100)}%</b></div>
      ${p ? `<div class="row"><span>preview</span><b>${Math.round(p.chance * 100)}% · ${p.damage} dmg</b></div>` : ''}
      <div class="row"><span>turn</span><b>${unit.hasActed ? 'done' : unit.hasMoved ? 'strike left' : 'move + strike'}</b></div>
    `;
  } else if (unit && unit.side === 'enemy') {
    unitPanel.classList.add('show');
    unitPanel.innerHTML = `
      <div class="name">${unit.name} · ${unit.cls}</div>
      <div class="row"><span>hp</span><b>${unit.hp}/${unit.maxHp}</b></div>
      <div class="row"><span>move</span><b>${unit.move} cells</b></div>
      <div class="row"><span>reach</span><b>${effectiveRange(unit, terrainAt)} cells</b></div>
      <div class="row"><span>strike</span><b>${unit.dmg} dmg · ${Math.round(unit.acc * 100)}%</b></div>
    `;
  } else {
    unitPanel.classList.remove('show');
  }

  // The log: the last few lines, newest last, each coloured by what happened.
  logBox.textContent = '';
  for (const line of state.log.slice(-5)) {
    const div = document.createElement('div');
    div.className = line.kind;
    div.textContent = line.text;
    logBox.appendChild(div);
  }
}

/** Give the enemy its move, one beat at a time, so the player can follow what happened. */
async function runEnemyTurn() {
  const unit = currentUnit(state);
  if (!unit || unit.side !== 'enemy' || state.over) return false;
  animating = true;
  const beats = enemyTurn(state.map, state, unit);
  for (const beat of beats) {
    if (beat.kind === 'move') {
      pushLog(state, `${unit.name} advances.`);
      await stepMove(beat.unit, beat.path);
    } else if (beat.kind === 'strike') {
      const { result, target } = beat;
      playStrike(beat.unit, target, result);
      if (result.hit) {
        pushLog(state, `${beat.unit.name} hits ${target.name} for ${result.damage}${result.killed ? ` — ${target.name} falls` : ''}${beat.splash ? ' (splash)' : ''}.`, 'hit');
      } else {
        pushLog(state, `${beat.unit.name} misses ${target.name}: ${result.note}.`, 'miss');
      }
      await wait(360);
    }
  }
  animating = false;

  if (checkOutcome(state)) {
    paintHud();
    refreshOverlays();
    showEnd();
    return true;
  }
  endTurn(state);
  if (currentUnit(state) && currentUnit(state).side === 'ally') {
    pushLog(state, `Turn ${state.round} — your move.`);
  }
  refreshOverlays();
  paintHud();
  return true;
}

/** Walk a unit along a path, one cell at a time. */
async function stepMove(unit, path) {
  for (const step of path) {
    unit.x = step.x;
    unit.y = step.y;
    renderFrame();
    await wait(70);
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Show a strike: the flash, the floating number, and the target's health rail. */
function playStrike(unit, target, result) {
  floats.push({ x: target.x, y: target.y, hit: result.hit, damage: result.damage, t: 0 });
  if (result.hit && result.killed) {
    floats.push({ x: target.x, y: target.y, hit: true, damage: result.damage, t: -0.12 });
  }
}

/** The frame: the board plus whatever is in hand, then the floats advance. */
function renderFrame() {
  const unit = currentUnit(state);
  render(ctx, {
    map: state.map,
    units: state.units,
    current: unit,
    reach,
    hovered,
    hoverPath,
    strikeTargets,
    strikeHover,
    preview,
    previewUnit: unit,
    previewTarget,
    floats,
    objective: roster(state).warden,
  });
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  for (const fx of floats) fx.t += dt * 1.4;
  floats = floats.filter((fx) => fx.t < 1);
  renderFrame();
  requestAnimationFrame(loop);
}

/** The player moves the unit in hand to a cell, if it can walk there. */
function commitMove(cell) {
  const unit = currentUnit(state);
  if (!unit || unit.side !== 'ally' || unit.hasMoved || state.over) return;
  if (!reach.has(`${cell.x},${cell.y}`)) return;
  const path = pathTo(state.map, state.units, unit, cell);
  if (path.length === 0) return;
  unit.x = cell.x;
  unit.y = cell.y;
  unit.hasMoved = true;
  pushLog(state, `${unit.name} moves to ${cell.x + 1},${cell.y + 1}.`);
  refreshOverlays();
  paintHud();
}

/** The player strikes the enemy under the cursor, if it is in reach. */
function commitStrike(cell) {
  const unit = currentUnit(state);
  if (!unit || unit.side !== 'ally' || unit.hasActed || state.over) return;
  const target = state.units.find((u) => u.alive && u.side === 'enemy' && u.x === cell.x && u.y === cell.y);
  if (!target) return;
  const can = strikeability(unit, target, terrainAt);
  if (!can.ok) {
    pushLog(state, `Cannot strike ${target.name}: ${can.reason}.`, 'miss');
    paintHud();
    return;
  }

  const roll = state.rng();
  const result = resolveStrike(unit, target, terrainAt, roll, state.units);
  unit.hasActed = true;
  playStrike(unit, target, result);

  if (result.hit) {
    pushLog(state, `${unit.name} hits ${target.name} for ${result.damage}${result.killed ? ` — ${target.name} falls` : ''}${result.note ? ` (${result.note})` : ''}.`, 'hit');
  } else {
    pushLog(state, `${unit.name} misses ${target.name}: ${result.note}.`, 'miss');
  }

  for (const extra of splashTargets(unit, target, state.units)) {
    const splash = resolveStrike(unit, extra, terrainAt, state.rng(), state.units);
    if (splash.hit) {
      playStrike(unit, extra, splash);
      pushLog(state, `Splash catches ${extra.name} for ${splash.damage}${splash.killed ? ` — ${extra.name} falls` : ''}.`, 'hit');
    }
  }

  if (checkOutcome(state)) {
    paintHud();
    showEnd();
    return;
  }
  refreshOverlays();
  paintHud();
}

/** Pass the turn on: the player's unit is done, and the enemy takes its beat. */
async function commitEndTurn() {
  const unit = currentUnit(state);
  if (animating || state.over) return;
  if (unit && unit.side === 'ally' && !unit.hasActed) {
    pushLog(state, `${unit.name} holds.`);
  }
  endTurn(state);
  refreshOverlays();
  paintHud();
  await driveUntilPlayer();
}

/** Let the enemy act until it is the player's turn again, or the skirmish ends. */
async function driveUntilPlayer() {
  for (let guard = 0; guard < 64; guard += 1) {
    const unit = currentUnit(state);
    if (!unit || state.over) return;
    if (unit.side === 'ally') return;
    await runEnemyTurn();
    if (state.over) return;
  }
}

/** The end card: the result, the reason, and the way back in. */
function showEnd() {
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="card">
      <h1>${state.win ? 'LINE BROKEN' : 'SQUAD LOST'}</h1>
      <p class="tag">${state.reason}</p>
      <ul>
        <li>Rounds taken: <b>${Math.min(state.round, 16)}</b> of 16</li>
        <li>Squad standing: <b>${roster(state).allies.filter((u) => u.alive).length}/${roster(state).allies.length}</b></li>
        <li>Warden: <b>${roster(state).warden && roster(state).warden.alive ? `${roster(state).warden.hp} hp left` : 'down'}</b></li>
      </ul>
      <button id="btn-again" type="button">Fight again <span class="key">R</span></button>
    </div>
  `;
  document.getElementById('btn-again').addEventListener('click', restart);
}

/** Restart: a new skirmish with a new seed, and the deploy card back. */
function restart() {
  const fresh = newSkirmish(Math.floor(Math.random() * 100000) + 1);
  Object.assign(state, fresh);
  floats = [];
  animating = false;
  refreshOverlays();
  paintHud();
  overlay.classList.remove('hidden');
  overlay.innerHTML = deployCard();
  document.getElementById('btn-start').addEventListener('click', startSkirmish);
}

function deployCard() {
  return `
    <div class="card">
      <h1>ASHFALL LINE</h1>
      <p class="tag">A turn-based tactics skirmish on a broken ridgeline.</p>
      <ul>
        <li><b>Move</b> — click a blue tile, or <b>W A S D</b> / arrows, <b>Enter</b> to commit.</li>
        <li><b>Strike</b> — click a red-outlined enemy in range, or <b>F</b>.</li>
        <li><b>Turn order</b> runs the strip at the top left: every unit acts once per round.</li>
        <li><b>Cover</b> cuts damage; <b>high ground</b> adds range and damage.</li>
        <li>Break the <b>Warden</b> before your squad falls.</li>
      </ul>
      <button id="btn-start" type="button">Deploy <span class="key">Space</span></button>
      <p class="fine">Mouse and keyboard. No network, no saves — a single skirmish.</p>
    </div>
  `;
}

/** Begin play: the first ally in the order is in hand. */
function startSkirmish() {
  overlay.classList.add('hidden');
  state.phase = 'play';
  pushLog(state, 'Ridge 7 — the Warden holds the far side. Break it.');
  refreshOverlays();
  paintHud();
  driveUntilPlayer();
}

/** The mouse moved: preview a move or a strike under the cursor. */
function onHover(cell) {
  if (animating || state.over || state.phase !== 'play') return;
  const unit = currentUnit(state);
  if (!unit || unit.side !== 'ally' || !cell) {
    hovered = null;
    hoverPath = [];
    preview = null;
    previewTarget = null;
    strikeHover = null;
    return;
  }
  hovered = cell;
  hoverPath = [];
  preview = null;
  previewTarget = null;
  strikeHover = null;

  const target = state.units.find((u) => u.alive && u.side === 'enemy' && u.x === cell.x && u.y === cell.y);
  if (target && !unit.hasActed) {
    const can = strikeability(unit, target, terrainAt);
    strikeHover = cell;
    if (can.ok) {
      preview = previewStrike(unit, target, terrainAt, state.units);
      previewTarget = target;
    }
  } else if (!unit.hasMoved && reach.has(`${cell.x},${cell.y}`)) {
    hoverPath = pathTo(state.map, state.units, unit, cell);
  }
  paintHud();
}

/** The mouse clicked: commit the move or the strike under the cursor. */
function onClick(cell) {
  if (animating || state.over || state.phase !== 'play' || !cell) return;
  const unit = currentUnit(state);
  if (!unit || unit.side !== 'ally') return;
  const target = state.units.find((u) => u.alive && u.side === 'enemy' && u.x === cell.x && u.y === cell.y);
  if (target) commitStrike(cell);
  else commitMove(cell);
}

/** A key: the same acts, and the ones that only a key does. */
function onKey(key) {
  if (state.phase === 'deploy' || state.phase === 'over') {
    if (key === ' ' || key === 'Enter') startSkirmish();
    if (key === 'r') restart();
    return;
  }
  if (key === 'r') {
    restart();
    return;
  }
  if (key === 'h') {
    overlay.classList.remove('hidden');
    overlay.innerHTML = deployCard();
    document.getElementById('btn-start').addEventListener('click', () => {
      overlay.classList.add('hidden');
    });
    return;
  }
  if (key === 'e') {
    commitEndTurn();
    return;
  }
  if (key === 'Escape') {
    hovered = null;
    hoverPath = [];
    preview = null;
    strikeTargets = strikeCells(state.map, state.units, currentUnit(state) || { x: 0, y: 0, side: 'none' });
    paintHud();
    return;
  }

  const dir = keyDirection(key);
  if (dir && hovered) {
    const nx = hovered.x + dir.dx;
    const ny = hovered.y + dir.dy;
    onHover({ x: nx, y: ny });
    return;
  }
  if (key === 'Enter' && hovered) {
    onClick(hovered);
    return;
  }
  if (key === 'f') {
    // Strike the first enemy in reach, so a keyboard player never needs the mouse.
    const unit = currentUnit(state);
    if (unit && unit.side === 'ally' && !unit.hasActed) {
      const target = strikeCells(state.map, state.units, unit)[0];
      if (target) commitStrike({ x: target.x, y: target.y });
      else pushLog(state, 'No enemy in reach from here.', 'miss');
      paintHud();
    }
  }
}

bindInput(canvas, { hover: onHover, click: onClick, key: onKey });

document.getElementById('btn-end-turn').addEventListener('click', commitEndTurn);
document.getElementById('btn-restart').addEventListener('click', restart);
document.getElementById('btn-help').addEventListener('click', () => onKey('h'));
document.getElementById('btn-start').addEventListener('click', startSkirmish);

/** Fit the fixed 1280x720 stage to the window without changing the board's own pixels. */
function fitStage() {
  const stage = document.getElementById('stage');
  const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720, 1);
  stage.style.transform = `scale(${scale})`;
  stage.style.marginTop = `${(window.innerHeight - 720 * scale) / 2}px`;
}
window.addEventListener('resize', fitStage);

fitStage();
paintHud();
requestAnimationFrame(loop);

// A screenshot harness outside the browser can drive the game directly: ?shot= names a scene.
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  overlay.classList.add('hidden');
  state.phase = 'play';
  refreshOverlays();
  paintHud();
  if (shot === 'play') {
    // Mid-skirmish: the vanguard has closed and is about to strike.
    state.round = 3;
    const vg = state.units.find((u) => u.id === 'a-vg');
    const th = state.units.find((u) => u.id === 'e-th3');
    if (vg) { vg.x = 7; vg.y = 5; vg.hasMoved = true; }
    if (th) { th.hp = Math.max(4, th.maxHp - 9); th.x = 8; th.y = 5; }
    state.queue = state.queue.filter((u) => u.alive);
    state.turnIndex = 0;
    while (state.turnIndex < state.queue.length && state.queue[state.turnIndex].id !== 'a-vg') {
      state.turnIndex += 1;
    }
    state.queue[state.turnIndex].hasMoved = true;
    refreshOverlays();
    strikeTargets = strikeCells(state.map, state.units, vg);
    preview = previewStrike(vg, th, terrainAt, state.units);
    previewTarget = th;
    hovered = { x: th.x, y: th.y };
    strikeHover = { x: th.x, y: th.y };
    pushLog(state, 'Ridge 7 — the Warden holds the far side. Break it.');
    pushLog(state, 'Quill hits Thrall for 6.', 'hit');
    pushLog(state, 'Thrall misses Sergeant Ivo: missed at 78%.', 'miss');
    pushLog(state, 'Sergeant Ivo moves to 8,6.');
    paintHud();
  } else if (shot === 'reach') {
    // Opening move: the unit in hand, every cell it can walk to, every enemy it can strike.
    // No preview card here, so the board itself is the subject of the frame.
    state.round = 1;
    const vg = state.units.find((u) => u.id === 'a-vg');
    state.queue = state.queue.filter((u) => u.alive);
    state.turnIndex = 0;
    while (state.turnIndex < state.queue.length && state.queue[state.turnIndex].id !== 'a-vg') {
      state.turnIndex += 1;
    }
    refreshOverlays();
    if (vg && reach.size > 0) {
      const cells = [...reach.values()];
      const pick = cells[Math.floor(cells.length / 3)];
      hovered = { x: pick.x, y: pick.y };
      hoverPath = pathTo(state.map, state.units, vg, pick.x, pick.y);
    }
    pushLog(state, 'Ridge 7 — the Warden holds the far side. Break it.');
    // Named from whoever actually holds the turn, so the frame can never caption the wrong unit.
    const acting = currentUnit(state);
    pushLog(state, `Turn order is shared: ${acting ? acting.name : 'no one'} is up, blue cells are the ground it can take.`);
    paintHud();
  } else if (shot === 'end') {
    state.round = 7;
    for (const u of state.units) {
      if (u.side === 'enemy' && !u.boss) {
        u.alive = false;
        u.hp = 0;
      }
    }
    const wd = state.units.find((u) => u.boss);
    if (wd) wd.hp = 0;
    if (wd) wd.alive = false;
    state.over = true;
    state.win = true;
    state.phase = 'over';
    state.reason = 'The Warden is down — the line is broken.';
    refreshOverlays();
    paintHud();
    showEnd();
  }
}
