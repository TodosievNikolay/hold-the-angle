#!/usr/bin/env node
/**
 * Builds src/data/pro-stats.json from a local clone of the official GRID hackathon data.
 *
 * The output holds AGGREGATE statistics only (histograms, medians and counts): no events,
 * positions, player or team names, or IDs. Per the data README, "aggregate results are fine to
 * commit"; the GRID files themselves stay outside this repository and are never committed.
 *
 *   STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter npm run extract:pro
 *
 * STL_DATA_DIR defaults to ../stl-hackathon-2026-grid-starter next to this project. Only the
 * VALORANT series listed in val/series.csv that exist locally are read (a sparse checkout works).
 */
import { createReadStream, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createZstdDecompress } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.STL_DATA_DIR ?? path.join(projectRoot, '..', 'stl-hackathon-2026-grid-starter'));
const outFile = path.join(projectRoot, 'src', 'data', 'pro-stats.json');

const DISTANCE_BIN_M = 2.5;
const DISTANCE_MAX_M = 80;
const DUEL_BIN_MS = 50;
const DUEL_MAX_MS = 2000;
/** Damage from the killer to the victim more than this long before the kill is a separate fight. */
const DUEL_WINDOW_MS = 4000;

const indexPath = path.join(dataDir, 'val', 'series.csv');
if (!existsSync(indexPath)) {
  console.error(`GRID data not found at ${dataDir}. Set STL_DATA_DIR to your clone of stl-hackathon-2026-grid-starter.`);
  process.exit(1);
}

// series.csv has no quoted fields; the `file` column is relative to the data repo root.
const [header, ...rows] = readFileSync(indexPath, 'utf8').trim().split(/\r?\n/);
const fileCol = header.split(',').indexOf('file');
const files = rows.map((r) => path.join(dataDir, r.split(',')[fileCol])).filter((f) => existsSync(f));
if (!files.length) {
  console.error('No VALORANT series files found locally.');
  process.exit(1);
}

const distances = [];
/** Distances of each round's first kill: the opening duels where holding an angle matters most. */
const openingDistances = [];
const duels = [];
const counts = { series: 0, games: 0, rounds: 0, kills: 0, openingKills: 0, killsWithPositions: 0, killsWithDuel: 0 };
const games = new Set();

for (const file of files) {
  counts.series++;
  /** `${roundId}|${attackerId}|${victimId}` -> damage timestamps (ms) */
  const damage = new Map();
  const input = createReadStream(file).pipe(createZstdDecompress());
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line) continue;
    const envelope = JSON.parse(line);
    const t = Date.parse(envelope.occurredAt);
    for (const e of envelope.events ?? []) {
      if (e.type === 'round-ended-freezetime') {
        counts.rounds++;
      } else if (e.type === 'player-damaged-player') {
        const round = e.actor?.state?.round?.id;
        if (!round) continue;
        const key = `${round}|${e.actor.id}|${e.target?.id}`;
        const list = damage.get(key);
        if (list) list.push(t);
        else damage.set(key, [t]);
      } else if (e.type === 'player-killed-player') {
        counts.kills++;
        const gameId = e.seriesStateDelta?.games?.[0]?.id;
        if (gameId) games.add(`${envelope.seriesId}|${gameId}`);
        const game = e.actor?.state?.game;
        const opening = e.actor?.state?.round?.firstKill === true;
        if (opening) counts.openingKills++;

        const a = game?.position;
        const b = e.target?.state?.game?.position;
        if (a && b) {
          counts.killsWithPositions++;
          const metres = Math.hypot(a.x - b.x, a.y - b.y) / 100; // centimetres -> metres
          distances.push(metres);
          if (opening) openingDistances.push(metres);
        }

        const round = e.actor?.state?.round?.id;
        const hits = round ? damage.get(`${round}|${e.actor.id}|${e.target?.id}`) : undefined;
        const first = hits?.find((h) => h <= t && t - h <= DUEL_WINDOW_MS);
        if (first !== undefined) {
          counts.killsWithDuel++;
          duels.push(t - first);
        }
      }
    }
  }
}
counts.games = games.size;

const histogram = (values, bin, max) => {
  const bins = new Array(Math.ceil(max / bin)).fill(0);
  for (const v of values) if (v >= 0 && v < max) bins[Math.floor(v / bin)]++;
  return bins;
};
const quantile = (values, q) => {
  const s = [...values].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
const round1 = (v) => Math.round(v * 10) / 10;

const stats = {
  note: 'Aggregate statistics computed from official GRID VALORANT esports data (Sky\'s The Limit 2026 hackathon). Contains no events, positions, names or IDs.',
  generatedAt: new Date().toISOString().slice(0, 10),
  counts,
  openingDistance: {
    description: 'Distance between killer and victim for the first kill of each round',
    unit: 'm',
    binSize: DISTANCE_BIN_M,
    counts: histogram(openingDistances, DISTANCE_BIN_M, DISTANCE_MAX_M),
    p25: round1(quantile(openingDistances, 0.25)),
    median: round1(quantile(openingDistances, 0.5)),
    p75: round1(quantile(openingDistances, 0.75)),
  },
  distance: {
    description: 'Distance between killer and victim for every kill',
    unit: 'm',
    binSize: DISTANCE_BIN_M,
    counts: histogram(distances, DISTANCE_BIN_M, DISTANCE_MAX_M),
    p25: round1(quantile(distances, 0.25)),
    median: round1(quantile(distances, 0.5)),
    p75: round1(quantile(distances, 0.75)),
  },
  duel: {
    description: 'Time from the killer\'s first damage on the victim to the kill',
    unit: 'ms',
    binSize: DUEL_BIN_MS,
    counts: histogram(duels, DUEL_BIN_MS, DUEL_MAX_MS),
    p25: Math.round(quantile(duels, 0.25)),
    median: Math.round(quantile(duels, 0.5)),
    p75: Math.round(quantile(duels, 0.75)),
    /** Share of kills where the first damage and the kill land in the same burst (under one bin). */
    singleBurstShare: Math.round((duels.filter((d) => d < DUEL_BIN_MS).length / Math.max(1, duels.length)) * 1000) / 1000,
  },
};

mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(stats, null, 2)}\n`);
console.log(`Wrote ${path.relative(projectRoot, outFile)}`);
const summary = (h) => ({ p25: h.p25, median: h.median, p75: h.p75 });
console.log(JSON.stringify({ counts, openingDistance: summary(stats.openingDistance), distance: summary(stats.distance), duel: { ...summary(stats.duel), singleBurstShare: stats.duel.singleBurstShare } }, null, 2));
