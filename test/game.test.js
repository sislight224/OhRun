import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, compileSong } from '../src/songs.js';
import { DIFFICULTIES, buildChart, idealRoute } from '../src/chart.js';
import { Sim } from '../src/sim.js';
import { WINDOWS } from '../src/rules.js';
import { routeOffset } from '../src/routes.js';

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

// Plays the ideal route with every cue press shifted by `shift(i)` seconds.
function play({ score, chart }, plan, shift) {
  const sim = new Sim(chart, score);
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
      assert.ok(sim.finished);
      assert.equal(r.rank, 'S');
      assert.deepEqual(sim.taken, course.chart.junctions.map(plan));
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
