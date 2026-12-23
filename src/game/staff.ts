import { clearScores, scoreSummary, scoresCsv } from '../leaderboard';
import { escapeHtml, fmt } from '../format';

type Action = 'sound' | 'export' | 'clear-today' | 'clear-all' | 'close';

/** A destructive button needs a second click within this window. */
const CONFIRM_MS = 4000;
/** A menu left open (say, by a curious visitor) closes itself. */
const AUTO_CLOSE_MS = 30_000;

export interface StaffHooks {
  isMuted(): boolean;
  /** Current frame rate, so staff can tell whether the booth PC keeps up. */
  fps(): number;
  /** The size the scene is drawn at when it's below full resolution, else null. */
  drawnSize(): string | null;
  setMuted(muted: boolean): void;
  /** Scores were deleted: refresh anything that shows them. */
  onScoresChanged(): void;
}

const TEMPLATE = /* html */ `
  <div class="panel staff" role="dialog" aria-label="Staff menu">
    <div class="kicker">Staff menu</div>
    <div class="staff-stats" data-ref="stats"></div>
    <div class="staff-actions">
      <button class="btn ghost" data-act="sound"></button>
      <button class="btn ghost" data-act="export">Export scores (CSV)</button>
      <button class="btn danger" data-act="clear-today"></button>
      <button class="btn danger" data-act="clear-all"></button>
    </div>
    <div class="staff-status" data-ref="status"></div>
    <button class="btn primary" data-act="close">Close</button>
    <div class="staff-perf" data-ref="perf"></div>
    <div class="staff-keys">F fullscreen · B leaderboard window · M sound · Esc abort a round · Shift+S this menu</div>
  </div>
`;

/** Hidden booth menu, opened with Shift+S on the attract screen. */
export class StaffPanel {
  open = false;

  private readonly hooks: StaffHooks;
  private readonly layer: HTMLElement;
  private armed: Action | null = null;
  private armTimer: number | undefined;
  private closeTimer: number | undefined;
  private perfTimer: number | undefined;

  constructor(container: HTMLElement, hooks: StaffHooks) {
    this.hooks = hooks;
    this.layer = document.createElement('div');
    this.layer.className = 'staff-layer';
    this.layer.innerHTML = TEMPLATE;
    container.appendChild(this.layer);

    this.layer.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === this.layer) {
        this.hide(); // click on the backdrop
        return;
      }
      const button = target.closest<HTMLElement>('[data-act]');
      if (button) this.act(button.dataset.act as Action);
    });
    this.layer.addEventListener('pointermove', () => this.keepOpen());
  }

  show(): void {
    this.open = true;
    this.armed = null;
    this.ref('status').textContent = '';
    this.render();
    this.layer.classList.add('active');
    document.body.classList.remove('aiming');
    this.keepOpen();
    this.renderPerf();
    window.clearInterval(this.perfTimer);
    this.perfTimer = window.setInterval(() => this.renderPerf(), 500);
  }

  hide(): void {
    this.open = false;
    this.armed = null;
    this.layer.classList.remove('active');
    window.clearTimeout(this.armTimer);
    window.clearTimeout(this.closeTimer);
    window.clearInterval(this.perfTimer);
  }

  /** Keys while the menu is open. Returns true when the key was used. */
  onKey(e: KeyboardEvent): boolean {
    this.keepOpen();
    if (e.code === 'Escape' || (e.code === 'KeyS' && e.shiftKey)) {
      this.hide();
      return true;
    }
    if (e.code === 'KeyM') {
      this.act('sound');
      return true;
    }
    return false;
  }

  /** Re-render after something outside the menu changed (for example, M pressed in game). */
  refresh(): void {
    if (this.open) this.render();
  }

  private act(action: Action): void {
    this.keepOpen();
    switch (action) {
      case 'close':
        this.hide();
        return;
      case 'sound':
        this.hooks.setMuted(!this.hooks.isMuted());
        break;
      case 'export':
        this.download();
        this.ref('status').textContent = 'Scores downloaded as CSV.';
        break;
      case 'clear-today':
      case 'clear-all': {
        if (this.armed !== action) {
          this.arm(action);
          return;
        }
        const removed = clearScores(action === 'clear-all' ? 'all' : 'today');
        this.armed = null;
        this.ref('status').textContent = `Deleted ${removed} score${removed === 1 ? '' : 's'}.`;
        this.hooks.onScoresChanged();
        break;
      }
    }
    this.render();
  }

  private arm(action: Action): void {
    this.armed = action;
    window.clearTimeout(this.armTimer);
    this.armTimer = window.setTimeout(() => {
      this.armed = null;
      this.render();
    }, CONFIRM_MS);
    this.render();
  }

  private render(): void {
    const s = scoreSummary();
    this.ref('stats').innerHTML = [
      [String(s.today), 'rounds today'],
      [String(s.allTime), 'rounds all-time'],
      [s.best ? fmt(s.best.score) : '—', s.best ? `best today · ${escapeHtml(s.best.name)}` : 'best today'],
    ]
      .map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`)
      .join('');

    this.button('sound').textContent = this.hooks.isMuted() ? 'Sound: off' : 'Sound: on';
    this.danger('clear-today', s.today, `Clear today (${s.today})`);
    this.danger('clear-all', s.allTime, `Clear all scores (${s.allTime})`);
  }

  private renderPerf(): void {
    const fps = Math.round(this.hooks.fps());
    const ok = fps >= 55;
    const drawn = this.hooks.drawnSize();
    this.ref('perf').innerHTML =
      `<b class="${ok ? 'ok' : 'slow'}">${fps} fps</b> · ${window.innerWidth}×${window.innerHeight} at ${window.devicePixelRatio}x` +
      (drawn ? ` · scene drawn at ${drawn} to stay smooth` : '') +
      (ok ? '' : ' · close other apps or lower the screen resolution');
  }

  private danger(action: Action, count: number, label: string): void {
    const b = this.button(action) as HTMLButtonElement;
    const armed = this.armed === action;
    b.disabled = count === 0;
    b.classList.toggle('armed', armed);
    b.textContent = armed ? `Click again to delete ${count}` : label;
  }

  private download(): void {
    const url = URL.createObjectURL(new Blob([scoresCsv()], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `hold-the-angle-scores-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private keepOpen(): void {
    window.clearTimeout(this.closeTimer);
    if (this.open) this.closeTimer = window.setTimeout(() => this.hide(), AUTO_CLOSE_MS);
  }

  private ref(name: string): HTMLElement {
    const el = this.layer.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`Missing staff element: ${name}`);
    return el;
  }

  private button(action: Action): HTMLElement {
    const el = this.layer.querySelector<HTMLElement>(`[data-act="${action}"]`);
    if (!el) throw new Error(`Missing staff button: ${action}`);
    return el;
  }
}
