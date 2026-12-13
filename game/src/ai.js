// ai.js — the Warden's line takes its turn. Each enemy weighs the strike it can make now
// against the ground it could take first, and the Warden hangs back behind its thralls.

import { chebyshev, effectiveRange, outcome, previewStrike, resolveStrike, splashTargets, strikeability, TERRAIN } from './rules.js';
import { charAt } from './map.js';
import { firingPositions, pathTo, reachableCells } from './pathing.js';

const terrainAtOf = (map) => (x, y) => TERRAIN[charAt(map, x, y)];

/** Expected damage: what a strike is worth to the enemy before the dice are thrown. */
function worth(strike) {
  return strike.hit ? strike.damage * strike.chance : 0;
}

/** Pick the enemy's best strike from where it stands, or null. */
function bestStrikeHere(map, state, unit) {
  const terrainAt = terrainAtOf(map);
  let best = null;
  for (const foe of state.units) {
    if (!foe.alive || foe.side === unit.side) continue;
    const can = strikeability(unit, foe, terrainAt);
    if (!can.ok) continue;
    const p = previewStrike(unit, foe, terrainAt, state.units);
    // Kill first, then damage that lands, then the softer target.
    const score = (p.lethal ? 100 : 0) + p.damage * p.chance - foe.hp * 0.05;
    if (!best || score > best.score) best = { target: foe, score, lethal: p.lethal };
  }
  return best;
}

/** The enemy's move: take a firing position if one is clearly better, else close the distance. */
function chooseMove(map, state, unit) {
  const terrainAt = terrainAtOf(map);
  const now = bestStrikeHere(map, state, unit);
  const nowScore = now ? now.score : -1;

  // A position it could strike from that beats what it has now.
  let bestSpot = null;
  for (const spot of firingPositions(map, state.units, unit)) {
    const probe = { ...unit, x: spot.from.x, y: spot.from.y };
    const p = previewStrike(probe, spot.target, terrainAt, state.units);
    const score = (p.lethal ? 100 : 0) + p.damage * p.chance - spot.target.hp * 0.05;
    if (!bestSpot || score > bestSpot.score) bestSpot = { ...spot, score };
  }
  if (bestSpot && bestSpot.score > nowScore + 1) {
    const path = pathTo(map, state.units, unit, bestSpot.from);
    if (path.length > 0) return { kind: 'move', path };
  }

  // Otherwise close on the nearest foe, preferring the one it can already hurt.
  const foes = state.units.filter((u) => u.alive && u.side !== unit.side);
  if (foes.length === 0) return null;
  const wanted = now ? now.target : foes.slice().sort((a, b) => chebyshev(unit, a) - chebyshev(unit, b))[0];
  const reach = reachableCells(map, state.units, unit);

  let bestCell = null;
  for (const cell of reach.values()) {
    const probe = { ...unit, x: cell.x, y: cell.y };
    const dist = chebyshev(probe, wanted);
    const range = effectiveRange(probe, terrainAt);
    // Close to within reach, and give up as little ground as possible doing it.
    const score = -dist * 10 + (dist <= range ? 8 : 0) + (terrainAt(cell.x, cell.y).high ? 3 : 0);
    if (!bestCell || score > bestCell.score) bestCell = { cell, score };
  }
  if (!bestCell) return null;
  const path = pathTo(map, state.units, unit, bestCell.cell);
  return path.length > 0 ? { kind: 'move', path } : null;
}

/**
 * Run one enemy's whole turn. Returns the beats it took, in order, so the renderer can show
 * them at a human pace and the log can explain them: a move, then a strike if one is left.
 */
export function enemyTurn(map, state, unit) {
  const beats = [];
  const terrainAt = terrainAtOf(map);

  let strike = bestStrikeHere(map, state, unit);
  if (!strike) {
    const move = chooseMove(map, state, unit);
    if (move) {
      beats.push({ kind: 'move', unit, path: move.path });
      unit.x = move.path[move.path.length - 1].x;
      unit.y = move.path[move.path.length - 1].y;
      unit.hasMoved = true;
    }
    strike = bestStrikeHere(map, state, unit);
  }

  if (strike) {
    const roll = state.rng();
    const result = resolveStrike(unit, strike.target, terrainAt, roll, state.units);
    beats.push({ kind: 'strike', unit, target: strike.target, result });
    unit.hasActed = true;
    for (const extra of splashTargets(unit, strike.target, state.units)) {
      const splash = resolveStrike(unit, extra, terrainAt, state.rng(), state.units);
      beats.push({ kind: 'strike', unit, target: extra, result: splash, splash: true });
    }
  }

  if (beats.length === 0) beats.push({ kind: 'wait', unit });
  return beats;
}

/** Who the enemy acts with, in the round's order: the boss last, so it strikes what is left. */
export function enemiesInOrder(state) {
  return state.units
    .filter((u) => u.alive && u.side === 'enemy')
    .slice()
    .sort((a, b) => (a.boss ? 1 : 0) - (b.boss ? 1 : 0) || b.initiative - a.initiative);
}

/** The enemy settles the skirmish the moment its own action ends it. */
export function enemyOutcome(state, round) {
  return outcome(state.units, round);
}
