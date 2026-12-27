"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface MetricPoint {
  /** Short day label, shown in the reading while scrubbing, such as "Mar 14". */
  label: string;
  value: number;
}

export interface ScrubMetricCardProps {
  /** What is counted, such as "API requests". */
  title: string;
  /** The resting period, shown after the title, such as "last 30 days". */
  period?: string;
  data: MetricPoint[];
  /** The resting reading. Defaults to the sum of `data`. */
  total?: number;
  /** The resting change as a fraction, such as 0.064 for +6.4%. */
  change?: number;
  /** Shown over a flat line when every value is zero. */
  emptyLabel?: string;
  /** Unit read out by screen readers after each value. */
  unit?: string;
  format?: (value: number) => string;
  className?: string;
}

const H = 104;
const PAD_Y = 8;
const ROW = 38;
const DEFAULT_WIDTH = 316;
const formatter = new Intl.NumberFormat("en-US");
const percent = (change: number) => `${change >= 0 ? "+" : "−"}${Math.abs(change * 100).toFixed(1)}%`;

function monotone(xs: number[], ys: number[]) {
  const n = xs.length;
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const m = xs.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let path = `M${xs[0]},${ys[0]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    path += `C${xs[i] + h},${ys[i] + m[i] * h} ${xs[i + 1] - h},${ys[i + 1] - m[i + 1] * h} ${xs[i + 1]},${ys[i + 1]}`;
  }
  return path;
}

function RollingNumber({ text, fast, reduced }: { text: string; fast: boolean; reduced: boolean }) {
  const chars = [...text];
  const duration = reduced ? 0 : fast ? 140 : 300;
  return (
    <span aria-hidden="true" className="flex overflow-hidden" style={{ height: ROW }}>
      {chars.map((char, i) => {
        const key = chars.length - i;
        if (!/\d/.test(char)) return <span key={`s${key}`}>{char}</span>;
        return (
          <span key={key} className="relative inline-block">
            <span className="invisible">0</span>
            <span className="absolute inset-x-0 top-0 flex flex-col items-center"
              style={{
                transform: `translateY(${-Number(char) * ROW}px)`,
                transition: `transform ${duration}ms var(--dl-motion-travel-ease)`,
              }}>
              {Array.from({ length: 10 }, (_, d) => <span key={d} style={{ height: ROW }}>{d}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function ScrubMetricCard({
  title, period = "last 30 days", data, total, change, emptyLabel = "No data yet",
  unit = "", format = n => formatter.format(n), className,
}: ScrubMetricCardProps) {
  const reduced = useReducedMotion();
  const chart = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [index, setIndex] = useState<number | null>(null);
  const labelId = useId();

  useLayoutEffect(() => {
    const el = chart.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setWidth(el.offsetWidth || DEFAULT_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const empty = data.length < 2 || data.every(p => p.value === 0);
  const geometry = useMemo(() => {
    if (empty) return null;
    const values = data.map(p => p.value);
    const min = Math.min(...values), max = Math.max(...values);
    const xs = data.map((_, i) => (i / (data.length - 1)) * width);
    const ys = values.map(v => PAD_Y + (1 - (v - min) / (max - min || 1)) * (H - PAD_Y * 2));
    return { xs, ys, path: monotone(xs, ys) };
  }, [data, empty, width]);

  const active = index !== null && !empty ? index : null;
  const value = active !== null ? data[active].value : (total ?? data.reduce((sum, p) => sum + p.value, 0));
  const delta = active !== null
    ? active > 0 && data[active - 1].value ? data[active].value / data[active - 1].value - 1 : undefined
    : empty ? undefined : change;
  const caption = `${title}, ${active !== null ? data[active].label : period}`;

  function scrubTo(clientX: number) {
    const rect = chart.current!.getBoundingClientRect();
    if (!rect.width) return;
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setIndex(Math.round(fraction * (data.length - 1)));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (empty || (event.pointerType === "touch" && !event.buttons)) return;
    scrubTo(event.clientX);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = data.length - 1;
    const from = index ?? last;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (event.key === "Escape") return setIndex(null);
    if (next === undefined) return;
    event.preventDefault();
    setIndex(Math.min(last, Math.max(0, next)));
  }

  const x = active !== null && geometry ? geometry.xs[active] : 0;
  const y = active !== null && geometry ? geometry.ys[active] : 0;
  const settle = reduced ? "none" : "clip-path var(--dl-motion-enter)";

  return (
    <div data-scrub-metric-card="" className={cn("flex w-full flex-col gap-[18px] rounded-[20px] bg-dl-canvas px-5 pt-[18px] pb-5 text-dl-ink-primary shadow-dl-border-rest", className)}>
      <div className="flex flex-col gap-px">
        <span id={labelId} className="truncate text-[13px] leading-[18px] text-dl-ink-muted">{caption}</span>
        <div className="flex items-baseline gap-2.5">
          <span className="text-[32px] leading-[38px] font-semibold tracking-[-0.8px] tabular-nums">
            <RollingNumber text={format(value)} fast={active !== null} reduced={reduced} />
            <span className="sr-only">{format(value)}</span>
          </span>
          {delta !== undefined && (
            <span className={cn("text-[14px] leading-5 font-medium tracking-[-0.08px] tabular-nums", delta >= 0 ? "text-dl-success" : "text-dl-danger")}>
              {percent(delta)}
            </span>
          )}
        </div>
      </div>
      <div
        ref={chart}
        role="slider"
        tabIndex={empty ? -1 : 0}
        aria-labelledby={labelId}
        aria-disabled={empty || undefined}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, data.length - 1)}
        aria-valuenow={active ?? Math.max(0, data.length - 1)}
        aria-valuetext={active !== null ? `${data[active].label}, ${format(data[active].value)}${unit && ` ${unit}`}` : `${period}, ${format(value)}${unit && ` ${unit}`}`}
        onPointerMove={onPointerMove}
        onPointerDown={event => !empty && scrubTo(event.clientX)}
        onPointerLeave={event => event.pointerType !== "touch" && setIndex(null)}
        onPointerUp={event => event.pointerType === "touch" && setIndex(null)}
        onPointerCancel={() => setIndex(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setIndex(null)}
        className="dl-focus-ring relative w-full rounded-[4px] outline-offset-4 select-none"
        style={{ height: H, touchAction: "pan-y" }}
      >
        {geometry ? (
          <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} fill="none" aria-hidden="true" className="absolute inset-0 overflow-visible">
            <path d={geometry.path} stroke="var(--dl-border-strong)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
            <path d={geometry.path} stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"
              data-scrub-past=""
              style={{
                clipPath: active !== null ? `inset(-4px ${width - x}px -4px -4px)` : `inset(-4px -4px -4px -4px)`,
                transition: active !== null ? "none" : settle,
              }} />
          </svg>
        ) : (
          <>
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-[1px] bg-dl-hairline-strong" />
            <span className="absolute inset-x-0 top-10 text-center text-[13px] leading-[18px] text-dl-ink-muted">{emptyLabel}</span>
          </>
        )}
        {active !== null && (
          <span aria-hidden="true" data-scrub-crosshair="" className="pointer-events-none absolute top-0 left-0"
            style={{ transform: `translate(${x}px, ${y}px)`, transition: reduced ? "none" : "transform 90ms var(--dl-motion-press-ease)" }}>
            <span className="absolute top-0 -left-px w-px bg-dl-hairline-strong" style={{ height: H - y }} />
            <span className="absolute -top-1.5 -left-1.5 size-3 rounded-full border-2 border-dl-canvas bg-dl-ink-primary" />
          </span>
        )}
      </div>
    </div>
  );
}
