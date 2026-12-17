import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, compileSong } from '../src/songs.js';
import { renderSong } from '../src/music/synth.js';

for (const song of SONGS) {
  test(`${song.id}: renders clean audio with the kick on the beat`, () => {
    const score = compileSong(song, { builtIn: true });
    const { left, right, sampleRate } = renderSong(score, 22050);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < left.length; i++) {
      assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]), `bad sample at ${i}`);
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
      sum += left[i];
    }
    assert.ok(peak > 0.5 && peak <= 0.95, `peak ${peak}`);
    assert.ok(Math.abs(sum / left.length) < 0.01, 'no DC offset');

    const rms = (from, to) => {
      let e = 0;
      const a = Math.round(from * sampleRate);
      const b = Math.round(to * sampleRate);
      for (let i = a; i < b; i++) e += left[i] ** 2;
      return Math.sqrt(e / (b - a));
    };
    const sectionRms = (s) => rms(s.beat * score.spb, (s.beat + s.beats) * score.spb);
    const drop = score.sections.find((s) => s.name === 'drop');
    assert.ok(sectionRms(drop) > sectionRms(score.sections[0]) * 1.3, 'drop is louder than the intro');

    // Low-pass the drop and check that energy jumps on beats, not between them.
    let lp = 0;
    const low = Float32Array.from(left, (x) => (lp += (x - lp) * 0.02));
    const energy = (beat) => {
      const a = Math.round(beat * score.spb * sampleRate);
      let e = 0;
      for (let i = a; i < a + sampleRate * 0.07; i++) e += low[i] ** 2;
      return e;
    };
    let on = 0;
    let off = 0;
    for (let b = drop.beat; b < drop.beat + 16; b++) { on += energy(b); off += energy(b - 0.12); }
    assert.ok(on > off * 1.5, `on-beat ${on.toFixed(1)} vs before-beat ${off.toFixed(1)}`);
  });
}
