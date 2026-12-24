export const STEP = (24 * Math.PI) / 180;
export const RADIUS = 118.3;
export const PITCH = RADIUS * STEP;
const FADE_FROM = (60 * Math.PI) / 180;
const HIDE = (70 * Math.PI) / 180;

export interface RowLook {
  y: number;
  scale: number;
  opacity: number;
}

export function rowLook(d: number): RowLook {
  const angle = d * STEP;
  if (Math.abs(angle) >= HIDE) return { y: Math.sign(angle) * RADIUS, scale: 0.2, opacity: 0 };
  const cos = Math.cos(angle);
  const edge = Math.min(1, (HIDE - Math.abs(angle)) / (HIDE - FADE_FROM));
  return { y: RADIUS * Math.sin(angle), scale: cos, opacity: cos ** 3 * edge };
}

export const rowTransform = (look: RowLook) => `translate(0px, ${look.y.toFixed(2)}px) scale(${look.scale.toFixed(4)})`;

export function rowOffset(i: number, pos: number, count: number, loop: boolean) {
  const d = i - pos;
  return loop ? ((((d + count / 2) % count) + count) % count) - count / 2 : d;
}

const THROW = 0.3;
const GLIDE_MIN = 0.1;
const GLIDE_MAX = 0.55;
const OMEGA = 19;
const RUBBER = 0.32;
const MAX_SPEED = 40;

type Mode = "idle" | "drag" | "glide" | "spring";

export class Wheel {
  pos: number;
  vel = 0;
  target: number;
  mode: Mode = "idle";
  private glideFrom = 0;
  private glideTau = 0;
  private glideT = 0;

  readonly count: number;
  readonly loop: boolean;

  constructor(
    count: number,
    loop: boolean,
    value: number,
  ) {
    this.count = count;
    this.loop = loop;
    this.pos = value;
    this.target = value;
  }

  get index() {
    return this.wrap(Math.round(this.pos));
  }

  get settlingIndex() {
    return this.wrap(this.mode === "drag" ? Math.round(this.pos) : this.target);
  }

  get moving() {
    return this.mode !== "idle";
  }

  wrap(n: number) {
    return this.loop ? ((n % this.count) + this.count) % this.count : Math.min(this.count - 1, Math.max(0, n));
  }

  grab() {
    this.mode = "drag";
    this.vel = 0;
    return this.pos;
  }

  drag(raw: number) {
    const max = this.count - 1;
    if (this.loop || (raw >= 0 && raw <= max)) this.pos = raw;
    else if (raw < 0) this.pos = raw * RUBBER;
    else this.pos = max + (raw - max) * RUBBER;
  }

  release(velocity: number) {
    const v = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, velocity));
    this.vel = v;
    let target = Math.round(this.pos + v * THROW);
    if (!this.loop) target = Math.min(this.count - 1, Math.max(0, target));
    this.target = target;
    const distance = target - this.pos;
    const inRange = this.loop || (this.pos >= 0 && this.pos <= this.count - 1);
    if (inRange && Math.abs(v) > 0.6 && Math.sign(distance) === Math.sign(v)) {
      const tau = distance / v;
      if (tau >= GLIDE_MIN && tau <= GLIDE_MAX) {
        this.mode = "glide";
        this.glideFrom = this.pos;
        this.glideTau = tau;
        this.glideT = 0;
        return;
      }
    }
    this.mode = "spring";
  }

  step(rows: number) {
    const base = this.mode === "idle" || this.mode === "drag" ? Math.round(this.pos) : this.target;
    let target = base + rows;
    if (!this.loop) target = Math.min(this.count - 1, Math.max(0, target));
    this.target = target;
    this.mode = "spring";
  }

  seek(index: number) {
    const here = this.mode === "idle" || this.mode === "drag" ? Math.round(this.pos) : this.target;
    const delta = this.loop ? rowOffset(index, here, this.count, true) : index - here;
    this.step(Math.round(delta));
  }

  set(index: number) {
    this.pos = index;
    this.target = index;
    this.vel = 0;
    this.mode = "idle";
  }

  frame(dt: number) {
    if (this.mode === "glide") {
      this.glideT += dt;
      const distance = this.target - this.glideFrom;
      const k = Math.exp(-this.glideT / this.glideTau);
      this.pos = this.target - distance * k;
      this.vel = (distance / this.glideTau) * k;
      if (Math.abs(this.target - this.pos) < 0.35) this.mode = "spring";
    } else if (this.mode === "spring") {
      const d = this.pos - this.target;
      const decay = Math.exp(-OMEGA * dt);
      const carry = this.vel + OMEGA * d;
      this.pos = this.target + (d + carry * dt) * decay;
      this.vel = (this.vel - OMEGA * carry * dt) * decay;
      if (Math.abs(this.pos - this.target) < 0.002 && Math.abs(this.vel) < 0.02) this.settle();
    }
    return this.moving;
  }

  private settle() {
    const landed = this.loop ? this.wrap(this.target) : this.target;
    this.pos = landed;
    this.target = landed;
    this.vel = 0;
    this.mode = "idle";
  }
}

export function releaseVelocity(samples: readonly { t: number; raw: number }[], now: number) {
  const last = samples[samples.length - 1];
  if (!last || now - last.t > 60) return 0;
  let first = last;
  for (let i = samples.length - 1; i >= 0 && last.t - samples[i].t <= 90; i--) first = samples[i];
  const dt = (last.t - first.t) / 1000;
  return dt > 0.008 ? (last.raw - first.raw) / dt : 0;
}
