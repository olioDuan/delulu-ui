"use client";

import { motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { HUES } from "@/lib/hues";
import { BOUNCY, SPRING } from "@/lib/kit";

export interface PaperSpot {
  id: string;
  text: string;
  x: number;
  y: number;
  bold?: boolean;
}

export interface ReadField {
  name: string;
  /** The `id` of the spot it was read from. */
  spot: string;
}

export interface PointBackProps {
  spots?: readonly PaperSpot[];
  /** Three fit next to the paper. */
  fields?: readonly ReadField[];
  onFix?: (field: string, spot: string) => void;
}

const SPOTS: readonly PaperSpot[] = [
  { id: "who", text: "Nordlicht", x: 16, y: 22, bold: true },
  { id: "sent", text: "2 March", x: 16, y: 48 },
  { id: "due", text: "16 March", x: 84, y: 48 },
  { id: "net", text: "€360", x: 104, y: 98 },
  { id: "tax", text: "€72", x: 104, y: 122 },
  { id: "sum", text: "€432", x: 104, y: 170, bold: true },
];
const FIELDS: readonly ReadField[] = [
  { name: "From", spot: "who" },
  { name: "Due", spot: "due" },
  { name: "Total", spot: "net" },
];
const PAPER = { width: 156, height: 212, top: 12, tilt: -1.5 };
const MARKER = `color-mix(in srgb, ${HUES[4]} 55%, transparent)`;
const ROW = 76;

const widthOf = (spot: PaperSpot) => spot.text.length * 7.6 + 12;
function hook(spot: PaperSpot) {
  const x = spot.x + widthOf(spot) - 4;
  return { x, y: PAPER.top + spot.y + 11 + Math.tan((PAPER.tilt * Math.PI) / 180) * (x - PAPER.width / 2) };
}

export function PointBack({ spots = SPOTS, fields = FIELDS, onFix }: PointBackProps) {
  const [moved, setMoved] = useState<Readonly<Record<string, string>>>({});
  const [active, setActive] = useState(fields[fields.length - 1].name);
  const spotOf = (field: ReadField) => spots.find(spot => spot.id === (moved[field.name] ?? field.spot)) ?? spots[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative font-sans text-dl-ink-primary select-none" style={{ width: 336, height: 248 }}>
        <div
          className="absolute left-0 rounded-[10px] bg-dl-canvas shadow-[0_14px_30px_-18px_rgb(0_0_0/0.35)]"
          style={{ width: PAPER.width, height: PAPER.height, top: PAPER.top, transform: `rotate(${PAPER.tilt}deg)` }}>
          <span className="absolute top-[105px] left-4 h-[7px] w-[78px] rounded-full bg-dl-filler-strong" />
          <span className="absolute top-[129px] left-4 h-[7px] w-14 rounded-full bg-dl-filler-strong" />
          <span className="absolute inset-x-4 top-[156px] h-[2px] bg-dl-inverse" />
          <span className="absolute top-[177px] left-4 h-[7px] w-9 rounded-full bg-dl-ink-muted" />
          {fields.map(field => {
            const spot = spotOf(field);
            return (
              <motion.span
                key={field.name}
                aria-hidden="true"
                className="absolute top-0 left-0 rounded-[7px]"
                initial={false}
                animate={{
                  x: spot.x - 5,
                  y: spot.y - 1,
                  width: widthOf(spot),
                  height: 24,
                  backgroundColor: active === field.name ? MARKER : "var(--dl-filler-bar-strong)",
                }}
                transition={SPRING}
              />
            );
          })}
          {spots.map(spot => (
            <button
              key={spot.id}
              type="button"
              aria-label={`${spot.text}, use it for ${active}`}
              onClick={() => {
                setMoved(all => ({ ...all, [active]: spot.id }));
                onFix?.(active, spot.id);
              }}
              className="dl-focus-ring absolute rounded-[7px] text-left text-[14px] leading-[22px] tabular-nums"
              style={{ left: spot.x, top: spot.y, width: widthOf(spot) - 8, fontWeight: spot.bold ? 650 : 450 }}>
              {spot.text}
            </button>
          ))}
        </div>
        <svg aria-hidden="true" width="336" height="248" className="pointer-events-none absolute inset-0 overflow-visible">
          {fields.map((field, i) => {
            const { x, y } = hook(spotOf(field));
            const on = active === field.name;
            const to = 48 + i * ROW;
            return (
              <motion.path
                key={field.name}
                fill="none"
                strokeLinecap="round"
                initial={false}
                animate={{
                  d: `M${x} ${y}C${x + 34} ${y} 170 ${to} 200 ${to}`,
                  stroke: on ? "var(--dl-ink-primary)" : "var(--dl-border-strong)",
                  strokeWidth: on ? 3 : 2.25,
                }}
                transition={SPRING}
              />
            );
          })}
        </svg>
        {fields.map((field, i) => {
          const spot = spotOf(field);
          const on = active === field.name;
          return (
            <button
              key={field.name}
              type="button"
              aria-pressed={on}
              onClick={() => setActive(field.name)}
              className="dl-focus-ring absolute left-[212px] w-[124px] rounded-[12px] text-left transition-opacity duration-200"
              style={{ top: 18 + i * ROW, opacity: on ? 1 : 0.42 }}>
              <span className="block text-[15px] leading-5 text-dl-ink-muted">{field.name}</span>
              <motion.span
                key={spot.id}
                className="block origin-left text-[25px] leading-9 font-semibold tracking-[-0.7px] whitespace-nowrap"
                initial={{ opacity: 0, x: -20, scale: 0.8 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={BOUNCY}>
                {spot.text}
              </motion.span>
            </button>
          );
        })}
      </div>
    </MotionConfig>
  );
}
