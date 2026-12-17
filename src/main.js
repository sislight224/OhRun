import { AudioEngine } from './audio.js';
import { buildChart, DIFFICULTIES } from './chart.js';
import { Stage } from './gfx/stage.js';
import { bindInput } from './input.js';
import { Sim } from './sim.js';
import { SONGS, compileSong } from './songs.js';
import { loadSave, writeSave } from './save.js';
import { UI } from './ui.js';

const save = loadSave();
const scores = SONGS.map((s) => compileSong(s));
const audio = new AudioEngine();
audio.setVolume(save.volume);
audio.offsetMs = save.offset;
let forks = 0;
const ui = new UI();

let stage;
try {
  stage = new Stage(document.getElementById('view'));
} catch (error) {
  document.body.textContent = 'OhRun needs WebGL 2, which this browser has turned off or does not support.';
  throw error;
}

stage.glow = save.glow;

let mode = 'boot'; // menu | loading | playing | paused | results
let world = Math.max(0, SONGS.findIndex((s) => s.id === save.world));
let sim;
let ending = null; // seconds left before the results appear
let request = 0;

const song = () => SONGS[world];
const score = () => scores[world];
const bestKey = () => `${song().id}:${save.difficulty}`;

function setMode(next) {
  mode = next;
  ui.setMode(next);
}

// Load a world's music. If its file is missing or the browser cannot decode it
// (older Safari has no Ogg support), switch that world to its built-in song.
async function loadMusic(i) {
  try {
    return await audio.load(scores[i]);
  } catch (error) {
    if (!scores[i].track) throw error;
    console.warn('Using the built-in song instead.', error);
    scores[i] = compileSong(SONGS[i], { builtIn: true });
    return audio.load(scores[i]);
  }
}

function playMusic(buffer, t, gain = 1, fadeIn = 0) {
  const { track } = score();
  audio.clock.startAudio(buffer, t, { gain: gain * (track ? track.gain : 1), fadeIn, lead: track ? track.offset : 0 });
}

function begin(difficulty, options) {
  const chart = buildChart(score(), difficulty);
  sim = new Sim(chart, score(), options);
  stage.setWorld(song().id);
  stage.setChart(chart, score(), song().speed * (difficulty === 'hard' ? 1.12 : 1));
}

const autoRoute = (j) => (j.type === 'bonus' ? 'bonus' : forks++ % 2 ? 'left' : 'right');

// Behind the menu the game plays itself.
function attract() {
  // Start just before an item, so the menu shows the side roads off.
  const start = buildChart(score(), 'normal').items[0].t - 2 * score().spb;
  begin('normal', { auto: true, autoRoute, startTime: start, onEvent: (e) => stage.react(e) });
  audio.clock.startSilent(start);
  preview();
}

// Fade the song in under the menu once it is rendered and sound is allowed.
async function preview() {
  const mine = ++request;
  const wanted = score();
  const buffer = await loadMusic(world).catch(() => null);
  if (!buffer || mine !== request || mode !== 'menu') return;
  if (score() !== wanted) {
    ui.showWorld(song(), score(), save.best[bestKey()]);
    attract(); // the course must match the stand-in song
  } else if (audio.running) playMusic(buffer, audio.clock.t, 0.45, 1.2);
}

function openMenu() {
  setMode('menu');
  ending = null;
  if (audio.ctx) audio.ctx.resume();
  ui.showWorld(song(), score(), save.best[bestKey()]);
  attract();
}

function chooseWorld(step) {
  world = (world + step + SONGS.length) % SONGS.length;
  save.world = song().id;
  writeSave(save);
  audio.click();
  openMenu();
}

async function startRun() {
  audio.unlock();
  const mine = ++request;
  setMode('loading');
  let buffer = null;
  try {
    buffer = await loadMusic(world);
  } catch (error) {
    console.error('Could not load any music; playing without sound.', error);
  }
  if (mine !== request) return;
  ending = null;
  begin(save.difficulty, { onEvent });
  ui.startRun(score(), sim);
  if (buffer && audio.ctx) {
    await audio.ctx.resume();
    if (mine !== request) return;
    playMusic(buffer, 0);
  } else {
    audio.clock.startSilent(-0.5);
  }
  setMode('playing');
}

function onEvent(e) {
  stage.react(e);
  ui.react(e);
  if (e.type === 'orb') audio.star(e.orb.midi + (e.orb.gem ? 12 : 0));
  else if (e.type === 'item') [72, 79, 84].forEach((m) => audio.star(m));
  else if (e.type === 'move' || e.type === 'slide' || e.type === 'jump') audio.whoosh();
  else if (e.type === 'hit') audio.hit();
  else if (e.type === 'dead') {
    audio.stopSource(1.6, true);
    ending = 1.5;
  } else if (e.type === 'finish') ending = 2.2;
}

function showResults() {
  ending = null;
  const r = sim.results();
  const previous = save.best[bestKey()] || 0;
  const isBest = r.cleared && r.score > previous;
  if (isBest) {
    save.best[bestKey()] = r.score;
    writeSave(save);
  }
  audio.stopSource(1.5);
  ui.showResults(r, isBest, previous);
  setMode('results');
}

function pause() {
  if (mode !== 'playing' || ending !== null) return;
  if (audio.ctx) audio.ctx.suspend();
  setMode('paused');
}

async function resume() {
  if (mode !== 'paused') return;
  if (audio.ctx) await audio.ctx.resume();
  last = performance.now();
  setMode('playing');
}

ui.bind({
  prev: () => chooseWorld(-1),
  next: () => chooseWorld(1),
  run: startRun,
  pause,
  resume,
  restart: startRun,
  quit: openMenu,
  again: startRun,
  home: openMenu,
  difficulty(value) {
    save.difficulty = value;
    writeSave(save);
    ui.showWorld(song(), score(), save.best[bestKey()]);
  },
  glow(v) { save.glow = v; stage.glow = v; writeSave(save); },
  volume(v) { save.volume = v; audio.setVolume(v); writeSave(save); },
  offset(ms) { save.offset = ms; audio.offsetMs = ms; writeSave(save); },
}, save);

bindInput(stage.renderer.domElement, {
  mode: () => mode,
  action: (a) => sim.press(a, audio.clock.now()),
  world: chooseWorld,
  difficulty(step) {
    const i = DIFFICULTIES.indexOf(save.difficulty) + step;
    if (DIFFICULTIES[i]) ui.pickDifficulty(DIFFICULTIES[i]);
  },
  confirm: () => (mode === 'paused' ? resume() : startRun()),
  pause: () => (mode === 'paused' ? resume() : pause()),
  back: () => { if (mode === 'results' || mode === 'paused') openMenu(); },
});

// The first click or key press is what allows the menu music to start.
const firstGesture = () => {
  audio.unlock();
  if (!audio.ctx) return;
  audio.ctx.resume().then(() => { if (mode === 'menu' && !audio.source) preview(); });
};
window.addEventListener('pointerdown', firstGesture, { once: true });
window.addEventListener('keydown', firstGesture, { once: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (mode === 'playing') pause();
    else if (audio.ctx) audio.ctx.suspend();
  } else if (mode !== 'paused' && audio.ctx) audio.ctx.resume();
});

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (mode === 'paused') return;

  // After losing, the world coasts to a stop.
  const t = sim.dead ? audio.clock.t : audio.clock.tick(dt);
  sim.advance(t);
  if (mode === 'menu' && sim.finished) attract();
  if (mode === 'playing') {
    ui.update(sim);
    if (ending !== null && (ending -= dt) <= 0) showResults();
  }
  stage.render(dt, audio.clock.t, sim, audio.levels(audio.clock.t / score().spb), mode === 'menu');
}

openMenu();
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  window.ohrun = {
    audio, stage, save,
    get sim() { return sim; },
    get mode() { return mode; },
    /** Dev only: jump to a point in the current run, optionally on autopilot. */
    async jumpTo(t, auto = true, route = () => 'main') {
      playMusic(await loadMusic(world), t);
      sim = new Sim(sim.chart, score(), { auto, autoRoute: route, startTime: t, onEvent });
      stage.setChart(sim.chart, score(), stage.speed);
    },
  };
}
