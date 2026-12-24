export interface RoundDifficulty {
  maxActive: number;
  outDuration: number;
  holdDuration: number;
  fakeChance: number;
  spawnInterval: number;
  spawnJitter: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Values that shape the round at a progress fraction from 0 to 1. */
export function difficultyAt(progress: number): RoundDifficulty {
  const d = Math.min(1, Math.max(0, progress));

  return {
    maxActive: d < 0.2 ? 1 : d < 0.55 ? 2 : 3,
    outDuration: lerp(0.3, 0.15, d),
    holdDuration: lerp(1.15, 0.5, d),
    fakeChance: d > 0.15 ? 0.28 : 0,
    spawnInterval: lerp(1.05, 0.48, d),
    spawnJitter: 0.25,
  };
}