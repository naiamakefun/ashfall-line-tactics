// rules.js — the skirmish's numbers: terrain, unit classes, damage, accuracy, and how a
// strike resolves. No drawing and no DOM: this file decides what happens, nothing else.

/** Terrain kinds, by the character the map uses for them. */
export const TERRAIN = {
  '.': { id: 'plain', name: 'ash plain', cost: 1, cover: 0, high: false, blocked: false },
  ',': { id: 'rubble', name: 'rubble', cost: 1, cover: 1, high: false, blocked: false },
  '^': { id: 'ridge', name: 'ridge', cost: 2, cover: 0, high: true, blocked: false },
  '~': { id: 'drift', name: 'ash drift', cost: 2, cover: 0, high: false, blocked: false },
  '#': { id: 'vent', name: 'vent', cost: 0, cover: 0, high: false, blocked: true },
};

/** Unit classes: the silhouette, the reach and the strike of each. */
export const CLASSES = {
  vanguard: { label: 'Vanguard', short: 'VG', hp: 24, move: 4, range: 1, dmg: 8, acc: 0.90, initiative: 6 },
  ranger: { label: 'Ranger', short: 'RG', hp: 15, move: 3, range: 4, dmg: 6, acc: 0.82, initiative: 9 },
  sapper: { label: 'Sapper', short: 'SP', hp: 16, move: 3, range: 3, dmg: 5, acc: 0.86, initiative: 7, splash: true },
  scout: { label: 'Scout', short: 'SC', hp: 13, move: 5, range: 1, dmg: 10, acc: 0.94, initiative: 11 },
  thrall: { label: 'Thrall', short: 'TH', hp: 13, move: 3, range: 1, dmg: 5, acc: 0.88, initiative: 8 },
  spitter: { label: 'Spitter', short: 'ST', hp: 11, move: 2, range: 3, dmg: 4, acc: 0.80, initiative: 10 },
  warden: { label: 'Warden', short: 'WD', hp: 44, move: 2, range: 2, dmg: 9, acc: 0.88, initiative: 5, boss: true },
};

/** The skirmish's clock: past this round the ash closes and the squad is lost. */
export const ROUND_LIMIT = 16;

/**
 * A unit as the rules see it. `side` is 'ally' or 'enemy'; `x`/`y` are grid cells.
 * A dead unit keeps its cell so the board still shows where it fell (alive: false).
 */
export function makeUnit(spec, side) {
  const cls = CLASSES[spec.cls];
  if (!cls) throw new Error(`unknown class: ${spec.cls}`);
  return {
    id: spec.id,
    name: spec.name,
    cls: spec.cls,
    side,
    x: spec.x,
    y: spec.y,
    hp: spec.hp ?? cls.hp,
    maxHp: spec.hp ?? cls.hp,
    move: cls.move,
    range: cls.range,
    dmg: cls.dmg,
    acc: cls.acc,
    initiative: cls.initiative,
    splash: Boolean(cls.splash),
    boss: Boolean(cls.boss),
    alive: true,
    hasMoved: false,
    hasActed: false,
  };
}

/** Chebyshev distance, the way a unit counts reach on a square grid. */
export function chebyshev(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** Manhattan distance, used where a diagonal must be paid for twice. */
export function manhattan(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/**
 * Effective range of `unit` from where it now stands: the class range, one more from a ridge.
 * High ground is the reason a ranger on a ridge can reach a target it could not see before.
 */
export function effectiveRange(unit, terrainAt) {
  const here = terrainAt(unit.x, unit.y);
  return unit.range + (here.high && unit.range > 1 ? 1 : 0);
}

/**
 * Line of sight on the grid (Bresenham). A vent between two units stops a ranged strike;
 * it does not stop a melee one, resolved on adjacent cells.
 */
export function hasLineOfSight(from, to, terrainAt) {
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 256; guard += 1) {
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    if (x0 === x1 && y0 === y1) return true;
    if (terrainAt(x0, y0).blocked) return false;
  }
  return true;
}

/** Whether `unit` may strike `target` right now, and if not, the reason in plain words. */
export function strikeability(unit, target, terrainAt) {
  if (!target.alive) return { ok: false, reason: 'target already down' };
  if (target.side === unit.side) return { ok: false, reason: 'that is one of yours' };
  const dist = chebyshev(unit, target);
  const range = effectiveRange(unit, terrainAt);
  if (dist > range) {
    return { ok: false, reason: `out of range (${dist} cells, reach ${range})` };
  }
  if (dist > 1 && !hasLineOfSight(unit, target, terrainAt)) {
    return { ok: false, reason: 'a vent breaks the line' };
  }
  return { ok: true, reason: '' };
}

/**
 * The strike as the game shows it before it is made: the chance to hit, the damage if it
 * lands, and the one thing that most shapes both — so a miss can be explained afterwards.
 */
export function previewStrike(unit, target, terrainAt, units = []) {
  const here = terrainAt(unit.x, unit.y);
  const there = terrainAt(target.x, target.y);
  const bonuses = [];
  let acc = unit.acc;
  let dmg = unit.dmg;

  const highGround = here.high && !there.high;
  const lowGround = there.high && !here.high;
  if (highGround) {
    acc += 0.10;
    dmg += 2;
    bonuses.push('high ground +2');
  }
  if (lowGround) {
    acc -= 0.10;
    bonuses.push('firing uphill -10%');
  }

  const cover = there.cover;
  if (cover > 0) {
    acc -= 0.15 * cover;
    dmg -= 2 * cover;
    bonuses.push(`cover -${Math.round(15 * cover)}% -${2 * cover}`);
  }

  // A scout pressed against a unit that has no comrade beside it strikes it in the flank.
  if (unit.cls === 'scout' && chebyshev(unit, target) === 1) {
    const supported = units.some(
      (u) => u.alive && u.side === target.side && u.id !== target.id && chebyshev(u, target) === 1,
    );
    if (!supported) {
      acc += 0.05;
      dmg += 3;
      bonuses.push('flank +3');
    }
  }

  const chance = Math.min(0.98, Math.max(0.35, acc));
  const damage = Math.max(1, Math.round(dmg));
  return {
    chance,
    damage,
    bonuses,
    lethal: damage >= target.hp,
    terrainNote: highGround ? 'high ground' : lowGround ? 'uphill' : cover > 0 ? 'target in cover' : 'open ground',
  };
}

/**
 * Resolve a strike against one target. `roll` is a 0..1 number from the seeded generator, so
 * the same skirmish replays the same way. Returns what happened, in words and in numbers.
 */
export function resolveStrike(unit, target, terrainAt, roll, units = []) {
  const p = previewStrike(unit, target, terrainAt, units);
  const hit = roll < p.chance;
  if (!hit) {
    const why = p.chance <= 0.45
      ? 'the shot went wide — target in cover and below'
      : p.bonuses.length > 0
        ? `missed at ${Math.round(p.chance * 100)}% (${p.terrainNote})`
        : `missed at ${Math.round(p.chance * 100)}%`;
    return { hit: false, damage: 0, chance: p.chance, note: why, killed: false };
  }
  const damage = p.damage;
  target.hp -= damage;
  const killed = target.hp <= 0;
  if (killed) {
    target.hp = 0;
    target.alive = false;
  }
  return { hit: true, damage, chance: p.chance, note: p.bonuses.join(', '), killed };
}

/** Splash: a sapper's shell also marks every enemy standing next to the target. */
export function splashTargets(unit, target, units) {
  if (!unit.splash) return [];
  return units.filter(
    (u) => u.alive && u.side !== unit.side && u.id !== target.id && chebyshev(u, target) === 1,
  );
}

/** The objective: the skirmish ends when the Warden falls, or when no ally is left standing. */
export function outcome(units, round) {
  const allies = units.filter((u) => u.side === 'ally');
  const warden = units.find((u) => u.boss);
  if (warden && !warden.alive) return { over: true, win: true, reason: 'The Warden is down — the line is broken.' };
  if (allies.every((u) => !u.alive)) return { over: true, win: false, reason: 'The squad is lost.' };
  const remaining = allies.filter((u) => u.alive);
  if (remaining.length === 0) return { over: true, win: false, reason: 'The squad is lost.' };
  if (round > ROUND_LIMIT) return { over: true, win: false, reason: 'The ash closes over the ridge — too slow.' };
  return { over: false, win: false, reason: '' };
}

/** Initiative order for a round, highest first; ties keep the squad's order, so it is stable. */
export function turnOrder(units) {
  return units
    .filter((u) => u.alive)
    .slice()
    .sort((a, b) => b.initiative - a.initiative || a.id.localeCompare(b.id));
}
