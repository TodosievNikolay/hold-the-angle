/**
 * Offline leaderboard: scores live in localStorage, and every open window of the game
 * (the play screen and the second-monitor board) stays in sync through BroadcastChannel.
 * No network is needed, so the booth keeps working without Wi-Fi.
 */

/** Enemies beaten, out of all that were killed or got a shot off. */
export type Tally = [won: number, met: number];

/** How a round went over time and by distance, for tuning the difficulty. */
export interface RoundDetail {
  /** First, middle and last third of the round. */
  thirds: Tally[];
  /** Close, mid and long range. */
  bands: Tally[];
  input: 'mouse' | 'touch';
  fps: number;
}

export interface ScoreEntry {
  id: string;
  name: string;
  score: number;
  /** 0–100 */
  accuracy: number;
  /** average reaction in ms, null when no measured hits */
  avgReaction: number | null;
  headshots: number;
  hits: number;
  ts: number;
  /** Missing on scores saved before this was recorded. */
  detail?: RoundDetail;
}

export interface Placement {
  today: number;
  allTime: number;
}

export type LiveState = 'idle' | 'playing' | 'results';

export type BoardMessage =
  | { type: 'live'; state: LiveState; score: number; timeLeft: number }
  | { type: 'scores'; highlightId?: string };

const STORAGE_KEY = 'hold-the-angle.scores.v1';

// Created on first use, so the pure helpers below can also be imported by the Node unit tests.
let channel: BroadcastChannel | null | undefined;
function getChannel(): BroadcastChannel | null {
  if (channel === undefined) channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hold-the-angle');
  return channel;
}

/** Used only when the browser refuses to store scores, so a round can still be saved and ranked. */
let unsaved: ScoreEntry[] | null = null;

export function loadScores(): ScoreEntry[] {
  if (unsaved) return [...unsaved];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as ScoreEntry[]) : [];
  } catch {
    return [];
  }
}

function storeScores(entries: ScoreEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    unsaved = null;
  } catch (error) {
    console.warn('Scores cannot be stored; keeping them until this window closes.', error);
    unsaved = entries;
  }
}

const dayKey = (ts: number): string => new Date(ts).toDateString();
const isToday = (e: ScoreEntry): boolean => dayKey(e.ts) === dayKey(Date.now());

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function saveScore(data: Omit<ScoreEntry, 'id' | 'ts'>): ScoreEntry {
  const entry: ScoreEntry = { ...data, id: newId(), ts: Date.now() };
  storeScores([...loadScores(), entry]);
  broadcast({ type: 'scores', highlightId: entry.id });
  return entry;
}

/** Leaderboard order: higher score first; on a tie, whoever got there first. */
const byScore = (a: ScoreEntry, b: ScoreEntry) => b.score - a.score || a.ts - b.ts;

export function topEntries(scope: 'today' | 'all', limit = 10): ScoreEntry[] {
  return loadScores()
    .filter((e) => scope === 'all' || isToday(e))
    .sort(byScore)
    .slice(0, limit);
}

/** Where a score set at `ts` lands among `entries`, in the same order as the leaderboard. */
export function rankAmong(entries: ScoreEntry[], score: number, ts: number, excludeId?: string): Placement {
  const day = dayKey(ts);
  const ahead = entries.filter((e) => e.id !== excludeId && (e.score > score || (e.score === score && e.ts <= ts)));
  return { today: 1 + ahead.filter((e) => dayKey(e.ts) === day).length, allTime: 1 + ahead.length };
}

export function placement(entry: ScoreEntry): Placement {
  return rankAmong(loadScores(), entry.score, entry.ts, entry.id);
}

/** Where a score that has not been saved yet would land. */
export function previewPlacement(score: number): Placement {
  return rankAmong(loadScores(), score, Date.now());
}

// ---------------------------------------------------------------- awards

/**
 * Side awards give players who won't top the score table another way onto the board.
 * Ties go to whoever set the mark first.
 */
export type AwardId = 'fastest' | 'headshots';

export const AWARD_LABELS: Record<AwardId, string> = {
  fastest: 'Fastest reaction today',
  headshots: 'Most headshots today',
};

/** The fastest-reaction award needs this many kills, so one lucky flick can't take it. */
export const FASTEST_MIN_HITS = 15;

export type AwardStats = Pick<ScoreEntry, 'avgReaction' | 'hits' | 'headshots'>;

export interface AwardHolders {
  fastest: ScoreEntry | null;
  headshots: ScoreEntry | null;
}

const reactionFor = (s: AwardStats): number | null =>
  s.avgReaction !== null && s.hits >= FASTEST_MIN_HITS ? s.avgReaction : null;

const beatsFastest = (s: AwardStats, holder: ScoreEntry | null): boolean => {
  const r = reactionFor(s);
  const best = holder ? reactionFor(holder) : null;
  return r !== null && (best === null || r < best);
};

const beatsHeadshots = (s: AwardStats, holder: ScoreEntry | null): boolean =>
  s.headshots > 0 && (holder === null || s.headshots > holder.headshots);

export function awardHolders(entries: ScoreEntry[]): AwardHolders {
  const holders: AwardHolders = { fastest: null, headshots: null };
  for (const e of [...entries].sort((a, b) => a.ts - b.ts)) {
    if (beatsFastest(e, holders.fastest)) holders.fastest = e;
    if (beatsHeadshots(e, holders.headshots)) holders.headshots = e;
  }
  return holders;
}

/** The awards a round would take from the current holders among `entries`. */
export function awardsWon(entries: ScoreEntry[], stats: AwardStats): AwardId[] {
  const holders = awardHolders(entries);
  const won: AwardId[] = [];
  if (beatsFastest(stats, holders.fastest)) won.push('fastest');
  if (beatsHeadshots(stats, holders.headshots)) won.push('headshots');
  return won;
}

export const todayAwardHolders = (): AwardHolders => awardHolders(loadScores().filter(isToday));

/** Awards a round that has not been saved yet would take today. */
export const previewAwards = (stats: AwardStats): AwardId[] => awardsWon(loadScores().filter(isToday), stats);

// ---------------------------------------------------------------- staff

export interface ScoreSummary {
  today: number;
  allTime: number;
  best: ScoreEntry | null;
}

export function scoreSummary(): ScoreSummary {
  const all = loadScores();
  const today = all.filter(isToday);
  return { today: today.length, allTime: all.length, best: today.sort(byScore)[0] ?? null };
}

/** Deletes today's scores or all of them. Returns how many were removed. */
export function clearScores(scope: 'today' | 'all'): number {
  const all = loadScores();
  const keep = scope === 'all' ? [] : all.filter((e) => !isToday(e));
  storeScores(keep);
  broadcast({ type: 'scores' });
  return all.length - keep.length;
}

/** Every saved score as CSV, best first, for staff to take home after the event. */
const DETAIL_COLUMNS = [
  ...['0_20s', '20_40s', '40_60s', 'close', 'mid', 'long'].flatMap((part) => [`won_${part}`, `met_${part}`]),
  'input',
  'fps',
];
const detailCells = (d: RoundDetail | undefined): (string | number)[] =>
  d ? [...d.thirds.flat(), ...d.bands.flat(), d.input, d.fps] : DETAIL_COLUMNS.map(() => '');

export function scoresCsv(): string {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const rows = loadScores()
    .sort(byScore)
    .map((e, i) =>
      ([i + 1, e.name, e.score, e.accuracy, e.avgReaction === null ? '' : Math.round(e.avgReaction), e.hits, e.headshots, new Date(e.ts).toISOString()] as (string | number)[])
        .concat(detailCells(e.detail))
        .map(cell)
        .join(','),
    );
  return [`rank,tag,score,accuracy_pct,avg_reaction_ms,hits,headshots,time,${DETAIL_COLUMNS.join(',')}`, ...rows].join('\n');
}

export function broadcast(message: BoardMessage): void {
  getChannel()?.postMessage(message);
}

export function onBoardMessage(callback: (message: BoardMessage) => void): void {
  getChannel()?.addEventListener('message', (e: MessageEvent<BoardMessage>) => callback(e.data));
  // Fallback for browsers without BroadcastChannel: the storage event fires in other windows.
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) callback({ type: 'scores' });
  });
}
