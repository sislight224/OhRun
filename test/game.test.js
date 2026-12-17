import test from 'node:test';
import assert from 'node:assert/strict';
import { SONGS, compileSong } from '../src/songs.js';
import { DIFFICULTIES, buildChart } from '../src/chart.js';
import { Sim } from '../src/sim.js';
import { WINDOWS } from '../src/rules.js';

// Every world with its recorded track and with its built-in stand-in.
const courses = [false, true].flatMap((builtIn) => SONGS.flatMap((song) => DIFFICULTIES.map((difficulty) => {
  const score = compileSong(song, { builtIn });
  return { name: `${song.id}/${difficulty}${builtIn ? '/built-in' : ''}`, score, chart: buildChart(score, difficulty) };
})));

// Plays the ideal route with every press shifted by `shift(i)` seconds.
function play({ score, chart }, shift) {
  const sim = new Sim(chart, score);
  const moves = [
    ...chart.cues.map((c, i) => ({ t: c.t + shift(i), action: () => c.action })),
    ...chart.path.filter((p) => p.free && p.beat > 0)
      .map((p) => ({ t: p.t, action: () => (p.lane < sim.lane ? 'left' : p.lane > sim.lane ? 'right' : null) })),
  ].sort((a, b) => a.t - b.t);
  for (const m of moves) {
    const action = m.action();
    if (action) sim.press(action, m.t);
  }
  sim.advance(score.duration + 1);
  return sim;
}

for (const course of courses) {
  test(`${course.name}: autopilot clears the course with everything collected`, () => {
    const sim = new Sim(course.chart, course.score, { auto: true });
    sim.advance(course.score.duration + 1);
    assert.equal(sim.hits, 0);
    assert.equal(sim.counts.perfect, course.chart.cues.length);
    assert.equal(sim.counts.orb, course.chart.orbs.length);
    assert.ok(sim.finished);
    assert.equal(sim.results().rank, 'S');
  });

  test(`${course.name}: any press inside the timing window survives`, () => {
    const edge = WINDOWS.good - 0.002;
    const patterns = [() => edge, () => -edge, (i) => (i % 2 ? edge : -edge), (i) => (i % 3 ? -edge : edge)];
    for (const shift of patterns) assert.equal(play(course, shift).hits, 0, `shift ${shift(0)}`);
  });

  test(`${course.name}: doing nothing loses`, () => {
    const sim = new Sim(course.chart, course.score);
    sim.advance(course.score.duration + 1);
    assert.ok(sim.dead);
    assert.ok(!sim.finished);
  });

  test(`${course.name}: cues land on beats and leave time to react`, () => {
    const { cues } = course.chart;
    assert.ok(cues.length > 20);
    cues.forEach((c, i) => {
      assert.equal(c.beat * 2 % 1, 0);
      if (i) assert.ok(c.beat - cues[i - 1].beat >= 1, `cues ${i - 1} and ${i} too close`);
    });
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
