# Hold the Angle

A 60-second peek-reaction aim game built for a Cloud9 event booth
(Cloud9 × JetBrains: Sky's The Limit Hackathon 2026, Category 3: Event Mini Game).

**[Play it in the browser](https://todosievnikolay.github.io/hold-the-angle/)** ·
[leaderboard screen](https://todosievnikolay.github.io/hold-the-angle/?board). Best with a mouse; phones work too.

Enemies peek out from behind cover on a tower roof above the clouds. Click them before they shoot you.
Faster reactions and headshots score more, streaks multiply your points, and every score goes
onto a live leaderboard that runs on a second monitor at the booth, fully offline.

## Why it fits a booth

| Booth need | How the game handles it |
| --- | --- |
| Quick turnover | Every round is exactly 60 seconds; results + tag entry take another ~15 s. |
| No tutorial | Mouse only: point and click. The title screen says all of it in three short sentences. |
| Useful gamer skill | Trains holding an angle and reacting to peeks: wide swings, fake jiggle peeks, and head-pops over low cover. Shows average and best reaction time in ms, a map of every duel in the round, and which range to work on. |
| Resets cleanly | The results screen auto-saves after 20 s of no input and returns to the attract screen 12 s after saving. Each player's tag starts from `AAA`, so nobody inherits the last player's name. A staff member can press `Esc` to abort a round. |
| Stays responsive all day | Enemies, wrecks, sparks, bullet marks and spent cases are pooled; popups remove themselves. A soak run of 24 back-to-back rounds (20 full, 4 aborted) kept GPU geometries, textures and scene objects constant, and the JS heap levelled off at 8.7 MB. |
| Runs on an ordinary PC | No graphics card needed: built-in AMD Radeon graphics (Ryzen 7 7700) hold about 90 fps at 1080p. If frames drop on a bigger screen, the game draws the scene at a lower resolution by itself and keeps the text sharp: 65 fps instead of 44 at 1440p. |
| Staff controls | A hidden staff menu (`Shift+S` on the attract screen) shows today's play count and the live frame rate, mutes sound, exports all scores as CSV with each round's win rate over time and by range, and clears today's or all scores with a two-step confirm. It closes itself after 30 s. |
| More reasons to play again | Besides the top 10, the board shows two daily awards: **fastest average reaction** (15+ kills to qualify) and **most headshots**. The results screen tells a player when their round takes one. |
| Safe for a big screen | Tags are three characters; a short blocklist refuses offensive ones, including digit look-alikes like `A55`. |
| Works without Wi-Fi | No network calls at all. Scores are stored locally; the leaderboard window syncs through `BroadcastChannel`. |
| Second screen | `?board` is a full-screen leaderboard: today's top 10, today's awards, all-time best, and the current player's live score. Its picture of the roof is rendered once and kept as a still, so the second monitor takes no graphics power from the game. |
| Any booth screen | Layouts are checked at 1920×1080, 1366×768, 1024×768 and 768×1024, and on phones both ways up (390×844 and 844×390). Short screens get a compact results card, and narrow or portrait windows widen the view so no enemy peeks off-screen. Players whose OS asks for reduced motion get no camera shake or pulsing UI. |

## Run it

Requires Node.js 20+ (22.18+ for the tests).

```bash
npm install
npm run dev        # development, http://localhost:5173
npm test           # unit tests: scoring, reaction timing, range advice, tag filter, picture quality, round report, leaderboard
npm run build      # type-check and production build
```

### Booth setup

```bash
npm run booth      # production build served on http://localhost:4173
```

1. Open `http://localhost:4173` on the player monitor and press `F` for fullscreen.
2. Press `B` (or open `http://localhost:4173/?board`) and drag that window to the second monitor.
3. Both windows must be in the same browser profile so they share the local leaderboard.

| Key | Action |
| --- | --- |
| `F` | Toggle fullscreen |
| `B` | Open the leaderboard window |
| `M` | Sound on/off (remembered across reloads) |
| `Esc` | Abort the current round (staff) |
| `Shift+S` | Staff menu (attract screen only) |

On a touch screen, a tap within a fingertip (24 px) of an enemy counts as a hit, unless a cover is in the way.
Mouse shots get no such help.

### Playtesting

Add `?playtest` to the address and the results screen gets a **Copy round report** button. It copies the round
as a few lines of text: score, accuracy, reaction, duels won in each third of the round and at each range, input
and frame rate. Nothing is sent anywhere; the player pastes it into a chat. The same numbers for every round
played on a machine are in its CSV export.

Keys use physical key positions, so they also work with a non-English keyboard layout.

## Scoring

- Body hit 100, headshot 150.
- Speed bonus up to +100: full bonus within 250 ms of the enemy coming into view, falling to 0 at 750 ms.
- **Reaction time** runs from the moment the first bit of the enemy clears its cover, worked out per peek
  spot with ray casts, to the timestamp of the click itself. A hit less than 100 ms after that was aimed
  before the enemy showed (athletics uses the same limit for false starts), so it counts as a
  **prefire**: full speed bonus, but left out of the reaction average.
- Streak multiplier: each consecutive hit adds ×0.1, up to ×2.0. A missed shot or getting shot resets it.
- An enemy left alive until its visor flashes red shoots you: −50 points.
- Callouts mark streak milestones (5, max multiplier at 11, 15, then every 10) and multi-kills
  (two or more kills less than 0.75 s apart).
- The results screen counts **duels won**: enemies you killed before they fired, out of every enemy
  that either died or got a shot off. The **duel map** shows the roof from above with every duel on it,
  won or lost, over the curve of where pros open rounds. It also shows where the score would place
  before you type a tag.
- Difficulty ramps over the round: enemies appear more often, hold for less time, up to three at once,
  and start using fake peeks.

## Enemies modeled on pro play (GRID data)

Enemy behaviour comes from official GRID VALORANT esports data: 60 pro series (every Cloud9 and
Cloud9 GC match in the dataset, Masters Toronto, and part of the 2025 Game Changers Championship),
covering 145 maps, 3,056 rounds and 21,184 kills.

- **Where enemies peek.** Each peek spot is weighted by how often pros take a round's *opening duel*
  at that distance (median 17.8 m, middle half 11–25 m). Close and mid-range angles come up most;
  long-range peeks are rare, as in real matches.
- **When enemies shoot.** An enemy fires after a base reaction time that shrinks as the round heats up,
  plus a real pro duel length (first damage to kill) drawn from the data. 53% of pro kills land in a
  single burst, so most enemies punish slow reactions fast, while some take longer like a real spray.

- **What you should work on.** The results screen splits your duels into close (under 15 m), mid (15–25 m)
  and long range (over 25 m). If one range clearly trails your best, it says so and shows how many pro
  opening duels happen there: 40% close, 34% mid, 26% long. It only judges ranges with five or more duels
  and a gap of at least 15 points, so it doesn't hand out advice based on noise.

`npm run extract:pro` streams the GRID files from a local clone and writes
[`src/data/pro-stats.json`](src/data/pro-stats.json). That file holds **aggregate statistics only**
(histograms, medians and counts), with no events, positions, names or IDs. The GRID data itself stays
outside this repository, as its license requires:

```bash
# data repo next to this project (a sparse checkout of val/ is enough)
STL_DATA_DIR=../stl-hackathon-2026-grid-starter npm run extract:pro
```

Match data provided by GRID. VALORANT is a trademark of Riot Games, Inc.; this project is not endorsed by Riot Games.

## How it's built

- **TypeScript + three.js + Vite**, no game engine.
- All art is original and generated in code: the roof, the bots, the pistol, the skyline and every
  texture, down to the rust. All sounds are synthesized with WebAudio. No third-party assets, nothing
  from Riot Games titles.
- The name of the game is part of the place: letters on a scaffold behind the range. The title screen
  is that sign, and starting a round pulls the view back to the shooting bench.
- Red belongs to the threat and pale blue to the player, everywhere from visors to the results screen.
- Every miss leaves a mark and every shot a spent case on the bench until the round ends, and both are
  still there behind the results.
- What counts as a hit is separate from what's drawn, so the look can change without touching the rules.
- Peek spots are computed from the cover layout using the player's perspective, then every spot is
  validated with ray casts so an enemy never peeks from a position another cover blocks.

```
src/
  main.ts            routes to the game or the ?board view
  game/app.ts        game loop, phases, spawning, input
  game/scoring.ts    pure scoring rules and rank titles (unit-tested)
  game/timing.ts     when a peeking enemy first becomes visible (unit-tested)
  game/ranges.ts     duels per range band and the advice line (unit-tested)
  game/report.ts     win rates over time and by range, as text for playtests (unit-tested)
  game/quality.ts    lowers the scene's resolution on slow graphics cards (unit-tested)
  game/tagFilter.ts  blocklist for offensive tags (unit-tested)
  game/staff.ts      hidden staff menu: sound, CSV export, clearing scores
  game/world.ts      scene, camera, covers, peek-spot generation
  game/sky.ts        sunrise sky shader, sunlight, reflections and fog
  game/materials.ts  concrete, steel, planks, the wet roof and stencil paint
  game/canvas.ts     noise and drawing helpers for those textures
  game/props.ts      sign, bench, railing, rooftop plant, skyline and crane
  game/target.ts     hit shapes and peek animations
  game/bot.ts        what the training bot looks like
  game/wreck.ts      what's left of a bot after a kill
  game/weapon.ts     the player's pistol and hands
  game/spring.ts     damped spring behind recoil and camera kick
  game/fx.ts         pooled sparks, dust, tracers, bullet marks and spent cases
  game/proModel.ts   spot weights and enemy timing from the aggregated GRID stats
  game/duelMap.ts    the round seen from above, for the results screen
  game/backdrop.ts   one still of the roof for the leaderboard
  game/ui.ts         HUD, crosshair, title / countdown / results screens
  board.ts           second-monitor leaderboard
  leaderboard.ts     local score storage and cross-window sync
  audio.ts           synthesized sound effects
  data/pro-stats.json  aggregated GRID statistics (generated)
scripts/
  extract-pro-stats.mjs  builds data/pro-stats.json from a local GRID clone
tests/
  rules.test.ts      Node test runner, runs the TypeScript directly
.github/workflows/ci.yml  tests + build on every push; deploys the default branch to GitHub Pages
.run/                shared WebStorm run configurations (dev, booth, tests, build, browser debug)
.junie/guidelines.md project rules for Junie: commands, booth constraints, GRID data rules
```

## Built with JetBrains tools

> TODO: describe what you actually used and what each tool did, for example the WebStorm features
> you relied on (TypeScript inspections, debugger, the shared run configurations in `.run/`), and any
> work done with Junie (it reads `.junie/guidelines.md`) or JetBrains Air.

## Playable demo for judges

- Game: https://todosievnikolay.github.io/hold-the-angle/
- Leaderboard: https://todosievnikolay.github.io/hold-the-angle/?board (press `B` in the game to open it as a second window)

Scores in the hosted demo stay in each visitor's own browser. `.github/workflows/ci.yml` runs the tests and
the build on every push and publishes `main` to GitHub Pages. In a fork, turn it on once under
**Settings → Pages → Source: GitHub Actions**.

## License

[MIT](LICENSE)
