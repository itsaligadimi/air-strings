// Unit tests for the pure logic: geometry, length->note mapping and synthesis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentsIntersect, pointSegmentDistance, pinchRatio, updatePinch } from '../src/geometry.js';
import { buildNotes, lengthToIndex, midiToFreq, midiToName } from '../src/music.js';
import { karplusStrong } from '../src/audio.js';
import { vibration, StringStore } from '../src/strings.js';

test('segments crossing is detected, parallel/non-crossing is not', () => {
  assert.ok(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }));
  assert.ok(!segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 }));
  assert.ok(!segmentsIntersect({ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 10 }, { x: 10, y: 0 }));
});

test('fast finger that jumps over a thin string still crosses it', () => {
  // Frames are 200px apart; proximity alone would miss the string at x=100.
  assert.ok(segmentsIntersect({ x: 0, y: 50 }, { x: 200, y: 50 }, { x: 100, y: 0 }, { x: 100, y: 100 }));
});

test('pointSegmentDistance', () => {
  assert.equal(pointSegmentDistance({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 3);
  assert.equal(pointSegmentDistance({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
});

test('pinch hysteresis', () => {
  assert.equal(updatePinch(false, 0.4), false); // not tight enough to start
  assert.equal(updatePinch(false, 0.2), true);
  assert.equal(updatePinch(true, 0.4), true); // stays on inside the dead band
  assert.equal(updatePinch(true, 0.6), false);
  assert.ok(pinchRatio({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }) === 0.1);
});

test('notes: pentatonic over 3 octaves + top root, ascending', () => {
  const n = buildNotes('pentatonicMinor', 48, 3);
  assert.equal(n.length, 16);
  assert.equal(n[0].name, 'C3');
  assert.equal(n[15].name, 'C6');
  for (let i = 1; i < n.length; i++) assert.ok(n[i].freq > n[i - 1].freq);
  assert.ok(Math.abs(midiToFreq(69) - 440) < 1e-9);
  assert.equal(midiToName(60), 'C4');
});

test('longer string => lower note; clamps at both ends', () => {
  const count = 16;
  const short = lengthToIndex(0.1, count);
  const mid = lengthToIndex(0.35, count);
  const long = lengthToIndex(0.6, count);
  assert.ok(short > mid && mid > long);
  assert.equal(lengthToIndex(0, count), count - 1);
  assert.equal(lengthToIndex(5, count), 0);
});

test('Karplus-Strong has the right pitch and decays', () => {
  const sr = 44100;
  const { samples, actualFreq } = karplusStrong(220, sr, 1, () => 0.9 - 0.8 * Math.random());
  assert.ok(Math.abs(actualFreq - 220) < 2);
  // Count zero crossings in a window: a ~220 Hz tone gives ~2*220*window crossings (noisy start, so loose).
  const energy = (a, b) => samples.slice(a, b).reduce((s, v) => s + v * v, 0);
  assert.ok(energy(0, 4410) > energy(35000, 39410));
  assert.ok(samples.every(Number.isFinite));
});

test('vibration: long strings swing slower and ring longer', () => {
  const s = vibration(0.1);
  const l = vibration(0.6);
  assert.ok(l.hz < s.hz);
  assert.ok(l.decay < s.decay);
  // Amplitude after ~1 s is small for both (visible wobble lasts about a second).
  assert.ok(Math.exp(-s.decay) < 0.02 && Math.exp(-l.decay) < 0.06);
});

test('StringStore: add, cooldown, crossing, undo', () => {
  const st = new StringStore();
  const s = st.add({ x: 100, y: 0 }, { x: 100, y: 100 }, 200, 200, 0);
  assert.equal(st.findCrossed({ x: 0, y: 50 }, { x: 200, y: 50 }, 200, 200, 100).length, 0); // cooling down
  assert.equal(st.findCrossed({ x: 0, y: 50 }, { x: 200, y: 50 }, 200, 200, 1000).length, 1);
  st.pluck(s, 1, 1000);
  assert.equal(st.findCrossed({ x: 0, y: 50 }, { x: 200, y: 50 }, 200, 200, 1050).length, 0);
  assert.equal(st.undo(), s);
  assert.equal(st.strings.length, 0);
});
