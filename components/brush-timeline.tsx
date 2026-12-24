"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL, bezier, easeMicro,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export interface BrushTimelineEvent {
  /** Index into `values`. */
  day: number;
  /** Shown after the value, as in "68,204 readers on launch day". */
  label: string;
}

export interface BrushTimelineProps {
  /** One value per day. */
  values: readonly number[];
  /** The date of `values[0]`, as `YYYY-MM-DD`. */
  start: string;
  events?: readonly BrushTimelineEvent[];
  /** First and last day of the window at rest. Defaults to the whole range. */
  defaultWindow?: readonly [number, number];
  /** Shown after the window's daily average. */
  unit?: string;
  /** The narrowest window, in days. */
  minDays?: number;
  format?: (value: number) => string;
  /** Fires with the first and last day of a window the brush settles on. */
  onWindowChange?: (first: number, last: number) => void;
  "aria-label"?: string;
  className?: string;
}

const WIDTH = 356;
const HEIGHT = 241;
const PLOT_W = 352;
const PLOT_H = 112;
const PLOT_X = 1.125;
const PLOT_TOP = 8.3;
const MINI_BASE = 33;
const MINI_TOP = 4.43;
const BRUSH_H = 36;
const CATCH = 20;
const RELEASE = 26;
const LEAN = 0.14;
const DOT = { r: 2.75, stroke: 1.5 };
const RING = { r: 6, stroke: 2.5 };
const MINI_DOT = 2;
const MINI_CATCH = 11;
const INTRO_MS = 450;
const INTRO_STEP = 110;
const OMEGA_KEY = 22;
const OMEGA_SNAP = 30;
const OMEGA_RING = 26;
const OMEGA_GROW = 22;
const ZETA_GROW = 0.56;
const GLIDE_TAU = 0.14;
const SETTLE_MS = 1100;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const english = new Intl.NumberFormat("en-US");
const defaultFormat = (value: number) => english.format(Math.round(value));
const enterEase = bezier(EASE_ENTER);
const monthDay = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

type Zone = "start" | "end" | "window";

export function dayDate(start: string, index: number) {
  const [y, m, d] = start.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + index));
}

export function rangeText(start: string, first: number, last: number) {
  const from = dayDate(start, first);
  const to = dayDate(start, last);
  if (from.getUTCMonth() === to.getUTCMonth() && from.getUTCFullYear() === to.getUTCFullYear()) {
    return `${monthDay.format(from)} to ${to.getUTCDate()}`;
  }
  return `${monthDay.format(from)} to ${monthDay.format(to)}`;
}

export function windowAverage(values: readonly number[], first: number, last: number) {
  let sum = 0;
  for (let i = first; i <= last; i++) sum += values[i];
  return sum / (last - first + 1);
}

function valueAt(values: readonly number[], t: number) {
  const i = clamp(Math.floor(t), 0, values.length - 1);
  const j = Math.min(values.length - 1, i + 1);
  return values[i] + (values[j] - values[i]) * (t - i);
}

export function visibleMax(values: readonly number[], a: number, b: number) {
  let max = Math.max(valueAt(values, a), valueAt(values, b));
  for (let i = Math.ceil(a); i <= Math.floor(b); i++) max = Math.max(max, values[i]);
  return max || 1;
}

export function panPlan(pos: number, vel: number, lo: number, hi: number) {
  const target = clamp(Math.round(pos + vel * GLIDE_TAU), lo, hi);
  const distance = target - pos;
  let omega = OMEGA_SNAP;
  if (Math.abs(vel) > 1 && Math.sign(distance) === Math.sign(vel) && Math.abs(distance) > 0.01) {
    omega = clamp(vel / distance, 4, 40);
  }
  return { target, omega };
}

function spring(x: number, v: number, omega: number, dt: number) {
  const e = Math.exp(-omega * dt);
  const c = v + omega * x;
  return { x: (x + c * dt) * e, v: (v - omega * c * dt) * e };
}

type Win = { a: number; b: number };

export type DotPaint = { x: number; y: number; scale: number; opacity: number; grow: number; draw: number; mini: number };
export type Paint = { a: number; b: number; y: number; dots: DotPaint[] };

type Dot = { shown: number; grow: number; vGrow: number; draw: number; x: number; v: number; born: number | null };

const toward = (value: number, on: boolean, dt: number, seconds: number) => clamp(value + (on ? dt : -dt) / seconds, 0, 1);

type Config = {
  values: readonly number[];
  events: readonly BrushTimelineEvent[];
  minSpan: number;
  reduced: boolean;
};

class TimelineMotion {
  a: number; b: number; va = 0; vb = 0; ta: number; tb: number;
  omega = OMEGA_KEY;
  springing = false;
  y: number;
  reading: number | null = null;
  dots: Dot[] = [];
  pointer: number | null = null;
  private raf = 0;
  private last = 0;
  private now = 0;

  cfg: Config;
  private paint: (p: Paint) => void;
  private onRest: () => void;

  constructor(cfg: Config, win: Win, paint: (p: Paint) => void, onRest: () => void) {
    this.cfg = cfg;
    this.paint = paint;
    this.onRest = onRest;
    this.a = this.ta = win.a;
    this.b = this.tb = win.b;
    this.y = visibleMax(cfg.values, win.a, win.b);
    this.sync();
  }

  inside(ev: number) {
    const { day } = this.cfg.events[ev];
    return day >= this.a - 0.01 && day <= this.b + 0.01;
  }

  private sync() {
    const { events } = this.cfg;
    if (this.dots.length === events.length) return;
    this.dots = events.map((_, i) => this.dots[i]
      ?? { shown: this.inside(i) ? 1 : 0, grow: 0, vGrow: 0, draw: 0, x: 0, v: 0, born: null });
  }

  get lastDay() {
    return Math.max(1, this.cfg.values.length - 1);
  }

  snapshot(): Paint {
    const { values, events, reduced } = this.cfg;
    this.sync();
    const span = this.b - this.a;
    const dots = this.dots.map((dot, i): DotPaint => {
      const day = clamp(events[i].day + dot.x, this.a, this.b);
      const pop = dot.born === null ? 0 : clamp((this.now - dot.born) / (T_MICRO * 1000), 0, 1);
      const intro = reduced ? clamp((pop * T_MICRO) / T_ENTER, 0, 1) : easeMicro(pop);
      const shown = reduced ? dot.shown : enterEase(dot.shown);
      return {
        x: PLOT_X + ((day - this.a) / span) * PLOT_W,
        y: PLOT_TOP + (1 - valueAt(values, day) / this.y) * (PLOT_H - PLOT_TOP),
        scale: reduced ? 1 : intro * shown,
        opacity: reduced ? intro * shown : 1,
        grow: dot.grow, draw: enterEase(dot.draw), mini: intro,
      };
    });
    return { a: this.a, b: this.b, y: this.y, dots };
  }

  private stepDots(now: number, dt: number) {
    const { events, reduced } = this.cfg;
    this.sync();
    const span = this.b - this.a;
    const limit = (3 * span) / PLOT_W;
    let busy = false;
    this.dots.forEach((dot, i) => {
      const inside = this.inside(i);
      const open = this.reading === i && inside;
      dot.shown = toward(dot.shown, inside, dt, inside ? T_ENTER : T_EXIT);
      dot.draw = toward(dot.draw, open, dt, open ? T_ENTER : T_EXIT);
      if (reduced) {
        dot.grow = toward(dot.grow, open, dt, open ? T_ENTER : T_EXIT);
        dot.vGrow = 0;
      } else {
        const zeta = open ? ZETA_GROW : 1;
        for (let left = dt; left > 0; left -= 1 / 240) {
          const h = Math.min(left, 1 / 240);
          dot.vGrow += (OMEGA_GROW * OMEGA_GROW * (+open - dot.grow) - 2 * zeta * OMEGA_GROW * dot.vGrow) * h;
          dot.grow += dot.vGrow * h;
        }
        if (Math.abs(dot.grow - +open) < 0.002 && Math.abs(dot.vGrow) < 0.02) {
          dot.grow = +open;
          dot.vGrow = 0;
        }
      }
      const lean = open && this.pointer !== null && !reduced ? clamp((this.pointer - events[i].day) * LEAN, -limit, limit) : 0;
      const s = spring(dot.x - lean, dot.v, OMEGA_RING, dt);
      const near = reduced || (Math.abs(s.x) < 0.001 && Math.abs(s.v) < 0.01);
      dot.x = near ? lean : lean + s.x;
      dot.v = near ? 0 : s.v;
      if (!near || dot.shown !== +inside || dot.draw !== +open || dot.grow !== +open
        || (dot.born !== null && now < dot.born + T_MICRO * 1000)) busy = true;
    });
    return busy;
  }

  private frame = (now: number) => {
    const { values, reduced, minSpan } = this.cfg;
    const last = this.lastDay;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = this.now = now;
    let busy = false;
    let rested = false;

    if (this.springing) {
      const sa = spring(this.a - this.ta, this.va, this.omega, dt);
      const sb = spring(this.b - this.tb, this.vb, this.omega, dt);
      this.a = this.ta + sa.x; this.va = sa.v;
      this.b = this.tb + sb.x; this.vb = sb.v;
      if (Math.abs(sa.x) + Math.abs(sb.x) < 0.002 && Math.abs(sa.v) + Math.abs(sb.v) < 0.02) {
        this.a = this.ta; this.b = this.tb; this.va = this.vb = 0;
        this.springing = false;
        rested = true;
      } else busy = true;
    }
    this.a = clamp(this.a, 0, last - minSpan);
    this.b = clamp(this.b, this.a + minSpan, last);

    const top = visibleMax(values, this.a, this.b);
    if (reduced) this.y = top;
    else {
      this.y += (top - this.y) * (1 - Math.exp(-dt / 0.09));
      if (Math.abs(top - this.y) > top * 0.0005) busy = true;
      else this.y = top;
    }

    if (this.stepDots(now, dt)) busy = true;

    this.paint(this.snapshot());
    this.raf = busy ? requestAnimationFrame(this.frame) : 0;
    if (rested) this.onRest();
  };

  kick() {
    if (typeof requestAnimationFrame === "undefined") {
      this.now = typeof performance === "undefined" ? 0 : performance.now();
      this.paint(this.snapshot());
      return;
    }
    if (this.raf) return;
    this.last = this.now = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  set(a: number, b: number) {
    this.springing = false;
    this.va = this.vb = 0;
    this.a = this.ta = a;
    this.b = this.tb = b;
    this.paint(this.snapshot());
    this.kick();
  }

  catch() {
    this.springing = false;
    this.va = this.vb = 0;
    this.ta = this.a;
    this.tb = this.b;
  }

  glide(a: number, b: number, omega: number) {
    this.ta = a;
    this.tb = b;
    this.omega = omega;
    if (this.cfg.reduced || typeof requestAnimationFrame === "undefined") {
      this.springing = false;
      this.a = a; this.b = b; this.va = this.vb = 0;
      this.y = visibleMax(this.cfg.values, a, b);
      this.paint(this.snapshot());
      this.kick();
      this.onRest();
      return;
    }
    this.springing = true;
    this.kick();
  }

  intro() {
    const now = performance.now();
    const order = this.cfg.events.map((ev, i) => ({ i, day: ev.day })).sort((p, q) => p.day - q.day);
    this.sync();
    order.forEach(({ i }, rank) => { this.dots[i].born ??= now + (this.cfg.reduced ? 0 : rank * INTRO_STEP); });
    this.kick();
  }

  read(ev: number | null) {
    const changed = ev !== this.reading;
    this.reading = ev;
    if (ev !== null) {
      this.sync();
      this.dots[ev].born = Math.min(this.dots[ev].born ?? Infinity, performance.now());
    }
    this.kick();
    return changed;
  }

  stop() {
    if (this.raf && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

const NUMBER = /(\d[\d,]*)/;
const shapeOf = (text: string) => text.replace(/\d[\d,]*/g, "#");

function Digits({ text, reduced }: { text: string; reduced: boolean }) {
  const parts = text.split(NUMBER);
  const [seen, setSeen] = useState({ text, dirs: [] as number[] });
  if (seen.text !== text) {
    const before = seen.text.split(NUMBER);
    const dirs = parts.map((part, i) => {
      if (i % 2 === 0 || before[i] === undefined) return 1;
      return Number(part.replace(/,/g, "")) < Number(before[i].replace(/,/g, "")) ? -1 : 1;
    });
    setSeen({ text, dirs });
  }
  const offset = reduced ? "0%" : "62%";
  return parts.map((part, group) => {
    if (group % 2 === 0) return part;
    const dir = seen.dirs[group] ?? 1;
    const chars = Array.from(part);
    return chars.map((char, index) => {
      const slot = `${group}:${chars.length - index}`;
      if (char === ",") return <span key={slot}>,</span>;
      return (
        <span key={slot} className="inline-grid overflow-hidden align-top">
          <AnimatePresence initial={false} custom={dir}>
            <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
              variants={{
                from: (d: number) => ({ y: d > 0 ? offset : "-" + offset, opacity: 0 }),
                to: { y: "0%", opacity: 1 },
                away: (d: number) => ({
                  y: d > 0 ? "-" + offset : offset, opacity: 0,
                  transition: { duration: T_EXIT, ease: EASE_EXIT },
                }),
              }}
              initial="from" animate="to" exit="away"
              transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
              {char}
            </motion.span>
          </AnimatePresence>
        </span>
      );
    });
  });
}

function Roll({ text, reduced }: { text: string; reduced: boolean }) {
  return (
    <span className="relative inline-block">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={shapeOf(text)} className="inline-block"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
          transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
          <Digits text={text} reduced={reduced} />
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Drag = {
  zone: Zone; pointerId: number; trusted: boolean; touch: boolean; startX: number; from: Win; moved: boolean;
  samples: { t: number; pos: number }[]; detach?: () => void;
};

const ZONES: readonly Zone[] = ["window", "start", "end"];
const zoneOf = (el: HTMLElement) => (el.dataset.zone as Zone | undefined) ?? "window";

function localX(el: HTMLElement, clientX: number) {
  const rect = el.getBoundingClientRect();
  const scale = el.offsetWidth && rect.width ? rect.width / el.offsetWidth : 1;
  return (clientX - rect.left) / (scale || 1);
}

export function BrushTimeline({
  values, start, events = [], defaultWindow, unit = "readers a day", minDays = 7,
  format = defaultFormat, onWindowChange, "aria-label": label = "Timeline", className,
}: BrushTimelineProps) {
  const reduced = useReducedMotion();
  const clipId = useId();
  const last = Math.max(1, values.length - 1);
  const minSpan = clamp(minDays - 1, 1, last);
  const [initialWin] = useState<Win>(() => {
    const [a, b] = defaultWindow ?? [0, last];
    const lo = clamp(Math.round(a), 0, last - minSpan);
    return { a: lo, b: clamp(Math.round(b), lo + minSpan, last) };
  });

  const [view, setView] = useState<Win>(initialWin);
  const [paint, setPaint] = useState<Paint>(() => ({ ...initialWin, y: visibleMax(values, initialWin.a, initialWin.b), dots: [] }));
  const [adjusting, setAdjusting] = useState(false);
  const [reading, setReading] = useState<number | null>(null);
  const [focus, setFocus] = useState<Zone | null>(null);
  const [grab, setGrab] = useState<Zone | null>(null);
  const [said, setSaid] = useState("");
  const [near, setNear] = useState<number | null>(null);

  const restRef = useRef<() => void>(() => {});
  const motionRef = useRef<TimelineMotion | null>(null);
  const drag = useRef<Drag | null>(null);
  const previous = useRef<Win | null>(null);
  const keySession = useRef<Win | null>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const brushRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const props = useRef({ format, unit, start, onWindowChange });

  const dayPx = PLOT_W / last;
  const globalMax = Math.max(...values) || 1;
  const miniY = (v: number) => MINI_BASE - (v / globalMax) * (MINI_BASE - MINI_TOP);

  function mo() {
    motionRef.current ??= new TimelineMotion({ values, events, minSpan, reduced }, initialWin, setPaint, () => restRef.current());
    return motionRef.current;
  }

  function target(): Win {
    const m = mo();
    return { a: Math.round(m.ta), b: Math.round(m.tb) };
  }

  function commitView(a: number, b: number) {
    const next = { a: Math.round(a), b: Math.round(b) };
    setView(v => (v.a === next.a && v.b === next.b ? v : next));
  }

  function settleLater() {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      if (drag.current || mo().springing) return;
      keySession.current = null;
      setAdjusting(false);
      const { format: fmt, unit: u, start: s, onWindowChange: cb } = props.current;
      const { a, b } = target();
      setSaid(`${fmt(windowAverage(values, a, b))} ${u}, ${rangeText(s, a, b)}`);
      cb?.(a, b);
    }, SETTLE_MS);
  }

  function glideTo(a: number, b: number, omega = OMEGA_KEY) {
    b = clamp(b, minSpan, last);
    a = clamp(a, 0, b - minSpan);
    commitView(a, b);
    setAdjusting(true);
    window.clearTimeout(settleTimer.current);
    mo().glide(a, b, omega);
  }

  function miniEventAt(x: number, clientY: number, touch: boolean) {
    const rect = brushRef.current!.getBoundingClientRect();
    const y = ((clientY - rect.top) / (rect.height || BRUSH_H)) * BRUSH_H;
    let best: number | null = null;
    let bestDist = MINI_CATCH * (touch ? 1.6 : 1);
    events.forEach((ev, i) => {
      const dist = Math.hypot(ev.day * dayPx - x, miniY(values[ev.day]) - y);
      if (dist <= bestDist) {
        best = i;
        bestDist = dist;
      }
    });
    return best;
  }

  function centerOn(ev: number, from: Win) {
    const span = from.b - from.a;
    const a = clamp(Math.round(events[ev].day - span / 2), 0, last - span);
    if (a !== from.a) previous.current = from;
    keySession.current = null;
    glideTo(a, a + span);
  }

  function remember(from: Win) {
    const now = target();
    if (from.a !== now.a || from.b !== now.b) previous.current = from;
  }

  function endDrag() {
    const d = drag.current;
    drag.current = null;
    d?.detach?.();
    setGrab(null);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const d = drag.current;
      if (d) {
        event.preventDefault();
        event.stopPropagation();
        endDrag();
        if (d.moved) glideTo(d.from.a, d.from.b);
        return;
      }
      if (!brushRef.current?.contains(event.target as Node)) return;
      const back = keySession.current ?? previous.current;
      if (!back) return;
      event.preventDefault();
      event.stopPropagation();
      keySession.current = null;
      previous.current = null;
      const now = target();
      if (back.a !== now.a || back.b !== now.b) glideTo(back.a, back.b);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useEffect(() => () => {
    motionRef.current?.stop();
    window.clearTimeout(settleTimer.current);
    drag.current?.detach?.();
  }, []);

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {},
    end: () => {},
  });

  function onZoneDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      endDrag();
    }
    const el = event.currentTarget;
    const zone = zoneOf(el);
    let detach: (() => void) | undefined;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, false); };
      const cancel = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, true); };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        try {
          if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
        } catch {
        }
      };
    }
    const m = mo();
    const from = target();
    m.catch();
    window.clearTimeout(settleTimer.current);
    drag.current = {
      zone, pointerId: event.pointerId, trusted, touch: event.pointerType === "touch", startX: localX(brushRef.current!, event.clientX),
      from, moved: false, samples: [{ t: event.timeStamp, pos: zone === "end" ? m.b : m.a }], detach,
    };
    keySession.current = null;
    setGrab(zone);
    setNear(null);
  }

  function onMove(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dx = localX(brushRef.current!, event.clientX) - d.startX;
    if (!d.moved && Math.abs(dx) < 2) return;
    if (!d.moved) {
      d.moved = true;
      setAdjusting(true);
    }
    const m = mo();
    const di = dx / dayPx;
    let a = m.a, b = m.b;
    if (d.zone === "start") a = clamp(d.from.a + di, 0, b - minSpan);
    else if (d.zone === "end") b = clamp(d.from.b + di, a + minSpan, last);
    else {
      const span = d.from.b - d.from.a;
      a = clamp(d.from.a + di, 0, last - span);
      b = a + span;
    }
    m.set(a, b);
    d.samples.push({ t: event.timeStamp, pos: d.zone === "end" ? b : a });
    if (d.samples.length > 8) d.samples.shift();
    commitView(a, b);
  }

  function onEnd(event: PointerEvent, cancel: boolean) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    endDrag();
    const m = mo();
    if (cancel) {
      glideTo(d.from.a, d.from.b);
      return;
    }
    const x = localX(brushRef.current!, event.clientX);
    const tapped = !d.moved || (d.touch && Math.abs(x - d.startX) < 6 && event.timeStamp - d.samples[0].t < 300);
    const ev = tapped ? miniEventAt(x, event.clientY, d.touch) : null;
    if (ev !== null) {
      centerOn(ev, d.from);
      return;
    }
    if (!d.moved) {
      glideTo(Math.round(m.a), Math.round(m.b), OMEGA_SNAP);
      return;
    }
    let vel = 0;
    const recent = d.samples.filter(s => event.timeStamp - s.t <= 100);
    if (!reduced && recent.length >= 2 && event.timeStamp - recent[recent.length - 1].t < 60) {
      const s0 = recent[0], s1 = recent[recent.length - 1];
      vel = clamp((s1.pos - s0.pos) / Math.max((s1.t - s0.t) / 1000, 1 / 60), -120, 120);
    }
    const a0 = Math.round(m.a), b0 = Math.round(m.b);
    if (d.zone === "window") {
      const span = Math.round(m.b - m.a);
      const plan = panPlan(m.a, vel, 0, last - span);
      m.va = m.vb = vel;
      previous.current = d.from;
      glideTo(plan.target, plan.target + span, plan.omega);
    } else {
      if (d.zone === "start") m.va = vel;
      else m.vb = vel;
      previous.current = d.from;
      glideTo(a0, b0, OMEGA_SNAP);
    }
  }

  useIsoLayoutEffect(() => {
    handlers.current = { move: onMove, end: onEnd };
    if (motionRef.current) motionRef.current.cfg = { values, events, minSpan, reduced };
    props.current = { format, unit, start, onWindowChange };
    restRef.current = settleLater;
  });

  function onZoneMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.nativeEvent.isTrusted && drag.current && !drag.current.trusted) onMove(event.nativeEvent);
  }
  function onZoneUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.nativeEvent.isTrusted && drag.current && !drag.current.trusted) onEnd(event.nativeEvent, event.type === "pointercancel");
  }

  function onZoneKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const zone = zoneOf(event.currentTarget);
    const step = event.shiftKey ? 7 : 1;
    const deltas: Record<string, number> = {
      ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -7, PageUp: 7,
    };
    const now = target();
    const span = now.b - now.a;
    let next: Win;
    if (event.key in deltas) {
      const d = deltas[event.key];
      if (zone === "start") next = { a: clamp(now.a + d, 0, now.b - minSpan), b: now.b };
      else if (zone === "end") next = { a: now.a, b: clamp(now.b + d, now.a + minSpan, last) };
      else {
        const a = clamp(now.a + d, 0, last - span);
        next = { a, b: a + span };
      }
    } else if (event.key === "Home") {
      next = zone === "end" ? { a: now.a, b: now.a + minSpan } : { a: 0, b: zone === "start" ? now.b : span };
    } else if (event.key === "End") {
      next = zone === "start" ? { a: now.b - minSpan, b: now.b } : { a: zone === "end" ? now.a : last - span, b: last };
    } else return;
    event.preventDefault();
    if (drag.current) return;
    keySession.current ??= now;
    if (next.a === now.a && next.b === now.b) return;
    glideTo(next.a, next.b);
  }

  function onZoneFocus(event: ReactFocusEvent<HTMLDivElement>) {
    let visible = true;
    try {
      visible = event.currentTarget.matches(":focus-visible");
    } catch {
    }
    setFocus(visible ? zoneOf(event.currentTarget) : null);
  }

  function onZoneBlur() {
    setFocus(null);
    keySession.current = null;
  }

  function onBrushMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || drag.current) return;
    setNear(miniEventAt(localX(brushRef.current!, event.clientX), event.clientY, false));
  }

  function onTrackDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const x = localX(brushRef.current!, event.clientX);
    const ev = miniEventAt(x, event.clientY, event.pointerType === "touch");
    if (ev !== null) {
      centerOn(ev, target());
      return;
    }
    const now = target();
    const span = now.b - now.a;
    const a = clamp(Math.round(x / dayPx - span / 2), 0, last - span);
    if (a === now.a) return;
    remember(now);
    keySession.current = null;
    previous.current = now;
    glideTo(a, a + span);
  }

  function resetWindow() {
    const now = target();
    if (now.a === 0 && now.b === last) return;
    keySession.current = null;
    previous.current = now;
    glideTo(0, last);
  }

  function restore() {
    endDrag();
    show(null);
    keySession.current = null;
    previous.current = null;
    const now = target();
    if (now.a !== initialWin.a || now.b !== initialWin.b) glideTo(initialWin.a, initialWin.b);
  }

  function show(ev: number | null) {
    if (!mo().read(ev)) return;
    setReading(ev);
    if (ev !== null) setSaid(`${format(values[events[ev].day])} ${events[ev].label}`);
  }

  function readAt(clientX: number, touch: boolean) {
    const el = chartRef.current;
    if (!el || drag.current) return;
    const m = mo();
    const span = m.b - m.a;
    const day = m.a + ((localX(el, clientX) - PLOT_X) / PLOT_W) * span;
    m.pointer = day;
    const px = PLOT_W / span;
    const current = m.reading;
    let best: number | null = null;
    let bestDist = Infinity;
    events.forEach((ev, i) => {
      if (ev.day < m.a - 0.01 || ev.day > m.b + 0.01) return;
      const dist = Math.abs(ev.day - day) * px;
      const reach = (i === current ? RELEASE : CATCH) * (touch ? 1.4 : 1);
      if (dist <= reach && dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    });
    show(best);
  }

  function leaveChart(event: ReactPointerEvent<HTMLDivElement>) {
    mo().pointer = null;
    if (event.pointerType === "touch" && event.type === "pointerleave") mo().kick();
    else show(null);
  }

  useEffect(() => {
    if (reading === null) return;
    const away = (event: PointerEvent) => {
      if (event.pointerType === "touch" && !chartRef.current?.contains(event.target as Node)) show(null);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  });

  useEffect(() => {
    let timer: number | undefined;
    const start = () => { timer = window.setTimeout(() => mo().intro(), INTRO_MS); };
    const el = chartRef.current;
    if (typeof IntersectionObserver === "undefined" || !el) {
      start();
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    }, { threshold: 0.5 });
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  const span = paint.b - paint.a;
  const xOf = (i: number) => PLOT_X + ((i - paint.a) / span) * PLOT_W;
  const yOf = (v: number) => PLOT_TOP + (1 - v / paint.y) * (PLOT_H - PLOT_TOP);
  const lo = Math.max(0, Math.floor(paint.a));
  const hi = Math.min(last, Math.ceil(paint.b));
  let line = "";
  for (let i = lo; i <= hi; i++) line += `${i === lo ? "M" : "L"}${xOf(i).toFixed(2)} ${yOf(values[i]).toFixed(2)}`;
  const area = `${line}V${PLOT_H}H${xOf(lo).toFixed(2)}Z`;

  let mini = "";
  values.forEach((v, i) => {
    mini += `${i ? "L" : "M"}${(i * dayPx).toFixed(2)} ${miniY(v).toFixed(2)}`;
  });

  const fa = paint.a * dayPx;
  const fb = paint.b * dayPx;
  const reach = clamp((fb - fa - 10) / 3, 3, 10);
  const startCenter = fa + 5;
  const endCenter = fb - 5;

  const event = reading !== null ? events[reading] : null;
  const days = view.b - view.a + 1;
  const range = rangeText(start, view.a, view.b);
  let big: string, small: string;
  if (event) {
    big = format(values[event.day]);
    small = event.label;
  } else if (adjusting) {
    big = `${days} days`;
    small = range;
  } else {
    big = format(windowAverage(values, view.a, view.b));
    small = unit;
  }

  const zone = "absolute top-[-3px] h-[42px] touch-none outline-none";
  const zoneHandlers = {
    tabIndex: 0, role: "slider" as const,
    onPointerDown: onZoneDown, onPointerMove: onZoneMove, onPointerUp: onZoneUp, onPointerCancel: onZoneUp,
    onKeyDown: onZoneKey, onFocus: onZoneFocus, onBlur: onZoneBlur, onDoubleClick: resetWindow,
  };

  return (
    <div role="group" aria-label={label} onReset={restore}
      data-brush-timeline={reading !== null ? "reading" : adjusting ? "adjusting" : "rest"}
      data-title-text={`${big} ${small}`}
      className={cn("relative font-sans text-dl-ink-primary tabular-nums select-none", className)}
      style={{ width: WIDTH, height: HEIGHT }}>
      <span className="sr-only" role="status">{said}</span>

      <div aria-hidden className="absolute top-0 left-[2px] flex h-9 items-baseline gap-2 whitespace-pre">
        <span data-title="" className="text-[30px] leading-9 font-semibold tracking-[-1px]">
          <Roll text={big} reduced={reduced} />
        </span>
        <motion.span data-subtitle="" layout={reduced ? false : "position"}
          transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
          className="text-[15px] leading-[18px] text-dl-ink-muted">
          <Roll text={small} reduced={reduced} />
        </motion.span>
      </div>

      <div ref={chartRef} data-chart=""
        className="absolute left-[2px] touch-pan-y"
        style={{ top: 62, width: PLOT_W, height: PLOT_H }}
        onPointerMove={e => readAt(e.clientX, e.pointerType === "touch")}
        onPointerDown={e => readAt(e.clientX, e.pointerType === "touch")}
        onPointerLeave={leaveChart} onPointerCancel={leaveChart}>
        <svg aria-hidden width={PLOT_W + 2.25} height={PLOT_H} className="pointer-events-none absolute top-0 left-0 overflow-visible">
          <defs>
            <clipPath id={clipId}>
              <rect x={0} y={-12} width={PLOT_W + 2.25} height={PLOT_H + 12} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${clipId})`}>
            <path data-area="" d={area} fill="currentColor" opacity={0.05} />
            <path data-line="" d={line} fill="none" stroke="currentColor" strokeWidth={2.25}
              strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {paint.dots.map((dot, i) => {
            if (dot.scale < 0.01 || dot.opacity < 0.01) return null;
            const ring = reduced ? Math.round(dot.grow) : dot.grow;
            const size = (key: "r" | "stroke") => (DOT[key] + (RING[key] - DOT[key]) * ring) * dot.scale;
            const under = dot.y + size("r") + 2;
            return (
              <g key={i} data-dot={i} data-ring={reading === i ? i : undefined} opacity={dot.opacity}>
                {dot.draw > 0 && (
                  <line data-drop="" x1={dot.x} x2={dot.x} y1={under} y2={under + Math.max(0, PLOT_H - under) * (reduced ? 1 : dot.draw)}
                    opacity={reduced ? dot.draw : Math.min(1, dot.draw * 4)}
                    stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeDasharray="1 4.98" />
                )}
                <circle cx={dot.x} cy={dot.y} r={size("r")} fill="var(--dl-bg-canvas)" stroke="currentColor" strokeWidth={size("stroke")}
                  opacity={reduced ? Math.abs(2 * dot.grow - 1) : 1} />
              </g>
            );
          })}
        </svg>
        {events.map((ev, i) => {
          const inside = ev.day >= paint.a - 0.01 && ev.day <= paint.b + 0.01;
          return (
            <button key={i} type="button" tabIndex={inside ? 0 : -1}
              aria-label={`${format(values[ev.day])} ${ev.label}, ${monthDay.format(dayDate(start, ev.day))}`}
              className="pointer-events-none absolute top-0 left-0 size-6 rounded-full outline-none focus-visible:shadow-[var(--dl-focus-ring)]"
              style={{
                transform: inside ? `translate(${xOf(ev.day) - 12}px, ${yOf(values[ev.day]) - 12}px)` : "none",
                visibility: inside ? "visible" : "hidden",
              }}
              onFocus={() => show(i)} onBlur={() => show(null)} />
          );
        })}
      </div>

      <div ref={brushRef} data-brush=""
        className={cn("absolute left-[2px] touch-none rounded-[10px] bg-dl-canvas", near !== null && "cursor-pointer")}
        style={{ top: 202, width: PLOT_W, height: BRUSH_H }}
        onPointerDown={onTrackDown} onPointerMove={onBrushMove} onPointerLeave={() => setNear(null)} onDoubleClick={resetWindow}>
        <svg aria-hidden width={PLOT_W} height={BRUSH_H} className="pointer-events-none absolute inset-0 overflow-visible">
          <path d={mini} fill="none" stroke="var(--dl-ink-faint)" strokeWidth={1.5} strokeLinejoin="round" />
          {paint.dots.map((dot, i) => dot.mini > 0 && (
            <circle key={i} data-mini-dot={i} cx={events[i].day * dayPx} cy={miniY(values[events[i].day])} r={MINI_DOT}
              fill="currentColor" opacity={reduced ? dot.mini : 1}
              className="origin-center transition-transform duration-dl-press ease-dl-press [transform-box:fill-box] motion-reduce:transition-none"
              style={{ transform: `scale(${(reduced ? 1 : dot.mini) * (near === i ? 1.6 : 1)})` }} />
          ))}
          {focus === "window" && (
            <rect x={fa - 2.5} y={-5.5} width={fb - fa + 5} height={47} rx={13.5} fill="none"
              stroke="var(--dl-focus-halo)" strokeWidth={3} />
          )}
          <rect data-frame="" x={fa + 1} y={-2} width={Math.max(0, fb - fa - 2)} height={40} rx={10}
            fill="none" stroke="currentColor" strokeWidth={2} />
          {focus === "start" && <rect x={fa + 0.5} y={9.5} width={9} height={17} rx={4.5} fill="var(--dl-focus-halo)" />}
          {focus === "end" && <rect x={fb - 9.5} y={9.5} width={9} height={17} rx={4.5} fill="var(--dl-focus-halo)" />}
          <rect x={fa + 3} y={12} width={4} height={12} rx={2} fill="currentColor" />
          <rect x={fb - 7} y={12} width={4} height={12} rx={2} fill="currentColor" />
        </svg>
        {ZONES.map(z => {
          const common = { ...zoneHandlers, "data-zone": z };
          if (z === "window") {
            return (
              <div key={z} {...common} aria-label="Window" aria-valuemin={0} aria-valuemax={last - (view.b - view.a)}
                aria-valuenow={view.a} aria-valuetext={`${range}, ${days} days`}
                className={cn(zone, grab === "window" ? "cursor-grabbing" : near !== null ? "cursor-pointer" : "cursor-grab")}
                style={{ left: startCenter + reach, width: Math.max(0, endCenter - startCenter - 2 * reach) }} />
            );
          }
          const isStart = z === "start";
          const day = isStart ? view.a : view.b;
          const center = isStart ? startCenter : endCenter;
          return (
            <div key={z} {...common} aria-label={isStart ? "Window start" : "Window end"}
              aria-valuemin={isStart ? 0 : view.a + minSpan} aria-valuemax={isStart ? view.b - minSpan : last}
              aria-valuenow={day} aria-valuetext={monthDay.format(dayDate(start, day))}
              className={cn(zone, near !== null && !grab ? "cursor-pointer" : "cursor-ew-resize")}
              style={{ left: center - reach, width: 2 * reach }} />
          );
        })}
      </div>
    </div>
  );
}
