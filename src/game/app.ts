import * as THREE from 'three';
import { REDUCED_MOTION, World, type Spot } from './world';
import { Target, type PeekParams } from './target';
import { Fx } from './fx';
import { Quality } from './quality';
import { Weapon } from './weapon';
import { Wrecks } from './wreck';
import type { Surface } from './materials';
import { Ui } from './ui';
import { StaffPanel } from './staff';
import { proOpeningShare, sampleDuelSeconds } from './proModel';
import type { PlacedDuel } from './duelMap';
import { bandResults } from './ranges';
import { reportText, roundDetail } from './report';
import { MULTI_KILL_WINDOW, SHOT_PENALTY, countedReaction, hitPoints, multiKillCallout, multiplier, streakCallout } from './scoring';
import { Sfx } from '../audio';
import { broadcast, placement, previewAwards, previewPlacement, saveScore, scoreSummary, topEntries, type RoundDetail } from '../leaderboard';

const ROUND_SECONDS = 60;
const COUNTDOWN_SECONDS = 3;
const POOL_SIZE = 4;
/** How far a shot into the open sky is drawn, in metres. */
const SKY_RANGE = 90;

/** A fingertip is this much wider than a cursor, in pixels from its middle to its edge. */
const FINGER = 24;
/** From an enemy's head down to the middle of its chest, in metres. */
const CHEST_BELOW_HEAD = 0.5;

/** `?playtest` adds a button that copies the round as text, for people testing from home. */
const PLAYTEST = new URLSearchParams(location.search).has('playtest');

type Phase = 'title' | 'countdown' | 'playing' | 'results';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

class Game {
  private readonly world: World;
  private readonly fx: Fx;
  private readonly weapon = new Weapon();
  private readonly wrecks: Wrecks;
  private readonly ui: Ui;
  private readonly staff: StaffPanel;
  private readonly sfx = new Sfx();
  private readonly quality = new Quality();
  private readonly targets: Target[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmp = new THREE.Vector3();
  /** Attract mode: a "ghost player" takes down some of the demo enemies. */
  private readonly demoKills = new Map<Target, number>();

  private phase: Phase = 'title';
  private now = 0;
  private lastFrame = performance.now();
  private phaseStart = 0;
  private nextSpawn = 0;
  private lastSpotId = -1;
  private lastCount = -1;
  private lastBroadcast = 0;

  private score = 0;
  private combo = 0;
  private bestCombo = 0;
  private shots = 0;
  private hits = 0;
  private headshots = 0;
  /** One entry per enemy: won if it died before it could shoot, lost if it got a shot off. */
  private duels: PlacedDuel[] = [];
  private reactions: number[] = [];
  /** What the last shot was fired with. */
  private input: RoundDetail['input'] = 'mouse';
  /** Multi-kill tracking: kills chained inside MULTI_KILL_WINDOW. */
  private lastKillAt = -Infinity;
  private chain = 0;
  /** Frames counted over the last full second, shown in the staff menu. */
  private fps = 60;
  private fpsFrames = 0;
  private fpsWindowStart = performance.now();

  constructor(root: HTMLElement) {
    this.world = new World(root);
    this.fx = new Fx(this.world.scene);
    this.wrecks = new Wrecks(this.world.scene);
    this.world.camera.add(this.weapon.group);
    this.ui = new Ui(root);
    this.staff = new StaffPanel(root.querySelector('.ui') ?? root, {
      isMuted: () => this.sfx.muted,
      fps: () => this.fps,
      drawnSize: () => (this.quality.scale < 1 ? this.world.drawnSize() : null),
      setMuted: (muted) => this.setMuted(muted),
      onScoresChanged: () => {
        if (this.phase === 'title') this.ui.showTitle(topEntries('today', 5));
      },
    });
    this.ui.setSoundBadge(this.sfx.muted);
    for (let i = 0; i < POOL_SIZE; i++) {
      const t = new Target();
      t.onFire = (target) => this.onTargetFire(target);
      this.world.scene.add(t.group);
      this.targets.push(t);
    }

    this.ui.onStart = () => this.startCountdown();
    window.addEventListener('pointermove', (e) => {
      this.ui.setCrosshair(e.clientX, e.clientY);
      this.weapon.aimAt(this.toNdc(e.clientX, e.clientY), this.world.camera);
    });
    window.addEventListener('pointerdown', (e) => {
      // Touch screens send no pointermove before a tap, so place the crosshair here too.
      this.ui.setCrosshair(e.clientX, e.clientY);
      if (e.button !== 0 || this.phase !== 'playing') return;
      // Clicks land between frames; add the part of a frame that has passed since the last one.
      const sinceFrame = Math.min(0.05, Math.max(0, (e.timeStamp - this.lastFrame) / 1000));
      this.input = e.pointerType === 'touch' ? 'touch' : 'mouse';
      this.shoot(e.clientX, e.clientY, this.now + sinceFrame);
    });
    // Touch screens only allow sound once the finger is lifted.
    window.addEventListener('pointerup', () => {
      if (this.phase !== 'title') this.sfx.unlock();
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => {
      this.quality.reset();
      this.world.setScale(1);
    });

    this.toTitle();
    requestAnimationFrame(this.frame);
  }

  private readonly frame = (time: number): void => {
    this.fpsFrames++;
    if (time - this.fpsWindowStart >= 1000) {
      this.fps = (this.fpsFrames * 1000) / (time - this.fpsWindowStart);
      this.fpsFrames = 0;
      this.fpsWindowStart = time;
    }
    if (this.quality.frame(time, this.world.smallestScale(), this.phase === 'title')) this.world.setScale(this.quality.scale);
    const dt = Math.min(0.05, Math.max(0, (time - this.lastFrame) / 1000));
    this.lastFrame = time;
    this.now += dt;
    this.update(dt);
    this.world.update(dt, this.now);
    this.weapon.update(dt);
    this.wrecks.update(dt);
    this.fx.update(dt);
    this.world.render();
    requestAnimationFrame(this.frame);
  };

  private update(dt: number): void {
    switch (this.phase) {
      case 'title':
        this.spawnTick(true);
        this.runDemoKills();
        break;
      case 'countdown': {
        const left = COUNTDOWN_SECONDS - (this.now - this.phaseStart);
        const n = Math.ceil(left);
        if (left <= 0) this.startRound();
        else if (n !== this.lastCount) {
          this.lastCount = n;
          this.ui.setCountdown(String(n));
          this.sfx.beep(false);
        }
        break;
      }
      case 'playing': {
        const elapsed = this.now - this.phaseStart;
        if (elapsed >= ROUND_SECONDS) {
          this.endRound();
          break;
        }
        this.spawnTick(false);
        const timeLeft = ROUND_SECONDS - elapsed;
        this.ui.setHud(timeLeft, ROUND_SECONDS, this.score, this.combo, multiplier(this.combo));
        if (this.now - this.lastBroadcast > 0.25) {
          this.lastBroadcast = this.now;
          broadcast({ type: 'live', state: 'playing', score: this.score, timeLeft });
        }
        break;
      }
      case 'results':
        break;
    }
    for (const t of this.targets) t.update(this.now, dt);
  }

  // ---------------------------------------------------------------- phases

  private toTitle(): void {
    this.phase = 'title';
    this.phaseStart = this.now;
    this.resetTargets();
    this.clearRange();
    this.nextSpawn = this.now + 0.6;
    this.world.makeRoom(0);
    this.world.showSign(true);
    this.ui.showTitle(topEntries('today', 5));
    broadcast({ type: 'live', state: 'idle', score: 0, timeLeft: ROUND_SECONDS });
  }

  private startCountdown(): void {
    this.staff.hide();
    this.sfx.unlock();
    this.resetTargets();
    this.clearRange();
    this.weapon.show(true);
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.shots = 0;
    this.hits = 0;
    this.headshots = 0;
    this.duels = [];
    this.reactions = [];
    this.lastKillAt = -Infinity;
    this.chain = 0;
    this.lastCount = -1;
    this.world.makeRoom(0);
    this.world.showSign(false);
    this.phase = 'countdown';
    this.phaseStart = this.now;
    this.ui.showCountdown(ROUND_SECONDS);
    broadcast({ type: 'live', state: 'playing', score: 0, timeLeft: ROUND_SECONDS });
  }

  private startRound(): void {
    this.phase = 'playing';
    this.phaseStart = this.now;
    this.nextSpawn = this.now + 0.45;
    this.lastSpotId = -1;
    this.ui.showPlaying();
    this.sfx.beep(true);
  }

  private endRound(): void {
    this.phase = 'results';
    this.resetTargets();
    this.weapon.show(false); // the marks and wrecks stay: that's the round you just played
    this.sfx.end();
    const avgReaction = this.reactions.length ? this.reactions.reduce((a, b) => a + b, 0) / this.reactions.length : null;
    const bestReaction = this.reactions.length ? Math.min(...this.reactions) : null;
    const accuracy = this.shots ? Math.round((this.hits / this.shots) * 100) : 0;
    const score = this.score;
    broadcast({ type: 'live', state: 'results', score, timeLeft: 0 });
    const { hits, headshots } = this;
    const detail = roundDetail(this.duels, ROUND_SECONDS, this.input, this.fps);
    const screen = `${window.innerWidth}×${window.innerHeight}`;

    this.ui.showResults(
      {
        score,
        hits: this.hits,
        shots: this.shots,
        headshots: this.headshots,
        avgReaction,
        bestReaction,
        bestCombo: this.bestCombo,
        duelsWon: this.duels.filter((d) => d.won).length,
        duels: this.duels.length,
        ranges: bandResults(this.duels, proOpeningShare),
        map: this.duels,
        report: PLAYTEST ? reportText({ score, accuracy, hits, headshots, avgReaction }, detail, scoreSummary().allTime + 1, screen) : null,
      },
      {
        save: (name) =>
          placement(saveScore({ name, score, accuracy, avgReaction, headshots, hits, detail })),
        playAgain: () => this.startCountdown(),
        idle: () => this.toTitle(),
      },
      {
        place: previewPlacement(score),
        awards: previewAwards({ avgReaction, hits, headshots }),
      },
    );
    this.world.makeRoom(this.ui.panelWidth());
  }

  // ---------------------------------------------------------------- enemies

  private spawnTick(demo: boolean): void {
    if (this.now < this.nextSpawn) return;
    const d = demo ? 0.1 : clamp01((this.now - this.phaseStart) / ROUND_SECONDS);
    const maxActive = demo ? 2 : d < 0.2 ? 1 : d < 0.55 ? 2 : 3;
    const active = this.targets.filter((t) => t.active);
    const free = this.targets.find((t) => !t.active);
    if (active.length >= maxActive || !free) {
      this.nextSpawn = this.now + 0.05;
      return;
    }
    const used = new Set<number>();
    for (const t of active) if (t.spot) used.add(t.spot.id);
    const spot = this.world.pickSpot(used, this.lastSpotId);
    if (!spot) {
      this.nextSpawn = this.now + 0.1;
      return;
    }
    this.lastSpotId = spot.id;

    // Time until the enemy shoots: a base reaction that shrinks as the round heats up, plus a real
    // pro duel length (first damage to kill) drawn from GRID data, where about half of all kills
    // land in a single burst. Far enemies are smaller, so they hold a little longer.
    const distanceFactor = 1 + Math.max(0, spot.distance - 10) / 45;
    const params: PeekParams = {
      outDur: lerp(0.3, 0.15, d),
      holdDur:
        (lerp(1.15, 0.5, d) + sampleDuelSeconds()) * distanceFactor * (spot.kind === 'rise' ? 1.1 : 1) * (demo ? 1.5 : 1),
      fake: !demo && d > 0.15 && Math.random() < 0.28,
    };
    free.spawn(spot, params, this.now);
    this.demoKills.delete(free);
    if (demo && Math.random() < 0.7) this.demoKills.set(free, this.now + params.outDur + 0.15 + Math.random() * 0.6);
    this.nextSpawn = this.now + (demo ? 1.1 : lerp(1.05, 0.48, d)) + Math.random() * 0.25;
  }

  private runDemoKills(): void {
    for (const [t, at] of this.demoKills) {
      if (this.now < at) continue;
      this.demoKills.delete(t);
      if (t.active && !t.dying) {
        this.wrecks.break(t.group, true, Math.random() - 0.5);
        this.fx.strike(t.headPosition(this.tmp), this.tmp.clone().sub(this.world.camera.position).normalize(), true);
        t.kill();
      }
    }
  }

  private resetTargets(): void {
    for (const t of this.targets) t.reset();
    this.demoKills.clear();
  }

  /** New round, clean walls. */
  private clearRange(): void {
    this.fx.clear();
    this.wrecks.clear();
    this.weapon.show(false);
  }

  private placeDuel(spot: Spot, won: boolean): PlacedDuel {
    return { spot: spot.id, x: spot.exposed.x, distance: spot.distance, at: this.now - this.phaseStart, won };
  }

  private onTargetFire(t: Target): void {
    if (this.phase !== 'playing') return;
    this.score = Math.max(0, this.score - SHOT_PENALTY);
    this.combo = 0;
    if (t.spot) this.duels.push(this.placeDuel(t.spot, false));
    const head = t.headPosition(new THREE.Vector3());
    this.fx.incoming(head.clone().setY(head.y - 0.35).lerp(this.world.camera.position, 0.04), this.world.camera.position);
    const p = this.toScreen(head);
    const side = p ? (p.x / window.innerWidth) * 2 - 1 : 0;
    this.sfx.hurt(side);
    this.ui.damage();
    this.world.flinch(side);
    if (p) this.ui.popup(p.x, p.y, `<b>-${SHOT_PENALTY}</b><small>Shot!</small>`, 'bad');
  }

  // ---------------------------------------------------------------- input

  private shoot(x: number, y: number, at = this.now): void {
    this.shots++;
    this.raycaster.setFromCamera(this.toNdc(x, y), this.world.camera);
    const pan = this.ndc.x;
    this.sfx.shot(pan * 0.3);

    const objects: THREE.Object3D[] = [...this.world.solids];
    for (const t of this.targets) if (t.active && !t.dying) objects.push(...t.hitMeshes);
    let hit = this.raycaster.intersectObjects(objects, false)[0];
    if (this.input === 'touch' && !hit?.object.userData.target) hit = this.underFinger(x, y, objects) ?? hit;
    const target = hit?.object.userData.target as Target | undefined;
    // Take the muzzle before the recoil moves it, so the tracer leaves the barrel straight.
    this.weapon.aimAt(this.ndc, this.world.camera);
    const calm = REDUCED_MOTION.matches;
    this.weapon.fire(calm);
    const { origin, direction } = this.raycaster.ray;
    const end = hit ? hit.point : origin.clone().addScaledVector(direction, SKY_RANGE);
    this.fx.shot(this.weapon.muzzlePosition(this.tmp), end);
    this.fx.eject(this.weapon.portPosition(this.tmp));
    if (!hit || !target) {
      this.combo = 0;
      if (hit) {
        const surface = hit.object.userData.surface as Surface;
        const normal = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
        this.fx.impact(hit.point, normal, surface);
        this.sfx.impact(surface, pan);
      }
      return;
    }

    const head = hit.object.userData.part === 'head';
    const reaction = countedReaction(target.visibleMs(at));
    if (!target.fired && target.spot) this.duels.push(this.placeDuel(target.spot, true));
    const across = target.group.worldToLocal(hit.point.clone()).x;
    this.wrecks.break(target.group, head, THREE.MathUtils.clamp(-across / 0.3, -1, 1));
    target.kill();
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.hits++;
    if (head) this.headshots++;
    if (reaction !== null) this.reactions.push(reaction);

    const points = hitPoints(head, reaction, this.combo);
    this.score += points;

    this.fx.strike(hit.point, direction, head);
    if (head) this.world.kick();
    this.sfx.hit(head, pan);
    this.ui.hitMarker(head);
    const label = head ? '<small>Headshot</small>' : '';
    const rt = reaction === null ? '<em>Prefire!</em>' : `<em>${Math.round(reaction)} ms</em>`;
    this.ui.popup(x, y - 18, `<b>+${points}</b>${label}${rt}`, head ? 'head' : '');

    this.chain = this.now - this.lastKillAt <= MULTI_KILL_WINDOW ? this.chain + 1 : 1;
    this.lastKillAt = this.now;
    const callouts = [multiKillCallout(this.chain), streakCallout(this.combo)].filter((c): c is string => c !== null);
    if (callouts.length) {
      this.ui.callout(callouts.join(' · '));
      this.sfx.streak(Math.max(this.chain, Math.floor(this.combo / 5)));
    }
  }

  /** The enemy closest to a tap that landed just beside it, unless a cover is in the way. */
  private underFinger(x: number, y: number, objects: THREE.Object3D[]): THREE.Intersection | undefined {
    const near: { x: number; y: number; far: number }[] = [];
    for (const t of this.targets) {
      if (!t.active || t.dying) continue;
      const head = t.headPosition(new THREE.Vector3());
      for (const point of [head, head.clone().setY(head.y - CHEST_BELOW_HEAD)]) {
        const p = this.toScreen(point);
        if (p) near.push({ ...p, far: Math.hypot(p.x - x, p.y - y) });
      }
    }
    near.sort((a, b) => a.far - b.far);
    for (const p of near) {
      if (p.far > FINGER) break;
      this.raycaster.setFromCamera(this.toNdc(p.x, p.y), this.world.camera);
      const hit = this.raycaster.intersectObjects(objects, false)[0];
      if (hit?.object.userData.target) return hit;
    }
    this.raycaster.setFromCamera(this.toNdc(x, y), this.world.camera); // a plain miss flies where the finger was
    return undefined;
  }

  /** Staff keys. Uses physical key codes, so they work with any keyboard layout. */
  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'results') return; // the results screen owns the keyboard (name entry)
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
    if (this.staff.open) {
      if (this.staff.onKey(e)) e.preventDefault();
      return;
    }
    switch (e.code) {
      case 'KeyF':
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen();
        break;
      case 'KeyB':
        window.open(`${location.pathname}?board`, 'hold-the-angle-board', 'popup,width=1280,height=720');
        break;
      case 'KeyM':
        this.setMuted(!this.sfx.muted);
        break;
      case 'KeyS':
        if (e.shiftKey && this.phase === 'title') this.staff.show();
        break;
      case 'Escape':
        if (this.phase === 'playing' || this.phase === 'countdown') this.toTitle();
        break;
    }
  }

  private setMuted(muted: boolean): void {
    this.sfx.setMuted(muted);
    this.ui.setSoundBadge(muted);
    this.staff.refresh();
  }

  private toNdc(x: number, y: number): THREE.Vector2 {
    const rect = this.world.renderer.domElement.getBoundingClientRect();
    return this.ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  }

  private toScreen(v: THREE.Vector3): { x: number; y: number } | null {
    const p = v.clone().project(this.world.camera);
    if (p.z > 1) return null;
    return { x: ((p.x + 1) / 2) * window.innerWidth, y: ((1 - p.y) / 2) * window.innerHeight };
  }
}

export function startGame(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app not found');
  const game = new Game(root);
  // Dev-only handle for debugging from the browser console; stripped from production builds.
  if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
}
