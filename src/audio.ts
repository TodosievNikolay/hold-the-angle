import type { Surface } from './game/materials';

const MUTE_KEY = 'hold-the-angle.muted';
const LEVEL = 0.5;

/**
 * All sounds are synthesized with WebAudio: no audio files, nothing to license, works offline.
 * Each event is built from a transient (the click), a body (the weight) and a tail (the open air
 * around the roof), and is panned to where it happens on screen.
 */
export class Sfx {
  /** Booths get loud and some events ask for silence, so staff can mute (remembered across reloads). */
  muted = readMuted();

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private air!: ConvolverNode;
  private wind!: GainNode;
  private noiseBuffer!: AudioBuffer;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock(): void {
    if (!this.ctx) this.build((this.ctx = new AudioContext()));
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : LEVEL, this.ctx.currentTime, 0.02);
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // storage full or blocked: the setting just won't survive a reload
    }
  }

  shot(pan = 0): void {
    this.noise({ dur: 0.012, gain: 0.55, type: 'highpass', freq: 2600, pan });
    this.noise({ dur: 0.1, gain: 0.62, type: 'lowpass', freq: 1900, to: 260, pan });
    this.tone({ freq: 168, to: 46, dur: 0.11, gain: 0.5, pan });
    this.noise({ dur: 0.2, gain: 0.3, type: 'bandpass', freq: 900, to: 380, wet: true, pan });
    this.duckWind();
  }

  /** A bullet in the wall: dry crumble for concrete, a ring for steel. */
  impact(surface: Surface, pan: number): void {
    if (surface === 'steel') {
      this.noise({ dur: 0.01, gain: 0.3, type: 'highpass', freq: 4000, delay: 0.02, pan });
      for (const [f, g, d] of [[1180, 0.1, 0.34], [1873, 0.07, 0.26], [2990, 0.05, 0.16]]) this.tone({ freq: f, dur: d, gain: g, delay: 0.02, pan });
      return;
    }
    this.noise({ dur: 0.05, gain: 0.34, type: 'bandpass', freq: 1500, to: 600, delay: 0.02, pan });
    for (let i = 0; i < 3; i++) this.noise({ dur: 0.02, gain: 0.07, type: 'highpass', freq: 3000, delay: 0.09 + i * 0.045 + Math.random() * 0.03, pan });
  }

  hit(head: boolean, pan = 0): void {
    if (head) {
      // Helmet: a hard crack, then a bell nobody else in the mix sounds like.
      this.noise({ dur: 0.016, gain: 0.5, type: 'highpass', freq: 3200, pan });
      this.tone({ freq: 1480, dur: 0.5, gain: 0.24, pan });
      this.tone({ freq: 2217, dur: 0.36, gain: 0.15, pan });
      this.tone({ freq: 3951, dur: 0.18, gain: 0.08, pan });
      this.tone({ freq: 240, to: 90, dur: 0.09, gain: 0.34, pan });
    } else {
      this.noise({ dur: 0.045, gain: 0.42, type: 'bandpass', freq: 1300, to: 500, pan });
      this.tone({ freq: 310, to: 120, dur: 0.1, gain: 0.36, pan });
    }
  }

  hurt(pan = 0): void {
    this.noise({ dur: 0.05, gain: 0.5, type: 'bandpass', freq: 3600, to: 700, pan });
    this.tone({ freq: 74, to: 38, dur: 0.4, gain: 0.75, pan: pan * 0.4 });
    this.noise({ dur: 0.35, gain: 0.3, type: 'lowpass', freq: 420, to: 120, wet: true, pan });
    this.duckWind();
  }

  /** The range buzzer: short for the count, long for go. */
  beep(go: boolean): void {
    const dur = go ? 0.5 : 0.11;
    for (const [f, g] of [[go ? 880 : 587, 0.2], [go ? 1320 : 880, 0.07]]) this.tone({ freq: f, dur, gain: g, steady: true });
  }

  /** Rising run for multi-kills and streak milestones; `level` makes it longer. */
  streak(level: number): void {
    const notes = [587, 698, 880, 1175, 1397].slice(0, Math.min(5, 2 + level));
    notes.forEach((f, i) => this.tone({ freq: f, dur: 0.22, gain: 0.13, delay: 0.09 + i * 0.06, exact: true }));
  }

  end(): void {
    for (const f of [440, 660]) this.tone({ freq: f, dur: 1.1, gain: 0.18, steady: true, exact: true });
    this.noise({ dur: 0.3, gain: 0.12, type: 'bandpass', freq: 700, wet: true });
  }

  private build(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : LEVEL;
    // Three shots at once must not clip.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.master.connect(limiter).connect(ctx.destination);

    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Open air with a few hard walls: early slaps off the barriers, then a thin tail.
    const seconds = 1.1;
    const ir = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) {
        const t = i / ctx.sampleRate;
        d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 6.5) * 0.22;
      }
      for (const at of [0.031, 0.058, 0.097, 0.21]) {
        const n = Math.floor((at + ch * 0.004) * ctx.sampleRate);
        for (let i = 0; i < 60; i++) d[n + i] += (Math.random() * 2 - 1) * 0.7 * (1 - i / 60);
      }
    }
    this.air = ctx.createConvolver();
    this.air.buffer = ir;
    this.air.connect(this.master);

    // Wind at 300 m, so the seconds between peeks aren't dead silence.
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 260;
    filter.Q.value = 0.6;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.13;
    const depth = ctx.createGain();
    depth.gain.value = 110;
    gust.connect(depth).connect(filter.frequency);
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.11;
    src.connect(filter).connect(this.wind).connect(this.master);
    src.start();
    gust.start();
  }

  private duckWind(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.wind.gain.cancelScheduledValues(t);
    this.wind.gain.setValueAtTime(0.03, t);
    this.wind.gain.setTargetAtTime(0.11, t + 0.12, 0.25);
  }

  private tone(o: { freq: number; to?: number; dur: number; gain: number; delay?: number; pan?: number; steady?: boolean; exact?: boolean }): void {
    const { ctx } = this;
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const shift = o.exact || o.steady ? 1 : 0.95 + Math.random() * 0.1;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(o.freq * shift, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to * shift, t0 + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(o.gain, t0 + 0.003);
    if (o.steady) env.gain.setValueAtTime(o.gain, t0 + o.dur * 0.8);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(env).connect(this.panner(o.pan)).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.02);
  }

  private noise(o: { dur: number; gain: number; type: BiquadFilterType; freq: number; to?: number; delay?: number; pan?: number; wet?: boolean }): void {
    const { ctx } = this;
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type;
    filter.frequency.setValueAtTime(o.freq, t0);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t0 + o.dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(o.gain * (0.85 + Math.random() * 0.3), t0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(filter).connect(env).connect(this.panner(o.pan)).connect(o.wet ? this.air : this.master);
    src.start(t0, Math.random());
    src.stop(t0 + o.dur + 0.02);
  }

  private panner(pan = 0): StereoPannerNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan)) * 0.7;
    return p;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
