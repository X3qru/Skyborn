// Velvety, calm synthesised soundscape: soft mountain breeze, smooth airy dive
// whoosh (no harsh static hiss), hushed waterfalls, cushioned wing beats,
// singing-bowl lantern chimes and a warm pentatonic felt-harp score.
const PENTA = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880];
const CHORDS = [
  [146.83, 220, 293.66, 369.99],
  [123.47, 185, 246.94, 369.99],
  [164.81, 246.94, 329.63, 440],
  [110, 164.81, 277.18, 329.63],
];

/** Calm per-region scales/chords: valley, canyon, peaks, jungle, desert, tundra. */
const REGION_SCALES: number[][] = [
  PENTA,
  [293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25],
  [440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5],
  [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
  [329.63, 369.99, 392.0, 493.88, 587.33, 659.25, 739.99],
  [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5],
];
const REGION_CHORDS: number[][][] = [
  CHORDS,
  [
    [146.83, 220, 293.66, 349.23],
    [130.81, 196.0, 293.66, 392.0],
    [164.81, 246.94, 329.63, 440.0],
    [110.0, 164.81, 277.18, 349.23],
  ],
  [
    [220.0, 329.63, 440.0, 523.25],
    [174.61, 261.63, 392.0, 440.0],
    [196.0, 293.66, 392.0, 493.88],
    [164.81, 246.94, 440.0, 587.33],
  ],
  [
    [110.0, 220.0, 261.63, 329.63],
    [130.81, 196.0, 261.63, 392.0],
    [146.83, 220.0, 293.66, 440.0],
    [98.0, 196.0, 246.94, 369.99],
  ],
  [
    [164.81, 246.94, 329.63, 493.88],
    [146.83, 220.0, 293.66, 440.0],
    [196.0, 293.66, 392.0, 587.33],
    [130.81, 261.63, 329.63, 466.16],
  ],
  [
    [261.63, 392.0, 523.25, 659.25],
    [220.0, 349.23, 440.0, 587.33],
    [293.66, 440.0, 587.33, 739.99],
    [196.0, 329.63, 440.0, 523.25],
  ],
];

export interface AudioScene {
  region?: number;
  above?: boolean;
  night?: boolean;
  rain?: number;
  wind?: number;
}

/** Build a seamless, silky-smooth brown/pink filtered noise loop with zero white-noise hiss or click seams. */
function makeVelvetNoise(ctx: AudioContext, seconds = 4): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const out = buf.getChannelData(0);
  // 2-pole gentle integration (ultra-warm brown noise, zero treble fizz)
  let s1 = 0;
  let s2 = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    s1 = s1 * 0.96 + w * 0.04;
    s2 = s2 * 0.92 + s1 * 0.08;
    const v = s1 * 0.65 + s2 * 1.45;
    out[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const scale = peak > 1e-4 ? 0.85 / peak : 1;
  for (let i = 0; i < len; i++) out[i] *= scale;
  // Equal-power crossfade tail into head for clickless looping
  const fade = Math.min(Math.floor(ctx.sampleRate * 0.25), Math.floor(len * 0.1));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const a = Math.sin(t * Math.PI * 0.5);
    const b = Math.cos(t * Math.PI * 0.5);
    out[i] = out[i] * a + out[len - fade + i] * b;
  }
  return buf;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wind!: GainNode;
  private windFilter!: BiquadFilterNode;
  private diveAir!: GainNode;
  private diveFilter!: BiquadFilterNode;
  private diveSub!: GainNode;
  private diveSubFilter!: BiquadFilterNode;
  private diveHarm!: GainNode;
  private diveHarmOsc!: OscillatorNode;
  private falls!: GainNode;
  private rainGain!: GainNode;
  private sceneRegion = 0;
  private sceneAbove = false;
  private sceneNight = false;
  private rainAmt = 0;
  private windAmt = 0;
  private echo!: DelayNode;
  private noise!: AudioBuffer;
  private muted = false;
  private chordT = 1.2;
  private pluckT = 2.8;
  private chord = 0;
  private lastChime = 0;
  private lastFlap = 0;
  private thunderT = 6;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.72;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    // Gentle master low-pass to keep the whole soundscape warm and calm
    const warmth = ctx.createBiquadFilter();
    warmth.type = "lowpass";
    warmth.frequency.value = 4200;
    warmth.Q.value = 0.5;
    this.master.connect(warmth).connect(comp).connect(ctx.destination);

    this.noise = makeVelvetNoise(ctx, 4);

    const loop = (freq: number, type: BiquadFilterType, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start(0, Math.random() * 3.5);
      return { f, g };
    };

    // Level-flight mountain breeze: soft, silky low-mid air
    const w = loop(240, "bandpass", 0.55);
    this.wind = w.g;
    this.windFilter = w.f;

    // Dive sound: smooth layered velvety air stream (low body + warm airy middle + whisper-soft flute shimmer)
    const da = loop(320, "bandpass", 0.65);
    this.diveAir = da.g;
    this.diveFilter = da.f;

    const ds = loop(130, "lowpass", 0.5);
    this.diveSub = ds.g;
    this.diveSubFilter = ds.f;

    const harm = ctx.createOscillator();
    harm.type = "sine";
    harm.frequency.value = 196;
    const harmFilter = ctx.createBiquadFilter();
    harmFilter.type = "lowpass";
    harmFilter.frequency.value = 520;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0;
    harm.connect(harmFilter).connect(harmGain).connect(this.master);
    harm.start();
    this.diveHarm = harmGain;
    this.diveHarmOsc = harm;

    // Distant waterfall hush (warm, muffled water rumble with no harsh treble hiss)
    this.falls = loop(440, "lowpass", 0.45).g;

    // Soft rain patter (only audible while rain is falling)
    this.rainGain = loop(2600, "bandpass", 0.35).g;

    // Warm smooth echo for chimes & soft harp notes
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.42;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = "lowpass";
    echoLp.frequency.value = 1800;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    this.echo.connect(echoLp).connect(fb).connect(this.echo);
    echoLp.connect(wet).connect(this.master);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.72, this.ctx.currentTime, 0.14);
  }

  setPaused(p: boolean) {
    if (!this.ctx) return;
    void (p ? this.ctx.suspend() : this.ctx.resume());
  }

  private tone(freq: number, type: OscillatorType, gain: number, attack: number, decay: number, echo = false, lowpass = 0, delay = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    let node: AudioNode = o;
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = lowpass;
      o.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.master);
    if (echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + attack + decay + 0.08);
  }

  private burst(freq: number, endFreq: number, gain: number, attack: number, decay: number, type: BiquadFilterType = "lowpass", q = 0.55) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + attack + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 3.0);
    src.stop(t + attack + decay + 0.08);
  }

  /** Soft, muffled, weighty feather/wing air cushion. */
  flap(strength: number) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastFlap < 0.25) return;
    this.lastFlap = now;
    const s = Math.min(1, strength);
    this.burst(230, 72, 0.24 * s, 0.13, 0.52, "lowpass", 0.5);
    this.burst(380, 140, 0.09 * s, 0.11, 0.36, "bandpass", 0.65);
  }

  /** Warm crystal singing-bowl chime with zero static hiss. */
  chime(strength: number) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChime < 0.06) return;
    this.lastChime = now;
    const f = PENTA[2 + Math.floor(Math.random() * 7)] * 2;
    const s = Math.min(1.2, strength);
    this.tone(f, "sine", 0.072 * s, 0.015, 1.85, true, 2800);
    this.tone(f * 2.0, "sine", 0.018 * s, 0.02, 1.0, true, 2600);
    this.tone(f * 0.5, "sine", 0.025 * s, 0.025, 1.2, false, 1200);
  }

  update(dt: number, speed: number, waterfallDist: number, altitude: number, dive = 0, descent = 0, scene?: AudioScene) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    if (scene) {
      if (scene.region !== undefined) this.sceneRegion = scene.region;
      if (scene.above !== undefined) this.sceneAbove = scene.above;
      if (scene.night !== undefined) this.sceneNight = scene.night;
      if (scene.rain !== undefined) this.rainAmt = scene.rain;
      if (scene.wind !== undefined) this.windAmt = scene.wind;
    }
    const now = ctx.currentTime;
    const k = Math.min(1, speed / 120);

    // Calm, silky level-flight breeze (stronger in High winds)
    this.wind.gain.setTargetAtTime(
      (0.035 + k * 0.16 + Math.min(0.035, altitude / 9000)) * (1 + this.windAmt * 0.85) * (this.sceneAbove ? 1.18 : 1),
      now,
      0.28,
    );
    this.rainGain.gain.setTargetAtTime(this.rainAmt * 0.11, now, 0.5);

    // Distant synthesised thunder during rain (layered velvet-noise rumbles)
    if (this.rainAmt > 0.3 && !this.muted) {
      this.thunderT -= dt * (0.5 + this.rainAmt);
      if (this.thunderT <= 0) {
        this.thunderT = 4 + Math.random() * 9;
        const s = 0.22 + this.rainAmt * 0.4;
        this.burst(110, 42, s, 0.35, 2.6, "lowpass", 0.4);
        this.burst(64, 34, s * 0.7, 0.8, 3.4, "lowpass", 0.35);
      }
    }
    this.windFilter.frequency.setTargetAtTime(190 + k * 290, now, 0.3);

    // Smooth, tranquil mountain-air dive whoosh (deep rounded swell + airy whisper — zero harsh static)
    const plunge = Math.max(0, Math.min(1, descent / 52));
    const speedBoost = Math.max(0, Math.min(1, (speed - 52) / 78));
    const rush = Math.min(1, Math.max(dive * 0.9, plunge * 0.75) * (0.35 + speedBoost * 0.65));
    this.diveAir.gain.setTargetAtTime(rush * 0.19, now, 0.22);
    this.diveFilter.frequency.setTargetAtTime(280 + rush * 380 + speedBoost * 160, now, 0.24);
    this.diveSub.gain.setTargetAtTime(rush * 0.22, now, 0.26);
    this.diveSubFilter.frequency.setTargetAtTime(105 + rush * 125, now, 0.28);
    this.diveHarm.gain.setTargetAtTime(rush * 0.016, now, 0.32);
    this.diveHarmOsc.frequency.setTargetAtTime(196 + rush * 98, now, 0.35);

    // Soft hushed waterfalls
    const fall = Math.max(0, 1 - waterfallDist / 260);
    this.falls.gain.setTargetAtTime(fall * fall * 0.24, now, 0.38);

    if (this.muted) return;
    const regionChords = REGION_CHORDS[this.sceneRegion] ?? CHORDS;
    const padK = (this.sceneNight ? 0.72 : 1) * (1 - this.rainAmt * 0.25);
    this.chordT -= dt;
    if (this.chordT <= 0) {
      this.chordT = this.sceneRegion === 2 || this.sceneAbove ? 10.5 : 8.5;
      const c = regionChords[this.chord++ % regionChords.length];
      c.forEach((f, i) => {
        this.tone(f, "triangle", 0.022 * padK, 3.0, 6.8, false, 680, i * 0.16);
        this.tone(f * 1.003, "sine", 0.018 * padK, 3.2, 6.2, false, 0, i * 0.16);
      });
    }
    const musicGate = (1 - rush * 0.55) * (this.sceneAbove ? 0.8 : 1);
    this.pluckT -= dt * Math.max(0.25, musicGate);
    if (this.pluckT <= 0) {
      const scale = REGION_SCALES[this.sceneRegion] ?? PENTA;
      // Peaks are sparse and airy: sometimes rest a beat instead of playing.
      if ((this.sceneRegion === 2 || this.sceneAbove) && Math.random() < 0.38) {
        this.pluckT = 1.1 + Math.random() * 1.6;
      } else {
        const base = this.sceneRegion === 2 ? 2.4 : this.sceneRegion === 1 ? 1.9 : 1.6;
        this.pluckT = (base + Math.random() * 3.4) * (this.sceneNight ? 1.35 : 1);
        const f = scale[Math.floor(Math.random() * scale.length)];
        this.tone(f, "sine", 0.042 * musicGate * padK, 0.018, 1.9, true, 2100);
        this.tone(f * 2, "sine", 0.01 * musicGate * padK, 0.025, 0.85, false, 2000);
      }
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
