export const T_PRESS = 0.14;
export const T_TRAVEL = 0.3;
export const T_ENTER = 0.24;
export const T_EXIT = 0.17;
export const T_MICRO = 0.44;

export const EASE_PRESS = [0.2, 0, 0, 1] as const;
export const EASE_TRAVEL = [0.45, 0, 0.1, 1] as const;
export const EASE_ENTER = [0.25, 0.8, 0.25, 1] as const;
export const EASE_EXIT = [0.4, 0, 1, 1] as const;

const MICRO_POINTS = [
  0, 0.05, 0.173, 0.335, 0.509, 0.674, 0.817, 0.933, 1.019, 1.076, 1.108, 1.12, 1.116, 1.103,
  1.085, 1.064, 1.044, 1.026, 1.011, 1, 0.992, 0.988, 0.986, 0.986, 0.987, 0.989, 0.992, 0.994, 1,
];

export function easeMicro(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const x = t * (MICRO_POINTS.length - 1);
  const i = Math.floor(x);
  return MICRO_POINTS[i] + (MICRO_POINTS[i + 1] - MICRO_POINTS[i]) * (x - i);
}

export function bezier([x1, y1, x2, y2]: readonly [number, number, number, number]) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-5) return sampleY(t);
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (lo < hi) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (x > v) lo = t;
      else hi = t;
      t = (hi - lo) / 2 + lo;
      if (hi - lo < 1e-6) break;
    }
    return sampleY(t);
  };
}

export const travelEase = bezier(EASE_TRAVEL);
