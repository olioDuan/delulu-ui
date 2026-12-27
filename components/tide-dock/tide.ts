export const BASE = 39.6;
export const GAP = 8.1;
export const PITCH = BASE + GAP;
export const RADIUS = 0.3;
export const ICON = 0.44;

export interface Swell {
  amp: number;
  /** In item units: 1 is one resting pitch. */
  sigma: number;
}
export const WAVE: Swell = { amp: 70.2 / BASE - 1, sigma: 0.922 };
export const OPEN: Swell = { amp: 63 / BASE - 1, sigma: 0.418 };

export const LABEL = 17;
export const BUBBLE_H = 32;
export const BUBBLE_GAP = 5.4;
export const BUBBLE_PAD = 14;
export const DOT = 4.5;
export const DOT_GAP = 7.2;

export const BASELINE = Math.ceil(BASE * (1 + WAVE.amp) + BUBBLE_GAP + BUBBLE_H);
export const BOX_H = Math.ceil(BASELINE + DOT_GAP + DOT);

export interface Tide {
  /** Continuous item index under the wave's crest. */
  waveU: number;
  /** 0 at rest, 1 while the pointer is over the dock. */
  wave: number;
  /** Continuous item index of the opened swell. */
  openU: number;
  /** 0 when nothing is open, 1 when an item is open. */
  open: number;
}

const bump = (d: number, { amp, sigma }: Swell) => amp * Math.exp(-(d * d) / (2 * sigma * sigma));

export function scalesFor(n: number, t: Tide): number[] {
  return Array.from({ length: n }, (_, i) =>
    1 + Math.max(t.wave * bump(i - t.waveU, WAVE), t.open * (1 - t.wave) * bump(i - t.openU, OPEN)));
}

export function layout(scales: number[]) {
  const width = scales.reduce((sum, s) => sum + s * BASE, 0) + GAP * Math.max(0, scales.length - 1);
  const x: number[] = [];
  let left = -width / 2;
  for (const s of scales) {
    x.push(left + (s * BASE) / 2);
    left += s * BASE + GAP;
  }
  return { x, width };
}

export function xAt(u: number, x: number[]): number {
  const n = x.length;
  if (n === 0) return 0;
  if (n === 1 || u <= 0) return x[0] + Math.min(0, u) * PITCH;
  if (u >= n - 1) return x[n - 1] + (u - (n - 1)) * PITCH;
  const i = Math.floor(u);
  return x[i] + (x[i + 1] - x[i]) * (u - i);
}

function crestX(u: number, n: number, t: Tide) {
  return xAt(u, layout(scalesFor(n, { ...t, waveU: u })).x);
}

export function solveU(px: number, n: number, t: Tide): number {
  let lo = -2;
  let hi = n + 1;
  if (px <= crestX(lo, n, t)) return lo;
  if (px >= crestX(hi, n, t)) return hi;
  for (let k = 0; k < 28; k++) {
    const mid = (lo + hi) / 2;
    if (crestX(mid, n, t) < px) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function maxWidth(n: number): number {
  let widest = 0;
  for (let u = -1; u <= n; u += 0.02) {
    widest = Math.max(widest, layout(scalesFor(n, { waveU: u, wave: 1, openU: 0, open: 0 })).width);
  }
  return widest;
}

export const clampIndex = (u: number, n: number) => Math.min(n - 1, Math.max(0, Math.round(u)));
