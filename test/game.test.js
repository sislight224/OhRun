import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, compileSong } from '../src/songs.js';
import { DIFFICULTIES, buildChart, idealRoute } from '../src/chart.js';
import { Sim } from '../src/sim.js';
import { WINDOWS } from '../src/rules.js';
import { routeOffset } from '../src/routes.js';
import { SURPRISES, TOYS } from '../src/toys.js';
import { PRICES, START, isOpen, nextGoal, priceOf, unlock } from '../src/unlocks.js';
import { readSave } from '../src/save.js';
import { HEROES } from '../src/gfx/runner.js';
import { PLACES } from '../src/gfx/worlds.js';
import { Path, SAMPLES, STEP, TERRAIN, angles, terrainQuiet, windAt } from '../src/terrain.js';

// Every world with its recorded track and with its built-in stand-in.
const courses = [false, true].flatMap((builtIn) => SONGS.flatMap((song) => DIFFICULTIES.map((difficulty) => {
  const score = compileSong(song, { builtIn });
  return { name: `${song.id}/${difficulty}${builtIn ? '/built-in' : ''}`, score, chart: buildChart(score, difficulty) };
})));

// Ways to run a course: ignore the items, or take every side road.
const PLANS = {
  'main road': () => 'main',
  'bonus and calm roads': (j) => (j.type === 'bonus' ? 'bonus' : 'left'),
  'bonus and wild roads': (j) => (j.type === 'bonus' ? 'bonus' : 'right'),
};

// Take the items' powers away, so a bubble or giant cannot hide an unfair obstacle.
function powerless(sim) {
  sim.give = () => {};
  return sim;
}

// Plays the ideal route with every cue press shifted by `shift(i)` seconds.
function play({ score, chart }, plan, shift) {
  const sim = powerless(new Sim(chart, score));
  const steps = idealRoute(chart, plan).map((s, i) => ({ ...s, t: s.t + (s.action ? shift(i) : 0) })).sort((a, b) => a.t - b.t);
  for (const s of steps) {
    while (!s.action && sim.lane !== s.lane) sim.press(s.lane < sim.lane ? 'left' : 'right', s.t);
    if (s.action) sim.press(s.action, s.t);
  }
  sim.advance(score.duration + 1);
  return sim;
}

for (const course of courses) {
  for (const [name, plan] of Object.entries(PLANS)) {
    test(`${course.name}, ${name}: autopilot collects everything without a hit`, () => {
      const sim = new Sim(course.chart, course.score, { auto: true, autoRoute: plan });
      sim.advance(course.score.duration + 1);
      const r = sim.results();
      assert.equal(sim.hits, 0);
      assert.equal(r.counts.perfect, r.cues);
      assert.equal(r.counts.orb, r.orbs);
      assert.equal(r.counts.toy, r.toys);
      assert.ok(sim.finished);
      assert.equal(r.rank, 'S');
      assert.deepEqual(sim.taken, course.chart.junctions.map(plan));

      const plain = powerless(new Sim(course.chart, course.score, { auto: true, autoRoute: plan }));
      plain.advance(course.score.duration + 1);
      assert.equal(plain.hits, 0, 'safe without any powers');
      assert.equal(plain.counts.orb, r.orbs, 'every star is in reach without a magnet');
    });

    test(`${course.name}, ${name}: any press inside the timing window survives`, () => {
      const edge = WINDOWS.good - 0.002;
      const patterns = [() => edge, () => -edge, (i) => (i % 2 ? edge : -edge), (i) => (i % 3 ? -edge : edge)];
      for (const shift of patterns) assert.equal(play(course, plan, shift).hits, 0, `shift ${shift(0)}`);
    });
  }

  test(`${course.name}: has both kinds of junction, and roads meet again`, () => {
    const { junctions } = course.chart;
    assert.ok(junctions.some((j) => j.type === 'bonus') && junctions.some((j) => j.type === 'fork'));
    junctions.forEach((j, i) => {
      assert.ok(j.item.beat >= (i ? junctions[i - 1].to + 2 : 2), 'item comes after the last junction has closed');
      for (const r of j.routes) for (const beat of [j.from, j.to]) assert.equal(Math.abs(routeOffset(j, r, beat).x), 0);
    });
  });

  test(`${course.name}: doing nothing loses`, () => {
    const sim = new Sim(course.chart, course.score);
    sim.advance(course.score.duration + 1);
    assert.ok(sim.dead);
    assert.ok(!sim.finished);
  });

  test(`${course.name}: cues land on beats and leave time to react`, () => {
    for (const plan of Object.values(PLANS)) {
    const cues = idealRoute(course.chart, plan).filter((x) => x.action).map((x) => ({ beat: Math.round((x.t / course.score.spb) * 4) / 4 }));
    assert.ok(cues.length > 20);
    cues.forEach((c, i) => {
      assert.equal(c.beat * 2 % 1, 0);
      if (i) assert.ok(c.beat - cues[i - 1].beat >= 1, `cues ${i - 1} and ${i} too close`);
    });
    }
  });
}

test('harder settings add more cues', () => {
  for (const song of SONGS) {
    const score = compileSong(song);
    const [easy, normal, hard] = DIFFICULTIES.map((d) => buildChart(score, d).cues.length);
    assert.ok(easy < normal && normal < hard, `${song.id}: ${easy} ${normal} ${hard}`);
  }
});

test('results do not depend on frame rate', () => {
  const { chart, score } = courses[4];
  const run = (fps) => {
    const sim = new Sim(chart, score, { auto: true });
    for (let t = 0; t < score.duration + 1; t += 1 / fps) sim.advance(t);
    return sim.results();
  };
  assert.deepEqual(run(20).counts, run(144).counts);
  assert.equal(run(20).score, run(144).score);
});

test('a hit breaks the combo and costs health', () => {
  const { chart, score } = courses[1];
  const events = [];
  const sim = new Sim(chart, score, { onEvent: (e) => events.push(e.type) });
  sim.advance(chart.obstacles[0].t + 0.01);
  if (!sim.hits) sim.advance(chart.obstacles[3].t + 0.01);
  assert.ok(sim.hits >= 1);
  assert.ok(sim.health < 100);
  assert.ok(events.includes('hit'));
  assert.equal(sim.smashed.size, sim.hits);
});

test('side roads pay: bonus adds points, wild beats calm', () => {
  for (const { chart, score, name } of courses) {
    const points = Object.values(PLANS).map((autoRoute) => {
      const sim = new Sim(chart, score, { auto: true, autoRoute });
      sim.advance(score.duration + 1);
      return sim.score;
    });
    assert.ok(points[2] > points[1] && points[2] > points[0], `${name}: ${points}`);
  }
});

test('an unopened junction changes nothing; a key alone does not force you off', () => {
  const { chart, score } = courses[1];
  const j = chart.junctions.find((x) => x.type === 'bonus');
  const sim = new Sim(chart, score);
  sim.advance(j.t + 0.01);
  if (!sim.open[j.index]) assert.equal(sim.taken[j.index], 'main');
  const other = new Sim(chart, score);
  other.open[j.index] = true;
  other.lane = 1;
  other.resolve({ kind: 'junction', ref: j, t: j.t });
  assert.equal(other.taken[j.index], 'main');
});

// A sim holding one power from just before the first obstacle of a kind.
function holding(type, options) {
  const { chart, score } = courses[1];
  const events = [];
  const sim = new Sim(chart, score, { onEvent: (e) => events.push(e), ...options });
  sim.timeline = sim.timeline.filter((e) => e.kind !== 'toy');
  sim.give({ type }, 0);
  return { sim, chart, score, events, count: (name) => events.filter((e) => e.type === name).length };
}

test('every course has fun items, spaced out and clear of junctions', () => {
  for (const { chart, name } of courses) {
    const main = chart.toys.filter((x) => !x.route);
    assert.ok(main.length >= 5, `${name}: ${main.length}`);
    assert.ok(new Set(chart.toys.map((x) => x.type)).size >= 4, name);
    main.forEach((toy, i) => {
      assert.ok(TOYS[toy.type] && toy.lane >= 0 && toy.lane <= 2);
      if (i) assert.ok(toy.beat - main[i - 1].beat >= 20);
      for (const j of chart.junctions) assert.ok(Math.abs(toy.beat - j.item.beat) >= 5 && Math.abs(toy.beat - j.from) >= 4);
    });
  }
});

test('a bubble takes one hit and keeps the combo', () => {
  const { sim, chart, events, count } = holding('bubble');
  sim.combo = 10;
  while (!count('pop')) sim.advance(sim.time + 0.05);
  assert.equal(sim.hits, 0);
  assert.equal(sim.health, 100);
  assert.ok(sim.combo >= 10);
  assert.equal(sim.has('bubble'), false);
  sim.advance(chart.obstacles[chart.obstacles.length - 1].t);
  assert.equal(count('pop'), 1);
  assert.ok(events.some((e) => e.type === 'hit'), 'the next one hurts');
});

test('a giant goes through everything until the power ends', () => {
  const { sim, chart } = holding('bubble');
  sim.bubble = false;
  const start = chart.obstacles.find((o) => o.within < 0).t - 0.1;
  sim.advance(start);
  sim.give({ type: 'giant' }, start);
  const end = sim.until.giant;
  sim.advance(end - 0.001);
  const met = chart.obstacles.filter((o) => o.t >= start && o.t < end && sim.onRoad(o));
  assert.ok(met.length > 0);
  assert.equal(sim.smashed.size, met.length);
  assert.equal(sim.hits, 0);
  sim.advance(end + sim.spb * 0.9);
  assert.equal(sim.hits, 0, 'a moment of grace while shrinking');
  assert.equal(sim.has('giant'), false);
});

test('a magnet collects stars from every lane', () => {
  const { sim, chart } = holding('magnet');
  sim.lane = 0;
  sim.moveFrom = -2.2;
  sim.advance(sim.until.magnet - 0.001);
  const passed = chart.orbs.filter((o) => o.t < sim.until.magnet && sim.onRoad(o)).length;
  assert.ok(passed > 5);
  assert.equal(sim.counts.orb, passed);
  assert.equal(sim.has('magnet', sim.until.magnet), false);
});

test('a star party doubles points', () => {
  const { sim } = holding('party');
  assert.equal(sim.scaleAt(1), 2);
  assert.equal(sim.scaleAt(sim.until.party), 1);
  assert.ok(sim.powerLeft('party', 0) === 1 && sim.powerLeft('party', sim.until.party) === 0);
});

test('a gift can hold any surprise', () => {
  const got = SURPRISES.map((_, i) => {
    const { events, sim } = holding('gift', { luck: () => (i + 0.5) / SURPRISES.length });
    const { power } = events.at(-1);
    assert.ok(power === 'jackpot' ? sim.score === 2000 : sim.has(power, 0));
    return power;
  });
  assert.deepEqual(got, SURPRISES);
  assert.equal(holding('gift', { luck: () => 1 }).events.at(-1).power, 'jackpot');
});

test('wild terrain: every song has some, apart from each other and from junctions', () => {
  const seen = new Set();
  for (const { chart, name } of courses) {
    const { terrain, junctions } = chart;
    assert.ok(terrain.length >= 3, `${name}: ${terrain.length}`);
    terrain.forEach((s, i) => {
      seen.add(s.type);
      assert.ok(s.to - s.from >= TERRAIN[s.type].min);
      if (i) assert.ok(s.from - terrain[i - 1].to >= 14, name);
      for (const j of junctions) for (const beat of [j.from, j.to]) assert.ok(beat <= s.from - 2 || beat >= s.to + 5, `${name}: road splits or meets during a ${s.type}`);
    });
    // Nothing to react to where a crest hides the road, on any road.
    const hidden = terrain.flatMap(terrainQuiet);
    for (const c of chart.cues) assert.ok(!hidden.some(([a, z]) => c.beat >= a && c.beat < z), `${name}: cue at ${c.beat}`);
  }
  assert.equal(seen.size, Object.keys(TERRAIN).length, [...seen].join());
});

test('the road bends smoothly, climbs a true vertical and ends level', () => {
  const list = [{ type: 'climb', from: 10, to: 32, side: 1 }, { type: 'wallrun', from: 46, to: 60, side: -1 }, { type: 'twist', from: 74, to: 96, side: 1 }, { type: 'canyon', from: 110, to: 130, side: 1 }];
  assert.ok(Math.abs(angles(list, 20).pitch - Math.PI / 2) < 1e-9);
  assert.ok(angles(list, 53).roll < -1.4);
  for (const beat of [5, 40, 68, 103, 140]) {
    const { pitch, roll } = angles(list, beat);
    assert.ok(Math.abs(pitch) < 1e-9 && Math.abs(Math.sin(roll)) < 1e-9 && Math.cos(roll) > 0.999, `level at ${beat}`);
  }
  for (let b = 0; b < 140; b += 0.1) for (const tilt of [1, 0.5]) {
    const [p, q] = [angles(list, b, tilt), angles(list, b + 0.1, tilt)];
    assert.ok(Math.abs(p.pitch - q.pitch) < 0.05 && Math.abs(p.roll - q.roll) < 0.06, `no jolt at ${b.toFixed(1)}`);
  }
  assert.deepEqual(angles(list, 20, 0), { pitch: 0, roll: 0 });
});

test('the runner always stands at the origin, and bending keeps distances', () => {
  const list = [{ type: 'climb', from: 10, to: 32, side: 1 }, { type: 'wallrun', from: 46, to: 60, side: 1 }];
  const path = new Path();
  const near = (a, b, why) => { for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(a[k] - b[k]) < 1e-3, `${why}: ${JSON.stringify(a)} ${JSON.stringify(b)}`); };
  for (let beat = 0; beat < 70; beat += 1.7) {
    path.update(list, beat, 11, 1);
    near(path.place({ x: 2.2, y: 1, z: 0 }), { x: 2.2, y: 1, z: 0 }, `beat ${beat}`);
    for (let i = 1; i < SAMPLES; i++) {
      const [y, z, y2, z2] = [path.samples[i * 4 - 4], path.samples[i * 4 - 3], path.samples[i * 4], path.samples[i * 4 + 1]];
      assert.ok(Math.abs(Math.hypot(y2 - y, z2 - z) - STEP) < 1e-3);
    }
  }
  path.update([], 5, 11, 1);
  near(path.place({ x: -3, y: 2, z: -300 }), { x: -3, y: 2, z: -300 }, 'flat road, far past the last sample');
  // Standing at the foot of the wall, the road ahead has turned to run straight up.
  path.update(list, 16, 11, 1);
  near(path.place({ x: 1, y: 0, z: -20 }), { x: 1, y: 0, z: -20 }, 'on the wall, up is ahead');
  path.update(list, 10, 11, 1);
  const top = path.place({ x: 0, y: 0, z: -110 });
  const below = path.place({ x: 0, y: 0, z: -100 });
  assert.ok(top.y - below.y > 9.9, 'from the ground, the wall goes up');
});

test('wind blows on walls and in canyons, and is still on level road', () => {
  const list = [{ type: 'climb', from: 10, to: 32, side: 1 }, { type: 'wallrun', from: 46, to: 60, side: -1 }, { type: 'twist', from: 74, to: 96, side: 1 }, { type: 'canyon', from: 110, to: 130, side: 1 }];
  for (const beat of [0, 40, 68, 103, 140]) assert.ok(windAt(list, beat) < 1e-9, `still at ${beat}`);
  for (const beat of [20, 53, 85]) assert.ok(windAt(list, beat) > 0.85, `blowing at ${beat}`);
  assert.ok(windAt(list, 120) > 0.3 && windAt(list, 120) < 0.5);
  assert.equal(windAt(list, 20, 0), 0);
  for (let b = 0; b < 140; b += 0.1) assert.ok(windAt(list, b) >= 0 && windAt(list, b) <= 1);
});

test('perfect hits in a row build a streak that anything less breaks', () => {
  const { score, chart } = courses[1];
  const run = (shift) => {
    const events = [];
    const sim = powerless(new Sim(chart, score, { onEvent: (e) => e.type === 'judge' && events.push(e) }));
    const steps = idealRoute(chart, () => 'main').map((s, i) => ({ ...s, t: s.t + (s.action ? shift(i) : 0) })).sort((a, b) => a.t - b.t);
    for (const s of steps) {
      while (!s.action && sim.lane !== s.lane) sim.press(s.lane < sim.lane ? 'left' : 'right', s.t);
      if (s.action) sim.press(s.action, s.t);
    }
    return events;
  };
  const clean = run(() => 0);
  assert.ok(clean.length > 20);
  clean.forEach((e, i) => { assert.equal(e.streak, i + 1); assert.equal(e.big, (i + 1) % 8 === 0); });
  const late = run(() => 0.08);
  assert.ok(late.length > 20 && late.every((e) => e.grade === 'great' && e.streak === 0 && !e.big));
});

const THINGS = {
  world: [...SONGS, ...PLACES].map((x) => x.id), hero: Object.keys(HEROES), music: SONGS.flatMap((s) => [s.id, s.id + '-mix']),
};

test('a new player has two worlds, two characters and two tracks', () => {
  const save = readSave();
  assert.equal(save.points, 0);
  for (const [kind, ids] of Object.entries(THINGS)) {
    assert.equal(ids.filter((id) => isOpen(save, kind, id)).length, 2, kind);
    for (const id of [...START[kind], ...Object.keys(PRICES[kind])]) assert.ok(ids.includes(id), `${kind} ${id} exists`);
  }
  for (const [kind, id] of [['world', save.world], ['hero', 'courier'], ['music', '']]) assert.ok(isOpen(save, kind, id));
});

test('points buy things once, and never more than the player has', () => {
  const save = readSave();
  save.points = 79_999;
  assert.equal(unlock(save, 'world', 'dragon'), false);
  assert.equal(save.points, 79_999);
  save.points = 100_000;
  assert.equal(unlock(save, 'world', 'dragon'), true);
  assert.equal(save.points, 20_000);
  assert.ok(isOpen(save, 'world', 'dragon') && !isOpen(save, 'music', 'dragon'));
  save.points = 500_000;
  assert.equal(unlock(save, 'world', 'dragon'), false, 'already open');
  assert.equal(unlock(save, 'hero', 'courier'), false, 'free from the start');
  assert.equal(save.points, 500_000);
  assert.deepEqual(readSave(JSON.stringify(save)), save, 'survives saving');
  assert.ok(!isOpen(readSave(), 'world', 'dragon'), 'a second save is not affected');
});

test('the next goal is the cheapest locked thing, until nothing is left', () => {
  const save = readSave();
  const all = Object.entries(THINGS).flatMap(([kind, ids]) => ids.map((id) => ({ kind, id })));
  save.points = 1e9;
  let last = 0;
  let count = 0;
  for (let goal; (goal = nextGoal(save, all)); count++) {
    assert.ok(priceOf(goal.kind, goal.id) >= last);
    last = priceOf(goal.kind, goal.id);
    assert.ok(unlock(save, goal.kind, goal.id));
  }
  assert.equal(count, all.length - 6);
});

test('old and damaged saves still load, and old best scores become points', () => {
  assert.equal(readSave('{"world":"dragon","best":{"meadow:easy":1000,"dragon:normal":250}}').points, 1250);
  assert.equal(readSave('{"points":5,"best":{"meadow:easy":1000}}').points, 5);
  for (const text of ['not json', 'null', '', undefined, '{"owned":7,"points":"x"}']) assert.deepEqual([readSave(text).owned, readSave(text).points], [[], 0]);
});
