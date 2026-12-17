const KEY = 'ohrun-save';
const DEFAULTS = { world: 'meadow', difficulty: 'easy', volume: 0.8, offset: 0, glow: 0.25, brightness: 0.5, tilt: 1, best: {} };

export function loadSave() {
  try {
    return { ...DEFAULTS, best: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS, best: {} };
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private browsing or an embedded frame without storage: play on without saving.
  }
}
