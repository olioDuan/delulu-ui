"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type DrumPhoto = { name: string; src: string };
export interface DrumGalleryProps {
  /** The pictures around the ring, in order. Any number: fewer than ten repeat, more swap in at the back. */
  photos?: readonly DrumPhoto[];
  /** The photo that faces you first. */
  defaultIndex?: number;
  "aria-label"?: string;
  className?: string;
}

const defaults: readonly DrumPhoto[] = [
  { name: "Meadow", src: "/drum-gallery/meadow.svg" },
  { name: "Heather", src: "/drum-gallery/heather.svg" },
  { name: "Stone", src: "/drum-gallery/stone.svg" },
  { name: "Dune", src: "/drum-gallery/dune.svg" },
  { name: "Lake", src: "/drum-gallery/lake.svg" },
];

const SLOTS = 10;
const STEP = 360 / SLOTS;
const W = 120;
const H = 176;
const RADIUS = 222;
const PERSPECTIVE = 900;
const PITCH = -7;
const SWING = 10;
const SWING_MAX = 10.5;
const SWING_PX = 90;
const BACK_OPACITY = 0.42;
const DIM = 0.45;
const POP_SCALE = 1.2;
const POP_LIFT = 20;
const LEAN_MAX = 190;
const GLIDE_PX = 30;
const GLIDE = 10;
const FOLLOW = 30;
const BOX_W = 400;
const BOX_H = 288;
const CY = 137;
const SCROLLER_H = 268;

const CRUISE = 7.5 / STEP;
const PER_PX = 0.26 / STEP;
const MAX_SPEED = 720 / STEP;
const FRICTION = 1.6;
const EASE = 3;
const TURN = 11;
const POP_IN = 13;
const POP_OUT = 17;
const TILT_W = 12;
const TILT_Z = 0.6;
const SLOP = 4;

const mod = (n: number, m: number) => ((n % m) + m) % m;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const turnOf = (j: number, pos: number) => j + SLOTS * Math.round((pos - j) / SLOTS);
const rad = (deg: number) => (deg * Math.PI) / 180;

const pitchOf = (lean: number) => clamp(PITCH - SWING * Math.tanh(lean / SWING_PX), PITCH - SWING_MAX, PITCH + SWING_MAX);
const leanOf = (pitch: number) => clamp(SWING_PX * Math.atanh(clamp((PITCH - pitch) / SWING, -0.999, 0.999)), -LEAN_MAX, LEAN_MAX);

export const depthOpacity = (angle: number) => BACK_OPACITY + (1 - BACK_OPACITY) * (1 + Math.cos(rad(angle))) / 2;

function photoTransform(angle: number, pitch: number, pop: number) {
  const z = -RADIUS * Math.cos(rad(pitch));
  const own = pop ? ` rotateX(${(-pitch * pop).toFixed(3)}deg) scale(${(1 + (POP_SCALE - 1) * pop).toFixed(4)})` : "";
  return `translateY(${(-POP_LIFT * pop).toFixed(2)}px) perspective(${PERSPECTIVE}px) translateZ(${z.toFixed(2)}px) rotateX(${pitch.toFixed(3)}deg) rotateY(${angle.toFixed(3)}deg) translateZ(${RADIUS}px)${own}`;
}

const ring = "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary";
const describe = (photos: readonly DrumPhoto[], i: number) => `${photos[i].name}, ${i + 1} of ${photos.length}`;

export function DrumGallery({ photos = defaults, defaultIndex = 0, "aria-label": label = "Photos", className }: DrumGalleryProps) {
  const reduced = useReducedMotion();
  const start = mod(Math.round(defaultIndex), Math.max(1, photos.length));
  if (!photos.length) return null;
  const props = { photos, start, label, className };
  return reduced ? <Scroller {...props} /> : <Drum {...props} />;
}

type Inner = { photos: readonly DrumPhoto[]; start: number; label: string; className?: string };

type Drag = {
  id: number;
  trusted: boolean;
  touch: boolean;
  x: number;
  y: number;
  from: number;
  leanFrom: number;
  lastY: number;
  scale: number;
  moved: boolean;
  caught: boolean;
  deferred: boolean;
  samples: { t: number; x: number; y: number }[];
  listeners: AbortController;
};

type Slots = { front: number; turns: number[] };

class DrumEngine {
  pos: number;
  vel = CRUISE;
  dir = 1;
  target: number | null = null;
  lean = 0;
  leanGoal = 0;
  leanVel = 0;
  homing = false;
  pitch = PITCH;
  pitchVel = 0;
  pop = new Float64Array(SLOTS);
  popVel = new Float64Array(SLOTS);
  out: number | null = null;
  hover = false;
  keyboard = false;
  visible = true;
  hidden = false;
  drag: Drag | null = null;
  suppressUntil = 0;
  sayOnSettle = false;
  running = false;
  frame = 0;
  last = 0;
  count: number;
  root: HTMLElement | null = null;
  faces: (HTMLElement | null)[] = [];
  slots: Slots;
  order = "";
  onSlots: (slots: Slots) => void = () => {};
  onSay: (k: number) => void = () => {};

  constructor(initial: number, count: number) {
    this.pos = initial;
    this.count = count;
    this.slots = DrumEngine.slotsAt(initial);
  }

  static slotsAt(pos: number): Slots {
    return { front: Math.round(pos), turns: Array.from({ length: SLOTS }, (_, j) => turnOf(j, pos)) };
  }

  bind(count: number, onSlots: (slots: Slots) => void, onSay: (k: number) => void) {
    this.count = count;
    this.onSlots = onSlots;
    this.onSay = onSay;
    this.paint();
    this.wake();
  }

  cruise() {
    return this.out !== null || this.hover || this.keyboard || this.drag ? 0 : CRUISE * this.dir;
  }

  private still() {
    if (this.drag || this.target !== null || this.vel !== 0 || this.cruise() !== 0) return false;
    if (this.homing || this.leanVel !== 0 || this.lean !== this.leanGoal) return false;
    for (let j = 0; j < SLOTS; j++) if (this.pop[j] !== this.popTarget(j) || this.popVel[j] !== 0) return false;
    return true;
  }

  private popTarget(j: number) {
    return this.out !== null && mod(this.out, SLOTS) === j ? 1 : 0;
  }

  wake() {
    if (this.running || !this.visible || this.hidden || this.still()) return;
    this.running = true;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  halt() {
    cancelAnimationFrame(this.frame);
    this.running = false;
  }

  private tick = (now: number) => {
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.step(dt);
    this.paint();
    if (!this.visible || this.hidden || this.still()) {
      this.running = false;
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  step(dt: number) {
    const held = this.drag && !this.drag.deferred;
    if (this.target !== null && !held) {
      const d = this.pos - this.target;
      const c = this.vel + TURN * d;
      const e = Math.exp(-TURN * dt);
      this.pos = this.target + (d + c * dt) * e;
      this.vel = (this.vel - TURN * c * dt) * e;
      if (Math.abs(this.pos - this.target) < 1e-3 && Math.abs(this.vel) < 1e-2) {
        this.pos = this.target;
        this.vel = 0;
        this.target = null;
        if (this.sayOnSettle) {
          this.sayOnSettle = false;
          this.onSay(Math.round(this.pos));
        }
      }
    } else if (!held) {
      const c = this.cruise();
      const k = Math.abs(this.vel) > CRUISE * 1.02 ? FRICTION : EASE;
      const e = Math.exp(-k * dt);
      this.pos += c * dt + ((this.vel - c) * (1 - e)) / k;
      this.vel = c + (this.vel - c) * e;
      if (c === 0 && Math.abs(this.vel) < 1e-4) this.vel = 0;
      if (c !== 0 && Math.abs(this.vel - c) < 1e-5) this.vel = c;
    }
    this.stepTilt(dt);
    for (let j = 0; j < SLOTS; j++) {
      const goal = this.popTarget(j);
      const w = goal ? POP_IN : POP_OUT;
      const d = this.pop[j] - goal;
      if (d === 0 && this.popVel[j] === 0) continue;
      const c = this.popVel[j] + w * d;
      const e = Math.exp(-w * dt);
      this.pop[j] = goal + (d + c * dt) * e;
      this.popVel[j] = (this.popVel[j] - w * c * dt) * e;
      if (Math.abs(this.pop[j] - goal) < 1e-3 && Math.abs(this.popVel[j]) < 1e-2) {
        this.pop[j] = goal;
        this.popVel[j] = 0;
      }
    }
  }

  private stepTilt(dt: number) {
    if (this.homing) {
      for (let left = dt; left > 1e-6; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        this.pitchVel += (-TILT_W * TILT_W * (this.pitch - PITCH) - 2 * TILT_Z * TILT_W * this.pitchVel) * h;
        this.pitch = clamp(this.pitch + this.pitchVel * h, PITCH - SWING_MAX, PITCH + SWING_MAX);
      }
      if (Math.abs(this.pitch - PITCH) < 2e-3 && Math.abs(this.pitchVel) < 2e-2) {
        this.pitch = PITCH;
        this.pitchVel = 0;
        this.homing = false;
        this.lean = this.leanGoal = 0;
      }
      return;
    }
    if (this.leanVel !== 0 && !this.drag) {
      const e = Math.exp(-GLIDE * dt);
      let goal = this.leanGoal + (this.leanVel * (1 - e)) / GLIDE;
      this.leanVel *= e;
      if (Math.abs(this.leanVel) < 1) {
        goal += this.leanVel / GLIDE;
        this.leanVel = 0;
      }
      if (Math.abs(goal) >= LEAN_MAX) this.leanVel = 0;
      this.leanGoal = clamp(goal, -LEAN_MAX, LEAN_MAX);
    }
    if (this.lean !== this.leanGoal) {
      this.lean = this.leanGoal + (this.lean - this.leanGoal) * Math.exp(-FOLLOW * dt);
      if (Math.abs(this.lean - this.leanGoal) < 0.01) this.lean = this.leanGoal;
    }
    this.pitch = pitchOf(this.lean);
  }

  private holdTilt() {
    if (this.homing) {
      this.homing = false;
      this.lean = leanOf(this.pitch);
    }
    this.pitchVel = 0;
    this.leanVel = 0;
    this.leanGoal = this.lean;
    this.pitch = pitchOf(this.lean);
  }

  paint() {
    const front = Math.round(this.pos);
    const turns = Array.from({ length: SLOTS }, (_, j) => turnOf(j, this.pos));
    if (front !== this.slots.front || turns.some((k, j) => k !== this.slots.turns[j])) {
      this.slots = { front, turns };
      this.onSlots(this.slots);
    }
    let strongest = 0;
    let second = 0;
    for (let j = 0; j < SLOTS; j++) {
      const p = clamp(this.pop[j], 0, 1);
      if (p > strongest) [second, strongest] = [strongest, p];
      else if (p > second) second = p;
    }
    const depth: { j: number; key: number }[] = [];
    for (let j = 0; j < SLOTS; j++) {
      const el = this.faces[j];
      const angle = (turns[j] - this.pos) * STEP;
      const p = clamp(this.pop[j], 0, 1);
      const other = p === strongest ? second : strongest;
      depth.push({ j, key: Math.cos(rad(angle)) + p });
      if (!el) continue;
      el.style.transform = photoTransform(angle, this.pitch, p);
      el.style.opacity = (depthOpacity(angle) * (1 - (1 - DIM) * other)).toFixed(3);
    }
    depth.sort((a, b) => a.key - b.key);
    const order = depth.map(d => d.j).join();
    if (order === this.order) return;
    this.order = order;
    depth.forEach(({ j }, rank) => {
      const el = this.faces[j];
      if (el) el.style.zIndex = String(rank + 1);
    });
  }

  front() {
    return this.target ?? Math.round(this.pos);
  }

  bringOut(k: number) {
    this.out = k;
    this.target = k;
    this.onSay(k);
    this.wake();
  }

  putBack() {
    if (this.out === null) return;
    this.out = null;
    this.hover = false;
    this.keyboard = false;
    this.wake();
  }

  photoClick(j: number) {
    if (performance.now() < this.suppressUntil) return;
    const k = this.slots.turns[j];
    if (this.out === k) this.putBack();
    else this.bringOut(k);
  }

  emptyClick() {
    if (performance.now() < this.suppressUntil) return;
    this.putBack();
  }

  key(key: string) {
    if (this.drag) return false;
    if (key === "Enter" || key === " ") {
      const k = this.front();
      if (this.out === k) this.putBack();
      else {
        this.bringOut(k);
        this.keyboard = true;
      }
      return true;
    }
    if (key === "Escape") {
      if (this.out === null) return false;
      this.putBack();
      return true;
    }
    const now = this.front();
    const near = (i: number) => now + mod(i - mod(now, this.count) + this.count / 2, this.count) - this.count / 2;
    const to = key === "ArrowRight" ? now + 1
      : key === "ArrowLeft" ? now - 1
      : key === "Home" ? Math.round(near(0))
      : key === "End" ? Math.round(near(this.count - 1))
      : null;
    if (to === null) return false;
    this.putBack();
    this.keyboard = true;
    this.target = to;
    this.sayOnSettle = true;
    this.wake();
    return true;
  }

  setHover(on: boolean) {
    if (this.hover === on) return;
    this.hover = on;
    this.wake();
  }

  setKeyboard(on: boolean) {
    if (this.keyboard === on) return;
    this.keyboard = on;
    this.wake();
  }

  setVisible(visible: boolean, hidden: boolean) {
    this.visible = visible;
    this.hidden = hidden;
    if (!visible || hidden) this.halt();
    else this.wake();
  }

  reset() {
    if (this.drag && !this.drag.trusted) this.release(false);
    this.out = null;
    this.target = null;
    this.sayOnSettle = false;
    this.dir = 1;
    if (!this.drag) {
      this.leanVel = 0;
      this.pitchVel = 0;
      this.homing = this.pitch !== PITCH || this.lean !== 0;
      if (!this.homing) this.leanGoal = 0;
    }
    this.wake();
  }

  pointerDown(event: PointerEvent, el: HTMLElement) {
    if (this.drag || (event.pointerType === "mouse" && event.button !== 0)) return;
    const deferred = this.target !== null;
    const caught = !deferred && Math.abs(this.vel) > 2 * CRUISE;
    if (!deferred) this.vel = 0;
    this.holdTilt();
    this.suppressUntil = 0;
    const rect = el.getBoundingClientRect();
    const listeners = new AbortController();
    const d: Drag = {
      id: event.pointerId, trusted: event.isTrusted, touch: event.pointerType === "touch",
      x: event.clientX, y: event.clientY, from: this.pos, leanFrom: this.leanGoal, lastY: event.clientY,
      scale: el.offsetWidth ? rect.width / el.offsetWidth || 1 : 1, moved: false, caught, deferred,
      samples: [{ t: performance.now(), x: event.clientX, y: event.clientY }], listeners,
    };
    this.drag = d;
    this.root = el;
    const ours = (ev: PointerEvent) => ev.pointerId === d.id && ev.isTrusted === d.trusted && (d.trusted || el.contains(ev.target as Node));
    const signal = listeners.signal;
    window.addEventListener("pointermove", ev => {
      if (this.drag !== d || !ours(ev)) return;
      if (d.trusted && ev.buttons === 0) return this.release(false);
      if (!d.moved) {
        const dx = ev.clientX - d.x;
        const dy = ev.clientY - d.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
        if (d.touch && Math.abs(dy) > Math.abs(dx)) return this.release(false);
        d.moved = true;
        if (d.deferred) {
          d.deferred = false;
          this.target = null;
          this.sayOnSettle = false;
          this.vel = 0;
          d.from = this.pos;
          d.x = ev.clientX;
        }
        this.out = null;
        if (d.trusted) {
          try {
            el.setPointerCapture(d.id);
          } catch {
          }
        }
      }
      d.samples.push({ t: performance.now(), x: ev.clientX, y: ev.clientY });
      if (d.samples.length > 12) d.samples.shift();
      this.pos = d.from - ((ev.clientX - d.x) / d.scale) * PER_PX;
      this.leanGoal = clamp(this.leanGoal + (ev.clientY - d.lastY) / d.scale, -LEAN_MAX, LEAN_MAX);
      d.lastY = ev.clientY;
      this.paint();
      this.wake();
    }, { signal });
    window.addEventListener("pointerup", ev => { if (ours(ev)) this.release(true); }, { signal });
    window.addEventListener("pointercancel", ev => { if (ours(ev)) this.release(false); }, { signal });
    this.wake();
    if (!d.trusted) return;
    el.addEventListener("lostpointercapture", ev => { if (ev.pointerId === d.id && ev.target === el) this.release(false); }, { signal });
    window.addEventListener("blur", () => this.release(false), { signal });
    window.addEventListener("keydown", ev => {
      if (ev.key !== "Escape" || !ev.isTrusted) return;
      ev.preventDefault();
      ev.stopPropagation();
      const from = d.from;
      const moved = d.moved;
      this.release(false);
      if (moved) {
        this.target = from;
        this.leanGoal = d.leanFrom;
        this.wake();
      }
    }, { signal, capture: true });
  }

  release(fling: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.listeners.abort();
    if (d.trusted && this.root?.hasPointerCapture?.(d.id)) this.root.releasePointerCapture(d.id);
    if (d.moved || d.caught) this.suppressUntil = performance.now() + 400;
    if (d.moved) {
      let v = 0;
      let vy = 0;
      if (fling && d.samples.length > 1) {
        const last = d.samples[d.samples.length - 1];
        const first = d.samples.find(p => last.t - p.t <= 80) ?? last;
        if (last.t > first.t && performance.now() - last.t < 60) {
          const s = (last.t - first.t) / 1000;
          v = -(((last.x - first.x) / s) / d.scale) * PER_PX;
          v = clamp(v, -MAX_SPEED, MAX_SPEED);
          vy = (last.y - first.y) / s / d.scale;
        }
      }
      this.vel = v;
      this.leanVel = clamp(vy, -GLIDE_PX * GLIDE, GLIDE_PX * GLIDE);
      if (Math.abs(v) > CRUISE / 7.5) this.dir = Math.sign(v);
      this.hover = false;
      this.keyboard = false;
    }
    this.wake();
  }

  dispose() {
    this.halt();
    this.drag?.listeners.abort();
    this.drag = null;
  }
}

function Drum({ photos, start, label, className }: Inner) {
  const count = photos.length;
  const root = useRef<HTMLDivElement>(null);
  const described = useId();
  const [engine] = useState(() => new DrumEngine(start, count));
  const [slots, setSlots] = useState(() => DrumEngine.slotsAt(start));
  const [message, setMessage] = useState("");
  const [initialStyles] = useState(() => Array.from({ length: SLOTS }, (_, j) => {
    const angle = (turnOf(j, start) - start) * STEP;
    return { transform: photoTransform(angle, PITCH, 0), opacity: depthOpacity(angle).toFixed(3), zIndex: Math.round(10 * (1 + Math.cos(rad(angle)))) };
  }));

  useLayoutEffect(() => {
    engine.bind(count, setSlots, k => setMessage(describe(photos, mod(k, count))));
  }, [engine, count, photos]);

  useEffect(() => {
    const el = root.current!;
    const visibility = () => engine.setVisible(engine.visible, document.hidden);
    document.addEventListener("visibilitychange", visibility);
    visibility();
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1];
        engine.setVisible(entry.isIntersecting, document.hidden);
      });
      observer.observe(el);
    }
    const enter = (event: PointerEvent) => { if (event.pointerType !== "touch") engine.setHover(true); };
    const leave = (event: PointerEvent) => { if (event.pointerType !== "touch") engine.setHover(false); };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    try {
      if (el.matches(":hover") && matchMedia("(hover: hover)").matches) engine.setHover(true);
    } catch {
    }
    const touchmove = (event: TouchEvent) => { if (engine.drag?.moved && event.cancelable) event.preventDefault(); };
    el.addEventListener("touchmove", touchmove, { passive: false });
    const reset = () => engine.reset();
    el.addEventListener("reset", reset);
    const outside = (event: PointerEvent) => {
      if (engine.out === null || el.contains(event.target as Node)) return;
      engine.putBack();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("visibilitychange", visibility);
      observer?.disconnect();
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("touchmove", touchmove);
      el.removeEventListener("reset", reset);
    };
  }, [engine]);

  useEffect(() => () => engine.dispose(), [engine]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (engine.key(event.key)) event.preventDefault();
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    let keyboard = false;
    try {
      keyboard = event.currentTarget.matches(":focus-visible");
    } catch {
    }
    if (keyboard) engine.setKeyboard(true);
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) engine.emptyClick();
  }

  const front = mod(slots.front, count);
  return (
    <div ref={root} role="group" aria-roledescription="carousel" aria-label={label} aria-describedby={described}
      tabIndex={0} data-drum-gallery=""
      className={cn("relative shrink-0 cursor-grab touch-pan-y select-none rounded-[24px] active:cursor-grabbing", ring, className)}
      style={{ width: BOX_W, height: BOX_H, WebkitTapHighlightColor: "transparent" }}
      onPointerDown={event => engine.pointerDown(event.nativeEvent, event.currentTarget)} onKeyDown={onKeyDown}
      onFocus={onFocus} onBlur={event => { if (event.target === event.currentTarget) engine.setKeyboard(false); }} onClick={onClick}>
      {Array.from({ length: SLOTS }, (_, j) => {
        const k = slots.turns[j];
        const photo = photos[mod(k, count)];
        const style: CSSProperties = {
          left: (BOX_W - W) / 2, top: CY - H / 2, width: W, height: H,
          backgroundImage: `url(${JSON.stringify(photo.src)})`,
          ...initialStyles[j],
        };
        return (
          <div key={j} ref={el => { engine.faces[j] = el; }} aria-hidden="true"
            className="absolute rounded-[18px] bg-cover bg-center will-change-transform"
            style={style} onClick={() => engine.photoClick(j)} />
        );
      })}
      <span id={described} className="sr-only">{describe(photos, front)}</span>
      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
}

function Scroller({ photos, start, label, className }: Inner) {
  const list = useRef<HTMLDivElement>(null);
  const described = useId();
  const [current, setCurrent] = useState(start);
  const [message, setMessage] = useState("");
  const settle = useRef(0);
  const currentRef = useRef(start);

  const centerOf = (i: number) => {
    const el = list.current;
    const item = el?.children[i] as HTMLElement | undefined;
    return el && item ? item.offsetLeft + item.offsetWidth / 2 - el.clientWidth / 2 : 0;
  };
  const choose = (i: number) => {
    if (i === currentRef.current) return;
    currentRef.current = i;
    setCurrent(i);
    setMessage(describe(photos, i));
  };
  const go = (i: number) => {
    const next = Math.max(0, Math.min(photos.length - 1, i));
    list.current?.scrollTo?.({ left: centerOf(next), behavior: "auto" });
    choose(next);
  };

  useLayoutEffect(() => {
    if (list.current) list.current.scrollLeft = centerOf(start);
  }, []);
  useEffect(() => () => window.clearTimeout(settle.current), []);

  function onScroll() {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = list.current;
      if (!el) return;
      let best = currentRef.current;
      let gap = Infinity;
      for (let i = 0; i < photos.length; i++) {
        const d = Math.abs(centerOf(i) - el.scrollLeft);
        if (d < gap) [gap, best] = [d, i];
      }
      choose(best);
    }, 120);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const to = event.key === "ArrowRight" ? current + 1
      : event.key === "ArrowLeft" ? current - 1
      : event.key === "Home" ? 0
      : event.key === "End" ? photos.length - 1
      : null;
    if (to === null) return;
    event.preventDefault();
    go(to);
  }

  const pad = (BOX_W - W) / 2;
  return (
    <div role="group" aria-roledescription="carousel" aria-label={label} aria-describedby={described} tabIndex={0} data-drum-gallery="" data-reduced=""
      className={cn("relative shrink-0 rounded-[24px]", ring, className)} style={{ width: BOX_W, height: SCROLLER_H }} onKeyDown={onKeyDown}>
      <div ref={list} onScroll={onScroll}
        className="scrollbar-none flex h-full snap-x snap-mandatory items-center gap-2 overflow-x-auto overscroll-x-contain"
        style={{ paddingInline: pad, scrollPaddingInline: pad }}>
        {photos.map((photo, i) => (
          <div key={i} aria-hidden="true" onClick={() => go(i)}
            className="shrink-0 snap-center rounded-[18px] bg-cover bg-center"
            style={{ width: W, height: H, backgroundImage: `url(${JSON.stringify(photo.src)})` }} />
        ))}
      </div>
      <span id={described} className="sr-only">{describe(photos, current)}</span>
      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
}
