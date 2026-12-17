// Game rules with no rendering and no audio. Time is song time in seconds.
// Collisions are evaluated at each object's exact crossing time rather than at
// frame times, so results do not depend on the frame rate.
import {
  COMBO_TIERS, DAMAGE, HEAL, HEDGE_CLEAR, JUMP_BUFFER, MOVE_SECONDS, PARTY_SCORE, POINTS,
  SLIDE_BEATS, STREAK_STEP, WALL_HALF_WIDTH, WILD_SCORE, WINDOWS, jumpHeight, jumpSeconds, laneX,
} from './rules.js';
import { idealRoute } from './chart.js';
import { routeFrom, routeOffset } from './routes.js';
import { SURPRISES, TOYS } from './toys.js';

const NEVER = -1e9;
const FAST_FALL = 0.09;

export class Sim {
  constructor(chart, score, { auto = false, autoRoute = () => 'main', startTime = 0, onEvent = () => {}, luck = () => 0 } = {}) {
    this.chart = chart;
    this.spb = score.spb;
    this.auto = auto;
    this.onEvent = onEvent;
    this.luck = luck; // 0-1, decides what is in a gift
    this.endTime = score.duration;
    this.damage = DAMAGE[chart.difficulty];

    this.time = startTime;
    this.lane = 1;
    this.lastStep = -1;
    this.open = chart.junctions.map(() => false); // item collected, junction ahead is open
    this.taken = chart.junctions.map(() => null); // the road chosen once reached
    this.moveFrom = laneX(1);
    this.moveAt = NEVER;
    this.jumpAt = NEVER;
    this.fallAt = NEVER;
    this.fallFrom = 0;
    this.slideAt = NEVER;
    this.queuedJump = null;

    this.health = 100;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.streak = 0; // perfect hits in a row
    this.hits = 0;
    this.smashed = new Set(); // obstacles the player ran into
    this.safeUntil = NEVER;
    this.until = { magnet: NEVER, giant: NEVER, party: NEVER }; // when each power runs out
    this.bubble = false;
    this.graceUntil = NEVER; // unhurt for a moment after a power saves you or ends
    this.dead = false;
    this.finished = false;
    this.counts = { perfect: 0, great: 0, good: 0, orb: 0, gem: 0, toy: 0 };
    this.judged = new Array(chart.cues.length).fill(null);
    this.collected = new Array(chart.orbs.length).fill(false);
    this.picked = new Array(chart.toys.length).fill(false);

    // Order matters for things at the same instant: moves, then pickups, then hits.
    const rank = { terrain: 0, auto: 0, junction: 1, item: 2, toy: 2, orb: 2, obstacle: 3 };
    const steps = auto ? idealRoute(chart, (j) => (j.item.t < startTime ? 'main' : autoRoute(j))) : [];
    this.timeline = [
      ...steps.map((ref) => ({ t: ref.t, kind: 'auto', ref })),
      ...chart.terrain.map((ref) => ({ t: ref.t, kind: 'terrain', ref })),
      ...chart.junctions.map((ref) => ({ t: ref.t, kind: 'junction', ref })),
      ...chart.items.map((ref) => ({ t: ref.t, kind: 'item', ref })),
      ...chart.toys.map((ref, index) => ({ t: ref.t, kind: 'toy', ref, index })),
      ...chart.orbs.map((ref, index) => ({ t: ref.t, kind: 'orb', ref, index })),
      ...chart.obstacles.map((ref) => ({ t: ref.t, kind: 'obstacle', ref })),
    ].sort((a, b) => a.t - b.t || rank[a.kind] - rank[b.kind]);
    this.cursor = this.timeline.findIndex((e) => e.t >= startTime);
    if (this.cursor < 0) this.cursor = this.timeline.length;

    if (auto) {
      for (const s of steps) if (s.t < startTime) this.lane = s.to;
      this.moveFrom = laneX(this.lane);
    }
  }

  get multiplier() {
    return 1 + COMBO_TIERS.filter((n) => this.combo >= n).length;
  }

  /** Combo multiplier, doubled on the wild road and again during a star party. */
  scaleAt(t) {
    return this.multiplier * (this.roadAt(t)?.route === 'right' ? WILD_SCORE : 1) * (this.has('party', t) ? PARTY_SCORE : 1);
  }

  get pointScale() { return this.scaleAt(this.time); }

  /** Is this power active at time t? */
  has(power, t = this.time) { return power === 'bubble' ? this.bubble : t < this.until[power]; }

  /** How much of a power is left, 1 down to 0. */
  powerLeft(power, t = this.time) {
    if (power === 'bubble') return this.bubble ? 1 : 0;
    return Math.min(1, Math.max(0, (this.until[power] - t) / (TOYS[power].beats * this.spb)));
  }

  /** The side road being run at time t, or null on the main road. */
  roadAt(t) {
    for (const j of this.chart.junctions) {
      const route = this.taken[j.index];
      if (route && route !== 'main' && t >= j.t && t < j.end) return { junction: j, route };
    }
    return null;
  }

  /** How far the runner's road is from the main road's line, `ahead` beats further on. */
  offsetAt(t, ahead = 0) {
    const road = this.roadAt(t);
    return road ? routeOffset(road.junction, road.route, t / this.spb + ahead) : { x: 0, y: 0 };
  }

  /** Is this cue, star or obstacle on the road the runner is on? */
  onRoad(o) {
    if (o.route) return this.taken[o.j] === o.route;
    return o.within < 0 || !this.taken[o.within] || this.taken[o.within] === 'main';
  }

  jumpEnd() { return this.jumpAt + jumpSeconds(this.spb); }

  heightAt(t) {
    const fall = t - this.fallAt;
    if (fall >= 0 && this.fallFrom > 0) return Math.max(0, this.fallFrom * (1 - (fall / FAST_FALL) ** 2));
    const u = (t - this.jumpAt) / jumpSeconds(this.spb);
    return u > 0 && u < 1 ? jumpHeight(u) : 0;
  }

  xAt(t) {
    const u = Math.min(1, Math.max(0, (t - this.moveAt) / MOVE_SECONDS));
    return this.moveFrom + (laneX(this.lane) - this.moveFrom) * (1 - (1 - u) ** 2);
  }

  slidingAt(t) { return t >= this.slideAt && t < this.slideAt + SLIDE_BEATS * this.spb; }

  /** Player input: 'left' | 'right' | 'jump' | 'slide'. */
  press(action, t) {
    if (this.dead || this.finished) return;
    this.advance(Math.max(t, this.time));
    this.act(action, Math.max(t, this.time));
  }

  act(action, t) {
    // Judge before moving: a lane rune only counts if you are standing in its lane.
    const onCue = this.judge(action, t);
    if (action === 'left' || action === 'right') {
      const next = this.lane + (action === 'left' ? -1 : 1);
      if (next < 0 || next > 2) return;
      this.moveFrom = this.xAt(t);
      this.lane = next;
      this.lastStep = action === 'left' ? -1 : 1;
      this.moveAt = t;
      this.onEvent({ type: 'move', dir: action === 'left' ? -1 : 1 });
    } else if (action === 'jump') {
      if (this.heightAt(t) > 0.001) {
        // A jump that scored must also happen, even if the last one has not landed yet.
        if (onCue || this.jumpEnd() - t <= JUMP_BUFFER) this.queuedJump = this.jumpEnd();
      } else {
        this.startJump(t);
      }
    } else if (action === 'slide') {
      const h = this.heightAt(t);
      this.queuedJump = null;
      if (h > 0.001) {
        this.fallFrom = h;
        this.fallAt = t;
        this.jumpAt = NEVER;
      }
      this.slideAt = t;
      this.onEvent({ type: 'slide' });
    }
  }

  startJump(t) {
    this.jumpAt = t;
    this.fallAt = NEVER;
    this.fallFrom = 0;
    this.slideAt = NEVER;
    this.queuedJump = null;
    this.onEvent({ type: 'jump' });
  }

  judge(action, t) {
    let best = -1;
    let bestGap = WINDOWS.good;
    this.chart.cues.forEach((c, i) => {
      const gap = Math.abs(c.t - t);
      if (gap > bestGap || this.judged[i] || c.action !== action || !this.onRoad(c)) return;
      if (c.from !== c.to && c.from !== this.lane) return;
      best = i;
      bestGap = gap;
    });
    if (best < 0) return false;
    const grade = bestGap <= WINDOWS.perfect ? 'perfect' : bestGap <= WINDOWS.great ? 'great' : 'good';
    this.judged[best] = grade;
    this.counts[grade]++;
    this.addCombo();
    this.score += POINTS[grade] * this.scaleAt(t);
    this.streak = grade === 'perfect' ? this.streak + 1 : 0;
    if (grade === 'perfect') this.health = Math.min(100, this.health + HEAL.perfect);
    const big = this.streak > 0 && this.streak % STREAK_STEP === 0;
    this.onEvent({ type: 'judge', grade, action, t, streak: this.streak, big, error: t - this.chart.cues[best].t });
    return true;
  }

  addCombo() {
    const before = this.multiplier;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if (this.multiplier > before) this.onEvent({ type: 'tier', multiplier: this.multiplier });
  }

  /** Advance the simulation to song time t. */
  advance(t) {
    while (!this.dead && this.cursor < this.timeline.length && this.timeline[this.cursor].t <= t) {
      const item = this.timeline[this.cursor++];
      this.releaseQueuedJump(item.t);
      this.resolve(item);
    }
    if (!this.dead) this.releaseQueuedJump(t);
    this.time = Math.max(this.time, t);
    if (!this.dead && !this.finished && t >= this.endTime) {
      this.finished = true;
      this.onEvent({ type: 'finish' });
    }
  }

  releaseQueuedJump(t) {
    if (this.queuedJump !== null && t >= this.queuedJump) this.startJump(this.queuedJump);
  }

  resolve({ kind, ref, index, t }) {
    if (kind === 'auto') {
      while (this.lane !== ref.lane) this.act(ref.lane < this.lane ? 'left' : 'right', t);
      if (ref.action) this.act(ref.action, t);
    } else if (kind === 'terrain') {
      this.onEvent({ type: 'terrain', terrain: ref }); // looks only; the rules stay the same
    } else if (kind === 'item') {
      if (Math.abs(this.xAt(t) - laneX(ref.lane)) >= 1.3) return;
      this.open[ref.j] = true;
      this.onEvent({ type: 'item', item: ref, junction: this.chart.junctions[ref.j] });
    } else if (kind === 'junction') {
      this.taken[ref.index] = this.open[ref.index] ? routeFrom(ref, this.lane, this.lastStep) : 'main';
      if (this.taken[ref.index] !== 'main') this.onEvent({ type: 'route', route: this.taken[ref.index] });
    } else if (!this.onRoad(ref)) {
      // On another road: nothing to touch.
    } else if (kind === 'toy') {
      if (Math.abs(this.xAt(t) - laneX(ref.lane)) >= 1.3) return;
      this.picked[index] = true;
      this.counts.toy++;
      this.give(ref, t);
    } else if (kind === 'orb') {
      const reachX = Math.abs(this.xAt(t) - laneX(ref.lane)) < 1.3;
      const reachY = Math.abs(this.heightAt(t) + (this.slidingAt(t) ? 0.5 : 1) - ref.y) < 1.4;
      const reached = reachX && reachY;
      if (!reached && !this.has('magnet', t)) return;
      this.collected[index] = true;
      this.counts.orb++;
      if (ref.gem) this.counts.gem++;
      this.addCombo();
      this.score += (ref.gem ? POINTS.gem : POINTS.orb) * this.scaleAt(t);
      // Stars the magnet fetched are worth points but do not heal.
      if (reached) this.health = Math.min(100, this.health + (ref.gem ? HEAL.gem : ref.route === 'left' ? HEAL.calmOrb : HEAL.orb));
      this.onEvent({ type: 'orb', orb: ref });
    } else if (this.has('giant', t)) {
      // A giant fills the road and goes through everything on it.
      this.smashed.add(ref);
      this.addCombo();
      this.score += POINTS.smash * this.scaleAt(t);
      this.onEvent({ type: 'smash', obstacle: ref });
    } else if (this.collides(ref, t) && t >= Math.max(this.safeUntil, this.graceUntil)) {
      if (this.bubble) {
        this.bubble = false;
        this.smashed.add(ref);
        this.graceUntil = t + this.spb;
        this.onEvent({ type: 'pop', obstacle: ref });
        return;
      }
      this.hits++;
      this.smashed.add(ref);
      this.combo = 0;
      this.streak = 0;
      this.safeUntil = t + this.spb;
      this.health = Math.max(0, this.health - this.damage);
      this.onEvent({ type: 'hit', obstacle: ref });
      if (this.health <= 0 && !this.auto) {
        this.dead = true;
        this.onEvent({ type: 'dead' });
      }
    }
  }

  /** Hand over an item's power. Gifts hold a random one. */
  give(toy, t) {
    const power = toy.type === 'gift' ? SURPRISES[Math.min(SURPRISES.length - 1, Math.floor(this.luck() * SURPRISES.length))] : toy.type;
    if (power === 'jackpot') this.score += POINTS.jackpot * this.scaleAt(t);
    else if (power === 'bubble') {
      if (this.bubble) this.score += POINTS.gem * this.scaleAt(t); // already in one
      this.bubble = true;
    } else {
      this.until[power] = t + TOYS[power].beats * this.spb;
      if (power === 'giant') this.graceUntil = this.until.giant + this.spb;
    }
    this.onEvent({ type: 'toy', toy, power });
  }

  collides(o, t) {
    if (o.type === 'hedge') return this.heightAt(t) < HEDGE_CLEAR;
    if (o.type === 'gate') return !this.slidingAt(t) || this.heightAt(t) > 0.5;
    return Math.abs(this.xAt(t) - laneX(o.lane)) < WALL_HALF_WIDTH;
  }

  results() {
    const { perfect, great, good, orb } = this.counts;
    // Only count what was on the roads actually run.
    const cues = this.chart.cues.filter((c) => this.onRoad(c)).length;
    const orbs = this.chart.orbs.filter((o) => this.onRoad(o)).length;
    const toys = this.chart.toys.filter((o) => this.onRoad(o)).length;
    const cueTotal = Math.max(1, cues);
    const accuracy = 0.7 * ((perfect + great * 0.75 + good * 0.4) / cueTotal) + 0.3 * (orb / Math.max(1, orbs));
    const rank = accuracy >= 0.93 ? 'S' : accuracy >= 0.82 ? 'A' : accuracy >= 0.66 ? 'B' : 'C';
    return {
      score: this.score, accuracy, rank, maxCombo: this.maxCombo, hits: this.hits, counts: { ...this.counts },
      cues, orbs, toys, cleared: this.finished,
      progress: Math.min(1, this.time / this.endTime),
    };
  }
}
