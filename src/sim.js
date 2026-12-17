// Game rules with no rendering and no audio. Time is song time in seconds.
// Collisions are evaluated at each object's exact crossing time rather than at
// frame times, so results do not depend on the frame rate.
import {
  COMBO_TIERS, DAMAGE, HEAL, HEDGE_CLEAR, JUMP_BUFFER, MOVE_SECONDS, POINTS,
  SLIDE_BEATS, WALL_HALF_WIDTH, WINDOWS, jumpHeight, jumpSeconds, laneX,
} from './rules.js';

const NEVER = -1e9;
const FAST_FALL = 0.09;

export class Sim {
  constructor(chart, score, { auto = false, startTime = 0, onEvent = () => {} } = {}) {
    this.chart = chart;
    this.spb = score.spb;
    this.auto = auto;
    this.onEvent = onEvent;
    this.endTime = score.duration;
    this.damage = DAMAGE[chart.difficulty];

    this.time = startTime;
    this.lane = 1;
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
    this.hits = 0;
    this.smashed = new Set(); // obstacles the player ran into
    this.safeUntil = NEVER;
    this.dead = false;
    this.finished = false;
    this.counts = { perfect: 0, great: 0, good: 0, orb: 0 };
    this.judged = new Array(chart.cues.length).fill(null);
    this.collected = new Array(chart.orbs.length).fill(false);

    // Order matters for things at the same instant: moves, then pickups, then hits.
    const rank = { auto: 0, orb: 1, obstacle: 2 };
    this.timeline = [
      ...(auto ? chart.path.filter((p) => p.free && p.beat > 0).map((ref) => ({ t: ref.t, kind: 'auto', ref })) : []),
      ...(auto ? chart.cues.map((ref) => ({ t: ref.t, kind: 'auto', ref })) : []),
      ...chart.orbs.map((ref, index) => ({ t: ref.t, kind: 'orb', ref, index })),
      ...chart.obstacles.map((ref) => ({ t: ref.t, kind: 'obstacle', ref })),
    ].sort((a, b) => a.t - b.t || rank[a.kind] - rank[b.kind]);
    this.cursor = this.timeline.findIndex((e) => e.t >= startTime);
    if (this.cursor < 0) this.cursor = this.timeline.length;

    if (auto) {
      for (const p of chart.path) if (p.t < startTime) this.lane = p.lane;
      this.moveFrom = laneX(this.lane);
    }
  }

  get multiplier() {
    return 1 + COMBO_TIERS.filter((n) => this.combo >= n).length;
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
      if (gap > bestGap || this.judged[i] || c.action !== action) return;
      if (c.from !== c.to && c.from !== this.lane) return;
      best = i;
      bestGap = gap;
    });
    if (best < 0) return false;
    const grade = bestGap <= WINDOWS.perfect ? 'perfect' : bestGap <= WINDOWS.great ? 'great' : 'good';
    this.judged[best] = grade;
    this.counts[grade]++;
    this.addCombo();
    this.score += POINTS[grade] * this.multiplier;
    if (grade === 'perfect') this.health = Math.min(100, this.health + HEAL.perfect);
    this.onEvent({ type: 'judge', grade, action, error: t - this.chart.cues[best].t });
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
      if (ref.action) this.act(ref.action, t);
      else if (ref.lane !== this.lane) this.act(ref.lane < this.lane ? 'left' : 'right', t);
    } else if (kind === 'orb') {
      const reachX = Math.abs(this.xAt(t) - laneX(ref.lane)) < 1.3;
      const reachY = Math.abs(this.heightAt(t) + (this.slidingAt(t) ? 0.5 : 1) - ref.y) < 1.4;
      if (!reachX || !reachY) return;
      this.collected[index] = true;
      this.counts.orb++;
      this.addCombo();
      this.score += POINTS.orb * this.multiplier;
      this.health = Math.min(100, this.health + HEAL.orb);
      this.onEvent({ type: 'orb', orb: ref });
    } else if (this.collides(ref, t) && t >= this.safeUntil) {
      this.hits++;
      this.smashed.add(ref);
      this.combo = 0;
      this.safeUntil = t + this.spb;
      this.health = Math.max(0, this.health - this.damage);
      this.onEvent({ type: 'hit', obstacle: ref });
      if (this.health <= 0 && !this.auto) {
        this.dead = true;
        this.onEvent({ type: 'dead' });
      }
    }
  }

  collides(o, t) {
    if (o.type === 'hedge') return this.heightAt(t) < HEDGE_CLEAR;
    if (o.type === 'gate') return !this.slidingAt(t) || this.heightAt(t) > 0.5;
    return Math.abs(this.xAt(t) - laneX(o.lane)) < WALL_HALF_WIDTH;
  }

  results() {
    const { perfect, great, good, orb } = this.counts;
    const cueTotal = Math.max(1, this.chart.cues.length);
    const accuracy = 0.7 * ((perfect + great * 0.75 + good * 0.4) / cueTotal) + 0.3 * (orb / Math.max(1, this.chart.orbs.length));
    const rank = accuracy >= 0.93 ? 'S' : accuracy >= 0.82 ? 'A' : accuracy >= 0.66 ? 'B' : 'C';
    return {
      score: this.score, accuracy, rank, maxCombo: this.maxCombo, hits: this.hits, counts: { ...this.counts },
      cues: this.chart.cues.length, orbs: this.chart.orbs.length, cleared: this.finished,
      progress: Math.min(1, this.time / this.endTime),
    };
  }
}
