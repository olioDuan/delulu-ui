"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { hueAt } from "@/lib/hues";
import { SPRING, arrow, clamp, noise, useLoop, useOnScreen, usePull, useWidth } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface FlowModel {
  name: string;
  /** What a thousand requests cost. */
  cost: number;
  /** How many answers out of a hundred are right. */
  quality: number;
  hue?: string;
}

export interface FlowSplitProps {
  /** From the cheapest to the best. */
  models: readonly FlowModel[];
  /** Where the slider starts, from 0 for cheap to 1 for best. */
  defaultMix?: number;
  /** After every change, with the share of each model. */
  onChange?: (shares: Record<string, number>) => void;
  format?: (cost: number) => string;
  className?: string;
}

const ROW = 64;
const FULL = 78;
const DROPS = 34;
const KNOB = 28;
const dollars = (cost: number) => `$${cost.toFixed(2)}`;

function sharesAt(mix: number, count: number) {
  const raw = Array.from({ length: count }, (_, i) => Math.exp(-(((mix - i / Math.max(1, count - 1)) / 0.36) ** 2)) + 0.03);
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map(part => part / sum);
}

export function FlowSplit({ models, defaultMix = 0.35, onChange, format = dollars, className }: FlowSplitProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(root);
  const width = useWidth(root, 344);
  const mix = useMotionValue(defaultMix);
  const [at, setAt] = useState(defaultMix);
  useMotionValueEvent(mix, "change", setAt);
  const goal = useRef(defaultMix);
  const shares = sharesAt(clamp(at), models.length);

  const high = models.length * ROW;
  const long = width - 124;
  const out = (i: number) => (i + 0.5) * ROW;
  const bands = shares.map((share, i) => {
    const thick = share * FULL;
    const a = high / 2 - FULL / 2 + shares.slice(0, i).reduce((sum, part) => sum + part * FULL, 0);
    const b = out(i) - thick / 2;
    const near = long * 0.45;
    const far = long * 0.55;
    return {
      shape: `M0 ${a}C${near} ${a} ${far} ${b} ${long} ${b}V${b + thick}C${far} ${b + thick} ${near} ${a + thick} 0 ${a + thick}Z`,
      middle: [a + thick / 2, out(i)],
    };
  });

  const drops = useRef<SVGGElement>(null);
  useLoop((_, time) => {
    Array.from(drops.current?.children ?? []).forEach((drop, n) => {
      let left = noise(n, 3);
      let band = 0;
      while (band < shares.length - 1 && left > shares[band]) left -= shares[band++];
      const t = (time * (0.2 + noise(n, 7) * 0.1) + noise(n, 9)) % 1;
      const u = 1 - t;
      const [a, b] = bands[band].middle;
      const x = long * (3 * u * u * t * 0.45 + 3 * u * t * t * 0.55 + t ** 3);
      const y = a * (u ** 3 + 3 * u * u * t) + b * (3 * u * t * t + t ** 3) + (left / shares[band] - 0.5) * shares[band] * FULL * 0.7;
      drop.setAttribute("cx", String(x));
      drop.setAttribute("cy", String(y));
      drop.setAttribute("opacity", String(Math.min(1, t * 8, u * 8)));
    });
  }, seen && !reduced);

  function set(to: number) {
    const next = clamp(to);
    goal.current = next;
    onChange?.(Object.fromEntries(sharesAt(next, models.length).map((share, i) => [models[i].name, share])));
    if (reduced) mix.set(next);
    else animate(mix, next, SPRING);
  }
  const on = (x: number) => (x - KNOB / 2) / (width - KNOB);
  const pull = usePull<number>({
    start: p => {
      const off = on(p.x) - mix.get();
      mix.stop();
      if (Math.abs(off) * (width - KNOB) <= KNOB / 2 + 4) return off;
      set(on(p.x));
      return 0;
    },
    move: p => {
      if (!p.moved) return;
      mix.stop();
      mix.set(clamp(on(p.x) - p.from));
    },
    end: p => p.moved && set(mix.get()),
  });

  const total = (key: "cost" | "quality") => shares.reduce((sum, share, i) => sum + share * models[i][key], 0);
  const cost = format(total("cost"));
  const quality = Math.round(total("quality"));

  return (
    <div ref={root} className={cn("w-full font-sans text-dl-ink-primary select-none", className)}>
      <div className="relative" style={{ height: high }}>
        <svg
          aria-hidden="true"
          width={long}
          height={high}
          className="absolute inset-0"
          style={{ maskImage: "linear-gradient(90deg, transparent, #000 36px)" }}>
          {bands.map((band, i) => (
            <path key={models[i].name} d={band.shape} fill={models[i].hue ?? hueAt(i)} />
          ))}
          <g ref={drops} fill="#fff">
            {!reduced && Array.from({ length: DROPS }, (_, i) => <circle key={i} r="2.2" cx="-9" />)}
          </g>
        </svg>
        {models.map((model, i) => (
          <div key={model.name} className="absolute right-0 flex w-[112px] -translate-y-1/2 items-center justify-between" style={{ top: out(i) }}>
            <span>
              <span className="block text-[16px] leading-5 font-semibold">{model.name}</span>
              <span className="block text-[14px] leading-[18px] text-dl-ink-muted tabular-nums">{format(model.cost)}</span>
            </span>
            <span className="text-[16px] font-medium tabular-nums">{Math.round(shares[i] * 100)}%</span>
          </div>
        ))}
      </div>
      <button
        type="button"
        data-pad
        role="slider"
        aria-label="From cheaper to better"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        aria-valuetext={`${cost} per 1,000 requests, ${quality}% correct`}
        {...pull}
        onKeyDown={e => {
          const by = arrow(e);
          if (by) set(goal.current + by * 0.1);
        }}
        className="dl-focus-ring relative mt-5 block h-10 w-full cursor-grab touch-none rounded-full active:cursor-grabbing">
        <span className="absolute inset-x-3 top-1/2 h-[5px] -translate-y-1/2 overflow-hidden rounded-full bg-dl-hairline-strong">
          <span className="absolute inset-y-0 left-0 bg-dl-inverse" style={{ width: `${clamp(at) * 100}%` }} />
        </span>
        <span
          className="absolute top-1/2 size-7 -translate-1/2 rounded-full bg-dl-inverse ring-4 ring-dl-subtle"
          style={{ left: KNOB / 2 + clamp(at) * (width - KNOB) }}
        />
      </button>
      <div className="mt-3 flex justify-between text-[15px] leading-5 text-dl-ink-muted">
        <span>
          <span className="block text-[24px] leading-7 font-semibold tracking-[-0.6px] text-dl-ink-primary tabular-nums">{cost}</span>
          per 1,000 requests
        </span>
        <span className="text-right">
          <span className="block text-[24px] leading-7 font-semibold tracking-[-0.6px] text-dl-ink-primary tabular-nums">{quality}%</span>
          correct answers
        </span>
      </div>
    </div>
  );
}
