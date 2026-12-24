"use client";

import { Check } from "lucide-react";
import {
  type FocusEvent as ReactFocusEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_EXIT, T_ENTER, T_EXIT, T_MICRO, bezier, easeMicro } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ChoreItem {
  id: string;
  label: string;
  done?: boolean;
}

export const DEFAULT_CHORES: readonly ChoreItem[] = [
  { id: "bank", label: "Call the bank" },
  { id: "laundry", label: "Laundry" },
  { id: "plants", label: "Water the plants" },
];

const H = 52;
const GAP = 4;
const STEP = H + GAP;
const PAD = 40;
const INSET = 8;
const DRIFT = 2;
const PILE_GAP = 12;
const HEADROOM = 76;
const DROP = 64;
const REST_OFFSET = 24;

const GRAVITY = 3400;
const PULL_TILT = 12;
const LEAN_DEG = -6;
const LEAN_X = -16;
const LEAN_Y = 20;
const LEAN_STACK = STEP * Math.sin((Math.abs(LEAN_DEG) * Math.PI) / 180);
const CLEAR = 104;
const HOVER_X = 8;
const SQUASH_T = 0.26;
const SINK = 3;
const SINK_T = 0.32;
const SLOP = 8;
const TAP_MS = 200;
const TAP_SLIP = 16;
const FLICK = 0.45;
const RELEASE_GO = 0.45;
const ADD = 28;
const ADD_GAP = 14;
const ADD_HIT = 44;
const easeExit = bezier(EASE_EXIT);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const estimate = (label: string) => Math.round(label.length * 7.9) + PAD * 2;

export interface ChoreSlot {
  /** Center x and top y, in the moving layer's coordinates. */
  x: number;
  y: number;
  column: "tower" | "pile";
  level: number;
}

export interface ChoreLayout {
  width: number;
  height: number;
  slots: Record<string, ChoreSlot>;
  /** Where the moving layer sits, so the open tower or the whole scene reads centered. */
  shift: number;
}

export function choreLayout(items: readonly ChoreItem[], widths: Readonly<Record<string, number>>): ChoreLayout {
  const w = (item: ChoreItem) => widths[item.id] ?? estimate(item.label);
  const levels = Math.max(3, items.length);
  const maxW = items.length ? Math.max(...items.map(w)) : 140;
  const c0 = maxW / 2 + DRIFT * (levels - 1);
  const pileLeft = c0 + maxW / 2 + PILE_GAP;
  const width = Math.ceil(pileLeft + maxW - 2 * INSET);
  const height = HEADROOM + levels * STEP - GAP;
  const floor = height - H;
  const slots: Record<string, ChoreSlot> = {};
  let t = 0;
  let p = 0;
  for (const item of items) {
    if (item.done) {
      slots[item.id] = { x: pileLeft - INSET + w(item) / 2, y: floor - STEP * p, column: "pile", level: p };
      p++;
    } else {
      slots[item.id] = { x: c0 - DRIFT * t, y: floor - STEP * t, column: "tower", level: t };
      t++;
    }
  }
  const shift = p === 0
    ? width / 2 - REST_OFFSET - c0
    : t === 0
      ? width / 2 - (pileLeft + (maxW - 2 * INSET) / 2)
      : 0;
  return { width, height, slots, shift };
}

interface Spring {
  x: number;
  v: number;
  to: number;
}
type Params = readonly [stiffness: number, damping: number];
const S_PATH_OUT: Params = [190, 27];
const S_PATH_BACK: Params = [170, 26];
const S_X: Params = [260, 30];
const S_RISE: Params = [300, 32];
const S_ROT: Params = [420, 34];
const S_HOVER: Params = [520, 34];
const S_WOBBLE: Params = [240, 8];
const S_SHIFT: Params = [150, 24];
const spring = (x: number): Spring => ({ x, v: 0, to: x });
function stepSpring(s: Spring, [k, c]: Params, dt: number) {
  s.v += (-k * (s.x - s.to) - c * s.v) * dt;
  s.x += s.v * dt;
}
const settled = (s: Spring, eps = 0.02) => Math.abs(s.v) < eps * 10 && Math.abs(s.x - s.to) < eps;
const snap = (s: Spring) => {
  s.x = s.to;
  s.v = 0;
};

interface Path {
  op: "out" | "back";
  x0: number;
  y0: number;
  r0: number;
  x1: number;
  y1: number;
  p: Spring;
  dragging: boolean;
  shift0: number;
}

interface Body {
  id: string;
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  vr: number;
  hover: Spring;
  wobble: Spring;
  mode: "slot" | "path" | "held";
  path?: Path;
  held?: { by: string; k: number; x: number; y: number };
  ink: number;
  checkAt: number;
  opacity: number;
  squashAt: number;
  squashAmp: number;
  dropping: boolean;
  column: "tower" | "pile";
  airborne: boolean;
}

interface Els {
  root: HTMLElement;
  body: HTMLElement;
  lift: HTMLElement;
  plain: HTMLElement;
  ink: HTMLElement;
  shapes: HTMLElement[];
  content: HTMLElement;
  label: HTMLElement;
  done: HTMLElement;
  check: HTMLElement;
}

interface Sync {
  items: readonly ChoreItem[];
  layout: ChoreLayout;
  widths: Readonly<Record<string, number>>;
  reduced: boolean;
  hovered: string | null;
  addable?: boolean;
}

interface Plus {
  x: Spring;
  y: Spring;
  opacity: number;
  grow: number;
  phase: "idle" | "shrinking" | "waiting" | "growing";
  t: number;
  queue: number;
  waitFor: string | null;
  away: boolean;
  placed: boolean;
}

export class ChoreEngine {
  bodies = new Map<string, Body>();
  private els = new Map<string, Els>();
  private layer: HTMLElement | null = null;
  private state: Sync = { items: [], layout: { width: 0, height: 0, slots: {}, shift: 0 }, widths: {}, reduced: false, hovered: null };
  private shift = spring(0);
  private sinkAt = -1;
  private time = 0;
  private raf: number | undefined;
  private last = 0;
  private synced = false;
  private written = new WeakMap<HTMLElement, Partial<Record<string, string>>>();
  private plusEl: { root: HTMLElement; grow: HTMLElement } | null = null;
  plus: Plus = {
    x: spring(0), y: spring(0), opacity: 1, grow: 1, phase: "idle", t: 1, queue: 0, waitFor: null, away: false, placed: false,
  };
  private onEmpty?: () => void;

  setOnEmpty(fn: () => void) {
    this.onEmpty = fn;
  }

  attachPlus(el: HTMLElement | null) {
    this.plusEl = el ? { root: el, grow: el.querySelector<HTMLElement>("[data-part=grow]")! } : null;
    if (el && this.synced) this.paint();
  }

  add() {
    const pl = this.plus;
    if (!this.state.addable) return;
    if (pl.phase === "idle" || pl.phase === "growing") {
      pl.grow = Math.min(1, pl.grow);
      pl.phase = "shrinking";
    } else pl.queue++;
    this.kick();
  }

  expect(id: string | null) {
    const pl = this.plus;
    pl.waitFor = id;
    if (!id) this.regrow();
    this.kick();
  }

  private regrow() {
    const pl = this.plus;
    pl.queue = 0;
    pl.waitFor = null;
    pl.phase = "growing";
    pl.t = 0;
    pl.placed = false;
  }

  private anchor() {
    const { items, layout } = this.state;
    let best: Body | undefined;
    let bestLevel = -1;
    for (const item of items) {
      const slot = layout.slots[item.id];
      const b = this.bodies.get(item.id);
      if (!slot || !b || slot.column !== "tower" || b.mode === "path" || b.dropping) continue;
      if (slot.level > bestLevel) {
        best = b;
        bestLevel = slot.level;
      }
    }
    if (best) return { x: best.x, y: best.y };
    const all = items.map(i => this.width(i.id));
    const maxW = all.length ? Math.max(...all) : 140;
    return { x: maxW / 2 + DRIFT * (Math.max(3, items.length) - 1), y: layout.height };
  }

  private calm() {
    for (const b of this.bodies.values()) if (b.mode !== "slot" || b.airborne || b.dropping) return false;
    return true;
  }

  attach(id: string, el: HTMLElement | null) {
    if (!el) {
      this.els.delete(id);
      return;
    }
    const q = (name: string) => el.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    this.els.set(id, {
      root: el, body: q("body"), lift: q("lift"), plain: q("plain"), ink: q("ink"),
      shapes: [...el.querySelectorAll<HTMLElement>("[data-part=shape]")],
      content: q("content"), label: q("label"), done: q("done"), check: q("check"),
    });
  }

  attachLayer(el: HTMLElement | null) {
    this.layer = el;
  }

  private slot(id: string) {
    return this.state.layout.slots[id];
  }

  private width(id: string) {
    const item = this.state.items.find(i => i.id === id);
    return this.state.widths[id] ?? (item ? estimate(item.label) : 140);
  }

  sync(next: Sync) {
    const prev = this.state;
    this.state = next;
    const dy = this.synced ? next.layout.height - prev.layout.height : 0;
    if (dy) {
      for (const b of this.bodies.values()) {
        b.y += dy;
        if (b.path) {
          b.path.y0 += dy;
          b.path.y1 += dy;
        }
        if (b.held) b.held.y += dy;
      }
      this.plus.y.x += dy;
      this.plus.y.to += dy;
    }
    const seen = new Set<string>();
    for (const item of next.items) {
      seen.add(item.id);
      const slot = next.layout.slots[item.id];
      let b = this.bodies.get(item.id);
      if (!b) {
        const fresh = this.synced && !next.reduced;
        b = {
          id: item.id, x: slot.x, y: fresh ? slot.y - DROP : slot.y, r: 0, vx: 0, vy: 0, vr: 0,
          hover: spring(0), wobble: spring(0), mode: "slot",
          ink: item.done ? 1 : 0, checkAt: -10, opacity: this.synced ? 0 : 1,
          squashAt: -10, squashAmp: 0, dropping: fresh && slot.column === "tower", column: slot.column, airborne: fresh,
        };
        this.bodies.set(item.id, b);
      }
      if (next.reduced && b.column !== slot.column) b.opacity = 0;
      b.column = slot.column;
    }
    for (const id of [...this.bodies.keys()]) if (!seen.has(id)) this.bodies.delete(id);
    if (!this.synced) {
      this.shift = spring(next.layout.shift);
      this.synced = true;
      const at = this.anchor();
      this.plus.x = spring(at.x);
      this.plus.y = spring(at.y);
      this.plus.placed = true;
      this.plus.opacity = next.addable ? 1 : 0;
      if (this.plusEl) this.paint();
    }
    if (!next.addable && this.plus.phase !== "idle") {
      this.plus.phase = "idle";
      this.plus.queue = 0;
      this.plus.waitFor = null;
    }
    this.shift.to = next.layout.shift;
    if (next.hovered !== prev.hovered && next.hovered && !next.reduced) {
      const slot = next.layout.slots[next.hovered];
      if (slot?.column === "tower") {
        for (const item of next.items) {
          const s = next.layout.slots[item.id];
          if (s.column === "tower" && s.level > slot.level) this.bodies.get(item.id)!.wobble.v += 16 / (s.level - slot.level);
        }
      }
    }
    this.kick();
    if (dy) this.paint();
  }

  private above(id: string) {
    const slot = this.slot(id);
    if (!slot || slot.column !== "tower") return [];
    return this.state.items
      .filter(i => this.slot(i.id)?.column === "tower" && this.slot(i.id).level > slot.level)
      .map(i => this.bodies.get(i.id)!)
      .filter(b => b.mode === "slot" && !b.airborne);
  }

  private releaseHeldBy(id: string) {
    for (const b of this.bodies.values()) {
      if (b.mode === "held" && b.held?.by === id) {
        b.mode = "slot";
        b.held = undefined;
        b.vx = b.vy = b.vr = 0;
      }
    }
  }

  private pose(b: Body) {
    return { x: b.x + (b.mode === "slot" ? b.hover.x : 0), y: b.y, r: b.r };
  }

  beginOut(id: string, dragging = false) {
    const b = this.bodies.get(id);
    const slot = this.slot(id);
    if (!b || !slot) return 0;
    this.releaseHeldBy(id);
    const at = this.pose(b);
    snap(b.hover);
    b.hover.to = 0;
    const above = this.above(id);
    above.forEach((o, i) => {
      o.mode = "held";
      o.held = { by: id, k: i + 1, x: o.x, y: o.y };
    });
    const pile = this.state.items.filter(i => i.done && i.id !== id).length;
    const end = this.pileSlot(id, pile);
    b.mode = "path";
    b.dropping = false;
    b.path = {
      op: "out", x0: at.x, y0: at.y, r0: at.r, x1: end.x, y1: end.y,
      p: { x: 0, v: 0, to: dragging ? 0 : 1 }, dragging, shift0: this.shift.x,
    };
    this.kick();
    return Math.max(1, end.x - at.x);
  }

  beginBack(id: string) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.releaseHeldBy(id);
    const at = this.pose(b);
    const tower = this.state.items.filter(i => !i.done && i.id !== id).length;
    const end = this.towerSlot(tower);
    b.mode = "path";
    b.path = {
      op: "back", x0: at.x, y0: at.y, r0: at.r, x1: end.x, y1: end.y - DROP,
      p: { x: 0, v: 0, to: 1 }, dragging: false, shift0: this.shift.x,
    };
    this.kick();
  }

  private towerSlot(level: number) {
    const { layout } = this.state;
    const any = Object.values(layout.slots).find(s => s.column === "tower");
    const floor = layout.height - H;
    const c0 = any ? any.x + DRIFT * any.level : layout.width / 2;
    return { x: c0 - DRIFT * level, y: floor - STEP * level };
  }

  private pileSlot(id: string, level: number) {
    const { items, layout, widths } = this.state;
    const all = items.map(i => widths[i.id] ?? estimate(i.label));
    const maxW = all.length ? Math.max(...all) : 140;
    const levels = Math.max(3, items.length);
    const c0 = maxW / 2 + DRIFT * (levels - 1);
    const pileLeft = c0 + maxW / 2 + PILE_GAP;
    return { x: pileLeft - INSET + this.width(id) / 2, y: layout.height - H - STEP * level };
  }

  flight(id: string) {
    const b = this.bodies.get(id);
    if (!b || b.mode !== "path" || !b.path || b.path.dragging) return null;
    return { op: b.path.op, forward: b.path.p.to === 1 };
  }

  steer(id: string, forward: boolean) {
    const b = this.bodies.get(id);
    if (!b?.path) return;
    b.path.p.to = forward ? 1 : 0;
    this.kick();
  }

  drag(id: string, dx: number) {
    const b = this.bodies.get(id);
    const path = b?.path;
    if (!b || !path || !path.dragging) return 0;
    const len = path.x1 - path.x0 || 1;
    const raw = (dx - (this.shift.x - path.shift0)) / len;
    const p = raw < 0 ? raw * 0.25 : raw > 1 ? 1 + (raw - 1) * 0.3 : raw;
    path.p.x = p;
    path.p.v = 0;
    path.p.to = p;
    this.tick(0);
    this.paint();
    this.kick();
    return p;
  }

  letGo(id: string, forward: boolean, velocity: number) {
    const b = this.bodies.get(id);
    const path = b?.path;
    if (!b || !path) return;
    const len = path.x1 - path.x0 || 1;
    path.dragging = false;
    path.p.to = forward ? 1 : 0;
    path.p.v = clamp(velocity / len, -8, 8);
    this.kick();
  }

  clearAt(id: string) {
    const path = this.bodies.get(id)?.path;
    if (!path) return 1;
    const len = Math.abs(path.x1 - path.x0) || 1;
    return Math.min(CLEAR, len * 0.6) / len;
  }

  kick() {
    if (typeof requestAnimationFrame === "undefined") {
      for (let i = 0; i < 240 && this.tick(1 / 60); i++);
      this.paint();
      return;
    }
    if (this.raf !== undefined) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    if (this.raf !== undefined) cancelAnimationFrame(this.raf);
    this.raf = undefined;
  }

  private loop = (now: number) => {
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    const more = this.tick(dt);
    this.paint();
    this.raf = more ? requestAnimationFrame(this.loop) : undefined;
  };

  private pathPose(path: Path) {
    const p = path.p.x;
    const pc = clamp(p, 0, 1);
    const x = path.x0 + (path.x1 - path.x0) * p;
    const dy = path.y1 - path.y0;
    const fade = 1 - pc;
    if (path.op === "out") {
      const fall = pc <= 0.4 ? 0 : ((pc - 0.4) / 0.6) ** 2;
      const y = path.y0 + (dy >= 0 ? dy * fall : dy * smooth(pc)) - (dy >= 0 ? 6 : 14) * Math.sin(Math.PI * pc);
      const tilt = PULL_TILT * smooth(pc / 0.28) * (1 - smooth((pc - 0.72) / 0.28));
      return { x, y, r: tilt + path.r0 * fade };
    }
    const y = path.y0 + dy * smooth(pc) - 18 * Math.sin(Math.PI * pc);
    return { x, y, r: -5 * Math.sin(Math.PI * pc) + path.r0 * fade };
  }

  private tick(dt: number) {
    this.time += dt;
    const { items, layout, reduced, hovered } = this.state;
    let moving = false;
    const substeps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / substeps;

    if (reduced) snap(this.shift);
    else {
      for (let i = 0; i < substeps; i++) stepSpring(this.shift, S_SHIFT, h);
      if (settled(this.shift, 0.05)) snap(this.shift);
      else moving = true;
    }

    for (const item of items) {
      const b = this.bodies.get(item.id);
      const slot = layout.slots[item.id];
      if (!b || !slot) continue;
      const wantInk = item.done && !(b.mode === "path" && b.path?.op === "out" && b.path.p.x < 0.85) ? 1 : 0;
      if (b.ink !== wantInk) {
        const rate = dt / (wantInk ? T_ENTER : T_EXIT);
        const before = b.ink;
        b.ink = wantInk ? Math.min(1, b.ink + rate) : Math.max(0, b.ink - rate);
        if (before < 0.5 && b.ink >= 0.5) b.checkAt = this.time;
        moving = true;
      }
      if (b.opacity < 1) {
        b.opacity = Math.min(1, b.opacity + dt / T_ENTER);
        moving = true;
      }
      if (this.time - b.checkAt < T_MICRO || this.time - b.squashAt < SQUASH_T) moving = true;

      if (reduced) {
        b.mode = "slot";
        b.path = undefined;
        b.held = undefined;
        b.x = slot.x;
        b.y = slot.y;
        b.r = 0;
        b.vx = b.vy = b.vr = 0;
        b.airborne = false;
        b.dropping = false;
        b.hover.x = b.hover.to = b.hover.v = 0;
        b.wobble.x = b.wobble.to = b.wobble.v = 0;
        continue;
      }

      b.hover.to = hovered === item.id && b.mode === "slot" && slot.column === "tower" && !b.airborne ? HOVER_X : 0;
      for (let i = 0; i < substeps; i++) {
        stepSpring(b.hover, S_HOVER, h);
        stepSpring(b.wobble, S_WOBBLE, h);
      }
      for (const s of [b.hover, b.wobble]) {
        if (settled(s, 0.02)) snap(s);
        else moving = true;
      }

      if (b.mode === "path" && b.path) {
        const path = b.path;
        if (path.op === "out" && slot.column === "pile") {
          path.x1 = slot.x;
          path.y1 = slot.y;
        } else if (path.op === "back" && slot.column === "tower") {
          path.x1 = slot.x;
          path.y1 = slot.y - DROP;
        }
        if (!path.dragging) {
          for (let i = 0; i < substeps; i++) stepSpring(path.p, path.op === "out" ? S_PATH_OUT : S_PATH_BACK, h);
        }
        const before = { x: b.x, y: b.y, r: b.r };
        const at = this.pathPose(path);
        b.x = at.x;
        b.y = at.y;
        b.r = at.r;
        if (dt > 0) {
          b.vx = (b.x - before.x) / dt;
          b.vy = (b.y - before.y) / dt;
          b.vr = (b.r - before.r) / dt;
        }
        moving = true;
        const arrived = !path.dragging && path.p.to === 1 && path.p.x >= 0.9;
        const returned = !path.dragging && path.p.to === 0 && path.p.x <= 0.015;
        if (arrived || returned) {
          b.mode = "slot";
          b.path = undefined;
          b.airborne = true;
          b.dropping = arrived && path.op === "back";
          if (returned) this.releaseHeldBy(item.id);
        }
        continue;
      }

      if (b.mode === "held" && b.held) {
        const by = this.bodies.get(b.held.by);
        const byItem = items.find(i => i.id === b.held!.by);
        const path = by?.mode === "path" ? by.path : undefined;
        const clear = path ? this.clearAt(b.held.by) : 1;
        if (!path || path.op !== "out" || (path.p.x >= clear && byItem?.done)) {
          b.mode = "slot";
          b.held = undefined;
          b.vx = b.vy = b.vr = 0;
          b.airborne = true;
        } else {
          const f = smooth(path.p.x / clear);
          const k = b.held.k;
          b.x = b.held.x + (LEAN_X - (k - 1) * LEAN_STACK) * f;
          b.y = b.held.y + LEAN_Y * f;
          b.r = LEAN_DEG * f;
          moving = true;
          continue;
        }
      }

      const ty = slot.y;
      let still = true;
      for (let i = 0; i < substeps; i++) {
        if (b.y < ty && (b.y < ty - 0.25 || b.vy > 0) && b.vy >= -40) {
          b.vy += GRAVITY * h;
          b.y += b.vy * h;
          b.airborne = true;
          if (b.y >= ty) {
            const impact = b.vy;
            b.y = ty;
            b.vy = 0;
            if (impact > 120) {
              b.squashAt = this.time;
              b.squashAmp = clamp(impact / 2600, 0.025, 0.07);
            }
            if (b.dropping && slot.column === "tower") this.sinkAt = this.time;
            b.dropping = false;
          }
          still = false;
        } else {
          const s: Spring = { x: b.y, v: b.vy, to: ty };
          stepSpring(s, S_RISE, h);
          b.y = s.x;
          b.vy = s.v;
        }
        const sx: Spring = { x: b.x, v: b.vx, to: slot.x };
        stepSpring(sx, S_X, h);
        b.x = sx.x;
        b.vx = sx.v;
        const sr: Spring = { x: b.r, v: b.vr, to: 0 };
        stepSpring(sr, S_ROT, h);
        b.r = sr.x;
        b.vr = sr.v;
      }
      const near = Math.abs(b.y - ty) < 0.05 && Math.abs(b.vy) < 1 &&
        Math.abs(b.x - slot.x) < 0.05 && Math.abs(b.vx) < 1 && Math.abs(b.r) < 0.01 && Math.abs(b.vr) < 0.1;
      if (near && still) {
        b.x = slot.x;
        b.y = ty;
        b.r = 0;
        b.vx = b.vy = b.vr = 0;
        b.airborne = false;
      } else moving = true;
    }
    if (this.time - this.sinkAt < SINK_T) moving = true;
    if (this.plusEl && this.tickPlus(dt, substeps, h)) moving = true;
    return moving;
  }

  private tickPlus(dt: number, substeps: number, h: number) {
    const pl = this.plus;
    const { reduced, addable } = this.state;
    let moving = false;
    if (pl.phase === "shrinking") {
      pl.grow = Math.max(0, pl.grow - dt / T_EXIT);
      if (pl.grow === 0) {
        pl.phase = "waiting";
        pl.waitFor = null;
        pl.t = 0;
        this.onEmpty?.();
      }
      moving = true;
    } else if (pl.phase === "waiting" && pl.waitFor) {
      const b = this.bodies.get(pl.waitFor);
      pl.t += dt;
      const landed = b ? b.mode === "slot" && !b.airborne && !b.dropping : pl.t > 1.5;
      if (landed) {
        if (pl.queue > 0 && addable) {
          pl.queue--;
          pl.waitFor = null;
          pl.t = 0;
          this.onEmpty?.();
        } else this.regrow();
      }
      moving = true;
    } else if (pl.phase === "waiting") moving = true;
    if (pl.phase === "growing") {
      if (!pl.placed) {
        const at = this.anchor();
        pl.x = spring(at.x);
        pl.y = spring(at.y);
        pl.placed = true;
      }
      pl.t = Math.min(1, pl.t + dt / (reduced ? T_ENTER : T_MICRO));
      pl.grow = reduced ? pl.t : easeMicro(pl.t);
      if (pl.t >= 1) {
        pl.grow = 1;
        pl.phase = "idle";
      }
      moving = true;
    }
    const dragging = [...this.bodies.values()].some(b => b.path?.dragging);
    if (dragging) pl.away = true;
    else if (pl.away && this.calm()) {
      pl.away = false;
      const at = this.anchor();
      pl.x = spring(at.x);
      pl.y = spring(at.y);
    }
    const want = addable && !pl.away ? 1 : 0;
    if (pl.opacity !== want) {
      pl.opacity = want ? Math.min(1, pl.opacity + dt / T_ENTER) : Math.max(0, pl.opacity - dt / T_EXIT);
      moving = true;
    }
    const at = this.anchor();
    pl.x.to = at.x;
    pl.y.to = at.y;
    if (reduced || pl.opacity === 0 || pl.grow === 0) {
      snap(pl.x);
      snap(pl.y);
    } else {
      for (let i = 0; i < substeps; i++) {
        stepSpring(pl.x, S_HOVER, h);
        stepSpring(pl.y, S_HOVER, h);
      }
      for (const s of [pl.x, pl.y]) {
        if (settled(s, 0.02)) snap(s);
        else moving = true;
      }
    }
    return moving;
  }

  private write(el: HTMLElement, prop: "transform" | "opacity" | "clipPath" | "zIndex", value: string) {
    let cache = this.written.get(el);
    if (!cache) this.written.set(el, (cache = {}));
    if (cache[prop] === value) return;
    cache[prop] = value;
    el.style[prop] = value;
  }

  private paint() {
    const { items, layout } = this.state;
    if (this.layer) this.write(this.layer, "transform", `translate3d(${this.shift.x.toFixed(2)}px, 0, 0)`);
    if (this.plusEl) {
      const pl = this.plus;
      const top = pl.y.x - ADD_GAP - ADD / 2 - ADD_HIT / 2;
      this.write(this.plusEl.root, "transform", `translate3d(${(pl.x.x - ADD_HIT / 2).toFixed(2)}px, ${top.toFixed(2)}px, 0)`);
      const reduced = this.state.reduced;
      const shrink = pl.phase === "shrinking" ? 1 - easeExit(1 - pl.grow) : pl.grow;
      const fade = pl.opacity * (reduced ? clamp(shrink, 0, 1) : 1);
      this.write(this.plusEl.root, "opacity", fade >= 1 ? "" : fade.toFixed(3));
      this.write(this.plusEl.grow, "transform", reduced || shrink === 1 ? "" : `scale(${Math.max(0, shrink).toFixed(4)})`);
    }
    const st = this.time - this.sinkAt;
    const sink = st >= 0 && st < SINK_T ? SINK * Math.sin((Math.PI * st) / SINK_T) : 0;
    for (const item of items) {
      const b = this.bodies.get(item.id);
      const el = this.els.get(item.id);
      const slot = layout.slots[item.id];
      if (!b || !el || !slot) continue;
      const w = this.width(item.id);
      const x = b.x + (b.mode === "slot" ? b.hover.x : 0);
      const r = b.r + b.wobble.x;
      const y = b.y + (slot.column === "tower" && b.mode === "slot" && Math.abs(b.y - slot.y) < 0.5 ? sink : 0);
      this.write(el.root, "transform",
        `translate3d(${(x - w / 2).toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(3)}deg)`);
      this.write(el.root, "zIndex", b.mode === "path" ? "3" : b.mode === "held" || b.airborne ? "2" : "1");
      this.write(el.root, "opacity", b.opacity >= 1 ? "" : smooth(b.opacity).toFixed(3));
      const sq = this.time - b.squashAt;
      const s = sq >= 0 && sq < SQUASH_T ? b.squashAmp * Math.sin((Math.PI * sq) / SQUASH_T) : 0;
      this.write(el.body, "transform", s ? `scale(${(1 + s * 0.6).toFixed(4)}, ${(1 - s).toFixed(4)})` : "");
      this.write(el.content, "transform", s ? `translateY(${((s * H) / 2).toFixed(2)}px)` : "");
      const ink = smooth(b.ink);
      const inset = INSET * ink;
      const clip = `inset(0px ${inset.toFixed(2)}px round 16px)`;
      for (const shape of el.shapes) this.write(shape, "clipPath", clip);
      this.write(el.plain, "opacity", (1 - ink).toFixed(3));
      this.write(el.ink, "opacity", ink.toFixed(3));
      const lifted = b.mode === "path" ? clamp(Math.abs(b.r) / PULL_TILT, 0, 1) * 1.6 : 0;
      this.write(el.lift, "opacity", clamp(lifted, 0, 1).toFixed(3));
      this.write(el.label, "opacity", (1 - smooth(b.ink * 2)).toFixed(3));
      this.write(el.done, "opacity", smooth((b.ink - 0.45) / 0.55).toFixed(3));
      const ct = (this.time - b.checkAt) / T_MICRO;
      const grow = this.state.reduced ? 1 : ct >= 0 && ct < 1 ? 0.4 + 0.6 * easeMicro(ct) : 1;
      this.write(el.check, "transform", grow === 1 ? "" : `scale(${grow.toFixed(4)})`);
    }
  }
}

export interface ChoreTowerProps {
  /** Controlled chores. Open chores are the tower from its base up; done chores are the pile from the floor up. */
  items?: readonly ChoreItem[];
  defaultItems?: readonly ChoreItem[];
  onItemsChange?: (items: ChoreItem[]) => void;
  className?: string;
  "aria-label"?: string;
  /**
   * Shows a small add button over the tower. Pressing it calls this; return the new chore and it
   * drops onto the top (and goes out through `onItemsChange`). Leave it out to hide the button.
   */
  onAdd?: () => ChoreItem | null | undefined | void;
}

interface Drag {
  id: string;
  pointerId: number;
  trusted: boolean;
  downX: number;
  downT: number;
  startX: number;
  started: boolean;
  scale: number;
  moved: number;
  committed: boolean;
  samples: { x: number; t: number }[];
}

function visual(now: readonly ChoreItem[]) {
  return [...now.filter(i => !i.done).reverse(), ...now.filter(i => i.done).reverse()].map(i => i.id);
}

function moveTo(items: readonly ChoreItem[], id: string, done: boolean): ChoreItem[] {
  const item = items.find(i => i.id === id);
  if (!item) return [...items];
  return [...items.filter(i => i.id !== id), { ...item, done }];
}

function restore(items: readonly ChoreItem[], id: string, index: number, done: boolean): ChoreItem[] {
  const item = items.find(i => i.id === id);
  if (!item) return [...items];
  const rest = items.filter(i => i.id !== id);
  rest.splice(clamp(index, 0, rest.length), 0, { ...item, done });
  return rest;
}

export function ChoreTower({
  items: itemsProp,
  defaultItems = DEFAULT_CHORES,
  onItemsChange,
  className,
  "aria-label": ariaLabel = "Chores",
  onAdd,
}: ChoreTowerProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState<readonly ChoreItem[]>(defaultItems);
  const items = itemsProp ?? inner;
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [hovered, setHovered] = useState<string | null>(null);
  const [keyFocus, setKeyFocus] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [engine] = useState(() => new ChoreEngine());
  const [order, setOrder] = useState<string[]>(() => items.map(i => i.id));
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const undo = useRef(new Map<string, { index: number; done: boolean }>());
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  }, [items]);

  const layout = choreLayout(items, widths);
  const [initial] = useState(() => layout);
  const [hasAdd, setHasAdd] = useState(!!onAdd);
  const [plusStart] = useState(() => initialPlus(layout, items, widths));
  if (onAdd && !hasAdd) setHasAdd(true);
  const addRef = useRef(onAdd);
  const plusRef = useRef<HTMLButtonElement>(null);
  const addTrusted = useRef(false);
  useLayoutEffect(() => {
    addRef.current = onAdd;
  }, [onAdd]);

  const ids = items.map(i => i.id).join("\n");
  const [orderOf, setOrderOf] = useState(ids);
  if (orderOf !== ids) {
    const now = ids ? ids.split("\n") : [];
    const kept = order.filter(id => now.includes(id));
    setOrderOf(ids);
    setOrder([...kept, ...now.filter(id => !kept.includes(id))]);
  }

  const commit = useCallback((next: ChoreItem[]) => {
    latest.current = next;
    if (itemsProp === undefined) setInner(next);
    onItemsChange?.(next);
  }, [itemsProp, onItemsChange]);

  const announce = (id: string, done: boolean) => {
    const item = latest.current.find(i => i.id === id);
    if (item) setSaid(`${item.label}, ${done ? "done" : "to do"}`);
  };

  const complete = (id: string, dragging = false) => {
    const now = latest.current;
    const index = now.findIndex(i => i.id === id);
    if (index < 0 || now[index].done) return 0;
    undo.current.set(id, { index, done: false });
    const len = dragging ? 0 : engine.beginOut(id);
    commit(moveTo(now, id, true));
    announce(id, true);
    return len;
  };

  const putBack = (id: string) => {
    const now = latest.current;
    const index = now.findIndex(i => i.id === id);
    if (index < 0 || !now[index].done) return;
    undo.current.set(id, { index, done: true });
    engine.beginBack(id);
    commit(moveTo(now, id, false));
    announce(id, false);
  };

  const revert = (id: string) => {
    const was = undo.current.get(id);
    if (!was) return;
    engine.steer(id, false);
    commit(restore(latest.current, id, was.index, was.done));
    announce(id, was.done);
  };

  const resume = (id: string, op: "out" | "back") => {
    const now = latest.current;
    const index = now.findIndex(i => i.id === id);
    if (index < 0) return;
    undo.current.set(id, { index, done: now[index].done ?? false });
    engine.steer(id, true);
    commit(moveTo(now, id, op === "out"));
    announce(id, op === "out");
  };

  const toggle = (id: string) => {
    const f = engine.flight(id);
    if (f && !reduced) {
      if (f.forward) revert(id);
      else resume(id, f.op);
      return;
    }
    const item = latest.current.find(i => i.id === id);
    if (!item) return;
    if (item.done) putBack(id);
    else complete(id);
  };

  useLayoutEffect(() => {
    const measure = () => {
      const next: Record<string, number> = {};
      for (const item of latest.current) {
        const el = [...(root.current?.querySelectorAll<HTMLElement>("[data-chore-measure]") ?? [])]
          .find(node => node.dataset.choreMeasure === item.id);
        if (el && el.offsetWidth) next[item.id] = el.offsetWidth;
      }
      setWidths(prev => {
        const same = Object.keys(next).length === Object.keys(prev).length &&
          Object.entries(next).every(([k, v]) => prev[k] === v);
        return same ? prev : next;
      });
    };
    measure();
    let alive = true;
    document.fonts?.ready.then(() => alive && measure(), () => {});
    return () => {
      alive = false;
    };
  }, [ids, items]);

  useLayoutEffect(() => {
    engine.sync({ items, layout, widths, reduced, hovered: hovered ?? keyFocus, addable: !!onAdd });
  });
  useEffect(() => () => engine.dispose(), [engine]);

  useLayoutEffect(() => {
    engine.setOnEmpty(() => {
      const item = addRef.current?.();
      if (!item || latest.current.some(i => i.id === item.id)) {
        engine.expect(null);
        return;
      }
      commit([...latest.current, { ...item, done: false }]);
      setSaid(item.label);
      engine.expect(item.id);
    });
  });

  const localScale = (el: HTMLElement) => {
    const frame = el.closest<HTMLElement>("[data-chore-tower]");
    if (!frame || !frame.offsetWidth) return 1;
    return frame.getBoundingClientRect().width / frame.offsetWidth || 1;
  };

  const follow = (clientX: number, time: number) => {
    const d = drag.current;
    if (!d) return;
    d.moved = Math.max(d.moved, Math.abs(clientX - d.downX) / d.scale);
    if (!d.started) {
      if (d.moved < SLOP) return;
      const body = engine.bodies.get(d.id);
      if (!latest.current.some(i => i.id === d.id && !i.done) || body?.mode !== "slot") {
        drag.current = null;
        return;
      }
      d.started = true;
      d.startX = clientX;
      d.samples = [{ x: 0, t: time }];
      engine.beginOut(d.id, true);
    }
    const dx = (clientX - d.startX) / d.scale;
    const p = engine.drag(d.id, dx);
    d.samples.push({ x: dx, t: time });
    while (d.samples.length > 2 && time - d.samples[0].t > 90) d.samples.shift();
    const clear = engine.clearAt(d.id);
    if (!d.committed && p >= clear) {
      d.committed = true;
      complete(d.id, true);
    } else if (d.committed && p < clear * 0.7) {
      d.committed = false;
      const was = undo.current.get(d.id);
      if (was) {
        commit(restore(latest.current, d.id, was.index, was.done));
        announce(d.id, false);
      }
    }
  };

  const finish = (keep: boolean, at?: number) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (!d.started) return;
    const first = d.samples[0];
    const end = d.samples[d.samples.length - 1];
    const span = first && end ? end.t - first.t : 0;
    const v = span >= 12 ? (end.x - first.x) / span : 0;
    if (keep && at !== undefined && at - d.downT < TAP_MS && d.moved < TAP_SLIP && !d.committed) {
      engine.letGo(d.id, false, 0);
      return;
    }
    if (d.trusted) suppressClick.current = true;
    const p = engine.bodies.get(d.id)?.path?.p.x ?? 0;
    const go = keep && (d.committed || p >= RELEASE_GO || (v > FLICK && p > 0.08));
    if (go && !d.committed) complete(d.id, true);
    if (!go && d.committed) {
      const was = undo.current.get(d.id);
      if (was) {
        commit(restore(latest.current, d.id, was.index, was.done));
        announce(d.id, false);
      }
    }
    engine.letGo(d.id, go, keep ? v * 1000 : 0);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 || reduced) return;
    suppressClick.current = false;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted) return;
      finish(drag.current.trusted);
    }
    const item = latest.current.find(i => i.id === id);
    const body = engine.bodies.get(id);
    if (!item || item.done || !body || body.mode !== "slot") return;
    const el = event.currentTarget;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
    }
    drag.current = {
      id, pointerId: event.pointerId, trusted, downX: event.clientX, downT: event.timeStamp,
      startX: event.clientX, started: false, scale: localScale(el),
      moved: 0, committed: false, samples: [],
    };
  };

  const ours = (event: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return false;
    return d.trusted ? event.nativeEvent.isTrusted : !event.nativeEvent.isTrusted;
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!ours(event)) return;
    if (event.nativeEvent.isTrusted && event.buttons === 0) finish(true);
    else follow(event.clientX, event.timeStamp);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (ours(event)) finish(true, event.timeStamp);
  };
  const onPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (ours(event)) finish(false);
  };
  const onLostPointerCapture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (d?.trusted && d.pointerId === event.pointerId) finish(true);
  };

  useEffect(() => {
    const onBlur = () => {
      if (drag.current?.trusted) finish(true);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && drag.current?.trusted) {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const onClick = (id: string) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    toggle(id);
  };

  const focusBlock = (id: string) => {
    setFocusId(id);
    [...(root.current?.querySelectorAll<HTMLElement>("[data-chore]") ?? [])].find(node => node.dataset.chore === id)?.focus();
  };

  useEffect(() => {
    if (onAdd || !addTrusted.current || document.activeElement !== plusRef.current) return;
    const id = items.filter(i => !i.done).at(-1)?.id ?? visual(items)[0];
    if (id) [...(root.current?.querySelectorAll<HTMLElement>("[data-chore]") ?? [])].find(node => node.dataset.chore === id)?.focus();
  });

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    const item = latest.current.find(i => i.id === id);
    if (!item) return;
    const key = event.key;
    suppressClick.current = false;
    if (key === "ArrowUp" || key === "ArrowDown" || key === "Home" || key === "End") {
      event.preventDefault();
      const list = visual(latest.current);
      const at = list.indexOf(id);
      const next = key === "Home" ? 0 : key === "End" ? list.length - 1 : clamp(at + (key === "ArrowUp" ? -1 : 1), 0, list.length - 1);
      if (list[next]) focusBlock(list[next]);
    } else if (key === "ArrowRight") {
      event.preventDefault();
      const f = engine.flight(id);
      if (f && !reduced) {
        if (f.op === "out" && !f.forward) resume(id, "out");
        else if (f.op === "back" && f.forward) revert(id);
      } else if (!item.done) complete(id);
    } else if (key === "ArrowLeft") {
      event.preventDefault();
      const f = engine.flight(id);
      if (f && !reduced) {
        if (f.op === "out" && f.forward) revert(id);
        else if (f.op === "back" && !f.forward) resume(id, "back");
      } else if (item.done) putBack(id);
    } else if (key === "Escape") {
      const f = engine.flight(id);
      if (f?.forward && event.nativeEvent.isTrusted) {
        event.preventDefault();
        event.stopPropagation();
        revert(id);
      }
    }
  };

  const tabbable = focusId && items.some(i => i.id === focusId) ? focusId : visual(items)[0];
  const byId = new Map(items.map(i => [i.id, i]));

  return (
    <div
      ref={root}
      role="group"
      aria-label={ariaLabel}
      data-chore-tower=""
      data-state={items.some(i => i.done) ? "done" : "rest"}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: layout.width, height: layout.height }}
    >
      <div ref={el => engine.attachLayer(el)} className="absolute inset-0"
        style={{ transform: `translate3d(${initial.shift}px, 0, 0)` }}>
        {hasAdd && (
          <AddButton
            ref={el => {
              plusRef.current = el;
              engine.attachPlus(el);
            }}
            initial={plusStart}
            on={!!onAdd}
            onClick={event => {
              addTrusted.current = event.nativeEvent.isTrusted;
              engine.add();
            }}
          />
        )}
        {order.map(id => {
          const item = byId.get(id);
          if (!item) return null;
          return (
            <Block
              key={id}
              item={item}
              initial={initial.slots[id]}
              initialWidth={widths[id] ?? estimate(item.label)}
              engine={engine}
              tabbable={tabbable === id}
              onClick={() => onClick(id)}
              onKeyDown={event => onKeyDown(event, id)}
              onFocus={event => {
                setFocusId(id);
                let visible = false;
                try {
                  visible = event.currentTarget.matches(":focus-visible");
                } catch {
                }
                setKeyFocus(visible ? id : null);
              }}
              onBlur={() => setKeyFocus(k => (k === id ? null : k))}
              onPointerDown={event => onPointerDown(event, id)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onLostPointerCapture={onLostPointerCapture}
              onPointerEnter={event => {
                if (event.pointerType !== "touch") setHovered(id);
              }}
              onPointerLeave={() => setHovered(h => (h === id ? null : h))}
            />
          );
        })}
      </div>
      <span className="sr-only" aria-live="polite">{said}</span>
    </div>
  );
}

function initialPlus(layout: ChoreLayout, items: readonly ChoreItem[], widths: Readonly<Record<string, number>>) {
  const open = items.filter(i => !i.done);
  const top = open.at(-1);
  if (top) return { x: layout.slots[top.id].x, y: layout.slots[top.id].y };
  const maxW = items.length ? Math.max(...items.map(i => widths[i.id] ?? estimate(i.label))) : 140;
  return { x: maxW / 2 + DRIFT * (Math.max(3, items.length) - 1), y: layout.height };
}

interface AddButtonProps {
  ref: (el: HTMLButtonElement | null) => void;
  initial: { x: number; y: number };
  on: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

function AddButton({ ref, initial, on, onClick }: AddButtonProps) {
  const [style] = useState(() => ({
    transform: `translate3d(${initial.x - ADD_HIT / 2}px, ${initial.y - ADD_GAP - ADD / 2 - ADD_HIT / 2}px, 0)`,
    opacity: on ? undefined : 0,
  }));
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Add a chore"
      data-chore-add=""
      inert={!on || undefined}
      className="group absolute top-0 left-0 z-0 grid size-11 cursor-pointer touch-manipulation place-items-center rounded-full p-0 outline-none"
      style={style}
      onClick={onClick}
    >
      <span data-part="grow" className="block size-7">
        <span
          aria-hidden="true"
          className="grid size-7 place-items-center rounded-full bg-dl-canvas text-dl-ink-muted shadow-[inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)] drop-shadow-[0_4px_5.5px_rgb(0_0_0/0.08)] transition-[transform,color] motion-reduce:transition-none duration-dl-press ease-dl-press group-hover:text-dl-ink-primary group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-dl-ink-primary motion-safe:group-hover:scale-[1.08]"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M7 1v12M1 7h12" />
          </svg>
        </span>
      </span>
    </button>
  );
}

interface BlockProps {
  item: ChoreItem;
  initial?: ChoreSlot;
  initialWidth: number;
  engine: ChoreEngine;
  tabbable: boolean;
  onClick: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onFocus: (event: ReactFocusEvent<HTMLButtonElement>) => void;
  onBlur: () => void;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerEnter: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerLeave: () => void;
}

function Block({ item, initial, initialWidth, engine, tabbable, ...handlers }: BlockProps) {
  const done = !!item.done;
  const [style] = useState(() => {
    const ink = done ? 1 : 0;
    return {
      transform: initial ? `translate3d(${initial.x - initialWidth / 2}px, ${initial.y}px, 0)` : undefined,
      clipPath: `inset(0px ${INSET * ink}px round 16px)`,
      ink,
    };
  });
  const shape = { clipPath: style.clipPath };
  return (
    <button
      ref={el => engine.attach(item.id, el)}
      type="button"
      data-chore={item.id}
      data-state={done ? "done" : "todo"}
      aria-pressed={done}
      tabIndex={tabbable ? 0 : -1}
      className="group absolute top-0 left-0 block h-[52px] cursor-pointer touch-none rounded-[16px] p-0 outline-none"
      style={{ transform: style.transform, transformOrigin: "50% 50%" }}
      onClick={handlers.onClick}
      onKeyDown={handlers.onKeyDown}
      onFocus={handlers.onFocus}
      onBlur={handlers.onBlur}
      onPointerDown={handlers.onPointerDown}
      onPointerMove={handlers.onPointerMove}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onLostPointerCapture={handlers.onLostPointerCapture}
      onPointerEnter={handlers.onPointerEnter}
      onPointerLeave={handlers.onPointerLeave}
    >
      <span data-part="body" aria-hidden="true" className="absolute inset-0 block" style={{ transformOrigin: "50% 100%" }}>
        <span data-part="lift" className="absolute inset-0 block drop-shadow-[0_18px_17px_rgb(0_0_0/0.18)]" style={{ opacity: 0 }}>
          <span data-part="shape" className="absolute inset-0 block bg-dl-canvas" style={shape} />
        </span>
        <span data-part="plain" className="absolute inset-0 block drop-shadow-[0_8px_11px_rgb(0_0_0/0.08)]" style={{ opacity: 1 - style.ink }}>
          <span data-part="shape" className="absolute inset-0 block bg-dl-canvas shadow-[inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]" style={shape} />
        </span>
        <span data-part="ink" className="absolute inset-0 block" style={{ opacity: style.ink }}>
          <span data-part="shape" className="absolute inset-0 block bg-dl-inverse" style={shape} />
        </span>
      </span>
      <span data-part="content" className="relative block h-full">
        <span
          data-part="label"
          data-chore-measure={item.id}
          className="flex h-full items-center justify-center px-10 font-sans text-[16px] font-semibold tracking-[-0.1px] whitespace-nowrap text-dl-ink-primary"
          style={{ opacity: 1 - style.ink }}
        >
          {item.label}
        </span>
        <span
          data-part="done"
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center gap-2 font-sans text-[16px] font-semibold whitespace-nowrap text-dl-ink-inverse"
          style={{ opacity: style.ink }}
        >
          <span data-part="check" className="flex size-4 shrink-0">
            <Check size={16} strokeWidth={2.6} absoluteStrokeWidth={false} />
          </span>
          {item.label}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 block rounded-[16px] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-dl-ink-primary"
        style={{ left: done ? INSET : 0, right: done ? INSET : 0 }}
      />
    </button>
  );
}
