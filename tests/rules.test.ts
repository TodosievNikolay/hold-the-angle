// Run with `npm test` (Node 22.18+ runs TypeScript directly, no build step).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_MULTIPLIER_COMBO, PREFIRE_MS, countedReaction, hitPoints, multiKillCallout, multiplier, rankTitle, speedBonus, streakCallout } from '../src/game/scoring.ts';
import { easeOut, easeOutInverse, visibleAfter } from '../src/game/timing.ts';
import { BANDS, bandResults, bandShare, rangeAdvice, weakestBand, type Duel } from '../src/game/ranges.ts';
import { isBlockedTag } from '../src/game/tagFilter.ts';
import { Quality } from '../src/game/quality.ts';
import { reportText, roundDetail } from '../src/game/report.ts';
import { difficultyAt } from '../src/game/difficulty.ts';
import { FASTEST_MIN_HITS, awardHolders, awardsWon, rankAmong, type ScoreEntry } from '../src/leaderboard.ts';

const DAY = new Date(2026, 11, 20, 12).getTime();
const entry = (id: string, score: number, ts: number, extra: Partial<ScoreEntry> = {}): ScoreEntry => ({
  id,
  name: 'AAA',
  score,
  accuracy: 0,
  avgReaction: null,
  headshots: 0,
  hits: 0,
  ts,
  ...extra,
});

test('round difficulty matches the start, middle and end values', () => {
  assert.deepEqual(difficultyAt(0), {
    maxActive: 1,
    outDuration: 0.3,
    holdDuration: 1.15,
    fakeChance: 0,
    spawnInterval: 1.05,
    spawnJitter: 0.25,
  });
  assert.deepEqual(difficultyAt(0.5), {
    maxActive: 2,
    outDuration: 0.22499999999999998,
    holdDuration: 0.825,
    fakeChance: 0.28,
    spawnInterval: 0.765,
    spawnJitter: 0.25,
  });
  assert.deepEqual(difficultyAt(1), {
    maxActive: 3,
    outDuration: 0.15,
    holdDuration: 0.5,
    fakeChance: 0.28,
    spawnInterval: 0.48,
    spawnJitter: 0.25,
  });
});

test('round difficulty never gets easier as progress increases', () => {
  let previous = difficultyAt(0);
  for (let i = 1; i <= 100; i++) {
    const current = difficultyAt(i / 100);
    assert.ok(current.maxActive >= previous.maxActive);
    assert.ok(current.outDuration <= previous.outDuration);
    assert.ok(current.holdDuration <= previous.holdDuration);
    assert.ok(current.fakeChance >= previous.fakeChance);
    assert.ok(current.spawnInterval <= previous.spawnInterval);
    assert.equal(current.spawnJitter, previous.spawnJitter);
    previous = current;
  }
});

test('streak multiplier starts at x1.0, adds 0.1 per hit and caps at x2.0', () => {
  assert.equal(multiplier(0), 1);
  assert.equal(multiplier(1), 1);
  assert.equal(multiplier(2), 1.1);
  assert.equal(multiplier(11), 2);
  assert.equal(multiplier(50), 2);
});

test('speed bonus is full up to 250 ms, zero from 750 ms, full for a prefire', () => {
  assert.equal(speedBonus(150), 100);
  assert.equal(speedBonus(250), 100);
  assert.equal(speedBonus(500), 50);
  assert.equal(speedBonus(750), 0);
  assert.equal(speedBonus(1500), 0);
  assert.equal(speedBonus(null), 100);
});

test('hit points combine part, speed and streak', () => {
  assert.equal(hitPoints(false, 750, 1), 100);
  assert.equal(hitPoints(true, 104, 1), 250);
  assert.equal(hitPoints(true, null, 11), 500);
  assert.equal(hitPoints(false, 500, 3), 180);
});

test('rank titles follow the score thresholds', () => {
  assert.equal(rankTitle(0), 'Warming Up');
  assert.equal(rankTitle(2500), 'Angle Holder');
  assert.equal(rankTitle(9999), 'Sharpshooter');
  assert.equal(rankTitle(10000), 'Clutch Player');
  assert.equal(rankTitle(15000), "Sky's The Limit");
});

test('offensive tags are refused, including digit look-alikes', () => {
  for (const tag of ['ASS', 'a55', 'F4G', 'KKK', 'KY5']) assert.equal(isBlockedTag(tag), true, tag);
  for (const tag of ['ZED', 'C9X', 'ACE', 'AAA', '???', 'SKY', 'GG1']) assert.equal(isBlockedTag(tag), false, tag);
});

test('placement counts better scores, and earlier equal scores rank ahead', () => {
  const day = DAY;
  const yesterday = day - 24 * 3600 * 1000;
  const all = [entry('a', 9000, day - 1000), entry('b', 5000, day - 900), entry('c', 12000, yesterday)];

  assert.deepEqual(rankAmong(all, 7000, day), { today: 2, allTime: 3 });
  assert.deepEqual(rankAmong(all, 13000, day), { today: 1, allTime: 1 });
  // A tie with an earlier score ranks below it.
  assert.deepEqual(rankAmong(all, 5000, day), { today: 3, allTime: 4 });
  // A saved entry does not count against itself.
  assert.deepEqual(rankAmong(all, 9000, day - 1000, 'a'), { today: 1, allTime: 2 });
});

test('the multiplier cap is reached exactly at the max-multiplier streak', () => {
  assert.equal(multiplier(MAX_MULTIPLIER_COMBO - 1) < 2, true);
  assert.equal(multiplier(MAX_MULTIPLIER_COMBO), 2);
});

test('streak and multi-kill callouts fire only on milestones', () => {
  assert.equal(streakCallout(4), null);
  assert.equal(streakCallout(5), '5 streak');
  assert.equal(streakCallout(MAX_MULTIPLIER_COMBO), 'Max multiplier ×2.0');
  assert.equal(streakCallout(25), null);
  assert.equal(streakCallout(30), '30 streak');
  assert.equal(multiKillCallout(1), null);
  assert.equal(multiKillCallout(2), 'Double kill');
  assert.equal(multiKillCallout(3), 'Triple kill');
  assert.equal(multiKillCallout(6), '6-kill chain');
});

test('fastest-reaction award needs enough kills and ties go to the earlier round', () => {
  const quickButFew = entry('few', 1000, DAY, { avgReaction: 150, hits: FASTEST_MIN_HITS - 1 });
  const first = entry('first', 5000, DAY + 1, { avgReaction: 320, hits: 30 });
  const tie = entry('tie', 6000, DAY + 2, { avgReaction: 320, hits: 40 });
  assert.equal(awardHolders([tie, quickButFew, first]).fastest?.id, 'first');
  assert.deepEqual(awardsWon([first], { avgReaction: 300, hits: 20, headshots: 0 }), ['fastest']);
  assert.deepEqual(awardsWon([first], { avgReaction: 320, hits: 20, headshots: 0 }), []);
  assert.deepEqual(awardsWon([first], { avgReaction: 100, hits: 3, headshots: 0 }), []);
});

test('most-headshots award needs at least one headshot and a strict improvement', () => {
  const holder = entry('h', 5000, DAY, { headshots: 12 });
  assert.equal(awardHolders([]).headshots, null);
  assert.equal(awardHolders([entry('none', 1, DAY)]).headshots, null);
  assert.deepEqual(awardsWon([holder], { avgReaction: null, hits: 20, headshots: 12 }), []);
  assert.deepEqual(awardsWon([holder], { avgReaction: null, hits: 20, headshots: 13 }), ['headshots']);
  assert.deepEqual(awardsWon([], { avgReaction: 250, hits: 20, headshots: 1 }), ['fastest', 'headshots']);
});

test('hits sooner than a human can react are prefires and stay out of the average', () => {
  assert.equal(countedReaction(null), null);
  assert.equal(countedReaction(PREFIRE_MS - 1), null);
  assert.equal(countedReaction(PREFIRE_MS), PREFIRE_MS);
  assert.equal(countedReaction(320), 320);
});

test('an enemy becomes visible when its eased path reaches the visible part', () => {
  for (const p of [0, 0.2, 0.5, 0.9, 1]) assert.ok(Math.abs(easeOut(easeOutInverse(p)) - p) < 1e-9);
  assert.equal(visibleAfter(0.3, 0), 0);
  // Half the path is covered after only ~21% of an ease-out, not after half the time.
  assert.ok(Math.abs(visibleAfter(0.3, 0.5)! - 0.0619) < 1e-3);
  // A fake peek that stops short of the visible part never shows the enemy.
  assert.equal(visibleAfter(0.09, 0.5, 0.4), null);
  assert.ok(visibleAfter(0.09, 0.3, 0.6)! > 0);
});

test('duels split into range bands and pro shares add up', () => {
  const histogram = { binSize: 2.5, counts: [0, 0, 0, 0, 0, 4, 3, 0, 0, 1, 2] };
  assert.deepEqual(BANDS.map((b) => bandShare(histogram, b)), [0.4, 0.4, 0.2]);
  const duels: Duel[] = [{ distance: 14.99, won: true }, { distance: 15, won: false }, { distance: 25, won: true }];
  assert.deepEqual(bandResults(duels, () => 0).map((r) => [r.won, r.total]), [[1, 1], [0, 1], [1, 1]]);
});

test('range advice names the weakest band only when there is enough evidence', () => {
  const duels = (distance: number, won: number, total: number): Duel[] =>
    Array.from({ length: total }, (_, i) => ({ distance, won: i < won }));
  const results = (...d: Duel[][]) => bandResults(d.flat(), (b) => (b.name === 'Close' ? 0.4 : 0.3));
  const weakMid = results(duels(12, 18, 20), duels(20, 9, 15), duels(30, 0, 4));
  assert.equal(weakestBand(weakMid)?.band.name, 'Mid'); // four long duels are too few to judge
  assert.equal(rangeAdvice(weakMid), 'Work on mid range: you won 9 of 15. 30% of pro opening duels happen at 15–25 m.');
  assert.equal(rangeAdvice(results(duels(12, 20, 20), duels(20, 10, 10), duels(30, 5, 5))), 'You held the angle at every range.');
  // 86% against 86% is noise, not a weakness, and a single judged band has nothing to trail.
  assert.equal(rangeAdvice(results(duels(12, 18, 21), duels(20, 25, 29), duels(30, 12, 12))), 'No range stood out as weak: you won 55 of 62 duels.');
  assert.equal(rangeAdvice(results(duels(12, 10, 20))), 'No range stood out as weak: you won 10 of 20 duels.');
  assert.equal(rangeAdvice(results(duels(12, 1, 4))), null);
  // Equal win rates: point at the range where pros fight more.
  assert.equal(weakestBand(results(duels(20, 5, 10), duels(12, 5, 10), duels(30, 9, 10)))?.band.name, 'Close');
});

/** Runs `seconds` of frames, each taking as long as `cost` says, and returns the scales tried. */
const play = (q: Quality, clock: { t: number }, seconds: number, cost: (scale: number) => number, floor = 0.4, title = false): number[] => {
  const tried: number[] = [];
  for (const end = clock.t + seconds * 1000; clock.t < end; ) {
    clock.t += Math.max(1000 / 60, cost(q.scale));
    if (q.frame(clock.t, floor, title)) tried.push(q.scale);
  }
  return tried;
};

test('a slow graphics card gets a smaller picture, a fast one keeps full resolution', () => {
  const fast = new Quality();
  assert.deepEqual(play(fast, { t: 0 }, 60, () => 10), []);

  // 23 ms a frame at full size, as measured on built-in graphics at 1440p: one cut has to be enough.
  const slow = new Quality();
  const tried = play(slow, { t: 0 }, 60, (s) => 23 * s * s);
  assert.equal(tried.length, 1);
  assert.ok(23 * slow.scale ** 2 < 1000 / 60, `still slow at ${slow.scale}`);

  // Hopeless hardware stops at the floor instead of shrinking for ever.
  const hopeless = new Quality();
  play(hopeless, { t: 0 }, 60, (s) => 400 * s * s, 0.5);
  assert.equal(hopeless.scale, 0.5);
});

test('resolution comes back when a smaller picture did not help, and gets another try on the title screen', () => {
  const capped = new Quality();
  assert.equal(play(capped, { t: 0 }, 60, () => 1000 / 30).length, 2); // down once, then back up for good
  assert.equal(capped.scale, 1);

  // The PC was busy for a while, then recovered. A round in progress is left alone.
  const q = new Quality();
  const clock = { t: 0 };
  play(q, clock, 20, (s) => 25 * s * s);
  assert.ok(q.scale < 1);
  play(q, clock, 6 * 60, () => 10);
  assert.ok(q.scale < 1);
  play(q, clock, 5, () => 10, 0.4, true);
  assert.equal(q.scale, 1);
});

test('a hidden tab is not mistaken for a slow graphics card', () => {
  const q = new Quality();
  const clock = { t: 0 };
  for (let i = 0; i < 20; i++) {
    clock.t += 60_000;
    assert.equal(q.frame(clock.t, 0.4, false), false);
    assert.deepEqual(play(q, clock, 1, () => 10), []);
  }
});

test('a round report splits duels by time and range, and stays readable as plain text', () => {
  const at = (seconds: number, distance: number, won: boolean) => ({ at: seconds, distance, won });
  const duels = [at(0, 10, true), at(19.9, 20, false), at(20, 14, true), at(45, 30, true), at(60, 12, false)];
  const detail = roundDetail(duels, 60, 'touch', 59.7);
  assert.deepEqual(detail.thirds, [[1, 2], [1, 1], [1, 2]]); // a duel decided on the last frame still counts
  assert.deepEqual(detail.bands, [[2, 3], [0, 1], [1, 1]]);
  const stats = { score: 1234, accuracy: 60, hits: 4, headshots: 1, avgReaction: 411.6 };
  assert.equal(
    reportText(stats, detail, 2, '390×844'),
    [
      'Hold the Angle, round 2 on this device',
      'Score 1234, accuracy 60%, headshots 25%, reaction 412 ms',
      'Won by time: 0–20 s: 1/2, 20–40 s: 1/1, 40–60 s: 1/2',
      'Won by range: Close: 2/3, Mid: 0/1, Long: 1/1',
      'Played with touch, 390×844, 60 fps',
    ].join('\n'),
  );
});
