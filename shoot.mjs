// shoot.mjs — take the entry's screenshots from the running game, at the kit's sizes.
// The kit asks for 3 or 4 PNG/JPEG shots, min short side 480, max long side 1280, under 256 KiB each.
// Name order is cover order (the first file is the contact sheet's big slot), so the mid-skirmish
// board leads: 1-play.jpg is the game being played, not the instruction card.
// Run: node shoot.mjs [baseUrl] [outDir]

import { chromium } from '/home/ubuntu/.npm-global/lib/node_modules/playwright/index.mjs';
import { mkdirSync, statSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:8080';
const outDir = process.argv[3] ?? './screenshots';
mkdirSync(outDir, { recursive: true });

const scenes = [
  { name: '1-play.jpg', query: '?shot=play&seed=1' },
  { name: '2-reach.jpg', query: '?shot=reach&seed=1' },
  { name: '3-end.jpg', query: '?shot=end&seed=1' },
];

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
});

for (const scene of scenes) {
  await page.goto(`${base}/${scene.query}`, { waitUntil: 'networkidle' });
  // Let the first frames paint (the loop runs on requestAnimationFrame).
  await page.waitForTimeout(900);
  const path = `${outDir}/${scene.name}`;
  await page.screenshot({ path, type: 'jpeg', quality: 88 });
  const { size } = statSync(path);
  console.log(`${scene.name}  ${size} bytes  ${size > 262144 ? 'OVER 256KiB' : 'ok'}`);
}

await browser.close();

if (errors.length > 0) {
  console.error('BROWSER ERRORS:');
  for (const e of errors) console.error('  ' + e);
  process.exit(1);
}
console.log('no page errors, no console errors');
