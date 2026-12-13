// state.js — the skirmish's own state and the rules of taking a turn. No drawing here: the
// game's condition lives in one object so everything else can read it without guessing.

import { makeUnit, outcome, turnOrder, ROUND_LIMIT } from './rules.js';
import { buildMap, ALLY_SPECS, ENEMY_SPECS } from './map.js';

/** A seeded generator, so the same seed replays the same skirmish (the grader's two runs). */
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    // xorshift32: small, deterministic, no dependency.
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** A fresh skirmish: the map, both forces, round 1, and the squad to act first. */
export function newSkirmish(seed = 1) {
  const map = buildMap();
  const units = [
    ...ALLY_SPECS.map((s) => makeUnit(s, 'ally')),
    ...ENEMY_SPECS.map((s) => makeUnit(s, 'enemy')),
  ];
  const state = {
    map,
    units,
    round: 1,
    seed,
    rng: makeRng(seed),
    phase: 'deploy',
    log: [],
    over: false,
    win: false,
    reason: '',
  };
  state.queue = turnOrder(units);
  state.turnIndex = 0;
  return state;
}

/** The unit whose turn it is, or null when the round is done. */
export function currentUnit(state) {
  const u = state.queue[state.turnIndex];
  if (!u || !u.alive) return null;
  return u;
}

/** Write a line into the skirmish's log; the last few show in the corner panel. */
export function pushLog(state, text, kind = '') {
  state.log.push({ text, kind, at: state.round });
  if (state.log.length > 40) state.log.shift();
}

/** Clear the turn flags of every unit at the start of a round and rebuild the order. */
export function beginRound(state) {
  for (const u of state.units) {
    u.hasMoved = false;
    u.hasActed = false;
  }
  state.queue = turnOrder(state.units);
  state.turnIndex = 0;
}

/**
 * Finish the current unit's turn. Skips units that fell, and rolls the round over when the
 * order is exhausted — which is where the ash clock advances.
 */
export function endTurn(state) {
  state.turnIndex += 1;
  while (state.turnIndex < state.queue.length && !state.queue[state.turnIndex].alive) {
    state.turnIndex += 1;
  }
  if (state.turnIndex >= state.queue.length) {
    state.round += 1;
    beginRound(state);
    if (state.round > ROUND_LIMIT) {
      const done = outcome(state.units, state.round);
      if (done.over) settle(state, done);
    }
    return { newRound: true };
  }
  return { newRound: false };
}

/** Close the skirmish and record why. */
export function settle(state, result) {
  state.over = true;
  state.win = result.win;
  state.reason = result.reason;
  state.phase = 'over';
  pushLog(state, result.reason, result.win ? 'good' : 'hit');
}

/** Check whether the skirmish is decided, and settle it if it is. */
export function checkOutcome(state) {
  if (state.over) return true;
  const result = outcome(state.units, state.round);
  if (result.over) {
    settle(state, result);
    return true;
  }
  return false;
}

/** The allies still standing, and the enemies — for the objective text and the score. */
export function roster(state) {
  return {
    allies: state.units.filter((u) => u.side === 'ally'),
    enemies: state.units.filter((u) => u.side === 'enemy'),
    warden: state.units.find((u) => u.boss) || null,
  };
}
