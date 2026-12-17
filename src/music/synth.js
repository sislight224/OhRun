// A small software synthesiser: compiled song in, stereo PCM out.
// It is plain JavaScript on typed arrays, so it runs in a Web Worker in the game
// and in Node for the tests. Each distinct note is rendered once and mixed many
// times, which keeps a whole song to a second or two.

const TAU = Math.PI * 2;
const TAIL_SECONDS = 3;

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Band-limited step correction: removes most aliasing from saw and pulse edges.
function polyBlep(p, dt) {
  if (p < dt) { const x = p / dt; return x + x - x * x - 1; }
  if (p > 1 - dt) { const x = (p - 1) / dt; return x * x + x + x + 1; }
  return 0;
}

class Saw {
  constructor(hz, sr, phase = 0) { this.dt = hz / sr; this.p = phase; }
  next(mod = 1) {
    const dt = this.dt * mod;
    const v = 2 * this.p - 1 - polyBlep(this.p, dt);
    this.p += dt;
    if (this.p >= 1) this.p -= 1;
    return v;
  }
}

// State-variable filter (trapezoidal), stable while the cutoff is being swept.
class Filter {
  constructor(sr, q = 0.8) { this.sr = sr; this.k = 1 / q; this.a = 0; this.b = 0; this.high = 0; this.band = 0; }
  low(x, hz) {
    const g = Math.tan(Math.PI * Math.min(hz, this.sr * 0.45) / this.sr);
    const a1 = 1 / (1 + g * (g + this.k));
    const v3 = x - this.b;
    const v1 = a1 * (this.a + g * v3);
    const v2 = this.b + g * v1;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
    return v2;
  }
}

const release = (t, hold, rel) => (t < hold ? 1 : Math.max(0, 1 - (t - hold) / rel));

// Each instrument returns [left, right]; mono ones return the same array twice.
const INSTRUMENTS = {
  kick(sr) {
    const out = new Float32Array(sr * 0.36);
    let p = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      p += (47 + 150 * Math.exp(-t * 36)) / sr;
      out[i] = Math.sin(TAU * p) * Math.exp(-t * 8) * release(t, 0.3, 0.06) + Math.exp(-t * 700) * 0.4;
    }
    return [out, out];
  },
  snare(sr, _hz, _len, rnd) {
    const out = new Float32Array(sr * 0.26);
    const f = new Filter(sr, 0.7);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      f.low(rnd() * 2 - 1, 1600);
      out[i] = f.high * 0.5 * Math.exp(-t * 17) + Math.sin(TAU * (185 * t + 0.6 * (1 - Math.exp(-t * 60)))) * 0.5 * Math.exp(-t * 26);
    }
    return [out, out];
  },
  hat: (sr, _hz, _len, rnd) => noiseHat(sr, rnd, 0.06, 75),
  openhat: (sr, _hz, _len, rnd) => noiseHat(sr, rnd, 0.2, 17),
  crash(sr, _hz, _len, rnd) {
    const make = () => {
      const out = new Float32Array(sr * 2.2);
      const f = new Filter(sr, 0.6);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        f.low(rnd() * 2 - 1, 4200);
        out[i] = f.high * 0.35 * Math.exp(-t * 2.2) * release(t, 1.9, 0.3);
      }
      return out;
    };
    return [make(), make()];
  },
  riser(sr, _hz, len, rnd) {
    const make = () => {
      const out = new Float32Array(sr * len);
      const f = new Filter(sr, 2.5);
      for (let i = 0; i < out.length; i++) {
        const u = i / out.length;
        f.low(rnd() * 2 - 1, 300 * 24 ** u);
        out[i] = f.band * 0.42 * u * u * release(i / sr, len - 0.05, 0.05);
      }
      return out;
    };
    return [make(), make()];
  },
  bass(sr, hz, len) {
    const out = new Float32Array(sr * (len + 0.06));
    const a = new Saw(hz, sr);
    const b = new Saw(hz * 1.006, sr, 0.4);
    const f = new Filter(sr, 1.3);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const body = f.low((a.next() + b.next()) * 0.4, 220 + 1500 * Math.exp(-t * 13));
      out[i] = (body + Math.sin(TAU * hz * t) * 0.65) * Math.min(1, t * 400) * release(t, len, 0.05);
    }
    return [out, out];
  },
  pad(sr, hz, len, rnd) {
    const make = (spread) => {
      const out = new Float32Array(sr * (len + 0.7));
      const voices = [1 - spread, 1 + spread * 0.6, 1 + spread * 1.5].map((d) => new Saw(hz * d, sr, rnd()));
      const f = new Filter(sr, 0.7);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        const x = voices[0].next() + voices[1].next() + voices[2].next();
        out[i] = f.low(x * 0.22, 750 + 500 * Math.sin(t * 1.3)) * Math.min(1, t / 0.28) * release(t, len, 0.65);
      }
      return out;
    };
    return [make(0.004), make(0.0055)];
  },
  pluck(sr, hz) {
    const out = new Float32Array(sr * 0.42);
    const a = new Saw(hz, sr);
    const f = new Filter(sr, 1.6);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const x = a.next() * 0.45 + Math.sin(TAU * hz * t) * 0.4;
      out[i] = f.low(x, 500 + 4200 * Math.exp(-t * 18)) * Math.min(1, t * 600) * Math.exp(-t * 8.5) * release(t, 0.36, 0.05);
    }
    return [out, out];
  },
  lead(sr, hz, len, rnd) {
    const make = (d) => {
      const out = new Float32Array(sr * (len + 0.12));
      const voices = [1 - d, 1 + d, 0.5].map((r) => new Saw(hz * r, sr, rnd()));
      const f = new Filter(sr, 0.9);
      for (let i = 0; i < out.length; i++) {
        const t = i / sr;
        const vib = 1 + 0.004 * Math.sin(TAU * 5.4 * t) * Math.min(1, Math.max(0, (t - 0.16) * 5));
        const x = voices[0].next(vib) * 0.34 + voices[1].next(vib) * 0.34 + voices[2].next(vib) * 0.22;
        out[i] = f.low(x, 1900 + 2600 * Math.exp(-t * 6)) * Math.min(1, t * 160) * (0.72 + 0.28 * Math.exp(-t * 5)) * release(t, len * 0.94, 0.1);
      }
      return out;
    };
    return [make(0.0035), make(0.005)];
  },
  bell(sr, hz) {
    const out = new Float32Array(sr * 1.5);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const mod = Math.sin(TAU * hz * 3.5 * t) * 1.3 * Math.exp(-t * 6);
      out[i] = (Math.sin(TAU * hz * t + mod) * 0.5 + Math.sin(TAU * hz * 2 * t) * 0.12 * Math.exp(-t * 4)) * Math.min(1, t * 500) * Math.exp(-t * 3.2) * release(t, 1.3, 0.2);
    }
    return [out, out];
  },
};

function noiseHat(sr, rnd, seconds, decay) {
  const out = new Float32Array(sr * seconds);
  const f = new Filter(sr, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    f.low(rnd() * 2 - 1, 7500);
    out[i] = f.high * 0.5 * Math.exp(-t * decay) * release(t, seconds - 0.01, 0.01);
  }
  return [out, out];
}

// gain, how far the kick pushes the sound down, reverb send, delay send
const MIX = {
  kick: [0.95, 0, 0, 0],
  snare: [0.5, 0, 0.12, 0],
  hat: [0.26, 0, 0, 0],
  openhat: [0.26, 0, 0.03, 0],
  crash: [0.5, 0, 0.2, 0],
  riser: [0.4, 0.2, 0.25, 0],
  bass: [0.5, 0.7, 0, 0],
  pad: [0.34, 0.6, 0.35, 0],
  pluck: [0.3, 0.45, 0.22, 0.4],
  lead: [0.42, 0.25, 0.25, 0.3],
  bell: [0.4, 0.2, 0.4, 0.35],
};

// Freeverb-style reverb: parallel combs into series all-pass filters.
function addReverb(send, out, sr, offset) {
  const combs = [1116, 1277, 1422, 1617].map((n) => ({ buf: new Float32Array(Math.round(((n + offset) * sr) / 44100)), i: 0, lp: 0 }));
  const passes = [556, 225].map((n) => ({ buf: new Float32Array(Math.round(((n + offset) * sr) / 44100)), i: 0 }));
  for (let n = 0; n < send.length; n++) {
    const x = send[n] + 1e-18;
    let y = 0;
    for (let c = 0; c < combs.length; c++) {
      const cb = combs[c];
      const v = cb.buf[cb.i];
      cb.lp = v * 0.72 + cb.lp * 0.28;
      cb.buf[cb.i] = x + cb.lp * 0.83;
      if (++cb.i === cb.buf.length) cb.i = 0;
      y += v;
    }
    y *= 0.25;
    for (let a = 0; a < passes.length; a++) {
      const ap = passes[a];
      const v = ap.buf[ap.i];
      ap.buf[ap.i] = y + v * 0.5;
      y = v - y;
      if (++ap.i === ap.buf.length) ap.i = 0;
    }
    out[n] += y;
  }
}

/** Render a compiled song. Returns { left, right, sampleRate }. */
export function renderSong(score, sampleRate = 44100) {
  const sr = sampleRate;
  const length = Math.ceil((score.duration + TAIL_SECONDS) * sr);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const reverbSend = new Float32Array(length);
  const delaySend = new Float32Array(length);
  const rnd = makeRandom(20260);

  // Side-chain curve: everything musical breathes around the kick drum.
  const duck = new Float32Array(length);
  const duckLen = Math.floor(score.spb * 0.9 * sr);
  for (const e of score.events) {
    if (e.inst !== 'kick') continue;
    const at = Math.round(e.beat * score.spb * sr);
    for (let i = 0; i < duckLen && at + i < length; i++) {
      duck[at + i] = Math.max(duck[at + i], e.vel * Math.exp((-5 * i) / duckLen) * (1 - i / duckLen));
    }
  }

  const cache = new Map();
  for (const e of score.events) {
    const key = `${e.inst}|${e.midi}|${e.len}`;
    let note = cache.get(key);
    if (!note) {
      note = INSTRUMENTS[e.inst](sr, midiHz(e.midi), e.len * score.spb, rnd);
      cache.set(key, note);
    }
    const [gain, duckAmount, rev, dly] = MIX[e.inst];
    const gl = gain * e.vel * Math.min(1, 1 - e.pan);
    const gr = gain * e.vel * Math.min(1, 1 + e.pan);
    const at = Math.round(e.beat * score.spb * sr);
    const [nl, nr] = note;
    const n = Math.min(nl.length, length - at);
    for (let i = 0; i < n; i++) {
      const k = at + i;
      const d = 1 - duck[k] * duckAmount;
      const l = nl[i] * gl * d;
      const r = nr[i] * gr * d;
      left[k] += l;
      right[k] += r;
      reverbSend[k] += (l + r) * 0.5 * rev;
      delaySend[k] += (l + r) * 0.5 * dly;
    }
  }

  // Ping-pong delay, dotted eighth, feeding back across the channels.
  const step = Math.round(score.spb * 0.75 * sr);
  const echo = delaySend;
  for (let i = step; i < length; i++) echo[i] += echo[i - step] * 0.42;
  for (let i = step; i < length; i++) {
    const side = Math.floor(i / step) % 2;
    const v = echo[i - step] * 0.6;
    left[i] += v * (side ? 0.8 : 0.45);
    right[i] += v * (side ? 0.45 : 0.8);
    reverbSend[i] += v * 0.2;
  }

  addReverb(reverbSend, left, sr, 0);
  addReverb(reverbSend, right, sr, 23);

  // Soft limit, normalise, and fade the tail.
  let peak = 0;
  for (let i = 0; i < length; i++) {
    left[i] = Math.tanh(left[i] * 1.15);
    right[i] = Math.tanh(right[i] * 1.15);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const norm = peak > 0 ? 0.92 / peak : 1;
  const fade = sr * 2;
  for (let i = 0; i < length; i++) {
    const g = norm * Math.min(1, (length - i) / fade);
    left[i] *= g;
    right[i] *= g;
  }
  return { left, right, sampleRate: sr };
}
