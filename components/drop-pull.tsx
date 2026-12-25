"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { marble } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export interface DropPullItem {
  id: string;
  /** What happened. Its first word is a name and draws the marble. */
  text: string;
}

export const DEFAULT_ITEMS: DropPullItem[] = [
  { id: "mena", text: "Mena shared a file" },
  { id: "theo", text: "Theo joined" },
  { id: "ana", text: "Ana left a note" },
];

const W = 320;
const H = 232;
const PITCH = 58;
const CX = W / 2;
const R = 20;
const CY_LOAD = 22;
export const SNAP_AT = 70;
const UNSNAP_AT = 56;
export const LOAD_AT = 56;
export const MIN_LOAD_MS = 1100;
const KEY_STEP = 40;

const RUBBER_C = 0.8;
const RUBBER_D = 170;
export function rubber(d: number) {
  if (d <= 0) return 0;
  return (1 - 1 / ((RUBBER_C * d) / RUBBER_D + 1)) * RUBBER_D;
}
export function unrubber(p: number) {
  if (p <= 0) return 0;
  const q = Math.min(p, RUBBER_D - 0.01) / RUBBER_D;
  return (RUBBER_D / RUBBER_C) * (1 / (1 - q) - 1);
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const K = 0.5523;

export function dropPath(cx: number, cy: number, r: number, t: number) {
  const tt = Math.max(t, r * 0.86);
  const u = r > 0 ? clamp((tt - r) / (0.8 * r)) : 0;
  const neck = cy + Math.min(tt, r);
  const shoulder = cy + r * (K + (0.9 - K) * u);
  const reach = K * r * (1 - u);
  const n = (v: number) => Math.round(v * 100) / 100;
  return [
    `M${n(cx)} ${n(cy + tt)}`,
    `C${n(cx - reach)} ${n(neck)} ${n(cx - r)} ${n(shoulder)} ${n(cx - r)} ${n(cy)}`,
    `C${n(cx - r)} ${n(cy - K * r)} ${n(cx - K * r)} ${n(cy - r)} ${n(cx)} ${n(cy - r)}`,
    `C${n(cx + K * r)} ${n(cy - r)} ${n(cx + r)} ${n(cy - K * r)} ${n(cx + r)} ${n(cy)}`,
    `C${n(cx + r)} ${n(shoulder)} ${n(cx + reach)} ${n(neck)} ${n(cx)} ${n(cy + tt)}`,
    "Z",
  ].join("");
}

export function dropAt(p: number) {
  const q = clamp(p / 52);
  const r = R * (1 - (1 - q) * (1 - q));
  const tip = p - Math.min(10, p * 0.16);
  const cy = Math.min(R, tip - r);
  return { r, cy, t: tip - cy };
}

type Phase = "idle" | "drag" | "key" | "back" | "auto" | "loading" | "done";
type Spring = { k: number; c: number };
type Tween = { from: number; to: number; at: number; ms: number; ease: (t: number) => number };
type Drag = {
  pointerId: number;
  trusted: boolean;
  startY: number;
  base: number;
  scale: number;
  travelled: number;
  samples: { t: number; p: number }[];
  detach?: () => void;
};

const BACK: Spring = { k: 300, c: 32 };
const SETTLE: Spring = { k: 260, c: 24 };
const HOME: Spring = { k: 240, c: 31 };
const KEY: Spring = { k: 520, c: 44 };
const SNAP: Spring = { k: 560, c: 20 };
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeExit = (t: number) => t * t;

const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface DropPullProps {
  /** Rows shown at mount, newest first. */
  items?: DropPullItem[];
  /**
   * Called when a pull is released past the snap. Return (or resolve to) the new rows, newest
   * first; they drop in above the others. The arc turns until it settles, at least 1.1s.
   */
  onRefresh?: () => DropPullItem[] | void | Promise<DropPullItem[] | void>;
  /** How many rows the list keeps. Older rows leave from the bottom. */
  limit?: number;
  /** Accessible name of the pull control. */
  "aria-label"?: string;
  className?: string;
}

export function DropPull({
  items: initialItems = DEFAULT_ITEMS,
  onRefresh,
  limit = 3,
  "aria-label": label = "Refresh",
  className,
}: DropPullProps) {
  const reduced = useReducedMotion();
  const [rows, setRows] = useState(() => ({ items: initialItems.slice(0, limit), fresh: new Set<string>(), added: 0 }));
  const [phaseShown, setPhaseShown] = useState<Phase>("idle");
  const [announce, setAnnounce] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const path = useRef<SVGPathElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);
  const arc = useRef<HTMLSpanElement>(null);
  const arcStroke = useRef<SVGPathElement>(null);
  const frame = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const clickGuard = useRef(false);
  const live = useRef({ reduced, onRefresh, limit });
  useLayoutEffect(() => {
    live.current = { reduced, onRefresh, limit };
  });

  const sim = useRef({
    phase: "idle" as Phase,
    p: 0, v: 0, target: 0, spring: BACK, tween: null as Tween | null,
    armed: false, s: 0, sv: 0, sTween: null as Tween | null,
    e: 0, eTween: null as Tween | null,
    keyD: 0, drag: null as Drag | null, last: 0, run: 0,
  });

  function setPhase(phase: Phase) {
    sim.current.phase = phase;
    setPhaseShown(phase);
  }

  function draw() {
    const s = sim.current;
    const p = Math.max(0, s.p);
    if (list.current) list.current.style.transform = p ? `translateY(${p.toFixed(2)}px)` : "";
    const geo = dropAt(p);
    const k = clamp(s.s, 0, 1.2);
    let r = mix(geo.r, R, clamp(k));
    let cy = mix(geo.cy, CY_LOAD, clamp(k));
    const t = Math.max(r * 0.86, mix(geo.t, r, k));
    let alpha = 1;
    if (s.phase === "done") {
      r = R * (1 - s.e);
      cy = CY_LOAD - (live.current.reduced ? 0 : 12 * s.e);
      alpha = 1 - s.e;
    }
    const shape = path.current;
    if (shape) {
      if (r < 0.3 || alpha <= 0.01) shape.setAttribute("d", "");
      else shape.setAttribute("d", dropPath(CX, cy, r, s.phase === "done" ? r : t));
      shape.style.opacity = alpha < 1 ? alpha.toFixed(3) : "";
    }
    const box = icon.current;
    if (box) {
      const show = clamp((r - 9) / 9) * alpha;
      box.style.opacity = show.toFixed(3);
      box.style.transform = `translate(${CX - 10}px, ${(cy - 10).toFixed(2)}px) scale(${(0.55 + 0.45 * (r / R)).toFixed(3)})`;
    }
    const sk = clamp(s.s);
    if (arrow.current) {
      arrow.current.style.opacity = clamp(1 - sk * 2).toFixed(3);
      arrow.current.style.transform = live.current.reduced ? "" : `rotate(${(-120 * sk).toFixed(1)}deg)`;
    }
    if (arc.current) {
      arc.current.style.opacity = clamp(sk * 2 - 0.4).toFixed(3);
      arc.current.style.transform = live.current.reduced ? "" : `rotate(${(120 * (1 - sk)).toFixed(1)}deg)`;
    }
    arcStroke.current?.setAttribute("stroke-dasharray", `${Math.max(0.001, sk).toFixed(3)} 1`);
  }

  function kick() {
    if (frame.current) return;
    sim.current.last = clock();
    frame.current = requestAnimationFrame(tick);
  }

  function step(value: number, velocity: number, target: number, spring: Spring, dt: number) {
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    let x = value;
    let v = velocity;
    for (let i = 0; i < steps; i++) {
      v += (-spring.k * (x - target) - spring.c * v) * h;
      x += v * h;
    }
    return [x, v] as const;
  }

  function tweenAt(tw: Tween, now: number) {
    const t = clamp((now - tw.at) / tw.ms);
    return { value: tw.from + (tw.to - tw.from) * tw.ease(t), done: t >= 1 };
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
      const { value, done } = tweenAt(s.tween, now);
      s.p = value;
      if (done) {
        s.tween = null;
        s.v = 0;
      } else moving = true;
    } else {
      [s.p, s.v] = step(s.p, s.v, s.target, s.spring, dt);
      if (Math.abs(s.p - s.target) > 0.05 || Math.abs(s.v) > 1) moving = true;
      else {
        s.p = s.target;
        s.v = 0;
      }
    }

    const sTarget = s.armed ? 1 : 0;
    if (s.sTween) {
      const { value, done } = tweenAt(s.sTween, now);
      s.s = value;
      if (done) s.sTween = null;
      else moving = true;
    } else if (s.s !== sTarget || s.sv !== 0) {
      [s.s, s.sv] = step(s.s, s.sv, sTarget, SNAP, dt);
      if (Math.abs(s.s - sTarget) > 0.002 || Math.abs(s.sv) > 0.05) moving = true;
      else {
        s.s = sTarget;
        s.sv = 0;
      }
    }

    if (s.eTween) {
      const { value, done } = tweenAt(s.eTween, now);
      s.e = value;
      if (done) s.eTween = null;
      else moving = true;
    }

    if (s.phase === "auto") {
      if (!s.armed && s.p >= SNAP_AT) arm();
      if (!s.tween) startLoading();
      moving = true;
    }

    draw();
    if (moving) frame.current = requestAnimationFrame(tick);
    else rest();
  }

  function rest() {
    const s = sim.current;
    if (s.phase === "back" || s.phase === "done") {
      const wasDone = s.phase === "done";
      setPhase("idle");
      if (wasDone) {
        s.e = 0;
        s.s = 0;
        s.sv = 0;
        s.armed = false;
        draw();
      }
    }
  }

  function arm() {
    const s = sim.current;
    if (s.armed) return;
    s.armed = true;
    if (live.current.reduced) s.sTween = { from: s.s, to: 1, at: clock(), ms: T_PRESS * 1000, ease: easeOut };
    else s.sTween = null;
  }

  function disarm() {
    const s = sim.current;
    if (!s.armed) return;
    s.armed = false;
    if (live.current.reduced) s.sTween = { from: s.s, to: 0, at: clock(), ms: T_EXIT * 1000, ease: easeOut };
    else s.sTween = null;
  }

  function go(to: number, spring: Spring, ms = T_ENTER * 1000) {
    const s = sim.current;
    s.target = to;
    s.spring = spring;
    if (live.current.reduced) {
      s.v = 0;
      s.tween = { from: s.p, to, at: clock(), ms, ease: easeOut };
    } else s.tween = null;
    kick();
  }

  function startLoading() {
    const s = sim.current;
    if (s.phase === "loading") return;
    const run = ++s.run;
    setPhase("loading");
    setAnnounce("Refreshing");
    go(LOAD_AT, SETTLE);
    let result: DropPullItem[] | void | Promise<DropPullItem[] | void> = undefined;
    try {
      result = live.current.onRefresh?.();
    } catch {
      result = undefined;
    }
    const started = clock();
    Promise.resolve(result).catch(() => undefined).then(fresh => {
      const wait = Math.max(0, MIN_LOAD_MS - (clock() - started));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (sim.current.run === run && sim.current.phase === "loading") finish(fresh ?? []);
      }, wait);
    });
  }

  function finish(fresh: DropPullItem[]) {
    const s = sim.current;
    setPhase("done");
    s.eTween = { from: 0, to: 1, at: clock(), ms: T_EXIT * 1000 * 1.3, ease: easeExit };
    go(0, HOME, T_EXIT * 1000);
    const lim = live.current.limit;
    setRows(prev => {
      const ids = new Set(fresh.map(item => item.id));
      const items = [...fresh, ...prev.items.filter(item => !ids.has(item.id))].slice(0, lim);
      return { items, fresh: ids, added: fresh.length };
    });
    setAnnounce(fresh.length ? `${fresh.length} new` : "Up to date");
  }

  function release(v: number) {
    const s = sim.current;
    s.v = live.current.reduced ? 0 : v;
    if (s.armed) startLoading();
    else {
      setPhase("back");
      go(0, BACK, T_EXIT * 1000);
    }
  }

  function refresh() {
    const s = sim.current;
    if (s.phase === "loading" || s.phase === "done" || s.phase === "auto" || s.drag) return;
    setPhase("auto");
    s.v = 0;
    s.tween = {
      from: s.p, to: SNAP_AT + 6, at: clock(),
      ms: live.current.reduced ? T_ENTER * 1000 : T_TRAVEL * 1000 * 1.4,
      ease: live.current.reduced ? easeOut : travelEase,
    };
    kick();
  }

  function cancel() {
    const s = sim.current;
    if (s.drag) detachDrag();
    if (s.phase === "loading" || s.phase === "done" || s.phase === "idle") return;
    s.keyD = 0;
    disarm();
    setPhase("back");
    s.v = 0;
    go(0, BACK, T_EXIT * 1000);
  }

  function scaleOf() {
    const el = root.current;
    if (!el || !el.offsetHeight) return 1;
    const k = el.getBoundingClientRect().height / el.offsetHeight;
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
    if (s.phase === "loading" || s.phase === "done" || s.phase === "auto") return;
    if (s.drag) {
      if (!trusted || s.drag.trusted) return;
      detachDrag();
    }
    clickGuard.current = false;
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
    s.keyD = 0;
    setPhase("drag");
    s.drag = {
      pointerId: event.pointerId, trusted, startY: event.clientY, base: unrubber(Math.max(0, s.p)),
      scale: scaleOf(), travelled: 0, samples: [{ t: clock(), p: s.p }], detach,
    };
    kick();
  }

  function follow(e: { clientY: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    const dy = (e.clientY - d.startY) / d.scale;
    d.travelled = Math.max(d.travelled, Math.abs(dy));
    s.p = rubber(d.base + dy);
    if (!s.armed && s.p >= SNAP_AT) arm();
    else if (s.armed && s.p < UNSNAP_AT) disarm();
    const t = clock();
    d.samples.push({ t, p: s.p });
    while (d.samples.length > 2 && t - d.samples[0].t > 80) d.samples.shift();
    draw();
    kick();
  }

  function letGo(e: { clientY: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    follow(e);
    detachDrag();
    if (d.trusted && d.travelled >= 5) guardClick();
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const span = (last.t - first.t) / 1000;
    const v = span > 0.004 ? (last.p - first.p) / span : 0;
    release(clamp(v, -2400, 2400));
  }

  function lost() {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    if (d.trusted) {
      clickGuard.current = true;
      const up = (e: PointerEvent) => {
        if (!e.isTrusted) return;
        window.removeEventListener("pointerup", up, true);
        window.setTimeout(() => { clickGuard.current = false; }, 0);
      };
      window.addEventListener("pointerup", up, true);
    }
    cancel();
  }

  function guardClick() {
    clickGuard.current = true;
    window.setTimeout(() => { clickGuard.current = false; }, 0);
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }>({
    move: () => {}, up: () => {}, cancel: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = { move: follow, up: letGo, cancel: lost };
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
    refresh();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const s = sim.current;
    if (s.drag || s.phase === "loading" || s.phase === "done" || s.phase === "auto") return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (s.phase !== "key") s.keyD = unrubber(Math.max(0, s.target));
      s.keyD = Math.max(0, s.keyD + (event.key === "ArrowDown" ? KEY_STEP : -KEY_STEP));
      setPhase(s.keyD > 0 ? "key" : "back");
      const p = rubber(s.keyD);
      if (!s.armed && p >= SNAP_AT) arm();
      else if (s.armed && p < UNSNAP_AT) disarm();
      go(p, KEY, T_PRESS * 1000);
      return;
    }
    if (event.key === "Escape" && s.phase === "key") {
      event.preventDefault();
      cancel();
    }
  }

  function onBlur() {
    if (sim.current.phase === "key") cancel();
  }

  useLayoutEffect(() => {
    draw();
  }, [reduced]);

  useEffect(() => {
    const t = timer;
    const s = sim.current;
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      window.clearTimeout(t.current);
      s.drag?.detach?.();
    };
  }, []);

  const travel = reduced ? { duration: T_ENTER, ease: EASE_ENTER } : { duration: T_TRAVEL, ease: EASE_TRAVEL };
  const exitFade = { duration: T_EXIT, ease: EASE_EXIT };

  return (
    <div
      ref={root}
      data-drop-pull=""
      data-phase={phaseShown}
      className={cn("relative shrink-0 select-none font-sans", className)}
      style={{ width: W, height: H }}
      onReset={() => cancel()}
    >
      <svg aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute top-0 left-0">
        <path ref={path} data-part="drop" className="fill-dl-inverse" d="" />
      </svg>
      <span ref={icon} aria-hidden="true" data-part="icon" className="pointer-events-none absolute top-0 left-0 size-5 opacity-0">
        <span ref={arrow} data-part="arrow" className="absolute inset-0">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="block stroke-dl-ink-inverse">
            <path d="M10 4.16667V15.8333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M15.8333 10L10 15.8333L4.16667 10" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span ref={arc} data-part="arc" className="absolute inset-0 opacity-0">
          <span className={cn("block size-5", phaseShown === "loading" && (reduced ? "animate-pulse motion-reduce:animate-none" : "animate-spin motion-reduce:animate-none [animation-duration:0.9s]"))}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="block stroke-dl-ink-inverse">
              <path
                ref={arcStroke}
                pathLength={1}
                strokeDasharray="0.001 1"
                d="M10 2C11.704 2.00128 13.3631 2.54662 14.7356 3.55658C16.108 4.56655 17.1221 5.98836 17.6302 7.61488C18.1382 9.24139 18.1136 10.9876 17.56 12.5992C17.0063 14.2108 15.9526 15.6035 14.5522 16.5744C13.1519 17.5453 11.4781 18.0437 9.77472 17.997C8.07134 17.9503 6.42738 17.3609 5.08234 16.3147C3.73729 15.2685 2.76144 13.8202 2.29695 12.1807C1.83246 10.5412 1.9036 8.79623 2.5 7.2"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
        </span>
      </span>
      <ul ref={list} data-part="list" aria-label="Activity" className="absolute top-0 left-0 m-0 w-full list-none p-0">
        <AnimatePresence initial={false} custom={rows.added}>
          {rows.items.map((item, i) => {
            const isNew = rows.fresh.has(item.id);
            const order = isNew ? rows.items.slice(0, i).filter(x => rows.fresh.has(x.id)).length : 0;
            return (
              <motion.li
                key={item.id}
                data-row={item.id}
                className="absolute top-0 left-0 flex h-14 w-full items-center gap-3.5"
                custom={rows.added}
                variants={{
                  from: { y: i * PITCH - (reduced ? 0 : 24), opacity: 0 },
                  in: {
                    y: i * PITCH, opacity: 1,
                    transition: { ...travel, delay: isNew ? 0.2 + order * 0.09 : 0 },
                  },
                  gone: (n: number) => ({
                    y: (i + (n || 1)) * PITCH, opacity: 0,
                    transition: { y: travel, opacity: exitFade },
                  }),
                }}
                initial="from"
                animate="in"
                exit="gone"
              >
                <span aria-hidden="true" className="size-9 shrink-0 rounded-full" style={{ backgroundImage: marble(item.text) }} />
                <span className="text-[17px] font-medium whitespace-nowrap text-dl-ink-primary">{item.text}</span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <button
        type="button"
        aria-label={label}
        aria-busy={phaseShown === "loading" || undefined}
        className="absolute inset-0 block cursor-grab rounded-[16px] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary active:cursor-grabbing"
        style={{ touchAction: "none", WebkitTapHighlightColor: "transparent" }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onPointerDown={grab}
        onPointerMove={e => { if (synthetic(e)) follow(e); }}
        onPointerUp={e => { if (synthetic(e)) letGo(e); }}
        onPointerCancel={e => { if (synthetic(e)) lost(); }}
        onDragStart={e => e.preventDefault()}
      >
      </button>
      <span className="sr-only" aria-live="polite">{announce}</span>
    </div>
  );
}
