/**
 * main.js - wires everything together: camera, hand tracking, strings,
 * audio, mouse fallback, controls and the render loop.
 */
import { HandTracker, HAND_CONNECTIONS } from './hands.js';
import { StringStore, drawString } from './strings.js';
import { AudioEngine } from './audio.js';
import { SCALES, buildNotes, lengthToIndex } from './music.js';
import { dist, pointSegmentDistance } from './geometry.js';
import * as analytics from './analytics.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const canvas = $('stage');
const ctx = canvas.getContext('2d');

const MIN_STRING = 0.04; // shortest string (fraction of the diagonal) worth keeping
const DELETE_HOLD_MS = 1000;
const DELETE_RADIUS = 30;

const audio = new AudioEngine();
const store = new StringStore();
const tracker = new HandTracker();
let notes = buildNotes('pentatonicMinor');
let W = 0;
let H = 0;
let cameraOn = false;

/** Fingertips we watch for plucking: id -> last position. Hands and the mouse share this. */
const fingers = new Map();
const mouse = { x: 0, y: 0, down: false, start: null, inside: false };
let prevLive = null; // the line being stretched last frame, committed when it disappears
let hold = null; // { id, start, slot } for hold-to-delete
const canDelete = [false, false];
const prevPinch = [false, false];

function setStatus(msg) { $('status').textContent = msg || ''; }

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

/** Note for a string at the current scale. */
function noteFor(s) {
  return notes[lengthToIndex(store.lengthNorm(s, W, H), notes.length)];
}

/**
 * Map normalized video coords to mirrored screen px using "cover" fit, so the
 * drawn video and the landmarks line up on any window shape.
 */
function makeMapper() {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const scale = Math.max(W / vw, H / vh);
  const ox = (W - vw * scale) / 2;
  const oy = (H - vh * scale) / 2;
  return (p) => ({ x: W - (p.x * vw * scale + ox), y: p.y * vh * scale + oy });
}

function drawBackground() {
  if (cameraOn && video.readyState >= 2) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.max(W / vw, H / vh);
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1); // selfie view
    ctx.drawImage(video, (W - vw * scale) / 2, (H - vh * scale) / 2, vw * scale, vh * scale);
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; // just enough to make white strings pop
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
    g.addColorStop(0, '#1b1d2b');
    g.addColorStop(1, '#07080c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
}

/** Green bones, red joints; the pinch point gets a highlight ring. */
function drawHand(slot) {
  const lm = slot.landmarks;
  ctx.save();
  ctx.strokeStyle = 'rgba(60, 230, 90, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const [i, j] of HAND_CONNECTIONS) {
    ctx.moveTo(lm[i].x, lm[i].y);
    ctx.lineTo(lm[j].x, lm[j].y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 50, 50, 0.95)';
  for (const p of lm) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (slot.pinching) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(slot.pinchPt.x, slot.pinchPt.y, 14, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Keep a finished line as a string unless it is just an accidental tap. */
function addIfLongEnough(line, now) {
  if (dist(line.a, line.b) / Math.hypot(W, H) >= MIN_STRING) {
    store.add(line.a, line.b, W, H, now);
    analytics.stringCreated();
  }
}

/** Trigger sound + vibration for a plucked string. */
function pluck(s, velocity, now) {
  store.pluck(s, velocity, now);
  audio.pluck(noteFor(s).freq, velocity);
  analytics.plucked();
}

/** Check one fingertip against all strings. `id` keeps its previous position. */
function trackFinger(id, pos, now) {
  const prev = fingers.get(id);
  if (prev && now > prev.t) {
    const speed = dist(prev, pos) / (now - prev.t); // px per ms
    for (const s of store.findCrossed(prev, pos, W, H, now)) {
      pluck(s, Math.min(1, 0.35 + speed * 0.5), now);
    }
  }
  fingers.set(id, { x: pos.x, y: pos.y, t: now });
}

/** Handle the hand-driven interactions; returns the line being stretched, if any. */
function processHands(slots, now) {
  const [h0, h1] = slots;
  let live = null;
  if (h0.pinching && h1.pinching) live = { a: h0.pinchPt, b: h1.pinchPt };

  slots.forEach((slot, i) => {
    // A pinch that starts while the other hand is free may become a delete gesture.
    if (slot.pinching && !prevPinch[i]) canDelete[i] = !slots[1 - i].pinching;
    if (!slot.pinching) canDelete[i] = false;
    prevPinch[i] = slot.pinching;
    if (live) canDelete[i] = false;

    // Only open (non-pinching) hands pluck.
    if (slot.present && !slot.pinching) trackFinger('hand' + i, slot.tip, now);
    else fingers.delete('hand' + i);
  });

  // Hold a single-hand pinch on a string to delete it.
  let target = null;
  slots.forEach((slot, i) => {
    if (!canDelete[i] || !slot.pinching) return;
    for (const s of store.strings) {
      const { a, b } = store.px(s, W, H);
      if (pointSegmentDistance(slot.pinchPt, a, b) < DELETE_RADIUS) target = { s, slot, i };
    }
  });
  if (target) {
    if (!hold || hold.s !== target.s) hold = { s: target.s, start: now };
    const p = Math.min(1, (now - hold.start) / DELETE_HOLD_MS);
    ctx.save();
    ctx.strokeStyle = '#ff4d4d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(target.slot.pinchPt.x, target.slot.pinchPt.y, 22, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (p >= 1) { store.remove(target.s); hold = null; canDelete[target.i] = false; }
  } else {
    hold = null;
  }
  return live;
}

function frame(now) {
  drawBackground();

  let live = null;
  if (cameraOn && tracker.landmarker) {
    const slots = tracker.update(video, now, makeMapper());
    for (const slot of slots) {
      if (slot.present) {
        drawHand(slot);
        analytics.handsDetected(); // first time only; cheap to call every frame
      }
    }
    live = processHands(slots, now);
  }

  // Commit the hand-made string when the stretch ends (either pinch released).
  if (prevLive && !live) addIfLongEnough(prevLive, now);
  prevLive = live ? { a: { ...live.a }, b: { ...live.b } } : null;

  // Mouse fallback: drag to stretch a string, move across strings to play.
  // (The mouse commits on pointerup instead, so a quick drag between frames isn't lost.)
  if (mouse.down && mouse.start) live = { a: mouse.start, b: { x: mouse.x, y: mouse.y } };
  if (mouse.inside && !mouse.down) trackFinger('mouse', mouse, now);
  else fingers.delete('mouse');

  for (const s of store.strings) {
    const { a, b } = store.px(s, W, H);
    drawString(ctx, s, a, b, store.lengthNorm(s, W, H), noteFor(s).name, now);
  }
  if (live) {
    const len = dist(live.a, live.b) / Math.hypot(W, H);
    const note = notes[lengthToIndex(len, notes.length)];
    drawString(ctx, { pluckAt: -1e9, amp: 0 }, live.a, live.b, len, note.name, now, true);
  }
  requestAnimationFrame(frame);
}

// ---- Controls --------------------------------------------------------------

const undo = () => store.undo();
const clear = () => store.clear();
$('undo').onclick = undo;
$('clear').onclick = clear;
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z') undo();
  else if (k === 'c') clear();
});

const scaleSel = $('scale');
for (const [key, { label }] of Object.entries(SCALES)) scaleSel.add(new Option(label, key));
scaleSel.onchange = () => { notes = buildNotes(scaleSel.value); };

canvas.addEventListener('pointerdown', (e) => {
  audio.start();
  mouse.down = true;
  mouse.start = { x: e.clientX, y: e.clientY };
  mouse.x = e.clientX; mouse.y = e.clientY;
});
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true; });
canvas.addEventListener('pointerleave', () => { mouse.inside = false; });
window.addEventListener('pointerup', (e) => {
  if (mouse.down && mouse.start) addIfLongEnough({ a: mouse.start, b: { x: e.clientX, y: e.clientY } }, performance.now());
  mouse.down = false;
  mouse.start = null;
});
canvas.addEventListener('dblclick', (e) => {
  // Mouse equivalent of hold-to-delete.
  const p = { x: e.clientX, y: e.clientY };
  for (const s of [...store.strings].reverse()) {
    const { a, b } = store.px(s, W, H);
    if (pointSegmentDistance(p, a, b) < DELETE_RADIUS) { store.remove(s); break; }
  }
});

// ---- Start-up --------------------------------------------------------------

/** Turn a getUserMedia error into something a person can act on. */
function cameraMessage(err) {
  if (!navigator.mediaDevices) return 'Camera needs a secure (https) page. You can still draw strings with the mouse.';
  switch (err && err.name) {
    case 'NotAllowedError': return 'Camera permission was denied. Allow it in your browser, or draw strings with the mouse.';
    case 'NotFoundError': return 'No camera found. You can still draw strings with the mouse.';
    default: return 'Could not start the camera. You can still draw strings with the mouse.';
  }
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no mediaDevices');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  cameraOn = true;
}

async function start() {
  analytics.startClicked();
  $('start').hidden = true;
  $('controls').hidden = false;
  $('hint').hidden = false;
  await audio.start();
  setStatus('Starting camera...');
  try {
    await startCamera();
    analytics.cameraGranted();
  } catch (err) {
    analytics.cameraFailed(err);
    console.warn('camera unavailable:', err);
    setStatus(cameraMessage(err));
    return;
  }
  setStatus('Loading hand tracking...');
  try {
    await tracker.init();
    setStatus('');
  } catch (err) {
    console.warn('hand tracking failed to load:', err);
    setStatus('Hand tracking could not load (check your connection). You can still draw strings with the mouse.');
  }
}

$('startBtn').onclick = start;
requestAnimationFrame(frame);

// Handy for debugging and tests.
window.airStrings = { store, audio, tracker, get notes() { return notes; } };
