/**
 * music.js - scales and the string-length -> note mapping (pure, no DOM).
 */

/** Scale choices. All are forgiving: any string you draw sounds musical. */
export const SCALES = {
  pentatonicMinor: { label: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10] },
  pentatonicMajor: { label: 'Major pentatonic', intervals: [0, 2, 4, 7, 9] },
  hirajoshi: { label: 'Hirajoshi', intervals: [0, 2, 3, 7, 8] },
  dorian: { label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
};

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** MIDI note number -> frequency in Hz (A4 = 69 = 440 Hz). */
export const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

/** MIDI note number -> name with octave, e.g. 60 -> "C4". */
export const midiToName = (midi) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

/**
 * Build the ascending list of playable notes: the scale repeated over
 * `octaves` octaves, plus the root again on top so the range ends on a tonic.
 * @returns {{midi:number, freq:number, name:string}[]}
 */
export function buildNotes(scaleKey = 'pentatonicMinor', rootMidi = 48, octaves = 3) {
  const { intervals } = SCALES[scaleKey] ?? SCALES.pentatonicMinor;
  const midis = [];
  for (let o = 0; o < octaves; o++) {
    for (const i of intervals) midis.push(rootMidi + o * 12 + i);
  }
  midis.push(rootMidi + octaves * 12);
  return midis.map((midi) => ({ midi, freq: midiToFreq(midi), name: midiToName(midi) }));
}

/**
 * Map a string length to a note index. Longer string -> lower index -> lower
 * pitch, like a real harp.
 * @param {number} lengthNorm string length divided by the screen diagonal
 * @param {number} count      number of notes available
 * @param {number} minLen     length (of the diagonal) that maps to the highest note
 * @param {number} maxLen     length that maps to the lowest note
 *
 * Why clamp to [minLen, maxLen]: nobody can draw a string that is 0 or 100%
 * of the diagonal, so we spend the whole note range on lengths that are
 * actually reachable with two hands in front of a webcam.
 */
export function lengthToIndex(lengthNorm, count, minLen = 0.06, maxLen = 0.7) {
  const t = Math.min(1, Math.max(0, (lengthNorm - minLen) / (maxLen - minLen)));
  return Math.round((1 - t) * (count - 1));
}
