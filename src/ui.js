import { TERRAIN } from './terrain.js';
import { TOYS } from './toys.js';

const $ = (id) => document.getElementById(id);
const number = (n) => Math.round(n).toLocaleString('en-US');
const ROADS = { bonus: 'Bonus road', left: 'Calm road', right: 'Wild road' };
const POWERS = ['magnet', 'bubble', 'giant', 'party'];
const GRADES = { perfect: 'Perfect', great: 'Great', good: 'Good' };

export class UI {
  constructor() {
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.shown = {};
    this.learned = new Set(); // powers already explained
    $('powers').innerHTML = POWERS.map((p) => `<li data-power="${p}">${TOYS[p].name}<i></i></li>`).join('');
  }

  setMode(mode) {
    document.body.dataset.mode = mode;
    if (mode === 'playing') document.activeElement?.blur();
    const focus = { paused: 'resume', results: 'again' }[mode];
    // Wait a frame: hidden elements cannot take focus.
    if (focus) requestAnimationFrame(() => $(focus).focus({ preventScroll: true, focusVisible: false }));
  }

  bind(on, save) {
    for (const id of ['music', 'hero']) {
      $(id).value = save[id];
      $(id).addEventListener('change', () => on[id]($(id).value));
    }
    for (const id of ['prev', 'next', 'run', 'pause', 'resume', 'restart', 'quit', 'again', 'home']) {
      $(id).addEventListener('click', () => on[id]());
    }
    for (const input of document.querySelectorAll('[name=difficulty]')) {
      input.checked = input.value === save.difficulty;
      input.addEventListener('change', () => on.difficulty(input.value));
    }
    const slider = (id, value, format, change) => {
      const show = () => { $(`${id}-out`).textContent = format(Number($(id).value)); };
      $(id).value = value;
      $(id).addEventListener('input', () => { show(); change(Number($(id).value)); });
      show();
    };
    // On a short screen the sliders open below the fold.
    const settings = document.querySelector('#menu details');
    settings.addEventListener('toggle', () => settings.open && settings.scrollIntoView({ block: 'end' }));
    slider('tilt', Math.round(save.tilt * 100), (v) => `${v}%`, (v) => on.tilt(v / 100));
    slider('brightness', Math.round(save.brightness * 100), (v) => `${v}%`, (v) => on.brightness(v / 100));
    slider('glow', Math.round(save.glow * 100), (v) => `${v}%`, (v) => on.glow(v / 100));
    slider('volume', save.volume * 100, (v) => `${v}%`, (v) => on.volume(v / 100));
    slider('offset', save.offset, (v) => `${v} ms`, on.offset);
  }

  pickDifficulty(value) { document.querySelector(`[name=difficulty][value=${value}]`).click(); }

  showWorld(song, score, best) {
    $('world-name').textContent = song.title;
    $('world-blurb').textContent = song.blurb;
    const seconds = Math.round(score.duration);
    const length = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    $('world-facts').textContent = `${score.bpm} BPM, ${length}${best ? `. Best ${number(best)}` : ''}`;
    $('world-music').textContent = score.track ? `Music: ${score.track.title} by ${score.track.artist}` : 'OhRun original mix';
  }

  startRun(score, sim) {
    this.score = score;
    this.shown = {};
    this.firstCue = sim.chart.cues[0].t;
    this.lastCue = sim.chart.cues[sim.chart.cues.length - 1].t;
    $('ticks').innerHTML = score.sections.slice(1).map((s) => `<b style="left:${(s.beat / score.totalBeats) * 100}%"></b>`).join('');
    $('judge').className = '';
    this.tip = null;
    this.update(sim);
  }

  // Only touch the DOM when a value actually changes.
  set(key, value, apply) {
    if (this.shown[key] === value) return;
    this.shown[key] = value;
    apply(value);
  }

  update(sim) {
    this.set('score', sim.score, (v) => { $('score').textContent = number(v); });
    this.set('health', Math.round(sim.health), (v) => {
      $('health').style.transform = `scaleX(${v / 100})`;
      $('health').parentElement.classList.toggle('low', v <= 35);
      $('health').parentElement.setAttribute('aria-valuenow', v);
    });
    this.set('progress', Math.round(Math.max(0, sim.time / sim.endTime) * 500) / 500, (v) => { $('progress').style.transform = `scaleX(${Math.min(1, v)})`; });
    this.set('combo', sim.combo, (v) => {
      $('combo').classList.toggle('on', v >= 5);
      if (v >= 5) $('combo').firstElementChild.textContent = v;
    });
    this.set('multiplier', sim.pointScale, (v) => { $('combo').lastElementChild.textContent = v > 1 ? `combo, score x${v}` : 'combo'; });
    for (const el of $('powers').children) {
      const p = el.dataset.power;
      this.set(p, Math.ceil(sim.powerLeft(p) * 100) / 100, (v) => {
        el.classList.toggle('on', v > 0);
        el.lastElementChild.style.transform = `scaleX(${v})`;
      });
    }
    this.set('hint', this.hintFor(sim), (v) => { $('hint').textContent = v; });
  }

  hintFor(sim) {
    const j = sim.chart.junctions.find((x) => sim.open[x.index] && !sim.taken[x.index]);
    if (j) {
      return j.type === 'bonus'
        ? `Bonus road ahead. Take the ${j.side < 0 ? 'left' : 'right'} lane to run it.`
        : 'The road splits. Left: calm, heals you. Right: hard, double points.';
    }
    if (this.tip) {
      this.tip.until ??= sim.time + 2.6;
      if (sim.time < this.tip.until) return this.tip.text;
    }
    const left = this.firstCue - sim.time;
    if (left > 4.5) return 'Follow the stars. They mark the safe lane.';
    if (left > 0) return this.touch ? 'When you cross an arrow, swipe the way it points.' : 'When you cross an arrow, press that key.';
    return '';
  }

  react(e) {
    if (e.type === 'judge') this.say(GRADES[e.grade], e.grade);
    else if (e.type === 'tier') this.say(`Score x${e.multiplier}`, 'tier');
    else if (e.type === 'route') this.say(ROADS[e.route], 'tier');
    else if (e.type === 'terrain') this.say(TERRAIN[e.terrain.type].name, 'tier');
    else if (e.type === 'toy') {
      this.say(e.toy.type === 'gift' ? `Surprise: ${TOYS[e.power].name}` : TOYS[e.power].name, 'tier');
      if (!this.learned.has(e.power)) this.tip = { text: TOYS[e.power].tip };
      this.learned.add(e.power);
    } else if (e.type === 'pop') this.say('Bubble popped', 'tier');
    else if (e.type === 'hit') {
      this.say('Ouch', 'hit');
      this.replay($('flash'));
    }
  }

  say(text, grade) {
    const el = $('judge');
    if (grade !== 'tier' && grade !== 'hit' && performance.now() < (this.holdUntil || 0)) return;
    if (grade === 'tier') this.holdUntil = performance.now() + 450;
    el.textContent = text;
    el.dataset.grade = grade;
    this.replay(el);
  }

  replay(el) {
    el.classList.remove('show');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('show');
  }

  showResults(r, isBest, previous) {
    $('rank').textContent = r.cleared ? r.rank : '';
    $('results-title').textContent = r.cleared ? 'You made it across' : 'Your light went out';
    $('results-score').textContent = r.cleared
      ? `${number(r.score)}${isBest ? (previous ? ', a new best' : '') : `. Best ${number(previous)}`}`
      : `${number(r.score)} points, ${Math.round(r.progress * 100)}% of the way`;
    const stats = [
      ['On the beat', `${r.counts.perfect + r.counts.great + r.counts.good}/${r.cues}`], ['Perfect', r.counts.perfect],
      ['Stars', `${r.counts.orb}/${r.orbs}`], ['Gems', r.counts.gem], ['Items', `${r.counts.toy}/${r.toys}`], ['Longest combo', r.maxCombo],
    ];
    $('results-stats').innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  }
}
