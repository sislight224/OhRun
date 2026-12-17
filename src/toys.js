// Fun items on the road. Each gives the runner a power for a number of beats, so
// effects start and end with the music. A bubble lasts until something hits it.

export const TOYS = {
  magnet: { name: 'Star magnet', beats: 16, tip: 'Stars fly to you from every lane.' },
  bubble: { name: 'Bubble', tip: 'It takes the next hit for you.' },
  giant: { name: 'Giant', beats: 8, tip: 'Run straight through everything.' },
  party: { name: 'Star party', beats: 16, tip: 'Everything scores double.' },
  gift: { name: 'Surprise' },
  jackpot: { name: 'Jackpot', tip: 'A pile of points.' },
};

/** What can be inside a gift. */
export const SURPRISES = ['magnet', 'giant', 'party', 'bubble', 'jackpot'];

// The item waiting on each kind of side road.
const ON_ROUTE = { bonus: 'party', left: 'bubble', right: 'giant' };
const GAP = 20; // fewest beats between two items on the main road

/** Beats to keep free of arrows: a gift is off the safe lane, so it needs room to fetch. */
export const toyQuiet = ({ type, beat }) => (type === 'gift' ? [beat - 2, beat + 0.75] : [beat - 0.5, beat + 0.5]);
/** Beats to keep free of stars. */
export const toyStarless = ({ type, beat }) => (type === 'gift' ? [beat - 0.9, beat + 0.9] : [beat - 0.4, beat + 0.4]);

/** Main-road items, on the last beat of a bar and away from junctions and their keys. */
export function planToys(score, junctions, rnd) {
  const toys = [];
  let bag = [];
  for (let beat = 11; beat <= score.totalBeats - 10; beat += 4) {
    if (toys.length && beat - toys[toys.length - 1].beat < GAP) continue;
    if (junctions.some((j) => Math.abs(beat - j.item.beat) < 5 || Math.abs(beat - j.from) < 4 || Math.abs(beat - j.to) < 4)) continue;
    if (!bag.length) bag = ['magnet', 'bubble', 'giant', 'party', 'gift'];
    // A giant needs something to smash, so calm sections wait for another item.
    const section = score.sections.findLast((s) => s.beat <= beat + 4);
    const fits = bag.filter((type) => type !== 'giant' || section.level >= 2);
    if (!fits.length) continue;
    const type = fits[Math.floor(rnd() * fits.length)];
    bag.splice(bag.indexOf(type), 1);
    toys.push({ type, beat });
  }
  return toys;
}

export const routeToy = (j, route) => ({ type: ON_ROUTE[route], beat: j.from + 11 });
