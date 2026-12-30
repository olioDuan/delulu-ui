"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useRef, useState } from "react";
import { HUES } from "@/lib/hues";
import { arrow, clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TapePullProps {
  /** All three in centimeters. */
  start?: number;
  min?: number;
  max?: number;
  /** After letting go, and with every key. */
  onChange?: (cm: number) => void;
}

const W = 336;
const CASE = 124;
const C = CASE / 2;
const TAPE = 8;
const LINE = CASE - TAPE / 2;
const NEAR = CASE + 10;
const FAR = W - 8;
const HUB = 13;
const FULL = 49;
const PITCH = 5.4;
const YELLOW = HUES[4];

function coil(radius: number) {
  const turns = (radius - HUB) / PITCH;
  const steps = Math.ceil(turns * 26);
  let path = "";
  for (let i = steps; i >= 0; i--) {
    const turn = (i / steps) * turns;
    const r = radius - turn * PITCH;
    const angle = Math.PI / 2 + turn * Math.PI * 2;
    path += `${path ? "L" : "M"}${(C + Math.cos(angle) * r).toFixed(1)} ${(C + Math.sin(angle) * r).toFixed(1)}`;
  }
  return path;
}

export function TapePull({ start = 140, min = 60, max = 250, onChange }: TapePullProps) {
  const reduced = useReducedMotion();
  const tape = useMotionValue(start);
  const [out, setOut] = useState(start);
  const goal = useRef(start);
  useMotionValueEvent(tape, "change", value => setOut(value < min ? min + (min - value) * 0.7 : value));
  const cm = Math.round(out);
  const scale = (FAR - NEAR) / (max - min);
  const end = NEAR + (out - min) * scale;
  const radius = Math.sqrt(HUB ** 2 + (FULL ** 2 - HUB ** 2) * (1 - (out - min) / (max - min) / 1.35));

  function set(to: number, spring: { stiffness: number; damping: number } | { visualDuration: number; bounce: number }) {
    const next = clamp(Math.round(to), min, max);
    goal.current = next;
    if (reduced) tape.set(next);
    else animate(tape, next, { type: "spring", ...spring });
    onChange?.(next);
  }
  const settle = (to: number) => set(to, { visualDuration: 0.2, bounce: 0 });
  const pull = usePull<number>({
    start: () => {
      tape.stop();
      return out;
    },
    move: p => {
      const to = Math.max(min, p.from + p.dx / scale);
      tape.set(Math.min(to, max) + Math.max(0, to - max) * 0.12);
    },
    end: () => settle(tape.get()),
  });

  return (
    <div className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: CASE + 40 }}>
      <div className="absolute flex items-baseline gap-2" style={{ left: CASE + 22, top: 14 }}>
        <span className="text-[60px] leading-[64px] font-semibold tracking-[-2.4px] tabular-nums">{cm}</span>
        <span className="text-[20px] text-dl-ink-muted">cm</span>
      </div>
      <button
        type="button"
        aria-label="Reel the tape back in"
        onClick={() => set(min, { stiffness: 260, damping: 15 })}
        className="dl-focus-ring absolute top-0 left-0 rounded-full bg-dl-canvas shadow-[0_10px_24px_-12px_rgb(0_0_0/0.22)] transition-transform active:scale-[0.97] motion-reduce:transition-none"
        style={{ width: CASE, height: CASE }}
      />
      <svg aria-hidden="true" width={W} height={CASE + 40} className="pointer-events-none absolute inset-0 overflow-visible">
        <path d={coil(radius)} fill="none" stroke={YELLOW} strokeWidth="3.2" strokeLinecap="round" />
        <circle cx={C} cy={C} r={HUB - 4} fill="var(--dl-ink-primary)" />
        <path
          d={`M${C} ${C + radius}C${C + 22} ${C + radius} ${C + 14} ${LINE} ${C + 42} ${LINE}`}
          fill="none"
          stroke={YELLOW}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path d={`M${C + 44} ${LINE}H${end}`} stroke={YELLOW} strokeWidth={TAPE} />
        <rect x={C + 36} y={CASE - 15} width="13" height="15" rx="4" fill="var(--dl-ink-primary)" />
        {Array.from({ length: Math.floor(max / 10) + 1 }, (_, i) => {
          const x = end - i * 10 * scale;
          const long = i % 5 === 0;
          const seen = clamp((x - C - 28) / 24);
          return seen === 0 ? null : (
            <g key={i} opacity={seen}>
              <path
                d={`M${x} ${CASE + 7}v${long ? 9 : 5}`}
                stroke={long ? "var(--dl-ink-primary)" : "var(--dl-ink-faint)"}
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              {long && i > 0 && (
                <text x={x} y={CASE + 33} textAnchor="middle" fontSize="13" fill="var(--dl-ink-muted)" className="tabular-nums">
                  {i * 10}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <button
        type="button"
        role="slider"
        aria-label="Length"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={cm}
        aria-valuetext={`${cm} centimeters`}
        {...pull}
        onKeyDown={e => {
          const by = arrow(e);
          if (by) settle(goal.current + by * (e.shiftKey ? 10 : 1));
        }}
        className="group dl-focus-ring absolute grid h-[60px] w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center rounded-[14px]"
        style={{ left: end, top: CASE - 46 }}>
        <span className="mt-[10px] h-10 w-[10px] rounded-full bg-dl-inverse transition-transform duration-200 group-active:scale-x-125 motion-reduce:transition-none" />
      </button>
    </div>
  );
}
