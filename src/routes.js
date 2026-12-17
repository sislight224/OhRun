// Side roads. An item on the main road opens a junction two bars ahead:
//   key   -> a bonus road; only runners in its lane leave the main road
//   prism -> the road splits in two: left is calm, right is wild
// Every road covers the same stretch of the song, so the music never jumps.

export const RAMP = 5; // beats a road takes to swing away, and to come back
export const ITEM_LEAD = 8; // beats between an item and its junction

// Where each road's centre runs relative to the main road, in world units.
const SHAPES = { bonus: { x: 15, y: 6 }, left: { x: -10, y: -1.5 }, right: { x: 10, y: 2.5 } };

const smooth = (u) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };

/** 0 on the main road's line, 1 when fully apart. */
export const spread = (j, beat) => smooth((beat - j.from) / RAMP) * (1 - smooth((beat - j.to + RAMP) / RAMP));

export function routeShape(j, route) {
  const s = SHAPES[route];
  return s ? { x: s.x * (route === 'bonus' ? j.side : 1), y: s.y } : { x: 0, y: 0 };
}

export function routeOffset(j, route, beat) {
  const s = routeShape(j, route);
  const k = spread(j, beat);
  return { x: s.x * k, y: s.y * k };
}

/** The lane that leads onto a road. */
export const entryLane = (j, route) => (route === 'bonus' ? 1 + j.side : route === 'left' ? 0 : 2);

/** Which road a runner in `lane` takes; from the middle, their last sidestep decides. */
export function routeFrom(j, lane, lastStep) {
  if (j.type === 'bonus') return lane === entryLane(j, 'bonus') ? 'bonus' : 'main';
  if (lane === 1) return lastStep > 0 ? 'right' : 'left';
  return lane === 0 ? 'left' : 'right';
}

/** Bonus roads go in calm sections, splits at the big moments. */
export function planJunctions(score) {
  const list = [];
  let free = 0; // first beat where the next junction may start
  let side = 1;
  for (const s of score.sections) {
    const type = s.level === 1 ? 'bonus' : s.level === 3 ? 'fork' : null;
    if (!type) continue;
    const from = Math.max(s.beat + (type === 'bonus' ? 8 : 0), free, ITEM_LEAD + 4);
    const to = Math.min(s.beat + s.beats, from + (type === 'bonus' ? 24 : 32));
    if (to - from < 16) continue;
    list.push({
      index: list.length, type, side: type === 'bonus' ? side : 0, from, to,
      t: from * score.spb, end: to * score.spb, routes: type === 'bonus' ? ['bonus'] : ['left', 'right'],
    });
    if (type === 'bonus') side = -side;
    free = to + ITEM_LEAD + 4;
  }
  return list;
}
