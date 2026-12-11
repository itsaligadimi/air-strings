/**
 * strings.js - the set of strings on screen, pluck detection, and drawing.
 * Strings are stored in normalized coordinates (0..1 of the canvas) so they
 * survive window resizes.
 */
import { segmentsIntersect } from './geometry.js';

export const PLUCK_COOLDOWN_MS = 220;

export class StringStore {
  constructor() {
    this.strings = [];
    this.nextId = 1;
  }

  /** Add a string between two pixel points. */
  add(a, b, W, H, now) {
    const s = {
      id: this.nextId++,
      a: { x: a.x / W, y: a.y / H },
      b: { x: b.x / W, y: b.y / H },
      lastPluck: now, // starts on cooldown so the finger that drew it doesn't trigger it
      pluckAt: -1e9, amp: 0,
    };
    this.strings.push(s);
    return s;
  }

  undo() { return this.strings.pop(); }
  clear() { this.strings.length = 0; }
  remove(s) { this.strings = this.strings.filter((x) => x !== s); }

  /** Pixel endpoints of a string for the current canvas size. */
  px(s, W, H) {
    return { a: { x: s.a.x * W, y: s.a.y * H }, b: { x: s.b.x * W, y: s.b.y * H } };
  }

  /** Length of a string as a fraction of the screen diagonal. */
  lengthNorm(s, W, H) {
    const { a, b } = this.px(s, W, H);
    return Math.hypot(a.x - b.x, a.y - b.y) / Math.hypot(W, H);
  }

  /**
   * Strings whose segment was crossed by a fingertip moving prev -> cur.
   * Each string has a short cooldown so jitter around it can't retrigger.
   */
  findCrossed(prev, cur, W, H, now) {
    const hit = [];
    for (const s of this.strings) {
      if (now - s.lastPluck < PLUCK_COOLDOWN_MS) continue;
      const { a, b } = this.px(s, W, H);
      if (segmentsIntersect(prev, cur, a, b)) hit.push(s);
    }
    return hit;
  }

  /** Start the visible vibration and the cooldown. */
  pluck(s, velocity, now) {
    s.lastPluck = now;
    s.pluckAt = now;
    s.amp = 0.5 + 0.5 * velocity;
  }
}

/**
 * Vibration parameters from length: long strings swing slowly and ring
 * longer, short strings buzz faster and die sooner, like real strings.
 */
export function vibration(lengthNorm) {
  const t = Math.min(1, Math.max(0, (lengthNorm - 0.06) / 0.64)); // 0 short .. 1 long
  return { hz: 22 - 14 * t, decay: 5.5 - 2.2 * t };
}

/** Draw small ruler ticks along a (possibly curved) string. */
function drawTicks(ctx, pts, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const n = 12;
  for (let i = 1; i < n; i++) {
    const p = pts[Math.round((i / n) * (pts.length - 1))];
    const size = i % 4 === 0 ? 6 : 3.5;
    ctx.moveTo(p.x + p.nx * size, p.y + p.ny * size);
    ctx.lineTo(p.x - p.nx * size, p.y - p.ny * size);
  }
  ctx.stroke();
}

/**
 * Draw one string: thin white line with end handles and ticks. After a pluck
 * it wobbles as a standing wave (sine along the string, perpendicular
 * displacement oscillating and decaying) and glows pink for a moment.
 */
export function drawString(ctx, s, a, b, lengthNorm, label, now, highlight = false) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const t = Math.max(0, (now - s.pluckAt) / 1000);
  const { hz, decay } = vibration(lengthNorm);
  const env = s.amp * Math.exp(-decay * t); // ~1% left after about a second
  // Amplitude in px grows a little with length so short strings stay visible.
  const peak = 10 + 26 * Math.min(1, lengthNorm / 0.4);
  const wob = env * peak * Math.cos(2 * Math.PI * hz * t);
  const glow = highlight ? 1 : Math.min(1, env * 1.4);

  const steps = 40;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    // sin(pi*u) pins both ends, which is the fundamental mode of a fixed string.
    const off = wob * Math.sin(Math.PI * u);
    pts.push({ x: a.x + dx * u + nx * off, y: a.y + dy * u + ny * off, nx, ny });
  }

  const trace = () => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (glow > 0.02) {
    ctx.shadowColor = `rgba(255, 60, 170, ${glow})`;
    ctx.shadowBlur = 22 * glow;
    ctx.strokeStyle = `rgba(255, 70, 180, ${0.9 * glow})`;
    ctx.lineWidth = 4;
    trace();
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.strokeStyle = glow > 0.02 ? `rgb(255, ${255 - 130 * glow | 0}, ${255 - 60 * glow | 0})` : 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 1.8;
  trace();
  ctx.stroke();

  drawTicks(ctx, pts, 'rgba(255,255,255,0.7)');

  // End handles.
  for (const p of [a, b]) {
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.strokeStyle = glow > 0.02 ? 'rgb(255,110,200)' : 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Note name, placed on the side of the string away from the vibration axis.
  if (label) {
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(label, a.x + dx / 2 + nx * 24, a.y + dy / 2 + ny * 24 + 4);
  }
  ctx.restore();
}
