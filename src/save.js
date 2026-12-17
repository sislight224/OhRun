const KEY = 'ohrun-save';
const DEFAULTS = { world: 'meadow', difficulty: 'easy', volume: 0.8, offset: 0, glow: 0.25, brightness: 0.5, tilt: 1, best: {} };

/** Fill in whatever an older or damaged save is missing. */
export function readSave(text) {
  let stored = {};
  try { stored = JSON.parse(text || '{}') || {}; } catch { /* start afresh */ }
  const save = { ...DEFAULTS, best: {}, ...stored };
  if (!Array.isArray(save.owned)) save.owned = [];
  // Scores from before points existed count too.
  if (!Number.isFinite(save.points)) save.points = Object.values(save.best).reduce((sum, score) => sum + score, 0);
  return save;
}

export function loadSave() {
  try {
    return readSave(localStorage.getItem(KEY));
  } catch {
    return readSave(); // storage is blocked
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private browsing or an embedded frame without storage: play on without saving.
  }
}
