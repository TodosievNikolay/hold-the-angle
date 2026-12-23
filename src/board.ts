import { FASTEST_MIN_HITS, onBoardMessage, todayAwardHolders, topEntries, type BoardMessage, type ScoreEntry } from './leaderboard';
import { escapeHtml, fmt } from './format';
import { PRO_FACTS } from './game/proModel';

/** Seconds without a live update before the "now playing" panel falls back to idle. */
const LIVE_TIMEOUT_MS = 6000;
const HIGHLIGHT_MS = 10_000;

const TEMPLATE = /* html */ `
  <div class="board">
    <header class="board-head">
      <span>Sky's The Limit booth challenge</span>
      <h1 class="spoken">Hold the Angle</h1>
      <span data-ref="date"></span>
    </header>
    <main class="board-main">
      <section>
        <h2>Today's top 10</h2>
        <ol class="board-list" data-ref="today"></ol>
      </section>
      <aside class="board-side">
        <div class="live" data-ref="live">
          <div class="live-label" data-ref="liveLabel"></div>
          <div class="live-score" data-ref="liveScore"></div>
          <div class="live-sub" data-ref="liveSub"></div>
        </div>
        <section>
          <h2>Today's awards</h2>
          <div class="awards">
            <div class="award" data-ref="awardFastest"></div>
            <div class="award" data-ref="awardHeads"></div>
          </div>
        </section>
        <section>
          <h2>All-time best</h2>
          <ol class="board-list compact" data-ref="all"></ol>
        </section>
      </aside>
    </main>
    <footer class="board-foot">Sixty seconds. Shoot what peeks. Beat the top score.<span data-ref="dataFoot"></span></footer>
  </div>
`;

/** Second-monitor leaderboard. Open `?board` in another window (press B in the game). */
export function startBoard(): void {
  document.body.classList.add('board-mode');
  const app = document.getElementById('app');
  if (!app) throw new Error('#app not found');
  app.innerHTML = TEMPLATE;
  const ref = (name: string) => {
    const el = app.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`Missing board element: ${name}`);
    return el;
  };

  let highlightId: string | undefined;
  let highlightUntil = 0;
  let lastLive = 0;

  const row = (e: ScoreEntry, i: number) => {
    const isNew = e.id === highlightId && Date.now() < highlightUntil;
    const reaction = e.avgReaction === null ? '' : ` · ${Math.round(e.avgReaction)} ms`;
    return `<li class="${isNew ? 'new' : ''}"><span class="pos">${i + 1}</span><span class="name">${escapeHtml(e.name)}</span><span class="meta">${e.accuracy}% acc${reaction}</span><span class="pts">${fmt(e.score)}</span></li>`;
  };

  const award = (title: string, holder: ScoreEntry | null, value: (e: ScoreEntry) => string, empty: string) => {
    const isNew = holder !== null && holder.id === highlightId && Date.now() < highlightUntil;
    return `<span class="award-title">${title}</span>${
      holder
        ? `<span class="award-name ${isNew ? 'new' : ''}">${escapeHtml(holder.name)}</span><span class="award-value">${value(holder)}</span>`
        : `<span class="award-empty">${empty}</span>`
    }`;
  };

  const render = () => {
    const holders = todayAwardHolders();
    ref('awardFastest').innerHTML = award(
      'Fastest reaction',
      holders.fastest,
      (e) => `${Math.round(e.avgReaction ?? 0)} ms avg`,
      `Open · needs ${FASTEST_MIN_HITS}+ kills`,
    );
    ref('awardHeads').innerHTML = award('Most headshots', holders.headshots, (e) => `${e.headshots} heads`, 'Open · land a headshot');
    const today = topEntries('today', 10);
    const all = topEntries('all', 5);
    ref('today').innerHTML = today.length ? today.map(row).join('') : `<li class="empty">No scores yet today. Be the first!</li>`;
    ref('all').innerHTML = all.length ? all.map(row).join('') : `<li class="empty">—</li>`;
    ref('date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  };

  const setLive = (m: Extract<BoardMessage, { type: 'live' }> | null) => {
    const live = ref('live');
    const state = m?.state ?? 'idle';
    live.className = `live ${state}`;
    if (!m || state === 'idle') {
      ref('liveLabel').textContent = 'Up next';
      ref('liveScore').textContent = 'You?';
      ref('liveSub').textContent = 'Grab the mouse and hold the angle';
    } else if (state === 'playing') {
      ref('liveLabel').textContent = 'Now playing';
      ref('liveScore').textContent = fmt(m.score);
      ref('liveSub').textContent = `${Math.ceil(m.timeLeft)}s left`;
    } else {
      ref('liveLabel').textContent = 'Final score';
      ref('liveScore').textContent = fmt(m.score);
      ref('liveSub').textContent = 'Entering tag…';
    }
  };

  onBoardMessage((m) => {
    if (m.type === 'scores') {
      if (m.highlightId) {
        highlightId = m.highlightId;
        highlightUntil = Date.now() + HIGHLIGHT_MS;
        window.setTimeout(render, HIGHLIGHT_MS + 50);
      }
      render();
    } else {
      lastLive = Date.now();
      setLive(m);
    }
  });

  window.setInterval(() => {
    if (Date.now() - lastLive > LIVE_TIMEOUT_MS) setLive(null);
  }, 2000);
  window.setInterval(render, 60_000); // picks up the date change at midnight

  ref('dataFoot').textContent = ` Enemy timing comes from ${fmt(PRO_FACTS.kills)} pro kills. Match data provided by GRID.`;
  render();
  setLive(null);

  // The scores are up first; the picture behind them follows a moment later.
  void import('./game/backdrop').then(({ photographRoof }) => {
    const board = app.querySelector<HTMLElement>('.board');
    board?.style.setProperty('--roof', `url(${photographRoof()})`);
    board?.classList.add('pictured');
  });
}
