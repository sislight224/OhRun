// Web Audio playback, sound effects, and the clock the whole game runs on.

const BANDS = 12;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.source = null;
    this.volume = 0.8;
    this.offsetMs = 0;
    this.buffers = new Map();
    this.jobs = new Map();
    this.worker = null;
    this.windNow = 0;
    this.bands = new Float32Array(BANDS);
    this.clock = new Clock(this);
  }

  /** Must be called from a user gesture; browsers block sound until then. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);
      this.muffle = ctx.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = 20000;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.6;
      this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
      this.muffle.connect(this.analyser).connect(this.master);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.5;
      this.sfx.connect(this.master);
      const noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
      this.noise = noise;
      // Wind: steady noise on a loop, silent until wind() lets it through.
      const air = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const a = air.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
      const gust = ctx.createBufferSource();
      gust.buffer = air;
      gust.loop = true;
      this.windTone = ctx.createBiquadFilter();
      this.windTone.type = 'bandpass';
      this.windTone.Q.value = 0.8;
      this.windTone.frequency.value = 300;
      this.windLevel = ctx.createGain();
      this.windLevel.gain.value = 0;
      gust.connect(this.windTone).connect(this.windLevel).connect(this.sfx);
      gust.start();
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** The music for a score, from its recorded file or the synthesiser. */
  load(score) {
    const key = score.track ? score.track.file : score.id;
    if (this.buffers.has(key)) {
      const buffer = this.buffers.get(key);
      this.keep(key, buffer);
      return Promise.resolve(buffer);
    }
    if (this.jobs.has(key)) return this.jobs.get(key).promise;
    return score.track ? this.download(key) : this.synthesise(key);
  }

  // Decoded songs are large, so only the two most recent stay in memory.
  keep(key, buffer) {
    this.buffers.delete(key);
    this.buffers.set(key, buffer);
    if (this.buffers.size > 2) this.buffers.delete(this.buffers.keys().next().value);
  }

  download(file) {
    const promise = (async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}music/${file}`);
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      // An offline context can decode before the player has clicked anything.
      const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await response.arrayBuffer());
      this.keep(file, buffer);
      return buffer;
    })().finally(() => this.jobs.delete(file));
    this.jobs.set(file, { promise, reject() {} });
    return promise;
  }

  // Runs off the main thread.
  synthesise(id) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./music/worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        const buffer = new AudioBuffer({ length: data.left.length, numberOfChannels: 2, sampleRate: data.sampleRate });
        buffer.copyToChannel(data.left, 0);
        buffer.copyToChannel(data.right, 1);
        this.keep(data.id, buffer);
        this.jobs.get(data.id).resolve(buffer);
        this.jobs.delete(data.id);
      };
      this.worker.onerror = (e) => {
        for (const job of this.jobs.values()) job.reject(new Error(e.message || 'Music worker failed'));
        this.jobs.clear();
        this.worker.terminate();
        this.worker = null;
      };
    }
    const job = {};
    job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    this.jobs.set(id, job);
    this.worker.postMessage({ id });
    return job.promise;
  }

  startSource(buffer, offset, gain, fadeIn) {
    this.stopSource(0.05);
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const level = ctx.createGain();
    level.gain.setValueAtTime(fadeIn ? 0.0001 : gain, ctx.currentTime);
    if (fadeIn) level.gain.linearRampToValueAtTime(gain, ctx.currentTime + fadeIn);
    source.connect(level).connect(this.muffle);
    this.muffle.frequency.cancelScheduledValues(ctx.currentTime);
    this.muffle.frequency.setValueAtTime(20000, ctx.currentTime);
    const at = ctx.currentTime + 0.08;
    source.start(at + Math.max(0, -offset), Math.max(0, offset));
    this.source = { source, level };
    return at - offset;
  }

  stopSource(fade = 0.3, slowDown = false) {
    if (!this.source) return;
    const { source, level } = this.source;
    const now = this.ctx.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(0, now, fade / 3);
    if (slowDown) source.playbackRate.setTargetAtTime(0.3, now, fade / 2);
    source.stop(now + fade * 1.5);
    this.source = null;
  }

  get latency() {
    return this.ctx ? this.ctx.outputLatency || this.ctx.baseLatency || 0 : 0;
  }

  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  star(midi) {
    if (!this.running) return;
    const { ctx } = this;
    const hz = 440 * 2 ** ((midi - 69) / 12);
    [[hz, 0.16, 0.3], [hz * 2, 0.06, 0.16]].forEach(([f, v, d]) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = f;
      g.gain.setValueAtTime(v, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0005, ctx.currentTime + d);
      osc.connect(g).connect(this.sfx);
      osc.start();
      osc.stop(ctx.currentTime + d);
    });
  }

  thump(rate, hz, volume) {
    if (!this.running) return;
    const { ctx } = this;
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    f.type = 'bandpass';
    f.frequency.value = hz;
    g.gain.value = volume;
    src.connect(f).connect(g).connect(this.sfx);
    src.start();
  }

  hit() {
    if (!this.running) return;
    this.thump(0.6, 240, 2.2);
    const now = this.ctx.currentTime;
    const f = this.muffle.frequency;
    f.cancelScheduledValues(now);
    f.setValueAtTime(420, now);
    f.setValueAtTime(420, now + 0.18);
    f.exponentialRampToValueAtTime(20000, now + 0.8);
  }

  /** A quiet bell for a perfect hit, an octave above the melody; a rising one for a milestone. */
  chime(midi, big) {
    if (!this.running) return;
    const { ctx } = this;
    (big ? [12, 19, 24] : [12]).forEach((up, i) => {
      const at = ctx.currentTime + i * 0.07;
      [[1, 0.11, 0.45], [2.76, 0.025, 0.2]].forEach(([ratio, volume, seconds]) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = 440 * 2 ** ((midi + up - 69) / 12) * ratio;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(volume, at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0005, at + seconds);
        osc.connect(g).connect(this.sfx);
        osc.start(at);
        osc.stop(at + seconds);
      });
    });
  }

  /** A short run of notes when an item is picked up. */
  toy(notes) {
    notes.forEach((midi, i) => setTimeout(() => this.star(midi), i * 70));
  }

  /** Wind on wild terrain, 0-1. Cheap to call every frame. */
  wind(amount) {
    if (!this.running || (Math.abs(amount - this.windNow) < 0.02 && (amount > 0 || this.windNow === 0))) return;
    this.windNow = amount;
    const now = this.ctx.currentTime;
    this.windLevel.gain.setTargetAtTime(amount * 0.38, now, 0.25);
    this.windTone.frequency.setTargetAtTime(300 + amount * 500, now, 0.25);
  }

  smash() { this.thump(0.8, 420, 1.1); }
  whoosh() { this.thump(1.4, 1500, 0.35); }
  click() { this.star(81); }

  /** Loudness of 12 bands from bass to treble, 0-1. Falls back to a fake beat when silent. */
  levels(beat) {
    if (this.running && this.source) {
      this.analyser.getByteFrequencyData(this.spectrum);
      for (let b = 0; b < BANDS; b++) {
        const from = Math.floor(1.6 ** b);
        const to = Math.min(this.spectrum.length, Math.max(from + 1, Math.floor(1.6 ** (b + 1))));
        let sum = 0;
        for (let i = from; i < to; i++) sum += this.spectrum[i];
        this.bands[b] = (sum / (to - from) / 255) ** 1.6;
      }
    } else {
      const p = Math.exp(-4 * (beat - Math.floor(beat)));
      for (let b = 0; b < BANDS; b++) this.bands[b] = 0.2 + 0.6 * p * (0.5 + 0.5 * Math.sin(b * 1.7 + Math.floor(beat) * 2.1));
    }
    return this.bands;
  }
}

// Song position as the player hears it. Follows the audio hardware clock, but
// smoothed: that clock advances in coarse steps that would make motion judder.
class Clock {
  constructor(audio) {
    this.audio = audio;
    this.t = 0;
    this.origin = null;
    this.lead = 0;
    this.tickedAt = performance.now();
  }

  startSilent(t) {
    this.audio.stopSource();
    this.origin = null;
    this.t = t;
    this.tickedAt = performance.now();
  }

  /** `lead` is where beat one falls in the file, in seconds. */
  startAudio(buffer, t, { gain = 1, fadeIn = 0, lead = 0 } = {}) {
    this.lead = lead;
    this.origin = this.audio.startSource(buffer, t + lead, gain, fadeIn);
    this.t = fadeIn ? t : this.raw();
    this.tickedAt = performance.now();
  }

  raw() {
    return this.audio.ctx.currentTime - this.origin - this.lead - this.audio.latency - this.audio.offsetMs / 1000;
  }

  tick(dt) {
    this.t += dt;
    this.tickedAt = performance.now();
    if (this.origin !== null && this.audio.source) {
      const error = this.raw() - this.t;
      this.t += Math.abs(error) > 0.08 ? error : error * Math.min(1, dt * 5);
    }
    return this.t;
  }

  /** Time right now, between frames, for judging input accurately. */
  now() { return this.t + Math.min(0.05, (performance.now() - this.tickedAt) / 1000); }
}
