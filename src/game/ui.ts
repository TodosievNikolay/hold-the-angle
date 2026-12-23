import { AWARD_LABELS, type AwardId, type Placement, type ScoreEntry } from '../leaderboard';
import { escapeHtml, fmt } from '../format';
import { PRO_FACTS } from './proModel';
import { duelMapHtml, type PlacedDuel } from './duelMap';
import { rangeAdvice, type BandResult } from './ranges';
import { rankTitle } from './scoring';
import { isBlockedTag } from './tagFilter';

export interface RoundStats {
  score: number;
  hits: number;
  shots: number;
  headshots: number;
  avgReaction: number | null;
  bestReaction: number | null;
  bestCombo: number;
  /** Enemies killed before they fired. */
  duelsWon: number;
  /** Every enemy that was killed or got a shot off. */
  duels: number;
  /** The same duels split by distance. */
  ranges: BandResult[];
  /** The same duels again, with where each one happened. */
  map: PlacedDuel[];
  /** The round as text to copy and send, or null when nobody asked for it. */
  report: string | null;
}

/** What the round would earn, shown before the player types a tag. */
export interface ResultPreview {
  place: Placement;
  awards: AwardId[];
}

export interface ResultsHandlers {
  save(name: string): Placement;
  playAgain(): void;
  idle(): void;
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** Results screen with no input: save the score anyway so the booth line keeps moving. */
const UNSAVED_IDLE_MS = 20_000;
/** After saving: go back to the attract screen. */
const SAVED_IDLE_MS = 12_000;
/** The same, when there's a report to copy first. */
const REPORT_IDLE_MS = 45_000;
/** On a phone or a touch screen there's nothing to click. */
const PRESS = window.matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';

const TEMPLATE = /* html */ `
  <div class="vignette" data-ref="vignette"></div>
  <div class="popups" data-ref="popups"></div>
  <div class="callout" data-ref="callout"></div>
  <div class="crosshair" data-ref="crosshair">
    <i class="dot"></i><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="x1"></i><i class="x2"></i>
  </div>

  <div class="hud" data-ref="hud">
    <div class="hud-timer">
      <div class="hud-value" data-ref="timer">60.0</div>
      <div class="timer-bar"><i data-ref="timerBar"></i></div>
    </div>
    <div class="hud-score">
      <div class="hud-value" data-ref="score">0</div>
      <div class="hud-combo" data-ref="comboLine"><b data-ref="mult">×1.0</b> <span data-ref="combo">0</span> in a row</div>
    </div>
  </div>

  <section class="screen title-screen" data-ref="title">
    <div class="title-main">
      <h1 class="spoken">Hold the Angle</h1>
      <p class="tagline">Sixty seconds on the roof. Shoot what peeks. When a visor turns <em>red</em>, it's about to shoot you.</p>
      <div class="cta">${PRESS} to start</div>
    </div>
    <div class="title-side">
      <div class="mini-board" data-ref="miniBoard"></div>
      <p class="data-note" data-ref="dataNote"></p>
    </div>
    <div class="staff-hint">F fullscreen · B leaderboard window · M sound<span class="sound-off" data-ref="soundOff">Sound off</span></div>
  </section>

  <section class="screen countdown-screen" data-ref="countdown">
    <div class="count" data-ref="count">3</div>
    <div class="count-hint">Hold the angle. ${PRESS} enemies the moment they peek.</div>
  </section>

  <section class="screen results-screen" data-ref="results">
    <div class="panel results-card" data-ref="card">
      <div class="results-score" data-ref="rScore">0</div>
      <div class="results-rank" data-ref="rRank"></div>
      <div class="stats" data-ref="rStats"></div>
      <div class="duel-map" data-ref="duelMap"></div>
      <p class="pro-fact" data-ref="proFact"></p>
      <div class="earned">
        <div class="preview-rank" data-ref="previewRank"></div>
        <div class="award-chips" data-ref="awardChips"></div>
      </div>
      <div class="name-entry" data-ref="nameEntry">
        <div class="name-label" data-ref="nameLabel">Enter your tag</div>
        <div class="slots" data-ref="slots"></div>
        <button class="btn primary" data-ref="saveBtn">Save score</button>
      </div>
      <div class="saved" data-ref="saved">
        <div class="saved-rank" data-ref="savedRank"></div>
        <button class="btn primary" data-ref="againBtn">Next player</button>
        <button class="btn ghost" data-ref="reportBtn">Copy round report</button>
        <div class="auto-return" data-ref="autoReturn"></div>
      </div>
    </div>
  </section>
`;

type ScreenName = 'title' | 'countdown' | 'results';

/** All DOM overlays: HUD, crosshair, popups, and the title / countdown / results screens. */
export class Ui {
  onStart: () => void = () => {};

  private readonly refs = new Map<string, HTMLElement>();
  private readonly slots = [0, 0, 0];
  private slotIndex = 0;
  private nameTouched = false;
  private saved = true;
  private resultsOpen = false;
  private handlers: ResultsHandlers | null = null;
  private report: string | null = null;
  private lastActivity = performance.now();
  private idleTimer: number | undefined;
  private scoreAnim = 0;
  private scoreFallback: number | undefined;

  constructor(container: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'ui';
    root.innerHTML = TEMPLATE;
    container.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-ref]').forEach((el) => this.refs.set(el.dataset.ref ?? '', el));

    this.el('title').addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.onStart();
    });
    this.el('saveBtn').addEventListener('click', () => this.save(false));
    this.el('againBtn').addEventListener('click', () => this.playAgain());
    this.el('reportBtn').addEventListener('click', () => void this.copyReport());
    this.buildSlots();

    this.el('dataNote').textContent =
      `Enemies peek at the distances where pros open rounds and fire on real pro duel timing, ` +
      `from ${fmt(PRO_FACTS.kills)} kills in ${PRO_FACTS.series} pro VALORANT matches. Match data provided by GRID.`;

    window.addEventListener('keydown', (e) => this.onKey(e));
    const touch = () => {
      this.lastActivity = performance.now();
    };
    window.addEventListener('pointermove', touch);
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
  }

  showTitle(top: ScoreEntry[]): void {
    this.closeResults();
    this.showScreen('title');
    this.el('hud').classList.remove('active');
    this.setCrosshairVisible(false);
    this.el('miniBoard').innerHTML = top.length
      ? `<div class="mini-title">Today's best</div><ol>${top
          .map((e) => `<li><span>${escapeHtml(e.name)}</span><b>${fmt(e.score)}</b></li>`)
          .join('')}</ol>`
      : `<div class="mini-title">No scores yet today</div>`;
  }

  showCountdown(roundSeconds: number): void {
    this.closeResults();
    this.showScreen('countdown');
    this.setHud(roundSeconds, roundSeconds, 0, 0, 1);
    this.el('hud').classList.add('active');
    this.setCrosshairVisible(true);
  }

  setCountdown(text: string): void {
    const c = this.el('count');
    c.textContent = text;
    restartAnimation(c, 'tick');
  }

  showPlaying(): void {
    this.showScreen(null);
    this.el('hud').classList.add('active');
    this.setCrosshairVisible(true);
    this.popup(window.innerWidth / 2, window.innerHeight / 2, '<b>GO!</b>', 'go');
  }

  setHud(timeLeft: number, roundSeconds: number, score: number, combo: number, mult: number): void {
    const timer = this.el('timer');
    timer.textContent = timeLeft.toFixed(1);
    timer.classList.toggle('low', timeLeft <= 10);
    this.el('timerBar').style.transform = `scaleX(${Math.max(0, timeLeft / roundSeconds)})`;
    const scoreEl = this.el('score');
    const shown = fmt(score);
    if (scoreEl.textContent !== shown) {
      if (score > 0) restartAnimation(scoreEl, 'up');
      scoreEl.textContent = shown;
    }
    this.el('comboLine').classList.toggle('on', combo > 1);
    if (combo > 1) {
      this.el('combo').textContent = String(combo);
      this.el('mult').textContent = `×${mult.toFixed(1)}`;
    }
  }

  setCrosshair(x: number, y: number): void {
    this.el('crosshair').style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  hitMarker(head: boolean): void {
    const c = this.el('crosshair');
    c.classList.toggle('head', head);
    restartAnimation(c, 'hit');
  }

  popup(x: number, y: number, html: string, cls = ''): void {
    const el = document.createElement('div');
    el.className = `popup ${cls}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.innerHTML = html;
    this.el('popups').appendChild(el);
    const remove = () => el.remove();
    el.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, 1500);
  }

  damage(): void {
    restartAnimation(this.el('vignette'), 'flash');
  }

  setSoundBadge(muted: boolean): void {
    this.el('soundOff').classList.toggle('active', muted);
  }

  /** Big banner under the HUD for multi-kills and streak milestones. */
  callout(text: string): void {
    const el = this.el('callout');
    el.textContent = text;
    restartAnimation(el, 'show');
  }

  showResults(stats: RoundStats, handlers: ResultsHandlers, preview: ResultPreview): void {
    this.el('callout').classList.remove('show');
    this.handlers = handlers;
    this.saved = false;
    this.resultsOpen = true;
    this.nameTouched = false;
    this.slotIndex = 0;
    this.slots.fill(0); // each player starts from AAA, never the previous player's tag
    this.renderSlots();

    this.showScreen('results');
    this.el('hud').classList.remove('active');
    this.setCrosshairVisible(false);

    this.el('rRank').textContent = rankTitle(stats.score);
    const accuracy = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
    const headshotRate = stats.hits ? Math.round((stats.headshots / stats.hits) * 100) : 0;
    const ms = (v: number | null) => (v === null ? '—' : `${Math.round(v)} ms`);
    const cells: [string, string][] = [
      ['Duels won', `${stats.duelsWon}/${stats.duels}`],
      ['Accuracy', `${accuracy}%`],
      ['Headshots', `${headshotRate}%`],
      ['Avg reaction', ms(stats.avgReaction)],
      ['Best reaction', ms(stats.bestReaction)],
      ['Best combo', String(stats.bestCombo)],
    ];
    this.el('rStats').innerHTML = cells.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
    this.el('duelMap').innerHTML = duelMapHtml(stats.map, stats.ranges, window.innerHeight <= 900 ? 112 : 146);
    this.el('proFact').textContent = rangeAdvice(stats.ranges) ?? PRO_FACT;
    this.el('previewRank').innerHTML = stats.score > 0 ? previewText(preview.place) : '';
    this.el('awardChips').innerHTML = preview.awards.map((a) => `<span class="award-chip">${AWARD_LABELS[a]}</span>`).join('');
    this.report = stats.report;
    this.el('reportBtn').hidden = !stats.report;
    this.el('reportBtn').textContent = 'Copy round report';
    this.setNameLabel('Enter your tag', false);
    this.el('nameEntry').classList.add('active');
    this.el('saved').classList.remove('active');
    this.el('autoReturn').textContent = '';
    this.animateScore(stats.score);

    this.lastActivity = performance.now();
    window.clearInterval(this.idleTimer);
    this.idleTimer = window.setInterval(() => this.checkIdle(), 250);
  }

  /** Width of the results panel, or 0 when the window is too narrow to show anything beside it. */
  panelWidth(): number {
    const width = this.el('card').offsetWidth;
    return width < window.innerWidth * 0.6 ? width : 0;
  }

  private el(name: string): HTMLElement {
    const e = this.refs.get(name);
    if (!e) throw new Error(`Missing UI element: ${name}`);
    return e;
  }

  private showScreen(name: ScreenName | null): void {
    for (const s of ['title', 'countdown', 'results'] as const) this.el(s).classList.toggle('active', s === name);
  }

  private setCrosshairVisible(visible: boolean): void {
    this.el('crosshair').classList.toggle('active', visible);
    document.body.classList.toggle('aiming', visible);
  }

  private animateScore(target: number): void {
    const el = this.el('rScore');
    const start = performance.now();
    cancelAnimationFrame(this.scoreAnim);
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 900);
      el.textContent = fmt(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) this.scoreAnim = requestAnimationFrame(step);
    };
    this.scoreAnim = requestAnimationFrame(step);
    // If the window is in the background, rAF never fires: still show the final number.
    window.clearTimeout(this.scoreFallback);
    this.scoreFallback = window.setTimeout(() => {
      if (this.resultsOpen) el.textContent = fmt(target);
    }, 1000);
  }

  private buildSlots(): void {
    const wrap = this.el('slots');
    wrap.innerHTML = [0, 1, 2]
      .map(
        (i) =>
          `<div class="slot" data-slot="${i}"><button class="arrow" data-dir="1" aria-label="Next character">▲</button><span class="char"></span><button class="arrow" data-dir="-1" aria-label="Previous character">▼</button></div>`,
      )
      .join('');
    wrap.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const slot = target.closest<HTMLElement>('.slot');
      if (!slot) return;
      this.slotIndex = Number(slot.dataset.slot);
      const arrow = target.closest<HTMLElement>('.arrow');
      if (arrow) this.cycle(this.slotIndex, Number(arrow.dataset.dir));
      this.renderSlots();
    });
    wrap.addEventListener(
      'wheel',
      (e) => {
        const slot = (e.target as HTMLElement).closest<HTMLElement>('.slot');
        if (!slot) return;
        e.preventDefault();
        this.slotIndex = Number(slot.dataset.slot);
        this.cycle(this.slotIndex, e.deltaY < 0 ? 1 : -1);
        this.renderSlots();
      },
      { passive: false },
    );
  }

  private cycle(i: number, dir: number): void {
    this.slots[i] = (this.slots[i] + dir + CHARS.length) % CHARS.length;
    this.nameChanged();
  }

  private nameChanged(): void {
    this.nameTouched = true;
    if (this.el('nameLabel').classList.contains('denied')) this.setNameLabel('Enter your tag', false);
  }

  private renderSlots(): void {
    this.el('slots')
      .querySelectorAll<HTMLElement>('.slot')
      .forEach((el, i) => {
        el.classList.toggle('active', i === this.slotIndex);
        const char = el.querySelector('.char');
        if (char) char.textContent = CHARS[this.slots[i]];
      });
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.resultsOpen) return;
    if (this.saved) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.playAgain();
      }
      return;
    }
    const key = e.key.toUpperCase();
    if (key.length === 1 && CHARS.includes(key)) {
      this.slots[this.slotIndex] = CHARS.indexOf(key);
      this.nameChanged();
      this.slotIndex = Math.min(2, this.slotIndex + 1);
    } else if (e.key === 'ArrowUp') this.cycle(this.slotIndex, 1);
    else if (e.key === 'ArrowDown') this.cycle(this.slotIndex, -1);
    else if (e.key === 'ArrowLeft' || e.key === 'Backspace') this.slotIndex = Math.max(0, this.slotIndex - 1);
    else if (e.key === 'ArrowRight') this.slotIndex = Math.min(2, this.slotIndex + 1);
    else if (e.key === 'Enter') {
      e.preventDefault();
      this.save(false);
      return;
    } else return;
    e.preventDefault();
    this.renderSlots();
  }

  private setNameLabel(text: string, denied: boolean): void {
    const label = this.el('nameLabel');
    label.textContent = text;
    label.classList.toggle('denied', denied);
    if (denied) restartAnimation(this.el('slots'), 'denied');
  }

  private save(auto: boolean): void {
    if (this.saved || !this.handlers) return;
    let name = auto && !this.nameTouched ? '???' : this.slots.map((i) => CHARS[i]).join('');
    if (isBlockedTag(name)) {
      if (!auto) {
        this.setNameLabel('That tag is not allowed. Pick another', true);
        return;
      }
      name = '???';
    }
    this.saved = true;
    const place = this.handlers.save(name);
    this.el('savedRank').innerHTML = `<b>#${place.today}</b> today <span>·</span> <b>#${place.allTime}</b> all-time`;
    this.el('previewRank').textContent = ''; // the real place is shown below instead
    this.el('nameEntry').classList.remove('active');
    this.el('saved').classList.add('active');
    this.lastActivity = performance.now();
  }

  private playAgain(): void {
    const handlers = this.handlers;
    this.closeResults();
    handlers?.playAgain();
  }

  private async copyReport(): Promise<void> {
    const copied = this.report !== null && (await copyText(this.report));
    this.el('reportBtn').textContent = copied ? 'Copied. Paste it in the chat' : "Can't copy here. Send a screenshot";
  }

  private checkIdle(): void {
    if (!this.resultsOpen) return;
    const idle = performance.now() - this.lastActivity;
    if (!this.saved) {
      if (idle > UNSAVED_IDLE_MS) this.save(true);
      return;
    }
    const wait = this.report ? REPORT_IDLE_MS : SAVED_IDLE_MS;
    const left = Math.ceil((wait - idle) / 1000);
    this.el('autoReturn').textContent = left > 0 ? `Back to start in ${left}s` : '';
    if (idle > wait) {
      const handlers = this.handlers;
      this.closeResults();
      handlers?.idle();
    }
  }

  private closeResults(): void {
    this.resultsOpen = false;
    this.handlers = null;
    window.clearInterval(this.idleTimer);
  }
}

/** Shown when a round had too few duels for personal advice. */
const PRO_FACT =
  `Pros take opening duels at a median ${PRO_FACTS.openingMedianM} m, ` +
  `and ${PRO_FACTS.singleBurstPercent}% of their kills land in a single burst.`;

function previewText(p: Placement): string {
  if (p.allTime === 1) return '<b>New all-time best!</b>';
  if (p.today === 1) return "<b>New #1 today!</b>";
  return `That's <b>#${p.today}</b> today`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Pages opened over plain http from another computer have no clipboard; the old way still works there.
    const box = document.createElement('textarea');
    box.value = text;
    box.className = 'spoken';
    document.body.appendChild(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    return copied;
  }
}

function restartAnimation(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth; // force reflow so the CSS animation plays again
  el.classList.add(cls);
}
