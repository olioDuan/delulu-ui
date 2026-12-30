"use client";

import { motion, MotionConfig } from "motion/react";
import { useId, useState } from "react";
import { hueAt, pale } from "@/lib/hues";
import { SPRING, arrow, clamp, usePull } from "@/lib/kit";
import { Roll } from "@/lib/roll";

export interface LoafPart {
  name: string;
  /** Its part of the whole, from 0 to 1. Together they make 1. */
  share: number;
}

export interface LoafCutProps {
  parts?: readonly LoafPart[];
  total?: number;
  currency?: string;
  /** After every cut, with the amounts in the order of the parts. */
  onCut?: (amounts: number[]) => void;
}

const PARTS: readonly LoafPart[] = [
  { name: "Rent", share: 0.4 },
  { name: "Food", share: 0.24 },
  { name: "Fun", share: 0.16 },
  { name: "Save", share: 0.2 },
];
const W = 336;
const TOP = 38;
const H = 112;
const FLOOR = TOP + H;
const THIN = 0.13;
const STEP = 20;
const LOAF = `M16 ${FLOOR}Q6 ${FLOOR} 6 ${FLOOR - 12}V${TOP + 58}C-8 ${TOP + 42} -4 ${TOP + 2} 38 ${TOP + 2}Q168 ${TOP - 28} 298 ${TOP + 2}C340 ${TOP + 2} 344 ${TOP + 42} 330 ${TOP + 58}V${FLOOR - 12}Q330 ${FLOOR} 320 ${FLOOR}Z`;

export function LoafCut({ parts = PARTS, total = 2600, currency = "€", onCut }: LoafCutProps) {
  const id = useId();
  const [cuts, setCuts] = useState(() => parts.slice(1).map((_, i) => parts.slice(0, i + 1).reduce((sum, part) => sum + part.share, 0)));
  const [held, setHeld] = useState<number | null>(null);
  const edges = [0, ...cuts, 1];
  const amounts = (all: readonly number[]) => parts.map((_, i) => Math.round((all[i + 1] - all[i]) * total));
  const shown = amounts(edges);

  function move(i: number, to: number) {
    const next = clamp((Math.round((to * total) / STEP) * STEP) / total, edges[i] + THIN, edges[i + 2] - THIN);
    const moved = cuts.map((cut, k) => (k === i ? next : cut));
    setCuts(moved);
    return [0, ...moved, 1];
  }

  return (
    <MotionConfig reducedMotion="user">
      <div data-pad className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: 232 }}>
        <svg aria-hidden="true" width={W} height={FLOOR + 4} className="absolute inset-0 overflow-visible">
          <defs>
            <clipPath id={id}>
              <path d={LOAF} />
            </clipPath>
            {parts.map((_, i) => (
              <clipPath key={i} id={`${id}${i}`}>
                <rect x={edges[i] * W} width={(edges[i + 1] - edges[i]) * W} height={FLOOR} />
              </clipPath>
            ))}
          </defs>
          <g clipPath={`url(#${id})`}>
            {parts.map((part, i) => (
              <path key={part.name} d={LOAF} clipPath={`url(#${id}${i})`} fill={pale(hueAt(i), 26)} stroke={hueAt(i)} strokeWidth="22" />
            ))}
          </g>
          {cuts.map((cut, i) => (
            <path
              key={i}
              d={`M${cut * W} 0V${FLOOR + 4}`}
              stroke="var(--dl-bg-subtle)"
              strokeWidth={held === i ? 10 : 6}
              style={{ transition: "stroke-width 160ms" }}
            />
          ))}
        </svg>
        {parts.map((part, i) => (
          <motion.div
            key={part.name}
            className="absolute flex -translate-x-1/2 flex-col items-center"
            style={{ top: FLOOR + 14, left: ((edges[i] + edges[i + 1]) / 2) * W }}
            initial={false}
            animate={{ y: held !== null && (held === i || held + 1 === i) ? 4 : 0 }}
            transition={SPRING}>
            <Roll text={`${currency}${shown[i]}`} className="text-[19px] leading-7 font-semibold tracking-[-0.4px]" />
            <span className="text-[15px] text-dl-ink-muted">{part.name}</span>
          </motion.div>
        ))}
        {cuts.map((cut, i) => (
          <Knife
            key={i}
            index={i}
            x={cut * W}
            label={`Between ${parts[i].name} and ${parts[i + 1].name}`}
            value={shown[i]}
            min={Math.ceil(THIN * total)}
            max={Math.round((edges[i + 2] - edges[i] - THIN) * total)}
            step={(STEP / total) * W}
            text={`${parts[i].name} ${currency}${shown[i]}, ${parts[i + 1].name} ${currency}${shown[i + 1]}`}
            onHold={() => setHeld(i)}
            onMove={x => move(i, x / W)}
            onPut={x => {
              setHeld(null);
              onCut?.(amounts(move(i, x / W)));
            }}
          />
        ))}
      </div>
    </MotionConfig>
  );
}

function Knife({
  index,
  x,
  label,
  value,
  min,
  max,
  step,
  text,
  onHold,
  onMove,
  onPut,
}: {
  index: number;
  x: number;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
  onHold: () => void;
  onMove: (x: number) => void;
  onPut: (x: number) => void;
}) {
  const pull = usePull<number>({
    start: () => {
      onHold();
      return x;
    },
    move: p => onMove(p.from + p.dx),
    end: p => onPut(p.from + p.dx),
  });
  return (
    <button
      type="button"
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={text}
      {...pull}
      onKeyDown={e => {
        const by = arrow(e);
        if (by) onPut(x + by * step);
      }}
      className="dl-focus-ring absolute top-0 grid w-9 -translate-x-1/2 cursor-ew-resize touch-none justify-items-center rounded-full"
      style={{ left: x, height: FLOOR + 4 }}>
      <span className="h-[46px] w-[10px] rounded-full bg-dl-inverse shadow-[0_0_0_4px_var(--dl-bg-subtle)]" />
    </button>
  );
}
