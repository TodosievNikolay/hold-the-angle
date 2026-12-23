/**
 * Splits a round's duels into range bands and compares them with where pros take opening duels,
 * so the results screen can tell a player which range to work on. Pure logic, unit-tested.
 */

export interface Duel {
  /** Metres from the player to the enemy. */
  distance: number;
  won: boolean;
}

export interface Band {
  name: string;
  /** Limits as a label ("15–25 m") and inside a sentence ("at 15–25 m"). */
  span: string;
  where: string;
  from: number;
  to: number;
}

/** Band edges are multiples of the 2.5 m histogram bin, so pro shares are exact sums of bins. */
export const BANDS: readonly Band[] = [
  { name: 'Close', span: 'under 15 m', where: 'under 15 m', from: 0, to: 15 },
  { name: 'Mid', span: '15–25 m', where: 'at 15–25 m', from: 15, to: 25 },
  { name: 'Long', span: 'over 25 m', where: 'over 25 m', from: 25, to: Infinity },
];

export interface BandResult {
  band: Band;
  won: number;
  total: number;
  /** Share of pro opening duels in this band, 0–1. */
  proShare: number;
}

/** Fewer duels than this in a band say nothing about the player. */
export const MIN_BAND_DUELS = 5;
/** A band is only called weak when its win rate trails the best band by this much; less is noise. */
export const WEAK_GAP = 0.15;
/** At or above this win rate a band counts as held. */
const SOLID_WIN_RATE = 0.9;

/** Share of a histogram's samples that fall inside a band. */
export function bandShare(histogram: { binSize: number; counts: readonly number[] }, band: Band): number {
  let inside = 0;
  let all = 0;
  histogram.counts.forEach((count, i) => {
    const start = i * histogram.binSize;
    all += count;
    if (start >= band.from && start < band.to) inside += count;
  });
  return all ? inside / all : 0;
}

export function bandResults(duels: readonly Duel[], proShare: (band: Band) => number): BandResult[] {
  return BANDS.map((band) => {
    const inBand = duels.filter((d) => d.distance >= band.from && d.distance < band.to);
    return { band, won: inBand.filter((d) => d.won).length, total: inBand.length, proShare: proShare(band) };
  });
}

const winRate = (r: BandResult): number => r.won / r.total;
const judgedBands = (results: readonly BandResult[]): BandResult[] => results.filter((r) => r.total >= MIN_BAND_DUELS);

/** The band that clearly trails the player's best one, or null when nothing stands out. */
export function weakestBand(results: readonly BandResult[]): BandResult | null {
  // On a tie, point at the range where pros fight more often.
  const ranked = judgedBands(results).sort((a, b) => winRate(a) - winRate(b) || b.proShare - a.proShare);
  if (ranked.length < 2) return null;
  const worst = ranked[0];
  return winRate(ranked[ranked.length - 1]) - winRate(worst) >= WEAK_GAP ? worst : null;
}

/** One sentence about the round's ranges, or null when it was too short to judge. */
export function rangeAdvice(results: readonly BandResult[]): string | null {
  const judged = judgedBands(results);
  if (!judged.length) return null;
  const worst = weakestBand(results);
  if (worst) {
    const { band, won, total, proShare } = worst;
    return `Work on ${band.name.toLowerCase()} range: you won ${won} of ${total}. ${Math.round(proShare * 100)}% of pro opening duels happen ${band.where}.`;
  }
  if (judged.length === results.length && judged.every((r) => winRate(r) >= SOLID_WIN_RATE)) {
    return 'You held the angle at every range.';
  }
  const won = results.reduce((sum, r) => sum + r.won, 0);
  const total = results.reduce((sum, r) => sum + r.total, 0);
  return `No range stood out as weak: you won ${won} of ${total} duels.`;
}
