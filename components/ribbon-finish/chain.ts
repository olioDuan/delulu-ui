export type Pt = readonly [number, number];
type Cubic = readonly [Pt, Pt, Pt, Pt];

export const VIEW = { x: 80, y: 54, w: 300, h: 244 } as const;
export const BUTTON = { x: 104, y: 140, w: 252, h: 72 } as const;
export const RIBBON_WIDTH = 10;
export const STRIP_X = 296;
export const KNOT: Pt = [296, 140];
export const TAIL_ROOT: Pt = [298, 142];
export const TAIL_REST: Cubic = [[298, 142], [304, 162], [318, 174], [336, 184]];
const LEFT_TAIL: Cubic = [[262, 180], [276, 170], [290, 160], [294, 142]];
const LEFT_LOOP: readonly Cubic[] = [
  [[296, 140], [276, 92], [226, 92], [232, 120]],
  [[232, 120], [236, 140], [272, 142], [296, 140]],
];
const RIGHT_LOOP: readonly Cubic[] = [
  [[296, 140], [316, 92], [366, 92], [360, 120]],
  [[360, 120], [356, 140], [320, 142], [296, 140]],
];
const STRIP: readonly Pt[] = [
  [294, 142], [296, 150], [296, 212], [296.01, 150], [296, 146],
  [291, 146], [291, 135], [301, 135], [301, 146], [296, 146], [296, 140],
];
export const WAVE: readonly Cubic[] = [
  [[150, 284], [168, 262], [190, 262], [198, 278]],
  [[198, 278], [206, 294], [226, 292], [234, 276]],
  [[234, 276], [242, 262], [264, 262], [270, 278]],
  [[270, 278], [276, 292], [300, 292], [336, 280]],
];

const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (a: Pt) => Math.hypot(a[0], a[1]);

function bez([p0, p1, p2, p3]: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function sample(curve: Cubic, steps: number, out: Pt[]) {
  for (let i = out.length ? 1 : 0; i <= steps; i++) out.push(bez(curve, i / steps));
}

export function polylineLength(points: readonly Pt[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return total;
}

function cubicLength(curve: Cubic, steps = 32) {
  let total = 0;
  let prev = curve[0];
  for (let i = 1; i <= steps; i++) {
    const p = bez(curve, i / steps);
    total += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  return total;
}

export const LOOP_LENGTH = LEFT_LOOP.reduce((s, c) => s + cubicLength(c, 64), 0);
const TAIL_CHORD = len(sub(TAIL_REST[3], TAIL_REST[0]));
export const PULL_DIR: Pt = (() => {
  const d = sub(TAIL_REST[3], TAIL_ROOT);
  return [d[0] / len(d), d[1] / len(d)];
})();

export const OPEN_AT = 96;
const GAIN = 1.7;
const RIGHT_SHARE = 0.72;

export function extension(d: Pt) {
  return len(sub(add(TAIL_REST[3], d), TAIL_ROOT)) - TAIL_CHORD;
}

export function drawn(d: Pt) {
  const total = Math.min(2 * LOOP_LENGTH, GAIN * Math.max(0, extension(d)));
  const right = Math.min(LOOP_LENGTH, total * RIGHT_SHARE);
  const left = Math.min(LOOP_LENGTH, total - right);
  return { total: right + left, right, left };
}

const FRAME = (() => {
  const u = sub(TAIL_REST[3], TAIL_REST[0]);
  const l = len(u);
  const uh: Pt = [u[0] / l, u[1] / l];
  const vh: Pt = [-uh[1], uh[0]];
  return [TAIL_REST[1], TAIL_REST[2]].map(c => {
    const r = sub(c, TAIL_REST[0]);
    return [(r[0] * uh[0] + r[1] * uh[1]) / l, (r[0] * vh[0] + r[1] * vh[1]) / l] as const;
  });
})();

const TAUT = [[0.28, -0.13], [0.68, 0.02]] as const;
const TAUT_AT = 48;

export function tailCurve(end: Pt, sway = 0): Cubic {
  const p0 = TAIL_ROOT;
  const u = sub(end, p0);
  const l = Math.max(1e-3, len(u));
  const uh: Pt = [u[0] / l, u[1] / l];
  const vh: Pt = [-uh[1], uh[0]];
  const k = Math.min(1, Math.max(0, (l - TAIL_CHORD) / TAUT_AT));
  const taut = k * k * (3 - 2 * k);
  const [c1, c2] = FRAME.map(([a, b], i) => {
    const along = a + (TAUT[i][0] - a) * taut;
    const off = b + sway + (TAUT[i][1] - b) * taut;
    return add(p0, [l * (along * uh[0] + off * vh[0]), l * (along * uh[1] + off * vh[1])]);
  });
  return [p0, c1, c2, end];
}

function rotateAbout(p: Pt, o: Pt, a: number): Pt {
  const c = Math.cos(a), s = Math.sin(a);
  const x = p[0] - o[0], y = p[1] - o[1];
  return [o[0] + x * c - y * s, o[1] + x * s + y * c];
}

export const BREEZE = { LOOP: (2 * Math.PI) / 180, TAIL: 4, LAG: 0.25, PERIOD: 2.8, SLOW: 4.3 } as const;

const gust = (t: number) => 0.8 * Math.sin((2 * Math.PI * t) / BREEZE.PERIOD) + 0.2 * Math.sin((2 * Math.PI * t) / BREEZE.SLOW + 1.3);

export function breezeAt(t: number): { loop: number; tail: number } {
  return { loop: BREEZE.LOOP * gust(t), tail: BREEZE.TAIL * gust(t - BREEZE.LAG) };
}

export interface Breeze {
  loop: number;
  left: number;
  right: number;
}

const LEFT_CHORD = len(sub(LEFT_TAIL[0], LEFT_TAIL[3]));

export function rightTailSway(px: number): Pt {
  if (!px) return [0, 0];
  return sub(rotateAbout(TAIL_REST[3], TAIL_ROOT, -px / TAIL_CHORD), TAIL_REST[3]);
}

export interface ChainPose {
  /** Tail end displacement from rest. */
  pull: Pt;
  /** Hover shake: loop rotation (radians) and tail sway (fraction of chord). */
  shake?: number;
  sway?: number;
  breeze?: Breeze;
}

export function tiedChain({ pull, shake = 0, sway = 0, breeze }: ChainPose): Pt[] {
  const out: Pt[] = [];
  const leftTurn = -sway * 0.6 - (breeze ? breeze.left / LEFT_CHORD : 0);
  const leftTail: Cubic = LEFT_TAIL.map((p, i) => (i === 3 ? p : rotateAbout(p, LEFT_TAIL[3], leftTurn))) as unknown as Cubic;
  sample(leftTail, 16, out);
  for (const p of STRIP) {
    const last = out[out.length - 1];
    const steps = Math.max(1, Math.round(Math.hypot(p[0] - last[0], p[1] - last[1]) / 3));
    for (let i = 1; i <= steps; i++) out.push([last[0] + ((p[0] - last[0]) * i) / steps, last[1] + ((p[1] - last[1]) * i) / steps]);
  }
  const { right, left } = drawn(pull);
  const loop = (curves: readonly Cubic[], keep: number, turn: number) => {
    const k = Math.max(0, 1 - keep / LOOP_LENGTH);
    if (k <= 0) return;
    for (const c of curves) {
      const scaled = c.map(p => rotateAbout(add(KNOT, [(p[0] - KNOT[0]) * k, (p[1] - KNOT[1]) * k]), KNOT, turn)) as unknown as Cubic;
      sample(scaled, Math.max(2, Math.round(24 * k)), out);
    }
  };
  const wind = breeze?.loop ?? 0;
  loop(LEFT_LOOP, left, -shake + wind);
  loop(RIGHT_LOOP, right, shake + wind);
  out.push(TAIL_ROOT);
  const tail = tailCurve(add(add(TAIL_REST[3], pull), rightTailSway(breeze?.right ?? 0)), sway);
  sample(tail, 28, out);
  return out;
}

export const CHAIN_LENGTH = polylineLength(tiedChain({ pull: [0, 0] }));

export function resample(points: readonly Pt[], count: number): Pt[] {
  const total = polylineLength(points);
  const out: Pt[] = [points[0]];
  let seg = 1;
  let acc = 0;
  let segLen = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
  for (let i = 1; i < count - 1; i++) {
    const target = (total * i) / (count - 1);
    while (acc + segLen < target && seg < points.length - 1) {
      acc += segLen;
      seg++;
      segLen = Math.hypot(points[seg][0] - points[seg - 1][0], points[seg][1] - points[seg - 1][1]);
    }
    const t = segLen ? (target - acc) / segLen : 0;
    const a = points[seg - 1], b = points[seg];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export function wavePoints(count: number): Pt[] {
  const dense: Pt[] = [];
  for (const c of WAVE) sample(c, 48, dense);
  return resample(dense, count);
}

export const WAVE_LENGTH = (() => {
  const dense: Pt[] = [];
  for (const c of WAVE) sample(c, 48, dense);
  return polylineLength(dense);
})();

export function toPath(points: readonly Pt[]) {
  let d = "";
  for (let i = 0; i < points.length; i++) d += (i ? "L" : "M") + points[i][0].toFixed(2) + " " + points[i][1].toFixed(2);
  return d;
}

export function tailPath(pull: Pt, breeze = 0) {
  const pts: Pt[] = [];
  sample(tailCurve(add(add(TAIL_REST[3], pull), rightTailSway(breeze))), 16, pts);
  return toPath(pts);
}

export function trimStart(points: readonly Pt[], from: number): Pt[] {
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + seg > from) {
      const t = seg ? (from - acc) / seg : 0;
      return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...points.slice(i)];
    }
    acc += seg;
  }
  return [];
}

export function smoothChain(points: readonly Pt[], sigma: number): Pt[] {
  if (sigma < 0.3) return points.map(p => [p[0], p[1]] as Pt);
  const n = points.length;
  const r = Math.ceil(sigma * 2.5);
  const w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * sigma * sigma)));
  const at = (j: number): Pt => {
    if (j < 0) return [2 * points[0][0] - points[-j][0], 2 * points[0][1] - points[-j][1]];
    if (j >= n) { const m = 2 * (n - 1) - j; return [2 * points[n - 1][0] - points[m][0], 2 * points[n - 1][1] - points[m][1]]; }
    return points[j];
  };
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, sum = 0;
    for (let k = -r; k <= r; k++) {
      const j = Math.min(2 * (n - 1), Math.max(-(n - 1), i + k));
      const q = at(j);
      x += q[0] * w[k + r]; y += q[1] * w[k + r]; sum += w[k + r];
    }
    out.push([x / sum, y / sum]);
  }
  return out;
}

export class Fall {
  readonly count: number;
  readonly duration: number;
  p: [number, number][];
  private from: Pt[];
  private velocity: Pt[];
  private target: Pt[];
  private timing: { delay: number; dropT: number; slideT: number }[];
  private t = 0;
  static readonly G = 1500;
  static readonly HOLD = 0.06;
  static readonly UNTIE = 12;
  static readonly UNTIE_T = 0.18;

  constructor(now: readonly Pt[], before: readonly Pt[], frame: number, count = 140) {
    this.count = count;
    this.from = resample(now, count);
    const prev = resample(before, count);
    this.target = wavePoints(count);
    const raw = this.from.map((p, i) => {
      if (frame <= 0) return [0, 0] as Pt;
      let vx = (p[0] - prev[i][0]) / frame, vy = (p[1] - prev[i][1]) / frame;
      const v = Math.hypot(vx, vy);
      if (v > 700) { vx *= 700 / v; vy *= 700 / v; }
      return [vx, vy] as Pt;
    });
    this.velocity = smoothChain(raw, Fall.UNTIE);
    const loose = smoothChain(this.from, Fall.UNTIE);
    const bottom = BUTTON.y + BUTTON.h;
    this.timing = loose.map((p, i) => {
      const drop = Math.max(8, this.target[i][1] - p[1]);
      const dropT = Math.sqrt((2 * drop) / Fall.G);
      const onButton = Math.min(1, Math.max(0, (bottom + 8 - p[1]) / 40));
      return { delay: Fall.HOLD * onButton, dropT, slideT: Math.max(dropT * 1.15, 0.34) };
    });
    this.duration = Math.max(...this.timing.map(t => t.delay + Math.max(t.dropT, t.slideT)));
    this.p = this.from.map(p => [p[0], p[1]]);
  }

  step(dt: number) {
    this.t += Math.min(dt, 0.05);
    this.place(this.t);
    return this.t < this.duration;
  }

  get progress() {
    return Math.min(1, this.t / this.duration);
  }

  place(t: number) {
    const { target, velocity, timing, p } = this;
    const u = Math.min(1, t / Fall.UNTIE_T);
    const from = smoothChain(this.from, Fall.UNTIE * (1 - (1 - u) * (1 - u)));
    for (let i = 0; i < this.count; i++) {
      const { delay, dropT, slideT } = timing[i];
      const local = Math.max(0, t - delay);
      const ty = Math.min(1, local / dropT);
      const tx = Math.min(1, local / slideT);
      const fy = ty * ty;
      const fx = tx * tx * (3 - 2 * tx);
      const cx = slideT * tx * (1 - tx) * (1 - tx);
      const cy = dropT * ty * (1 - ty) * (1 - ty);
      p[i][0] = from[i][0] + (target[i][0] - from[i][0]) * fx + velocity[i][0] * cx;
      p[i][1] = from[i][1] + (target[i][1] - from[i][1]) * fy + velocity[i][1] * cy;
    }
    const soft = 3 * Math.sin(Math.PI * Math.min(1, t / this.duration));
    if (soft > 0.3) {
      const round = smoothChain(p, soft);
      for (let i = 0; i < this.count; i++) { p[i][0] = round[i][0]; p[i][1] = round[i][1]; }
    }
  }
}
