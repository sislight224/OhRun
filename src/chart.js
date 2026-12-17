// Turns a compiled song into a course.
//
// Core rule: a rune ("cue") sits exactly on a beat, and the obstacle it warns
// about follows half a beat later. Pressing as you cross the rune is both in
// time with the music and the safe move.
import { jumpHeight, jumpSeconds } from './rules.js';

export const DIFFICULTIES = ['easy', 'normal', 'hard'];

// Beats within a bar that carry a cue, by difficulty and section energy (0-3).
const RHYTHMS = {
  easy: [[[]], [[0]], [[0], [0, 2]], [[0, 2]]],
  normal: [[[]], [[0], [0, 2]], [[0, 2]], [[0, 2], [0, 2, 3], [0, 1, 2]]],
  hard: [[[]], [[0, 2]], [[0, 2], [0, 1, 2]], [[0, 1, 2, 3], [0, 1.5, 3], [0, 1, 2]]],
};

function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildChart(score, difficulty = 'normal') {
  const rnd = seeded(`${score.id}:${difficulty}`);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const { spb } = score;
  const cues = [];
  const obstacles = [];
  const path = [{ beat: -1, lane: 1, free: true }];
  let lane = 1;

  const step = () => (lane === 0 ? 1 : lane === 2 ? -1 : rnd() < 0.5 ? 1 : -1);

  for (const section of score.sections) {
    const rhythms = RHYTHMS[difficulty][section.level];
    for (let bar = 0; bar < section.beats / 4; bar += 8) {
      // Two-bar phrases arranged A A B A, so the course repeats like music does.
      const rhythmOf = { A: [pick(rhythms), pick(rhythms)], B: [pick(rhythms), pick(rhythms)] };
      const shapeOf = (bars) => bars.map((beats) => beats.map(() => pickAction(rnd)));
      const shapes = { A: shapeOf(rhythmOf.A), B: shapeOf(rhythmOf.B) };

      ['A', 'A', 'B', 'A'].forEach((k, p) => {
        for (let half = 0; half < 2; half++) {
          const b = bar + p * 2 + half;
          if (b >= section.beats / 4) return;
          const barBeat = section.beat + b * 4;

          if (section.level === 0 && b > 0 && b % 2 === 0) {
            // Calm sections: the star trail drifts between lanes, nothing to dodge.
            lane += step();
            path.push({ beat: barBeat - 0.5, lane, free: true });
          }

          rhythmOf[k][half].forEach((offset, i) => {
            const beat = barBeat + offset;
            const kind = shapes[k][half][i];
            const from = lane;
            let action = kind;
            if (kind === 'move') {
              const d = step();
              lane += d;
              action = d < 0 ? 'left' : 'right';
              path.push({ beat, lane, free: false });
              obstacles.push({ type: 'wall', lane: from, beat: beat + 0.5 });
              const other = 3 - from - lane;
              if (difficulty !== 'easy' && (from === 1 || rnd() < 0.5)) {
                obstacles.push({ type: 'wall', lane: other, beat: beat + 0.5 });
              }
            } else {
              obstacles.push({ type: kind === 'jump' ? 'hedge' : 'gate', lane: 1, beat: beat + 0.5 });
            }
            cues.push({ beat, action, from, to: lane });
          });
        }
      });
    }
  }

  const orbs = placeOrbs(score, cues, path);
  const timed = (o) => ({ ...o, t: o.beat * spb });
  return {
    id: score.id,
    difficulty,
    cues: cues.map(timed),
    obstacles: obstacles.map(timed),
    orbs: orbs.map(timed),
    path: path.map(timed),
  };
}

function pickAction(rnd) {
  const r = rnd();
  return r < 0.46 ? 'move' : r < 0.76 ? 'jump' : 'slide';
}

function laneAt(path, beat) {
  let lane = path[0].lane;
  for (const p of path) {
    if (p.beat >= beat) break;
    lane = p.lane;
  }
  return lane;
}

// Stars follow the melody: one per note, in the lane of the ideal route.
function placeOrbs(score, cues, path) {
  const orbs = [];
  const airborne = jumpSeconds(score.spb) / score.spb; // in beats
  for (const note of score.melody) {
    if (note.beat < 2) continue;
    let y = 1;
    let blocked = false;
    for (const c of cues) {
      const d = note.beat - c.beat;
      if (d < 0 || d >= 1) continue;
      if (c.action === 'jump' && d < airborne) y = 1 + jumpHeight(d / airborne);
      else if (c.action === 'slide' && d > 0) y = 0.5;
      else if (d === 0 && c.from !== c.to) blocked = true;
    }
    if (!blocked) orbs.push({ beat: note.beat, lane: laneAt(path, note.beat), y, midi: note.midi });
  }
  return orbs;
}
