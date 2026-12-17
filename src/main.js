import { AudioEngine } from './audio.js';
import { buildChart, DIFFICULTIES } from './chart.js';
import { Stage } from './gfx/stage.js';
import { bindInput } from './input.js';
import { Sim } from './sim.js';
import { SONGS, compileSong } from './songs.js';
import { loadSave, writeSave } from './save.js';
import { UI } from './ui.js';

import { PLACES } from './gfx/worlds.js';
import { HEROES } from './gfx/runner.js';
import { windAt } from './terrain.js';
import { isOpen, nextGoal, priceOf, unlock } from './unlocks.js';

const save = loadSave();
const locations = [...SONGS, ...PLACES];
const originals = ['Firefly Drift', 'Prism Echoes', 'Cinder Rush'];
const library = SONGS.flatMap((s, i) => {
  const recording = compileSong(s);
  return [
    { id: s.id, title: recording.track.title, score: recording, speed: s.speed },
    { id: s.id + '-mix', title: originals[i], score: compileSong(s, { builtIn: true }), speed: s.speed },
  ];
});
if (!Object.hasOwn(HEROES, save.hero) || !isOpen(save, 'hero', save.hero)) save.hero = 'courier';
if (!library.some((entry) => entry.id === save.music) || !isOpen(save, 'music', save.music)) save.music = '';
if (!locations.some((l) => l.id === save.world) || !isOpen(save, 'world', save.world)) save.world = locations[0].id;

// Everything that can be chosen. Locked things can be looked at and heard in the menu, so
// the choice on screen is kept apart from the save, which only ever holds open ones.
const catalog = [
  ...locations.map((l) => ({ kind: 'world', id: l.id, name: l.title })),
  ...Object.entries(HEROES).map(([id, hero]) => ({ kind: 'hero', id, name: hero.name })),
  ...library.map((entry) => ({ kind: 'music', id: entry.id, name: entry.title })),
];
const picked = { world: save.world, hero: save.hero, music: save.music };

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
stage.brightness = save.brightness;
stage.tilt = save.tilt;
stage.setHero(save.hero);

let mode = 'boot'; // menu | loading | playing | paused | results
let sim;
let banked = true; // has this run's score been added to the points?
const standIns = new Set(); // recorded tracks that will not play here
let ending = null; // seconds left before the results appear
let request = 0;

const place = () => locations.find((l) => l.id === picked.world);
const music = () => {
  const id = picked.music || place().music || place().id;
  return library.find((entry) => entry.id === (standIns.has(id) ? id + '-mix' : id));
};
const score = () => music().score;
// Notes played for each item's power.
const JINGLES = {
  magnet: [72, 76, 79, 84], bubble: [79, 83, 86], giant: [60, 64, 67, 72], party: [76, 79, 76, 84], jackpot: [72, 76, 79, 84, 88, 91],
};
const bestKey = () => [place().id, music().id === place().id ? null : music().id, save.difficulty].filter(Boolean).join(":");

function setMode(next) {
  mode = next;
  ui.setMode(next);
}

// Load a world's music. If its file is missing or the browser cannot decode it
// (older Safari has no Ogg support), its built-in song stands in for it.
async function loadMusic(entry) {
  try {
    return await audio.load(entry.score);
  } catch (error) {
    if (!entry.score.track) throw error;
    console.warn('Using the built-in song instead.', error);
    standIns.add(entry.id);
    return audio.load(library.find((item) => item.id === entry.id + '-mix').score);
  }
}

function playMusic(buffer, t, gain = 1, fadeIn = 0) {
  const { track } = score();
  audio.clock.startAudio(buffer, t, { gain: gain * (track ? track.gain : 1), fadeIn, lead: track ? track.offset : 0 });
}

function begin(difficulty, options) {
  const chart = buildChart(score(), difficulty);
  sim = new Sim(chart, score(), options);
  stage.setWorld(place().id);
  stage.setChart(chart, score(), music().speed * (difficulty === 'hard' ? 1.12 : 1));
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
  const buffer = await loadMusic(music()).catch(() => null);
  if (!buffer || mine !== request || mode !== 'menu') return;
  if (score() !== wanted) {
    refreshMenu();
    attract(); // the course must match the stand-in song
  } else if (audio.running) playMusic(buffer, audio.clock.t, 0.45, 1.2);
}

const describe = (x) => ({ ...x, price: priceOf(x.kind, x.id), open: isOpen(save, x.kind, x.id) });

// The first locked thing on screen: that is what the main button offers.
function offer() {
  const kind = ['world', 'hero', 'music'].find((k) => !isOpen(save, k, picked[k]));
  return kind && describe(catalog.find((x) => x.kind === kind && x.id === picked[kind]));
}

function refreshMenu() {
  ui.showWorld(place(), score(), save.best[bestKey()], locations.map((l) => ({ here: l === place(), open: isOpen(save, 'world', l.id) })));
  ui.showShop(catalog.map(describe), save.points, offer());
}

// Remember a choice, if it is one the player may keep.
function pick(kind, id) {
  picked[kind] = id;
  if (!isOpen(save, kind, id)) return;
  save[kind] = id;
  writeSave(save);
}

// The main button: start a run, or unlock what is on screen.
function go() {
  const wanted = offer();
  if (!wanted) return startRun();
  if (!unlock(save, wanted.kind, wanted.id)) return ui.refuse();
  pick(wanted.kind, wanted.id); // saves the purchase too
  audio.unlock();
  audio.toy(JINGLES.jackpot);
  stage.celebrate();
  refreshMenu();
}

// Every run pays its score once, however it ends.
function bank() {
  if (banked || sim.auto) return 0;
  banked = true;
  save.points += sim.score;
  writeSave(save);
  return sim.score;
}

function openMenu() {
  setMode('menu');
  ending = null;
  if (audio.ctx) audio.ctx.resume();
  refreshMenu();
  attract();
}

function chooseWorld(step) {
  pick('world', locations[(locations.indexOf(place()) + step + locations.length) % locations.length].id);
  audio.click();
  openMenu();
}

async function startRun() {
  audio.unlock();
  const mine = ++request;
  setMode('loading');
  let buffer = null;
  try {
    buffer = await loadMusic(music());
  } catch (error) {
    console.error('Could not load any music; playing without sound.', error);
  }
  if (mine !== request) return;
  if (buffer && audio.ctx) await audio.ctx.resume();
  if (mine !== request) return;
  // No waiting from here on: a frame in between would play the new run at the menu's song time.
  ending = null;
  begin(save.difficulty, { onEvent, luck: Math.random });
  banked = false;
  ui.startRun(score(), sim);
  if (buffer && audio.ctx) playMusic(buffer, 0);
  else audio.clock.startSilent(-0.5);
  setMode('playing');
}

function onEvent(e) {
  stage.react(e);
  ui.react(e);
  if (e.type === 'orb') audio.star(e.orb.midi + (e.orb.gem ? 12 : 0));
  else if (e.type === 'judge') {
    // In tune with the song: the star nearest to this moment carries its melody.
    if (e.grade === 'perfect') audio.chime(sim.chart.orbs.reduce((a, b) => (Math.abs(b.t - e.t) < Math.abs(a.t - e.t) ? b : a)).midi, e.big);
  } else if (e.type === 'item') [72, 79, 84].forEach((m) => audio.star(m));
  else if (e.type === 'toy') audio.toy(JINGLES[e.power]);
  else if (e.type === 'smash') audio.smash();
  else if (e.type === 'pop') audio.toy([79, 72]);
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
  const earned = bank();
  const goal = nextGoal(save, catalog);
  ui.showResults(r, isBest, previous, { earned, points: save.points, goal: goal && describe(goal) });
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

for (const [id, hero] of Object.entries(HEROES)) document.getElementById('hero').add(new Option(hero.name, id));
for (const entry of library) document.getElementById('music').add(new Option(entry.title, entry.id));

ui.bind({
  hero(id) {
    pick('hero', id);
    stage.setHero(id);
    refreshMenu();
  },
  music(id) {
    pick('music', id);
    openMenu();
  },
  prev: () => chooseWorld(-1),
  next: () => chooseWorld(1),
  run: go,
  pause,
  resume,
  restart() { bank(); startRun(); },
  quit() { bank(); openMenu(); },
  again: startRun,
  home: openMenu,
  difficulty(value) {
    save.difficulty = value;
    writeSave(save);
    refreshMenu();
  },
  tilt(v) { save.tilt = v; stage.tilt = v; writeSave(save); },
  brightness(v) { save.brightness = v; stage.brightness = v; writeSave(save); },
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
  confirm: () => ({ paused: resume, menu: go }[mode] ?? startRun)(),
  pause: () => (mode === 'paused' ? resume() : pause()),
  back: () => { if (mode === 'results') openMenu(); },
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
  audio.wind(mode === 'playing' && !sim.dead ? windAt(sim.chart.terrain, audio.clock.t / score().spb, stage.tilt) : 0);
  stage.render(dt, audio.clock.t, sim, audio.levels(audio.clock.t / score().spb), mode === 'menu');
}

openMenu();
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  window.ohrun = {
    audio, stage, save, picked,
    get sim() { return sim; },
    get mode() { return mode; },
    /** Dev only: jump to a point in the current run, optionally on autopilot. */
    async jumpTo(t, auto = true, route = () => 'main') {
      playMusic(await loadMusic(music()), t);
      sim = new Sim(sim.chart, score(), { auto, autoRoute: route, startTime: t, onEvent, luck: Math.random });
      stage.setChart(sim.chart, score(), stage.speed);
    },
  };
}
