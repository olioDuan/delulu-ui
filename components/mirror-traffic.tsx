"use client";

import { animate, AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type TrafficDay = { date: string; desktop: number; mobile: number };
export type TrafficView = "both" | "desktop" | "mobile";

export interface MirrorTrafficProps {
  days: readonly TrafficDay[];
  /** Controlled view. "both" mirrors the two series around the waterline. */
  view?: TrafficView;
  defaultView?: TrafficView;
  onViewChange?: (view: TrafficView) => void;
  "aria-label"?: string;
}

const WIDTH = 360;
const HEIGHT = 173;
const LINE = 101;
const GAP = 2;
const BASE = 143;
const UP = LINE - GAP;
const DOWN = HEIGHT - LINE - GAP;
const ALONE = 123;
const GROW = 1.75;
const DIM = 0.22;
const FLIP = T_TRAVEL * 2;

type Pose = { line: number; desktop: number; mobile: number; ink: number };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const part = (u: number, start: number, end: number) => travelEase(Math.min(1, Math.max(0, (u - start) / (end - start))));

type Window = readonly [number, number];
const FOLD: Window = [0, 0.5];
const RISE: Window = [0.5, 1];
const SINK: Window = [0, 0.55];
const JOIN: Window = [0.45, 1];
const WHOLE: Window = [0, 1];

function track(a: number, b: number) {
  if (a * b < 0) return (u: number) => (u < 0.5 ? a * (1 - part(u, ...FOLD)) : b * part(u, ...RISE));
  const [start, end] = b === 0 ? SINK : a === 0 ? JOIN : WHOLE;
  return (u: number) => mix(a, b, part(u, start, end));
}

function inkWindow(a: number, b: number): Window {
  if (a * b < 0) return b > 0 ? RISE : FOLD;
  return b === 0 ? SINK : a === 0 ? JOIN : WHOLE;
}
const format = new Intl.NumberFormat("en-US");

function scales(days: readonly TrafficDay[]) {
  const maxDesktop = Math.max(1, ...days.map(day => day.desktop));
  const maxMobile = Math.max(1, ...days.map(day => day.mobile));
  const mirror = Math.min(UP / maxDesktop, DOWN / maxMobile);
  return {
    mirror,
    desktop: Math.min(ALONE / maxDesktop, mirror * GROW),
    mobile: Math.min(ALONE / maxMobile, mirror * GROW),
  };
}

function target(view: TrafficView, k: ReturnType<typeof scales>): Pose {
  if (view === "mobile") return { line: BASE, desktop: 0, mobile: k.mobile, ink: 1 };
  if (view === "desktop") return { line: BASE, desktop: k.desktop, mobile: 0, ink: 0 };
  return { line: LINE, desktop: k.mirror, mobile: -k.mirror, ink: 0 };
}

function usePose(goal: Pose, reduced: boolean) {
  const current = useRef(goal);
  const [pose, setPose] = useState(goal);
  const { line, desktop, mobile, ink } = goal;
  useEffect(() => {
    const from = current.current;
    const to = { line, desktop, mobile, ink };
    if (from.line === line && from.desktop === desktop && from.mobile === mobile && from.ink === ink) return;
    const desktopAt = track(from.desktop, to.desktop);
    const mobileAt = track(from.mobile, to.mobile);
    const inkSpan = inkWindow(from.mobile, to.mobile);
    const tween = animate(0, 1, {
      duration: reduced ? 0 : FLIP, ease: "linear",
      onUpdate(u) {
        const next = {
          line: mix(from.line, to.line, part(u, ...WHOLE)), desktop: desktopAt(u),
          mobile: mobileAt(u), ink: mix(from.ink, to.ink, part(u, ...inkSpan)),
        };
        current.current = next;
        setPose(next);
      },
    });
    return () => tween.stop();
  }, [line, desktop, mobile, ink, reduced]);
  return reduced ? goal : pose;
}

function Roll({ text, value, reduced }: { text: string; value: number; reduced: boolean }) {
  const [last, setLast] = useState(value);
  const [rising, setRising] = useState(true);
  if (value !== last) {
    setLast(value);
    setRising(value > last);
  }
  const chars = Array.from(text.replace(/ /g, "\u00a0"));
  const offset = reduced ? "0%" : "70%";
  const from = rising ? offset : "-" + offset;
  const away = rising ? "-" + offset : offset;
  return chars.map((char, index) => (
    <span key={chars.length - index} className="relative inline-grid overflow-hidden align-top">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={char} className="col-start-1 row-start-1"
          initial={{ y: from, opacity: 0 }} animate={{ y: "0%", opacity: 1 }}
          exit={{ y: away, opacity: 0, transition: { duration: T_PRESS } }}
          transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  ));
}

function Bar({ x, width, top, height, fill, opacity }: {
  x: number; width: number; top: number; height: number; fill: string; opacity: number;
}) {
  const h = Math.max(0, height);
  return (
    <rect x={x} y={top} width={width} height={h} rx={Math.min(width / 2, h / 2)} fill={fill}
      style={{ opacity, transition: `opacity ${T_PRESS}s` }} />
  );
}

export function MirrorTraffic({
  days, view: controlled, defaultView = "both", onViewChange, "aria-label": label = "Daily traffic",
}: MirrorTrafficProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultView);
  const view = controlled ?? uncontrolled;
  const [day, setDay] = useState<number | null>(null);
  const k = scales(days);
  const pose = usePose(target(view, k), reduced);
  const count = days.length;
  const reading = day !== null && day < count ? days[day] : undefined;
  const busy = reading !== undefined || view !== "both";

  function choose(next: TrafficView) {
    if (controlled === undefined) setUncontrolled(next);
    onViewChange?.(next);
  }

  useEffect(() => {
    if (!busy) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !root.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      if (reading) return setDay(null);
      if (controlled === undefined) setUncontrolled("both");
      onViewChange?.("both");
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [busy, reading, controlled, onViewChange]);

  const totals = {
    desktop: days.reduce((sum, d) => sum + d.desktop, 0),
    mobile: days.reduce((sum, d) => sum + d.mobile, 0),
  };
  const shown = reading ?? totals;
  const pitch = WIDTH / Math.max(1, count);
  const barWidth = pitch * (2 / 3);
  const inkMix = `color-mix(in srgb, var(--dl-ink-primary) ${Math.round(pose.ink * 1000) / 10}%, var(--dl-ink-faint))`;

  function point(event: PointerEvent<HTMLDivElement>) {
    if (event.isTrusted && event.isPrimary === false) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !count) return;
    const x = (WIDTH * (event.clientX - box.left)) / box.width;
    setDay(Math.min(count - 1, Math.max(0, Math.floor(x / pitch))));
  }

  const series = [
    { key: "desktop", name: "Desktop", align: "items-start" },
    { key: "mobile", name: "Mobile", align: "items-end" },
  ] as const;

  return (
    <div ref={root} data-mirror-traffic={view}
      className="relative w-[360px] font-sans whitespace-nowrap tabular-nums text-dl-ink-primary">
      <span className="sr-only" role="status">
        {reading
          ? `${reading.date}: ${format.format(reading.desktop)} desktop, ${format.format(reading.mobile)} mobile`
          : view === "both" ? "" : view === "mobile" ? "Mobile only" : "Desktop only"}
      </span>
      <div className="flex h-[58px] items-start justify-between">
        {series.map(({ key, name, align }) => {
          const hidden = view !== "both" && view !== key;
          const strong = key === "desktop" ? view !== "mobile" : view === "mobile";
          return (
            <button key={key} type="button" aria-pressed={view === key}
              aria-label={`${name}, ${format.format(totals[key])}`}
              onClick={() => choose(view === key ? "both" : key)}
              className={cn("dl-focus-ring -m-1 flex cursor-pointer flex-col rounded-[10px] p-1", align)}>
              <span aria-hidden className={cn(
                "text-[32px] leading-[38px] font-semibold tracking-[-1.2px] transition-colors duration-(--dl-motion-travel-duration)",
                hidden ? "text-dl-hairline-strong" : strong ? "text-dl-ink-primary" : "text-dl-ink-faint",
              )}>
                <Roll text={format.format(shown[key])} value={shown[key]} reduced={reduced} />
              </span>
              <span aria-hidden className={cn(
                "text-[14px] leading-5 transition-colors duration-(--dl-motion-travel-duration)",
                hidden ? "text-dl-hairline-strong" : "text-dl-ink-muted",
              )}>
                {name}
              </span>
            </button>
          );
        })}
      </div>
      <AnimatePresence initial={false}>
        {reading && (
          <motion.span aria-hidden key="date"
            className="pointer-events-none absolute top-[38px] left-1/2 h-5 -translate-x-1/2 text-[14px] leading-5 font-medium"
            initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
            exit={{ opacity: 0, transition: { duration: T_EXIT } }}>
            <Roll text={reading.date} value={day ?? 0} reduced={reduced} />
          </motion.span>
        )}
      </AnimatePresence>
      <div role="group" tabIndex={0} aria-label={label}
        className="dl-focus-ring mt-[7px] h-[173px] w-[360px] touch-pan-y rounded-[10px]"
        onPointerMove={point} onPointerDown={point}
        onPointerLeave={() => setDay(null)} onPointerCancel={() => setDay(null)}
        onBlur={() => setDay(null)}
        onKeyDown={event => {
          const key = event.key;
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key) || !count) return;
          event.preventDefault();
          const step = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
          const next = key === "Home" ? 0 : key === "End" ? count - 1
            : day === null ? (step > 0 ? 0 : count - 1) : day + step;
          setDay(Math.min(count - 1, Math.max(0, next)));
        }}>
        <svg aria-hidden width={WIDTH} height={HEIGHT} className="pointer-events-none block overflow-visible">
          {days.map((entry, i) => {
            const x = i * pitch + (pitch - barWidth) / 2;
            const opacity = day === null || day === i ? 1 : DIM;
            const up = entry.desktop * pose.desktop;
            const signed = entry.mobile * pose.mobile;
            const below = signed < 0;
            const h = Math.abs(signed);
            return (
              <g key={i} data-day={i}>
                <Bar x={x} width={barWidth} top={below ? pose.line + GAP : pose.line - GAP - h} height={h}
                  fill={inkMix} opacity={opacity} />
                <Bar x={x} width={barWidth} top={pose.line - GAP - up} height={up}
                  fill="var(--dl-ink-primary)" opacity={opacity} />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
