"use client";

import {
  animate, AnimatePresence, motion, useMotionValue, useTransform,
  type AnimationPlaybackControls, type MotionValue,
} from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type PointerEvent,
} from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export type OddsPoint = { value: number; time: string };
export type OddsVote = "yes" | "no";

export interface OddsLineProps {
  /** What people are giving their opinion on. Shown beside the number while nobody is scrubbing. */
  question: string;
  /** Oldest first. The last reading is now. */
  history: readonly OddsPoint[];
  /** How many points a vote pushes the head of the line, up for yes and down for no. */
  swing?: number;
  vote?: OddsVote | null;
  defaultVote?: OddsVote | null;
  onVoteChange?: (vote: OddsVote | null) => void;
  yesLabel?: string;
  noLabel?: string;
  className?: string;
}

const WIDTH = 340;
const HEIGHT = 252;
const CHART_TOP = 64;
const CHART_HEIGHT = 120;
const LINE = 326;
const TOP = 24;
const BOTTOM = 73.25;
const STROKE = 3.5;
const DOT = 14;
const RING = 26;
const FOCUS = 40;
const RING_OUT = 34 / RING;
const BUTTONS_TOP = 204;
const BUTTON_HEIGHT = 48;
const GAP = 8;
const HALF = (WIDTH - GAP) / 2;
const WIDE = 206.8;
const NARROW = WIDTH - GAP - WIDE;
const RADIUS = BUTTON_HEIGHT / 2;
const CHECK = 17;
const CHECK_GAP = 8;

const SPRING_WIDTH = { type: "spring", visualDuration: T_TRAVEL, bounce: 0.12 } as const;
const SPRING_HEAD = { type: "spring", visualDuration: T_TRAVEL + 0.08, bounce: 0.28 } as const;
const SPRING_RETURN = { type: "spring", visualDuration: T_TRAVEL, bounce: 0 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const percent = (v: number) => Math.round(clamp(v, 0, 100));

export function headFor(now: number, vote: OddsVote | null, swing: number) {
  return clamp(now + (vote === "yes" ? swing : vote === "no" ? -swing : 0), 0, 100);
}

export function widthFor(side: OddsVote, vote: OddsVote | null) {
  if (!vote) return HALF;
  return vote === side ? WIDE : NARROW;
}

type Geometry = {
  values: readonly number[];
  step: number;
  y: (v: number) => number;
};

function geometry(history: readonly OddsPoint[]): Geometry {
  const values = history.map((p) => p.value);
  const hi = Math.max(...values);
  const lo = Math.min(...values);
  const span = hi - lo || 1;
  const step = values.length > 1 ? LINE / (values.length - 1) : LINE;
  return { values, step, y: (v) => TOP + ((hi - v) / span) * (BOTTOM - TOP) };
}

export function linePath(g: Geometry, head: number) {
  const last = g.values.length - 1;
  return g.values
    .map((v, i) => `${i ? "L" : "M"}${(i * g.step).toFixed(2)} ${g.y(i === last ? head : v).toFixed(2)}`)
    .join("");
}

export function lineY(g: Geometry, head: number, x: number) {
  const last = g.values.length - 1;
  if (last <= 0) return g.y(head);
  const at = clamp(x / g.step, 0, last);
  const i = Math.min(last - 1, Math.floor(at));
  const t = at - i;
  const a = g.y(i === last ? head : g.values[i]);
  const b = g.y(i + 1 === last ? head : g.values[i + 1]);
  return a + (b - a) * t;
}

function pill(w: number, side: OddsVote, out = 0) {
  const cut = WIDE - w - out;
  const r = RADIUS + out;
  return side === "yes"
    ? `inset(${-out}px ${cut}px ${-out}px ${-out}px round ${r}px)`
    : `inset(${-out}px ${-out}px ${-out}px ${cut}px round ${r}px)`;
}

function Roll({ text, dir, reduced }: { text: string; dir: number; reduced: boolean }) {
  const chars = Array.from(text);
  return chars.map((char, index) => {
    const slot = chars.length - index;
    return /\d/.test(char)
      ? <Digit key={"d" + slot} char={char} dir={dir} reduced={reduced} />
      : <span key={"s" + slot}>{char}</span>;
  });
}

function Digit({ char, dir, reduced }: { char: string; dir: number; reduced: boolean }) {
  const offset = reduced ? "0%" : "62%";
  const cell = useRef<HTMLSpanElement>(null);
  const width = useRef<number | null>(null);
  const easing = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const el = cell.current!;
    const from = easing.current?.playState === "running" ? parseFloat(getComputedStyle(el).width) : width.current;
    easing.current?.cancel();
    const to = parseFloat(getComputedStyle(el).width);
    width.current = to;
    if (reduced || from === null || !el.animate || !(Math.abs(from - to) > 0.1)) return;
    easing.current = el.animate([{ width: `${from}px` }, { width: `${to}px` }],
      { duration: T_ENTER * 1000, easing: `cubic-bezier(${EASE_ENTER.join(",")})` });
  }, [char, reduced]);

  return (
    <span ref={cell} className="relative inline-block h-full align-top" style={{ clipPath: "inset(0 -1em)" }}>
      <span className="invisible">{char}</span>
      <AnimatePresence initial={false} custom={dir}>
        <motion.span key={char} className="absolute top-0 left-0" custom={dir}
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
}

type Scrub = { kind: "pointer"; id: number; touch: boolean } | { kind: "key" };

export function OddsLine({
  question, history, swing = 7, vote: voteProp, defaultVote = null, onVoteChange,
  yesLabel = "Yes", noLabel = "No", className,
}: OddsLineProps) {
  const reduced = useReducedMotion();
  const statusId = useId();
  const g = useMemo(() => geometry(history), [history]);
  const last = history.length - 1;
  const now = history[last]?.value ?? 0;

  const [ownVote, setOwnVote] = useState<OddsVote | null>(defaultVote);
  const vote = voteProp === undefined ? ownVote : voteProp;
  const head = headFor(now, vote, swing);

  const [index, setIndex] = useState<number | null>(null);
  const [said, setSaid] = useState("");

  const shown = index === null || index === last ? head : history[index].value;
  const number = `${percent(shown)}%`;
  const [lastNumber, setLastNumber] = useState(number);
  const [dir, setDir] = useState(1);
  if (lastNumber !== number) {
    setDir(parseInt(number) >= parseInt(lastNumber) ? 1 : -1);
    setLastNumber(number);
  }

  const headMv = useMotionValue(head);
  const x = useMotionValue(LINE);
  const yesW = useMotionValue(widthFor("yes", vote));
  const noW = useTransform(yesW, (w) => WIDTH - GAP - w);
  const geo = useMotionValue(g);
  useEffect(() => geo.set(g), [g, geo]);

  const d = useTransform(() => linePath(geo.get(), headMv.get()));
  const inkClip = useTransform(x, (v) => `inset(-8px ${WIDTH - v}px -8px -8px)`);
  const grayClip = useTransform(x, (v) => `inset(-8px -8px -8px ${v}px)`);
  const dotAt = useTransform(() => `translate(${x.get()}px, ${lineY(geo.get(), headMv.get(), x.get())}px)`);

  const glide = useRef<AnimationPlaybackControls | null>(null);
  const scrub = useRef<Scrub | null>(null);
  const catchUntil = useRef(0);
  const chart = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced) {
      yesW.stop();
      headMv.stop();
      yesW.set(widthFor("yes", vote));
      headMv.set(head);
      return;
    }
    const a = animate(yesW, widthFor("yes", vote), SPRING_WIDTH);
    const b = animate(headMv, head, SPRING_HEAD);
    return () => {
      a.stop();
      b.stop();
    };
  }, [vote, head, reduced, yesW, headMv]);

  useEffect(() => () => glide.current?.stop(), []);

  function moveDot(to: number, how: "set" | "catch" | "key") {
    glide.current?.stop();
    if (how === "set" || reduced) {
      glide.current = null;
      x.set(to);
      return;
    }
    const ms = how === "key" ? T_PRESS * 1000 : catchUntil.current - performance.now();
    glide.current = animate(x, to, { duration: Math.max(0.04, ms / 1000), ease: EASE_PRESS });
  }

  function look(local: number, how: "set" | "catch" | "key") {
    const to = clamp(local, 0, LINE);
    moveDot(to, how);
    setIndex(Math.round(to / g.step));
  }

  function release() {
    if (!scrub.current) return;
    scrub.current = null;
    setIndex(null);
    glide.current?.stop();
    if (reduced) x.set(LINE);
    else glide.current = animate(x, LINE, SPRING_RETURN);
  }

  function localX(event: PointerEvent<HTMLElement>) {
    const el = chart.current!;
    const box = el.getBoundingClientRect();
    const scale = el.offsetWidth && box.width ? box.width / el.offsetWidth : 1;
    return (event.clientX - box.left) / scale;
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    scrub.current = { kind: "pointer", id: event.pointerId, touch: event.pointerType === "touch" };
    catchUntil.current = performance.now() + T_PRESS * 1000;
    look(localX(event), "catch");
  }

  function onEnter(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    begin(event);
  }

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const s = scrub.current;
    if (event.pointerType === "touch") {
      if (s?.kind !== "pointer" || s.id !== event.pointerId) return;
    } else if (s?.kind !== "pointer") {
      return begin(event);
    }
    look(localX(event), performance.now() < catchUntil.current ? "catch" : "set");
  }

  function onDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch" || (scrub.current?.kind === "pointer" && scrub.current.id === event.pointerId)) return;
    begin(event);
  }

  function onUp(event: PointerEvent<HTMLDivElement>) {
    const s = scrub.current;
    if (s?.kind === "pointer" && s.touch && s.id === event.pointerId) release();
  }

  function onLeave() {
    if (scrub.current?.kind === "pointer") release();
  }

  const looking = index !== null;
  const gone = useRef(release);
  useLayoutEffect(() => {
    gone.current = release;
  });
  useEffect(() => {
    if (!looking) return;
    const away = () => {
      if (scrub.current?.kind === "pointer") gone.current();
    };
    const up = (event: globalThis.PointerEvent) => {
      const s = scrub.current;
      if (s?.kind === "pointer" && s.touch && s.id === event.pointerId) gone.current();
    };
    const move = (event: globalThis.PointerEvent) => {
      if (!event.isTrusted || event.pointerType === "touch") return;
      if (!chart.current?.contains(event.target as Node)) away();
    };
    const root = document.documentElement;
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("blur", away);
    root.addEventListener("mouseleave", away);
    return () => {
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("blur", away);
      root.removeEventListener("mouseleave", away);
    };
  }, [looking]);

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const from = index ?? last;
    let to: number | undefined;
    const big = event.shiftKey ? 10 : 1;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") to = from - big;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") to = from + big;
    else if (event.key === "PageDown") to = from - 10;
    else if (event.key === "PageUp") to = from + 10;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = last;
    else if (event.key === "Escape") {
      if (!scrub.current) return;
      event.preventDefault();
      event.stopPropagation();
      release();
      return;
    } else return;
    event.preventDefault();
    to = clamp(to, 0, last);
    if (to === last) {
      if (!scrub.current) return;
      scrub.current = { kind: "key" };
      return release();
    }
    scrub.current = { kind: "key" };
    look(to * g.step, "key");
  }

  function onBlur() {
    if (scrub.current?.kind === "key") release();
  }

  function choose(side: OddsVote) {
    const next = vote === side ? null : side;
    if (voteProp === undefined) setOwnVote(next);
    const label = side === "yes" ? yesLabel : noLabel;
    setSaid(next ? `Voted ${label}, ${percent(headFor(now, next, swing))}%` : `Vote cleared, ${percent(now)}%`);
    onVoteChange?.(next);
  }

  const time = index === null ? history[last]?.time : history[index].time;

  return (
    <div data-odds-line={vote ?? "rest"} data-looking={looking || undefined}
      className={cn("relative font-sans text-dl-ink-primary select-none", className)}
      style={{ width: WIDTH, height: HEIGHT }}>
      <span id={statusId} className="sr-only" role="status">{said}</span>

      <div aria-hidden className="absolute top-0 left-0 flex items-end gap-[10px] whitespace-nowrap">
        <span data-number={number} className="text-[44px] leading-[50px] font-semibold tracking-[-2px] proportional-nums">
          <Roll text={number} dir={dir} reduced={reduced} />
        </span>
        <span className="grid text-[17px] leading-[34px] font-medium text-dl-ink-muted">
          <span className="col-start-1 row-start-1"
            style={{ opacity: looking ? 0 : 1, transition: `opacity ${looking ? "var(--dl-motion-exit)" : "var(--dl-motion-enter)"}` }}>
            {question}
          </span>
          <span data-time="" className="col-start-1 row-start-1"
            style={{ opacity: looking ? 1 : 0, transition: `opacity ${looking ? "var(--dl-motion-enter)" : "var(--dl-motion-exit)"}` }}>
            {looking ? time : ""}
          </span>
        </span>
      </div>

      <div ref={chart} role="slider" tabIndex={0}
        aria-label={question}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={index ?? last}
        aria-valuetext={`${number}, ${index === null ? "now" : time}`}
        onPointerEnter={onEnter} onPointerMove={onMove} onPointerDown={onDown}
        onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onLeave}
        onKeyDown={onKey} onBlur={onBlur}
        className="group absolute left-0 touch-pan-y outline-none"
        style={{ top: CHART_TOP, width: WIDTH, height: CHART_HEIGHT }}>
        <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ clipPath: grayClip }}>
          <svg width={WIDTH} height={CHART_HEIGHT} className="overflow-visible">
            <motion.path data-line="past" d={d} fill="none" stroke="var(--dl-border-strong)" strokeWidth={STROKE}
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.div>
        <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ clipPath: inkClip }}>
          <svg width={WIDTH} height={CHART_HEIGHT} className="overflow-visible">
            <motion.path data-line="ink" d={d} fill="none" stroke="var(--dl-ink-primary)" strokeWidth={STROKE}
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </motion.div>
        <motion.div aria-hidden data-dot="" className="pointer-events-none absolute top-0 left-0 size-0"
          style={{ transform: dotAt }}>
          <motion.span data-ring="" className="absolute block rounded-full bg-dl-ink-primary"
            style={{ width: RING, height: RING, left: -RING / 2, top: -RING / 2, opacity: 0.14 }}
            animate={reduced || looking ? { scale: 1 } : { scale: [1, RING_OUT, 1] }}
            transition={reduced || looking
              ? { duration: T_PRESS, ease: EASE_PRESS }
              : { duration: 2.8, ease: "easeInOut", repeat: Infinity }} />
          <span className="absolute block rounded-full bg-dl-ink-primary"
            style={{ width: DOT, height: DOT, left: -DOT / 2, top: -DOT / 2 }} />
          <span data-focus="" className="absolute block rounded-full opacity-0 shadow-[var(--dl-focus-ring)] group-focus-visible:opacity-100"
            style={{ width: FOCUS, height: FOCUS, left: -FOCUS / 2, top: -FOCUS / 2 }} />
        </motion.div>
      </div>

      <div className="absolute left-0" style={{ top: BUTTONS_TOP, width: WIDTH, height: BUTTON_HEIGHT }}>
        <VoteButton side="yes" label={yesLabel} width={yesW} vote={vote} onChoose={choose}
          statusId={statusId} />
        <VoteButton side="no" label={noLabel} width={noW} vote={vote} onChoose={choose}
          statusId={statusId} />
      </div>
    </div>
  );
}

function VoteButton({ side, label, width, vote, onChoose, statusId }: {
  side: OddsVote;
  label: string;
  width: MotionValue<number>;
  vote: OddsVote | null;
  onChoose: (side: OddsVote) => void;
  statusId: string;
}) {
  const reduced = useReducedMotion();
  const [focus, setFocus] = useState(false);
  const chosen = vote === side;
  const other = vote !== null && !chosen;

  const shape = useTransform(width, (w) => pill(w, side));
  const inner = useTransform(width, (w) => {
    const cut = WIDE - w + 1;
    return side === "yes"
      ? `inset(1px ${cut}px 1px 1px round ${RADIUS - 1}px)`
      : `inset(1px 1px 1px ${cut}px round ${RADIUS - 1}px)`;
  });
  const ink = useTransform(width, (w) => pill(w, side, 1.5));
  const halo = useTransform(width, (w) => pill(w, side, 4.5));
  const shift = useTransform(width, (w) => (side === "yes" ? (w - WIDE) / 2 : (WIDE - w) / 2));

  const fade = (on: boolean) => `opacity ${on ? "var(--dl-motion-enter)" : "var(--dl-motion-exit)"}`;
  const travel = reduced ? "none" : "transform var(--dl-motion-travel)";

  return (
    <div data-side={side} className="absolute top-0 transition-transform motion-reduce:transition-none duration-[var(--dl-motion-press-duration)] has-[button:active]:scale-[0.98]"
      style={{ width: WIDE, height: BUTTON_HEIGHT, [side === "yes" ? "left" : "right"]: 0 }}>
      <motion.span aria-hidden className="pointer-events-none absolute inset-0 bg-[var(--dl-focus-halo)]"
        style={{ clipPath: halo, opacity: focus ? 1 : 0 }} />
      <motion.span aria-hidden className="pointer-events-none absolute inset-0 bg-dl-ink-primary"
        style={{ clipPath: ink, opacity: focus ? 1 : 0 }} />
      <div aria-hidden className="pointer-events-none absolute inset-0 drop-shadow-[0_8px_11px_rgb(0_0_0/0.08)]"
        style={{ opacity: chosen ? 0 : 1, transition: fade(!chosen) }}>
        <motion.span className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.05)]" style={{ clipPath: shape }} />
        <motion.span className="absolute inset-0 bg-dl-canvas" style={{ clipPath: inner }} />
      </div>
      <motion.span aria-hidden className="pointer-events-none absolute inset-0 bg-dl-canvas" style={{ clipPath: inner }} />
      <motion.span aria-hidden data-fill="" className="pointer-events-none absolute inset-0 bg-dl-inverse"
        style={{ clipPath: shape, opacity: chosen ? 1 : 0, transition: fade(chosen) }} />
      <motion.button type="button" aria-pressed={chosen} aria-describedby={statusId}
        onClick={() => onChoose(side)}
        onFocus={(event) => setFocus(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFocus(false)}
        className="absolute inset-0 cursor-pointer bg-transparent text-[17px] font-semibold outline-none"
        style={{ clipPath: shape }}>
        <motion.span className="absolute inset-0 flex items-center justify-center" style={{ x: shift }}>
          <span className="relative"
            style={{ transform: `translateX(${chosen ? (CHECK + CHECK_GAP) / 2 : 0}px)`, transition: travel }}>
            <svg aria-hidden width={CHECK} height={CHECK} viewBox="0 0 17 17" fill="none"
              className="absolute top-1/2 -translate-y-1/2 text-dl-ink-inverse"
              style={{ left: -(CHECK + CHECK_GAP), opacity: chosen ? 1 : 0, transition: fade(chosen) }}>
              <motion.path d="M14.1667 4.25L6.375 12.0417L2.83333 8.5" stroke="currentColor" strokeWidth={1.84167}
                strokeLinecap="round" strokeLinejoin="round"
                initial={false}
                animate={{ pathLength: chosen || reduced ? 1 : 0 }}
                transition={chosen && !reduced
                  ? { duration: T_TRAVEL, ease: EASE_ENTER, delay: 0.06 }
                  : { duration: T_EXIT, ease: EASE_EXIT }} />
            </svg>
            <span className="grid whitespace-nowrap">
              <span className="col-start-1 row-start-1 text-dl-ink-primary"
                style={{ opacity: chosen || other ? 0 : 1, transition: fade(!chosen && !other) }}>{label}</span>
              <span aria-hidden className="col-start-1 row-start-1 text-dl-ink-faint"
                style={{ opacity: other ? 1 : 0, transition: fade(other) }}>{label}</span>
              <span aria-hidden className="col-start-1 row-start-1 text-dl-ink-inverse"
                style={{ opacity: chosen ? 1 : 0, transition: fade(chosen) }}>{label}</span>
            </span>
          </span>
        </motion.span>
      </motion.button>
    </div>
  );
}
