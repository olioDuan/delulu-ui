"use client";

import { animate, motion, MotionConfig, useMotionValue, useTransform } from "motion/react";
import { useRef, useState } from "react";
import { hueAt } from "@/lib/hues";
import { clamp } from "@/lib/kit";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface Figure {
  name: string;
  /** From the oldest to the newest. Every figure needs the same number of them. */
  values: readonly number[];
  format?: (value: number) => string;
}

export interface LineLoanProps {
  /** Three fit side by side. */
  figures?: readonly Figure[];
  onFigure?: (name: string) => void;
}

export const DEFAULT_FIGURES: readonly Figure[] = [
  { name: "Orders", values: [22, 25, 24, 31, 29, 36, 41, 38, 46, 52, 49, 61] },
  { name: "Rating", values: [4.1, 4.2, 4, 4.3, 4.4, 4.2, 4.5, 4.6, 4.5, 4.7, 4.6, 4.8], format: value => value.toFixed(1) },
  { name: "Returns", values: [9, 12, 8, 14, 11, 7, 9, 6, 8, 5, 6, 4] },
];
const W = 336;
const H = 130;

export function LineLoan({ figures = DEFAULT_FIGURES, onFigure }: LineLoanProps) {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const mix = useMotionValue(1);
  const pair = useRef<readonly [number, number]>([0, 0]);
  const plot = useRef<SVGSVGElement>(null);
  const last = figures[0].values.length - 1;
  const xOf = (i: number) => 6 + (i / last) * (W - 12);
  const heights = figures.map(({ values }) => {
    const low = Math.min(...values);
    const range = Math.max(...values) - low || 1;
    return values.map(value => H - 12 - ((value - low) / range) * (H - 28));
  });
  const yOf = (t: number, i: number) => heights[pair.current[0]][i] * (1 - t) + heights[pair.current[1]][i] * t;
  const line = useTransform(mix, t => {
    let d = `M${xOf(0)} ${yOf(t, 0)}`;
    for (let i = 1; i <= last; i++) {
      const mid = (xOf(i - 1) + xOf(i)) / 2;
      d += `C${mid} ${yOf(t, i - 1)} ${mid} ${yOf(t, i)} ${xOf(i)} ${yOf(t, i)}`;
    }
    return d;
  });
  const dot = useTransform(mix, t => yOf(t, at ?? last));

  function lend(index: number) {
    if (index === on) return;
    pair.current = [on, index];
    setOn(index);
    onFigure?.(figures[index].name);
    if (reduced) return mix.set(1);
    mix.set(0);
    animate(mix, 1, { type: "spring", visualDuration: 0.5, bounce: 0.28 });
  }
  function point(clientX: number) {
    const box = plot.current!.getBoundingClientRect();
    setAt(Math.round((clamp(((clientX - box.left) / box.width) * W - 6, 0, W - 12) / (W - 12)) * last));
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <div className="flex justify-between">
          {figures.map((figure, k) => {
            const { format = String, values } = figure;
            return (
              <button
                key={figure.name}
                type="button"
                aria-pressed={on === k}
                aria-label={`${figure.name}, ${format(values[last])}`}
                onPointerEnter={() => lend(k)}
                onFocus={() => lend(k)}
                onClick={() => lend(k)}
                className="dl-focus-ring rounded-[14px] px-1 text-left">
                <span className="block text-[15px] text-dl-ink-muted">{figure.name}</span>
                <Roll
                  text={format(values[on === k ? (at ?? last) : last])}
                  className={`text-[36px] leading-[44px] font-semibold tracking-[-1.2px] transition-opacity duration-200 ${on === k ? "" : "opacity-25"}`}
                />
              </button>
            );
          })}
        </div>
        <svg
          ref={plot}
          role="img"
          aria-label={`${figures[on].name}: ${figures[on].values.map(figures[on].format ?? String).join(", ")}`}
          width={W}
          height={H}
          className="mt-6 touch-pan-y overflow-visible"
          onPointerMove={e => point(e.clientX)}
          onPointerLeave={() => setAt(null)}>
          <rect width={W} height={H} fill="transparent" />
          <motion.path
            d={line}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            initial={false}
            animate={{ stroke: hueAt(on) }}
            transition={{ duration: 0.3 }}
          />
          <motion.circle
            cy={dot}
            r="8"
            stroke="var(--dl-bg-subtle)"
            strokeWidth="4"
            initial={false}
            animate={{ cx: xOf(at ?? last), fill: hueAt(on) }}
            transition={{ type: "spring", visualDuration: 0.2, bounce: 0.1 }}
          />
        </svg>
      </div>
    </MotionConfig>
  );
}
