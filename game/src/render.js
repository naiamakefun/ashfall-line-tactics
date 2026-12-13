// render.js — everything the player sees on the board: the terrain, the grid, each unit as a
// distinct silhouette, the reach and strike overlays, and the strike that lands.

import { CLASSES } from './rules.js';
import { TERRAIN } from './rules.js';
import { charAt } from './map.js';

export const CELL = 56;
export const PAD_X = 132;
export const PAD_Y = 108;

const PALETTE = {
  plain: ['#191d24', '#20252e'],
  rubble: ['#232a30', '#2b333a'],
  ridge: ['#2f2720', '#3a3026'],
  drift: ['#1b222b', '#202934'],
  vent: ['#07090c', '#0b0e12'],
};

/** Where a cell's top-left corner is on the canvas. */
export function cellRect(x, y) {
  return { x: PAD_X + x * CELL, y: PAD_Y + y * CELL, w: CELL, h: CELL };
}

/** The cell under a mouse position, or null when the cursor is off the board. */
export function pointToCell(px, py) {
  const x = Math.floor((px - PAD_X) / CELL);
  const y = Math.floor((py - PAD_Y) / CELL);
  return { x, y };
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** The board's ground: every cell shaded by its terrain, with the grid drawn over it. */
function drawGround(ctx, map) {
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const kind = TERRAIN[charAt(map, x, y)].id;
      const { x: px, y: py, w, h } = cellRect(x, y);
      const [a, b] = PALETTE[kind];
      ctx.fillStyle = (x + y) % 2 === 0 ? a : b;
      ctx.fillRect(px, py, w, h);
    }
  }

  // Terrain marks: rubble flecks, ridge chevrons, drift ripples, vent mouths.
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const t = TERRAIN[charAt(map, x, y)];
      const { x: px, y: py, w, h } = cellRect(x, y);
      const cx = px + w / 2;
      const cy = py + h / 2;
      if (t.id === 'rubble') {
        ctx.fillStyle = 'rgba(190,190,180,0.22)';
        for (let i = 0; i < 5; i += 1) {
          const ox = ((i * 37) % 40) - 20;
          const oy = ((i * 53) % 34) - 17;
          ctx.fillRect(cx + ox, cy + oy, 4, 3);
        }
        // Cover is drawn as a low wall on the cell's north edge.
        ctx.strokeStyle = 'rgba(210,205,190,0.34)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px + 8, py + 10);
        ctx.lineTo(px + w - 8, py + 10);
        ctx.stroke();
      } else if (t.id === 'ridge') {
        ctx.strokeStyle = 'rgba(226,178,104,0.30)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + 8, py + h - 16);
        ctx.lineTo(cx, py + 16);
        ctx.lineTo(px + w - 8, py + h - 16);
        ctx.stroke();
      } else if (t.id === 'drift') {
        ctx.strokeStyle = 'rgba(150,175,200,0.20)';
        ctx.lineWidth = 2;
        for (let i = 1; i <= 2; i += 1) {
          ctx.beginPath();
          ctx.moveTo(px + 10, py + h * (0.3 + i * 0.2));
          ctx.bezierCurveTo(cx, py + h * (0.2 + i * 0.2), cx, py + h * (0.42 + i * 0.2), px + w - 10, py + h * (0.3 + i * 0.2));
          ctx.stroke();
        }
      } else if (t.id === 'vent') {
        ctx.fillStyle = '#000000';
        roundRect(ctx, px + 6, py + 6, w - 12, h - 12, 6);
        ctx.fill();
        ctx.strokeStyle = 'rgba(210,90,70,0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  // The grid itself, thin, so the cells read without shouting.
  ctx.strokeStyle = 'rgba(160,170,185,0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= map.width; x += 1) {
    const px = PAD_X + x * CELL;
    ctx.beginPath();
    ctx.moveTo(px + 0.5, PAD_Y);
    ctx.lineTo(px + 0.5, PAD_Y + map.height * CELL);
    ctx.stroke();
  }
  for (let y = 0; y <= map.height; y += 1) {
    const py = PAD_Y + y * CELL;
    ctx.beginPath();
    ctx.moveTo(PAD_X, py + 0.5);
    ctx.lineTo(PAD_X + map.width * CELL, py + 0.5);
    ctx.stroke();
  }
}

/** The reach overlay: walkable cells in blue, the path under the cursor brighter. */
function drawReach(ctx, reach, hoverPath) {
  for (const cell of reach.values()) {
    const { x: px, y: py, w, h } = cellRect(cell.x, cell.y);
    ctx.fillStyle = 'rgba(79,157,214,0.16)';
    ctx.fillRect(px + 2, py + 2, w - 4, h - 4);
    ctx.strokeStyle = 'rgba(120,190,240,0.30)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 2.5, py + 2.5, w - 5, h - 5);
  }
  if (hoverPath && hoverPath.length > 0) {
    ctx.strokeStyle = 'rgba(200,235,255,0.90)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const first = cellRect(hoverPath[0].x, hoverPath[0].y);
    ctx.moveTo(first.x + CELL / 2, first.y + CELL / 2);
    for (const step of hoverPath.slice(1)) {
      const r = cellRect(step.x, step.y);
      ctx.lineTo(r.x + CELL / 2, r.y + CELL / 2);
    }
    ctx.stroke();
    for (const step of hoverPath) {
      const r = cellRect(step.x, step.y);
      ctx.fillStyle = 'rgba(200,235,255,0.75)';
      ctx.beginPath();
      ctx.arc(r.x + CELL / 2, r.y + CELL / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The reach overlay of the unit in hand: every enemy it can strike, ringed in red. */
function drawStrikeTargets(ctx, targets, hovered) {
  for (const t of targets) {
    const { x: px, y: py, w, h } = cellRect(t.x, t.y);
    const hot = hovered && hovered.x === t.x && hovered.y === t.y;
    ctx.strokeStyle = hot ? 'rgba(255,120,100,0.98)' : 'rgba(220,90,74,0.62)';
    ctx.lineWidth = hot ? 3 : 2;
    roundRect(ctx, px + 3, py + 3, w - 6, h - 6, 5);
    ctx.stroke();
  }
}

/** A unit's silhouette by class: each class reads at a glance, even shrunk. */
function drawSilhouette(ctx, unit, cx, cy, scale) {
  const ally = unit.side === 'ally';
  const body = ally ? '#4f9dd6' : '#cf5a4a';
  const edge = ally ? '#a8d9f5' : '#f2ae9f';
  const s = scale;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = edge;
  ctx.fillStyle = body;
  ctx.lineWidth = 2;

  const cls = CLASSES[unit.cls];
  switch (unit.cls) {
    case 'vanguard': {
      // A broad shield: the squad's wall.
      roundRect(ctx, -15 * s, -17 * s, 30 * s, 34 * s, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      ctx.fillRect(-3 * s, -12 * s, 6 * s, 24 * s);
      break;
    }
    case 'ranger': {
      // A tall bow: reach.
      ctx.beginPath();
      ctx.arc(-2 * s, 0, 16 * s, -Math.PI * 0.62, Math.PI * 0.62);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-2 * s, 0, 16 * s, Math.PI * 0.38, Math.PI * 1.62);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2 * s + 12 * s, -13 * s);
      ctx.lineTo(-2 * s + 12 * s, 13 * s);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 4.5 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'sapper': {
      // A shell: a circle with a charge, for splash.
      ctx.beginPath();
      ctx.arc(0, 2 * s, 13 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -11 * s);
      ctx.lineTo(0, -18 * s);
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#e0a33f';
      ctx.beginPath();
      ctx.arc(0, -19 * s, 3.5 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'scout': {
      // A thin wedge: speed and a flank.
      ctx.beginPath();
      ctx.moveTo(0, -18 * s);
      ctx.lineTo(13 * s, 10 * s);
      ctx.lineTo(-13 * s, 10 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-2 * s, -8 * s, 4 * s, 14 * s);
      break;
    }
    case 'thrall': {
      // A blunt mass: the enemy line's bulk.
      roundRect(ctx, -14 * s, -14 * s, 28 * s, 28 * s, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.fillRect(-9 * s, -4 * s, 18 * s, 4 * s);
      break;
    }
    case 'spitter': {
      // A spined pod: ranged, fragile.
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? 16 * s : 10 * s;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,220,180,0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, 3 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'warden': {
      // The boss: a crowned block, unmistakable and bigger.
      roundRect(ctx, -19 * s, -19 * s, 38 * s, 38 * s, 4);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#f2d9a0';
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 11 * s - 4 * s, -19 * s);
        ctx.lineTo(i * 11 * s, -27 * s);
        ctx.lineTo(i * 11 * s + 4 * s, -19 * s);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-12 * s, -2 * s, 24 * s, 5 * s);
      break;
    }
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, 12 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A unit on the board: silhouette, health rail, the current unit's ring, and its name. */
function drawUnit(ctx, unit, isCurrent, hasActed) {
  const { x: px, y: py, w } = cellRect(unit.x, unit.y);
  const cx = px + w / 2;
  const cy = py + w / 2;

  if (!unit.alive) {
    ctx.save();
    ctx.globalAlpha = 0.30;
    ctx.strokeStyle = unit.side === 'ally' ? '#4f9dd6' : '#cf5a4a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - 9);
    ctx.lineTo(cx + 9, cy + 9);
    ctx.moveTo(cx + 9, cy - 9);
    ctx.lineTo(cx - 9, cy + 9);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.globalAlpha = hasActed && !isCurrent ? 0.55 : 1;

  // A shadow under the figure, so a unit sits on the ground rather than floats.
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 20, 17, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  drawSilhouette(ctx, unit, cx, cy - 2, unit.boss ? 1.15 : 1);

  // Health rail: a bar under the figure plus segments, readable when small.
  const bw = 40;
  const bx = cx - bw / 2;
  const by = cy + 22;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
  const frac = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
  const colour = frac > 0.6 ? '#7fce6a' : frac > 0.3 ? '#e0a33f' : '#cf5a4a';
  ctx.fillStyle = colour;
  ctx.fillRect(bx, by, bw * frac, 5);

  // A short class tag, for reading the squad at a glance.
  ctx.fillStyle = 'rgba(233,228,216,0.80)';
  ctx.font = '700 10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(CLASSES[unit.cls].short, cx, by + 18);

  if (isCurrent) {
    ctx.strokeStyle = '#f2d9a0';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = 'rgba(242,217,160,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // A unit that has finished acting is marked so the player knows who is left.
  if (hasActed) {
    ctx.strokeStyle = 'rgba(150,150,150,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + 16, cy - 24);
    ctx.lineTo(cx + 24, cy - 16);
    ctx.stroke();
  }
  ctx.restore();
}

/** The strike preview card, drawn over the board near the target, never on top of it. */
function drawPreview(ctx, unit, target, preview) {
  const { x: px, y: py, w } = cellRect(target.x, target.y);
  const lines = [
    `${Math.round(preview.chance * 100)}% to hit · ${preview.damage} dmg`,
    preview.lethal ? 'LETHAL' : `${Math.max(0, target.hp - preview.damage)} hp left`,
    ...(preview.bonuses.length > 0 ? [preview.bonuses.join(' · ')] : []),
  ];
  const boxW = 210;
  const boxH = 16 + lines.length * 15;
  let bx = px + w + 12;
  let by = py - 6;
  if (bx + boxW > PAD_X + 15 * CELL) bx = px - boxW - 12;
  if (by < PAD_Y) by = PAD_Y + 4;

  ctx.fillStyle = 'rgba(10,13,18,0.95)';
  roundRect(ctx, bx, by, boxW, boxH, 5);
  ctx.fill();
  ctx.strokeStyle = preview.lethal ? 'rgba(220,90,74,0.9)' : 'rgba(120,140,165,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.font = '700 11px ui-monospace, monospace';
  ctx.fillStyle = preview.lethal ? '#f0a89c' : '#e9e4d8';
  ctx.fillText(lines[0], bx + 9, by + 17);
  ctx.font = '400 10.5px ui-monospace, monospace';
  ctx.fillStyle = preview.lethal ? '#f0a89c' : '#a49c8b';
  for (let i = 1; i < lines.length; i += 1) {
    ctx.fillText(lines[i], bx + 9, by + 17 + i * 15);
  }
  ctx.textAlign = 'center';
}

/** A strike landing: the cell flashes, and the damage number floats up off it. */
function drawFloat(ctx, fx) {
  const { x: px, y: py, w } = cellRect(fx.x, fx.y);
  const cx = px + w / 2;
  const t = fx.t;
  const rise = t * 34;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - t);
  ctx.font = '700 18px ui-monospace, monospace';
  ctx.textAlign = 'center';
  if (fx.hit) {
    ctx.fillStyle = '#f0a89c';
    ctx.fillText(`-${fx.damage}`, cx, py + 26 - rise);
    ctx.fillStyle = 'rgba(207,90,74,0.30)';
    ctx.fillRect(px, py, w, w);
  } else {
    ctx.fillStyle = '#8fb8c9';
    ctx.fillText('miss', cx, py + 26 - rise);
  }
  ctx.restore();
}

/** The whole frame. `view` carries what is in hand, what is hovered and what is flying. */
export function render(ctx, view) {
  const { map, units, current, reach, hovered, hoverPath, strikeTargets, strikeHover, floats, objective } = view;
  ctx.clearRect(0, 0, 1280, 720);
  ctx.fillStyle = '#07090c';
  ctx.fillRect(0, 0, 1280, 720);

  drawGround(ctx, map);

  // The objective marker: a bracket around the Warden's cell.
  if (objective && objective.alive) {
    const { x: px, y: py, w } = cellRect(objective.x, objective.y);
    ctx.strokeStyle = 'rgba(242,217,160,0.55)';
    ctx.lineWidth = 2;
    const c = 12;
    for (const [dx, dy, sx, sy] of [
      [0, 0, 1, 1], [w, 0, -1, 1], [0, w, 1, -1], [w, w, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(px + dx + sx * c, py + dy);
      ctx.lineTo(px + dx, py + dy);
      ctx.lineTo(px + dx, py + dy + sy * c);
      ctx.stroke();
    }
  }

  if (reach && reach.size > 0) drawReach(ctx, reach, hoverPath);
  if (strikeTargets && strikeTargets.length > 0) drawStrikeTargets(ctx, strikeTargets, strikeHover);

  // Fallen units first, so the living stand over them.
  for (const unit of units) if (!unit.alive) drawUnit(ctx, unit, false, false);
  for (const unit of units) {
    if (!unit.alive) continue;
    drawUnit(ctx, unit, current && current.id === unit.id, unit.hasMoved && unit.hasActed);
  }

  // The cell under the cursor, so the grid always answers the mouse.
  if (hovered && hovered.x >= 0 && hovered.y >= 0 && hovered.x < map.width && hovered.y < map.height) {
    const { x: px, y: py, w } = cellRect(hovered.x, hovered.y);
    ctx.strokeStyle = 'rgba(242,217,160,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, w - 2, w - 2);
  }

  for (const fx of floats) drawFloat(ctx, fx);

  if (view.preview && view.previewUnit && view.previewTarget) {
    drawPreview(ctx, view.previewUnit, view.previewTarget, view.preview);
  }

  // Board title, bottom-left of the field, so a screenshot names the game.
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#e9e4d8';
  ctx.font = '700 11px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('ASHFALL LINE · RIDGE 7', PAD_X, PAD_Y + map.height * CELL + 26);
  ctx.restore();
}
