"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { HUES, deep } from "@/lib/hues";
import { arrow, clamp, lerp, useOnScreen, usePull } from "@/lib/kit";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TestDay {
  /** What share of the visitors signed up so far, in percent, for each of the two. */
  rates: readonly [number, number];
  /** How many have seen each of the two so far. */
  visitors: number;
}

export interface TwoHillsProps {
  names?: readonly [string, string];
  /** One for every day of the test, each with everything up to then. */
  days?: readonly TestDay[];
  /** How sure it has to be before one of them wins, in percent. */
  enough?: number;
}

const DAYS: readonly TestDay[] = Array.from({ length: 14 }, (_, i) => {
  const luck = Math.exp(-i / 2.4);
  return { rates: [4.1 + 0.62 * luck, 4.8 - 0.5 * luck], visitors: (i + 1) * 580 };
});
const W = 336;
const H = 150;
const EDGE = 14;
const COLORS = [HUES[2], HUES[0]];

const spread = (rate: number, visitors: number) => Math.sqrt((rate * (100 - rate)) / visitors);
function below(z: number) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.47047 * x);
  const half = (0.3480242 * t - 0.0958798 * t ** 2 + 0.7478556 * t ** 3) * Math.exp(-x * x) * 0.5;
  return z < 0 ? half : 1 - half;
}

export function TwoHills({ names = ["Short form", "Long form"], days = DAYS, enough = 95 }: TwoHillsProps) {
  const reduced = useReducedMotion();
  const last = days.length;
  const day = useMotionValue(1);
  const [at, setAt] = useState(1);
  useMotionValueEvent(day, "change", setAt);
  const root = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(root);
  const touched = useRef(false);
  const goal = useRef(last);
  useEffect(() => {
    if (!seen || touched.current) return;
    if (reduced) return day.set(last);
    const run = animate(day, last, { duration: 3.2, delay: 0.4, ease: [0.3, 0, 0.2, 1] });
    return () => run.stop();
  }, [day, last, reduced, seen]);

  const from = days[Math.floor(at) - 1];
  const to = days[Math.min(last, Math.ceil(at)) - 1];
  const part = at % 1;
  const means = [0, 1].map(i => lerp(from.rates[i], to.rates[i], part));
  const visitors = lerp(from.visitors, to.visitors, part);
  const wides = means.map(mean => spread(mean, visitors));

  const end = days[last - 1];
  const middle = (end.rates[0] + end.rates[1]) / 2;
  const reach = spread(middle, days[0].visitors) * 2;
  const rate = (x: number) => middle + (x / W - 0.5) * 2 * reach;
  const xOf = (value: number) => ((value - middle) / reach / 2 + 0.5) * W;
  const thin = spread(middle, end.visitors) * 1.5;
  const height = (value: number, i: number) => Math.exp(-(((value - means[i]) / wides[i]) ** 2) / 2) * Math.min(1, thin / wides[i]) * 0.92 * H;
  function hill(high: (value: number) => number) {
    let path = `M0 ${H}`;
    for (let x = 0; x <= W; x += 4) path += `L${x} ${(H - high(rate(x))).toFixed(1)}`;
    return `${path}V${H}Z`;
  }
  const ahead = means[1] > means[0] ? 1 : 0;
  const sure = Math.round(100 * below(Math.abs(means[1] - means[0]) / Math.hypot(...wides)));
  const won = sure >= enough;
  const apart = Math.max(0, 22 - Math.abs(xOf(means[1]) - xOf(means[0])) / 2);

  function put(x: number) {
    const to = 1 + clamp((x - EDGE) / (W - 2 * EDGE)) * (last - 1);
    goal.current = Math.round(to);
    day.set(to);
  }
  const pull = usePull({
    start: p => {
      touched.current = true;
      day.stop();
      put(p.x);
    },
    move: p => put(p.x),
  });

  return (
    <div ref={root} className="font-sans text-dl-ink-primary select-none" style={{ width: W }}>
      <div className="flex items-baseline justify-between">
        <span
          role="status"
          className="text-[26px] leading-9 font-semibold tracking-[-0.7px]"
          style={{ color: won ? deep(COLORS[ahead]) : undefined, transition: "color 240ms" }}>
          {won ? `${names[ahead]} wins` : "Too early"}
        </span>
        <span className="flex items-baseline gap-1.5 text-[16px] text-dl-ink-muted">
          <Roll text={`${sure}%`} className="text-[22px] font-semibold text-dl-ink-primary" /> sure
        </span>
      </div>
      <svg
        role="img"
        aria-label={`Day ${Math.round(at)}: ${names.map((name, i) => `${name} ${means[i].toFixed(1)}%`).join(", ")}`}
        width={W}
        height={H + 3}
        className="mt-4 block overflow-hidden">
        {COLORS.map((color, i) => (
          <path key={color} d={hill(value => height(value, i))} fill={color} />
        ))}
        <path d={hill(value => Math.min(height(value, 0), height(value, 1)))} fill="var(--dl-ink-primary)" />
        <path d={`M0 ${H + 1.5}H${W}`} stroke="var(--dl-ink-primary)" strokeWidth="3" />
      </svg>
      <div aria-hidden="true" className="relative h-8 text-[15px] font-medium">
        {means.map((mean, i) => (
          <span
            key={i}
            className="absolute top-2 -translate-x-1/2 tabular-nums"
            style={{ left: clamp(xOf(mean) + (i === ahead ? apart : -apart), 24, W - 24), color: deep(COLORS[i]) }}>
            {mean.toFixed(1)}%
          </span>
        ))}
      </div>
      <button
        type="button"
        role="slider"
        data-pad
        aria-label="Day"
        aria-valuemin={1}
        aria-valuemax={last}
        aria-valuenow={Math.round(at)}
        {...pull}
        onKeyDown={e => {
          const by = arrow(e);
          if (!by) return;
          goal.current = clamp((touched.current ? goal.current : Math.round(at)) + by, 1, last);
          touched.current = true;
          if (reduced) day.set(goal.current);
          else animate(day, goal.current, { duration: 0.2 });
        }}
        className="dl-focus-ring relative mt-3 flex h-9 w-full cursor-grab touch-none items-center justify-between rounded-full px-[11px] active:cursor-grabbing">
        {days.map((_, i) => (
          <span
            key={i}
            className="size-[6px] rounded-full transition-colors"
            style={{ background: i + 1 <= at ? "var(--dl-ink-primary)" : "var(--dl-border-strong)" }}
          />
        ))}
        <span
          className="absolute top-1/2 grid h-7 min-w-7 -translate-1/2 place-items-center rounded-full bg-dl-inverse px-2 text-[14px] font-semibold text-dl-ink-inverse tabular-nums"
          style={{ left: EDGE + ((at - 1) / (last - 1)) * (W - 2 * EDGE) }}>
          {Math.round(at)}
        </span>
      </button>
    </div>
  );
}
