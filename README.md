# OhRun

**Play it: https://sislight224.github.io/OhRun/**

A rhythm runner for the browser, built with three.js. Run a road of light through six
fantasy worlds in space, and jump, slide and switch lanes on the beat.

## Run it

    npm install
    npm run dev       # play locally
    npm test          # rules, courses and music
    npm run build     # static site in dist/, ready for any web host or itch.io

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Switch lane | Left / Right, A / D | Swipe sideways |
| Jump | Up, W, Space | Swipe up or tap |
| Slide | Down, S | Swipe down |
| Pause | Esc, P | Pause button |

Arrows on the road sit exactly on the beat. Act as you cross one and you both score and
dodge the obstacle, which follows half a beat later.

A well-timed press lights up the road: a great hit sends out a small ripple, and a perfect
one a wide ripple, a star, music notes and a chime in tune with the song. Every eighth
perfect hit in a row sends a wave of light down the road.

## Unlocking

Two worlds, two characters and two tracks are open from the start. Every run earns its score
as points, even if your light goes out, and points unlock the rest. Locked ones can be seen
and heard in the menu first. A world's own theme comes with the world; unlocking a track lets
you play it anywhere. Prices are in `src/unlocks.js`.

## Side roads

| Item | What it opens |
| --- | --- |
| Star key | A bonus road. Be in its lane at the junction to veer off for extra stars and gems. |
| Prism | A split. Left is calm and heals you; right is harder and pays double. |

Every road covers the same stretch of the song and leads back to the main road. Without the
item, the road carries on as normal.

## Wild terrain

Now and then the road leaves the flat: straight up a cliff and over the top, along a vertical
wall, through a canyon, or around in a corkscrew. Lanes and timing stay the same, and no
arrows wait where the top of a climb hides them. The Tilt slider under Settings softens it;
at 0% the road stays level. The wind picks up as the road leans.

## Weather

Fog banks roll in during calm parts of a song and thin out in the loud ones. The dragon
breathes mist over the road, the whale spouts, the airships trail vapour and some islands
puff. Brightness and Glow sliders are under Settings.

## Fun items

Items in a ring give you a power. Most wait on the safe lane; gifts are one lane over.

| Item | What it does |
| --- | --- |
| Star magnet | Stars fly to you from every lane for four bars |
| Bubble | Takes the next hit and keeps your combo |
| Mushroom | Makes you a giant for two bars: run straight through everything |
| Star party | Doubles all points for four bars, with star friends dancing along |
| Gift | A random one of the above, or a jackpot |

## Where things are

| File | What it does |
| --- | --- |
| `public/music/` | Recorded tracks, with credits. All are CC0 (public domain). |
| `src/tracks.js` | Tempo, beat offset, sections and star positions for each recorded track |
| `src/songs.js` | The worlds, and a built-in song for each in case its track cannot load |
| `src/music/synth.js` | Turns a built-in song into audio |
| `src/chart.js` | Places arrows, obstacles and stars from the song |
| `src/routes.js` | Where side roads open, their shape, and who takes them |
| `src/terrain.js` | Wild terrain: where it goes, and the bending of the road |
| `src/toys.js` | Fun items: what they do, how long they last, where they go |
| `src/rules.js` | Timing windows, damage, points, jump height |
| `src/unlocks.js` | What is open from the start, and what the rest costs |
| `src/sim.js` | Game rules, with no graphics or sound |
| `src/audio.js` | Playback, sound effects, and the clock everything follows |
| `src/gfx/` | Worlds, road, runner, particles, camera |
| `src/main.js`, `src/ui.js`, `src/input.js` | Game flow, menus, controls |

To add a world, add a song to `SONGS` and a theme with the same `id` to `THEMES` in
`src/gfx/worlds.js`. To give it a recorded track, put the file in `public/music/` and add an
entry to `TRACKS`. Without one, the world plays its built-in song.
