# Project guidelines for Junie

Hold the Angle is a 60-second aim mini-game for an event booth (Cloud9 × JetBrains hackathon,
Category 3). TypeScript + three.js + Vite, no game engine, no backend.

## Commands

- `npm run dev`: dev server on http://localhost:5173 (add `?board` for the leaderboard view).
- `npm test`: unit tests for the pure rules in `src/game/` (`scoring.ts`, `timing.ts`, `ranges.ts`,
  `tagFilter.ts`, `quality.ts`, `report.ts`) and `src/leaderboard.ts` (Node's built-in test runner, no build step). Keep these
  modules free of DOM, three.js and JSON imports so Node can run them directly.
- `npm run build`: type-check with `tsc` and build. Run it and `npm test` before calling a change done.
- Shared run configurations for all of these live in `.run/`.

## Booth rules the code must keep

- A full session (countdown, 60 s round, results) stays well under 3 minutes.
- Mouse only for players. Staff keys use `KeyboardEvent.code` so they work with any keyboard layout.
- Every screen must recover on its own: the results screen auto-saves and returns to the attract screen.
- No network calls. Scores live in localStorage and sync to the `?board` window via BroadcastChannel.
- Objects that appear during play (targets, sparks, popups) are pooled or removed, so a full day of
  rounds does not grow memory.

## Data rules (GRID license)

- The raw GRID match data lives outside this repo (`STL_DATA_DIR`, default `../stl-hackathon-2026-grid-starter`).
  Do not open, copy, quote or commit files from it. Never commit `*.jsonl`, `*.zst` or any extract.
- The game only reads `src/data/pro-stats.json`: aggregate histograms and counts made by
  `npm run extract:pro`. Keep it aggregate: no events, positions, player names or IDs.
- Keep the attribution "Match data provided by GRID" wherever the data is mentioned.

## Content rules

- All art and sound are generated in code. Do not add third-party assets.
- Nothing from Riot Games titles: no agent, map, weapon or UI names, art or sounds.
- UI copy is short, plain English, readable from two meters away.
