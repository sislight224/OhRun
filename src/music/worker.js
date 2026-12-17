import { SONGS, compileSong } from '../songs.js';
import { renderSong } from './synth.js';

self.onmessage = ({ data: { id } }) => {
  const { left, right, sampleRate } = renderSong(compileSong(SONGS.find((s) => s.id === id), { builtIn: true }));
  self.postMessage({ id, left, right, sampleRate }, [left.buffer, right.buffer]);
};
