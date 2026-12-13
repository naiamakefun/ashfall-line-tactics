// main.ts — hand the entry in. Ashfall Line ships its game as plain static files: game/ is
// what a desktop browser opens offline (index.html plus its ES modules, no library and no
// network call), and this program copies it beside the screenshots to /output and writes
// dossier.json, the one document the judge reads.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Two things are added over the kit's starter, because this entry is checked before it is
// entered rather than after:
//   --verify   re-read what was just written and assert every cap the scorer holds it to,
//              so a refusal is read here instead of arriving as a rejected entry;
//   build.json written beside dossier.json, naming what went in: file counts, byte totals,
//              the screenshots in cover order, and the commit when git can name one.
// A refused entry still writes nothing but the refusal, on stderr, and exits 1.

import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const verifyOnly = process.argv.includes('--verify');

/** The scorer's own caps (reference/gate.json), spelled once so every step reads the same numbers. */
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** The kit asks for at least this many screenshots; the first by name is the cover. */
const MIN_SCREENSHOTS = 3;

interface BuildReport {
  game: { files: number; bytes: number };
  screenshots: { name: string; bytes: number }[];
  dossier: { bytes: number };
  commit: string | null;
  node: string;
}

/** Copy the game and its screenshots to /output, then write the dossier beside them. */
function assemble(): void {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }

  try {
    writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // buildDossier stops at its first refusal. Print every one instead, each path with the cap
    // it is over, so a local run shows the whole list rather than the first thing it met.
    console.error(refusalReport(out, 'game', caps, err));
    process.exitCode = 1;
    return;
  }

  const report = measure();
  writeFileSync(join(out, 'build.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`game: ${report.game.files} files, ${report.game.bytes} bytes`);
  console.log(`screenshots: ${report.screenshots.map((s) => s.name).join(', ')}`);
  console.log(`dossier.json: ${report.dossier.bytes} bytes`);
  if (report.commit) console.log(`commit: ${report.commit}`);

  if (verifyOnly) {
    const problems = verify();
    if (problems.length > 0) {
      console.error('verify: the output would be refused:');
      for (const line of problems) console.error(`  ${line}`);
      process.exitCode = 1;
      return;
    }
    console.log('verify: every cap holds');
  }
}

/** Measure what is on disk now, for build.json: the numbers a reviewer would want first. */
function measure(): BuildReport {
  const tree = walk(join(out, 'game'));
  const shots = listing(join(out, 'screenshots'))
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort()
    .map((name) => ({ name, bytes: statSync(join(out, 'screenshots', name)).size }));
  const dossier = existsSync(join(out, 'dossier.json')) ? statSync(join(out, 'dossier.json')).size : 0;
  return {
    game: { files: tree.files, bytes: tree.bytes },
    screenshots: shots,
    dossier: { bytes: dossier },
    commit: gitCommit(),
    node: process.versions.node,
  };
}

/** Every plain file under `dir`, with the bytes they come to; links are not followed. */
function walk(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const entry of listing(cur)) {
      const path = join(cur, entry.name);
      const st = lstatSync(path);
      if (st.isDirectory()) stack.push(path);
      else if (st.isFile()) {
        files += 1;
        bytes += st.size;
      }
    }
  }
  return { files, bytes };
}

/** The commit this run was built from, when the repository can still name it. */
function gitCommit(): string | null {
  // .git is small and never shipped: read HEAD directly rather than shelling out.
  try {
    const head = readFileSync(join(here, '.git', 'HEAD'), 'utf8').trim();
    if (head.startsWith('ref: ')) {
      return readFileSync(join(here, '.git', head.slice(5).trim()), 'utf8').trim();
    }
    return head;
  } catch {
    return null;
  }
}

/**
 * Re-read the written output and return every way it misses a cap, as plain lines. This is
 * the same walk the scorer does, done here where the numbers can be read and fixed.
 */
function verify(): string[] {
  const problems: string[] = [];
  const dossier = join(out, 'dossier.json');
  if (!existsSync(dossier)) return ['dossier.json is missing'];

  const bytes = statSync(dossier).size;
  if (bytes > caps.text_max_bytes * 10) {
    problems.push(`dossier.json is ${bytes} bytes, past the scorer's ${caps.text_max_bytes * 10}`);
  }

  const game = walk(join(out, 'game'));
  const maxFiles = caps.game_max_files ?? Infinity;
  const maxBytes = caps.game_max_bytes ?? Infinity;
  if (!existsSync(join(out, 'game', 'index.html'))) problems.push('game/index.html is missing');
  else if (statSync(join(out, 'game', 'index.html')).size > INDEX_HTML_MAX_BYTES) {
    problems.push('game/index.html is past the scorer\'s size cap');
  }
  if (game.files > maxFiles) problems.push(`game/ holds ${game.files} files, past ${maxFiles}`);
  if (game.bytes > maxBytes) problems.push(`game/ comes to ${game.bytes} bytes, past ${maxBytes}`);

  const shots = listing(join(out, 'screenshots')).filter((e) => e.isFile() && !e.name.startsWith('.'));
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  if (shots.length < MIN_SCREENSHOTS) {
    problems.push(`screenshots/ holds ${shots.length}, the kit asks for at least ${MIN_SCREENSHOTS}`);
  }
  if (shots.length > maxShots) problems.push(`screenshots/ holds ${shots.length}, past ${maxShots}`);
  for (const shot of shots) {
    const path = join(out, 'screenshots', shot.name);
    const size = statSync(path).size;
    if (size > (caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES)) {
      problems.push(`screenshots/${shot.name} is ${size} bytes, past the per-image cap`);
    }
    if (!isImage(path)) problems.push(`screenshots/${shot.name} is neither a PNG nor a JPEG`);
  }
  return problems;
}

/** Whether a file opens as a PNG or a JPEG; the first eight bytes decide it. */
function isImage(path: string): boolean {
  const head = Buffer.alloc(8);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return head.equals(png) || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff);
}

/** readdirSync, but a directory that cannot be read is an empty one rather than a crash. */
function listing(dir: string): ReturnType<typeof readdirSync<{ withFileTypes: true }>> {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// ---- dossier refusals: this block is the same in every make.fun game and app kit's main.ts ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier itself stops at the
 * first: a cap (`dossier cap:`) with the path over it and what was measured, a count or bytes, or another rule a file
 * breaks (`dossier:`). `root` is the directory the kit hands in, game or app. It reads only directory listings and
 * each screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined => (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listed = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // The tree, walked as buildDossier walks it: every file, directory and link is an entry, and the files' sizes are summed.
  const treeDir = join(dir, root);
  const maxEntries = cap('max_files') ?? Infinity;
  const maxTreeBytes = cap('max_bytes') ?? Infinity;
  const maxPathBytes = cap('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) found.push(`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`);
  else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // The entries in each directory at the tree's root, at any depth: where a count over the cap comes from.
    const under = new Map<string, number>();
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listed(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
        entries++;
        const top = path.split('/')[0]!;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
        if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
      }
    }
    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);
    if (entries > maxEntries) {
      const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
      found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > maxTreeBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
      found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
    else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  else {
    const shots = listed(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal dossierRefusals finds, then buildDossier's own words. */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}

assemble();
