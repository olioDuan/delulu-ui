export const STAGE_W = 260;
export const STAGE_H = 250;
export const BASE = 56;
export const SPACING = 66;
export const LIFT_HELD = 73 / BASE - 1;
export const LIFT_SET = 90 / BASE - 1;
const PUSH = 28;
const SHRINK = 0.107;
const LEAN = 0.3;
const LEAN_MAX = 18;
const GAP = 6;

export type Point = { x: number; y: number };
export type Placement = { x: number; y: number; scale: number; ink: number };

export const HOMES: readonly Point[] = [
  { x: 130, y: 125 },
  ...[-120, -60, 0, 60, 120, 180].map(deg => ({
    x: 130 + SPACING * Math.cos((deg * Math.PI) / 180),
    y: 125 + SPACING * Math.sin((deg * Math.PI) / 180),
  })),
];

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function pull(p: Point, homes: readonly Point[] = HOMES) {
  const w = homes.map(h => smooth(1 - Math.hypot(p.x - h.x, p.y - h.y) / SPACING));
  const sum = w.reduce((a, b) => a + b, 0);
  return sum > 1 ? w.map(v => v / sum) : w;
}

export function strongest(w: readonly number[], min = 0.35) {
  let best = -1;
  for (let i = 0; i < w.length; i++) if (w[i] >= min && (best < 0 || w[i] > w[best])) best = i;
  return best;
}

export function layout(w: readonly number[], lift: number, lean = 0, p?: Point, homes: readonly Point[] = HOMES): Placement[] {
  const n = w.length;
  const k = lift / LIFT_SET;
  const out = homes.slice(0, n).map((h, j) => {
    let x = h.x, y = h.y, shrink = 0;
    for (let i = 0; i < n; i++) {
      if (i === j || !w[i]) continue;
      const dx = h.x - homes[i].x, dy = h.y - homes[i].y;
      const d = Math.hypot(dx, dy) || 1;
      const push = w[i] * k * PUSH * (SPACING / d) ** 1.2;
      x += (dx / d) * push;
      y += (dy / d) * push;
      shrink += w[i] * k * SHRINK * (SPACING / d) ** 1.5;
    }
    if (lean && p && w[j]) {
      let lx = (p.x - h.x) * LEAN * lean * w[j], ly = (p.y - h.y) * LEAN * lean * w[j];
      const m = Math.hypot(lx, ly);
      if (m > LEAN_MAX) { lx *= LEAN_MAX / m; ly *= LEAN_MAX / m; }
      x += lx;
      y += ly;
    }
    const scale = (1 + w[j] * lift) * (1 - Math.min(shrink, 0.15));
    return { x, y, scale, ink: smooth((w[j] - 0.4) / 0.25) };
  });
  for (let pass = 0; pass < 4; pass++) {
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const A = out[a], B = out[b];
        const min = (A.scale + B.scale) * BASE / 2 + GAP;
        const dx = B.x - A.x, dy = B.y - A.y;
        const d = Math.hypot(dx, dy);
        if (d >= min || d === 0) continue;
        const ma = 1 / (1 + 4 * w[a]), mb = 1 / (1 + 4 * w[b]);
        const over = (min - d) / (ma + mb);
        A.x -= (dx / d) * over * ma; A.y -= (dy / d) * over * ma;
        B.x += (dx / d) * over * mb; B.y += (dy / d) * over * mb;
      }
    }
  }
  return out;
}

const DIRS: Record<string, Point> = {
  ArrowRight: { x: 1, y: 0 }, ArrowLeft: { x: -1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

export function step(from: number, key: string, n: number, homes: readonly Point[] = HOMES) {
  const dir = DIRS[key];
  if (!dir) return -1;
  let best = -1, score = Infinity;
  for (let i = 0; i < n; i++) {
    if (i === from) continue;
    const dx = homes[i].x - homes[from].x, dy = homes[i].y - homes[from].y;
    const d = Math.hypot(dx, dy);
    const cos = (dx * dir.x + dy * dir.y) / d;
    if (cos < 0.45) continue;
    const s = d * (2 - cos);
    if (s < score - 0.01) { score = s; best = i; }
  }
  if (best >= 0) return best;
  const forward = key === "ArrowRight" || key === "ArrowDown";
  return (from + (forward ? 1 : n - 1)) % n;
}
