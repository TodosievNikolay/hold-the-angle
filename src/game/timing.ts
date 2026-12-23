/**
 * When does an enemy stepping out of cover actually become visible? Reaction times are measured
 * from that moment, so it has to be right. Pure maths, unit-tested in `tests/`.
 */

export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);

/** The time fraction at which `easeOut` reaches `progress`. */
export const easeOutInverse = (progress: number): number => 1 - Math.cbrt(1 - Math.min(1, Math.max(0, progress)));

/**
 * Seconds into an eased move until the enemy is first visible, or null if it never gets that far.
 * Both fractions are measured along the same hidden → fully exposed path.
 *
 * @param duration length of the move in seconds
 * @param visibleFrom fraction of the path where the first bit of the enemy shows
 * @param moveTo fraction of the path where this move ends (1 = fully exposed, less for a fake peek)
 */
export function visibleAfter(duration: number, visibleFrom: number, moveTo = 1): number | null {
  if (moveTo <= 0 || visibleFrom > moveTo) return null;
  return duration * easeOutInverse(visibleFrom / moveTo);
}
