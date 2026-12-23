import stats from '../data/pro-stats.json';
import { bandShare, type Band } from './ranges';

/**
 * Enemy behaviour driven by aggregate statistics from official GRID VALORANT pro match data.
 * The JSON holds only histograms and counts; regenerate it with `npm run extract:pro`.
 */

interface Histogram {
  binSize: number;
  counts: number[];
}

const total = (h: Histogram) => h.counts.reduce((a, b) => a + b, 0);

/** Probability density at `value`, averaged over neighbouring bins to smooth sampling noise. */
function density(h: Histogram, value: number): number {
  const sum = total(h);
  if (!sum) return 0;
  const i = Math.floor(value / h.binSize);
  let acc = 0;
  let n = 0;
  for (let k = i - 1; k <= i + 1; k++) {
    if (k < 0 || k >= h.counts.length) continue;
    acc += h.counts[k];
    n++;
  }
  return n ? acc / n / sum : 0;
}

/** Draws a value from the histogram (uniform within the chosen bin). */
function sample(h: Histogram): number {
  let r = Math.random() * total(h);
  for (let i = 0; i < h.counts.length; i++) {
    r -= h.counts[i];
    if (r <= 0) return (i + Math.random()) * h.binSize;
  }
  return 0;
}

/** Relative likelihood that pros take a round's opening duel at this distance (metres). */
export function openingDuelDensity(distanceM: number): number {
  return density(stats.openingDistance, distanceM);
}

/** Share of pro opening duels that happen inside a range band, 0–1. */
export function proOpeningShare(band: Band): number {
  return bandShare(stats.openingDistance, band);
}

/** A real pro duel length in seconds: from the killer's first damage to the kill. */
export function sampleDuelSeconds(): number {
  return sample(stats.duel) / 1000;
}

export const PRO_FACTS = {
  series: stats.counts.series,
  rounds: stats.counts.rounds,
  kills: stats.counts.kills,
  openingMedianM: stats.openingDistance.median,
  singleBurstPercent: Math.round(stats.duel.singleBurstShare * 100),
};
