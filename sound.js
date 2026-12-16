// Every sound in the game is synthesized here at run time: no audio files,
// no samples, no borrowed melodies. Cues are mono buffers generated on first
// use (or pre-warmed when idle) and cached, several variations each. The
// score (three stereo stems on one clock) and the city ambience are rendered
// once, in small time-boxed steps, after the first gesture unlocks audio.
const rate = 24000;
const TAU = 2 * Math.PI;

// ----------------------------------------------------------------- toolkit
// A seeded noise source with a slow and a fast one-pole low-pass: rumble from
// the slow, crunch from fast - slow, hiss from white - fast.
function noiseSource(seed) {
  let s = seed >>> 0 || 1,
    slow = 0,
    fast = 0;
  const out = { white: 0, slow: 0, fast: 0 };
  return (kSlow = 0.055, kFast = 0.38) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const n = s / 2147483648 - 1;
    slow += kSlow * (n - slow);
    fast += kFast * (n - fast);
    out.white = n;
    out.slow = slow;
    out.fast = fast;
    return out;
  };
}
// Seeded uniform numbers in [0, 1) for composition and variation.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
const smooth = (a, b, x) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const bump = (x, centre, width) => Math.exp(-(((x - centre) / width) ** 2));
const mf = (m) => 440 * 2 ** ((m - 69) / 12);

// A state-variable filter (trapezoidal): low-pass, band-pass (unity peak in
// `band`) and high-pass from one run().
class SVF {
  constructor(fc = 1000, q = 0.7) {
    this.s1 = this.s2 = this.lp = this.bp = this.hp = this.band = 0;
    this.set(fc, q);
  }
  set(fc, q) {
    const g = Math.tan((Math.PI * Math.min(fc, rate * 0.45)) / rate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }
  run(x) {
    const v3 = x - this.s2,
      v1 = this.a1 * this.s1 + this.a2 * v3,
      v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1;
    this.s2 = 2 * v2 - this.s2;
    this.lp = v2;
    this.bp = v1;
    this.band = this.k * v1;
    this.hp = x - this.k * v1 - v2;
    return v2;
  }
}

// Band-limited single-cycle tables, one per timbre and harmonic count, so a
// note never aliases and costs one lookup per sample.
const TSIZE = 2048,
  tables = new Map();
const SPECTRA = {
  // Bowed strings: a bright saw with a gentle roll-off.
  saw: (k) => 1 / k ** 1.1,
  // Clarinet: strong odd harmonics, weak even ones.
  reed: (k) => (k % 2 ? 1 : 0.16) / k ** 0.95,
  // Flute: almost a sine with a little second and third.
  flute: (k) => [0, 1, 0.32, 0.12, 0.05, 0.03][k] ?? 0,
  // Horn: rich, darkened later by a filter that follows the breath.
  brass: (k) => 1 / k ** 0.8,
};
function wavetable(kind, f) {
  const count = Math.max(1, Math.min(48, Math.floor(10500 / f))),
    key = kind + count;
  let t = tables.get(key);
  if (!t) {
    t = new Float32Array(TSIZE + 1);
    const spec = SPECTRA[kind];
    for (let k = 1; k <= count; k++) {
      const a = spec(k);
      if (!a) continue;
      // sin(k x + k 1.3) by rotating a unit vector: no sin per sample.
      const c = Math.cos((TAU * k) / TSIZE),
        s = Math.sin((TAU * k) / TSIZE);
      let re = Math.cos(k * 1.3),
        im = Math.sin(k * 1.3);
      for (let i = 0; i < TSIZE; i++) {
        t[i] += a * im;
        const r2 = re * c - im * s;
        im = re * s + im * c;
        re = r2;
      }
    }
    let peak = 1e-6;
    for (let i = 0; i < TSIZE; i++) peak = Math.max(peak, Math.abs(t[i]));
    for (let i = 0; i < TSIZE; i++) t[i] /= peak;
    t[TSIZE] = t[0];
    tables.set(key, t);
  }
  return t;
}
const lookup = (t, p) => {
  const i = p | 0;
  return t[i] + (t[i + 1] - t[i]) * (p - i);
};
function normalize(out, peak) {
  let m = 1e-6;
  for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i]));
  const k = peak / m;
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}
// Soft saturation at a level set by the signal's own loudness, so a cue
// keeps its character whatever its raw scale, then a peak target.
function shape(out, drive, peak) {
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  const rms = Math.sqrt(sum / out.length) || 1,
    k = drive / (3 * rms);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * k);
  return normalize(out, peak);
}
const fadeEdges = (out, inS = 0.002, outS = 0.03) => {
  const a = Math.round(inS * rate),
    b = Math.round(outS * rate);
  for (let i = 0; i < a; i++) out[i] *= i / a;
  for (let i = 0; i < b; i++) out[out.length - 1 - i] *= i / b;
};

// ------------------------------------------------------------- instruments
// Each voice fills a block of samples per call and keeps its own state, so a
// renderer can stop between blocks and carry on in the next task.

// Plucked string (Karplus-Strong with an all-pass tuner): harp, pizzicato,
// double bass. t60 is the ring time, bright the pluck's edge 0..1.
class Pluck {
  constructor(f, { t60 = 1.5, bright = 0.5, body = 0, seed = 1 } = {}) {
    const N = rate / f - 0.5;
    this.n = Math.max(2, Math.floor(N - 0.1));
    const d = N - this.n;
    this.c = (1 - d) / (1 + d);
    this.buf = new Float32Array(this.n);
    this.g = 10 ** (-3 / (t60 * f));
    const noise = noiseSource(seed * 977 + 13);
    let lp = 0,
      mean = 0;
    const k = 0.15 + 0.8 * bright;
    for (let i = 0; i < this.n; i++) {
      lp += k * (noise().white - lp);
      this.buf[i] = lp;
      mean += lp / this.n;
    }
    for (let i = 0; i < this.n; i++) this.buf[i] -= mean;
    this.p = this.prev = this.x1 = this.y1 = 0;
    this.body = body;
    this.res = body ? new SVF(f < 120 ? 110 : 260, 1.4) : null;
    this.i = 0;
  }
  fill(out, count) {
    const { buf, n, g, c } = this;
    for (let j = 0; j < count; j++) {
      const v = buf[this.p],
        f = g * 0.5 * (v + this.prev);
      this.prev = v;
      const ap = c * f + this.x1 - c * this.y1;
      this.x1 = f;
      this.y1 = ap;
      buf[this.p] = ap;
      if (++this.p === n) this.p = 0;
      if (this.res) {
        this.res.run(v);
        out[j] = v + this.body * this.res.band;
      } else out[j] = v;
    }
  }
}

// String section: a few detuned saw voices with their own vibrato through a
// filter that opens with the bow. trem > 0 adds a bowed tremolo.
class Strings {
  constructor(f, len, { voices = 3, att = 0.35, rel = 0.5, bright = 0.4, trem = 0, seed = 1 } = {}) {
    const r = rng(seed * 31 + 7);
    this.t = wavetable("saw", f * 1.01);
    this.v = [];
    for (let i = 0; i < voices; i++)
      this.v.push({ p: r() * TSIZE, det: 1 + (r() - 0.5) * 0.011, rate: 4.4 + r() * 1.6, ph: r() * TAU, inc: 0 });
    Object.assign(this, { f, len, att, rel, bright, trem, i: 0, lp: new SVF(f * 3, 0.6) });
    this.noise = noiseSource(seed * 17 + 3);
    this.bow = new SVF(Math.min(4000, f * 4), 1.5);
  }
  fill(out, count) {
    const { v, t, f, len, att, rel, trem } = this,
      scale = 1 / v.length;
    for (let j = 0; j < count; j++) {
      const time = this.i++ / rate;
      if ((this.i & 15) === 1) {
        const env = Math.min(1, time / att);
        this.env = env * (time < len ? 1 : Math.exp((-4 * (time - len)) / rel));
        this.lp.set(f * (1.6 + 5 * this.bright * env) + 300, 0.65);
        const vib = smooth(0.1, 0.5, time);
        for (const o of v)
          o.inc = (f * o.det * (1 + 0.0045 * vib * Math.sin(TAU * o.rate * time + o.ph)) * TSIZE) / rate;
      }
      let s = 0;
      for (const o of v) {
        o.p += o.inc;
        if (o.p >= TSIZE) o.p -= TSIZE;
        s += lookup(t, o.p);
      }
      const n = this.noise();
      let y = this.lp.run(s * scale) + 0.05 * this.bow.run(n.white) * this.bow.k;
      if (trem) y *= 1 - trem * 0.45 * (1 + Math.sin(TAU * 12.5 * time + 2 * n.slow));
      out[j] = y * this.env;
    }
  }
}

// Woodwind (reed or flute) and horn: one table voice with breath noise at
// the onset, late vibrato and brightness that follows the breath.
class Wind {
  constructor(kind, f, len, { att = 0.05, rel = 0.12, vib = 0.006, bright = 0.6, seed = 1, ensemble = 1 } = {}) {
    this.t = wavetable(kind, f);
    this.kind = kind;
    Object.assign(this, { f, len, att, rel, vib, bright, i: 0 });
    const r = rng(seed * 13 + 5);
    this.v = [];
    for (let k = 0; k < ensemble; k++) this.v.push({ p: r() * TSIZE, det: 1 + (k ? (r() - 0.5) * 0.008 : 0) });
    this.lp = new SVF(f * 4, 0.7);
    this.breath = new SVF(Math.min(5000, f * (kind === "flute" ? 1 : 3)), kind === "flute" ? 4 : 1.2);
    this.noise = noiseSource(seed * 71 + 9);
    this.ph = r() * TAU;
  }
  fill(out, count) {
    const { t, f, len, att, rel, v } = this,
      horn = this.kind === "brass",
      flute = this.kind === "flute";
    for (let j = 0; j < count; j++) {
      const time = this.i++ / rate;
      if ((this.i & 15) === 1) {
        const a = Math.min(1, time / att);
        this.env = a * a * (3 - 2 * a) * (time < len ? 1 : Math.exp((-4 * (time - len)) / rel));
        const swell = horn ? 0.4 + 0.6 * Math.min(1, time / (att * 1.6)) : 1;
        this.lp.set(f * (1.2 + (horn ? 6 : 4) * this.bright * swell * this.env) + 200, 0.7);
        const scoop = horn ? 1 - 0.018 * Math.exp(-time * 30) : 1;
        this.inc =
          (f * scoop * (1 + this.vib * smooth(0.18, 0.5, time) * Math.sin(TAU * 5.2 * time + this.ph)) * TSIZE) / rate;
      }
      let s = 0;
      for (const o of v) {
        o.p += this.inc * o.det;
        if (o.p >= TSIZE) o.p -= TSIZE;
        s += lookup(t, o.p);
      }
      const n = this.noise(),
        chiff = (flute ? 0.12 : 0.05) + 0.5 * Math.exp(-time * 25);
      out[j] = this.env * (this.lp.run(s / v.length) + chiff * this.breath.run(n.white) * this.breath.k * 0.5);
    }
  }
}

// Struck bars and membranes as decaying modes: [ratio, amp, decay /s].
const MODES = {
  marimba: [[1, 1, 3.2], [3.93, 0.28, 9], [9.54, 0.08, 22]],
  celesta: [[1, 1, 2.2], [2.0, 0.22, 4], [3.0, 0.1, 9], [5.43, 0.05, 15]],
  timpani: [[1, 1, 1.4], [1.504, 0.55, 2], [1.742, 0.35, 2.6], [2.0, 0.25, 3.2], [2.245, 0.15, 4], [2.494, 0.1, 5]],
  clank: [[1, 1, 14], [2.71, 0.6, 18], [4.43, 0.45, 26], [6.1, 0.3, 34]],
  glass: [[1, 1, 30], [2.32, 0.5, 45], [4.25, 0.25, 70]],
  chime: [[1, 1, 2.6], [2.76, 0.35, 4.5], [5.4, 0.15, 8]],
};
class Modal {
  constructor(f, kind, { hard = 0.5, seed = 1 } = {}) {
    this.m = [];
    for (const [ratio, amp, decay] of MODES[kind]) {
      const w = (TAU * f * ratio) / rate;
      if (w >= Math.PI * 0.95) continue;
      const r = Math.exp(-decay / rate);
      this.m.push({ c: 2 * r * Math.cos(w), r2: r * r, y1: amp * r * Math.sin(w), y2: 0 });
    }
    this.noise = noiseSource(seed * 7 + 1);
    this.strike = new SVF(Math.min(9000, f * 3 + 2000 * hard), 0.8);
    this.hard = hard;
    this.i = 0;
  }
  fill(out, count) {
    for (let j = 0; j < count; j++) {
      const time = this.i++ / rate;
      let y = 0;
      for (const m of this.m) {
        const v = m.c * m.y1 - m.r2 * m.y2;
        m.y2 = m.y1;
        m.y1 = v;
        y += v;
      }
      if (time < 0.02) y += this.hard * 0.6 * this.strike.run(this.noise().white) * Math.exp(-time * 300);
      out[j] = y;
    }
  }
}

// Percussion with no fixed pitch: frame drum, taiko, brush, shaker,
// tambourine, woodblock and a cymbal swell, each from one formula.
class Drum {
  constructor(kind, { seed = 1, size = 1 } = {}) {
    Object.assign(this, { kind, size, i: 0, ph: 0 });
    this.noise = noiseSource(seed * 131 + 17);
    this.f1 = new SVF(...({
      frame: [900, 0.8],
      taiko: [500, 0.7],
      brush: [3200, 0.9],
      shaker: [6500, 1.2],
      tamb: [7600, 2.5],
      block: [1800, 6],
      swell: [5200, 0.7],
      crash: [4600, 0.6],
    }[kind] ?? [1000, 1]));
    this.f2 = new SVF(kind === "tamb" ? 10500 : 2400, kind === "tamb" ? 3 : 1);
  }
  fill(out, count) {
    const k = this.kind,
      s = this.size;
    for (let j = 0; j < count; j++) {
      const t = this.i++ / rate,
        n = this.noise();
      let y = 0;
      switch (k) {
        case "frame":
          this.ph += (TAU * (68 / s) * (1 + 0.5 * Math.exp(-t * 40))) / rate;
          y = Math.sin(this.ph) * Math.exp(-t * 11) + 0.35 * this.f1.run(n.white) * this.f1.k * Math.exp(-t * 35);
          break;
        case "taiko":
          this.ph += (TAU * (46 / s) * (1 + 0.6 * Math.exp(-t * 30))) / rate;
          y =
            1.2 * Math.tanh(1.6 * Math.sin(this.ph)) * Math.exp(-t * 5.5) +
            0.5 * this.f1.run(n.white) * Math.exp(-t * 20) +
            0.25 * n.slow * Math.exp(-t * 6);
          break;
        case "brush":
          y = this.f1.run(n.white) * this.f1.k * (Math.exp(-t * 28) + 0.4 * Math.exp(-Math.abs(t - 0.02) * 90));
          break;
        case "shaker":
          y = this.f1.run(n.white - n.fast) * this.f1.k * Math.sin(Math.PI * Math.min(1, t / 0.07)) ** 2;
          break;
        case "tamb": {
          this.f1.run(n.white);
          this.f2.run(n.white);
          y = (this.f1.band + 0.6 * this.f2.band) * Math.exp(-t * 16);
          break;
        }
        case "block":
          this.ph += (TAU * 1250 * s) / rate;
          y = (Math.sin(this.ph) + 0.4 * Math.sin(2.7 * this.ph)) * Math.exp(-t * 55) + 0.3 * this.f1.run(n.white) * this.f1.k * Math.exp(-t * 200);
          break;
        case "swell":
          // A suspended cymbal rolled up to the next downbeat.
          this.f1.run(n.white);
          y = this.f1.hp * (t / s) ** 2.2;
          break;
        case "crash":
          this.f1.run(n.white);
          y = this.f1.hp * (Math.exp(-t * 2.2) * 0.7 + Math.exp(-t * 12) * 0.6) * (1 + 0.3 * Math.sin(TAU * 7.3 * t));
          break;
      }
      out[j] = y;
    }
  }
}

// Stereo hall reverb (parallel combs and series all-passes, a pair each
// side), run over a loop with its own tail primed from the loop's end so the
// seam carries its reverb too. Yields while it works.
function* hall(L, R, wet, size = 1) {
  const N = L.length,
    combs = [1031, 1103, 1187, 1259].map((d, k) => [Math.round(d * size), Math.round((d + 23 + 7 * k) * size)]),
    lines = combs.map(([a, b]) => [new Float32Array(a), new Float32Array(b)]),
    store = combs.map(() => [0, 0]),
    pos = combs.map(() => [0, 0]),
    aps = [557, 331].map((d) => [new Float32Array(d), new Float32Array(d + 13)]),
    apPos = aps.map(() => [0, 0]),
    fb = 0.8,
    damp = 0.3,
    preN = Math.round(0.022 * rate),
    pre = new Float32Array(preN);
  let pp = 0;
  const step = (x, write, i) => {
    const d = pre[pp];
    pre[pp] = x;
    if (++pp === preN) pp = 0;
    let l = 0,
      r = 0;
    for (let c = 0; c < 4; c++)
      for (let s = 0; s < 2; s++) {
        const line = lines[c][s],
          p = pos[c][s],
          y = line[p];
        store[c][s] = y * (1 - damp) + store[c][s] * damp;
        line[p] = d + store[c][s] * fb;
        pos[c][s] = p + 1 === line.length ? 0 : p + 1;
        if (s) r += y;
        else l += y;
      }
    for (let a = 0; a < 2; a++)
      for (let s = 0; s < 2; s++) {
        const line = aps[a][s],
          p = apPos[a][s],
          b = line[p],
          x2 = s ? r : l,
          y = b - 0.5 * x2;
        line[p] = x2 + 0.5 * b;
        apPos[a][s] = p + 1 === line.length ? 0 : p + 1;
        if (s) r = y;
        else l = y;
      }
    if (write) {
      L[i] += wet * 0.2 * l;
      R[i] += wet * 0.2 * r;
    }
  };
  const prime = Math.min(N, Math.round(3 * rate)),
    dry = (i) => 0.5 * (L[i] + R[i]);
  let start = performance.now();
  for (let i = N - prime; i < N; i++) step(dry(i), false, i);
  yield;
  // Writing in place: read the dry sample before its wet is added.
  for (let i = 0; i < N; i++) {
    step(dry(i), true, i);
    if ((i & 2047) === 0 && performance.now() - start > 8) {
      yield;
      start = performance.now();
    }
  }
}

// The instrument models, shared with music.js (the carols).
export { Pluck, Strings, Wind, Modal, Drum, SVF, noiseSource, rng, mf, smooth };

function finish(steps) {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
export const renderAmbient = () => finish(ambientSteps());

// ------------------------------------------------------------- dinosaur voice
// PLAYER-27: an original, synthesized roar with a large animal's scale (no
// recordings, no samples). Layers, all from one model of a huge throat:
// - a deep chest growl: a slow, very rough pulse (a third of the voice's
//   pitch) through the body's low resonances, which also rolls the voice;
// - the bellow: glottal pulses with jitter, shimmer and period doubling
//   through five low, close formants (a vocal tract many times a lion's)
//   that open with the jaw, driven into soft saturation by effort;
// - rasp: breath noise pulsed by each cycle, strongest at the onset and the
//   peak, and a torn noise edge on top (no tones, so nothing siren-like);
// - a breath taper: a low exhale through the closing jaws after the voice.
// Each seed varies pitch (+-6%), effort and the wander of the pitch. The
// mouth follows dinosaur.js startRoar: wide 0.34 s after the event (a bark
// 0.12 s), held, shut by 2.3 s (0.85 s); the voice ends as the jaws close.
const BELLOWS = [
  // 0: the signature roar, head to the sky.
  { dur: 1.75, f0: [76, 112, 68], chest: 0.34, tract: 1, rasp: 0.65, growl: 0.8, open: 1, bright: 1 },
  // 1: deep and long, low and forward.
  { dur: 1.8, f0: [56, 82, 50], chest: 0.36, tract: 0.84, rasp: 0.55, growl: 1, open: 0.85, bright: 0.8 },
  // 2: higher and harsher, to the side.
  { dur: 1.7, f0: [96, 146, 86], chest: 0.31, tract: 1.14, rasp: 0.85, growl: 0.6, open: 1.12, bright: 1.2 },
  // 3: a short bark.
  { dur: 0.5, f0: [92, 126, 78], chest: 0.33, tract: 1.04, rasp: 0.8, growl: 0.7, open: 1, bright: 1.1, bark: true },
  // 4: a groggy growl through barely parted jaws (falling asleep).
  { dur: 1.0, f0: [50, 60, 44], chest: 0.5, tract: 0.88, rasp: 0.35, growl: 1.15, open: 0.3, bright: 0.6, low: true },
  // 5: the last call before sleep: a full start that runs out of breath.
  { dur: 1.3, f0: [72, 100, 46], chest: 0.35, tract: 0.94, rasp: 0.55, growl: 0.85, open: 0.9, bright: 0.9, fade: true },
];
const TAIL = 0.55;

// A smooth random curve in -1..1 with knots `hz` per second.
function wander(seed, hz) {
  const r = rng(seed),
    knots = [];
  return (t) => {
    const x = t * hz,
      i = x | 0;
    while (knots.length < i + 2) knots.push(r() * 2 - 1);
    const u = x - i,
      w = 0.5 - 0.5 * Math.cos(Math.PI * u);
    return knots[i] + (knots[i + 1] - knots[i]) * w;
  };
}

// Rosenberg glottal flow 0..1 at phase p (0..1) with open quotient oq.
const flow = (p, oq) => {
  const tp = 0.66 * oq;
  return p < tp ? 0.5 * (1 - Math.cos((Math.PI * p) / tp)) : p < oq ? Math.cos((0.5 * Math.PI * (p - tp)) / (oq - tp)) : 0;
};

function* roarVoice(v, out, seed) {
  const r = rng(seed * 977 + 13),
    pitchK = 0.94 + 0.12 * r(),
    effort = 0.85 + 0.3 * r(),
    noise = noiseSource(seed * 7717 + 5),
    jit = rng(seed * 331 + 1),
    drift = wander(seed * 59 + 3, 5),
    shake = wander(seed * 83 + 7, 11),
    rough = wander(seed * 17 + 2, 3),
    F = [new SVF(), new SVF(), new SVF(), new SVF(), new SVF()],
    nasal = new SVF(210, 2),
    hiss = new SVF(2400, 1.3),
    chestA = new SVF(130, 0.9),
    chestB = new SVF(62, 1.6),
    breathLP = new SVF(800, 0.7),
    hp = new SVF(42, 0.7),
    top = new SVF(4200 * v.bright, 0.7),
    dur = v.dur,
    sTract = v.tract * pitchK ** 0.3;
  // Formant base, spread with the jaw, and weights: a vocal tract several
  // times a lion's, so the formants sit low and close together.
  const FB = [260, 640, 1350, 2300, 3300],
    FO = [300, 380, 360, 300, 200],
    FQ = [2.6, 3.6, 4.6, 5.5, 6],
    FW = [1, 0.8, 0.42, 0.22, 0.1];
  let p = 0,
    pc = 0,
    odd = false,
    cycF = 1,
    cycA = 1,
    cycC = 1,
    cycCA = 1,
    gPrev = 0,
    o = 0,
    f = v.f0[0],
    A = 0,
    rasp = 0,
    chaos = 0,
    breath = 0,
    peak = 0;
  for (let i = 0; i < out.length; i++) {
    if (i % 4000 === 3999) yield;
    const t = i / rate,
      n = noise(0.02, 0.3);
    if ((i & 15) === 0) {
      // The mouth, in step with dinosaur.js: wide by 0.34 s (a bark 0.12 s),
      // held through the trembling peak, shut as the voice ends.
      if (v.bark) o = smooth(0, 0.1, t) * (1 - 0.85 * smooth(0.22, 0.62, t));
      else if (v.low) o = 0.12 + 0.88 * bump(t, 0.45, 0.32);
      else o = (0.18 + 0.82 * smooth(0.04, 0.34, t)) * (1 - 0.85 * smooth(dur - (v.fade ? 0.9 : 0.45), dur + 0.2, t));
      o *= v.open;
      // Loudness: a quick raspy onset, swelling as the jaws reach wide, a
      // slowly tiring peak, then the voice stops and the breath runs on.
      const swell = v.bark ? 1 : 0.6 + 0.4 * smooth(0.02, 0.36, t);
      A =
        Math.min(1, t / 0.022) *
        swell *
        (1 - 0.18 * smooth(0.4, dur, t)) *
        (1 + 0.06 * shake(t)) *
        (v.fade ? 1 - 0.85 * smooth(0.4, dur, t) : 1) *
        (1 - smooth(dur - (v.bark ? 0.12 : 0.28), dur, t));
      // Pitch: up into the peak, a tired fall at the end, a slow wander and
      // a fine effort tremor (irregular: no siren-like vibrato).
      const lift = smooth(0, v.bark ? 0.1 : 0.4, t),
        fall = smooth(dur * (v.fade ? 0.3 : 0.55), dur + 0.1, t);
      f = (v.f0[0] + (v.f0[1] - v.f0[0]) * lift - (v.f0[1] - v.f0[2]) * fall) * pitchK * (1 + 0.035 * drift(t) + 0.012 * shake(t));
      // Effort: chaos in the folds (jitter, period doubling) and rasp, at
      // the onset and the peak of the call.
      peak = v.bark ? bump(t, 0.14, 0.14) : bump(t, 0.62, 0.45);
      chaos = (0.04 + 0.16 * peak * effort + 0.06 * Math.max(0, rough(t))) * (0.5 + v.rasp);
      rasp = v.rasp * effort * (0.25 + 0.9 * bump(t, 0.06, 0.1) + 0.55 * peak);
      for (let k = 0; k < 5; k++) F[k].set((FB[k] + FO[k] * o) * sTract * (k > 1 ? v.bright ** 0.5 : 1), FQ[k]);
      hiss.set(2300 * sTract * v.bright, 1.2);
      breath = smooth(dur - 0.3, dur, t) * Math.exp(-4.2 * Math.max(0, t - dur));
      breathLP.set(400 + 900 * o, 0.7);
    }
    // The main voice, one glottal cycle at a time.
    p += (f * cycF) / rate;
    if (p >= 1) {
      p -= 1;
      odd = !odd;
      cycF = 1 + (jit() - 0.5) * 2 * chaos;
      cycA = (1 + (jit() - 0.5) * 0.5 * v.rasp) * (odd ? 1 : 1 - (0.25 + 0.5 * peak) * v.rasp);
    }
    const oq = 0.45 + 0.3 * o,
      g = flow(p, oq),
      dg = ((g - gPrev) * rate) / (f * 4);
    gPrev = g;
    // The chest: a slower, very rough source a third of the voice's pitch.
    // Its pulses also roll the main voice (the rolling growl of the call).
    pc += (f * v.chest * cycC) / rate;
    if (pc >= 1) {
      pc -= 1;
      cycC = 1 + (jit() - 0.5) * 0.16;
      cycCA = 0.7 + 0.6 * jit();
    }
    const gc = flow(pc, 0.6) * cycCA,
      roll = 1 - 0.75 * v.growl + 0.75 * v.growl * 2.4 * gc;
    // Turbulence: breath noise pulsed by each cycle, through the same tract.
    const aspir = n.white * (0.12 + g) * rasp,
      exc = (dg * cycA + 1.4 * aspir) * roll * A + 0.06 * n.white * breath;
    let tract = 0;
    for (let k = 0; k < 5; k++) {
      F[k].run(exc);
      tract += FW[k] * F[k].band;
    }
    nasal.run(exc);
    tract += (0.9 - 0.7 * Math.min(1, o)) * nasal.band;
    hiss.run(n.white * (0.1 + g) * roll);
    // A torn, raspy edge (noise, not a tone) over the top at the onset and
    // the peak.
    const edge = hiss.band * rasp * 0.55 * A;
    // The chest growl: low resonances of the body.
    chestA.run(gc - 0.4);
    chestB.run(gc - 0.4);
    const chest = (0.9 * chestA.lp + 0.6 * chestB.band) * A * (0.6 + 0.6 * v.growl);
    // Breath taper: a low exhale through the closing jaws, rattling as the
    // folds settle.
    breathLP.run(n.white);
    const exhale = breathLP.lp * breath * (1 + 0.8 * gc) * 0.3;
    // A throat driven hard: soft saturation scaled with effort.
    const drive = 1 + 0.8 * effort * (0.4 + peak);
    const y = Math.tanh(drive * 1.2 * tract) / drive + edge + 0.7 * chest + exhale;
    // Dark on top: a large animal, heard from a distance.
    top.run(y);
    hp.run(top.lp);
    out[i] = hp.hp;
  }
  // A firm, unclipped level: scaled by the call's own loudness, then a
  // soft knee that rounds the onset's peaks to stay under 0.9.
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] * out[i];
  const k = 0.36 / (Math.sqrt(sum / out.length) || 1),
    a = Math.round(0.001 * rate),
    b = Math.round(0.04 * rate);
  for (let i = 0; i < out.length; i++)
    out[i] = 0.9 * Math.tanh((out[i] * k) / 0.9) * Math.min(1, i / a, (out.length - 1 - i) / b);
}
export const BELLOW_SECONDS = BELLOWS.map((b) => b.dur + TAIL);

// ------------------------------------------------------------- sound effects
// Adds fn(dt) into out from t0 for dur seconds (grains, impacts, tinkles).
function grain(out, t0, dur, fn) {
  const s = Math.round(t0 * rate),
    n = Math.min(out.length - s, Math.round(dur * rate));
  for (let i = Math.max(0, -s); i < n; i++) out[s + i] += fn(i / rate);
}
// A struck resonant body (glass, metal, stone) added at t0.
function strike(out, t0, f, kind, amp, hard = 0.5, seed = 1) {
  const m = new Modal(f, kind, { hard, seed }),
    s = Math.round(t0 * rate),
    slowest = Math.min(...MODES[kind].map((x) => x[2])),
    block = new Float32Array(Math.max(0, Math.min(out.length - s, Math.round((rate * 6.5) / slowest))));
  if (block.length <= 0) return;
  m.fill(block, block.length);
  for (let i = 0; i < block.length; i++) out[s + i] += amp * block[i];
}
// A membrane-like thump: a falling sine with a noisy edge.
function thump(out, t0, f, amp, decay, seed = 1, drop = 0.6) {
  const noise = noiseSource(seed),
    bp = new SVF(f * 12, 0.9);
  let ph = 0;
  grain(out, t0, Math.min(1.6, 7 / decay), (t) => {
    ph += (TAU * f * (1 + drop * Math.exp(-t * 35))) / rate;
    const n = noise();
    bp.run(n.white);
    return amp * (Math.tanh(1.8 * Math.sin(ph)) * Math.exp(-t * decay) + 0.5 * bp.band * Math.exp(-t * decay * 4));
  });
}
// Scattered debris: short bright clicks whose density follows `when` (a
// function of 0..1 returning a time) and fade with time.
function debris(out, r, count, when, lo, hi, amp, seed) {
  for (let k = 0; k < count; k++) {
    const t0 = when(r()),
      f = lo + (hi - lo) * r(),
      a = amp * (0.3 + 0.7 * r()) * Math.exp(-t0 * 0.8),
      d = 0.004 + 0.012 * r(),
      noise = noiseSource(seed * 97 + k),
      bp = new SVF(f, 2 + 4 * r());
    grain(out, t0, d * 6, (t) => {
      bp.run(noise().white);
      return a * bp.band * Math.exp(-t / d);
    });
  }
}
// Shaped noise layer over the whole cue: fn(t, n) -> sample.
function* layer(out, seed, fn, kSlow = 0.05, kFast = 0.38) {
  const noise = noiseSource(seed);
  for (let i = 0; i < out.length; i++) {
    if (i % 4000 === 3999) yield;
    out[i] += fn(i / rate, noise(kSlow, kFast));
  }
}

// Duration of each cue (s). Most have several seeded variations: the game
// asks for "name" and play() picks "name#k".
const DURATION = {
  thud: 1.3,
  footfall: 0.95,
  step0: 0.26,
  step1: 0.24,
  step2: 0.28,
  crack1: 1.9,
  crack2: 2.3,
  crack: 1.9,
  collapse: 4.2,
  hit: 0.6,
  miss: 0.35,
  score: 0.7,
  mount: 0.7,
  dismount: 0.6,
  wheel: 2,
  snore: 1.7,
  breath: 1.3,
  water: 1.7,
  freeze: 1.6,
  win: 3.4,
  lose: 3.6,
  // DC34: the London Eye breaking free (game.js eyeLaunch).
  eyesnap: 1.6,
  eyeroll: 6.2,
  secret: 1.5,
};
export const VARIANTS = { bellow0: 2, bellow1: 2, bellow2: 2, bellow3: 2, footfall: 4, thud: 2, crack1: 2, crack2: 2, collapse: 2, hit: 3, miss: 2, score: 4, water: 2, step0: 1 };

function* cueSynth(cue, out, seed) {
  const r = rng(seed * 7919 + cue.length * 131 + cue.charCodeAt(0)),
    dur = out.length / rate;
  switch (cue) {
    case "footfall":
    case "thud": {
      // A giant foot on paving: a gritty contact, a chest-deep body that
      // falls in pitch, a knock a phone speaker can play, the ground's
      // rumble and grit and packed snow scattering after.
      const big = cue === "thud" ? 1 : 0,
        f0 = (big ? 30 : 34) + 6 * r(),
        knockF = 100 + 35 * r(),
        lp = new SVF(big ? 120 : 150, 0.7),
        contact = new SVF(1600 + 900 * r(), 1.1),
        snow = new SVF(2400 + 800 * r(), 0.9);
      let ph = 0,
        ph2 = 0;
      yield* layer(out, seed * 31 + 7, (t, n) => {
        ph += (TAU * f0 * (1 + 1.1 * Math.exp(-t * 26))) / rate;
        ph2 += (TAU * knockF * (1 + 0.45 * Math.exp(-t * 40))) / rate;
        lp.run(n.white);
        contact.run(n.white);
        snow.run(n.white - n.fast);
        const on = Math.min(1, t / 0.003);
        return (
          on * Math.tanh(2.4 * Math.sin(ph)) * Math.exp(-t * (big ? 4.8 : 6.5)) +
          0.6 * Math.sin(ph2) * Math.exp(-t * 19) +
          1.1 * contact.band * Math.exp(-t * 70) +
          (big ? 3.2 : 2.4) * lp.lp * Math.min(1, t / 0.015) * Math.exp(-t * (big ? 2.4 : 3.6)) +
          0.4 * snow.band * Math.exp(-t * 14) * (1 + Math.sin(TAU * 31 * t + 4 * n.slow))
        );
      });
      debris(out, r, big ? 46 : 22, (u) => 0.015 + u * u * (big ? 0.7 : 0.4), 1400, 5200, big ? 0.3 : 0.24, seed);
      shape(out, 1.4, 0.88);
      break;
    }
    case "step0":
    case "step1":
    case "step2": {
      // A person's footfall in packed snow: soft thump and a squeaky crunch.
      const f = cue === "step0" ? 62 : cue === "step1" ? 74 : 55,
        bp = new SVF(2200, 1.3);
      let ph = 0;
      yield* layer(out, seed + f, (t, n) => {
        ph += (TAU * (f + 40 * Math.exp(-40 * t))) / rate;
        bp.run(n.white);
        return Math.sin(ph) * Math.exp(-15 * t) + 0.8 * bp.band * Math.exp(-30 * t) * (1 + 0.8 * Math.sin(260 * t));
      });
      shape(out, 1, 0.7);
      break;
    }
    case "crack":
    case "crack1":
    case "crack2": {
      // One section of a building breaking away: a stone fracture, a groan
      // of the frame, windows bursting, chunks landing from height and a
      // trickle of grit. The second break is bigger and deeper.
      const big = cue === "crack2" ? 1.35 : 1,
        hp = new SVF(1500, 0.7),
        groan = new SVF(110, 6),
        dust = new SVF(160, 0.7);
      let gph = 0;
      const gf = 70 + 30 * r();
      yield* layer(out, seed * 13 + 3, (t, n) => {
        hp.run(n.white);
        dust.run(n.white);
        gph += (TAU * gf * (1 + 0.06 * Math.sin(TAU * 13 * t) + 0.5 * n.slow)) / rate;
        return (
          1.1 * hp.hp * Math.exp(-t * 55) +
          0.5 * Math.tanh(2 * Math.sin(gph)) * bump(t, 0.14, 0.12) * big +
          0.55 * hp.hp * bump(t, 0.07, 0.04) +
          1.6 * big * dust.lp * smooth(0.25, 0.5, t) * Math.exp(-Math.max(0, t - 0.5) * 2.4)
        );
      });
      // Fracture pings in the masonry.
      for (let k = 0; k < 5; k++) strike(out, r() * 0.03, 600 + 2400 * r(), "clank", 0.12, 0.8, seed + k);
      // Glass bursting: many short high tinkles, densest at the start.
      const panes = Math.round(22 * big);
      for (let k = 0; k < panes; k++) {
        strike(out, 0.03 + 0.55 * r() ** 1.6, 2600 + 6500 * r(), "glass", 0.05 + 0.08 * r(), 0.9, seed * 3 + k);
        if (k % 8 === 7) yield;
      }
      // Chunks landing below, the first ones heaviest.
      const chunks = big > 1 ? 4 : 3;
      for (let k = 0; k < chunks; k++)
        thump(out, 0.38 + k * (0.17 + 0.1 * r()), (55 + 30 * r()) / big, (1 - k * 0.18) * 0.9, 11, seed * 5 + k);
      yield;
      debris(out, r, Math.round(70 * big), (u) => 0.4 + 1.3 * u ** 1.7, 900, 4200, 0.18, seed + 77);
      yield;
      yield;
      shape(out, 1.3, 0.88);
      break;
    }
    case "collapse": {
      // The final hit: the whole structure goes. A crack that tears through,
      // a cascade of glass, a roar of grinding concrete over floors pancaking
      // one after another, a sub boom, then a long rain of debris and a few
      // last bricks tumbling.
      const lp = new SVF(170, 0.7),
        mid = new SVF(420, 0.6),
        hiss = new SVF(3000, 0.6),
        grind = noiseSource(seed * 3 + 1);
      yield* layer(out, seed * 17 + 9, (t, n) => {
        lp.run(n.white);
        mid.run(n.white);
        hiss.run(n.white);
        const g = grind(0.002, 0.01),
          swell = smooth(0, 0.5, t) * Math.exp(-Math.max(0, t - 2.2) * 1.3),
          rough = 1 + 1.2 * g.slow * 20;
        return (
          1.2 * hiss.hp * Math.exp(-t * 30) +
          4.2 * lp.lp * swell * rough +
          1.5 * mid.band * swell * rough +
          0.25 * hiss.hp * smooth(0.4, 1.2, t) * Math.exp(-Math.max(0, t - 1.5) * 1.1)
        );
      });
      for (let k = 0; k < 6; k++) strike(out, r() * 0.04, 500 + 2200 * r(), "clank", 0.13, 0.8, seed + k);
      for (let k = 0; k < 60; k++) {
        strike(out, 0.04 + 1.6 * r() ** 1.8, 2400 + 7000 * r(), "glass", 0.04 + 0.07 * r(), 0.9, seed * 11 + k);
        if (k % 8 === 7) yield;
      }
      // Floors landing, faster and faster.
      let tf = 0.32;
      for (let k = 0; k < 7; k++) {
        thump(out, tf, 38 + 16 * r(), 1.1 - k * 0.07, 6.5, seed * 7 + k, 0.8);
        tf += 0.48 * 0.8 ** k + 0.05 * r();
        yield;
      }
      // The sub boom of the first landing.
      grain(out, 0.32, 2, (t) => 0.9 * Math.tanh(2 * Math.sin(TAU * (26 + 14 * Math.exp(-t * 8)) * t)) * Math.exp(-t * 2.2) * Math.min(1, t / 0.01));
      yield;
      debris(out, r, 170, (u) => 0.3 + 3.6 * u ** 1.5, 700, 4600, 0.3, seed + 99);
      yield;
      for (let k = 0; k < 6; k++) thump(out, 2.3 + 1.4 * r(), 120 + 90 * r(), 0.25, 18, seed * 19 + k, 0.3);
      yield;
      shape(out, 1.35, 0.92);
      break;
    }
    case "hit": {
      // A stomp landing on something: a solid crunch, a metal or stone
      // clank in it and grit; no tone, so it never reads as a beep.
      thump(out, 0, 62 + 18 * r(), 1, 10, seed * 3, 0.8);
      strike(out, 0.002, 380 + 260 * r(), "clank", 0.35, 0.9, seed * 5);
      const hp = new SVF(2000, 0.7);
      yield* layer(out, seed * 23 + 1, (t, n) => {
        hp.run(n.white);
        return 0.9 * hp.hp * Math.exp(-t * 60) + 0.5 * (n.fast - n.slow) * Math.exp(-t * 26);
      });
      debris(out, r, 14, (u) => 0.01 + u * 0.25, 1500, 4500, 0.14, seed + 5);
      shape(out, 1.3, 0.85);
      break;
    }
    case "miss": {
      // A foot slapping snow: a dull pat and a powdery crunch.
      const bp = new SVF(1300 + 400 * r(), 0.9);
      let ph = 0;
      yield* layer(out, seed * 29 + 3, (t, n) => {
        ph += (TAU * (64 + 30 * Math.exp(-t * 30))) / rate;
        bp.run(n.white);
        return 0.6 * Math.sin(ph) * Math.exp(-t * 18) + 0.7 * bp.band * Math.exp(-t * 16) * (1 + 0.7 * Math.sin(TAU * 37 * t + 3 * n.slow));
      });
      shape(out, 1, 0.7);
      break;
    }
    case "score": {
      // Two soft marimba notes from the score's mode; four pairs to vary.
      const pairs = [[74, 81], [77, 84], [76, 81], [79, 86]][seed % 4];
      strike(out, 0, mf(pairs[0]), "marimba", 0.5, 0.4, seed);
      strike(out, 0.085, mf(pairs[1]), "marimba", 0.55, 0.4, seed + 1);
      normalize(out, 0.6);
      break;
    }
    case "mount": {
      // Climbing onto the wheeled rig: a creak of the deck taking the weight,
      // a clunk and the wheels beginning to rumble.
      const creak = new SVF(500, 8),
        lp = new SVF(200, 0.7);
      let ph = 0;
      yield* layer(out, seed * 3 + 11, (t, n) => {
        const u = t / dur;
        ph += (TAU * (180 + 90 * u + 40 * n.slow)) / rate;
        creak.run(Math.sign(Math.sin(ph)) * (0.5 + n.white * 0.5));
        lp.run(n.white);
        return 0.25 * creak.band * bump(t, 0.12, 0.08) + 1.8 * lp.lp * smooth(0.3, 0.7, t);
      });
      thump(out, 0.22, 85, 0.8, 16, seed);
      strike(out, 0.23, 310, "clank", 0.25, 0.7, seed);
      shape(out, 1.1, 0.75);
      break;
    }
    case "dismount": {
      // Off the rig: the rumble rolls away, a hop and a clank.
      const lp = new SVF(200, 0.7);
      yield* layer(out, seed * 5 + 13, (t, n) => {
        lp.run(n.white);
        return 1.8 * lp.lp * (1 - smooth(0, 0.35, t));
      });
      thump(out, 0.3, 75, 0.7, 14, seed);
      strike(out, 0.31, 360, "clank", 0.3, 0.8, seed + 2);
      shape(out, 1.1, 0.72);
      break;
    }
    case "wheel": {
      // Big wheels rolling on paving: tyre rumble, a bearing whirr and a
      // knock at each paving joint; rendered long and crossfaded into its
      // own start so the loop has no seam.
      const lp = new SVF(260, 0.6),
        bp = new SVF(900, 1.2);
      let ph = 0;
      yield* layer(out, seed * 7 + 1, (t, n) => {
        lp.run(n.white);
        bp.run(n.white);
        ph += (TAU * 118) / rate;
        return 2.2 * lp.lp + 0.18 * bp.band + 0.06 * Math.sin(ph) * (1 + 0.3 * Math.sin(ph * 0.5));
      });
      for (let k = 0; k < 8; k++) thump(out, k * 0.25 + 0.02 * r(), 140 + 30 * r(), 0.22, 30, seed + k, 0.3);
      const F = Math.round(0.25 * rate),
        N = out.length - F;
      for (let i = 0; i < F; i++) out[i] = out[i] * (i / F) + out[N + i] * (1 - i / F);
      shape(out, 1, 0.7);
      return out.subarray(0, N);
    }
    case "snore": {
      // A sleeping giant breathing in: the soft palate flapping at about
      // 28 Hz over a slow, low hum.
      const lp = new SVF(500, 1.4);
      let ph = 0;
      yield* layer(out, seed * 3 + 7, (t, n) => {
        const u = t / dur,
          env = Math.sin(Math.PI * u) ** 1.5,
          flap = 0.5 + 0.5 * Math.sin(TAU * (26 + 5 * u) * t + 2 * n.slow);
        ph += (TAU * (46 + 6 * u)) / rate;
        lp.run(n.white);
        return env * flap * (1.4 * lp.lp + 0.25 * Math.tanh(2 * Math.sin(ph)));
      });
      shape(out, 1.1, 0.7);
      break;
    }
    case "breath": {
      // A long, soft exhale.
      const lp = new SVF(700, 0.7);
      yield* layer(out, seed * 5 + 3, (t, n) => {
        const env = Math.sin(Math.PI * Math.min(1, (t / dur) * 1.1)) ** 2;
        lp.run(n.white);
        return env * (1.3 * lp.lp + 0.15 * (n.fast - n.slow));
      });
      shape(out, 1, 0.6);
      break;
    }
    case "water": {
      // The fire engine's jet: a pump surge, a ragged high-pressure hiss,
      // the stream splashing down, then droplets pattering.
      const jet = new SVF(2600 + 600 * r(), 0.8),
        splash = new SVF(700, 0.8),
        pump = new SVF(90, 2);
      yield* layer(out, seed * 11 + 5, (t, n) => {
        const env = smooth(0, 0.08, t) * (1 - smooth(dur - 0.5, dur, t)),
          ragged = 1 + 0.5 * n.slow * 6 + 0.25 * Math.sin(TAU * 19 * t + 4 * n.slow);
        jet.run(n.white);
        splash.run(n.fast - n.slow);
        pump.run(n.white);
        return (
          env * (0.9 * jet.band * ragged + 0.9 * splash.band * smooth(0.12, 0.3, t)) +
          2.5 * pump.band * Math.exp(-t * 7) +
          0.6 * jet.band * Math.exp(-t * 30)
        );
      });
      // Droplets: tiny upward chirps.
      for (let k = 0; k < 26; k++) {
        const t0 = 0.5 + (dur - 0.55) * r(),
          f = 1200 + 2200 * r(),
          a = 0.06 + 0.06 * r();
        grain(out, t0, 0.06, (t) => a * Math.sin(TAU * f * (1 + 6 * t) * t) * Math.exp(-t * 70));
      }
      shape(out, 1.1, 0.78);
      break;
    }
    case "freeze": {
      // A calming, cold shimmer: frost crackling in and a soft cluster of
      // glassy chimes over a gentle airy swell.
      const air = new SVF(1800, 0.7);
      yield* layer(out, seed * 13 + 1, (t, n) => {
        air.run(n.white - n.fast);
        return 0.5 * air.band * Math.sin(Math.PI * Math.min(1, t / dur)) ** 2;
      });
      debris(out, r, 50, (u) => 0.02 + u * 0.9, 3500, 8000, 0.08, seed + 3);
      [86, 90, 93, 98, 102].forEach((m, k) => strike(out, 0.08 + k * 0.11, mf(m), "chime", 0.12, 0.2, seed + k));
      shape(out, 0.9, 0.65);
      break;
    }
    case "eyesnap": {
      // DC34: the London Eye's rim tearing off its spindle. A shearing
      // crack, big struck girders ringing out of tune, bolts pinging away,
      // a sub boom as the weight drops onto the rim and sparks fizzing.
      const hp = new SVF(2400, 0.7),
        tear = new SVF(900, 3),
        fizz = new SVF(5200, 0.8);
      yield* layer(out, seed * 41 + 5, (t, n) => {
        hp.run(n.white);
        tear.run(n.white);
        fizz.run(n.white - n.fast);
        return (
          1.4 * hp.hp * Math.exp(-t * 45) +
          0.9 * tear.band * bump(t, 0.05, 0.05) * (1 + Math.sin(TAU * 63 * t)) +
          0.35 * fizz.band * smooth(0.02, 0.1, t) * Math.exp(-t * 2.6) * (0.6 + 0.4 * Math.sin(TAU * 17 * t + 5 * n.slow))
        );
      });
      // Girders: low, inharmonic and long; then the higher bracket pings.
      [62, 87, 118, 171].forEach((f, k) => strike(out, 0.004 + 0.012 * k, f * (1 + 0.04 * r()), "clank", 0.34 - 0.05 * k, 0.95, seed + k));
      yield;
      for (let k = 0; k < 9; k++) strike(out, 0.03 + 0.5 * r() ** 1.4, 1300 + 3600 * r(), "clank", 0.05 + 0.06 * r(), 0.9, seed * 3 + k);
      yield;
      thump(out, 0.09, 30 + 6 * r(), 1.1, 3.6, seed * 7, 0.9);
      grain(out, 0.09, 1.4, (t) => 0.7 * Math.tanh(2.2 * Math.sin(TAU * (24 + 18 * Math.exp(-t * 7)) * t)) * Math.exp(-t * 2.4) * Math.min(1, t / 0.008));
      debris(out, r, 60, (u) => 0.03 + 1.2 * u ** 1.6, 2800, 7200, 0.16, seed + 11);
      yield;
      shape(out, 1.35, 0.92);
      break;
    }
    case "eyeroll": {
      // DC34: the freed wheel. A descending groan of the rim twisting free,
      // then a heavy rolling rumble whose beat (each spoke and pod passing
      // the ground) quickens as it accelerates, punctuated by kerb and
      // bollard impacts, all receding down the promenade: darker, quieter,
      // a little lower (Doppler) and wetter over five seconds.
      const groan = new SVF(260, 7),
        groan2 = new SVF(520, 9),
        rumble = new SVF(140, 0.7),
        grit = new SVF(1100, 0.9);
      let gph = 0,
        rot = 0;
      yield* layer(out, seed * 53 + 9, (t, n) => {
        // Groan: a scraped, bowed tone falling from ~150 to ~38 Hz.
        const gf = 38 + 112 * Math.exp(-t * 1.6) + 6 * n.slow;
        gph += (TAU * gf) / rate;
        const saw = (gph / TAU) % 1;
        groan.run(2 * saw - 1 + 0.3 * n.white);
        groan2.run(2 * saw - 1);
        const genv = smooth(0.08, 0.3, t) * Math.exp(-Math.max(0, t - 0.5) * 1.5);
        // Rolling: rotation rate grows (0.3 -> 1.6 beats per 0.25 s).
        const speed = smooth(0.4, 3.2, t),
          beatHz = 1.2 + 6.2 * speed;
        rot += (TAU * beatHz) / rate;
        rumble.run(n.white);
        grit.run(n.white - n.slow);
        const beat = 0.55 + 0.45 * Math.max(0, Math.sin(rot)) ** 3,
          renv = smooth(0.35, 1.1, t);
        return (
          genv * (0.55 * Math.tanh(3 * groan.band) + 0.25 * groan2.band) +
          renv * beat * (3.4 * rumble.lp + 0.5 * grit.band * (0.4 + speed)) +
          renv * 0.12 * Math.tanh(2 * Math.sin(rot * 6)) * speed
        );
      });
      // Impacts: the rim hitting kerbs, benches and bollards as it goes.
      for (let k = 0, at = 0.75; at < dur - 0.6; k++) {
        thump(out, at, 40 + 22 * r(), 0.75 + 0.3 * r(), 7, seed * 9 + k, 0.7);
        strike(out, at + 0.003, 140 + 260 * r(), "clank", 0.18 + 0.1 * r(), 0.85, seed * 13 + k);
        if (r() < 0.45) debris(out, r, 10, (u) => at + 0.02 + 0.35 * u, 1500, 5200, 0.12, seed * 17 + k);
        at += 0.32 + 0.55 * r();
        yield;
      }
      // Recession: from 1 s on, level falls with distance, the highs go
      // first and a long, dark tail of the street's echo is left.
      shape(out, 1.2, 0.9);
      const lp = new SVF(6000, 0.6),
        tap = new Float32Array(Math.round(0.11 * rate));
      let echo = 0,
        w = 0;
      for (let i = 0; i < out.length; i++) {
        if (i % 6000 === 5999) yield;
        const t = i / rate,
          far = smooth(1, dur - 0.2, t),
          dist = 1 + 5 * far * far;
        if (i % 32 === 0) lp.set(6000 * Math.exp(-2.9 * far), 0.6);
        lp.run(out[i]);
        const dry = lp.lp / dist;
        echo = 0.6 * tap[w] + dry;
        tap[w] = echo;
        w = (w + 1) % tap.length;
        out[i] = dry + echo * 0.35 * far;
      }
      fadeEdges(out, 0.001, 0.4);
      normalize(out, 0.9);
      break;
    }
    case "secret": {
      // DC34: a secret found: a bright rising celesta arpeggio over a soft
      // glassy shimmer, distinct from the score's marimba pairs.
      const air = new SVF(3200, 0.8);
      yield* layer(out, seed * 7 + 2, (t, n) => {
        air.run(n.white - n.fast);
        return 0.18 * air.band * Math.sin(Math.PI * Math.min(1, t / dur)) ** 2;
      });
      [79, 83, 86, 91, 95].forEach((m, k) => strike(out, k * 0.075, mf(m), "celesta", 0.3 + 0.03 * k, 0.35, seed + k));
      [98, 103].forEach((m, k) => strike(out, 0.42 + k * 0.05, mf(m), "chime", 0.12, 0.25, seed + 9 + k));
      normalize(out, 0.62);
      break;
    }
    case "win":
    case "lose":
      yield* stinger(cue === "win", out, seed);
      break;
  }
  return out;
}

// Orchestral stingers in the score's own instruments.
function* stinger(win, out, seed) {
  const L = new Float32Array(out.length),
    R = new Float32Array(out.length),
    block = new Float32Array(1024),
    notes = [];
  const put = (t, len, pan, gain, voice) => notes.push({ t, len, pan, gain, voice });
  if (win) {
    // A timpani roll swells into a bright D major chord: horns with the
    // theme's head, strings, a harp run up and a cymbal crash.
    for (let h = 0; h < 14; h++) put(h * 0.04, 1.2, 0, 0.08 + 0.025 * h, new Modal(mf(38), "timpani", { hard: 0.3, seed: h }));
    put(0.56, 2.2, 0, 0.6, new Modal(mf(38), "timpani", { hard: 0.6, seed: 99 }));
    put(0.56, 2.8, 0.3, 0.3, new Drum("crash", { seed }));
    [[0.56, 62], [0.74, 66], [0.92, 69], [1.1, 74]].forEach(([t, m], k) =>
      put(t, 3.2 - t, -0.15, 0.2, new Wind("brass", mf(m), (k === 3 ? 2.9 : 3.0) - t - 0.3, { att: 0.05, rel: 0.4, bright: 0.85, ensemble: 2, seed: k })),
    );
    for (const m of [62, 66, 69, 74, 78]) for (const pan of [-0.5, 0.5]) put(0.56, 2.9, pan, 0.07, new Strings(mf(m), 2.3, { att: 0.12, rel: 0.6, bright: 0.5, seed: m + pan * 10 }));
    [62, 66, 69, 74, 78, 81, 86, 90].forEach((m, k) => put(0.56 + k * 0.045, 2.4, -0.4, 0.12, new Pluck(mf(m), { t60: 2.2, bright: 0.5, body: 0.5, seed: k })));
    put(0.56, 2.6, 0, 0.32, new Pluck(mf(38), { t60: 1.4, bright: 0.3, body: 1, seed: 5 }));
  } else {
    // Low strings sink A - F - D under a clarinet sigh; a soft timpani and
    // a dark sustain to finish.
    [[0, 57], [0.7, 53], [1.4, 50]].forEach(([t, m], k) => {
      const len = (k === 2 ? 3.3 : 0.9) - t * (k === 2 ? 1 : 0);
      for (const pan of [-0.4, 0.4]) put(t, len + 0.6, pan, 0.12, new Strings(mf(m - 12), len, { att: 0.15, rel: 0.6, bright: 0.3, seed: k * 5 + pan * 10 }));
    });
    [[0.15, 0.6, 69], [0.75, 0.6, 65], [1.35, 1.4, 62], [2.0, 0.9, 61], [2.5, 0.8, 62]].forEach(([t, len, m], k) =>
      put(t, len + 0.3, 0.3, 0.13, new Wind("reed", mf(m - 12), len, { att: 0.08, rel: 0.25, vib: 0.006, bright: 0.4, seed: k })),
    );
    put(1.4, 2.2, 0, 0.45, new Modal(mf(38), "timpani", { hard: 0.25, seed }));
    put(1.4, 2.2, 0, 0.3, new Pluck(mf(38), { t60: 1.6, bright: 0.2, body: 1, seed: 3 }));
    for (const m of [50, 53, 57]) put(1.4, 2.2, 0, 0.05, new Wind("brass", mf(m - 12), 1.6, { att: 0.5, rel: 0.5, bright: 0.4, ensemble: 2, seed: m }));
  }
  for (const e of notes) {
    const gl = e.gain * Math.cos(((e.pan + 1) * Math.PI) / 4),
      gr = e.gain * Math.sin(((e.pan + 1) * Math.PI) / 4);
    let pos = Math.round(e.t * rate);
    let left = Math.min(Math.round(e.len * rate), out.length - pos);
    while (left > 0) {
      const n = Math.min(block.length, left);
      e.voice.fill(block, n);
      for (let j = 0; j < n; j++, pos++) {
        L[pos] += block[j] * gl;
        R[pos] += block[j] * gr;
      }
      left -= n;
    }
    yield;
  }
  yield* hall(L, R, 0.35);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (L[i] + R[i]);
  fadeEdges(out, 0.001, 0.25);
  normalize(out, 0.85);
}

// ------------------------------------------------------------- city ambience
// A 20 s stereo loop of a winter square: a distant traffic bed, cars and a
// bus passing across with engine harmonics, tyre roar and Doppler, a
// murmuring crowd, footsteps in snow, a pigeon flock taking off and two far
// horns. Everything is placed so the loop's crossfaded seam is quiet.
export function* ambientSteps() {
  const SEC = 20,
    N = SEC * rate,
    F = Math.round(0.8 * rate),
    L = new Float32Array(N + F),
    R = new Float32Array(N + F),
    bedL = noiseSource(4242),
    bedR = noiseSource(4243),
    lpL = new SVF(140, 0.6),
    lpR = new SVF(140, 0.6),
    farL = new SVF(600, 0.5),
    farR = new SVF(650, 0.5);
  // Vehicles: centre time, speed m/s, closest distance m, firing Hz, sign of
  // travel, kind.
  const cars = [
    [2.2, 11, 14, 38, 1, "car"],
    [6.4, 9, 22, 30, -1, "car"],
    [9.6, 8, 18, 21, 1, "bus"],
    [13.4, 12, 16, 44, -1, "car"],
    [17.2, 10, 25, 34, 1, "car"],
  ].map(([tc, v, d, fire, dir, kind], k) => ({
    tc, v, d, fire, dir, kind,
    ph: 0,
    t: wavetable("brass", fire * 3),
    tyre: new SVF(800, 0.8),
    body: new SVF(kind === "bus" ? 240 : 380, 1.3),
    noise: noiseSource(900 + k),
  }));
  let start = performance.now();
  for (let i = 0; i < N + F; i++) {
    if ((i & 1023) === 0 && performance.now() - start > 8) {
      yield;
      start = performance.now();
    }
    const t = i / rate,
      a = bedL(0.02, 0.2),
      b = bedR(0.02, 0.2);
    // Traffic bed: a slow-breathing low rumble and far tyre hiss.
    const breathe = 1 + 0.3 * Math.sin((TAU * t) / 10) + 0.15 * Math.sin((TAU * t) / 4 + 1);
    lpL.run(a.white);
    lpR.run(b.white);
    farL.run(a.white);
    farR.run(b.white);
    let l = breathe * (1.2 * lpL.lp + 0.05 * farL.bp),
      r = breathe * (1.2 * lpR.lp + 0.05 * farR.bp);
    for (const c of cars) {
      let dt = t - c.tc;
      if (dt > SEC / 2) dt -= SEC;
      if (dt < -SEC / 2) dt += SEC;
      if (Math.abs(dt) > 6) continue;
      const x = c.dir * c.v * dt,
        dist = Math.hypot(x, c.d),
        gain = (c.d / dist) ** 1.6 * (c.kind === "bus" ? 1.2 : 1),
        // Approaching (x and travel opposite) raises the pitch.
        doppler = 343 / (343 + (c.dir * x * c.v) / dist),
        pan = x / dist,
        n = c.noise();
      c.ph += (c.fire * doppler * TSIZE) / rate;
      if (c.ph >= TSIZE) c.ph -= TSIZE;
      const engine = lookup(c.t, c.ph) * (c.kind === "bus" ? 1 + 0.4 * Math.sin(c.ph * 0.0015) : 1);
      if ((i & 31) === 0) c.tyre.set(700 * doppler, 0.7);
      c.tyre.run(n.white);
      c.body.run(engine);
      const y = gain * (0.12 * c.body.band + 0.06 * engine + 0.22 * c.tyre.band);
      l += y * Math.sqrt(0.5 * (1 - pan));
      r += y * Math.sqrt(0.5 * (1 + pan));
    }
    L[i] = l;
    R[i] = r;
  }
  yield;
  // Crowd murmur: several voices as noise through formants that hop each
  // syllable, phrases with pauses, spread left to right.
  for (let v = 0; v < 6; v++) {
    const rr = rng(50 + v),
      noise = noiseSource(700 + v),
      f1 = new SVF(500, 4),
      f2 = new SVF(1400, 5),
      pan = -0.8 + (1.6 * v) / 5,
      gl = Math.sqrt(0.5 * (1 - pan)),
      gr = Math.sqrt(0.5 * (1 + pan)),
      pitch = 110 + 90 * rr();
    let next = 0,
      syll = 0.2,
      on = 0,
      phrase = rr() * 3,
      ph = 0;
    for (let i = 0; i < N + F; i++) {
      const t = i / rate;
      if (t >= next) {
        syll = 0.1 + 0.14 * rr();
        next = t + syll;
        f1.set(350 + 550 * rr(), 4);
        f2.set(1000 + 1200 * rr(), 5);
        if (t > phrase) phrase = t + 1.5 + 3 * rr() + (rr() < 0.4 ? 1.2 : 0);
      }
      const speaking = t < phrase - 0.6 ? 1 : 0,
        env = speaking * Math.sin((Math.PI * (t - next + syll)) / syll) ** 2;
      on += 0.002 * (env - on);
      ph += (TAU * pitch * (1 + 0.1 * Math.sin(TAU * 0.7 * t + v))) / rate;
      const src = 0.6 * noise().white + 0.4 * Math.tanh(4 * Math.sin(ph));
      f1.run(src);
      f2.run(src);
      const y = 0.035 * env * (f1.band + 0.6 * f2.band);
      L[i] += y * gl;
      R[i] += y * gr;
      if ((i & 4095) === 0 && performance.now() - start > 8) {
        yield;
        start = performance.now();
      }
    }
  }
  // Footsteps crunching past, a pigeon flock, two far horns.
  const add = (t0, dur, pan, fn) => {
    const s = Math.round(t0 * rate),
      gl = Math.sqrt(0.5 * (1 - pan)),
      gr = Math.sqrt(0.5 * (1 + pan));
    for (let i = 0; i < dur * rate && s + i < N + F; i++) {
      const y = fn(i / rate);
      L[s + i] += y * gl;
      R[s + i] += y * gr;
    }
  };
  const rr = rng(77),
    crunch = new SVF(2300, 1);
  for (let k = 0; k < 16; k++) {
    const t0 = 0.5 + k * 0.56 + 0.06 * rr(),
      pan = -0.7 + k * 0.07,
      noise = noiseSource(3000 + k);
    add(t0, 0.18, pan, (t) => {
      crunch.run(noise().white);
      return 0.05 * crunch.band * Math.exp(-t * 22) * (1 + Math.sin(TAU * 40 * t));
    });
  }
  yield;
  const wings = new SVF(900, 0.8),
    wn = noiseSource(31);
  add(11.8, 1.6, 0.5, (t) => {
    wings.run(wn().white);
    const flap = Math.max(0, Math.sin(TAU * (11 - 3 * t) * t)) ** 3;
    return 0.12 * wings.band * flap * Math.exp(-t * 1.6);
  });
  const hornLP = new SVF(1100, 0.7);
  for (const [t0, len, f, pan] of [
    [4.2, 0.14, 415, -0.6],
    [4.42, 0.2, 415, -0.6],
    [15.6, 0.4, 349, 0.7],
  ])
    add(t0, len, pan, (d) => {
      const tone = Math.tanh(3 * Math.sin(TAU * f * d)) + 0.7 * Math.tanh(3 * Math.sin(TAU * f * 1.26 * d));
      return 0.035 * Math.min(1, d / 0.01, (len - d) / 0.03) * hornLP.run(tone);
    });
  // Crossfade the overhang into the start so the loop is seamless.
  for (let i = 0; i < F; i++) {
    const g = i / F;
    L[i] = L[i] * g + L[N + i] * (1 - g);
    R[i] = R[i] * g + R[N + i] * (1 - g);
  }
  const outL = L.slice(0, N),
    outR = R.slice(0, N);
  let m = 1e-6;
  for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(outL[i]), Math.abs(outR[i]));
  for (let i = 0; i < N; i++) {
    outL[i] *= 0.55 / m;
    outR[i] *= 0.55 / m;
  }
  return [outL, outR];
}

// A generator over a cue's synthesis (returns the samples); synthesize()
// runs it to the end. "name#k" is variation k of a cue.
export function* synthesizeSteps(name) {
  const [cue, k] = String(name).split("#"),
    seed = (+k || 0) + 1;
  const bellow = /^(?:roar|bellow)([0-5])$/.exec(cue) ?? (cue === "roar" ? [0, "0"] : null);
  if (bellow) {
    const v = BELLOWS[+bellow[1]],
      samples = new Float32Array(Math.ceil((v.dur + TAIL) * rate));
    yield* roarVoice(v, samples, seed);
    return samples;
  }
  if (DURATION[cue]) {
    const samples = new Float32Array(Math.ceil(DURATION[cue] * rate));
    const out = yield* cueSynth(cue, samples, seed);
    return out ?? samples;
  }
  return legacy(cue);
}
export const synthesize = (cue) => finish(synthesizeSteps(cue));

function legacy(cue) {
  // The intro's prop sounds (vehicle landing "scooter" and others), also
  // used pitched up for darts.
  const small = cue === "scooter";
  const duration = small ? 0.29 : 0.39;
  const samples = new Float32Array(Math.ceil(duration * rate));
  let seed = 8419,
    phase = 0,
    filtered = 0,
    fast = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    filtered += 0.055 * (noise - filtered);
    fast += 0.38 * (noise - fast);
    const edge = Math.min(1, t / 0.009, (duration - t) / 0.024);
    phase += (2 * Math.PI * (small ? 101 : 47 + 82 * Math.exp(-31 * t))) / rate;
    const thump = 0.72 * Math.sin(phase) * Math.exp(-17 * t);
    const crunch = (fast - filtered) * Math.exp(-11 * t) * (1 + 0.65 * Math.sin(116 * t));
    const metal = 0.2 * Math.sin(2 * Math.PI * (small ? 617 : 347) * t) * Math.exp(-15 * t);
    samples[i] = edge * Math.tanh(thump + crunch + metal) * 0.77;
  }
  return samples;
}

// Bed levels per phase: [calm, drive, tension, ambience]. In a round the
// tension stem rises with the action and the last half minute.
const BEDS = {
  preview: [0.5, 0, 0, 0.5],
  waiting: [0.5, 0, 0, 0.5],
  intro: [0.42, 0.28, 0, 0.55],
  play: [0.32, 0.72, 0, 0.4],
  end: [0, 0, 0, 0.28],
  outro: [0.45, 0, 0, 0.3],
};
// While paused each bed keeps this share: the theme stays, the chase rests.
const PAUSE_DIM = [0.55, 0.2, 0.12, 0.4];
const STEMS = ["calm", "drive", "tension", "ambient"];
// Cues pre-rendered when the page is idle after unlock, so the first roar or
// splash never stalls a frame.
const WARM = [
  "footfall#0", "bellow0#0", "hit#0", "crack1#0", "footfall#1", "thud#0", "crack2#0", "collapse#0",
  "footfall#2", "footfall#3", "bellow1#0", "bellow2#0", "bellow3#0", "bellow0#1", "hit#1", "hit#2", "crack1#1", "crack2#1",
  "water#0", "freeze", "score#0", "score#1", "miss#0", "thud#1", "collapse#1", "water#1", "score#2",
  "score#3", "miss#1", "win", "lose", "bellow1#1", "bellow2#1", "bellow3#1", "bellow4", "bellow5",
  // DC34: last, so they never hold up the round's own cues.
  "eyesnap", "eyeroll", "secret",
];

// PLAYER-21 WORLD: the audio buttons' labels. sound.js imports nothing,
// so Node and music-worker.js (via music.js) never pull in i18n or the
// locales; arena.js hands in i18n's t() with translateAudio(t). Until then,
// and outside the page, the English strings below are used.
const AUDIO_EN = {
  "world.sound_mute": "Mute sound",
  "world.sound_enable": "Enable sound",
  "world.music_on": "Music on",
  "world.music_off": "Music off",
  "world.music_turn_off": "Turn music off",
  "world.music_turn_on": "Turn music on",
};
let t = (key) => AUDIO_EN[key] ?? key;
const relabels = new Set();
export function translateAudio(fn) {
  if (typeof fn !== "function") return;
  t = fn;
  for (const relabel of relabels) relabel();
}

export function introAudio(button, invited) {
  const Context = window.AudioContext || window.webkitAudioContext;
  const store = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  let context,
    master,
    sfx,
    reverbIn,
    musicMix,
    musicSwitch,
    duckMusic,
    duckAmbient,
    enabled = !invited,
    musicOn = store?.getItem("dc-music") !== "off",
    nextCue = 0,
    paused = false,
    phase = "preview",
    phaseEvents = false,
    outroTimer = 0;
  const buffers = new Map(),
    voices = new Set(),
    beds = { calm: null, drive: null, tension: null, ambient: null, rendering: false },
    times = [0.275, 0.495, 0.59],
    // Last time (ms) each cooldown key fired.
    stamps = new Map();
  // The looping wheel voice while rolling, and the snore/breath schedule.
  let wheelVoice = null,
    // DC34: the runaway Eye's roll, resumable across a pause:
    // { voice, start (context s), offset (s into the cue), level }.
    eyeRoll = null,
    sleepNext = 0,
    sleepSnore = true,
    // PLAYER-18: when the sleep scene began (ms) and its next beat.
    sleepStart = 0,
    sleepBeat = 0,
    stepCount = 0,
    // Action heat 0..1 (roars, hits, collapses) and seconds of round played.
    heat = 0,
    roundTime = 0,
    played = 0,
    tension = 0;

  function label() {
    button.textContent = t(enabled ? "world.sound_mute" : "world.sound_enable");
    button.setAttribute("aria-pressed", String(enabled));
    musicLabel();
  }
  function musicLabel() {
    const b = document.getElementById("music");
    if (!b) return;
    // Matches index.html: the label states the current setting.
    const text = t(musicOn ? "world.music_on" : "world.music_off");
    b.setAttribute("aria-pressed", String(musicOn));
    b.setAttribute("aria-label", t(musicOn ? "world.music_turn_off" : "world.music_turn_on"));
    b.dataset.music = musicOn ? "on" : "off";
    // Plain text buttons get a label; buttons built from icons keep theirs.
    if (!b.firstElementChild) b.textContent = text;
    b.disabled = !Context;
  }
  // Stops one-off cues and the wheel loop; the music and ambience beds stay.
  function stop() {
    wheelVoice = null;
    eyeRoll = null;
    sleepNext = 0;
    if (!context) return;
    const now = context.currentTime;
    for (const voice of voices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, 0.004);
      try {
        voice.source.stop(now + 0.02);
      } catch {}
    }
    voices.clear();
  }
  // A stereo city-square impulse: two decorrelated noise tails that darken
  // as they decay. A ConvolverNode needs the context's own sample rate
  // (48 or 44.1 kHz), so the tail is generated at that rate, with the noise
  // filters scaled to keep the same colour.
  function impulse(seconds) {
    const sr = context.sampleRate,
      length = Math.round(seconds * sr),
      ir = context.createBuffer(2, length, sr),
      kSlow = 1 - Math.exp((-0.083 * rate) / sr),
      kFast = 1 - Math.exp((-0.916 * rate) / sr);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c),
        noise = noiseSource(77 + c * 1000);
      for (let i = 0; i < length; i++) {
        const t = i / sr,
          n = noise(kSlow, kFast),
          dark = t / seconds;
        data[i] = ((1 - dark) * n.fast + dark * n.slow * 3) * Math.exp((-4.5 * t) / seconds) * Math.min(1, t / 0.012);
      }
    }
    return ir;
  }
  function build() {
    context = new Context({ latencyHint: "interactive" });
    master = context.createGain();
    master.gain.value = 0.62;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.25;
    master.connect(limiter).connect(context.destination);
    sfx = context.createGain();
    sfx.connect(master);
    // A short city-square reverb for the roar, collapses and stingers,
    // connected by the first background job (setting a convolver's buffer
    // is slow work on the main thread).
    reverbIn = context.createGain();
    musicMix = context.createGain();
    duckMusic = context.createGain();
    musicSwitch = context.createGain();
    musicSwitch.gain.value = musicOn ? 1 : 0;
    musicMix.connect(duckMusic).connect(musicSwitch).connect(master);
    // The carols get a little of the square's reverb (after the switch, so
    // music off silences it too).
    const musicSend = context.createGain();
    musicSend.gain.value = 0.3;
    musicSwitch.connect(musicSend).connect(reverbIn);
    duckAmbient = context.createGain();
    duckAmbient.connect(master);
  }
  function unlock() {
    if (!enabled || !Context) return;
    try {
      if (!context) build();
      if (context.state !== "running" && !document.hidden)
        context.resume().catch(() => {});
      master.gain.setTargetAtTime(0.62, context.currentTime, 0.05);
      prepareBeds();
    } catch {
      enabled = false;
      label();
    }
  }
  // Renders the beds and warms the cues one small task at a time.
  function prepareBeds() {
    if (beds.rendering) return;
    beds.rendering = true;
    // Each job is a function, or a generator stepped once per task.
    const bed = (key, steps) =>
      function* () {
        let r;
        while (!(r = steps.next()).done) yield;
        beds[key] = toBuffer(r.value);
        startBeds();
      };
    const reverb = () => {
      const convolver = context.createConvolver(),
        wet = context.createGain();
      convolver.buffer = impulse(1.6);
      wet.gain.value = 0.55;
      reverbIn.connect(convolver).connect(wet).connect(master);
    };
    const warm = (name) =>
      function* () {
        if (buffers.has(name)) return;
        const steps = synthesizeSteps(name);
        let r;
        while (!(r = steps.next()).done) yield;
        if (!buffers.has(name)) buffers.set(name, toBuffer(r.value));
      };
    // The carols (music.js, loaded only now): their notes are rendered in
    // a worker so the main thread does no synthesis; without workers they
    // are rendered here, one note per task. Playback starts once all are in.
    const music = function* () {
      let mod = null,
        failed = false;
      import("./music.js").then(
        (m) => (mod = m),
        (error) => {
          failed = true;
          console.warn("audio", error);
        },
      );
      while (!mod && !failed) yield;
      if (failed) return;
      const band = mod.createMusic(context, musicMix),
        got = new Set();
      band.setQuiet(() => !musicOn || !enabled);
      for (const key of ["calm", "drive", "tension"]) loops[key] = { gain: band.stems[key].node };
      let worker = null,
        done = false;
      const take = (n) => {
        got.add(`${n.inst}:${n.key}`);
        band.add(n.inst, n.key, n.data);
      };
      try {
        worker = new Worker(new URL("./music-worker.js", import.meta.url), { type: "module" });
        worker.onmessage = (event) => {
          if (event.data.done) {
            done = true;
            worker.terminate();
          } else take(event.data);
        };
        worker.onerror = (event) => {
          event.preventDefault?.();
          worker?.terminate();
          worker = null;
        };
      } catch {
        worker = null;
      }
      while (worker && !done) yield;
      if (!done) {
        const rest = mod.noteList().filter(([inst, key]) => !got.has(`${inst}:${key}`));
        for (const n of mod.renderNotes(rest)) {
          take(n);
          yield;
        }
      }
      band.start();
      levels(1.2);
    };
    const jobs = [reverb, music, bed("ambient", ambientSteps()), ...WARM.map(warm)];
    let running = null;
    const next = () => {
      try {
        if (!running) {
          const job = jobs.shift();
          if (!job) return;
          const r = job();
          if (r && typeof r.next === "function") running = r;
        }
        if (running && running.next().done) running = null;
      } catch (error) {
        console.warn("audio", error);
        running = null;
      }
      setTimeout(next, 16);
    };
    setTimeout(next, 0);
  }
  // Mono samples or a stereo [left, right] pair to an AudioBuffer.
  function toBuffer(data) {
    const pair = Array.isArray(data) ? data : [data],
      b = context.createBuffer(pair.length, pair[0].length, rate);
    pair.forEach((d, c) => b.copyToChannel(d, c));
    return b;
  }
  // Loops start together at one clock; drive joins in sync once rendered.
  let bedClock = 0;
  const loops = {};
  function startBeds() {
    if (!context) return;
    const now = context.currentTime + 0.05;
    if (!bedClock) bedClock = now;
    for (const key of STEMS) {
      const bus = key === "ambient" ? duckAmbient : musicMix;
      if (loops[key] || !beds[key]) continue;
      const source = context.createBufferSource(),
        gain = context.createGain();
      source.buffer = beds[key];
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(bus);
      const length = beds[key].duration,
        offset = ((now - bedClock) % length + length) % length;
      source.start(now, offset);
      loops[key] = { source, gain };
    }
    levels(0.8);
  }
  function levels(tau = 0.6) {
    if (!context) return;
    const now = context.currentTime,
      target = BEDS[phase] ?? BEDS.preview,
      lift = phase === "play" ? tension : 0;
    STEMS.forEach((key, k) => {
      const l = loops[key];
      if (!l) return;
      // The action pushes the chase a little and brings in the tension stem.
      let value = target[k] + (k === 1 ? 0.15 * lift : k === 2 ? 0.62 * lift : k === 0 ? -0.1 * lift : 0);
      if (paused) value *= PAUSE_DIM[k];
      l.gain.gain.cancelScheduledValues(now);
      l.gain.gain.setTargetAtTime(Math.max(0, value), now, tau);
    });
  }
  // Tension from the action (decays over ~8 s) and the last half minute of
  // the round, checked four times a second; levels move only on a change.
  function heatUp(amount) {
    heat = Math.min(1, heat + amount);
  }
  setInterval(() => {
    if (phase !== "play" || paused) return;
    played += 0.25;
    heat *= Math.exp(-0.25 / 8);
    const left = roundTime ? roundTime - played : 90,
      late = roundTime ? 1 - smooth(10, 35, left) : 0,
      next = Math.min(1, 0.6 * late + 0.75 * heat);
    if (Math.abs(next - tension) > 0.03) {
      tension = next;
      levels(1.6);
    }
  }, 250);
  // Briefly lowers the music (and a little ambience) under a big sound.
  function duck(depth, hold) {
    if (!context) return;
    const now = context.currentTime;
    for (const [node, d] of [
      [duckMusic, depth],
      [duckAmbient, 0.5 + depth / 2],
    ]) {
      const g = node.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.setTargetAtTime(d, now, 0.03);
      g.setTargetAtTime(1, now + hold, 0.4);
    }
  }
  function setPhase(value, detail) {
    if (!value || value === phase) return;
    const prior = phase;
    phase = value;
    clearTimeout(outroTimer);
    if (value === "play" && prior !== "play") {
      roundTime = Number(detail?.time) > 0 ? Number(detail.time) : 0;
      played = heat = tension = 0;
    }
    if (value === "end" && prior !== "end") {
      stinger(detail);
      outroTimer = setTimeout(() => {
        if (phase === "end") {
          phase = "outro";
          levels(1.5);
        }
      }, 3800);
    }
    if (value !== "play") paused = false;
    levels(value === "play" ? 0.4 : 0.8);
  }
  function stinger(detail = {}) {
    const result = String(detail.result ?? ""),
      role = detail.role ?? document.body?.dataset.role ?? "";
    if (!/wins?/i.test(result)) return;
    const dinoWon = /dino/i.test(result),
      mine = role === "dino" ? dinoWon : !dinoWon;
    duck(0.2, 2.5);
    if (live()) play(mine ? "win" : "lose", 1, 0.95, false, 0.35);
  }
  window.addEventListener("dc-phase", (event) => {
    phaseEvents = true;
    const d = event.detail ?? {};
    if (typeof d.paused === "boolean") setPaused(d.paused);
    setPhase(d.phase, d);
  });
  window.addEventListener("dc-pause", (event) => setPaused(!!event.detail?.paused));
  function setPaused(on) {
    if (paused === !!on) return;
    paused = !!on;
    if (paused) {
      // Silence motion sounds: the roller loop and any footfall ringing on.
      if (wheelVoice) stopWheel();
      pauseEye();
      if (context) {
        const now = context.currentTime;
        for (const voice of voices)
          if (voice.name === "footfall" || /^step/.test(voice.name)) {
            voice.gain.gain.setTargetAtTime(0, now, 0.02);
            try {
              voice.source.stop(now + 0.1);
            } catch {}
          }
      }
    }
    else resumeEye();
    levels(0.25);
  }
  // DC34: the Eye's roll stops with the game and carries on from the same
  // point on resume, in step with the wheel (eyeElapsed pauses too).
  function pauseEye() {
    if (!eyeRoll?.voice || !context) return;
    const now = context.currentTime,
      v = eyeRoll.voice;
    eyeRoll.offset += (now - eyeRoll.start) * v.source.playbackRate.value;
    eyeRoll.voice = null;
    v.gain.gain.setTargetAtTime(0, now, 0.02);
    try {
      v.source.stop(now + 0.1);
    } catch {}
  }
  function resumeEye() {
    if (!eyeRoll || eyeRoll.voice || !live()) return;
    const length = buffer("eyeroll").duration;
    if (eyeRoll.offset >= length - 0.05) {
      eyeRoll = null;
      return;
    }
    eyeRoll.voice = play("eyeroll", 1, eyeRoll.level, false, 0.3, eyeRoll.offset);
    eyeRoll.start = context.currentTime;
    const v = eyeRoll.voice,
      roll = eyeRoll;
    v.source.addEventListener("ended", () => {
      if (roll.voice === v && eyeRoll === roll) eyeRoll = null;
    });
  }
  // Whether bodies are moving in play: not paused, in the intro or round.
  const moving = () => !paused && (phase === "play" || phase === "intro");
  // Without SIM's dc-phase events, gameplay sounds mean a round is on.
  function gameplay() {
    if (!phaseEvents && phase !== "play") setPhase("play");
  }

  function setEnabled(on) {
    enabled = on;
    label();
    if (enabled) {
      unlock();
    } else {
      stop();
      if (context) {
        master.gain.setTargetAtTime(0, context.currentTime, 0.03);
        setTimeout(() => {
          if (!enabled && context.state === "running") context.suspend().catch(() => {});
        }, 150);
      }
    }
  }
  function setMusic(on) {
    musicOn = on;
    store?.setItem("dc-music", on ? "on" : "off");
    musicLabel();
    if (context) musicSwitch.gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.12);
    if (on) unlock();
  }
  button.hidden = !Context;
  button.onclick = () => setEnabled(!enabled);
  // #music is UI's button; it may appear after this runs, so delegate.
  document.addEventListener("click", (event) => {
    if (event.target?.closest?.("#music")) setMusic(!musicOn);
  });
  new MutationObserver(() => {
    const b = document.getElementById("music");
    if (b && b.dataset.music !== (musicOn ? "on" : "off")) musicLabel();
  }).observe(document.body ?? document.documentElement, { childList: true, subtree: true });
  relabels.add(label);
  label();
  // Any first gesture unlocks audio so the lobby has its music.
  const gesture = () => {
    if (enabled) unlock();
    if (context?.state === "running") {
      for (const type of ["pointerdown", "keydown", "touchend"])
        window.removeEventListener(type, gesture, true);
    }
  };
  for (const type of ["pointerdown", "keydown", "touchend"])
    window.addEventListener(type, gesture, true);
  document.addEventListener("visibilitychange", () => {
    if (!context) return;
    if (document.hidden) {
      stop();
      context.suspend().catch(() => {});
    } else if (enabled) context.resume().catch(() => {});
  });
  window.addEventListener("pagehide", () => {
    stop();
    context?.suspend().catch(() => {});
  });
  // Whether a cue may sound now: unmuted, unlocked and the page in view.
  const live = () => enabled && context?.state === "running" && !document.hidden;
  function buffer(name) {
    if (!buffers.has(name)) buffers.set(name, toBuffer(synthesize(name)));
    return buffers.get(name);
  }
  // A cue with variations plays one of them, never the same twice running.
  const lastVariant = new Map();
  function variant(name) {
    const count = VARIANTS[name];
    if (!count || count < 2) return count ? `${name}#0` : name;
    let k = Math.floor(Math.random() * count);
    if (k === lastVariant.get(name)) k = (k + 1) % count;
    // Before the idle warm-up has reached every take, use one that is ready
    // rather than synthesizing on the spot (a stall on phones).
    for (let j = 0; j < count && !buffers.has(`${name}#${k}`); j++) {
      const other = (k + 1 + j) % count;
      if (buffers.has(`${name}#${other}`)) {
        k = other;
        break;
      }
    }
    lastVariant.set(name, k);
    return `${name}#${k}`;
  }
  // offset: seconds into the cue to start from; when: seconds from now.
  function play(name, pitch, level = 1, loop = false, send = 0, offset = 0, when = 0) {
    const source = context.createBufferSource(),
      gain = context.createGain();
    source.buffer = buffer(variant(name));
    source.playbackRate.value = pitch;
    source.loop = loop;
    gain.gain.value = level;
    source.connect(gain).connect(sfx);
    let wet = null;
    if (send > 0) {
      wet = context.createGain();
      wet.gain.value = send;
      gain.connect(wet).connect(reverbIn);
    }
    const voice = { source, gain, name };
    voices.add(voice);
    source.onended = () => {
      voices.delete(voice);
      source.disconnect();
      gain.disconnect();
      wet?.disconnect();
    };
    source.start(when > 0 ? context.currentTime + when : 0, offset);
    return voice;
  }
  // Cooldown helper: true (and restarts the wait) when `seconds` have passed
  // since `key` last fired. Counts whether or not the sound is muted, so a
  // caller can gate its visuals on the same answer.
  function ready(key, seconds) {
    const now = performance.now(),
      last = stamps.get(key);
    if (last !== undefined && now - last < seconds * 1000) return false;
    stamps.set(key, now);
    return true;
  }
  function cue(name, pitch = 1, level = 1, send = 0) {
    if (live()) play(name, pitch, level, false, send);
  }
  function stopWheel() {
    if (wheelVoice && context) {
      const v = wheelVoice,
        now = context.currentTime;
      v.gain.gain.setTargetAtTime(0, now, 0.06);
      try {
        v.source.stop(now + 0.3);
      } catch {}
    }
    wheelVoice = null;
  }
  const api = {
    unlock,
    ready,
    // A one-off game cue (stomp landing, dart hit, or any name below).
    // Silent until unlocked and while muted.
    cue,
    // State hooks for SIM/UI (all optional; dc-phase events do the same).
    phase: (value, detail) => setPhase(value, detail),
    setPaused,
    setMusic,
    get musicOn() {
      return musicOn;
    },
    get enabled() {
      return enabled;
    },
    // One of four bellows (variant 0..3; any other value picks one at
    // random) unless one sounded in the last `cooldown` seconds. Returns
    // whether it fired, so the jaw can open with it. The sound starts with
    // the call (its raspy onset within 40 ms), opens out as the jaw reaches
    // wide, and ducks the music. Each call varies its take, pitch and force.
    roar(variant, cooldown = 2.4) {
      if (!ready("roar", cooldown)) return false;
      const v = variant >= 0 && variant <= 3 ? variant | 0 : Math.floor(Math.random() * 4);
      gameplay();
      heatUp(0.3);
      if (live()) {
        const force = Math.random();
        duck(0.3 - 0.06 * force, BELLOW_SECONDS[v] * 0.8);
        play(`bellow${v}`, 0.95 + Math.random() * 0.09, 0.84 + 0.16 * force, false, 0.42 + 0.12 * force);
      }
      return true;
    },
    // A heavy landing; power 0..1 (or more) deepens and loudens it.
    thud(power = 1) {
      const p = Math.max(0.1, Math.min(1.5, power));
      gameplay();
      cue("thud", (1.2 - 0.3 * Math.min(1, p)) * (0.97 + Math.random() * 0.06), 0.4 + 0.55 * Math.min(1, p), 0.2);
    },
    // A dinosaur footfall (amount 0..1 from dinosaur.js onFootfall).
    // Silent while paused and outside the intro and the round (the lobby
    // preview, the end orbit), where feet can still settle frame to frame.
    footfall(amount = 0.5) {
      if (!moving()) return;
      if (!ready("footfall", 0.11)) return;
      const a = Math.max(0, Math.min(1.2, amount));
      cue("footfall", (1.06 - 0.14 * Math.min(1, a)) * (0.95 + Math.random() * 0.1), 0.28 + 0.5 * Math.min(1, a), 0.1);
    },
    // A footfall at speed m/s: one of three variations, quicker and louder
    // when running; limited to one every 0.09 to 0.3 s.
    step(speed = 0) {
      if (!moving()) return;
      if (!ready("step", Math.max(0.09, 0.3 - speed * 0.014))) return;
      stepCount = (stepCount + 1 + (Math.random() < 0.3 ? 1 : 0)) % 3;
      cue(
        `step${stepCount}`,
        (0.92 + Math.random() * 0.16) * (1 + Math.min(0.15, speed * 0.008)),
        0.3 + Math.min(0.55, speed / 24),
      );
    },
    // A section of a building breaking away (stage 1 or 2; 3 and up is the
    // final collapse): concrete, glass and chunks landing, bigger at 2.
    crack(stage = 1) {
      const s = Math.max(1, stage | 0);
      if (s >= 3) return api.collapse();
      gameplay();
      heatUp(0.15);
      duck(0.7, 0.9);
      cue(s === 1 ? "crack1" : "crack2", 0.96 + Math.random() * 0.08, s === 1 ? 0.8 : 0.92, 0.25);
    },
    // A building coming down at its final hit; size 0..1 by height (deeper
    // when larger).
    collapse(size = 0.6) {
      gameplay();
      heatUp(0.45);
      duck(0.45, 2.2);
      cue("collapse", (1.12 - 0.24 * Math.max(0, Math.min(1, size))) * (0.98 + Math.random() * 0.04), 1, 0.4);
    },
    // Stomp results: hit (n things broken), miss, and score points.
    hit(n = 1) {
      gameplay();
      heatUp(0.06);
      cue("hit", (0.95 + Math.random() * 0.1) * (1 + Math.min(0.15, 0.04 * (n - 1))), Math.min(0.9, 0.6 + 0.1 * n), 0.15);
    },
    miss() {
      cue("miss", 0.95 + Math.random() * 0.1, 0.7);
    },
    score() {
      if (ready("score", 0.12)) cue("score", 1, 0.45);
    },
    mount() {
      cue("mount", 1, 0.8);
    },
    dismount() {
      cue("dismount", 1, 0.8);
    },
    // Fire engine: the jet (on spray) and the frost on a hit.
    water() {
      if (!ready("water", 0.35)) return;
      gameplay();
      cue("water", 0.95 + Math.random() * 0.1, 0.75, 0.15);
    },
    freeze() {
      if (!ready("freeze", 0.5)) return;
      cue("freeze", 0.97 + Math.random() * 0.06, 0.75, 0.35);
    },
    // DC34: the London Eye breaking free and rolling away (game.js calls
    // it once per peer on the eyeLaunch event). A layered metal snap, the
    // rim's falling groan, a heavy rumble with impacts receding over about
    // five seconds, and the secret's chime. distance (m, optional) from the
    // listener's view quietens and darkens it. Muted, locked or hidden: no
    // sound, and nothing queued for later. Returns whether it sounded.
    eyeEscape(distance = 0) {
      if (!ready("eyeEscape", 4)) return false;
      gameplay();
      heatUp(0.5);
      if (!live()) return false;
      const d = Number.isFinite(+distance) ? Math.max(0, +distance) : 0,
        near = 1 / (1 + d / 90);
      duck(0.3, 3.2);
      const snap = play("eyesnap", 0.97 + Math.random() * 0.06, 0.95 * near, false, 0.45);
      if (d > 60) snap.source.playbackRate.value *= 0.94;
      if (eyeRoll?.voice) {
        try {
          eyeRoll.voice.source.stop();
        } catch {}
      }
      eyeRoll = { voice: null, start: 0, offset: 0, level: 0.95 * near };
      // The chime lands just after the snap, at full level wherever you are:
      // the secret is yours to hear, not part of the scene.
      play("secret", 1, 0.7, false, 0.35, 0, 0.85);
      // Paused already: the roll starts on resume.
      if (!paused) resumeEye();
      return true;
    },
    // Win / loss stinger by hand (dc-phase "end" plays it automatically).
    stinger(win) {
      duck(0.2, 2.5);
      cue(win ? "win" : "lose", 1, 0.95, 0.35);
    },
    // The rolling loop. Call every frame with the roller speed in m/s (0
    // or nothing when not rolling); pitch and level follow the speed.
    wheel(speed = 0) {
      if (!live() || paused || speed < 0.4) {
        if (wheelVoice) stopWheel();
        return;
      }
      if (!wheelVoice) wheelVoice = play("wheel", 1, 0, true);
      const now = context.currentTime;
      wheelVoice.source.playbackRate.setTargetAtTime(Math.min(2.4, 0.55 + speed / 12), now, 0.08);
      wheelVoice.gain.gain.setTargetAtTime(Math.min(0.6, speed / 11), now, 0.08);
    },
    // Sleep: call every frame with true while the dinosaur sleeps (false or
    // nothing otherwise). PLAYER-18: first the scene in step with arena.js
    // and dinosaur.js (sleepScene there): a groggy growl, two staggering
    // footfalls, the last call fading and sinking in pitch as the jaws close,
    // the body's thump on the paving at 3.75 s with packed snow, the tail's
    // slap; then it alternates a snore and an exhale.
    sleep(on) {
      if (!on || paused) {
        sleepNext = 0;
        if (!on) sleepStart = sleepBeat = 0;
        return;
      }
      const now = performance.now();
      if (sleepStart === 0) {
        sleepStart = now;
        sleepBeat = 0;
      }
      const t = (now - sleepStart) / 1000,
        reduced = matchMedia("(prefers-reduced-motion: reduce)").matches,
        beats = reduced
          ? []
          : [
              [0.3, () => cue("bellow4", 1, 0.45, 0.25)],
              [0.95, () => cue("footfall", 0.86, 0.55, 0.1)],
              [1.6, () => cue("footfall", 0.8, 0.5, 0.1)],
              // The last call (bellow5 runs out of breath on its own as the
              // jaws sink shut, 1.5 to 2.9 s in the scene).
              [1.62, () => cue("bellow5", 1, 0.85, 0.45)],
              [
                3.75,
                () => {
                  duck(0.25, 1.4);
                  cue("thud", 0.6, 1, 0.45);
                  cue("footfall", 0.7, 0.75, 0.2);
                },
              ],
              [3.92, () => cue("collapse", 1.6, 0.22, 0.2)],
              [4.25, () => cue("footfall", 1.25, 0.32, 0.1)],
            ];
      while (sleepBeat < beats.length && t >= beats[sleepBeat][0]) {
        const [at, fire] = beats[sleepBeat++];
        // A late frame (tab hidden) skips beats rather than stacking them.
        if (t - at < 0.25) fire();
      }
      if (sleepNext === 0) sleepNext = now + (reduced ? 600 : 5200);
      if (now < sleepNext) return;
      cue(sleepSnore ? "snore" : "breath", 0.95 + Math.random() * 0.1, sleepSnore ? 0.75 : 0.5);
      sleepNext = now + (sleepSnore ? 1800 : 1500);
      sleepSnore = !sleepSnore;
    },
    // Called on every stage change: clears one-off cues, keeps the beds.
    reset() {
      stop();
      nextCue = 0;
      stamps.clear();
    },
    update(progress, prop) {
      while (nextCue < times.length && progress >= times[nextCue]) {
        const index = nextCue++;
        if (progress - times[index] > 0.08 || !live()) continue;
        if (index === 2) {
          duck(0.32, 1.2);
          play("bellow0", 1, 1, false, 0.5);
        } else play(prop, index === 1 ? 0.89 : 1, 1, false, 0.15);
      }
    },
  };
  // For modules that do not hold the instance (arena.js footfalls):
  // window.dcAudio?.footfall?.(amount).
  window.dcAudio = api;
  return api;
}
