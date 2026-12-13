// map.js — the map of the skirmish and who stands on it. A ridgeline broken by vents, with
// the squad deploying in the west and the Warden's line holding the east.

export const WIDTH = 15;
export const HEIGHT = 11;

/**
 * The board as rows of terrain characters (see TERRAIN in rules.js):
 * '.' ash plain, ',' rubble (cover), '^' ridge (high ground), '~' ash drift (slow),
 * '#' vent (impassable, breaks line of sight).
 */
const LAYOUT = [
  '...............',
  '..,..^.....^.,.',
  '..,...^...^...#',
  '..#....^.^.....',
  '....,....#....,',
  '..^...~..~...^.',
  '.....,..#....,.',
  '..#....^.^.....',
  '..,...^...^..#.',
  '..,..^.....^.,.',
  '...............',
];

/** The squad the player commands: a Vanguard shield, a Ranger, a Sapper, a Scout. */
export const ALLY_SPECS = [
  { id: 'a-vg', cls: 'vanguard', name: 'Sergeant Ivo', x: 2, y: 5 },
  { id: 'a-rg', cls: 'ranger', name: 'Quill', x: 1, y: 3 },
  { id: 'a-sp', cls: 'sapper', name: 'Bram', x: 1, y: 7 },
  { id: 'a-sc', cls: 'scout', name: 'Wren', x: 3, y: 9 },
];

/** The enemy force: thralls screen the ridge, spitters hold it, and the Warden anchors it. */
export const ENEMY_SPECS = [
  { id: 'e-wd', cls: 'warden', name: 'The Warden', x: 12, y: 5 },
  { id: 'e-th1', cls: 'thrall', name: 'Thrall', x: 11, y: 3 },
  { id: 'e-th2', cls: 'thrall', name: 'Thrall', x: 11, y: 7 },
  { id: 'e-th3', cls: 'thrall', name: 'Thrall', x: 9, y: 5 },
  { id: 'e-st1', cls: 'spitter', name: 'Spitter', x: 13, y: 2 },
  { id: 'e-st2', cls: 'spitter', name: 'Spitter', x: 13, y: 8 },
];

/** The map as a grid of terrain kinds, plus the original character for each cell. */
export function buildMap() {
  const rows = LAYOUT.map((row) => row.padEnd(WIDTH, '.').slice(0, WIDTH).split(''));
  return {
    width: WIDTH,
    height: HEIGHT,
    rows,
  };
}

/** The terrain character at a cell; outside the board is a vent, so nothing walks off it. */
export function charAt(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return '#';
  return map.rows[y][x];
}

/** Where the Warden stands, for the objective marker and the AI's anchor. */
export function wardenCell(map, units) {
  const warden = units.find((u) => u.boss);
  return warden ? { x: warden.x, y: warden.y } : { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
}

/** Cells the squad deploys on, west of the ridge, kept for the deploy preview. */
export function deployZone(map) {
  const cells = [];
  for (let y = 1; y < map.height - 1; y += 1) {
    for (let x = 1; x <= 3; x += 1) cells.push({ x, y });
  }
  return cells;
}
