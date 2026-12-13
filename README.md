# ashfall-line-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/naiamakefun/ashfall-line-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/naiamakefun/ashfall-line-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Ashfall Line** is a turn-based tactics skirmish played on one screen. A squad of four
holds a broken ridgeline against a Warden's line; you break the Warden, or the ash closes
over the ridge and the squad is lost. It is a desktop browser game: plain static files, ES
modules, a canvas, no library and no network request at runtime.

## What makes it a tactics game, not a puzzle

- **One shared turn order.** Every unit — yours and theirs — acts once per round, ordered
  by initiative. The strip at the top left is the whole schedule, so a round can be planned
  before the first click.
- **The ground decides.** `rubble` is cover (less damage taken, worse shots out of it),
  `ridge` is high ground (an extra cell of reach and more damage), `drift` costs two steps,
  and `vent` is impassable *and* breaks line of sight, so a ranged unit loses its shot
  behind one.
- **A move and a strike, not a move or a strike.** Each unit may walk its allowance and
  still strike; walking away from an enemy is a real decision, not a free action.
- **Four classes that answer each other.** Vanguard holds a line, Ranger reaches across the
  field, Sapper splashes onto whoever stands beside its target, Scout flanks a unit that has
  no comrade next to it.
- **Strikes are previewed before they are made.** Hovering an enemy in reach shows the
  chance to hit, the damage if it lands, whether it is lethal, and which terrain is doing
  the work. A miss afterwards is explainable, not mysterious.
- **A clock.** Sixteen rounds. Stalling is a loss, so the objective has to be taken, not
  sieged.

## Run it

```sh
# play it locally: serves game/ on http://localhost:8080
node serve.ts

# write the entry's output (dossier.json, game/, screenshots/) outside the grader
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

# re-read that output and assert every cap the scorer holds it to
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --verify
```

Requires Node.js 22.18 or later (the entry's `node22` runtime, which strips TypeScript
itself). `main.ts` copies `game/` and `screenshots/` to the output directory, writes
`dossier.json` with the vendored make.fun library, and records `build.json` beside it with
the file counts, byte totals, screenshot cover order and the commit it was built from.

## Layout

| path | what it holds |
| --- | --- |
| `main.ts` | the entrypoint the grader runs: assemble the output, verify the caps |
| `game/index.html` | the page a browser opens |
| `game/src/rules.js` | terrain, classes, accuracy, damage and how a strike resolves |
| `game/src/map.js` | the board and both orders of battle |
| `game/src/pathing.js` | reachability, paths, and which cells a unit can strike from |
| `game/src/ai.js` | the Warden's line: take the better firing position, else close |
| `game/src/render.js` | terrain, silhouettes, overlays, strike preview and impact |
| `game/src/state.js` | the skirmish in one object: rounds, turn order, outcome |
| `game/src/input.js` | mouse and keyboard, both bound to every act |
| `game/src/main.js` | the loop, the turn's flow, the end card |
| `shoot.mjs` | takes `screenshots/` from the running game with Playwright |
| `vendor/makefun-game.ts` | the kit's vendored dossier library |

Controls, both ways round: click a blue tile to move (or `W A S D` / arrows, `Enter` to
commit), click a red-outlined enemy in reach to strike (or `F`), `E` ends the turn, `H`
opens help, `R` restarts. `?seed=<n>` plays a fixed skirmish; `?shot=play` and `?shot=end`
open the two scenes the screenshots show.

---

<sub>Entered on [make.fun](https://make.fun/?ref=p2px8997&utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
