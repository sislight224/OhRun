// Stretches where the road leaves the flat: up cliffs, along walls, through canyons.
//
// Gameplay never notices. Lanes, jumps and timing live in straight "road space", and
// Path bends that space for drawing: every point keeps its place across the road while
// the road itself pitches up or rolls over. The runner's spot is always the origin, so
// it is the world that tilts around the runner.

export const TERRAIN = {
  climb: { name: 'Scale the wall', min: 20, max: 24 },
  wallrun: { name: 'Wall run', min: 14, max: 20 },
  canyon: { name: 'Canyon', min: 14, max: 24 },
  twist: { name: 'Corkscrew', min: 20, max: 24 },
};

const GAP = 14; // fewest beats between stretches, so one is always over before the next is in view
const RISE = 6; // beats to turn from the flat onto a wall
const CREST = 8; // beats to come over the top
const LEAN = 4; // beats to tip sideways
const QUARTER = Math.PI / 2;

const smooth = (u) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };

/** Where the stretches go: clear of the places where roads split and meet. */
export function planTerrain(score, junctions, rnd) {
  const blocked = junctions.flatMap((j) => [[j.from - 6, j.from + 5], [j.to - 5, j.to + 2]]).concat([[score.totalBeats - 6, Infinity]]).sort((a, b) => a[0] - b[0]);
  const list = [];
  let bag = [];
  let side = 1;
  let start = 8;
  for (const [a, z] of blocked) {
    for (;;) {
      const room = a - start;
      if (!bag.length) bag = Object.keys(TERRAIN);
      const fits = bag.filter((type) => TERRAIN[type].min <= room);
      if (!fits.length) break;
      const type = fits[Math.floor(rnd() * fits.length)];
      bag.splice(bag.indexOf(type), 1);
      const to = start + Math.min(room, TERRAIN[type].max);
      list.push({ type, from: start, to, side, t: start * score.spb });
      side = -side;
      start = to + GAP;
    }
    start = Math.max(start, z);
  }
  return list;
}

/** Over the top of a climb the road ahead is hidden, so nothing to react to may be there. */
export const terrainQuiet = (s) => (s.type === 'climb' ? [[s.to - CREST - 1, s.to + 1.5]] : []);

/** Does this kind of stretch run over rock, rather than on the glass road alone? */
export const onRock = (s) => s.type !== 'twist';

/** How far into a stretch a beat is: 0 outside, 1 well inside. */
export const within = (s, beat) => smooth((beat - s.from) / 4) * (1 - smooth((beat - s.to + 4) / 4));

/** The road's pitch and roll at a beat, in radians. `tilt` 0-1 softens both. */
export function angles(stretches, beat, tilt = 1) {
  let pitch = 0;
  let roll = 0;
  for (const s of stretches) {
    if (beat <= s.from) break;
    if (s.type === 'twist') {
      const u = Math.min(1, (beat - s.from) / (s.to - s.from));
      // Only a full turn ends upright; a softened one rocks over and back instead.
      roll += s.side * (tilt >= 1 ? 4 * QUARTER * smooth(u) : tilt * 1.2 * Math.sin(u * Math.PI * 2) * Math.sin(u * Math.PI));
    } else if (beat < s.to) {
      if (s.type === 'climb') pitch += tilt * QUARTER * (smooth((beat - s.from) / RISE) - smooth((beat - s.to + CREST) / CREST));
      else if (s.type === 'wallrun') roll += tilt * s.side * 1.48 * smooth((beat - s.from) / LEAN) * (1 - smooth((beat - s.to + LEAN) / LEAN));
      else pitch += tilt * 0.15 * Math.sin(((beat - s.from) * Math.PI) / 4) * within(s, beat);
    }
  }
  return { pitch, roll };
}

/** How hard the wind blows at a beat, 0-1: the further the road leans, the stronger. */
export function windAt(stretches, beat, tilt = 1) {
  const { pitch, roll } = angles(stretches, beat, tilt);
  const lean = Math.min(1, 1 - Math.cos(pitch) * Math.cos(roll));
  const draught = stretches.reduce((most, s) => (s.type === 'canyon' ? Math.max(most, 0.35 * within(s, beat)) : most), 0);
  return Math.max(lean, draught);
}

export const STEP = 3.5; // road length between samples
export const BEHIND = 4; // samples behind the runner
export const SAMPLES = 50;

/** The bent road around the runner, as samples the shaders can follow. */
export class Path {
  constructor() {
    this.samples = new Float32Array(SAMPLES * 4); // height, depth, pitch, roll; pitch is relative
    this.pitch = 0;
    this.roll = 0;
  }

  /** `units` is the road length of one beat. */
  update(stretches, beat, units, tilt) {
    const here = angles(stretches, beat, tilt);
    this.pitch = here.pitch;
    this.roll = here.roll;
    const set = (i, y, z, a) => this.samples.set([y, z, a.pitch - here.pitch, a.roll], i * 4);
    set(BEHIND, 0, 0, here);
    for (const dir of [1, -1]) {
      let y = 0;
      let z = 0;
      for (let i = BEHIND + dir; i >= 0 && i < SAMPLES; i += dir) {
        const s = (i - BEHIND) * STEP;
        const mid = angles(stretches, beat + (s - (dir * STEP) / 2) / units, tilt).pitch - here.pitch;
        y += dir * STEP * Math.sin(mid);
        z -= dir * STEP * Math.cos(mid);
        set(i, y, z, angles(stretches, beat + s / units, tilt));
      }
    }
  }

  sample(u, k) {
    const i = Math.floor(u) * 4 + k;
    return this.samples[i] + (this.samples[i + 4] - this.samples[i]) * (u % 1);
  }

  /** Pitch and roll of the road at road-space depth z, as the runner sees them. */
  facing(z) {
    const u = Math.min(SAMPLES - 1.001, Math.max(0, BEHIND - z / STEP));
    return { pitch: this.sample(u, 2), roll: this.sample(u, 3) };
  }

  /** Bend a point from road space, in place. The same sum as onPath() in gfx/shared.js. */
  place(p) {
    const along = BEHIND - p.z / STEP;
    const u = Math.min(SAMPLES - 1.001, Math.max(0, along));
    const at = (k) => this.sample(u, k);
    const over = (along - u) * STEP; // past the last sample the road runs straight on
    const roll = at(3);
    const x = p.x * Math.cos(roll) - p.y * Math.sin(roll);
    const up = p.x * Math.sin(roll) + p.y * Math.cos(roll);
    const y = up * Math.cos(at(2)) + at(0) + over * Math.sin(at(2));
    p.z = up * Math.sin(at(2)) + at(1) - over * Math.cos(at(2));
    p.x = x * Math.cos(this.roll) + y * Math.sin(this.roll);
    p.y = y * Math.cos(this.roll) - x * Math.sin(this.roll);
    return p;
  }
}
