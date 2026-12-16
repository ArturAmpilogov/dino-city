// The game's music: two public-domain carols arranged here for a small
// Victorian-style band, played live from short synthesized instrument notes.
//
//   Jingle Bells - James Lord Pierpont, "The One Horse Open Sleigh" (Boston,
//   Oliver Ditson, 1857). Verse and chorus melody.
//   Deck the Halls - the Welsh air "Nos Galan" (harp tune printed by John
//   Parry, 1784, and Edward Jones, 1794; English words Thomas Oliphant, 1862).
//
// Only the two melodies are taken from those old sources. Harmony, bass
// lines, harp figures, descants, sleigh-bell and hoof rhythms, and the order
// of sections are written for this game. Every sound is synthesized with
// sound.js's instrument models: no samples, no recordings, no modern
// arrangement.
//
// Cost: the notes (about 70 short buffers) are rendered once in a worker
// after the first gesture, so the main thread does no synthesis; a falls-back
// path renders them in small slices. Playback is a look-ahead scheduler that
// starts a few buffer sources per beat.
import { Pluck, Strings, Wind, Modal, Drum, SVF, noiseSource, rng, mf } from "./sound.js";

const rate = 24000;

// ------------------------------------------------------------ instruments
// stem: which mix bus (calm / drive / tension). pan: -1..1. gain: level.
// lo..hi, step: the MIDI range rendered and the spacing of rendered notes
// (in between, a note is repitched by at most half a step).
// len: seconds rendered. loop: [start, end] of a sustain loop, or null for
// notes that ring out. rel: release time for sustained notes.
const INST = {
  harp: { stem: "calm", pan: -0.35, gain: 0.5, lo: 50, hi: 80, step: 3, len: 1.25 },
  celesta: { stem: "calm", pan: 0.25, gain: 0.42, lo: 61, hi: 88, step: 3, len: 1.05 },
  glock: { stem: "calm", pan: 0.3, gain: 0.22, lo: 76, hi: 88, step: 3, len: 1 },
  flute: { stem: "calm", pan: 0.3, gain: 0.42, lo: 72, hi: 93, step: 3, len: 1, loop: [0.4, 0.95], rel: 0.15 },
  clar: { stem: "calm", pan: 0.22, gain: 0.45, lo: 60, hi: 78, step: 3, len: 1, loop: [0.4, 0.95], rel: 0.12 },
  strings: { stem: "calm", pan: 0, gain: 0.26, lo: 55, hi: 91, step: 3, len: 1, loop: [0.45, 0.95], rel: 0.45 },
  pizz: { stem: "drive", pan: 0.28, gain: 0.5, lo: 54, hi: 66, step: 3, len: 0.55 },
  bass: { stem: "drive", pan: 0, gain: 0.85, lo: 31, hi: 52, step: 3, len: 1 },
  horn: { stem: "drive", pan: -0.15, gain: 0.34, lo: 49, hi: 76, step: 3, len: 1, loop: [0.45, 0.95], rel: 0.2 },
  bells: { stem: "drive", pan: 0.42, gain: 0.3, kinds: ["shake", "jingle", "roll"] },
  hoof: { stem: "drive", pan: -0.45, gain: 0.32, kinds: ["hi", "lo"] },
  brush: { stem: "drive", pan: 0.12, gain: 0.25, kinds: ["hit"] },
  timp: { stem: "tension", pan: 0.05, gain: 0.7, lo: 38, hi: 50, step: 3, len: 1.4 },
  trem: { stem: "tension", pan: -0.2, gain: 0.3, lo: 44, hi: 56, step: 3, len: 1, loop: [0.45, 0.95], rel: 0.35 },
};

// Rings a sustain loop: the end of [a, b] is crossfaded into what comes
// just before a, so a jump from b back to a is seamless.
function loopable(d, a, b, xf) {
  const A = Math.round(a * rate),
    B = Math.round(b * rate),
    X = Math.round(xf * rate);
  for (let i = 0; i < X; i++) {
    const g = i / X;
    d[B - X + i] = d[B - X + i] * (1 - g) + d[A - X + i] * g;
  }
}
function render(voice, seconds) {
  const out = new Float32Array(Math.round(seconds * rate));
  voice.fill(out, out.length);
  return out;
}
// Sleigh bells: crotals with warm inharmonic partials, shaken in a cluster.
function sleigh(kind, seed) {
  const len = kind === "roll" ? 0.9 : kind === "shake" ? 0.42 : 0.28,
    out = new Float32Array(Math.round(len * rate)),
    r = rng(seed * 41 + 3),
    count = kind === "roll" ? 46 : kind === "shake" ? 16 : 9;
  for (let k = 0; k < count; k++) {
    const t0 =
        kind === "roll"
          ? (k / count) * (len - 0.25) + 0.01 * r()
          : (kind === "shake" ? 0.05 : 0.025) * r() ** 1.5,
      f = 1900 + 3600 * r(),
      a = (0.45 + 0.55 * r()) * (kind === "roll" ? 0.55 + 0.45 * Math.sin((Math.PI * k) / count) : 1),
      decay = 18 + 22 * r(),
      s = Math.round(t0 * rate),
      ratios = [1, 1.47 + 0.05 * r(), 2.09 + 0.08 * r(), 2.76];
    for (let i = 0; s + i < out.length; i++) {
      const t = i / rate;
      let y = 0;
      ratios.forEach((q, j) => {
        y += Math.sin(2 * Math.PI * f * q * t + j) * Math.exp(-t * decay * (1 + j * 0.5)) / (1 + j);
      });
      // A pellet rattling inside: fast tremble on the ring.
      out[s + i] += a * y * (1 + 0.35 * Math.sin(2 * Math.PI * 31 * t));
    }
  }
  // Soften the top so they glow rather than hiss.
  const lp = new SVF(6500, 0.6);
  for (let i = 0; i < out.length; i++) out[i] = lp.run(out[i]);
  return out;
}
function one(inst, key, seed) {
  const I = INST[inst];
  if (inst === "bells") return sleigh(key, seed);
  if (inst === "hoof") return render(new Drum("block", { seed, size: key === "hi" ? 0.62 : 0.54 }), 0.18);
  if (inst === "brush") return render(new Drum("brush", { seed }), 0.3);
  const f = mf(key),
    s = seed;
  let v;
  switch (inst) {
    case "harp":
      v = new Pluck(f, { t60: 2, bright: 0.4, body: 0.6, seed: s });
      break;
    case "pizz":
      v = new Pluck(f, { t60: 0.42, bright: 0.3, body: 0.8, seed: s });
      break;
    case "bass":
      v = new Pluck(f, { t60: 0.95, bright: 0.25, body: 1, seed: s });
      break;
    case "celesta":
      v = new Modal(f, "celesta", { hard: 0.3, seed: s });
      break;
    case "glock":
      v = new Modal(f, "chime", { hard: 0.25, seed: s });
      break;
    case "timp":
      v = new Modal(f, "timpani", { hard: 0.35, seed: s });
      break;
    case "flute":
      v = new Wind("flute", f, 99, { att: 0.07, vib: 0.008, seed: s });
      break;
    case "clar":
      v = new Wind("reed", f, 99, { att: 0.04, vib: 0.005, bright: 0.5, seed: s });
      break;
    case "horn":
      v = new Wind("brass", f, 99, { att: 0.07, vib: 0.003, bright: 0.6, ensemble: 2, seed: s });
      break;
    case "strings":
      v = new Strings(f, 99, { att: 0.35, bright: 0.32, seed: s });
      break;
    case "trem":
      v = new Strings(f, 99, { att: 0.25, bright: 0.3, trem: 0.85, voices: 2, seed: s });
      break;
  }
  const d = render(v, I.len);
  if (I.loop) loopable(d, I.loop[0], I.loop[1], 0.1);
  else {
    // Ring-out notes fade at the end of the buffer.
    const n = Math.round(0.08 * rate);
    for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  }
  let m = 1e-6;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  for (let i = 0; i < d.length; i++) d[i] /= m;
  return d;
}
// Every note to render: [instrument, key] (key: MIDI or a kind name).
export function noteList() {
  const list = [];
  for (const [inst, I] of Object.entries(INST)) {
    if (I.kinds) for (const k of I.kinds) list.push([inst, k]);
    else for (let m = I.lo; m <= I.hi; m += I.step) list.push([inst, m]);
  }
  return list;
}
// Renders notes one at a time (a generator, so a caller can slice the work).
export function* renderNotes(list = noteList()) {
  let k = 0;
  for (const [inst, key] of list) yield { inst, key, data: one(inst, key, ++k) };
}

// ---------------------------------------------------------------- the songs
// Chords: name -> [root MIDI (bass octave), intervals].
const CH = {
  G: [43, [0, 4, 7]], C: [36, [0, 4, 7]], D: [38, [0, 4, 7]], D7: [38, [0, 4, 7, 10]],
  A: [33, [0, 4, 7]], A7: [33, [0, 4, 7, 10]], Am: [33, [0, 3, 7]], E: [40, [0, 4, 7]],
  E7: [40, [0, 4, 7, 10]], Bm: [35, [0, 3, 7]], Em: [40, [0, 3, 7]],
};
// Melodies as [beat, MIDI, beats], one beat a quarter note.
const repeatAt = (notes, from, to, shift) =>
  notes.filter(([b]) => b >= from && b < to).map(([b, m, l]) => [b + shift, m, l]);
// Jingle Bells chorus, G major.
const BELLS_A = [
  [0, 71, 1], [1, 71, 1], [2, 71, 2], [4, 71, 1], [5, 71, 1], [6, 71, 2],
  [8, 71, 1], [9, 74, 1], [10, 67, 1.5], [11.5, 69, 0.5], [12, 71, 4],
  [16, 72, 1], [17, 72, 1], [18, 72, 1.5], [19.5, 72, 0.5],
  [20, 72, 1], [21, 71, 1], [22, 71, 1], [23, 71, 0.5], [23.5, 71, 0.5],
  [24, 71, 1], [25, 69, 1], [26, 69, 1], [27, 71, 1], [28, 69, 2], [30, 74, 2],
];
const CHORUS = [
  ...BELLS_A,
  ...repeatAt(BELLS_A, 0, 16, 32),
  ...repeatAt(BELLS_A, 16, 24, 32),
  [56, 74, 1], [57, 74, 1], [58, 72, 1], [59, 69, 1], [60, 67, 4],
];
const CHORUS_CHORDS = ["G", "G", "G", "G", "C", "G", "A7", "D7", "G", "G", "G", "G", "C", "G", "D7", "G"];
// Jingle Bells verse, G major.
const VERSE_HALF = [
  [0, 62, 1], [1, 71, 1], [2, 69, 1], [3, 67, 1], [4, 62, 3], [7, 62, 0.5], [7.5, 62, 0.5],
  [8, 62, 1], [9, 71, 1], [10, 69, 1], [11, 67, 1], [12, 64, 4],
];
const VERSE = [
  ...VERSE_HALF,
  [16, 64, 1], [17, 72, 1], [18, 71, 1], [19, 69, 1], [20, 66, 4],
  [24, 74, 1], [25, 74, 1], [26, 72, 1], [27, 69, 1], [28, 71, 4],
  ...repeatAt(VERSE_HALF, 0, 16, 32),
  [48, 64, 1], [49, 72, 1], [50, 71, 1], [51, 69, 1], [52, 74, 1], [53, 74, 1], [54, 74, 1], [55, 74, 1],
  [56, 76, 1], [57, 74, 1], [58, 72, 1], [59, 69, 1], [60, 67, 3],
];
const VERSE_CHORDS = ["G", "G", "G", "C", "Am", "D7", "D7", "G", "G", "G", "G", "C", "Am", "G", "D7", "G"];
// Deck the Halls, D major.
const DECK_A = [
  [0, 69, 1.5], [1.5, 67, 0.5], [2, 66, 1], [3, 64, 1], [4, 62, 1], [5, 64, 1], [6, 66, 1], [7, 62, 1],
  [8, 64, 0.5], [8.5, 66, 0.5], [9, 67, 0.5], [9.5, 64, 0.5], [10, 66, 1.5], [11.5, 64, 0.5],
  [12, 62, 1], [13, 61, 1], [14, 62, 2],
];
const DECK = [
  ...DECK_A,
  ...repeatAt(DECK_A, 0, 16, 16),
  [32, 64, 1.5], [33.5, 66, 0.5], [34, 67, 1], [35, 64, 1], [36, 66, 1.5], [37.5, 67, 0.5], [38, 69, 1], [39, 64, 1],
  [40, 66, 0.5], [40.5, 68, 0.5], [41, 69, 1], [42, 71, 0.5], [42.5, 73, 0.5], [43, 74, 1],
  [44, 73, 1], [45, 71, 1], [46, 69, 2],
  ...repeatAt(DECK_A, 0, 8, 48),
  [56, 71, 0.5], [56.5, 71, 0.5], [57, 71, 0.5], [57.5, 71, 0.5], [58, 69, 1.5], [59.5, 67, 0.5],
  [60, 66, 1], [61, 64, 1], [62, 62, 2],
];
// Two chords a bar.
const DECK_CHORDS = [
  "D", "D", "D", "A", "A7", "D", "A7", "D",
  "D", "D", "D", "A", "A7", "D", "A7", "D",
  "A", "A7", "D", "A", "E", "Bm", "E7", "A",
  "D", "D", "D", "A", "G", "A7", "A7", "D",
];

// Timpani note for a root: tuned within D2..C#3.
const timp = (root) => 38 + ((((root - 38) % 12) + 12) % 12);
// Chord tones in [lo, lo + 12), sorted.
const tones = (name, lo) => CH[name][1].map((i) => lo + ((CH[name][0] + i - lo + 120) % 12)).sort((a, b) => a - b);

// One pass of the medley, k-th time round (leads and textures rotate so the
// loop varies). Returns { ev: [{t, inst, key, len, vel}], length } in seconds.
export function medley(k) {
  const ev = [];
  let t0 = 0;
  const section = (bpm, bars, write) => {
    const beat = 60 / bpm,
      at = (b, inst, key, len = 0, vel = 1) => ev.push({ t: t0 + b * beat, inst, key, len: len * beat, vel });
    write(at);
    t0 += bars * 4 * beat;
  };
  const melody = (at, notes, inst, shift = 0, vel = 1) => {
    for (const [b, m, l] of notes) at(b, inst, m + shift, l * 0.94, vel * (b % 2 === 0 ? 1 : 0.88));
  };
  // Sleigh bells: a jingle on every eighth, a shake on the backbeat; a roll
  // into section changes.
  const bells = (at, bars, light = false) => {
    for (let b = 0; b < bars * 4; b += 0.5) {
      const back = b % 2 === 1;
      if (light && !back && b % 1) continue;
      at(b, "bells", back ? "shake" : "jingle", 0, (back ? 0.9 : 0.5) * (light ? 0.7 : 1));
    }
  };
  // Hooves: a trotting clip-clop.
  const hooves = (at, bars) => {
    for (let b = 0; b < bars * 4; b++) {
      at(b, "hoof", "hi", 0, 0.8);
      at(b + 0.5, "hoof", "lo", 0, 0.55);
    }
  };
  // Polka accompaniment for Jingle Bells: bass on 1 and 3, pizzicato
  // chords off the beat, harp figures and a held string chord.
  const polka = (at, chords, harpStyle) => {
    chords.forEach((c, bar) => {
      const b = bar * 4,
        [root] = CH[c];
      at(b, "bass", root, 0, 1);
      at(b + 2, "bass", root + 7 > 52 ? root - 5 : root + 7, 0, 0.8);
      for (const off of [1, 3]) tones(c, 55).forEach((m) => at(b + off, "pizz", m, 0, 0.55));
      tones(c, 55).forEach((m) => at(b, "strings", m, 3.9, 0.55));
      const h = tones(c, 55),
        up = [h[0], h[1], h[2], h[0] + 12, h[1] + 12, h[2] + 12];
      const figure = harpStyle === "eighths" ? [0, 1, 2, 3, 4, 3, 2, 1] : [0, 2, 3, 2];
      figure.forEach((i, j) => at(b + (j * 4) / figure.length, "harp", up[i], 0, j === 0 ? 0.9 : 0.6));
      // Tension: timpani on the root, low tremolo.
      at(b, "timp", timp(root), 0, 0.9);
      at(b + 2, "timp", timp(root + 7), 0, 0.5);
      at(b, "trem", root + 12, 3.9, 0.7);
    });
  };
  const lead = (list) => list[k % list.length];

  // Intro: two bars of bells and hooves on G.
  section(132, 2, (at) => {
    at(0, "bells", "roll", 0, 0.8);
    hooves(at, 2);
    at(0, "bass", 43, 0, 0.9);
    at(4, "bass", 38, 0, 0.8);
    at(4, "bells", "roll", 0, 0.7);
    at(0, "strings", 55, 7.8, 0.4);
    at(0, "strings", 62, 7.8, 0.4);
  });
  // Jingle Bells chorus.
  section(132, 16, (at) => {
    melody(at, CHORUS, lead(["celesta", "flute"]), 12, 0.95);
    if (k % 2) melody(at, CHORUS, "glock", 12, 0.5);
    polka(at, CHORUS_CHORDS, "eighths");
    bells(at, 16);
  });
  // Jingle Bells verse: lighter, on the trot.
  section(132, 16, (at) => {
    melody(at, VERSE, lead(["clar", "strings"]), 0, 1);
    polka(at, VERSE_CHORDS, "quarters");
    hooves(at, 16);
    bells(at, 16, true);
    // A flute counterline on the long notes.
    for (const [b, m] of [[12, 79], [20, 78], [28, 79], [44, 79], [60, 79]]) at(b, "flute", m, 3.6, 0.45);
  });
  // Chorus again, full: horns join the tune, a strings descant.
  section(132, 16, (at) => {
    melody(at, CHORUS, lead(["flute", "celesta"]), 12, 0.95);
    melody(at, CHORUS, "horn", 0, 0.85);
    polka(at, CHORUS_CHORDS, "eighths");
    bells(at, 16);
    CHORUS_CHORDS.forEach((c, bar) => at(bar * 4, "strings", tones(c, 79)[1], 3.8, 0.45));
  });
  // A bar of A7 with a bell roll turns to D for the carol.
  section(132, 1, (at) => {
    at(0, "bells", "roll", 0, 0.9);
    at(0, "bass", 33, 0, 1);
    at(2, "bass", 40, 0, 0.8);
    tones("A7", 55).forEach((m) => at(0, "strings", m, 3.8, 0.6));
    [57, 61, 64, 67, 69, 73].forEach((m, j) => at(j * 0.5, "harp", m, 0, 0.7));
    at(0, "timp", 45, 0, 0.8);
  });
  // Deck the Halls, twice: first plain and stately, then fuller with a
  // descant and horns.
  for (const verse of [0, 1])
    section(116, 16, (at) => {
      const voice = verse ? lead(["strings", "celesta"]) : lead(["flute", "clar"]);
      melody(at, DECK, voice, voice === "celesta" || voice === "flute" ? 12 : 0, 1);
      if (verse) melody(at, DECK, "horn", -12, 0.6);
      DECK_CHORDS.forEach((c, half) => {
        const b = half * 2,
          [root] = CH[c];
        at(b, "bass", root, 0, half % 2 ? 0.75 : 1);
        at(b + 1, "pizz", tones(c, 55)[half % 2 ? 2 : 1], 0, 0.5);
        // Rolled harp chords on every half bar.
        tones(c, 50).concat(tones(c, 62)).forEach((m, j) => at(b + j * 0.06, "harp", m, 0, 0.75 - j * 0.06));
        tones(c, 55).forEach((m) => at(b, "strings", m, 1.95, 0.45));
        if (verse) {
          at(b, "flute", tones(c, 81)[0], 1.9, 0.4);
          at(b + 1, "brush", "hit", 0, 0.6);
        }
        if (half % 2 === 0) at(b, "timp", timp(root), 0, 0.8);
        at(b, "trem", root + 12, 1.95, 0.7);
      });
      // Bells only on the beats: quieter under the carol.
      for (let b = 0; b < 64; b += 1) at(b, "bells", b % 2 ? "shake" : "jingle", 0, verse ? 0.5 : 0.3);
    });
  // A bar of D7 turns home to G.
  section(116, 1, (at) => {
    at(0, "bass", 38, 0, 1);
    at(2, "bass", 45, 0, 0.8);
    tones("D7", 55).forEach((m) => at(0, "strings", m, 3.8, 0.6));
    [62, 66, 69, 72, 74, 78, 81].forEach((m, j) => at(1 + j * 0.4, "celesta", m, 0, 0.6));
    at(2, "bells", "roll", 0, 0.9);
    at(0, "timp", 38, 0, 0.8);
  });
  ev.sort((a, b) => a.t - b.t);
  return { ev, length: t0 };
}

// ---------------------------------------------------------------- playback
// Creates the band on `context`, sending the three stems to `out`. Notes
// come from `notes` (a list from renderNotes, or added one by one with
// add()). Returns the stems (each with a .gain for the mixer), add(),
// start() and setQuiet().
export function createMusic(context, out) {
  const stems = {},
    channels = {},
    bank = new Map(),
    // Keeps rumble under ~50 Hz out of the band, leaving the low end to the
    // dinosaur and the buildings.
    floor = context.createBiquadFilter();
  floor.type = "highpass";
  floor.frequency.value = 50;
  floor.connect(out);
  for (const name of ["calm", "drive", "tension"]) {
    const g = context.createGain();
    g.gain.value = 0;
    g.connect(floor);
    stems[name] = { gain: g.gain, node: g };
  }
  for (const [inst, I] of Object.entries(INST)) {
    const g = context.createGain();
    g.gain.value = I.gain;
    let node = g;
    if (context.createStereoPanner) {
      const p = context.createStereoPanner();
      p.pan.value = I.pan;
      g.connect(p);
      node = p;
    }
    node.connect(stems[I.stem].node);
    channels[inst] = g;
  }
  function add(inst, key, data) {
    const b = context.createBuffer(1, data.length, rate);
    b.copyToChannel(data, 0);
    if (!bank.has(inst)) bank.set(inst, []);
    bank.get(inst).push({ key, buffer: b });
  }
  // The nearest rendered note and the playback rate to reach `key`.
  function pick(inst, key) {
    const list = bank.get(inst);
    if (!list) return null;
    if (typeof key === "string") return { s: list.find((n) => n.key === key) ?? list[0], rate: 1 };
    let best = list[0];
    for (const n of list) if (Math.abs(n.key - key) < Math.abs(best.key - key)) best = n;
    return { s: best, rate: 2 ** ((key - best.key) / 12) };
  }
  function note(e, when) {
    const p = pick(e.inst, e.key),
      I = INST[e.inst];
    if (!p) return;
    const src = context.createBufferSource(),
      g = context.createGain();
    src.buffer = p.s.buffer;
    src.playbackRate.value = p.rate * (I.kinds ? 0.97 + Math.random() * 0.06 : 1);
    g.gain.value = e.vel * (0.92 + Math.random() * 0.08);
    src.connect(g).connect(channels[e.inst]);
    // start() before any stop(): a source may not be stopped unstarted.
    src.start(when);
    if (I.loop && e.len > 0) {
      src.loop = true;
      src.loopStart = I.loop[0];
      src.loopEnd = I.loop[1];
      const end = when + e.len;
      g.gain.setValueAtTime(g.gain.value, end);
      g.gain.setTargetAtTime(0, end, I.rel / 3);
      src.stop(end + I.rel * 1.5);
    }
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
  }
  // Look-ahead scheduler: every 60 ms, start notes due in the next 0.4 s.
  let origin = 0,
    pass = 0,
    song = null,
    index = 0,
    timer = 0,
    quiet = () => false;
  const AHEAD = 0.4;
  function tick() {
    timer = setTimeout(tick, 60);
    if (context.state !== "running") return;
    const now = context.currentTime;
    for (;;) {
      if (!song) {
        song = medley(pass);
        index = 0;
      }
      if (index >= song.ev.length) {
        origin += song.length;
        pass++;
        song = null;
        continue;
      }
      const e = song.ev[index],
        when = origin + e.t;
      if (when > now + AHEAD) break;
      index++;
      // Notes missed while the page slept are skipped, not piled up.
      if (when < now - 0.05 || quiet()) continue;
      note(e, when);
    }
  }
  return {
    stems,
    add,
    start() {
      if (timer) return;
      origin = context.currentTime + 0.15;
      tick();
    },
    setQuiet(fn) {
      quiet = fn;
    },
    get pass() {
      return pass;
    },
  };
}
