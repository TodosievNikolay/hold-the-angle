/**
 * What a finished round says about the difficulty: win rates over time and by distance.
 * It goes into the score export, and with `?playtest` in the address a player can copy it as text
 * and send it to whoever is tuning the game. Pure logic, unit-tested.
 */
import { BANDS, type Duel } from './ranges.ts';
import type { RoundDetail, Tally } from '../leaderboard';

/** The round gets harder all the way through, so it's judged in three parts. */
export const THIRDS = ['0–20 s', '20–40 s', '40–60 s'] as const;

/** A duel and how many seconds into the round it was decided. */
export type TimedDuel = Duel & { at: number };

const tally = (duels: readonly Duel[]): Tally => [duels.filter((d) => d.won).length, duels.length];

export function roundDetail(duels: readonly TimedDuel[], roundSeconds: number, input: RoundDetail['input'], fps: number): RoundDetail {
  const part = (d: TimedDuel) => Math.min(THIRDS.length - 1, Math.floor((d.at / roundSeconds) * THIRDS.length));
  return {
    thirds: THIRDS.map((_, i) => tally(duels.filter((d) => part(d) === i))),
    bands: BANDS.map((b) => tally(duels.filter((d) => d.distance >= b.from && d.distance < b.to))),
    input,
    fps: Math.round(fps),
  };
}

export interface ReportStats {
  score: number;
  accuracy: number;
  hits: number;
  headshots: number;
  avgReaction: number | null;
}

/** The round as a few lines that survive being pasted into any messenger. */
export function reportText(stats: ReportStats, detail: RoundDetail, round: number, screen: string): string {
  const row = (names: readonly string[], values: readonly Tally[]) => names.map((name, i) => `${name}: ${values[i][0]}/${values[i][1]}`).join(', ');
  const headshots = stats.hits ? Math.round((stats.headshots / stats.hits) * 100) : 0;
  const reaction = stats.avgReaction === null ? 'none measured' : `${Math.round(stats.avgReaction)} ms`;
  return [
    `Hold the Angle, round ${round} on this device`,
    `Score ${stats.score}, accuracy ${stats.accuracy}%, headshots ${headshots}%, reaction ${reaction}`,
    `Won by time: ${row(THIRDS, detail.thirds)}`,
    `Won by range: ${row(BANDS.map((b) => b.name), detail.bands)}`,
    `Played with ${detail.input}, ${screen}, ${detail.fps} fps`,
  ].join('\n');
}
