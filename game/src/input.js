// input.js — the mouse and the keys. Every control has both, so the game is played either
// way: hover to preview, click to commit, keys for the same acts.

import { CELL, PAD_X, PAD_Y, pointToCell } from './render.js';

/** Attach the listeners and hand each act back to `handlers`. */
export function bindInput(canvas, handlers) {
  const toCell = (ev) => {
    const r = canvas.getBoundingClientRect();
    // The canvas is scaled by CSS to fit the window; map back to its own pixel space.
    const sx = canvas.width / r.width;
    const sy = canvas.height / r.height;
    const px = (ev.clientX - r.left) * sx;
    const py = (ev.clientY - r.top) * sy;
    return pointToCell(px, py);
  };

  canvas.addEventListener('mousemove', (ev) => {
    handlers.hover(toCell(ev));
  });

  canvas.addEventListener('mouseleave', () => {
    handlers.hover(null);
  });

  canvas.addEventListener('click', (ev) => {
    handlers.click(toCell(ev));
  });

  window.addEventListener('keydown', (ev) => {
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    // A key the game uses must not scroll the page or move focus.
    const used = ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'Enter', ' ', 'f', 'e', 'h', 'r', 'Escape'];
    if (used.includes(key)) ev.preventDefault();
    handlers.key(key);
  });
}

/** Which way a movement key points, or null. */
export function keyDirection(key) {
  if (key === 'w' || key === 'ArrowUp') return { dx: 0, dy: -1 };
  if (key === 's' || key === 'ArrowDown') return { dx: 0, dy: 1 };
  if (key === 'a' || key === 'ArrowLeft') return { dx: -1, dy: 0 };
  if (key === 'd' || key === 'ArrowRight') return { dx: 1, dy: 0 };
  return null;
}

/** The canvas' own coordinate space, exported so hover and click agree on it. */
export const BOARD = { cell: CELL, padX: PAD_X, padY: PAD_Y };
