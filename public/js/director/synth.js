// Built-in soundboard voices, synthesized live with the Web Audio API.
// Each voice is (ctx, out, t0) => durationSeconds, where `out` is a per-play
// gain node the soundboard can fade out to stop it.
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

let noiseCache = null;
function noise(ctx) {
  if (noiseCache && noiseCache.sampleRate === ctx.sampleRate) return noiseCache;
  const len = ctx.sampleRate * 2;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseCache = b;
  return b;
}

function osc(ctx, type, freq, t0, t1, dest) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.connect(dest);
  o.start(t0);
  o.stop(t1);
  return o;
}
function gain(ctx, v, dest) {
  const g = ctx.createGain();
  g.gain.value = v;
  g.connect(dest);
  return g;
}
function filter(ctx, type, freq, q, dest) {
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  f.connect(dest);
  return f;
}
function noiseBurst(ctx, t0, dur, dest, { type = 'bandpass', freq = 1500, q = 1, level = 1, attack = 0.001 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  const f = filter(ctx, type, freq, q, dest);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(level, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(g).connect(f);
  src.start(t0, Math.random() * 1.5);
  src.stop(t0 + dur + 0.05);
}
function decayEnv(g, t0, peak, dur, attack = 0.003) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
}

// ------------------------------------------------------------------ bells
function bellStrike(ctx, out, t0, base, dur, level = 0.3) {
  // Inharmonic partials of a cast bell; higher partials die faster.
  const partials = [[0.5, 1], [1, 0.8], [1.19, 0.5], [1.5, 0.35], [2, 0.45], [2.51, 0.25], [2.97, 0.2], [4.07, 0.12], [5.4, 0.06]];
  for (const [ratio, amp] of partials) {
    const g = gain(ctx, 0, out);
    const d = dur / (0.6 + ratio * 0.5);
    decayEnv(g, t0, level * amp, d);
    osc(ctx, 'sine', base * ratio * (1 + (Math.random() - 0.5) * 0.002), t0, t0 + d + 0.05, g);
  }
  noiseBurst(ctx, t0, 0.04, out, { type: 'highpass', freq: 4000, level: level * 0.5 });
}

export function templeBell(ctx, out, t0) {
  bellStrike(ctx, out, t0, 440, 7, 0.32);
  return 7;
}

export function aartiGhanti(ctx, out, t0) {
  // Small hand bell rung continuously during aarti.
  const dur = 4.5;
  let t = t0;
  let i = 0;
  while (t < t0 + dur) {
    bellStrike(ctx, out, t, i % 2 ? 1180 : 1215, 1.4, 0.12 * (t > t0 + dur - 0.6 ? 0.6 : 1));
    t += 0.13 + Math.random() * 0.03;
    i++;
  }
  return dur + 1.2;
}

// ------------------------------------------------------------------ shankh (conch)
export function shankh(ctx, out, t0) {
  const dur = 3.6;
  const f0 = midi(58); // ~233 Hz
  const master = gain(ctx, 0, out);
  master.gain.setValueAtTime(0.0001, t0);
  master.gain.exponentialRampToValueAtTime(0.35, t0 + 0.45);
  master.gain.setValueAtTime(0.35, t0 + dur - 0.9);
  master.gain.linearRampToValueAtTime(0.42, t0 + dur - 0.5);
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  const lp = filter(ctx, 'lowpass', 600, 4, master);
  lp.frequency.setValueAtTime(500, t0);
  lp.frequency.exponentialRampToValueAtTime(2200, t0 + 0.6);
  lp.frequency.setValueAtTime(2200, t0 + dur - 0.9);
  lp.frequency.exponentialRampToValueAtTime(3200, t0 + dur - 0.4);
  const formant = filter(ctx, 'peaking', 1150, 3, lp);
  formant.gain.value = 9;

  const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
  const vibAmt = ctx.createGain(); vibAmt.gain.value = 2.2;
  vib.connect(vibAmt); vib.start(t0); vib.stop(t0 + dur);

  for (const [mult, type, lvl] of [[1, 'sawtooth', 0.5], [1.003, 'sawtooth', 0.4], [2, 'square', 0.12]]) {
    const g = gain(ctx, lvl, formant);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0 * mult * 0.94, t0);
    o.frequency.exponentialRampToValueAtTime(f0 * mult, t0 + 0.35);
    o.frequency.setValueAtTime(f0 * mult, t0 + dur - 0.9);
    o.frequency.exponentialRampToValueAtTime(f0 * mult * 1.12, t0 + dur - 0.45); // the rising finish
    vibAmt.connect(o.frequency);
    o.connect(g); o.start(t0); o.stop(t0 + dur);
  }
  // breath
  const src = ctx.createBufferSource(); src.buffer = noise(ctx); src.loop = true;
  const bg = gain(ctx, 0.04, master);
  src.connect(filter(ctx, 'bandpass', 1600, 0.8, bg));
  src.start(t0); src.stop(t0 + dur);
  return dur;
}

// ------------------------------------------------------------------ dhol
function dholBass(ctx, out, t, lvl = 0.9) {
  const g = gain(ctx, 0, out);
  decayEnv(g, t, lvl, 0.45, 0.002);
  const o = osc(ctx, 'sine', 95, t, t + 0.5, g);
  o.frequency.exponentialRampToValueAtTime(48, t + 0.25);
  noiseBurst(ctx, t, 0.03, out, { type: 'lowpass', freq: 900, level: lvl * 0.4 });
}
function dholTilli(ctx, out, t, lvl = 0.5) {
  noiseBurst(ctx, t, 0.07, out, { type: 'bandpass', freq: 3200, q: 1.2, level: lvl });
  const g = gain(ctx, 0, out);
  decayEnv(g, t, lvl * 0.5, 0.08);
  osc(ctx, 'triangle', 520, t, t + 0.1, g);
}

export function dhol(ctx, out, t0) {
  const step = 60 / 155 / 2; // eighth notes at 155 BPM
  const bar = 'X.tB.tBt';
  const pattern = bar + bar + bar + 'X.tB';
  let i = 0;
  for (const c of pattern) {
    const t = t0 + i * step;
    if (c === 'X' || c === 'B') dholBass(ctx, out, t);
    if (c === 'X' || c === 't') dholTilli(ctx, out, t);
    i++;
  }
  // closing roll and hit
  const rollStart = t0 + i * step;
  for (let k = 0; k < 8; k++) dholTilli(ctx, out, rollStart + k * step / 2, 0.3 + k * 0.05);
  const end = rollStart + 4 * step;
  dholBass(ctx, out, end, 1); dholTilli(ctx, out, end, 0.7);
  return end - t0 + 0.6;
}

// ------------------------------------------------------------------ shehnai
export function shehnai(ctx, out, t0) {
  const Sa = midi(62); // D4
  const r = { S: 1, R: 9 / 8, G: 5 / 4, P: 3 / 2, D: 5 / 3, 'S\'': 2, 'R\'': 9 / 4 };
  // Bhupali-flavoured celebratory phrase: [swara, beats]
  const phrase = [['G', 0.5], ['P', 0.5], ['D', 0.5], ['S\'', 1.5], ['R\'', 0.5], ['S\'', 0.5], ['D', 0.5], ['P', 1], ['G', 0.5], ['R', 0.5], ['G', 1.5]];
  const beat = 0.36;
  const total = phrase.reduce((a, [, b]) => a + b, 0) * beat;
  const master = gain(ctx, 0, out);
  master.gain.setValueAtTime(0.0001, t0);
  master.gain.exponentialRampToValueAtTime(0.22, t0 + 0.08);
  master.gain.setValueAtTime(0.22, t0 + total - 0.3);
  master.gain.exponentialRampToValueAtTime(0.0001, t0 + total + 0.2);
  const lp = filter(ctx, 'lowpass', 3800, 0.7, master);
  const bp = filter(ctx, 'peaking', 1300, 2, lp); bp.gain.value = 10;
  const vib = ctx.createOscillator(); vib.frequency.value = 6;
  const va = ctx.createGain(); va.gain.value = 0; vib.connect(va); vib.start(t0); vib.stop(t0 + total + 0.3);
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
  const o2 = ctx.createOscillator(); o2.type = 'square';
  const g2 = gain(ctx, 0.35, bp);
  o1.connect(bp); o2.connect(g2);
  o1.frequency.setValueAtTime(Sa * r.G, t0); o2.frequency.setValueAtTime(Sa * r.G, t0);
  let t = t0;
  for (const [sw, b] of phrase) {
    const f = Sa * r[sw];
    for (const o of [o1, o2]) o.frequency.setTargetAtTime(f, t, 0.025); // meend (glide)
    va.gain.setValueAtTime(0, t);
    va.gain.linearRampToValueAtTime(f * 0.012, t + b * beat);
    t += b * beat;
  }
  va.connect(o1.frequency); va.connect(o2.frequency);
  for (const o of [o1, o2]) { o.start(t0); o.stop(t0 + total + 0.3); }
  return total + 0.3;
}

// ------------------------------------------------------------------ crowd / party
export function applause(ctx, out, t0) {
  const dur = 4.2;
  for (let t = 0; t < dur;) {
    const density = 18 + 32 * Math.sin(Math.min(1, t / dur) * Math.PI);
    noiseBurst(ctx, t0 + t, 0.02 + Math.random() * 0.02, out, {
      freq: 900 + Math.random() * 1800, q: 1.4, level: 0.25 + Math.random() * 0.35,
    });
    t += Math.random() * (2 / density);
  }
  return dur + 0.1;
}

export function airhorn(ctx, out, t0) {
  const blasts = [[0, 0.16], [0.22, 0.16], [0.44, 0.75]];
  for (const [s, d] of blasts) {
    const g = gain(ctx, 0, out);
    g.gain.setValueAtTime(0.0001, t0 + s);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + s + 0.02);
    g.gain.setValueAtTime(0.22, t0 + s + d - 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
    const f = filter(ctx, 'lowpass', 2600, 1, g);
    for (const fr of [466, 470, 587, 932]) {
      const o = osc(ctx, 'sawtooth', fr * 0.97, t0 + s, t0 + s + d, f);
      o.frequency.exponentialRampToValueAtTime(fr, t0 + s + 0.05);
    }
  }
  return 1.3;
}

export function drumroll(ctx, out, t0) {
  const dur = 2.2;
  for (let t = 0; t < dur; t += 1 / 26) {
    noiseBurst(ctx, t0 + t, 0.05, out, { freq: 2200, q: 0.8, level: 0.08 + 0.3 * (t / dur) });
  }
  crash(ctx, out, t0 + dur);
  dholBass(ctx, out, t0 + dur, 0.8);
  return dur + 2.6;
}

function crash(ctx, out, t, lvl = 0.35) {
  noiseBurst(ctx, t, 2.4, out, { type: 'highpass', freq: 5200, level: lvl });
  noiseBurst(ctx, t, 1.2, out, { type: 'bandpass', freq: 3000, q: 0.6, level: lvl * 0.5 });
}
export function cymbal(ctx, out, t0) { crash(ctx, out, t0, 0.45); return 2.6; }

export function rimshot(ctx, out, t0) {
  const tom = (t, f, d) => {
    const g = gain(ctx, 0, out); decayEnv(g, t, 0.6, d);
    const o = osc(ctx, 'sine', f, t, t + d, g); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + d);
    noiseBurst(ctx, t, 0.05, out, { freq: 1800, level: 0.25 });
  };
  tom(t0, 240, 0.22);
  tom(t0 + 0.2, 160, 0.3);
  noiseBurst(ctx, t0 + 0.55, 0.9, out, { type: 'highpass', freq: 7000, level: 0.4 });
  return 1.6;
}

export function sadTrombone(ctx, out, t0) {
  const notes = [[midi(58), 0.45], [midi(57), 0.45], [midi(56), 0.45], [midi(55), 1.5]];
  let t = t0;
  for (const [f, d] of notes) {
    const g = gain(ctx, 0, out);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + 0.05);
    g.gain.setValueAtTime(0.28, t + d - 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const lp = filter(ctx, 'lowpass', 500, 6, g);
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(1600, t + 0.12);
    lp.frequency.exponentialRampToValueAtTime(600, t + d);
    const o = osc(ctx, 'sawtooth', f, t, t + d, lp);
    if (d > 1) {
      const v = ctx.createOscillator(); v.frequency.value = 6;
      const va = ctx.createGain(); va.gain.value = f * 0.025;
      v.connect(va).connect(o.frequency); v.start(t + 0.2); v.stop(t + d);
    }
    t += d;
  }
  return t - t0;
}

export function wolfWhistle(ctx, out, t0) {
  const sweep = (s, pts) => {
    const g = gain(ctx, 0, out);
    const end = pts[pts.length - 1][0];
    g.gain.setValueAtTime(0.0001, t0 + s);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + s + 0.03);
    g.gain.setValueAtTime(0.25, t0 + s + end - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + s + end);
    const o = osc(ctx, 'sine', pts[0][1], t0 + s, t0 + s + end, g);
    for (const [dt, f] of pts.slice(1)) o.frequency.exponentialRampToValueAtTime(f, t0 + s + dt);
  };
  sweep(0, [[0, 1100], [0.28, 2700]]);
  sweep(0.42, [[0, 1300], [0.18, 2900], [0.62, 1100]]);
  return 1.1;
}

export function tada(ctx, out, t0) {
  const chord = [72, 76, 79, 84].map(midi);
  const stab = (t, d, lvl) => {
    const g = gain(ctx, 0, out);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lvl, t + 0.02);
    g.gain.setValueAtTime(lvl, t + d * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const lp = filter(ctx, 'lowpass', 1200, 1, g);
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(4200, t + 0.08);
    for (const f of chord) { osc(ctx, 'sawtooth', f, t, t + d, lp); osc(ctx, 'sawtooth', f * 1.004, t, t + d, lp); }
  };
  stab(t0, 0.14, 0.12);
  stab(t0 + 0.18, 1.6, 0.14);
  crash(ctx, out, t0 + 0.18, 0.2);
  return 2.2;
}

export function ding(ctx, out, t0) {
  for (const [s, f] of [[0, midi(88)], [0.14, midi(93)]]) {
    for (const [m, a] of [[1, 0.3], [2.76, 0.08], [5.4, 0.03]]) {
      const g = gain(ctx, 0, out); decayEnv(g, t0 + s, a, 1.6);
      osc(ctx, 'sine', f * m, t0 + s, t0 + s + 1.7, g);
    }
  }
  return 1.9;
}

export function whoosh(ctx, out, t0) {
  const d = 0.9;
  const src = ctx.createBufferSource(); src.buffer = noise(ctx);
  const g = gain(ctx, 0, out);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.6, t0 + d * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  const f = filter(ctx, 'bandpass', 300, 2.5, g);
  f.frequency.setValueAtTime(250, t0);
  f.frequency.exponentialRampToValueAtTime(4000, t0 + d * 0.5);
  f.frequency.exponentialRampToValueAtTime(400, t0 + d);
  src.connect(f); src.start(t0); src.stop(t0 + d);
  return d;
}

export function boing(ctx, out, t0) {
  const d = 0.8;
  const g = gain(ctx, 0, out); decayEnv(g, t0, 0.4, d, 0.005);
  const o = osc(ctx, 'triangle', 180, t0, t0 + d, g);
  o.frequency.exponentialRampToValueAtTime(380, t0 + 0.1);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 14;
  const la = ctx.createGain();
  la.gain.setValueAtTime(120, t0); la.gain.exponentialRampToValueAtTime(5, t0 + d);
  lfo.connect(la).connect(o.frequency); lfo.start(t0); lfo.stop(t0 + d);
  return d;
}

export const VOICES = [
  { id: 'shankh', name: 'Shankh', emoji: '🐚', play: shankh },
  { id: 'bell', name: 'Temple bell', emoji: '🔔', play: templeBell },
  { id: 'ghanti', name: 'Aarti ghanti', emoji: '🛎️', play: aartiGhanti },
  { id: 'dhol', name: 'Dhol', emoji: '🥁', play: dhol },
  { id: 'shehnai', name: 'Shehnai', emoji: '🎺', play: shehnai },
  { id: 'applause', name: 'Applause', emoji: '👏', play: applause },
  { id: 'tada', name: 'Ta-da!', emoji: '✨', play: tada },
  { id: 'airhorn', name: 'Air horn', emoji: '📯', play: airhorn },
  { id: 'drumroll', name: 'Drum roll', emoji: '🪘', play: drumroll },
  { id: 'cymbal', name: 'Cymbal', emoji: '💥', play: cymbal },
  { id: 'rimshot', name: 'Ba-dum-tss', emoji: '😆', play: rimshot },
  { id: 'trombone', name: 'Sad trombone', emoji: '😢', play: sadTrombone },
  { id: 'whistle', name: 'Wolf whistle', emoji: '😙', play: wolfWhistle },
  { id: 'whoosh', name: 'Whoosh', emoji: '💨', play: whoosh },
  { id: 'ding', name: 'Ding', emoji: '🎐', play: ding },
  { id: 'boing', name: 'Boing', emoji: '🤪', play: boing },
];
