import { BASE, HOMES, LIFT_HELD, LIFT_SET, layout, pull, strongest, type Placement, type Point } from "./field";

const MICRO = [460, 24] as const;
const PRESS = [900, 60] as const;

type Spring = { x: number; v: number; to: number; k: readonly [number, number] };
const spring = (x: number, k: readonly [number, number] = MICRO): Spring => ({ x, v: 0, to: x, k });

export const oneHot = (n: number, index: number) => Array.from({ length: n }, (_, i) => Number(i === index));

export const DRAWN = BASE * (1 + LIFT_SET);

export const placementTransform = (p: Placement, i: number) =>
  `translate(${(p.x - HOMES[i].x).toFixed(2)}px, ${(p.y - HOMES[i].y).toFixed(2)}px) scale(${((p.scale * BASE) / DRAWN).toFixed(4)})`;

type Grab = {
  id: number;
  trusted: boolean;
  index: number;
  start: Point;
  moved: boolean;
  last: number[];
  vel: number[];
  at: number;
};

export class MagnetField {
  readonly n: number;
  reduced = false;
  buttons: (HTMLElement | null)[] = [];
  inks: (HTMLElement | null)[] = [];
  private w: Spring[];
  private lift = spring(LIFT_SET);
  private lean = spring(0);
  private hold = spring(0, PRESS);
  private pointer: Point;
  private drag: number[];
  private grab: Grab | null = null;
  private frame = 0;

  constructor(n: number, selected: number) {
    this.n = n;
    this.w = oneHot(n, selected).map(x => spring(x));
    this.pointer = HOMES[Math.max(0, selected)];
    this.drag = new Array(n).fill(0);
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    if (reduced) this.wake();
  }

  get held() {
    return this.grab;
  }

  private springs() {
    return [...this.w, this.lift, this.lean, this.hold];
  }

  weights() {
    const h = this.hold.x;
    return this.w.map((w, i) => w.x * (1 - h) + this.drag[i] * h);
  }

  placements() {
    return layout(this.weights(), this.lift.x, this.lean.x, this.pointer);
  }

  paint() {
    this.placements().forEach((p, i) => {
      const button = this.buttons[i];
      if (button) {
        button.style.transform = placementTransform(p, i);
        button.style.zIndex = String(Math.round(p.scale * 10));
      }
      const ink = this.inks[i];
      if (ink) ink.style.opacity = p.ink.toFixed(3);
    });
  }

  private tick(prev: number) {
    this.frame = requestAnimationFrame(now => {
      const all = this.springs();
      let dt = Math.min(1 / 30, Math.max(0, (now - prev) / 1000));
      while (dt > 1e-6) {
        const h = Math.min(dt, 1 / 240);
        for (const sp of all) {
          sp.v += (-sp.k[0] * (sp.x - sp.to) - sp.k[1] * sp.v) * h;
          sp.x += sp.v * h;
        }
        dt -= h;
      }
      let busy = !!this.grab;
      for (const sp of all) {
        if (Math.abs(sp.x - sp.to) < 1e-4 && Math.abs(sp.v) < 1e-3) {
          sp.x = sp.to;
          sp.v = 0;
        } else busy = true;
      }
      this.paint();
      if (busy) this.tick(now);
      else {
        this.frame = 0;
        this.composite(false);
      }
    });
  }

  private composite(on: boolean) {
    for (const button of this.buttons) if (button) button.style.willChange = on ? "transform" : "";
  }

  wake() {
    if (this.reduced || typeof requestAnimationFrame === "undefined") {
      for (const sp of this.springs()) {
        sp.x = sp.to;
        sp.v = 0;
      }
      this.paint();
      return;
    }
    if (!this.frame) {
      this.composite(true);
      this.tick(performance.now());
    }
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.composite(false);
  }

  select(index: number) {
    this.w.forEach((sp, i) => {
      sp.to = Number(i === index);
      sp.k = MICRO;
    });
    this.lift.to = LIFT_SET;
    this.lift.k = MICRO;
    this.wake();
  }

  press(index: number, p: Point, id: number, trusted: boolean) {
    this.pointer = p;
    this.drag = oneHot(this.n, index);
    this.grab = {
      id, trusted, index, start: p, moved: false,
      last: this.drag, vel: new Array(this.n).fill(0), at: performance.now(),
    };
    this.hold.to = 1;
    this.lift.to = LIFT_HELD;
    this.lift.k = PRESS;
    this.lean.to = this.reduced ? 0 : 1;
    this.lean.k = PRESS;
    this.wake();
  }

  owns(id: number, trusted: boolean) {
    const g = this.grab;
    return !!g && g.id === id && g.trusted === trusted;
  }

  move(p: Point) {
    const g = this.grab;
    if (!g) return;
    if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 3) return;
    g.moved = true;
    this.pointer = p;
    const w = pull(p, HOMES.slice(0, this.n));
    this.drag = this.reduced ? oneHot(this.n, strongest(w, 0.01)) : w;
    const now = performance.now();
    const dt = Math.max(8, now - g.at) / 1000;
    g.vel = this.drag.map((v, i) => (v - g.last[i]) / dt);
    g.last = this.drag;
    g.at = now;
    if (this.reduced) this.paint();
  }

  release(fallback: number, cancelled = false) {
    const g = this.grab;
    if (!g) return fallback;
    const pick = cancelled ? fallback : g.moved ? strongest(this.drag) : g.index;
    const index = pick < 0 ? fallback : pick;
    const current = this.weights();
    const fresh = performance.now() - g.at < 60;
    this.w.forEach((sp, i) => {
      sp.x = current[i];
      sp.v = fresh ? g.vel[i] * this.hold.x : 0;
      sp.to = Number(i === index);
      sp.k = MICRO;
    });
    this.hold.x = 0;
    this.hold.v = 0;
    this.hold.to = 0;
    this.lift.to = LIFT_SET;
    this.lift.k = MICRO;
    this.lean.to = 0;
    this.lean.k = MICRO;
    this.grab = null;
    this.wake();
    return index;
  }
}
