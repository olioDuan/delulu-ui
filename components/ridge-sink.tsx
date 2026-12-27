"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type RidgeSeries = { name: string; values: readonly number[] };

export type RidgeSinkProps = {
  /** One label per day, read out above the chart while a day is pointed at. */
  days: readonly string[];
  /** The dark upper ridge first, then the gray ridge it is stacked on. */
  series: readonly [RidgeSeries, RidgeSeries];
  "aria-label"?: string;
};

type Sunk = 0 | 1 | null;

const W = 360;
const H = 150;
const GRAPHIC_TOP = 82;
const GAP = 3;

const RIDGE = { k: 210, c: 17 };
const GROW = { k: 150, c: 19 };
const SINK = { k: 300, c: 34 };
const RISE = { k: 170, c: 25 };
const READ = { k: 520, c: 46 };
const STAGGER = 160;

const f = (v: number) => Math.round(v * 100) / 100;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

export function compact(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
}

function sample(list: readonly number[], at: number) {
  const i = Math.max(0, Math.min(list.length - 1, Math.floor(at)));
  const j = Math.min(list.length - 1, i + 1);
  return list[i] + (list[j] - list[i]) * (at - i);
}

export function ridge(heights: readonly number[], drop: number) {
  const step = W / Math.max(1, heights.length - 1);
  return heights.map((h, i) => `${i ? "L" : "M"}${f(i * step)} ${f(H - h + drop)}`).join("");
}

const area = (heights: readonly number[], drop: number) => `${ridge(heights, drop)}L${W} ${H + 8}L0 ${H + 8}Z`;

type Sim = {
  up: number[]; upV: number[];
  low: number[]; lowV: number[];
  sink: [number, number]; sinkV: [number, number];
  at: number; atV: number;
};

function Digits({ text, value, reduced, className }: { text: string; value: number; reduced: boolean; className: string }) {
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState(1);
  if (value !== prev) {
    setDir(value > prev ? 1 : -1);
    setPrev(value);
  }
  const lift = reduced ? 0 : 1;
  return (
    <span aria-hidden className={`flex overflow-hidden tabular-nums ${className}`}>
      <AnimatePresence initial={false} mode="popLayout">
        {Array.from(text, (char, i) => (
          <motion.span key={text.length - i} layout={reduced ? false : "position"} className="relative inline-grid"
            exit={{ opacity: 0 }} transition={{ duration: T_PRESS }}>
            <AnimatePresence initial={false} mode="popLayout" custom={dir}>
              <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
                variants={{
                  enter: (d: number) => ({ y: `${60 * d * lift}%`, opacity: 0 }),
                  idle: { y: "0%", opacity: 1 },
                  leave: (d: number) => ({ y: `${-45 * d * lift}%`, opacity: 0, transition: { duration: T_PRESS } }),
                }}
                initial="enter" animate="idle" exit="leave"
                transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
                {char}
              </motion.span>
            </AnimatePresence>
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

export function RidgeSink({ days, series, "aria-label": label = "Daily visits" }: RidgeSinkProps) {
  const [upper, lower] = series;
  const n = Math.min(days.length, upper.values.length, lower.values.length);
  const reduced = useReducedMotion();
  const clip = useId();
  const [reading, setReading] = useState<number | null>(null);
  const [sunk, setSunk] = useState<Sunk>(null);
  const [grown, setGrown] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const upPath = useRef<SVGPathElement>(null);
  const lowPath = useRef<SVGPathElement>(null);
  const seam = useRef<SVGPathElement>(null);
  const line = useRef<SVGPathElement>(null);
  const upDot = useRef<SVGCircleElement>(null);
  const lowDot = useRef<SVGCircleElement>(null);
  const sim = useRef<Sim>({
    up: Array(n).fill(0), upV: Array(n).fill(0),
    low: Array(n).fill(0), lowV: Array(n).fill(0),
    sink: [0, 0], sinkV: [0, 0],
    at: 0, atV: 0,
  });
  const frame = useRef(0);
  const lineOn = useRef(false);
  const flat = area(Array(n).fill(0), 0);

  useEffect(() => {
    const el = root.current;
    let timer = 0;
    const grow = () => { setGrown(1); timer = window.setTimeout(() => setGrown(2), STAGGER); };
    if (!el || typeof IntersectionObserver === "undefined") { grow(); return () => clearTimeout(timer); }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { grow(); observer.disconnect(); }
    }, { threshold: 0.35 });
    observer.observe(el);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, []);

  useLayoutEffect(() => {
    const s = sim.current;
    const up = upper.values.slice(0, n);
    const low = lower.values.slice(0, n);
    const stacked = low.map((v, i) => v + up[i]);
    const both = H / (Math.max(...stacked) || 1);
    const standing = sunk === 0 ? low : sunk === 1 ? up : stacked;
    const scale = H / (Math.max(...standing) || 1);
    const lowGoal = low.map(v => (grown >= 1 ? v * (sunk === 1 ? both : scale) : 0));
    const upGoal = up.map((v, i) => {
      if (grown < 2) return 0;
      if (sunk === 0) return stacked[i] * both;
      return (sunk === 1 ? v : stacked[i]) * scale;
    });
    const sinkGoal: [number, number] = reduced ? [0, 0] : [sunk === 0 ? 1 : 0, sunk === 1 ? 1 : 0];
    if (reading !== null && !lineOn.current) { s.at = reading; s.atV = 0; }
    lineOn.current = reading !== null;
    const atGoal = reading ?? s.at;
    const ridgeSpring = grown < 2 || s.up.every(h => h === 0) ? GROW : RIDGE;

    const draw = () => {
      const upDrop = s.sink[0] * (Math.max(...s.up, 0) + GAP + 2);
      const lowDrop = s.sink[1] * (Math.max(...s.low, 0) + GAP + 2);
      upPath.current?.setAttribute("d", area(s.up, upDrop));
      lowPath.current?.setAttribute("d", area(s.low, lowDrop));
      seam.current?.setAttribute("d", ridge(s.low, lowDrop));
      const x = f((s.at * W) / Math.max(1, n - 1));
      const upY = f(H - sample(s.up, s.at) + upDrop);
      const lowY = f(H - sample(s.low, s.at) + lowDrop);
      const top = sunk === 0 ? lowY : upY;
      line.current?.setAttribute("d", `M${x} ${top}V${H}`);
      upDot.current?.setAttribute("cx", String(x));
      upDot.current?.setAttribute("cy", String(upY));
      lowDot.current?.setAttribute("cx", String(x));
      lowDot.current?.setAttribute("cy", String(lowY));
    };
    cancelAnimationFrame(frame.current);
    if (reduced) {
      s.up = upGoal; s.low = lowGoal; s.sink = sinkGoal; s.at = atGoal;
      s.upV.fill(0); s.lowV.fill(0); s.sinkV = [0, 0]; s.atV = 0;
      draw();
      return;
    }
    let last = 0;
    const tick = (now: number) => {
      const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      let moving = false;
      for (let step = 0, steps = 4; step < steps; step++) {
        const h = dt / steps;
        for (const [x, v, g, sp] of [[s.up, s.upV, upGoal, ridgeSpring], [s.low, s.lowV, lowGoal, GROW]] as const) {
          for (let i = 0; i < n; i++) {
            v[i] += (-sp.k * (x[i] - g[i]) - sp.c * v[i]) * h;
            x[i] += v[i] * h;
          }
        }
        for (const i of [0, 1] as const) {
          const sp = sinkGoal[i] > s.sink[i] ? SINK : RISE;
          s.sinkV[i] += (-sp.k * (s.sink[i] - sinkGoal[i]) - sp.c * s.sinkV[i]) * h;
          s.sink[i] += s.sinkV[i] * h;
        }
        s.atV += (-READ.k * (s.at - atGoal) - READ.c * s.atV) * h;
        s.at += s.atV * h;
      }
      for (const [x, v, g] of [[s.up, s.upV, upGoal], [s.low, s.lowV, lowGoal]] as const) {
        for (let i = 0; i < n; i++) {
          if (Math.abs(x[i] - g[i]) > 0.04 || Math.abs(v[i]) > 0.04) moving = true;
          else { x[i] = g[i]; v[i] = 0; }
        }
      }
      for (const i of [0, 1] as const) {
        if (Math.abs(s.sink[i] - sinkGoal[i]) > 0.0005 || Math.abs(s.sinkV[i]) > 0.0005) moving = true;
        else { s.sink[i] = sinkGoal[i]; s.sinkV[i] = 0; }
      }
      if (Math.abs(s.at - atGoal) > 0.002 || Math.abs(s.atV) > 0.002) moving = true;
      else { s.at = atGoal; s.atV = 0; }
      draw();
      if (moving) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [reading, sunk, grown, reduced, upper.values, lower.values, n]);

  function inspect(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || n < 2) return;
    const x = ((event.clientX - rect.left) * W) / rect.width;
    setReading(Math.max(0, Math.min(n - 1, Math.round((x / W) * (n - 1)))));
  }
  function leave(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch") setReading(null);
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { setReading(null); return; }
    const jump = { Home: -n, End: n, PageUp: -7, PageDown: 7, ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (!jump) return;
    event.preventDefault();
    setReading(current => {
      const from = current ?? (jump > 0 ? -1 : n);
      return Math.max(0, Math.min(n - 1, from + jump));
    });
  }
  function toggle(layer: 0 | 1) {
    setSunk(current => (current === layer ? null : current === null ? layer : current));
  }

  const totals = [sum(upper.values.slice(0, n)), sum(lower.values.slice(0, n))];
  const shown = (layer: 0 | 1) => (reading === null ? totals[layer] : series[layer].values[reading] ?? 0);
  const read = (layer: 0 | 1) => `${series[layer].name} ${reading === null ? compact(totals[layer]) : shown(layer)}`;
  const status = [
    reading === null ? null : days[reading],
    [read(0), read(1)].join(", "),
    sunk === null ? null : `${series[sunk].name} hidden`,
  ].filter(Boolean).join(". ");

  const name = (layer: 0 | 1) => {
    const right = layer === 1;
    const off = sunk === layer;
    const value = shown(layer);
    return (
      <motion.button type="button"
        aria-label={series[layer].name} aria-pressed={!off} aria-disabled={sunk !== null && !off ? true : undefined}
        onClick={() => toggle(layer)}
        whileTap={reduced || (sunk !== null && !off) ? undefined : { scale: 0.96 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}
        className={`dl-focus-ring-offset flex flex-col rounded-[10px] ${right ? "items-end" : "items-start"} ${sunk !== null && !off ? "cursor-default" : "cursor-pointer"}`}>
        <Digits text={reading === null ? compact(value) : String(value)} value={value} reduced={reduced}
          className={`h-[38px] text-[32px] leading-[38px] font-semibold tracking-[-1.2px] ${layer === 0 ? "text-dl-ink-primary" : "text-dl-ink-faint"}`} />
        <span className="text-[14px] leading-5 text-dl-ink-muted">{series[layer].name}</span>
      </motion.button>
    );
  };

  const fade = (on: boolean) => ({ opacity: on ? 1 : 0, transition: `opacity var(--dl-motion-${on ? "enter" : "exit"})` });

  return (
    <div ref={root} data-ridge-sink="" onReset={() => { setReading(null); setSunk(null); }}
      className="relative h-[232px] w-[360px] font-sans text-dl-ink-primary">
      <div className="absolute top-0 left-0 flex h-[58px] w-[360px] items-start justify-between">
        {[0, 1].map(layer => (
          <div key={layer} style={{ opacity: sunk === layer ? (layer === 0 ? 0.15 : 0.35) : 1, transition: `opacity var(--dl-motion-${sunk === layer ? "exit" : "enter"})` }}>
            {name(layer as 0 | 1)}
          </div>
        ))}
        <AnimatePresence initial={false}>
          {reading !== null && (
            <motion.span key="day" aria-hidden
              className="pointer-events-none absolute top-[21px] left-1/2 -translate-x-1/2 text-[14px] leading-[17px] font-medium whitespace-nowrap text-dl-ink-primary"
              initial={{ opacity: 0, y: reduced ? 0 : 4 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -2, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
              {days[reading]}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <svg aria-hidden width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute left-0 overflow-visible" style={{ top: GRAPHIC_TOP }}>
        <defs>
          <clipPath id={clip}><rect x={0} y={-24} width={W} height={H + 24} /></clipPath>
        </defs>
        <g clipPath={`url(#${clip})`} style={{ opacity: grown ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }}>
          <path ref={upPath} d={flat} className="fill-dl-ink-primary" style={reduced ? fade(sunk !== 0) : undefined} />
          <g style={reduced ? fade(sunk !== 1) : undefined}>
            <path ref={lowPath} d={flat} className="fill-dl-ink-faint" />
            <path ref={seam} d={ridge(Array(n).fill(0), 0)} fill="none" strokeWidth={GAP} strokeLinejoin="round" className="stroke-dl-subtle" />
          </g>
        </g>
        <g style={fade(reading !== null)}>
          <path ref={line} d={`M0 ${H}V${H}`} strokeWidth={2} strokeLinecap="round" className="stroke-dl-canvas" />
          <circle ref={lowDot} cx={0} cy={H} r={6} strokeWidth={3} className="fill-dl-canvas stroke-dl-ink-faint" style={fade(sunk !== 1)} />
          <circle ref={upDot} cx={0} cy={H} r={7} strokeWidth={3} className="fill-dl-canvas stroke-dl-ink-primary" style={fade(sunk !== 0)} />
        </g>
      </svg>
      <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={n}
        aria-valuenow={reading === null ? 0 : reading + 1} aria-valuetext={status}
        className="dl-focus-ring-offset absolute left-0 w-[360px] touch-pan-y rounded-[10px]"
        style={{ top: GRAPHIC_TOP, height: H }}
        onPointerMove={inspect} onPointerDown={inspect} onPointerLeave={leave}
        onPointerCancel={() => setReading(null)} onBlur={() => setReading(null)} onKeyDown={key} />
      <span role="status" className="sr-only">{status}</span>
    </div>
  );
}
