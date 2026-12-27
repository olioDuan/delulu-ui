export const OMEGA = 12;
const K = OMEGA * OMEGA;
const DAMP = 2 * 0.11 * OMEGA;
const DAMP_HELD = 2 * 0.75 * OMEGA;
export const MAX_ANGLE = (27 * Math.PI) / 180;
const PUSH = 6;
const PUSH_TIME = 0.05;
const PUSH_CAP = 3;

const CLAPPER_K = K * 0.9;
const CLAPPER_DAMP = 2 * 0.35 * Math.sqrt(CLAPPER_K);
export const CLAPPER_REACH = 0.3;

export interface Swing {
  /** Bell angle, radians, positive is clockwise. */
  angle: number;
  speed: number;
  /** Clapper angle from the vertical. */
  clapper: number;
  clapperSpeed: number;
  /** Speed still to be added by pushes in progress (a magnitude). */
  pending: number;
}

export const restingSwing = (): Swing => ({ angle: 0, speed: 0, clapper: 0, clapperSpeed: 0, pending: 0 });

export const amplitude = (s: Swing) => Math.hypot(s.angle, s.speed / OMEGA);

export function push(s: Swing, strength = 1) {
  s.pending = Math.min(PUSH * PUSH_CAP, s.pending + PUSH * strength);
}

const travel = (s: Swing) =>
  Math.abs(s.speed) > 0.3 ? Math.sign(s.speed) : Math.abs(s.angle) > 0.01 ? -Math.sign(s.angle) : 1;

const STEP = 1 / 240;

export function stepSwing(s: Swing, dt: number, held: boolean) {
  const damp = held ? DAMP_HELD : DAMP;
  for (let left = dt; left > 1e-9; left -= STEP) {
    const h = Math.min(STEP, left);
    if (s.pending > 0) {
      const share = Math.min(s.pending, (PUSH * h) / PUSH_TIME);
      s.pending -= share;
      if (s.pending < 1e-4) s.pending = 0;
      const headroom = Math.max(0, 1 - amplitude(s) / MAX_ANGLE);
      s.speed += travel(s) * share * headroom;
    }
    s.speed += (-K * s.angle - damp * s.speed) * h;
    s.angle += s.speed * h;
    s.clapperSpeed += (-CLAPPER_K * (s.clapper - s.angle) - CLAPPER_DAMP * s.clapperSpeed) * h;
    s.clapper += s.clapperSpeed * h;
  }
}

export function clapperAngle(s: Swing) {
  return s.angle + CLAPPER_REACH * Math.tanh((s.clapper - s.angle) / CLAPPER_REACH);
}

export const swingResting = (s: Swing) =>
  s.pending === 0 &&
  Math.abs(s.angle) < 4e-4 &&
  Math.abs(s.speed) < 4e-3 &&
  Math.abs(s.clapper - s.angle) < 4e-4 &&
  Math.abs(s.clapperSpeed) < 4e-3;

export function settleSwing(s: Swing) {
  s.angle = s.speed = s.clapper = s.clapperSpeed = s.pending = 0;
}

export interface Spring {
  value: number;
  speed: number;
  target: number;
}

export function stepSpring(sp: Spring, dt: number, k: number, zeta: number) {
  const c = 2 * zeta * Math.sqrt(k);
  for (let left = dt; left > 1e-9; left -= STEP) {
    const h = Math.min(STEP, left);
    sp.speed += (-k * (sp.value - sp.target) - c * sp.speed) * h;
    sp.value += sp.speed * h;
  }
}

export function stepLinear(sp: Spring, dt: number, duration: number) {
  const d = sp.target - sp.value;
  const move = dt / duration;
  sp.value = Math.abs(d) <= move ? sp.target : sp.value + Math.sign(d) * move;
  sp.speed = 0;
}

export function springResting(sp: Spring, eps = 1e-3) {
  if (Math.abs(sp.value - sp.target) < eps && Math.abs(sp.speed) < eps * 10) {
    sp.value = sp.target;
    sp.speed = 0;
    return true;
  }
  return false;
}

export const badgeLabel = (count: number) => (count > 99 ? "99+" : String(Math.max(0, count)));
