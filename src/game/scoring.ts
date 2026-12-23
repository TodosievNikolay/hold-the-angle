/**
 * Pure scoring rules. No DOM or three.js here, so the unit tests in `tests/` run on plain Node.
 */

/** Points lost when an enemy is left alive long enough to shoot. */
export const SHOT_PENALTY = 50;

/** First hit of a streak is x1.0, each further hit adds 0.1, capped at x2.0. */
export function multiplier(combo: number): number {
  return Math.min(2, 1 + Math.max(0, combo - 1) * 0.1);
}

/**
 * Nobody reacts this fast (athletics uses the same 100 ms limit for false starts), so an earlier hit
 * was aimed before the enemy showed: a prefire.
 */
export const PREFIRE_MS = 100;

/** The reaction time to record for a hit, or null for a prefire, which must not skew the average. */
export function countedReaction(visibleMs: number | null): number | null {
  return visibleMs !== null && visibleMs >= PREFIRE_MS ? visibleMs : null;
}

/**
 * Up to 100 bonus points for hitting within 250 ms of the enemy coming into view, falling to 0 at
 * 750 ms. A prefire earns the full bonus.
 */
export function speedBonus(reactionMs: number | null): number {
  if (reactionMs === null) return 100;
  return Math.round(Math.min(1, Math.max(0, (750 - reactionMs) / 500)) * 100);
}

/** Streak length at which the multiplier reaches its x2.0 cap. */
export const MAX_MULTIPLIER_COMBO = 11;

/** Kills closer together than this (seconds) chain into a multi-kill. */
export const MULTI_KILL_WINDOW = 0.75;

/** Callout for a streak milestone, or null when this streak length is not one. */
export function streakCallout(combo: number): string | null {
  if (combo === MAX_MULTIPLIER_COMBO) return 'Max multiplier ×2.0';
  if (combo === 5 || combo === 15 || (combo >= 20 && combo % 10 === 0)) return `${combo} streak`;
  return null;
}

/** Callout for `kills` chained inside the multi-kill window, or null for a single kill. */
export function multiKillCallout(kills: number): string | null {
  if (kills === 2) return 'Double kill';
  if (kills === 3) return 'Triple kill';
  if (kills === 4) return 'Quad kill';
  if (kills >= 5) return `${kills}-kill chain`;
  return null;
}

/** Points for one kill. `combo` is the streak length including this hit. */
export function hitPoints(head: boolean, reactionMs: number | null, combo: number): number {
  return Math.round(((head ? 150 : 100) + speedBonus(reactionMs)) * multiplier(combo));
}

// Tuned with a simulated player (300 ms reactions, 90% accuracy) scoring ~23,000 and a human-like
// one (450 ms, 25% misses) scoring ~12,000; a typical first-time booth player lands around 5,000–9,000.
export function rankTitle(score: number): string {
  if (score >= 15000) return "Sky's The Limit";
  if (score >= 10000) return 'Clutch Player';
  if (score >= 6000) return 'Sharpshooter';
  if (score >= 2500) return 'Angle Holder';
  return 'Warming Up';
}
