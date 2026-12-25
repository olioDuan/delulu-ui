"use client";

import { AnimatePresence, motion } from "motion/react";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { hueAt, pale } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type StreamSeries = { name: string; values: readonly number[] };

export type StreamRibbonProps = {
  /** Top to bottom. Every series has one value per sample (hours a week, say). */
  series: readonly StreamSeries[];
  /** Read after the total when one ribbon is shown alone. */
  unit?: string;
  "aria-label"?: string;
};

export const W = 380;
export const H = 180;
const GRAPHIC_TOP = 56;
export const SOLO_H = 120;
const SEAM = 2.5;

const REST_SHARE = 36;
const QUIET_SHARE = 20;

const SLIDE = { k: 300, c: 33 };
const SOLO = { k: 42, c: 13 };
const BACK = { k: 58, c: 15.2 };

const f = (v: number) => Math.round(v * 100) / 100;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

export function shares(totals: readonly number[]) {
  const all = sum(totals) || 1;
  const raw = totals.map(t => (t / all) * 100);
  const out = raw.map(Math.floor);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  const missing = 100 - sum(out);
  for (let k = 0; k < missing && k < order.length; k++) out[order[k][1]]++;
  return out;
}

export function soloPhase(p: number) {
  return { shrink: smooth(p / 0.6), flat: smooth((p - 0.3) / 0.7) };
}

export function edges(values: readonly (readonly number[])[], weights: readonly number[], flat: number, scale: number) {
  const n = values[0]?.length ?? 0;
  const out: number[][] = Array.from({ length: values.length + 1 }, () => Array(n).fill(0));
  for (let k = 0; k < n; k++) {
    let total = 0;
    for (let j = 0; j < values.length; j++) total += values[j][k] * weights[j] * scale;
    let y = (1 - flat) * (H / 2 - total / 2) + flat * (H - total);
    out[0][k] = y;
    for (let j = 0; j < values.length; j++) {
      y += values[j][k] * weights[j] * scale;
      out[j + 1][k] = y;
    }
  }
  return out;
}

const xAt = (k: number, n: number) => f((k * W) / Math.max(1, n - 1));
const line = (ys: readonly number[]) => ys.map((y, k) => `${k ? "L" : "M"}${xAt(k, ys.length)} ${f(y)}`).join("");
export function band(top: readonly number[], bottom: readonly number[]) {
  const n = top.length;
  let d = line(top);
  for (let k = n - 1; k >= 0; k--) d += `L${xAt(k, n)} ${f(bottom[k])}`;
  return `${d}Z`;
}
function edgeAt(all: readonly (readonly number[])[], at: number) {
  const i = Math.max(0, Math.min(all.length - 2, Math.floor(at)));
  const t = at - i;
  return all[i].map((y, k) => y + (all[i + 1][k] - y) * t);
}

function Digits({ text, reduced }: { text: string; reduced: boolean }) {
  const value = Number(text);
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState(1);
  if (value !== prev) {
    setDir(value > prev ? 1 : -1);
    setPrev(value);
  }
  const lift = reduced ? 0 : 1;
  return (
    <span className="flex overflow-hidden tabular-nums">
      <AnimatePresence initial={false} mode="popLayout">
        {Array.from(text, (char, i) => (
          <motion.span key={text.length - i} layout={reduced ? false : "position"} className="relative inline-grid"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: T_PRESS }}>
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

type Sim = { at: number; atV: number; p: number; pV: number; morph: number; edges: number[][] };

export function StreamRibbon({ series, unit = "hr", "aria-label": label = "Listening by genre" }: StreamRibbonProps) {
  const count = series.length;
  const values = useMemo(() => series.map(s => s.values), [series]);
  const totals = useMemo(() => values.map(sum), [values]);
  const percent = useMemo(() => shares(totals), [totals]);
  const lead = useMemo(() => totals.indexOf(Math.max(...totals)), [totals]);
  const restScale = useMemo(() => {
    const n = values[0]?.length ?? 0;
    let top = 0;
    for (let k = 0; k < n; k++) top = Math.max(top, sum(values.map(v => v[k])));
    return H / (top || 1);
  }, [values]);
  const restEdges = useMemo(() => edges(values, Array(count).fill(1), 0, restScale), [values, count, restScale]);

  const reduced = useReducedMotion();
  const [pointed, setPointed] = useState<number | null>(null);
  const [solo, setSolo] = useState<number | null>(null);
  const sim = useRef<Sim>({ at: lead, atV: 0, p: 0, pV: 0, morph: lead, edges: restEdges });
  const fills = useRef<(SVGPathElement | null)[]>([]);
  const groups = useRef<(SVGGElement | null)[]>([]);
  const seams = useRef<(SVGPathElement | null)[]>([]);
  const strong = useRef<SVGPathElement>(null);
  const frame = useRef(0);
  const id = useId();

  useLayoutEffect(() => {
    const s = sim.current;
    if (solo !== null) s.morph = solo;
    const atGoal = solo ?? pointed ?? lead;
    const pGoal = solo === null ? 0 : 1;

    const draw = () => {
      const { shrink, flat } = soloPhase(s.p);
      const weights = values.map((_, j) => (j === s.morph ? 1 : 1 - shrink));
      const soloScale = SOLO_H / (Math.max(...values[s.morph]) || 1);
      const all = edges(values, weights, flat, restScale + (soloScale - restScale) * flat);
      s.edges = all;
      for (let j = 0; j < count; j++) {
        fills.current[j]?.setAttribute("d", band(all[j], all[j + 1]));
        groups.current[j]?.setAttribute("opacity", String(f(clamp01(weights[j] / 0.25))));
      }
      for (let j = 1; j < count; j++) seams.current[j]?.setAttribute("d", line(all[j]));
      strong.current?.setAttribute("d", band(edgeAt(all, s.at), edgeAt(all, s.at + 1)));
    };

    cancelAnimationFrame(frame.current);
    if (reduced) {
      s.at = atGoal; s.atV = 0; s.p = pGoal; s.pV = 0;
      draw();
      return;
    }
    let last = 0;
    const tick = (now: number) => {
      const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      const sp = pGoal > s.p ? SOLO : BACK;
      for (let step = 0, steps = 4; step < steps; step++) {
        const h = dt / steps;
        s.atV += (-SLIDE.k * (s.at - atGoal) - SLIDE.c * s.atV) * h;
        s.at += s.atV * h;
        s.pV += (-sp.k * (s.p - pGoal) - sp.c * s.pV) * h;
        s.p += s.pV * h;
      }
      s.at = Math.max(0, Math.min(count - 1, s.at));
      if (s.p < 0 || s.p > 1) { s.p = clamp01(s.p); s.pV = 0; }
      let moving = false;
      if (Math.abs(s.at - atGoal) > 0.001 || Math.abs(s.atV) > 0.001) moving = true;
      else { s.at = atGoal; s.atV = 0; }
      if (Math.abs(s.p - pGoal) > 0.0005 || Math.abs(s.pV) > 0.0005) moving = true;
      else { s.p = pGoal; s.pV = 0; }
      draw();
      if (moving) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [pointed, solo, reduced, values, count, lead, restScale]);

  function hit(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((event.clientX - rect.left) * W) / rect.width;
    const y = ((event.clientY - rect.top) * H) / rect.height;
    const all = sim.current.edges;
    const n = all[0].length;
    const k = Math.max(0, Math.min(n - 1, Math.round((x / W) * (n - 1))));
    let best = 0;
    let gap = Infinity;
    for (let j = 0; j < count; j++) {
      const top = all[j][k];
      const bottom = all[j + 1][k];
      if (bottom - top < 0.5) continue;
      const d = y < top ? top - y : y > bottom ? y - bottom : 0;
      if (d < gap) { gap = d; best = j; }
    }
    return best;
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    if (solo !== null) return;
    const j = hit(event);
    if (j !== null) setPointed(j);
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.isTrusted && event.pointerType !== "touch") event.currentTarget.setPointerCapture?.(event.pointerId);
    point(event);
  }
  function leave(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch" && solo === null) setPointed(null);
  }
  function toggle() {
    if (solo !== null) { setSolo(null); return; }
    const s = sim.current;
    const j = s.p > 0.01 ? s.morph : pointed ?? lead;
    setPointed(j);
    setSolo(j);
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      if (solo !== null) setSolo(null);
      else if (pointed !== null) setPointed(null);
      else return;
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); return; }
    if (solo !== null) return;
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, Home: -count, End: count }[event.key];
    if (!step) return;
    event.preventDefault();
    setPointed(current => Math.max(0, Math.min(count - 1, (current ?? (step > 0 ? -1 : count)) + step)));
  }

  const shown = solo ?? pointed;
  const [lastShown, setLastShown] = useState(shown);
  const [nameDir, setNameDir] = useState(1);
  if (shown !== lastShown) {
    if (shown !== null && lastShown !== null) setNameDir(shown > lastShown ? 1 : -1);
    setLastShown(shown);
  }
  const name = shown === null ? "" : series[shown].name;
  const number = shown === null ? "" : String(solo !== null ? Math.round(totals[solo]) : percent[shown]);
  const suffix = solo !== null ? ` ${unit}` : "%";
  const status = shown === null ? "" : `${name}, ${number}${suffix}${solo !== null ? ", shown alone" : ""}`;
  const shade = (j: number) => (j === lead && shown === null ? hueAt(j) : pale(hueAt(j), shown === null ? REST_SHARE : QUIET_SHARE));

  return (
    <div data-stream-ribbon="" onReset={() => { setPointed(null); setSolo(null); }}
      className="relative h-[240px] w-[380px] font-sans text-dl-ink-primary">
      <div aria-hidden className="absolute top-0 left-0 flex h-10 w-[380px] items-center">
        <AnimatePresence initial={false}>
          {shown !== null && (
            <motion.div key="label" className="flex items-center gap-[9px] whitespace-nowrap"
              initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -3, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
              <span className="relative inline-grid text-[24px] leading-[29px] font-semibold tracking-[-0.6px]">
                <AnimatePresence initial={false} mode="popLayout" custom={nameDir}>
                  <motion.span key={name} className="col-start-1 row-start-1" custom={nameDir}
                    variants={{
                      enter: (d: number) => ({ opacity: 0, y: reduced ? 0 : 8 * d }),
                      idle: { opacity: 1, y: 0 },
                      leave: (d: number) => ({ opacity: 0, y: reduced ? 0 : -6 * d, transition: { duration: T_PRESS * 0.7, ease: EASE_EXIT } }),
                    }}
                    initial="enter" animate="idle" exit="leave"
                    transition={{ duration: T_ENTER, ease: EASE_ENTER, delay: T_PRESS * 0.4 }}>
                    {name}
                  </motion.span>
                </AnimatePresence>
              </span>
              <motion.span layout={reduced ? false : "position"} transition={{ duration: T_ENTER, ease: EASE_ENTER }}
                className="flex text-[17px] leading-[21px] font-medium text-dl-ink-muted">
                <Digits text={number} reduced={reduced} />
                <span className="relative inline-grid">
                  <AnimatePresence initial={false} mode="popLayout">
                    <motion.span key={suffix} className="col-start-1 row-start-1 whitespace-pre"
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: T_EXIT } }}
                      transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
                      {suffix}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </motion.span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <svg aria-hidden width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute left-0 overflow-visible" style={{ top: GRAPHIC_TOP }}>
        {series.map((s, j) => (
          <g key={s.name} ref={el => { groups.current[j] = el; }}>
            <path ref={el => { fills.current[j] = el; }} d={band(restEdges[j], restEdges[j + 1])} data-ribbon={s.name}
              style={{ fill: shade(j), transition: "fill var(--dl-motion-travel)" }} />
          </g>
        ))}
        {series.map((s, j) => j > 0 && (
          <path key={s.name} ref={el => { seams.current[j] = el; }} d={line(restEdges[j])} fill="none"
            strokeWidth={SEAM} strokeLinejoin="round" className="stroke-dl-subtle" />
        ))}
        <path ref={strong} d={band(restEdges[lead], restEdges[lead + 1])} data-strong=""
          strokeWidth={SEAM} strokeLinejoin="round" className="stroke-dl-subtle" style={{ fill: hueAt(shown ?? lead), transition: "fill var(--dl-motion-travel)" }} />
      </svg>
      <div role="listbox" tabIndex={0} aria-label={label}
        aria-activedescendant={shown === null ? undefined : `${id}-${shown}`}
        className="dl-focus-ring-offset absolute left-0 w-[380px] cursor-pointer touch-pan-y rounded-[10px]"
        style={{ top: GRAPHIC_TOP, height: H }}
        onPointerMove={point} onPointerDown={down} onPointerLeave={leave}
        onPointerCancel={() => { if (solo === null) setPointed(null); }}
        onClick={toggle} onKeyDown={key}
        onBlur={() => { if (solo === null) setPointed(null); }}>
        {series.map((s, j) => (
          <span key={s.name} id={`${id}-${j}`} role="option" aria-selected={shown === j} className="sr-only">
            {`${s.name}, ${percent[j]}%`}
          </span>
        ))}
      </div>
      <span role="status" className="sr-only">{status}</span>
    </div>
  );
}
