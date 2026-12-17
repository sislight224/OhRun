// Turns a compiled song into a course.
//
// Core rule: a rune ("cue") sits exactly on a beat, and the obstacle it warns
// about follows half a beat later. Pressing as you cross the rune is both in
// time with the music and the safe move.
import { jumpHeight, jumpSeconds } from './rules.js';
import { ITEM_LEAD, entryLane, planJunctions } from './routes.js';
import { planTerrain, terrainQuiet } from './terrain.js';
import { planToys, routeToy, toyQuiet, toyStarless } from './toys.js';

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
  const junctions = planJunctions(score);
  const terrain = planTerrain(score, junctions, seeded(`${score.id}:terrain`));
  const hidden = terrain.flatMap(terrainQuiet);

  for (const j of junctions) j.item = { beat: j.from - ITEM_LEAD };
  const toys = planToys(score, junctions, seeded(`${score.id}:${difficulty}:toys`));

  // Keep the road clear where players reach for an item or choose and leave a road.
  const quiet = junctions.flatMap((j) => [[j.from - ITEM_LEAD - 2, j.from - ITEM_LEAD + 0.75], [j.from - 2, j.from + 2], [j.to - 2, j.to + 2]]).concat(toys.map(toyQuiet), hidden);
  const main = layRoad(score.sections, { difficulty, rnd, lane: 1, skip: (b) => quiet.some(([a, z]) => b >= a && b < z) });
  const noStars = junctions.flatMap((j) => [[j.from - ITEM_LEAD - 0.9, j.from - ITEM_LEAD + 0.9], [j.from - 0.9, j.from + 0.9]]).concat(toys.map(toyStarless));
  main.orbs = placeOrbs(score, score.melody.filter((n) => n.beat >= 2 && !noStars.some(([a, z]) => n.beat > a && n.beat < z)), main);
  main.toys = placeToys(toys, main.path);

  const roads = [main];
  for (const j of junctions) {
    const beat = j.from - ITEM_LEAD;
    const here = laneAt(main.path, beat);
    j.item = { type: j.type === 'bonus' ? 'key' : 'prism', beat, t: beat * score.spb, lane: here === 1 ? (j.side || 1) + 1 : 1, y: 1.15, j: j.index };
    j.mainLane = { item: laneAt(main.path, beat + 0.5), end: laneAt(main.path, j.to) };
    for (const route of j.routes) {
      const road = route === 'bonus' ? layBonus(score, j, rnd) : layBranch(score, j, route, difficulty, rnd, hidden);
      for (const list of [road.cues, road.obstacles, road.orbs, road.path, road.toys]) for (const o of list) Object.assign(o, { j: j.index, route });
      roads.push(road);
    }
  }

  const gather = (kind) => roads.flatMap((r) => r[kind]).map((o) => ({
    ...o,
    t: o.beat * score.spb,
    // For the main road: which junction's stretch this falls in, if any.
    within: o.route ? -1 : junctions.findIndex((j) => o.beat >= j.from && o.beat < j.to),
  })).sort((a, b) => a.t - b.t);
  return {
    id: score.id, difficulty, spb: score.spb, junctions, terrain, items: junctions.map((j) => j.item),
    cues: gather('cues'), obstacles: gather('obstacles'), orbs: gather('orbs'), path: gather('path'), toys: gather('toys'),
  };
}

// Lay cues and obstacles over some sections of the song.
function layRoad(sections, { difficulty, rnd, lane, skip }) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const cues = [];
  const obstacles = [];
  const path = [{ beat: -1, lane, free: true }];
  const step = () => (lane === 0 ? 1 : lane === 2 ? -1 : rnd() < 0.5 ? 1 : -1);

  for (const section of sections) {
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

          if (section.level === 0 && b > 0 && b % 2 === 0 && !skip(barBeat - 0.5)) {
            // Calm sections: the star trail drifts between lanes, nothing to dodge.
            lane += step();
            path.push({ beat: barBeat - 0.5, lane, free: true });
          }

          rhythmOf[k][half].forEach((offset, i) => {
            const beat = barBeat + offset;
            if (skip(beat)) return;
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
  return { cues, obstacles, path };
}

// One side of a split: the calm road is sparser, the wild one a step harder with gems.
function layBranch(score, j, route, difficulty, rnd, hidden) {
  const wild = route === 'right';
  const toy = routeToy(j, route);
  const quiet = [toyQuiet(toy), ...hidden];
  const harder = DIFFICULTIES[Math.min(2, DIFFICULTIES.indexOf(difficulty) + 1)];
  const road = layRoad([{ beat: j.from, beats: j.to - j.from, level: wild ? 3 : 1 }], {
    difficulty: wild ? harder : 'easy', rnd, lane: entryLane(j, route), skip: (b) => b < j.from + 4 || b > j.to - 4 || quiet.some(([a, z]) => b >= a && b < z),
  });
  road.orbs = placeOrbs(score, starsBetween(score, j).filter(clearOf(toy)), road);
  road.toys = placeToys([toy], road.path);
  if (wild) road.orbs.forEach((o, i) => { if (i % 6 === 5) o.gem = true; });
  return road;
}

// The bonus road: no obstacles, a winding trail of stars on every half beat, a gem a bar.
function layBonus(score, j, rnd) {
  let lane = entryLane(j, 'bonus');
  const path = [{ beat: -1, lane, free: true }];
  for (let beat = j.from + 4; beat < j.to - 1; beat += 2) {
    lane += lane === 0 ? 1 : lane === 2 ? -1 : rnd() < 0.5 ? 1 : -1;
    path.push({ beat: beat - 0.5, lane, free: true });
  }
  const notes = [];
  for (let beat = j.from + 1; beat <= j.to - 1.25; beat += 0.5) {
    const note = score.melody.findLast((n) => n.beat <= beat);
    notes.push({ beat, midi: note ? note.midi : 72 });
  }
  const toy = routeToy(j, 'bonus');
  const orbs = placeOrbs(score, notes.filter(clearOf(toy)), { cues: [], path });
  for (const o of orbs) if (o.beat % 4 === 2) o.gem = true;
  return { cues: [], obstacles: [], path, orbs, toys: placeToys([toy], path) };
}

const starsBetween = (score, j) => score.melody.filter((n) => n.beat >= j.from + 1 && n.beat <= j.to - 1.25);

const clearOf = (toy) => {
  const [a, z] = toyStarless(toy);
  return (n) => n.beat <= a || n.beat >= z;
};

// Items wait on the safe lane, except gifts, which are one lane over.
function placeToys(toys, path) {
  return toys.map((toy) => {
    const here = laneAt(path, toy.beat);
    const lane = toy.type !== 'gift' ? here : here === 1 ? (toy.beat % 8 === 3 ? 0 : 2) : 1;
    return { ...toy, lane, back: laneAt(path, toy.beat + 0.55), y: 1.15 };
  });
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
function placeOrbs(score, notes, { cues, path }) {
  const orbs = [];
  const airborne = jumpSeconds(score.spb) / score.spb; // in beats
  for (const note of notes) {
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

/**
 * The perfect run as timed steps. `choose(junction)` names the road to take, or 'main'.
 * Each step says which lane to be in and, for cues, what to press.
 */
export function idealRoute(chart, choose = () => 'main') {
  const { spb, junctions } = chart;
  const taken = junctions.map(choose);
  const onPlan = (o) => (o.route ? taken[o.j] === o.route : o.within < 0 || taken[o.within] === 'main');
  const steps = [
    ...chart.cues.filter(onPlan).map((c) => ({ t: c.t, lane: c.from, action: c.action, to: c.to })),
    ...chart.path.filter((p) => p.free && p.beat > 0 && onPlan(p)).map((p) => ({ t: p.t, lane: p.lane, to: p.lane })),
  ];
  const go = (beat, lane) => steps.push({ t: beat * spb, lane, to: lane });
  junctions.forEach((j, i) => {
    if (taken[i] === 'main') return;
    go(j.item.beat - 1, j.item.lane);
    go(j.item.beat + 0.5, j.mainLane.item);
    go(j.from - 1, entryLane(j, taken[i]));
    go(j.to - 1, j.mainLane.end);
  });
  for (const toy of chart.toys.filter((x) => x.type === 'gift' && onPlan(x))) {
    go(toy.beat - 1, toy.lane);
    go(toy.beat + 0.5, toy.back);
  }
  return steps.sort((a, b) => a.t - b.t);
}
