/** Frame rate is judged over windows this long. */
const WINDOW_MS = 700;
/** Below this the game feels sluggish, so the picture gets smaller. */
const SLOW_FPS = 50;
/** What a smaller picture aims for: 60 with a little to spare. */
const TARGET_FPS = 66;
/** A smaller picture has to bring at least this much, or the graphics card wasn't the problem. */
const MIN_GAIN = 1.15;
/** A gap this long is a hidden tab or loading, not a slow graphics card. */
const PAUSE_MS = 500;
/** Full resolution gets another chance after this long, then after twice as long each time. */
const RETRY_MS = 5 * 60_000;
const MAX_RETRY_MS = 60 * 60_000;

/**
 * Keeps the game smooth on weak graphics cards by drawing the scene at a lower resolution.
 * Text and buttons are ordinary page elements, so they stay sharp.
 */
export class Quality {
  /** Share of the full resolution, per side. */
  scale = 1;

  private last = -Infinity;
  private windowStart = 0;
  private frames = 0;
  private slowWindows = 0;
  /** Windows to skip after a change, which costs a slow frame of its own. */
  private settling = 0;
  /** How things were before the last cut, until it's clear whether it helped. */
  private before: { fps: number; scale: number } | null = null;
  private gaveUp = false;
  private retryAt = Infinity;
  private retryWait = RETRY_MS;

  /**
   * Call once per frame. `floor` is the smallest scale allowed; `mayRaise` says whether this is a good
   * moment to try full resolution again. Returns true when `scale` has changed.
   */
  frame(time: number, floor: number, mayRaise: boolean): boolean {
    const gap = time - this.last;
    this.last = time;
    if (gap > PAUSE_MS) {
      this.startWindow(time);
      this.slowWindows = 0;
      return false;
    }
    this.frames++;
    const span = time - this.windowStart;
    if (span < WINDOW_MS) return false;
    const fps = (this.frames * 1000) / span;
    this.startWindow(time);
    if (this.settling > 0) {
      this.settling--;
      return false;
    }

    const { before } = this;
    this.before = null;
    if (before && fps < SLOW_FPS && fps < before.fps * MIN_GAIN) {
      // A frame rate cap (battery saver, a 30 Hz screen) or a busy processor: give the sharpness back.
      this.gaveUp = true;
      return this.change(before.scale);
    }
    this.slowWindows = fps < SLOW_FPS ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2 && !this.gaveUp && this.scale > floor) {
      this.before = { fps, scale: this.scale };
      this.retryAt = time + this.retryWait;
      this.retryWait = Math.min(MAX_RETRY_MS, this.retryWait * 2);
      // Drawing time follows the number of pixels, so the side shrinks by the square root.
      return this.change(Math.max(floor, Math.floor(this.scale * Math.sqrt(fps / TARGET_FPS) * 20) / 20));
    }
    if (mayRaise && time >= this.retryAt) {
      this.retryAt = Infinity;
      this.gaveUp = false;
      return this.scale < 1 && this.change(1);
    }
    return false;
  }

  /** The window has a new size, so what was learned about the old one no longer holds. */
  reset(): void {
    this.scale = 1;
    this.slowWindows = 0;
    this.settling = 1;
    this.before = null;
    this.gaveUp = false;
    this.retryAt = Infinity;
    this.retryWait = RETRY_MS;
  }

  private change(scale: number): true {
    this.scale = scale;
    this.slowWindows = 0;
    this.settling = 1;
    return true;
  }

  private startWindow(time: number): void {
    this.windowStart = time;
    this.frames = 0;
  }
}
