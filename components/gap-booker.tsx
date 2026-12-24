"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface GapBookerBusy {
  start: number;
  end: number;
}

export interface GapBookerProps {
  /** The day, shown under the time, such as "Wednesday, January 6". */
  date: string;
  /** Who the meeting is with. */
  person: { name: string; initials: string };
  /** Busy spans, in minutes after midnight. */
  busy: readonly GapBookerBusy[];
  /** First and last minute of the band. Defaults to 9:00 and 17:00. */
  dayStart?: number;
  dayEnd?: number;
  /** Meeting length in minutes. */
  duration?: number;
  /** The block lands on multiples of this many minutes. */
  step?: number;
  /** Meeting start, in minutes after midnight. Defaults to the first gap that fits. */
  value?: number;
  defaultValue?: number;
  onValueChange?: (start: number) => void;
  booked?: boolean;
  defaultBooked?: boolean;
  onBookedChange?: (booked: boolean) => void;
  className?: string;
}

const TRACK = 352;
const BLOCK_H = 56;
const LIFT = 12;
const BUSY_INSET = 2;
const BLOCK_INSET = 1;
const MICRO_EASE = "linear(0, 0.05, 0.173, 0.335, 0.509, 0.674, 0.817, 0.933, 1.019, 1.076, 1.108, 1.12, 1.116, 1.103, 1.085, 1.064, 1.044, 1.026, 1.011, 1, 0.992, 0.988, 0.986, 0.986, 0.987, 0.989, 0.992, 0.994, 1)";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function formatClock(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`;
}
function spoken(minutes: number) {
  return `${formatClock(minutes)} ${Math.floor(minutes / 60) % 24 < 12 ? "AM" : "PM"}`;
}

export function fittingStarts(busy: readonly GapBookerBusy[], dayStart: number, dayEnd: number, duration: number, step: number) {
  const spans = [...busy].sort((a, b) => a.start - b.start);
  const ranges: [number, number][] = [];
  let cursor = dayStart;
  for (const b of [...spans, { start: dayEnd, end: dayEnd }]) {
    const gapEnd = Math.min(b.start, dayEnd);
    if (gapEnd - cursor >= duration) ranges.push([cursor, gapEnd - duration]);
    cursor = Math.max(cursor, b.end);
  }
  const grid: number[] = [];
  for (const [a, b] of ranges) {
    for (let s = Math.ceil((a - dayStart) / step) * step + dayStart; s <= b; s += step) grid.push(s);
  }
  return { ranges, grid };
}

function nearestInRanges(ranges: readonly [number, number][], raw: number) {
  let best = { at: raw, gap: -1 };
  let distance = Infinity;
  ranges.forEach(([a, b], gap) => {
    const at = clamp(raw, a, b);
    if (Math.abs(at - raw) < distance) {
      distance = Math.abs(at - raw);
      best = { at, gap };
    }
  });
  return best;
}
function nearestInGrid(grid: readonly number[], raw: number) {
  return grid.reduce((best, s) => (Math.abs(s - raw) < Math.abs(best - raw) ? s : best), grid[0] ?? raw);
}

type Spring = { k: number; c: number };
const LIFT_SPRING: Spring = { k: 900, c: 60 };
const DROP_SPRING: Spring = { k: 460, c: 24 };
const SETTLE_SPRING: Spring = { k: 420, c: 34 };
const HOP_SPRING: Spring = { k: 1100, c: 60 };

class BlockMotion {
  x: number;
  y = 0;
  vx = 0;
  vy = 0;
  tx: number;
  ty = 0;
  sx: Spring = SETTLE_SPRING;
  sy: Spring = LIFT_SPRING;
  follow = false;
  hop: { from: number } | null = null;
  private raf = 0;
  private last = 0;

  private el: HTMLElement | null;

  constructor(el: HTMLElement | null, x: number) {
    this.el = el;
    this.x = this.tx = x;
  }

  attach(el: HTMLElement | null) {
    this.el = el;
    this.paint();
  }

  snap() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.x = this.tx;
    this.y = this.ty;
    this.vx = this.vy = 0;
    this.hop = null;
    this.paint();
  }

  kick(instant: boolean) {
    if (instant || typeof requestAnimationFrame === "undefined") return this.snap();
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        if (!this.follow) {
          this.vx += (-this.sx.k * (this.x - this.tx) - this.sx.c * this.vx) * h;
          this.x += this.vx * h;
        }
        this.vy += (-this.sy.k * (this.y - this.ty) - this.sy.c * this.vy) * h;
        this.y += this.vy * h;
      }
      const xDone = this.follow || (Math.abs(this.x - this.tx) < 0.2 && Math.abs(this.vx) < 4);
      const yDone = Math.abs(this.y - this.ty) < 0.1 && Math.abs(this.vy) < 4;
      if (this.hop && xDone) {
        this.hop = null;
      }
      if (xDone && !this.follow) {
        this.x = this.tx;
        this.vx = 0;
      }
      if (yDone) {
        this.y = this.ty;
        this.vy = 0;
      }
      this.paint();
      this.raf = xDone && yDone ? 0 : requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private arc() {
    if (!this.hop) return 0;
    const span = this.tx - this.hop.from;
    if (Math.abs(span) < 1) return 0;
    const p = clamp((this.x - this.hop.from) / span, 0, 1);
    return -8 * Math.sin(Math.PI * p);
  }

  paint() {
    if (this.el) this.el.style.transform = `translate3d(${this.x}px, ${this.y + this.arc()}px, 0)`;
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

function Digit({ digit, fast }: { digit: number; fast: boolean }) {
  return (
    <span className="relative inline-block overflow-hidden"
      style={{ height: 32, letterSpacing: 0, marginRight: "-0.6px", maskImage: "linear-gradient(transparent, #000 22%, #000 78%, transparent)" }}>
      <span className="invisible">0</span>
      <span className="absolute inset-x-0 top-0 flex flex-col items-center"
        style={{
          transform: `translateY(${-digit * 32}px)`,
          transition: `transform ${fast ? "var(--dl-motion-press-duration)" : "var(--dl-motion-travel-duration)"} var(--dl-motion-travel-ease)`,
        }}>
        {Array.from({ length: 10 }, (_, d) => <span key={d} style={{ height: 32 }}>{d}</span>)}
      </span>
    </span>
  );
}

function RollingClock({ minutes, fast }: { minutes: number; fast: boolean }) {
  const chars = [...formatClock(minutes)];
  return (
    <span className="inline-flex">
      {chars.map((char, i) => {
        const key = chars.length - i;
        return /\d/.test(char)
          ? <Digit key={key} digit={Number(char)} fast={fast} />
          : <span key={`s${key}`}>{char}</span>;
      })}
    </span>
  );
}

const GRIP = "M4.5 1.5L4.5 13.5M10.5 1.5L10.5 13.5";
const CHECK = "M2.5 7.5L5.625 10.625M5.625 10.625L12.5 3.75";

export function GapBooker({
  date,
  person,
  busy,
  dayStart = 9 * 60,
  dayEnd = 17 * 60,
  duration = 45,
  step = 15,
  value,
  defaultValue,
  onValueChange,
  booked: bookedProp,
  defaultBooked = false,
  onBookedChange,
  className,
}: GapBookerProps) {
  const reduced = useReducedMotion();
  const titleId = useId();
  const span = Math.max(dayEnd - dayStart, 1);
  const ppm = TRACK / span;
  const { ranges, grid } = useMemo(
    () => fittingStarts(busy, dayStart, dayEnd, duration, step),
    [busy, dayStart, dayEnd, duration, step],
  );

  const [innerValue, setInnerValue] = useState(() => defaultValue ?? grid[0] ?? dayStart);
  const start = value ?? innerValue;
  const [innerBooked, setInnerBooked] = useState(defaultBooked);
  const booked = bookedProp ?? innerBooked;
  const [dragging, setDragging] = useState(false);
  const [announce, setAnnounce] = useState("");

  const toPx = (minutes: number) => (minutes - dayStart) * ppm + BLOCK_INSET;
  const blockW = duration * ppm - BLOCK_INSET * 2;

  const block = useRef<HTMLButtonElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const motionRef = useRef<BlockMotion | null>(null);
  if (motionRef.current === null) motionRef.current = new BlockMotion(null, toPx(start));
  const [firstX] = useState(() => toPx(start));
  const live = useRef({ start, onValueChange, controlled: value !== undefined });
  useIsoLayoutEffect(() => {
    live.current = { start, onValueChange, controlled: value !== undefined };
  });

  const drag = useRef<{
    pointerId: number;
    grab: number;
    origin: number;
    gap: number;
    samples: { t: number; x: number }[];
    release: () => void;
  } | null>(null);
  const focusOrigin = useRef<number | null>(null);

  useIsoLayoutEffect(() => {
    const motion = motionRef.current!;
    motion.attach(block.current);
    return () => motion.stop();
  }, []);

  function setStart(next: number) {
    if (next === live.current.start) return;
    live.current.start = next;
    if (!live.current.controlled) setInnerValue(next);
    live.current.onValueChange?.(next);
  }

  useIsoLayoutEffect(() => {
    const motion = motionRef.current!;
    const at = toPx(start);
    if (drag.current || (motion.tx === at && motion.x === at && motion.y === 0)) return;
    motion.follow = false;
    motion.tx = at;
    motion.ty = 0;
    motion.sx = SETTLE_SPRING;
    motion.kick(reduced);
  });

  function setBooked(next: boolean) {
    if (bookedProp === undefined) setInnerBooked(next);
    onBookedChange?.(next);
    setAnnounce(next ? `Booked ${spoken(start)} to ${spoken(start + duration)}` : "Booking undone");
  }

  function localX(clientX: number) {
    const el = track.current!;
    const rect = el.getBoundingClientRect();
    const scale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
    return (clientX - rect.left) / (scale || 1);
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent) => void } | null>(null);

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (booked || event.button !== 0 || drag.current) return;
    const motion = motionRef.current!;
    const x = localX(event.clientX);
    const el = event.currentTarget;
    const doc = el.ownerDocument;
    const ours = (e: PointerEvent) => e.isTrusted || el.contains(e.target as Node);
    const move = (e: PointerEvent) => { if (ours(e)) handlers.current?.move(e); };
    const end = (e: PointerEvent) => { if (ours(e)) handlers.current?.end(e); };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", end);
    doc.addEventListener("pointercancel", end);
    const pointerId = event.pointerId;
    drag.current = {
      pointerId, grab: x - toPx(start), origin: start, gap: nearestInRanges(ranges, start).gap,
      samples: [{ t: event.timeStamp, x: motion.x }],
      release() {
        doc.removeEventListener("pointermove", move);
        doc.removeEventListener("pointerup", end);
        doc.removeEventListener("pointercancel", end);
        try {
          if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
        } catch {
        }
      },
    };
    if (event.isTrusted) {
      try {
        el.setPointerCapture(pointerId);
      } catch {
      }
    }
    setDragging(true);
    motion.follow = true;
    motion.ty = reduced ? 0 : -LIFT;
    motion.sy = LIFT_SPRING;
    motion.kick(reduced);
  }

  function onPointerMove(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const motion = motionRef.current!;
    const raw = clamp((localX(event.clientX) - d.grab - BLOCK_INSET) / ppm + dayStart, dayStart, dayEnd - duration);
    const fit = nearestInRanges(ranges, raw);
    const at = toPx(fit.at);
    setStart(nearestInGrid(grid, raw));
    motion.tx = at;
    const hopping = fit.gap !== d.gap;
    d.gap = fit.gap;
    if (reduced) {
      motion.follow = true;
      motion.x = at;
      motion.paint();
    } else if (motion.hop || hopping) {
      if (hopping) motion.hop = { from: motion.x };
      motion.follow = false;
      motion.sx = HOP_SPRING;
      motion.kick(false);
    } else {
      motion.follow = true;
      motion.x = at;
      motion.paint();
    }
    if (motion.hop && Math.abs(motion.x - motion.tx) < 1) {
      motion.hop = null;
      motion.follow = true;
    }
    d.samples.push({ t: event.timeStamp, x: motion.x });
    if (d.samples.length > 6) d.samples.shift();
  }

  function land(cancel: boolean) {
    const d = drag.current;
    if (!d) return;
    const motion = motionRef.current!;
    drag.current = null;
    d.release();
    setDragging(false);
    if (cancel) setStart(d.origin);
    const recent = d.samples.filter(s => d.samples[d.samples.length - 1].t - s.t < 80);
    const first = recent[0];
    const lastSample = recent[recent.length - 1];
    const dt = (lastSample.t - first.t) / 1000;
    motion.vx = !cancel && dt > 0 ? clamp((lastSample.x - first.x) / dt, -2400, 2400) : 0;
    motion.follow = false;
    motion.hop = null;
    motion.tx = toPx(live.current.start);
    motion.ty = 0;
    motion.sx = SETTLE_SPRING;
    motion.sy = DROP_SPRING;
    motion.kick(reduced);
  }

  function endDrag(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    land(false);
  }

  useIsoLayoutEffect(() => {
    handlers.current = { move: onPointerMove, end: endDrag };
  });

  useEffect(() => () => drag.current?.release(), []);

  useEffect(() => {
    if (!dragging) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted) land(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (booked) return;
    if (event.key === "Escape") {
      if (drag.current) return land(true);
      if (focusOrigin.current !== null && focusOrigin.current !== start) {
        event.preventDefault();
        setStart(focusOrigin.current);
      }
      return;
    }
    const i = grid.indexOf(nearestInGrid(grid, start));
    const moves: Record<string, number | undefined> = {
      ArrowRight: grid[Math.min(grid.length - 1, start < grid[i] ? i : i + 1)],
      ArrowUp: grid[Math.min(grid.length - 1, start < grid[i] ? i : i + 1)],
      ArrowLeft: grid[Math.max(0, start > grid[i] ? i : i - 1)],
      ArrowDown: grid[Math.max(0, start > grid[i] ? i : i - 1)],
      PageUp: grid[Math.min(grid.length - 1, i + 4)],
      PageDown: grid[Math.max(0, i - 4)],
      Home: grid[0],
      End: grid[grid.length - 1],
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = moves[event.key];
    if (next !== undefined) setStart(next);
  }

  const icon = useRef<SVGSVGElement>(null);
  const wasBooked = useRef(booked);
  useEffect(() => {
    if (wasBooked.current === booked) return;
    wasBooked.current = booked;
    const el = icon.current;
    if (!el?.animate) return;
    el.animate(
      reduced
        ? { opacity: [0, 1] }
        : { transform: booked ? ["scale(.6)", "scale(1)"] : ["scale(.85)", "scale(1)"] },
      { duration: reduced ? 170 : 440, easing: reduced ? "ease-out" : MICRO_EASE },
    );
  }, [booked, reduced]);

  const hours: number[] = [];
  for (let m = dayStart; m <= dayEnd; m += 120) hours.push(m);
  const end = start + duration;
  const landingGap = nearestInRanges(ranges, start).gap;
  const pathTransition = reduced ? undefined : "d var(--dl-motion-travel), stroke-width var(--dl-motion-travel), opacity var(--dl-motion-travel)";

  return (
    <div role="group" aria-labelledby={titleId}
      className={cn("relative flex w-[372px] flex-col px-[10px] font-sans select-none", className)}>
      <div id={titleId} className="flex flex-col">
        <p className="flex h-8 items-center text-[26px] leading-[32px] font-semibold tracking-[-0.6px] whitespace-nowrap text-dl-ink-primary tabular-nums">
          <span className="sr-only">{`${spoken(start)} to ${spoken(end)}`}</span>
          <span aria-hidden="true" className="inline-flex">
            <RollingClock minutes={start} fast={dragging} />
            <span className="whitespace-pre"> to </span>
            <RollingClock minutes={end} fast={dragging} />
          </span>
        </p>
        <p className="text-dl-ui-small text-dl-ink-muted">{date}</p>
      </div>

      <div ref={track} className="relative mt-6 touch-pan-y" style={{ width: TRACK, height: 90 }}>
        {busy.map(b => (
          <span key={`${b.start}-${b.end}`} aria-hidden="true" className="absolute top-0 rounded-[8px] bg-dl-hairline-strong"
            style={{
              left: (clamp(b.start, dayStart, dayEnd) - dayStart) * ppm + BUSY_INSET,
              width: Math.max(0, (clamp(b.end, dayStart, dayEnd) - clamp(b.start, dayStart, dayEnd)) * ppm - BUSY_INSET * 2),
              height: BLOCK_H,
            }} />
        ))}

        <span key={landingGap} aria-hidden="true" data-gap-landing="" data-visible={dragging || undefined}
          className={cn(
            "pointer-events-none absolute top-px left-0 rounded-[9px] border-[1.5px] border-dl-ink-faint bg-dl-canvas",
            "starting:opacity-0",
            dragging ? "opacity-100" : "opacity-0",
          )}
          style={{
            width: blockW,
            height: BLOCK_H - 2,
            transform: `translateX(${toPx(start)}px)`,
            transition: dragging
              ? "transform var(--dl-motion-travel), opacity var(--dl-motion-enter)"
              : "opacity var(--dl-motion-exit)",
          }} />

        <button
          ref={block}
          type="button"
          role="slider"
          aria-label={`Meeting with ${person.name}`}
          aria-valuemin={grid[0] ?? dayStart}
          aria-valuemax={grid[grid.length - 1] ?? dayEnd - duration}
          aria-valuenow={start}
          aria-valuetext={`${spoken(start)} to ${spoken(end)}`}
          aria-orientation="horizontal"
          aria-readonly={booked || undefined}
          data-dragging={dragging || undefined}
          data-booked={booked || undefined}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          onFocus={() => { focusOrigin.current = start; }}
          onBlur={() => { focusOrigin.current = null; }}
          className={cn(
            "dl-focus-ring-offset absolute top-0 left-0 flex touch-none items-center justify-center rounded-[9px] bg-dl-inverse text-dl-ink-inverse outline-none",
            "after:absolute after:-inset-x-2 after:-inset-y-1 after:content-['']",
            booked ? "cursor-default" : dragging ? "cursor-grabbing" : "cursor-grab",
          )}
          style={{ width: blockW, height: BLOCK_H, transform: `translate3d(${firstX}px, 0px, 0)`, zIndex: 1 }}
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[9px]"
            style={{
              boxShadow: "0 14px 11px 0 rgb(0 0 0 / 0.24)",
              opacity: dragging ? 1 : 0,
              transition: dragging ? "opacity var(--dl-motion-enter)" : "opacity var(--dl-motion-exit)",
            }} />
          <svg ref={icon} aria-hidden="true" width="15" height="15" viewBox="0 0 15 15" fill="none" className="relative">
            <path d={booked ? CHECK : GRIP} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"
              strokeWidth={booked ? 1.5625 : 2} opacity={booked ? 1 : 0.5}
              style={{ d: `path("${booked ? CHECK : GRIP}")`, transition: pathTransition } as CSSProperties} />
          </svg>
        </button>

        {hours.map(m => (
          <span key={m} aria-hidden="true"
            className="absolute w-5 text-center text-[12px] leading-[15px] text-dl-ink-faint tabular-nums"
            style={{ top: 66, left: (m - dayStart) * ppm - 10 }}>
            {((Math.floor(m / 60) + 11) % 12) + 1}
          </span>
        ))}
      </div>

      <div className="mt-2.5 flex h-9 items-center justify-between">
        <div className="flex items-center gap-[9px]">
          <span aria-hidden="true" className="flex size-[26px] items-center justify-center rounded-full bg-[#d6d3cd] text-[10px] font-semibold text-[#09090b]">
            {person.initials}
          </span>
          <span className="text-[14px] leading-[17px] font-medium text-dl-ink-primary">{person.name}</span>
        </div>
        <button
          type="button"
          aria-disabled={dragging || undefined}
          onClick={() => { if (!dragging) setBooked(!booked); }}
          className="dl-focus-ring relative grid h-[34px] w-[68px] cursor-pointer place-items-center rounded-full outline-none"
        >
          <span aria-hidden="true" className="absolute inset-0 rounded-full bg-dl-inverse"
            style={{
              opacity: booked ? 0 : dragging ? 0.35 : 1,
              clipPath: booked ? "inset(8px 0 8px 32px round 999px)" : "inset(0 0 0 0 round 999px)",
              transition: booked
                ? "opacity var(--dl-motion-exit), clip-path var(--dl-motion-exit)"
                : "opacity var(--dl-motion-enter), clip-path var(--dl-motion-enter)",
            }} />
          <span aria-hidden={booked || undefined} className="relative col-start-1 row-start-1 text-[15px] leading-[18px] font-semibold text-dl-ink-inverse"
            style={{
              opacity: booked ? 0 : 1,
              transition: booked ? "opacity var(--dl-motion-exit)" : "opacity var(--dl-motion-enter) var(--dl-motion-exit-duration)",
            }}>
            Book
          </span>
          <span aria-hidden={!booked || undefined} className="relative col-start-1 row-start-1 justify-self-end text-[14px] leading-[17px] font-medium text-dl-ink-secondary"
            style={{
              opacity: booked ? 1 : 0,
              transition: booked ? "opacity var(--dl-motion-enter) var(--dl-motion-exit-duration)" : "opacity var(--dl-motion-exit)",
            }}>
            Undo
          </span>
        </button>
      </div>
      <span aria-live="polite" className="sr-only">{announce}</span>
    </div>
  );
}
