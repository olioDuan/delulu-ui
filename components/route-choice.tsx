"use client";

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { Package } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { arrow } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface Way {
  id: string;
  name: string;
  when: string;
  price: string;
  /** How much the road winds. 0 is straight there. */
  turns: number;
}

export interface RouteChoiceProps {
  ways?: readonly Way[];
  /** The id of the way to begin with. */
  start?: string;
  label?: string;
  onPick?: (id: string) => void;
}

export const DEFAULT_WAYS: readonly Way[] = [
  { id: "collect", name: "Collect", when: "Today", price: "Free", turns: 0 },
  { id: "bike", name: "Bike", when: "Tomorrow", price: "€4", turns: 1 },
  { id: "post", name: "Post", when: "Friday", price: "€2", turns: 2 },
];
const W = 340;
const ROW = 76;
const FROM = 22;
const PARCEL = 34;

function road(turns: number, t: number) {
  const x = FROM + t * Math.min(202, 128 + turns * 44);
  const y = turns ? -17 * Math.sin(t * Math.PI * 2 * turns) * Math.sin(t * Math.PI) ** 0.6 : 0;
  return { x, y };
}
const drawn = (turns: number) =>
  Array.from({ length: 49 }, (_, i) => {
    const p = road(turns, i / 48);
    return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join("");

export function RouteChoice({ ways = DEFAULT_WAYS, start = ways[0].id, label = "Delivery", onPick }: RouteChoiceProps) {
  const reduced = useReducedMotion();
  const [on, setOn] = useState(() =>
    Math.max(
      0,
      ways.findIndex(way => way.id === start),
    ),
  );
  const [begun] = useState(on);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  const trip = useRef(0);
  const t = useMotionValue(0);
  const lane = useMotionValue(begun);
  const spot = useTransform(() => {
    const row = lane.get();
    const p = road(ways[Math.min(ways.length - 1, Math.max(0, Math.round(row)))].turns, t.get());
    return { x: p.x, y: p.y + (row + 0.5) * ROW };
  });
  const x = useTransform(spot, p => p.x - PARCEL / 2);
  const y = useTransform(spot, p => p.y - PARCEL / 2);
  useEffect(() => {
    if (reduced) return t.set(1);
    const run = animate(t, 1, { duration: 1.1, ease: [0.5, 0, 0.2, 1], delay: 0.3 });
    return () => run.stop();
  }, [reduced, t]);

  async function pick(i: number) {
    if (i === on) return;
    setOn(i);
    onPick?.(ways[i].id);
    if (reduced) {
      lane.set(i);
      t.set(1);
      return;
    }
    const mine = ++trip.current;
    await animate(t, 0, { duration: 0.22, ease: "easeIn" });
    if (mine !== trip.current) return;
    await animate(lane, i, { type: "spring", visualDuration: 0.24, bounce: 0.2 });
    if (mine !== trip.current) return;
    lane.set(i);
    animate(t, 1, { duration: 0.75 + ways[i].turns * 0.35, ease: [0.5, 0, 0.2, 1] });
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="relative font-sans text-dl-ink-primary select-none"
      style={{ width: W, height: ways.length * ROW }}>
      {ways.map((way, i) => (
        <button
          key={way.id}
          ref={el => {
            options.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={on === i}
          aria-label={`${way.name}, ${way.when}, ${way.price}`}
          tabIndex={on === i ? 0 : -1}
          onClick={() => pick(i)}
          onKeyDown={e => {
            const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : arrow(e);
            if (!by) return;
            e.preventDefault();
            const next = (i + by + ways.length) % ways.length;
            void pick(next);
            options.current[next]?.focus();
          }}
          className="dl-focus-ring absolute inset-x-0 rounded-[20px] text-left"
          style={{ top: i * ROW, height: ROW }}>
          <svg aria-hidden="true" width={W} height={ROW} viewBox={`0 ${-ROW / 2} ${W} ${ROW}`} className="absolute inset-0 overflow-visible">
            <path
              d={drawn(way.turns)}
              fill="none"
              stroke={on === i ? "var(--dl-ink-primary)" : "var(--dl-border-strong)"}
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ transition: "stroke 250ms" }}
            />
          </svg>
          <span
            className="absolute top-1/2 right-0 flex w-[88px] -translate-y-1/2 flex-col transition-colors duration-200"
            style={{ color: on === i ? "var(--dl-ink-primary)" : "var(--dl-ink-faint)" }}>
            <span className="text-[17px] leading-6 font-semibold">{way.when}</span>
            <span className="text-[14px] leading-5">
              {way.name}, {way.price}
            </span>
          </span>
        </button>
      ))}
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 grid place-items-center rounded-[11px] bg-dl-inverse text-dl-ink-inverse"
        style={{ x, y, width: PARCEL, height: PARCEL }}>
        <Package size={18} strokeWidth={2} />
      </motion.span>
    </div>
  );
}
