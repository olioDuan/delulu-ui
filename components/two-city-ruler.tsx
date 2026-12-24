"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TwoCityRulerCity {
  name: string;
  /** Minutes east of UTC, such as -300 for New York in winter and 480 for Shanghai. */
  utcOffset: number;
}

export interface TwoCityRulerProps {
  /** The first city drives the ruler. Put the city that is ahead second: it is the one that reads "next day". */
  cities: readonly [TwoCityRulerCity, TwoCityRulerCity];
  /** Minutes after midnight in the first city, on the `step` grid. */
  value?: number;
  defaultValue?: number;
  /** Called with the quarter hour the ruler is heading for, on release and on each key press. */
  onValueChange?: (minutes: number) => void;
  /** The ruler's range, in the first city's minutes. Defaults to one day, 0:00 to 23:45. */
  min?: number;
  max?: number;
  /** Where the ruler settles and how far an arrow key moves it. */
  step?: number;
  /** Local waking hours, in minutes after midnight, for both cities. Defaults to 7:00 to 23:00. */
  awake?: readonly [number, number];
  className?: string;
}

const RULER_W = 368;
const RULER_H = 54;
const CENTER = RULER_W / 2;
const MID_Y = RULER_H / 2;
const TICK_MINUTES = 15;
const TICK_GAP = 9.3;
const PPM = TICK_GAP / TICK_MINUTES;
const REACH = 185;
const POOL = Math.ceil((2 * REACH) / TICK_GAP) + 1;
const MINOR = { h: 14, o: 0.35 };
const MAJOR = { h: 26, o: 0.87 };
const BAND_POOL = 4;
const BAND_RADIUS = 10;

const DIGIT_H = 40;
const SUFFIX_H = 18;
const ASLEEP_TIME = 0.16;
const ASLEEP_SUFFIX = 0.28;

const GLIDE_TAU = 0.34;
const MAX_SPEED = 4200 / PPM;
const OMEGA_MIN = 2.4;
const OMEGA_MAX = 30;
const OMEGA_KEY = 15;
const OMEGA_RESET = 11;
const RUBBER = 0.55;
const RUBBER_REACH = 120;

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const mod = (n: number, m: number) => ((n % m) + m) % m;

export function tickShape(d: number, major: boolean) {
  const base = major ? MAJOR : MINOR;
  const r = d / CENTER;
  const h = base.h * (1 - 0.47 * r * r);
  const o = base.o * Math.max(0, 1 - d / 210) * clamp((REACH - d) / 9, 0, 1);
  return { h: Math.max(0, h), o };
}

export function sharedAwake(delta: number, awake: readonly [number, number]) {
  const local = (shift: number) => {
    const [s, e] = awake;
    const parts: [number, number][] = s < e ? [[s, e]] : [[s, 1440], [0, e]];
    const out: [number, number][] = [];
    for (let n = -2; n <= 3; n++) for (const [a, b] of parts) out.push([a - shift + n * 1440, b - shift + n * 1440]);
    return out;
  };
  const first = local(0);
  const second = local(delta);
  const spans: [number, number][] = [];
  for (const [a1, b1] of first) {
    for (const [a2, b2] of second) {
      const a = Math.max(a1, a2);
      const b = Math.min(b1, b2);
      if (b > a && a >= 0 && a < 1440) spans.push([a, b]);
    }
  }
  return spans.sort((x, y) => x[0] - y[0]);
}

export function isAwake(local: number, awake: readonly [number, number]) {
  const m = mod(local, 1440);
  const [s, e] = awake;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

export function clockParts(local: number) {
  const m = mod(Math.round(local), 1440);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return { hour: ((h + 11) % 12) + 1, minute: mm, suffix: h < 12 ? "AM" : "PM" } as const;
}

function spoken(local: number) {
  const { hour, minute, suffix } = clockParts(local);
  return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function glidePlan(pos: number, vel: number, snap: (m: number) => number) {
  const target = snap(pos + vel * GLIDE_TAU);
  const distance = target - pos;
  let omega = OMEGA_KEY;
  if (Math.abs(vel) > 1 && Math.sign(distance) === Math.sign(vel) && Math.abs(distance) > 0.01) {
    omega = clamp(vel / distance, OMEGA_MIN, OMEGA_MAX);
  }
  return { target, omega };
}

class RulerMotion {
  pos: number;
  vel = 0;
  target: number;
  omega = OMEGA_KEY;
  dragging = false;
  private raf = 0;
  private last = 0;

  private paint: (pos: number) => void;
  private onRest: () => void;

  constructor(pos: number, paint: (pos: number) => void, onRest: () => void) {
    this.paint = paint;
    this.onRest = onRest;
    this.pos = this.target = pos;
  }

  get moving() {
    return this.raf !== 0;
  }

  set(pos: number) {
    this.stop();
    this.pos = pos;
    this.vel = 0;
    this.paint(pos);
  }

  jump(target: number) {
    this.stop();
    this.target = this.pos = target;
    this.vel = 0;
    this.paint(target);
    this.onRest();
  }

  glide(target: number, omega: number, instant: boolean) {
    this.target = target;
    this.omega = omega;
    if (instant || typeof requestAnimationFrame === "undefined") return this.jump(target);
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      const w = this.omega;
      for (let i = 0; i < n; i++) {
        this.vel += (-w * w * (this.pos - this.target) - 2 * w * this.vel) * h;
        this.pos += this.vel * h;
      }
      if (Math.abs(this.pos - this.target) * PPM < 0.1 && Math.abs(this.vel) * PPM < 6) {
        this.raf = 0;
        this.pos = this.target;
        this.vel = 0;
        this.paint(this.pos);
        this.onRest();
        return;
      }
      this.paint(this.pos);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

function Roller({ glyph, dir, fast, reduced, height, sizer, className }: {
  glyph: string; dir: number; fast: boolean; reduced: boolean; height: number; sizer: string; className?: string;
}) {
  const a = useRef<HTMLSpanElement>(null);
  const b = useRef<HTMLSpanElement>(null);
  const state = useRef<{ p: number; v: number; t: number; glyphs: Map<number, string>; raf: number; last: number } | null>(null);
  if (state.current === null) state.current = { p: 0, v: 0, t: 0, glyphs: new Map([[0, glyph]]), raf: 0, last: 0 };
  const [initialGlyph] = useState(glyph);
  const opts = useRef({ fast, reduced });
  useIsoLayoutEffect(() => {
    opts.current = { fast, reduced };
  });

  useIsoLayoutEffect(() => {
    const s = state.current!;
    const paint = () => {
      const base = Math.floor(s.p);
      const f = s.p - base;
      if (a.current) {
        a.current.textContent = s.glyphs.get(base) ?? "";
        a.current.style.transform = f ? `translateY(${-f * height}px)` : "";
      }
      if (b.current) {
        b.current.textContent = f ? s.glyphs.get(base + 1) ?? "" : "";
        b.current.style.transform = `translateY(${(1 - f) * height}px)`;
      }
    };
    if (s.glyphs.get(s.t) === glyph) return;
    s.t += dir >= 0 ? 1 : -1;
    s.glyphs.set(s.t, glyph);
    for (const k of s.glyphs.keys()) if (k < Math.min(s.p, s.t) - 2 || k > Math.max(s.p, s.t) + 2) s.glyphs.delete(k);
    if (opts.current.reduced || typeof requestAnimationFrame === "undefined") {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.p = s.t;
      s.v = 0;
      return paint();
    }
    if (Math.abs(s.t - s.p) > 2) s.p = s.t - 2 * Math.sign(s.t - s.p);
    if (s.raf) return;
    s.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - s.last) / 1000);
      s.last = now;
      const w = opts.current.fast ? 44 : 26;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        s.v += (-w * w * (s.p - s.t) - 2 * w * s.v) * h;
        s.p += s.v * h;
      }
      if (Math.abs(s.p - s.t) < 0.002 && Math.abs(s.v) < 0.05) {
        s.p = s.t;
        s.v = 0;
        s.raf = 0;
        return paint();
      }
      paint();
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }, [glyph]);

  useEffect(() => () => cancelAnimationFrame(state.current?.raf ?? 0), []);

  return (
    <span className={cn("relative inline-block overflow-hidden", className)}
      style={{ height, maskImage: "linear-gradient(transparent, #000 18%, #000 82%, transparent)" }}>
      <span className="invisible block" style={{ height, lineHeight: `${height}px` }}>{sizer}</span>
      <span ref={a} className="absolute inset-x-0 top-0 block" style={{ height, lineHeight: `${height}px` }}>{initialGlyph}</span>
      <span ref={b} className="absolute inset-x-0 top-0 block" style={{ height, lineHeight: `${height}px`, transform: `translateY(${height}px)` }} />
    </span>
  );
}

const DIGIT = "text-center tabular-nums";
const TRACK = "-ml-[1.3px]";

function Clock({ local, dir, fast, reduced, align, asleep }: {
  local: number; dir: number; fast: boolean; reduced: boolean; align: "start" | "end"; asleep: boolean;
}) {
  const { hour, minute, suffix } = clockParts(local);
  const tens = hour >= 10;
  const tensRef = useRef<HTMLSpanElement>(null);
  const [tensW, setTensW] = useState(0);
  useIsoLayoutEffect(() => {
    const measure = () => setTensW(tensRef.current?.offsetWidth ?? 0);
    measure();
    document.fonts?.ready.then(measure, () => {});
  }, []);
  const shift = fast ? "var(--dl-motion-press)" : "var(--dl-motion-travel)";
  return (
    <span data-clock="" data-asleep={asleep || undefined} className="relative flex items-start text-[34px] leading-[40px] font-semibold text-dl-ink-primary tabular-nums">
      <span className="relative flex items-start"
        style={{
          transform: `translateX(${align === "start" && tens ? tensW - 1.3 : 0}px)`,
          transition: `transform ${shift}`,
        }}>
        <span ref={tensRef} className="absolute top-0 right-full"
          style={{
            marginRight: -1.3,
            opacity: tens ? (asleep ? ASLEEP_TIME : 1) : 0,
            transition: `opacity ${tens ? "var(--dl-motion-enter)" : "var(--dl-motion-exit)"}`,
          }}>
          1
        </span>
        <span className="flex items-start" style={{ opacity: asleep ? ASLEEP_TIME : 1, transition: "opacity var(--dl-motion-enter)" }}>
          <Roller glyph={String(hour % 10)} dir={dir} fast={fast} reduced={reduced} height={DIGIT_H} sizer="0" className={DIGIT} />
          <span className={TRACK}>:</span>
          <Roller glyph={String(Math.floor(minute / 10))} dir={dir} fast={fast} reduced={reduced} height={DIGIT_H} sizer="0"
            className={cn(DIGIT, TRACK)} />
          <Roller glyph={String(minute % 10)} dir={dir} fast={fast} reduced={reduced} height={DIGIT_H} sizer="0"
            className={cn(DIGIT, TRACK)} />
        </span>
        <span className="ml-[5px] flex items-start" style={{ opacity: asleep ? ASLEEP_SUFFIX : 1, transition: "opacity var(--dl-motion-enter)" }}>
          <Roller glyph={suffix} dir={dir} fast={fast} reduced={reduced} height={SUFFIX_H} sizer="AM"
            className="mt-[18px] text-[15px] font-medium text-dl-ink-muted" />
        </span>
      </span>
    </span>
  );
}

function CityName({ name, nextDay, align }: { name: string; nextDay: boolean; align: "start" | "end" }) {
  const suffix = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  useIsoLayoutEffect(() => {
    const measure = () => setW(suffix.current?.offsetWidth ?? 0);
    measure();
    document.fonts?.ready.then(measure, () => {});
  }, []);
  const motion = nextDay ? "var(--dl-motion-enter)" : "var(--dl-motion-exit)";
  const end = align === "end";
  return (
    <span data-next-day={nextDay || undefined} className="relative block text-[14px] leading-[17px] whitespace-nowrap text-dl-ink-muted">
      <span className="relative inline-block"
        style={{ transform: `translateX(${end && nextDay ? -w : 0}px)`, transition: `transform ${motion}` }}>
        {name}
        {!end && (
          <span ref={suffix} className="absolute top-0 left-full"
            style={{
              opacity: nextDay ? 1 : 0,
              clipPath: nextDay ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
              transition: `opacity ${motion}, clip-path ${motion}`,
            }}>
            , next day
          </span>
        )}
      </span>
      {end && (
        <span ref={suffix} className="absolute top-0 right-0"
          style={{
            opacity: nextDay ? 1 : 0,
            clipPath: nextDay ? "inset(0 0 0 0)" : "inset(0 0 0 100%)",
            transition: `opacity ${motion}, clip-path ${motion}`,
          }}>
          , next day
        </span>
      )}
    </span>
  );
}

function tickAt(i: number, pos: number) {
  const k0 = Math.ceil((pos - REACH / PPM) / TICK_MINUTES);
  const minute = (k0 + i) * TICK_MINUTES;
  const x = CENTER + (minute - pos) * PPM;
  const { h, o } = tickShape(Math.abs(x - CENTER), mod(minute, 60) === 0);
  return { x, y1: MID_Y - h / 2, y2: MID_Y + h / 2, o };
}

function bandsAt(pos: number, spans: readonly [number, number][]) {
  const out: { x: number; w: number }[] = [];
  const day = Math.floor(pos / 1440);
  for (let n = day - 1; n <= day + 1; n++) {
    for (const [a, b] of spans) {
      const x = CENTER + (a + n * 1440 - pos) * PPM;
      const w = (b - a) * PPM;
      if (x < RULER_W && x + w > 0) out.push({ x, w });
    }
  }
  return out.slice(0, BAND_POOL);
}

export function TwoCityRuler({
  cities,
  value,
  defaultValue,
  onValueChange,
  min = 0,
  max = 1440 - 15,
  step = 15,
  awake = [7 * 60, 23 * 60],
  className,
}: TwoCityRulerProps) {
  const reduced = useReducedMotion();
  const [first, second] = cities;
  const delta = second.utcOffset - first.utcOffset;
  const [awakeStart, awakeEnd] = awake;
  const spans = useMemo(() => sharedAwake(delta, [awakeStart, awakeEnd]), [delta, awakeStart, awakeEnd]);
  const snap = (m: number) => clamp(Math.round(m / step) * step, min, max);

  const [inner, setInner] = useState(() => snap(defaultValue ?? 9 * 60 + 30));
  const current = value ?? inner;
  const [shown, setShown] = useState(current);
  const [dir, setDir] = useState(1);
  const [fast, setFast] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [announce, setAnnounce] = useState("");

  const ruler = useRef<HTMLDivElement>(null);
  const ticks = useRef<(SVGLineElement | null)[]>([]);
  const bands = useRef<(SVGRectElement | null)[]>([]);
  const live = useRef({ shown: current, spans, announce: false });

  function paint(pos: number) {
    for (let i = 0; i < POOL; i++) {
      const el = ticks.current[i];
      if (!el) continue;
      const t = tickAt(i, pos);
      el.setAttribute("x1", String(t.x));
      el.setAttribute("x2", String(t.x));
      el.setAttribute("y1", String(t.y1));
      el.setAttribute("y2", String(t.y2));
      el.setAttribute("opacity", String(t.o));
    }
    const visible = bandsAt(pos, live.current.spans);
    for (let i = 0; i < BAND_POOL; i++) {
      const el = bands.current[i];
      if (!el) continue;
      const band = visible[i];
      el.setAttribute("x", String(band ? band.x : -999));
      el.setAttribute("width", String(band ? band.w : 0));
    }
    const minute = clamp(Math.round(pos / step) * step, min, max);
    if (minute !== live.current.shown) {
      setDir(minute > live.current.shown ? 1 : -1);
      live.current.shown = minute;
      setShown(minute);
    }
  }

  const motionRef = useRef<RulerMotion | null>(null);
  if (motionRef.current === null) {
    motionRef.current = new RulerMotion(current, pos => paintRef.current(pos), () => restRef.current());
  }
  const paintRef = useRef(paint);
  const restRef = useRef(() => {});
  const [initial] = useState(() => ({
    ticks: Array.from({ length: POOL }, (_, i) => tickAt(i, current)),
    bands: Array.from({ length: BAND_POOL }, (_, i) => bandsAt(current, spans)[i]),
  }));

  const props = useRef({ onValueChange, controlled: value !== undefined, reduced });
  useIsoLayoutEffect(() => {
    paintRef.current = paint;
    live.current.spans = spans;
    restRef.current = () => {
      setFast(false);
      if (live.current.announce) {
        live.current.announce = false;
        setAnnounce(valueText(motionRef.current!.target));
      }
    };
    props.current = { onValueChange, controlled: value !== undefined, reduced };
  });

  useIsoLayoutEffect(() => {
    paint(motionRef.current!.pos);
  }, [spans]);

  function valueText(minutes: number) {
    const b = minutes + delta;
    const nextDay = Math.floor(b / 1440) - Math.floor(minutes / 1440) === 1;
    return `${spoken(minutes)} in ${first.name}, ${spoken(b)}${nextDay ? " next day" : ""} in ${second.name}`;
  }

  function commit(next: number) {
    if (!props.current.controlled) setInner(next);
    lastValue.current = next;
    if (next !== committed.current) {
      committed.current = next;
      props.current.onValueChange?.(next);
    }
  }
  const committed = useRef(current);
  const lastValue = useRef(current);

  useIsoLayoutEffect(() => {
    if (current === lastValue.current) return;
    lastValue.current = current;
    committed.current = current;
    const motion = motionRef.current!;
    if (drag.current || motion.target === current) return;
    motion.glide(current, OMEGA_RESET, reduced);
  });

  const drag = useRef<{
    pointerId: number;
    trusted: boolean;
    startX: number;
    startPos: number;
    origin: number;
    caught: boolean;
    moved: boolean;
    samples: { t: number; pos: number }[];
    detach?: () => void;
  } | null>(null);
  const focusOrigin = useRef<number | null>(null);

  function localX(clientX: number) {
    const el = ruler.current!;
    const rect = el.getBoundingClientRect();
    const scale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
    return (clientX - rect.left) / (scale || 1);
  }

  function rubber(raw: number) {
    const band = (over: number) => (over * RUBBER * RUBBER_REACH) / (RUBBER_REACH + RUBBER * over);
    if (raw < min) return min - band(min - raw);
    if (raw > max) return max + band(raw - max);
    return raw;
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {},
    end: () => {},
  });

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const motion = motionRef.current!;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      drag.current.detach?.();
      drag.current = null;
    }
    const el = event.currentTarget;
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
    const caught = motion.moving;
    motion.stop();
    motion.vel = 0;
    drag.current = {
      pointerId: event.pointerId, trusted, startX: localX(event.clientX), startPos: motion.pos,
      origin: committed.current, caught, moved: false, samples: [{ t: event.timeStamp, pos: motion.pos }], detach,
    };
    motion.dragging = true;
  }

  function onMove(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const dx = localX(event.clientX) - d.startX;
    if (!d.moved && Math.abs(dx) > 3) {
      d.moved = true;
      setDragging(true);
      setFast(true);
    }
    const pos = rubber(d.startPos - dx / PPM);
    motionRef.current!.set(pos);
    d.samples.push({ t: event.timeStamp, pos });
    if (d.samples.length > 8) d.samples.shift();
  }

  function finish(event: { timeStamp: number; clientX: number } | null, cancel: "pointer" | "escape" | false) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach?.();
    setDragging(false);
    const motion = motionRef.current!;
    motion.dragging = false;
    const instant = props.current.reduced;

    if (cancel === "escape") {
      setFast(false);
      commit(d.origin);
      return motion.glide(d.origin, OMEGA_RESET, instant);
    }

    if (!d.moved && !cancel && event) {
      const target = d.caught ? snap(motion.pos) : snap(d.startPos + (localX(event.clientX) - CENTER) / PPM);
      setFast(d.caught);
      live.current.announce = true;
      commit(target);
      return motion.glide(target, d.caught ? OMEGA_KEY : OMEGA_RESET, instant);
    }

    let vel = 0;
    const now = event?.timeStamp ?? d.samples[d.samples.length - 1].t;
    const recent = d.samples.filter(s => now - s.t <= 100);
    const travelled = Math.abs(motion.pos - d.startPos) * PPM;
    if (cancel !== "pointer" && travelled > 10 && recent.length >= 2 && now - recent[recent.length - 1].t < 60) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max((b.t - a.t) / 1000, 1 / 60);
      vel = clamp((b.pos - a.pos) / dt, -MAX_SPEED, MAX_SPEED);
    }
    if (instant) vel = 0;
    const { target, omega } = glidePlan(motion.pos, vel, snap);
    motion.vel = vel;
    setFast(true);
    live.current.announce = true;
    commit(target);
    motion.glide(target, omega, instant);
  }

  useIsoLayoutEffect(() => {
    handlers.current = {
      move: onMove,
      end: (e, cancel) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        finish(e, cancel ? "pointer" : false);
      },
    };
  });

  const fromElement = (e: ReactPointerEvent) => !e.nativeEvent.isTrusted && drag.current && !drag.current.trusted;

  useEffect(() => () => {
    drag.current?.detach?.();
    motionRef.current?.stop();
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted) finish(null, "escape");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const motion = motionRef.current!;
    if (event.key === "Escape") {
      if (drag.current) {
        event.preventDefault();
        return finish(null, "escape");
      }
      if (focusOrigin.current !== null && focusOrigin.current !== motion.target) {
        event.preventDefault();
        setFast(false);
        commit(focusOrigin.current);
        motion.glide(focusOrigin.current, OMEGA_KEY, props.current.reduced);
      }
      return;
    }
    if (drag.current) return;
    const hour = event.shiftKey ? 60 : step;
    const base = snap(motion.target);
    const moves: Record<string, number> = {
      ArrowRight: base + hour,
      ArrowUp: base + hour,
      ArrowLeft: base - hour,
      ArrowDown: base - hour,
      PageUp: base + 60,
      PageDown: base - 60,
      Home: min,
      End: max,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = clamp(moves[event.key], min, max);
    if (next === motion.target) return;
    setFast(false);
    commit(next);
    motion.glide(next, OMEGA_KEY, props.current.reduced);
  }

  const localA = shown;
  const localB = shown + delta;
  const nextDay = Math.floor(localB / 1440) - Math.floor(localA / 1440) === 1;
  const asleepA = !isAwake(localA, awake);
  const asleepB = !isAwake(localB, awake);
  const settledText = valueText(current);

  return (
    <div className={cn("relative flex w-[400px] flex-col font-sans select-none", className)}>
      <div aria-hidden="true" className="flex h-[62px] items-start justify-between px-6 whitespace-nowrap">
        <div className="flex flex-col items-start gap-[2px]">
          <CityName name={first.name} nextDay={false} align="start" />
          <Clock local={localA} dir={dir} fast={fast} reduced={reduced} align="start" asleep={asleepA} />
        </div>
        <div className="flex flex-col items-end gap-[2px]">
          <CityName name={second.name} nextDay={nextDay} align="end" />
          <Clock local={localB} dir={dir} fast={fast} reduced={reduced} align="end" asleep={asleepB} />
        </div>
      </div>

      <div
        ref={ruler}
        role="slider"
        tabIndex={0}
        aria-label={`Time in ${first.name} and ${second.name}`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={current}
        aria-valuetext={settledText}
        aria-orientation="horizontal"
        data-dragging={dragging || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={e => { if (fromElement(e)) onMove(e.nativeEvent); }}
        onPointerUp={e => { if (fromElement(e) && drag.current!.pointerId === e.pointerId) finish(e.nativeEvent, false); }}
        onPointerCancel={e => { if (fromElement(e) && drag.current!.pointerId === e.pointerId) finish(e.nativeEvent, "pointer"); }}
        onKeyDown={onKeyDown}
        onFocus={() => { focusOrigin.current = committed.current; }}
        onBlur={() => { focusOrigin.current = null; }}
        className={cn(
          "dl-focus-ring relative mx-4 mt-7 touch-pan-y rounded-[10px] text-dl-ink-primary outline-none",
          dragging ? "cursor-grabbing" : "cursor-grab",
        )}
        style={{ width: RULER_W, height: RULER_H }}
      >
        <svg aria-hidden="true" width={RULER_W} height={RULER_H} viewBox={`0 0 ${RULER_W} ${RULER_H}`} className="block">
          {initial.bands.map((band, i) => (
            <rect key={i} ref={el => { bands.current[i] = el; }} x={band ? band.x : -999} y={0}
              width={band ? band.w : 0} height={RULER_H} rx={BAND_RADIUS} fill="var(--dl-bg-canvas)" />
          ))}
          {initial.ticks.map((t, i) => (
            <line key={i} ref={el => { ticks.current[i] = el; }} x1={t.x} x2={t.x} y1={t.y1} y2={t.y2} opacity={t.o}
              stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
          ))}
          <line x1={CENTER} x2={CENTER} y1={2} y2={RULER_H - 2} stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" />
        </svg>
      </div>
      <span aria-live="polite" className="sr-only">{announce}</span>
    </div>
  );
}
