// Tunable gameplay numbers, shared by the chart builder, simulation and visuals.
export const LANE_WIDTH = 2.2;
export const laneX = (lane) => (lane - 1) * LANE_WIDTH;

export const JUMP_BEATS = 0.92;
export const SLIDE_BEATS = 0.95;
export const JUMP_PEAK = 2.3;
export const MOVE_SECONDS = 0.13;
/** A jump lasts just under a beat, but never so short that a slightly early press fails. */
export const jumpSeconds = (spb) => Math.max(JUMP_BEATS * spb, 0.395);
export const jumpHeight = (u) => 4 * JUMP_PEAK * u * (1 - u);

// Obstacle clearances
export const HEDGE_CLEAR = 0.6;
export const WALL_HALF_WIDTH = 1.0;

// Timing windows, in seconds either side of the beat
export const WINDOWS = { perfect: 0.055, great: 0.1, good: 0.15 };
export const JUMP_BUFFER = 0.16;

export const POINTS = { perfect: 300, great: 200, good: 100, orb: 50, gem: 400, smash: 100, jackpot: 2000 };
export const COMBO_TIERS = [15, 40, 80]; // x2, x3, x4
export const STREAK_STEP = 8; // every so many perfect hits in a row are celebrated
export const DAMAGE = { easy: 11, normal: 17, hard: 22 };
export const HEAL = { orb: 1, perfect: 2, gem: 4, calmOrb: 2 };
export const WILD_SCORE = 2; // everything on the wild road is worth this much more
export const PARTY_SCORE = 2; // and so is everything during a star party
