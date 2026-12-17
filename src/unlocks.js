// What is open from the start, and what the rest costs in points. Every run earns its score.
export const START = { world: ['meadow', 'citadel'], hero: ['courier', 'fox'], music: ['meadow', 'citadel'] };

// A decent run earns about 90,000.
export const PRICES = {
  world: { dragon: 80_000, neon: 160_000, sakura: 240_000, dunes: 360_000 },
  hero: { moth: 60_000, bolt: 120_000, hare: 180_000, sun: 300_000 },
  music: { 'meadow-mix': 40_000, 'citadel-mix': 80_000, dragon: 120_000, 'dragon-mix': 160_000 },
};
const OTHERWISE = 200_000; // anything added later without a price of its own

export const priceOf = (kind, id) => PRICES[kind][id] ?? OTHERWISE;

/** A world's own theme, '', comes with the world. */
export const isOpen = (save, kind, id) => (kind === 'music' && !id) || START[kind].includes(id) || save.owned.includes(`${kind}:${id}`);

/** Spend points on something. False, and nothing spent, if it is open already or too dear. */
export function unlock(save, kind, id) {
  const price = priceOf(kind, id);
  if (isOpen(save, kind, id) || save.points < price) return false;
  save.points -= price;
  save.owned.push(`${kind}:${id}`);
  return true;
}

/** The cheapest thing still locked, from a list of { kind, id }, or undefined. */
export const nextGoal = (save, things) => things.filter((x) => !isOpen(save, x.kind, x.id)).sort((a, b) => priceOf(a.kind, a.id) - priceOf(b.kind, b.id))[0];
