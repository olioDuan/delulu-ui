"use client";

import {
  useEffect, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export interface FoldNoteProps {
  /** The amount on the middle fold, which stays on top. */
  amount?: string;
  /** The small numeral in two corners of the side folds. */
  corner?: string;
  /** Start folded (uncontrolled). */
  defaultFolded?: boolean;
  /** Called when the note settles folded or flat. */
  onFoldedChange?: (folded: boolean) => void;
  className?: string;
}

const W = 300;
const SIDE = 94;
const HINGE = 56;
const PERSPECTIVE = 420;
const BEHIND = 100;

const LEAD = 0.6;
const LAG = 0.1;

const NOTE = "#dfe5d3";
const SEAL = "#c9d3b6";
const INK = "#5f7345";

const clock = () => performance.now();
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const RAD = Math.PI / 180;

export function anglesAt(p: number): { lead: number; follow: number } {
  if (p < 0) return { lead: p * 90, follow: p * 90 };
  return { lead: 180 * clamp(p / LEAD), follow: 180 * clamp((p - LAG) / (1 - LAG)) };
}

function edgeAt(deg: number) {
  return ((HINGE + SIDE * Math.cos(deg * RAD)) * PERSPECTIVE) / (PERSPECTIVE + SIDE * Math.sin(deg * RAD));
}
const EDGE_90 = edgeAt(90);
const P_90 = (90 / 180) * LEAD;

export function edgeFor(p: number) {
  if (p <= 0) return HINGE + SIDE;
  if (p <= P_90) return edgeAt((180 * p) / LEAD);
  return EDGE_90 - (BEHIND * (p - P_90)) / (1 - P_90);
}

export function progressAt(x: number) {
  if (x >= HINGE + SIDE) return -0.05 * (1 - Math.exp(-(x - HINGE - SIDE) / 50));
  if (x >= EDGE_90) {
    let lo = 0;
    let hi = 90;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (edgeAt(mid) > x) lo = mid;
      else hi = mid;
    }
    return (((lo + hi) / 2) / 180) * LEAD;
  }
  return Math.min(1, P_90 + ((EDGE_90 - x) / BEHIND) * (1 - P_90));
}

type Side = 1 | -1;
type Drag = {
  pointerId: number;
  trusted: boolean;
  startX: number;
  base: number;
  scale: number;
  travelled: number;
  samples: { t: number; p: number }[];
  from: number;
  detach?: () => void;
};
type Sim = {
  p: number;
  v: number;
  target: number;
  end: 0 | 1;
  lead: Side;
  spring: { k: number; c: number };
  tween: { from: number; to: number; at: number; ms: number } | null;
  drag: Drag | null;
  keyFrom: 0 | 1 | null;
  last: number;
};

const FOLD = { k: 200, c: 22 };
const OPEN = { k: 170, c: 14.5 };
const STEP = { k: 320, c: 36 };

export function FoldNote({
  amount = "$24", corner = "24", defaultFolded = false, onFoldedChange, className,
}: FoldNoteProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);
  const clickGuard = useRef(false);
  const start = defaultFolded ? 1 : 0;
  const sim = useRef<Sim>({
    p: start, v: 0, target: start, end: start, lead: 1, spring: FOLD, tween: null, drag: null, keyFrom: null, last: 0,
  });
  const [folded, setFolded] = useState(defaultFolded);
  const [announce, setAnnounce] = useState(0);
  const live = useRef({ reduced, onFoldedChange });
  useLayoutEffect(() => {
    live.current = { reduced, onFoldedChange };
  });

  function draw() {
    const el = button.current;
    if (!el) return;
    const s = sim.current;
    const rm = live.current.reduced;
    const p = rm ? clamp(s.p) : s.p;
    const { lead, follow } = anglesAt(p);
    const right = s.lead === 1 ? lead : follow;
    const left = s.lead === 1 ? follow : lead;
    const q = el.querySelectorAll<HTMLElement>("[data-part]");
    const part = (name: string) => [...q].find(n => n.dataset.part === name)!;
    for (const [name, deg, dir] of [["left", left, -1], ["right", right, 1]] as const) {
      const panel = part(name);
      const t = clamp(deg / 180);
      if (rm) {
        panel.style.transform = "";
        panel.style.opacity = String(1 - smooth(clamp(t / 0.5)));
      } else {
        panel.style.transform = deg === 0 ? "" : `rotateY(${dir * deg}deg)`;
        panel.style.opacity = "";
      }
      part(`${name}-shade`).style.opacity = rm ? "0" : String(0.29 * Math.max(0, Math.sin(clamp(deg, 0, 90) * RAD)));
      part(`${name}-corner`).style.opacity = String(1 - clamp(deg / 24));
      part(`${name}-edge`).style.opacity = String(smooth(clamp((deg - (rm ? 60 : 120)) / 60)));
    }
    const rL = 12 * smooth(clamp((left - 90) / 90));
    const rR = 12 * smooth(clamp((right - 90) / 90));
    part("middle").style.clipPath = `inset(0 round ${rL}px ${rR}px ${rR}px ${rL}px)`;
    const shut = smooth(clamp((Math.min(left, right) - 90) / 90));
    const box = root.current!;
    const extra = box.querySelector<HTMLElement>("[data-fold-shadow]");
    if (extra) extra.style.opacity = String(shut);
    const flatRing = box.querySelector<HTMLElement>("[data-ring=flat]");
    const foldRing = box.querySelector<HTMLElement>("[data-ring=folded]");
    if (flatRing) flatRing.style.opacity = String(1 - shut);
    if (foldRing) foldRing.style.opacity = String(shut);
  }

  function kick() {
    if (frame.current) return;
    sim.current.last = clock();
    frame.current = requestAnimationFrame(tick);
  }

  function tick() {
    frame.current = 0;
    const s = sim.current;
    const now = clock();
    const dt = Math.min(0.064, Math.max(0, (now - s.last) / 1000));
    s.last = now;
    let moving = false;
    if (s.drag) {
    } else if (s.tween) {
      const t = clamp((now - s.tween.at) / s.tween.ms);
      s.p = s.tween.from + (s.tween.to - s.tween.from) * (1 - (1 - t) * (1 - t));
      if (t < 1) moving = true;
      else s.tween = null;
    } else {
      const steps = Math.max(1, Math.ceil(dt / 0.004));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        s.v += (-s.spring.k * (s.p - s.target) - s.spring.c * s.v) * h;
        s.p += s.v * h;
      }
      if (Math.abs(s.p - s.target) > 0.002 || Math.abs(s.v) > 0.02) moving = true;
      else {
        s.p = s.target;
        s.v = 0;
      }
    }
    draw();
    if (moving) frame.current = requestAnimationFrame(tick);
    else rest();
  }

  function rest() {
    const s = sim.current;
    if (s.drag || s.tween) return;
    if (s.p === 0 || s.p === 1) {
      const end = s.p as 0 | 1;
      if (s.keyFrom !== null && s.target === end) s.keyFrom = null;
      commit(end);
    }
  }

  const shown = useRef<0 | 1>(start);
  function commit(end: 0 | 1) {
    sim.current.end = end;
    if (shown.current === end) return;
    shown.current = end;
    setFolded(end === 1);
    setAnnounce(n => n + 1);
    live.current.onFoldedChange?.(end === 1);
  }

  function go(to: number, spring: { k: number; c: number }, push = 0) {
    const s = sim.current;
    s.target = to;
    if (to === 0 || to === 1) {
      s.end = to;
      setFolded(to === 1);
    }
    s.spring = spring;
    if (live.current.reduced) {
      s.v = 0;
      s.p = clamp(s.p);
      s.tween = { from: s.p, to, at: clock(), ms: (to > s.p ? T_EXIT : T_ENTER) * 1000 };
    } else {
      s.tween = null;
      s.v += push;
    }
    kick();
  }

  function toggle() {
    const s = sim.current;
    s.keyFrom = null;
    if (s.end === 1) go(0, OPEN, s.v > -2.5 ? -2.5 : 0);
    else go(1, FOLD, s.v < 2 ? 2 : 0);
  }

  function scaleOf() {
    const el = root.current;
    if (!el || !el.offsetWidth) return 1;
    const k = el.getBoundingClientRect().width / el.offsetWidth;
    return k > 0 ? k : 1;
  }

  function detachDrag() {
    const d = sim.current.drag;
    if (!d) return;
    d.detach?.();
    sim.current.drag = null;
  }

  function grab(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    const s = sim.current;
    if (s.drag) {
      if (!trusted || s.drag.trusted) return;
      detachDrag();
    }
    clickGuard.current = false;
    const scale = scaleOf();
    const box = root.current!.getBoundingClientRect();
    const x = (event.clientX - box.left) / scale - W / 2;
    const resting = s.p <= 0.001 || s.p >= 0.999;
    if (resting) s.lead = x >= 0 ? 1 : -1;
    let detach: (() => void) | undefined;
    if (trusted) {
      const el = event.currentTarget;
      const id = event.pointerId;
      try {
        el.setPointerCapture(id);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.up(e); };
      const lost = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.cancel(); };
      const esc = (e: KeyboardEvent) => {
        if (e.key === "Escape" && e.isTrusted) {
          e.preventDefault();
          handlers.current.cancel();
        }
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", lost, true);
      document.addEventListener("keydown", esc);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", lost, true);
        document.removeEventListener("keydown", esc);
        try {
          if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
        } catch {
        }
      };
    }
    s.tween = null;
    s.v = 0;
    s.keyFrom = null;
    s.drag = {
      pointerId: event.pointerId, trusted, startX: event.clientX, base: edgeFor(s.p), scale,
      travelled: 0, samples: [{ t: clock(), p: s.p }], from: s.end, detach,
    };
  }

  function follow(e: { clientX: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.scale;
    d.travelled = Math.max(d.travelled, Math.abs(e.clientX - d.startX));
    s.p = progressAt(d.base + s.lead * dx);
    if (live.current.reduced) s.p = clamp(s.p);
    const t = clock();
    d.samples.push({ t, p: s.p });
    while (d.samples.length > 2 && t - d.samples[0].t > 80) d.samples.shift();
    draw();
  }

  function letGo(e: { clientX: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    follow(e);
    detachDrag();
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const span = (last.t - first.t) / 1000;
    const v = span > 0.004 ? (last.p - first.p) / span : 0;
    if (d.travelled < 5) {
      go(d.from, d.from ? FOLD : OPEN);
      return;
    }
    guardClick(d);
    const to = s.p + v * 0.18 > 0.5 ? 1 : 0;
    s.v = live.current.reduced ? 0 : v;
    go(to, to ? FOLD : OPEN);
  }

  function guardClick(d: Drag) {
    if (!d.trusted || d.travelled < 5) return;
    clickGuard.current = true;
    window.setTimeout(() => { clickGuard.current = false; }, 0);
  }

  function cancel() {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    detachDrag();
    guardClick(d);
    s.v = 0;
    go(d.from, d.from ? FOLD : OPEN);
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }>({
    move: () => {}, up: () => {}, cancel: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = { move: follow, up: letGo, cancel };
  });

  const synthetic = (e: ReactPointerEvent) => {
    const d = sim.current.drag;
    return !e.nativeEvent.isTrusted && d !== null && !d.trusted && d.pointerId === e.pointerId;
  };

  function onClick() {
    if (clickGuard.current) {
      clickGuard.current = false;
      return;
    }
    if (sim.current.drag) return;
    toggle();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const s = sim.current;
    if (s.drag) return;
    const steps: Record<string, number> = { ArrowLeft: 0.2, ArrowDown: 0.2, ArrowRight: -0.2, ArrowUp: -0.2 };
    if (event.key in steps || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (s.keyFrom === null) {
        s.keyFrom = s.end;
        if (s.target === 0 || s.target === 1) s.lead = 1;
      }
      const base = s.tween ? s.tween.to : s.target;
      const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : clamp(Math.round((base + steps[event.key]) * 5) / 5);
      go(next, STEP);
      return;
    }
    if (event.key === "Escape" && s.keyFrom !== null) {
      event.preventDefault();
      const back = s.keyFrom;
      s.keyFrom = null;
      go(back, back ? FOLD : OPEN);
    }
  }

  function onBlur() {
    const s = sim.current;
    if (s.keyFrom === null || s.drag) return;
    s.keyFrom = null;
    const to = s.target >= 0.5 ? 1 : 0;
    go(to, to ? FOLD : OPEN);
  }

  useLayoutEffect(() => {
    draw();
  }, [reduced]);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    sim.current.drag?.detach?.();
  }, []);

  const panel = "absolute top-0 h-[150px] w-[95px] overflow-hidden [backface-visibility:hidden] pointer-events-auto";
  const cornerText = "absolute text-[17px]/[21px] font-semibold tabular-nums whitespace-nowrap";
  const edge = "absolute pointer-events-none";
  const ring = "pointer-events-none absolute invisible outline-2 outline-offset-3 outline-dl-ink-primary peer-focus-visible:visible";

  return (
    <div
      ref={root}
      data-fold-note=""
      className={cn("relative h-[150px] w-[300px] shrink-0 select-none font-sans", className)}
    >
      <span
        aria-hidden="true"
        data-fold-shadow=""
        className="pointer-events-none absolute top-0 left-[94px] h-[150px] w-[112px] rounded-[12px] shadow-[0_18px_15px_rgba(0,0,0,0.07)]"
        style={{ opacity: start }}
      />
      <button
        ref={button}
        type="button"
        aria-label={`Fold the ${amount} note`}
        aria-pressed={folded}
        className="peer pointer-events-none absolute inset-0 block cursor-grab outline-none [filter:drop-shadow(0_14px_14px_rgba(0,0,0,0.12))] active:cursor-grabbing"
        style={{ perspective: PERSPECTIVE, touchAction: "pan-y", WebkitTapHighlightColor: "transparent" }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onPointerDown={grab}
        onPointerMove={e => { if (synthetic(e)) follow(e); }}
        onPointerUp={e => { if (synthetic(e)) letGo(e); }}
        onPointerCancel={e => { if (synthetic(e)) cancel(); }}
        onDragStart={e => e.preventDefault()}
      >
        <span data-part="left" aria-hidden="true" className={cn(panel, "left-0 rounded-l-[14px]")}
          style={{ background: NOTE, transformOrigin: `${SIDE}px 50%` }}>
          <span data-part="left-corner" className={cn(cornerText, "top-[14px] left-[18px]")} style={{ color: INK }}>{corner}</span>
          <span data-part="left-shade" className="absolute inset-0 opacity-0" style={{ background: INK }} />
        </span>
        <span data-part="right" aria-hidden="true" className={cn(panel, "left-[205px] rounded-r-[14px]")}
          style={{ background: NOTE, transformOrigin: "1px 50%" }}>
          <span data-part="right-corner" className={cn(cornerText, "top-[112px] left-[57px]")} style={{ color: INK }}>{corner}</span>
          <span data-part="right-shade" className="absolute inset-0 opacity-0" style={{ background: INK }} />
        </span>
        <span data-part="middle" aria-hidden="true"
          className="pointer-events-auto absolute top-0 left-[94px] flex h-[150px] w-[112px] items-center justify-center"
          style={{ background: NOTE }}>
          <span className="flex size-[82px] items-center justify-center rounded-full" style={{ background: SEAL }}>
            <span className="text-[30px]/[37px] font-semibold tracking-[-1px] tabular-nums whitespace-nowrap" style={{ color: INK }}>
              {amount}
            </span>
          </span>
          <span data-part="left-edge" className={cn(edge, "top-[3px] left-[98px] h-[144px] w-[3px] rounded-[2px] opacity-0")} style={{ background: "#cbd5ba" }} />
          <span data-part="right-edge" className={cn(edge, "top-[6px] left-[104px] h-[138px] w-[5px] rounded-[3px] opacity-0")} style={{ background: "#b9c5a3" }} />
        </span>
      </button>
      <span aria-hidden="true" data-ring="flat" className={cn(ring, "inset-0 rounded-[14px]")} style={{ opacity: 1 - start }} />
      <span aria-hidden="true" data-ring="folded" className={cn(ring, "top-0 left-[94px] h-[150px] w-[112px] rounded-[12px]")} style={{ opacity: start }} />
      <span className="sr-only" aria-live="polite">{announce > 0 ? <span key={announce}>{folded ? "Folded" : "Unfolded"}</span> : null}</span>
    </div>
  );
}
