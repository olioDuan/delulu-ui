"use client";

import { Bell } from "lucide-react";
import { animate, AnimatePresence, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export type AlertDay = { low: number; high: number };

export interface AlertLineProps {
  days: readonly AlertDay[];
  defaultPrice: number;
  /** The lowest and highest price the line can reach. They also set the vertical scale. */
  min: number;
  max: number;
  step?: number;
  defaultArmed?: boolean;
  format?: (price: number) => string;
  /** Fires when the alert is set (on release, Enter or a click) or cleared. */
  onArmedChange?: (armed: boolean, price: number) => void;
  "aria-label"?: string;
  className?: string;
}

const WIDTH = 364;
const HEIGHT = 212;
const KNOB = 34;
const LINE = WIDTH - KNOB;
const TOP = 65.5;
const BOTTOM = 195.5;
const BAR = 24;
const FIRST = 4;
const LAST = 292;
const GAP = 1.5;
const OUTER = 12;
const INNER = 3;
const SWEEP = LINE + KNOB;
const TAP = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const english = new Intl.NumberFormat("en-US");
const defaultFormat = (price: number) => english.format(price);

function segment(x: number, top: number, bottom: number, rt: number, rb: number) {
  const h = bottom - top;
  if (h <= 0.01) return "";
  const k = Math.min(1, h / (rt + rb));
  rt = Math.min(rt * k, BAR / 2);
  rb = Math.min(rb * k, BAR / 2);
  const r = x + BAR;
  return `M${x} ${top + rt}A${rt} ${rt} 0 0 1 ${x + rt} ${top}H${r - rt}A${rt} ${rt} 0 0 1 ${r} ${top + rt}`
    + `V${bottom - rb}A${rb} ${rb} 0 0 1 ${r - rb} ${bottom}H${x + rb}A${rb} ${rb} 0 0 1 ${x} ${bottom - rb}Z`;
}

export function cut(x: number, top: number, bottom: number, y: number) {
  const closeTop = clamp((y + GAP - top) / (2 * GAP), 0, 1);
  const closeBottom = clamp((bottom - (y - GAP)) / (2 * GAP), 0, 1);
  return {
    over: segment(x, top, Math.min(bottom, y - GAP), OUTER, mix(OUTER, INNER, closeBottom)),
    under: segment(x, Math.max(top, y + GAP), bottom, mix(OUTER, INNER, closeTop), OUTER),
  };
}

function Roll({ text, dir, reduced }: { text: string; dir: number; reduced: boolean }) {
  const chars = Array.from(text);
  const offset = reduced ? "0%" : "60%";
  return chars.map((char, index) => {
    const slot = chars.length - index;
    if (!/\d/.test(char)) return <span key={"s" + slot}>{char}</span>;
    return (
      <span key={"d" + slot} className="inline-grid overflow-hidden align-top">
        <AnimatePresence initial={false} custom={dir}>
          <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
            variants={{
              from: (d: number) => ({ y: d > 0 ? offset : "-" + offset, opacity: 0 }),
              to: { y: "0%", opacity: 1 },
              away: (d: number) => ({ y: d > 0 ? "-" + offset : offset, opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }),
            }}
            initial="from" animate="to" exit="away"
            transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
            {char}
          </motion.span>
        </AnimatePresence>
      </span>
    );
  });
}

type Drag = { id: number; startY: number; fromY: number; scale: number; price: number; armed: boolean; moved: boolean };

export function AlertLine({
  days, defaultPrice, min, max, step = 1, defaultArmed = false, format = defaultFormat,
  onArmedChange, "aria-label": label = "Alert price", className,
}: AlertLineProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const snap = (p: number) => clamp(Math.round((p - min) / step) * step + min, min, max);
  const yOf = (p: number) => mix(TOP, BOTTOM, (max - p) / (max - min));
  const priceAt = (y: number) => max - ((y - TOP) / (BOTTOM - TOP)) * (max - min);

  const [price, setPrice] = useState(() => snap(defaultPrice));
  const [armed, setArmed] = useState(defaultArmed);
  const [y, setY] = useState(() => yOf(snap(defaultPrice)));
  const [pressed, setPressed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dir, setDir] = useState(1);
  const [ring, setRing] = useState(0);
  const [bumps, setBumps] = useState<number[]>(() => days.map(() => 0));
  const [said, setSaid] = useState("");

  const drag = useRef<Drag | null>(null);
  const priceRef = useRef(price);
  const armedRef = useRef(armed);
  const session = useRef<{ price: number; armed: boolean } | null>(null);
  const ignoreClickUntil = useRef(0);
  const glide = useRef<AnimationPlaybackControls | null>(null);
  const shown = useRef(y);
  const sweep = useMotionValue(defaultArmed ? 1 : 0);
  const fade = useMotionValue(1);
  const lineClip = useTransform(sweep, s => `inset(0 ${Math.max(0, LINE - s * SWEEP)}px 0 0)`);
  const knobClip = useTransform(sweep, s => `inset(0 ${KNOB - clamp(s * SWEEP - LINE, 0, KNOB)}px 0 0 round ${KNOB / 2}px)`);

  const count = days.filter(day => day.high > price).length;
  const countText = `${count} of ${days.length} days`;

  function place(next: number) {
    glide.current?.stop();
    shown.current = next;
    setY(next);
  }

  function glideTo(next: number) {
    glide.current?.stop();
    if (reduced) return place(next);
    glide.current = animate(shown.current, next, {
      duration: T_TRAVEL, ease: EASE_TRAVEL,
      onUpdate(v) {
        shown.current = v;
        setY(v);
      },
    });
  }

  function setValue(next: number, move: (y: number) => void = glideTo) {
    next = snap(next);
    if (next !== priceRef.current) setDir(next > priceRef.current ? 1 : -1);
    priceRef.current = next;
    setPrice(next);
    move(yOf(next));
  }

  function setAlert(on: boolean, at: number) {
    if (armedRef.current === on) return;
    armedRef.current = on;
    setArmed(on);
    setSaid(on ? `Alert on at ${format(at)}` : "Alert off");
    onArmedChange?.(on, at);
  }

  function endDrag() {
    drag.current = null;
    setPressed(false);
    setDragging(false);
  }

  useEffect(() => {
    if (reduced) {
      if (sweep.get() < 1) {
        fade.set(0);
        sweep.set(1);
      }
      const tween = animate(fade, armed ? 1 : 0, { duration: armed ? T_ENTER : T_EXIT, ease: armed ? EASE_ENTER : EASE_EXIT });
      return () => tween.stop();
    }
    if (fade.get() < 1) {
      if (fade.get() === 0) sweep.set(0);
      fade.set(1);
    }
    if (sweep.get() === Number(armed)) return;
    const tween = animate(sweep, armed ? 1 : 0, armed
      ? { duration: T_TRAVEL, ease: EASE_TRAVEL, onComplete: () => setRing(r => r + 1) }
      : { duration: T_EXIT, ease: EASE_EXIT });
    return () => tween.stop();
  }, [armed, reduced, sweep, fade]);

  useEffect(() => () => glide.current?.stop(), []);

  const previous = useRef(days);
  useEffect(() => {
    const before = previous.current;
    previous.current = days;
    if (!armed || before === days) return;
    const crossed = days.map((day, i) => day.high > price && !(before[i] && before[i].high > price));
    if (!crossed.some(Boolean)) return;
    setBumps(list => days.map((_, i) => (list[i] ?? 0) + (crossed[i] ? 1 : 0)));
    setRing(r => r + 1);
  }, [days, armed, price]);

  useEffect(() => {
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      const d = drag.current;
      const from = d ?? (event.target === knob.current ? session.current : null);
      if (!from) return;
      event.preventDefault();
      event.stopPropagation();
      if (d) ignoreClickUntil.current = performance.now() + 400;
      endDrag();
      session.current = null;
      setValue(from.price);
      setAlert(from.armed, from.price);
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const el = root.current!;
    const box = el.getBoundingClientRect();
    const scale = el.offsetHeight && box.height ? box.height / el.offsetHeight : 1;
    drag.current = { id: event.pointerId, startY: event.clientY, fromY: shown.current, scale, price: priceRef.current, armed: armedRef.current, moved: false };
    session.current = null;
    try {
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
    }
    setPressed(true);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dy = (event.clientY - d.startY) / d.scale;
    if (!d.moved && Math.abs(dy) < TAP) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
      setAlert(false, d.price);
    }
    const next = clamp(d.fromY + dy, TOP, BOTTOM);
    place(next);
    setValue(priceAt(next), () => {});
  }

  function up(event: PointerEvent<HTMLDivElement>, cancelled = event.type === "pointercancel") {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    endDrag();
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) {
      if (d.moved) {
        setValue(d.price);
        setAlert(d.armed, d.price);
      }
      return;
    }
    if (!d.moved) return;
    ignoreClickUntil.current = performance.now() + 400;
    const at = snap(priceAt(shown.current));
    setValue(at);
    setAlert(true, at);
  }

  function click() {
    if (performance.now() < ignoreClickUntil.current) return;
    session.current = null;
    setAlert(!armedRef.current, priceRef.current);
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const big = step * 10;
    const deltas: Record<string, number> = {
      ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: big, PageDown: -big,
    };
    let next: number | undefined;
    if (event.key in deltas) next = priceRef.current + deltas[event.key] * (event.shiftKey ? 10 : 1);
    else if (event.key === "Home") next = min;
    else if (event.key === "End") next = max;
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) click();
      return;
    } else return;
    event.preventDefault();
    if (drag.current) return;
    session.current ??= { price: priceRef.current, armed: armedRef.current };
    setAlert(false, priceRef.current);
    setValue(next);
  }

  const lift = pressed && !reduced;

  return (
    <div ref={root} data-alert-line={armed ? "armed" : dragging ? "dragging" : "rest"}
      onReset={() => {
        endDrag();
        session.current = null;
        setAlert(false, snap(defaultPrice));
        setValue(defaultPrice);
      }}
      className={cn("relative font-sans text-dl-ink-primary tabular-nums select-none", className)}
      style={{ width: WIDTH, height: HEIGHT }}>
      <span className="sr-only" role="status">{said}</span>
      <div aria-hidden className="absolute top-0 left-0 flex items-baseline gap-2 whitespace-nowrap">
        <span className="text-[40px] leading-[49px] font-semibold tracking-[-1.6px]">
          <Roll text={format(price)} dir={dir} reduced={reduced} />
        </span>
        <span className="text-[15px] leading-[18px] text-dl-ink-muted">
          <Roll text={countText} dir={dir} reduced={reduced} />
        </span>
      </div>

      <svg aria-hidden width={WIDTH} height={HEIGHT} className="pointer-events-none absolute inset-0 overflow-visible">
        {days.map((day, i) => {
          const x = days.length > 1 ? FIRST + ((LAST - FIRST) * i) / (days.length - 1) : (LAST + FIRST) / 2;
          const parts = cut(x, yOf(day.high), yOf(day.low), y);
          return (
            <g key={i} data-day={i}>
              <path d={parts.under} fill="var(--dl-border-strong)" />
              <motion.path key={bumps[i] ?? 0} d={parts.over} fill="var(--dl-ink-primary)"
                initial={bumps[i] && !reduced ? { y: 0 } : false}
                animate={bumps[i] && !reduced ? { y: [0, -5, 0] } : { y: 0 }}
                transition={{ duration: T_MICRO, ease: EASE_ENTER }} />
            </g>
          );
        })}
      </svg>

      <div aria-hidden className="pointer-events-none absolute top-0 left-0"
        style={{ width: LINE, height: 1.5, transform: `translateY(${y - 0.75}px)` }}>
        <span className="absolute inset-0 bg-dl-ink-faint" />
        <motion.span data-sweep="" className="absolute inset-0 bg-dl-ink-primary"
          style={{ clipPath: lineClip, opacity: fade }} />
      </div>

      <div className="absolute top-0" style={{ left: LINE, transform: `translateY(${y - KNOB / 2}px)` }}>
        <div ref={knob} role="slider" tabIndex={0} aria-label={label}
          aria-valuemin={min} aria-valuemax={max} aria-valuenow={price}
          aria-valuetext={`${format(price)}, ${countText}, alert ${armed ? "on" : "off"}`}
          data-armed={armed || undefined}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onLostPointerCapture={event => up(event, true)}
          onClick={click} onKeyDown={key}
          className={cn("dl-focus-ring-offset relative block touch-none rounded-full outline-none",
            pressed ? "cursor-grabbing" : "cursor-grab")}
          style={{
            width: KNOB, height: KNOB,
            transform: lift ? "scale(1.06)" : "scale(1)",
            transition: `transform ${pressed ? "var(--dl-motion-press)" : "var(--dl-motion-micro)"}`,
          }}>
          <span aria-hidden className="absolute inset-0 rounded-full shadow-[0_2px_6px_rgb(0_0_0/0.1)]"
            style={{ opacity: pressed ? 0 : 1, transition: "opacity var(--dl-motion-press)" }} />
          <span aria-hidden className="absolute inset-0 rounded-full shadow-[0_8px_18px_rgb(0_0_0/0.24)]"
            style={{ opacity: pressed ? 1 : 0, transition: "opacity var(--dl-motion-press)" }} />
          <span aria-hidden className="absolute inset-0 grid place-items-center rounded-full bg-dl-canvas text-dl-ink-primary dark:bg-dl-hover">
            <BellIcon ring={ring} reduced={reduced} />
          </span>
          <motion.span aria-hidden data-knob-fill="" className="absolute inset-0 grid place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse"
            style={{ clipPath: knobClip, opacity: fade }}>
            <BellIcon ring={ring} reduced={reduced} />
          </motion.span>
        </div>
      </div>
    </div>
  );
}

function BellIcon({ ring, reduced }: { ring: number; reduced: boolean }) {
  return (
    <motion.span key={ring} className="block size-4" style={{ originX: 0.5, originY: 0.12 }}
      initial={ring && !reduced ? { rotate: 0 } : false}
      animate={ring && !reduced ? { rotate: [0, 16, -12, 7, -3, 0] } : { rotate: 0 }}
      transition={{ duration: T_MICRO, ease: "easeOut" }}>
      <Bell size={16} strokeWidth={2} />
    </motion.span>
  );
}
