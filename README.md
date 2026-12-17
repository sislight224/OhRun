# OhRun

A rhythm runner for the browser, built with three.js. Run a road of light through three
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

## Side roads

| Item | What it opens |
| --- | --- |
| Star key | A bonus road. Be in its lane at the junction to veer off for extra stars and gems. |
| Prism | A split. Left is calm and heals you; right is harder and pays double. |

Every road covers the same stretch of the song and leads back to the main road. Without the
item, the road carries on as normal.

## Where things are

| File | What it does |
| --- | --- |
| `public/music/` | Recorded tracks, with credits. All are CC0 (public domain). |
| `src/tracks.js` | Tempo, beat offset, sections and star positions for each recorded track |
| `src/songs.js` | The worlds, and a built-in song for each in case its track cannot load |
| `src/music/synth.js` | Turns a built-in song into audio |
| `src/chart.js` | Places arrows, obstacles and stars from the song |
| `src/routes.js` | Where side roads open, their shape, and who takes them |
| `src/rules.js` | Timing windows, damage, points, jump height |
| `src/sim.js` | Game rules, with no graphics or sound |
| `src/audio.js` | Playback, sound effects, and the clock everything follows |
| `src/gfx/` | Worlds, road, runner, particles, camera |
| `src/main.js`, `src/ui.js`, `src/input.js` | Game flow, menus, controls |

To add a world, add a song to `SONGS` and a theme with the same `id` to `THEMES` in
`src/gfx/worlds.js`. To give it a recorded track, put the file in `public/music/` and add an
entry to `TRACKS`. Without one, the world plays its built-in song.
