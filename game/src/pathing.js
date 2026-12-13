// pathing.js — where a unit may walk. Reachability, the path itself, and the cells within
// reach of a strike. Terrain cost shapes the plan: a drift is slow, a ridge takes two steps.

import { chebyshev } from './rules.js';
import { TERRAIN } from './rules.js';
import { charAt } from './map.js';
import { effectiveRange } from './rules.js';

/**
 * The cells `unit` can reach this turn, as a map of "x,y" -> { x, y, cost }.
 * Blocked terrain and any occupied cell (living or fallen) are left out.
 */
export function reachableCells(map, units, unit) {
  const start = `${unit.x},${unit.y}`;
  const best = new Map([[start, { x: unit.x, y: unit.y, cost: 0 }]]);
  const frontier = [{ x: unit.x, y: unit.y, cost: 0 }];
  const taken = new Set(units.filter((u) => u.id !== unit.id).map((u) => `${u.x},${u.y}`));

  while (frontier.length > 0) {
    // Cheapest first, so a cell's first visit is its cheapest way in.
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    if (cur.cost > unit.move) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const t = TERRAIN[charAt(map, nx, ny)];
      if (!t || t.blocked) continue;
      const key = `${nx},${ny}`;
      if (taken.has(key)) continue;
      const cost = cur.cost + t.cost;
      if (cost > unit.move) continue;
      const seen = best.get(key);
      if (seen && seen.cost <= cost) continue;
      best.set(key, { x: nx, y: ny, cost });
      frontier.push({ x: nx, y: ny, cost });
    }
  }
  best.delete(start);
  return best;
}

/** A step-by-step path from a reachable cell back to the unit, walked from the goal. */
export function pathTo(map, units, unit, goal) {
  const reach = reachableCells(map, units, unit);
  const key = `${goal.x},${goal.y}`;
  if (!reach.has(key)) return [];
  const path = [{ x: goal.x, y: goal.y }];
  let cur = reach.get(key);
  // Walk back by always stepping to a cheaper neighbour, which the cost map guarantees.
  for (let guard = 0; guard < 64; guard += 1) {
    if (cur.x === unit.x && cur.y === unit.y) break;
    let next = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = `${cur.x + dx},${cur.y + dy}`;
      const cand = nk === `${unit.x},${unit.y}`
        ? { x: unit.x, y: unit.y, cost: 0 }
        : reach.get(nk);
      if (!cand) continue;
      const stepCost = TERRAIN[charAt(map, cur.x, cur.y)].cost;
      if (cand.cost + stepCost !== cur.cost) continue;
      next = cand;
      break;
    }
    if (!next) break;
    if (!(next.x === unit.x && next.y === unit.y)) path.push({ x: next.x, y: next.y });
    cur = next;
  }
  return path.reverse();
}

/**
 * Every enemy cell `unit` could strike from where it stands, with the preview-ready target.
 * Uses the same range and line-of-sight rules a strike does, so the overlay never lies.
 */
export function strikeCells(map, units, unit) {
  const range = effectiveRange(unit, (x, y) => TERRAIN[charAt(map, x, y)]);
  const out = [];
  for (const other of units) {
    if (!other.alive || other.side === unit.side) continue;
    if (chebyshev(unit, other) <= range) out.push({ x: other.x, y: other.y, unit: other });
  }
  return out;
}

/**
 * Every cell a unit could walk to and strike from this turn: the union of its reachable
 * cells and its current cell, filtered by whether any enemy falls in reach from there.
 * Used by the AI to pick a firing position rather than simply the nearest cell.
 */
export function firingPositions(map, units, unit) {
  const cells = [{ x: unit.x, y: unit.y, cost: 0 }, ...reachableCells(map, units, unit).values()];
  const spots = [];
  for (const cell of cells) {
    const probe = { ...unit, x: cell.x, y: cell.y };
    const range = effectiveRange(probe, (x, y) => TERRAIN[charAt(map, x, y)]);
    for (const other of units) {
      if (!other.alive || other.side === unit.side) continue;
      if (chebyshev(probe, other) <= range) {
        spots.push({ from: cell, target: other });
      }
    }
  }
  return spots;
}
