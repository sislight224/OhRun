// Song definitions and the "score compiler".
// Each world plays the recorded track in tracks.js. The notes below are its built-in
// stand-in, synthesised if that file cannot be loaded.
// Everything is measured in beats, so the music, the obstacles and the visuals
// all come from the same data and cannot drift apart.
import { TRACKS } from './tracks.js';

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
};

// Melody notation: one string per bar, eight eighth-note slots.
// number = scale degree (8 is the octave), "-" = hold, "." = rest.
export const SONGS = [
  {
    id: 'meadow',
    title: 'Stardust Meadow',
    blurb: 'Mushroom islands and a sky whale. A gentle first run.',
    bpm: 108,
    root: 62,
    scale: 'major',
    speed: 21,
    chords: [4, 1, 5, 6],
    melody: [
      '6 - 8 - 6 5 6 -', '5 - 3 - 5 - . 5', '7 - 9 - 7 5 7 -', '8 - 6 - - - . .',
      '6 - 8 - 10 9 8 -', '10 - 8 - 5 - . 5', '9 - 7 - 9 10 9 7', '8 - - - 6 - . .',
    ],
    sections: [
      { name: 'intro', bars: 4, level: 0, pad: 1, arp: 1 },
      { name: 'verse', bars: 8, level: 1, pad: 1, arp: 1, bass: 'long', kick: 'half', hats: 8, bell: 1 },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, bass: 'pulse', kick: 'four', hats: 8, riser: 1 },
      { name: 'drop', bars: 8, level: 3, pad: 1, arp: 1, bass: 'pulse', kick: 'four', snare: 1, hats: 16, lead: 1 },
      { name: 'break', bars: 4, level: 1, pad: 1, bell: 1, arp: 1 },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, bass: 'pulse', kick: 'four', hats: 8, riser: 1 },
      { name: 'drop', bars: 12, level: 3, pad: 1, arp: 1, bass: 'pulse', kick: 'four', snare: 1, hats: 16, lead: 1, bell: 1 },
      { name: 'outro', bars: 4, level: 0, pad: 1, arp: 1 },
    ],
  },
  {
    id: 'citadel',
    title: 'Crystal Citadel',
    blurb: 'Castles adrift at dusk, with airships overhead.',
    bpm: 122,
    root: 57,
    scale: 'minor',
    speed: 25,
    chords: [1, 6, 3, 7],
    melody: [
      '8 . 8 7 8 - 5 -', '6 . 6 5 6 - 3 -', '5 . 5 6 7 - 5 -', '7 - 9 - 7 - 5 .',
      '8 . 8 9 10 - 8 -', '10 - 9 8 6 - - .', '7 . 7 8 9 - 7 -', '9 - 7 - 9 - 11 -',
    ],
    sections: [
      { name: 'intro', bars: 4, level: 0, pad: 1, arp: 1 },
      { name: 'verse', bars: 8, level: 1, pad: 1, arp: 1, bass: 'pulse', kick: 'four', hats: 8 },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, kick: 'four', hats: 16, riser: 1, bell: 1 },
      { name: 'drop', bars: 8, level: 3, pad: 1, arp: 1, bass: 'roll', kick: 'four', snare: 1, hats: 16, lead: 1 },
      { name: 'break', bars: 8, level: 1, pad: 1, bell: 1, bass: 'long', kick: 'half' },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, kick: 'four', hats: 16, riser: 1 },
      { name: 'drop', bars: 12, level: 3, pad: 1, arp: 1, bass: 'roll', kick: 'four', snare: 1, hats: 16, lead: 1, bell: 1 },
      { name: 'outro', bars: 4, level: 0, pad: 1, arp: 1 },
    ],
  },
  {
    id: 'dragon',
    title: 'Dragon Nebula',
    blurb: 'Volcanic shards and one very long dragon. Fast.',
    bpm: 140,
    root: 64,
    scale: 'harmonic',
    speed: 29,
    chords: [1, 6, 4, 5],
    melody: [
      '8 - 7 8 5 - 3 -', '6 - 5 6 3 - 1 -', '4 - 6 - 8 - 6 4', '5 - 7 - 9 - 7 5',
      '10 - 9 8 7 8 5 -', '6 8 10 8 6 - 3 -', '11 - 10 9 8 - 6 -', '9 - 7 - 5 - - .',
    ],
    sections: [
      { name: 'intro', bars: 4, level: 0, pad: 1, arp: 1, kick: 'half' },
      { name: 'verse', bars: 8, level: 1, pad: 1, arp: 1, bass: 'roll', kick: 'four', hats: 8 },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, bass: 'roll', kick: 'four', hats: 16, riser: 1 },
      { name: 'drop', bars: 16, level: 3, pad: 1, arp: 1, bass: 'roll', kick: 'four', snare: 1, hats: 16, lead: 1 },
      { name: 'break', bars: 8, level: 1, pad: 1, bell: 1, bass: 'long', kick: 'half' },
      { name: 'build', bars: 4, level: 2, pad: 1, arp: 1, kick: 'four', hats: 16, riser: 1 },
      { name: 'drop', bars: 16, level: 3, pad: 1, arp: 1, bass: 'roll', kick: 'four', snare: 1, hats: 16, lead: 1, bell: 1 },
      { name: 'outro', bars: 4, level: 0, pad: 1, arp: 1 },
    ],
  },
];

export function degreeToMidi(song, degree, octave = 0) {
  const scale = SCALES[song.scale];
  const i = degree - 1;
  return song.root + scale[((i % 7) + 7) % 7] + 12 * (Math.floor(i / 7) + octave);
}

function parseBar(bar) {
  const notes = [];
  bar.split(/\s+/).forEach((s, i) => {
    if (s === '-') {
      if (notes.length) notes[notes.length - 1].len += 0.5;
    } else if (s !== '.') {
      notes.push({ offset: i / 2, degree: Number(s), len: 0.5 });
    }
  });
  return notes;
}

/** The score a world plays: its recorded track, or the built-in song when asked. */
export function compileSong(song, { builtIn = false } = {}) {
  return TRACKS[song.id] && !builtIn ? compileTrack(song.id, TRACKS[song.id]) : compileNotes(song);
}

function compileTrack(id, track) {
  const spb = 60 / track.bpm;
  let beat = 0;
  const sections = track.sections.map(([name, bars, level]) => {
    const s = { name, level, beat, beats: bars * 4, kick: level ? 'four' : 'half' };
    beat += s.beats;
    return s;
  });
  // Stars are stored as [eighth-note position, pitch] pairs.
  const melody = track.stars.map(([eighth, midi]) => ({ beat: eighth / 2, midi })).filter((n) => n.beat < beat);
  return { id, bpm: track.bpm, spb, track, melody, sections, totalBeats: beat, duration: beat * spb };
}

/** Expand written notes into timed events, section start beats and the melody line. */
function compileNotes(song) {
  const events = [];
  const melody = [];
  const sections = [];
  const bars = song.melody.map(parseBar);
  const add = (inst, beat, midi, len, vel = 1, pan = 0) => events.push({ inst, beat, midi, len, vel, pan });

  let bar0 = 0;
  for (const s of song.sections) {
    const start = bar0 * 4;
    sections.push({ name: s.name, level: s.level, beat: start, beats: s.bars * 4, kick: s.kick || null });
    if (bar0 > 0 && s.level !== 2) add('crash', start, 0, 4, s.level === 3 ? 0.9 : 0.4);

    for (let b = 0; b < s.bars; b++) {
      const beat = start + b * 4;
      const root = song.chords[b % song.chords.length];
      const triad = [root, root + 2, root + 4];

      if (s.pad) triad.forEach((d, i) => add('pad', beat, degreeToMidi(song, d, root > 4 ? -1 : 0), 4, 0.8, (i - 1) * 0.4));

      if (s.arp) {
        const pattern = {
          meadow: [0, 2, 1, 2, 3, 2, 1, 2],
          citadel: [3, 2, 1, 0, 2, 1, 3, 1],
          dragon: [0, 0, 2, 0, 3, 0, 2, 1],
        }[song.id] ?? [0, 1, 2, 1, 3, 2, 1, 2];
        pattern.forEach((o, i) => {
          const d = o === 3 ? root + 7 : triad[o];
          add('pluck', beat + i / 2, degreeToMidi(song, d, root > 4 ? 0 : 1), 0.5, i % 2 ? 0.6 : 0.85, i % 2 ? 0.45 : -0.45);
        });
      }

      // Answer the lead at phrase endings, leaving space for the next downbeat.
      if (s.level === 3 && b % 4 === 3) {
        const answer = song.id === 'dragon' ? [7, 4, 2, 0] : [2, 4, 7, 4];
        answer.forEach((interval, i) => {
          add(song.id === 'meadow' ? 'bell' : 'pluck', beat + 2.25 + i * 0.5,
            degreeToMidi(song, root + interval, root > 4 ? 0 : 1), 0.25, 0.65, i % 2 ? 0.55 : -0.55);
        });
      }
      if (s.lead && s.bell && b % 4 >= 2) {
        for (const n of bars[b % bars.length]) {
          add('pad', beat + n.offset, degreeToMidi(song, n.degree - 2), n.len, 0.47, -0.25);
        }
      }

      // Keep every bass root inside one octave around E1-D#2.
      let low = degreeToMidi(song, root, -2);
      while (low > 39) low -= 12;
      while (low < 28) low += 12;
      if (s.bass === 'long') add('bass', beat, low, 3.5, 0.9);
      if (s.bass === 'pulse') [0.5, 1.5, 2.5, 3, 3.5].forEach((o) => add('bass', beat + o, low + (o === 3 ? 12 : 0), 0.45, 0.95));
      if (s.bass === 'roll') {
        for (let i = 0; i < 16; i++) if (i % 4) add('bass', beat + i / 4, low + (i === 14 ? 12 : 0), 0.22, i % 4 === 2 ? 1 : 0.75);
      }

      if (s.kick === 'four') for (let i = 0; i < 4; i++) add('kick', beat + i, 0, 1, 1);
      if (s.kick === 'half') [0, 2].forEach((o) => add('kick', beat + o, 0, 1, 0.85));
      if (s.snare) [1, 3].forEach((o) => add('snare', beat + o, 0, 1, 0.9));
      if (s.hats === 8) for (let i = 0; i < 4; i++) add('hat', beat + i + 0.5, 0, 0.5, 0.7, 0.2);
      if (s.hats === 16) {
        for (let i = 0; i < 16; i++) {
          const open = i % 4 === 2;
          add(open ? 'openhat' : 'hat', beat + i / 4, 0, 0.25, open ? 0.6 : 0.35, i % 2 ? 0.3 : -0.2);
        }
      }
      if (b === s.bars - 1 && s.level === 3) {
        [2, 2.5, 3.25, 3.5, 3.75].forEach((o, i) => add('snare', beat + o, 0, 1, 0.35 + i * 0.08));
      }

      if (s.lead || s.bell) {
        for (const n of bars[b % bars.length]) {
          const at = beat + n.offset;
          const midi = degreeToMidi(song, n.degree);
          if (s.lead) add('lead', at, midi, n.len, 0.9);
          if (s.bell) add('bell', at, midi + 12, n.len, s.lead ? 0.35 : 0.9, 0.15);
          melody.push({ beat: at, midi: midi + 12 });
        }
      } else {
        for (let i = 0; i < 4; i++) melody.push({ beat: beat + i, midi: degreeToMidi(song, triad[i % 3], 1) });
      }
    }

    if (s.riser) {
      const beats = s.bars * 4;
      add('riser', start, 0, beats, 0.8);
      const roll = start + beats - 8;
      for (let i = 0; i < 8; i++) add('snare', roll + i / 2, 0, 1, 0.2 + i * 0.03);
      for (let i = 0; i < 16; i++) add('snare', roll + 4 + i / 4, 0, 1, 0.3 + i * 0.03);
    }
    bar0 += s.bars;
  }

  const totalBeats = bar0 * 4;
  add('crash', totalBeats, 0, 4, 0.6);
  [1, 3, 5, 8].forEach((d) => add('bell', totalBeats, degreeToMidi(song, d), 4, 0.6));
  events.sort((a, b) => a.beat - b.beat);

  const spb = 60 / song.bpm;
  return { id: song.id, bpm: song.bpm, spb, events, melody, sections, totalBeats, duration: totalBeats * spb };
}

export function sectionAt(sections, beat) {
  for (let i = sections.length - 1; i >= 0; i--) if (beat >= sections[i].beat) return sections[i];
  return sections[0];
}
