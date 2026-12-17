import { TERRAIN } from './terrain.js';
import { TOYS } from './toys.js';

const $ = (id) => document.getElementById(id);
const number = (n) => Math.round(n).toLocaleString('en-US');
const ROADS = { bonus: 'Bonus road', left: 'Calm road', right: 'Wild road' };
// Inline line art inherits each control's color and stays sharp at any scale.
const paths = {
  music: 'M9 17V5l12-3v12M9 9l12-3M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 14a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  hero: 'M2 19Q4 6 12 2Q20 6 22 19L12 22Z M6 16Q12 8 18 16L16 20M8 20l-2-4M10 16v1m4-1v1',
  play: 'M6 3L21 12 6 21Z',
  settings: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  help: 'M8 7a4 4 0 0 1 8 1c0 3-4 3-4 6m0 3v.3M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0',
  world: 'M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0M4 12Q-5 21 12 15T20 7',
  restart: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  star: 'M12 2l3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1Z',
  magnet: 'M4 3v10a8 8 0 0 0 16 0V3h-5v10a3 3 0 0 1-6 0V3ZM4 8h5m6 0h5',
  bubble: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M7 11q1-4 5-5',
  giant: 'M4 11l8-8 8 8M4 20l8-8 8 8',
  lock: 'M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4M12 15v2',
  party: 'M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2ZM3 4l2 2m14 12 2 2M20 3l-2 2',
};
const icon = (name) => `<svg class="glyph glyph-${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

const POWERS = ['magnet', 'bubble', 'giant', 'party'];
const GRADES = { perfect: 'Perfect', great: 'Great', good: 'Good' };

export class UI {
  constructor() {
    for (const [name, selector] of Object.entries({
      music: '.choices label:first-child', hero: '.choices label:last-child', play: '#resume',
      restart: '#restart, #again', world: '#quit, #home, .route-label', settings: '.settings summary',
      help: '.help summary', star: '.scoreline, .points',
    })) {
      for (const el of document.querySelectorAll(selector)) el.insertAdjacentHTML('afterbegin', icon(name));
    }
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.shown = {};
    this.learned = new Set(); // powers already explained
    $('powers').innerHTML = POWERS.map((p) => `<li data-power="${p}">${icon(p)}${TOYS[p].name}<i></i></li>`).join('');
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
    // On a short screen these open below the fold.
    for (const d of document.querySelectorAll('#menu details')) d.addEventListener('toggle', () => d.open && d.scrollIntoView({ block: 'nearest' }));
    slider('tilt', Math.round(save.tilt * 100), (v) => `${v}%`, (v) => on.tilt(v / 100));
    slider('brightness', Math.round(save.brightness * 100), (v) => `${v}%`, (v) => on.brightness(v / 100));
    slider('glow', Math.round(save.glow * 100), (v) => `${v}%`, (v) => on.glow(v / 100));
    slider('volume', save.volume * 100, (v) => `${v}%`, (v) => on.volume(v / 100));
    slider('offset', save.offset, (v) => `${v} ms`, on.offset);
  }

  pickDifficulty(value) { document.querySelector(`[name=difficulty][value=${value}]`).click(); }

  /** `places` says of each world whether it is the one on screen and whether it is open. */
  showWorld(song, score, best, places) {
    const index = places.findIndex((p) => p.here);
    $('world-index').textContent = 'World ' + String(index + 1).padStart(2, '0') + ' / ' + String(places.length).padStart(2, '0') + (places[index].open ? '' : ', locked');
    $('dots').innerHTML = places.map((p) => `<${p.here ? 'b' : 'i'}${p.open ? '' : ' class="locked"'}></${p.here ? 'b' : 'i'}>`).join('');
    $('world-name').textContent = song.title;
    $('world-blurb').textContent = song.blurb;
    const seconds = Math.round(score.duration);
    const length = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    $('world-facts').textContent = `${score.bpm} BPM  \u00b7 ${length}${best ? `. Best ${number(best)}` : ''}`;
    $('world-music').textContent = score.track ? `Music: ${score.track.title} by ${score.track.artist}` : 'OhRun original mix';
  }

  /** Points, what each choice costs, and what the main button does. */
  showShop(catalog, points, offer) {
    $('points').textContent = number(points);
    for (const x of catalog) {
      if (x.kind === 'world') continue;
      const option = $(x.kind).querySelector(`[value="${x.id}"]`);
      option.textContent = x.open ? x.name : `\u{1F512} ${x.name} \u00b7 ${x.price / 1000}k`;
    }
    const short = offer ? offer.price - points : 0;
    const run = $('run');
    run.classList.toggle('locked', short > 0);
    run.setAttribute('aria-disabled', short > 0);
    run.innerHTML = !offer ? `${icon('play')}Start run`
      : `${icon('lock')}<span>${short > 0 ? `${offer.name} is locked` : `Unlock ${offer.name}`}<small>${short > 0 ? `${number(short)} more points to go` : `for ${number(offer.price)} points`}</small></span>`;
  }

  /** The button was pressed without enough points. */
  refuse() { this.replay($('run')); }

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
    if (e.type === 'judge') {
      // A new score multiplier arrives with the same hit, and matters more.
      if (e.big && performance.now() >= (this.holdUntil || 0)) this.say(`${e.streak} perfect in a row`, 'tier');
      else this.say(GRADES[e.grade], e.grade);
    }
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

  showResults(r, isBest, previous, { earned, points, goal }) {
    $('results-points').textContent = `+${number(earned)} points. You have ${number(points)}.`;
    $('results-goal').textContent = !goal ? 'Everything is unlocked.'
      : points >= goal.price ? `You can unlock ${goal.name} in the menu.` : `${number(goal.price - points)} more to unlock ${goal.name}.`;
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
