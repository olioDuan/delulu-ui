"use client";

import { animate, motion, MotionConfig, useMotionValue, useMotionValueEvent } from "motion/react";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { HUES, deep } from "@/lib/hues";
import { Face, Go, SPRING, STEP, arrow, clamp, usePull, useWidth } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface Attendee {
  name: string;
  /** When they already have something, as hours from and to. Half past ten is 10.5. */
  busy: readonly (readonly [number, number])[];
}

export interface CommonGapProps {
  people: readonly Attendee[];
  /** The day, in hours. */
  from?: number;
  to?: number;
  /** Where the meeting starts out, and how long it is. */
  start?: number;
  hours?: number;
  onBook?: (meeting: { start: number; hours: number }) => void;
  className?: string;
}

const SIDE = 44;
const ROW = 46;
const GRID = 0.25;
const SHORTEST = 0.5;
const LONGEST = 3;
const BLUE = HUES[0];
const ORANGE = HUES[2];

const round = (hour: number) => Math.round(hour / GRID) * GRID;
const clock = (hour: number) => `${Math.floor(hour)}:${String(Math.round((hour % 1) * 60)).padStart(2, "0")}`;
const names = (all: readonly string[]) => (all.length < 2 ? all.join() : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`);

export function CommonGap({ people, from = 9, to = 17, start = from, hours = 1, onBook, className }: CommonGapProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root, 344);
  const px = (width - SIDE) / (to - from);
  const place = useMotionValue(start);
  const [at, setAt] = useState(start);
  useMotionValueEvent(place, "change", setAt);
  const [long, setLong] = useState(hours);
  const [booked, setBooked] = useState(false);
  const goal = useRef(start);

  const slot = round(at);
  const hits = ([a, b]: readonly [number, number], hour = slot) => a < hour + long - 0.01 && b > hour + 0.01;
  const busy = (hour: number) => people.filter(person => person.busy.some(block => hits(block, hour))).map(person => person.name);
  const missing = busy(slot);
  const good = missing.length === 0;
  const free: [number, number][] = [];
  for (let hour = from; hour < to; hour += GRID) {
    if (people.some(person => person.busy.some(([a, b]) => a < hour + GRID && b > hour))) continue;
    const last = free[free.length - 1];
    if (last?.[1] === hour) last[1] = hour + GRID;
    else free.push([hour, hour + GRID]);
  }

  function move(hour: number) {
    const next = clamp(round(hour), from, to - long);
    goal.current = next;
    if (reduced) place.set(next);
    else animate(place, next, SPRING);
  }
  function settle(hour: number) {
    const near = free
      .filter(([a, b]) => b - a >= long)
      .map(([a, b]) => clamp(round(hour), a, b - long))
      .sort((a, b) => Math.abs(a - hour) - Math.abs(b - hour))[0];
    move(near !== undefined && Math.abs(near - hour) < 0.75 ? near : hour);
  }
  const pull = usePull<number>({
    start: () => {
      setBooked(false);
      place.stop();
      return place.get();
    },
    move: p => place.set(clamp(p.from + p.dx / px, from, to - long)),
    end: () => settle(place.get()),
  });
  const stretch = (next: number) => {
    setBooked(false);
    setLong(clamp(round(next), SHORTEST, Math.min(LONGEST, to - slot)));
  };
  const edge = usePull<number>({ start: () => long, move: p => stretch(p.from + p.dx / px) });

  const color = booked || good ? BLUE : "var(--dl-ink-primary)";
  const when = `${clock(slot)} to ${clock(slot + long)}`;
  const who = good
    ? "Everyone is free"
    : missing.length === people.length
      ? "Nobody is free"
      : `${names(missing)} ${missing.length > 1 ? "are" : "is"} busy`;
  const high = people.length * ROW;

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} className={cn("w-full font-sans text-dl-ink-primary select-none", className)}>
        <div className="text-[28px] leading-9 font-semibold tracking-[-0.9px] tabular-nums">{when}</div>
        <div role="status" className="text-[16px] leading-6 transition-colors" style={{ color: good ? "var(--dl-ink-muted)" : deep(ORANGE, 88) }}>
          {who}
        </div>
        <div
          className="relative mt-4"
          style={{ height: high + 30 }}
          onClick={e => {
            const box = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - box.left) / box.width) * width - SIDE;
            if (x < 0 || (e.target as Element).closest("[data-meeting]")) return;
            setBooked(false);
            settle(from + x / px - long / 2);
          }}>
          {people.map((person, row) => {
            const out = missing.includes(person.name);
            return (
              <div key={person.name} className="absolute inset-x-0" style={{ top: row * ROW, height: ROW }}>
                <motion.span
                  className="absolute top-[7px] left-0"
                  title={person.name}
                  initial={false}
                  animate={{ opacity: out ? 0.3 : 1, scale: out ? 0.86 : 1 }}
                  transition={STEP}>
                  <Face name={person.name} size={32} />
                </motion.span>
                {person.busy.map(block => (
                  <span
                    key={block[0]}
                    className="absolute top-[6px] rounded-[9px] transition-colors duration-150"
                    style={{
                      left: SIDE + (block[0] - from) * px + 1.5,
                      width: (block[1] - block[0]) * px - 3,
                      height: ROW - 12,
                      background: hits(block) ? ORANGE : "var(--dl-filler-bar-strong)",
                    }}
                  />
                ))}
              </div>
            );
          })}
          {free.map(([a, b]) => (
            <span
              key={a}
              aria-hidden="true"
              className="absolute h-[3px] rounded-full"
              style={{ top: high + 4, left: SIDE + (a - from) * px + 1.5, width: (b - a) * px - 3, background: BLUE }}
            />
          ))}
          {Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + i * 2).map(hour => (
            <span
              key={hour}
              aria-hidden="true"
              className="absolute w-8 text-center text-[13px] leading-4 text-dl-ink-muted tabular-nums"
              style={{ top: high + 13, left: Math.min(SIDE + (hour - from) * px - 16, width - 25) }}>
              {hour}
            </span>
          ))}
          <div data-meeting="" className="absolute top-0" style={{ left: SIDE + (at - from) * px, width: long * px, height: high }}>
            <button
              type="button"
              role="slider"
              aria-label="Start of the meeting"
              aria-valuemin={from}
              aria-valuemax={to - long}
              aria-valuenow={slot}
              aria-valuetext={`${when}, ${who}`}
              {...pull}
              onKeyDown={e => {
                const by = arrow(e);
                if (!by) return;
                setBooked(false);
                if (e.shiftKey) stretch(long + by * GRID);
                else move(goal.current + by * GRID);
              }}
              className="dl-focus-ring absolute inset-0 cursor-grab touch-none rounded-[13px] border-[2.5px] transition-[background-color,border-color] duration-200 active:cursor-grabbing"
              style={{ borderColor: color, background: booked ? BLUE : good ? `color-mix(in srgb, ${BLUE} 14%, transparent)` : "transparent" }}
            />
            <span
              {...edge}
              aria-hidden="true"
              className="absolute inset-y-0 -right-3 grid w-6 cursor-ew-resize touch-none place-items-center">
              <span className="h-7 w-[7px] rounded-full ring-[3px] ring-dl-subtle transition-colors duration-200" style={{ background: color }} />
            </span>
          </div>
        </div>
        <Go
          className="mt-5 w-full"
          quiet={booked}
          disabled={!good}
          onClick={() => {
            setBooked(!booked);
            if (!booked) onBook?.({ start: slot, hours: long });
          }}>
          {booked ? "Booked, undo" : `Book ${clock(slot)}`}
        </Go>
      </div>
    </MotionConfig>
  );
}
