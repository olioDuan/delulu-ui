"use client";

import { animate, motion, motionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/cn";
import { HUES } from "@/lib/hues";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface DayEvent {
  id: string;
  title: string;
  /** Minutes after midnight. */
  start: number;
  end: number;
  /** The calendar it belongs to, which gives it its color. */
  calendar?: string;
}

export interface DayNudgeProps {
  title?: string;
  /** In order, without overlaps. */
  events?: readonly DayEvent[];
  /** First and last minute of the day. Nothing is pushed past them. */
  dayStart?: number;
  dayEnd?: number;
  /** The present minute. What is over stays where it is. */
  now?: number;
  /** A color per calendar. */
  calendars?: Record<string, string>;
  onChange?: (events: DayEvent[]) => void;
}

export const DEFAULT_EVENTS: readonly DayEvent[] = [
  { id: "invoices", title: "Send invoices", start: 540, end: 570, calendar: "work" },
  { id: "visit", title: "Studio visit", start: 600, end: 660, calendar: "work" },
  { id: "dentist", title: "Dentist", start: 720, end: 780, calendar: "home" },
  { id: "samples", title: "Paint samples", start: 810, end: 870, calendar: "work" },
];
export const DEFAULT_CALENDARS: Record<string, string> = { work: HUES[0], home: HUES[2] };

const W = 336;
const HEAD = 46;
const HOUR = 42;
const LEFT = 58;
const STEP = 15;
const SLOP = 3;
const PUSH = { type: "spring", visualDuration: 0.3, bounce: 0.28 } as const;
const LAND = { type: "spring", visualDuration: 0.32, bounce: 0.22 } as const;

const clock = (minute: number) => `${((Math.floor(minute / 60) + 11) % 12) + 1}:${String(minute % 60).padStart(2, "0")}`;
const hourName = (minute: number) => `${((minute / 60 + 11) % 12) + 1} ${minute < 720 ? "am" : "pm"}`;

export function nudge(events: readonly DayEvent[], index: number, wanted: number, floor: number, ceiling: number): { starts: number[]; over: number } {
  const long = (i: number) => events[i].end - events[i].start;
  const first = events.findIndex(event => event.start >= floor || event.end > floor);
  const before = events.slice(first, index).reduce((sum, _, i) => sum + long(first + i), 0);
  const after = events.slice(index).reduce((sum, _, i) => sum + long(index + i), 0);
  const start = Math.min(Math.max(wanted, floor + before), ceiling - after);
  const starts = events.map(event => event.start);
  starts[index] = start;
  for (let i = index + 1, edge = start + long(index); i < events.length; i++) {
    starts[i] = Math.max(events[i].start, edge);
    edge = starts[i] + long(i);
  }
  for (let i = index - 1, edge = start; i >= first; i--) {
    starts[i] = Math.min(events[i].start, edge - long(i));
    edge = starts[i];
  }
  return { starts, over: wanted - start };
}

interface Body { y: MotionValue<number>; squash: MotionValue<number> }

export function DayNudge({
  title = "Tuesday", events: given = DEFAULT_EVENTS, dayStart = 540, dayEnd = 960, now = 582, calendars = DEFAULT_CALENDARS, onChange,
}: DayNudgeProps) {
  const reduced = useReducedMotion();
  const [events, setEvents] = useState<readonly DayEvent[]>(given);
  const [starts, setStarts] = useState<readonly number[]>(() => given.map(event => event.start));
  const [held, setHeld] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; y: number; from: number; moved: boolean; starts: readonly number[] } | null>(null);

  const yOf = (minute: number) => HEAD + ((minute - dayStart) / 60) * HOUR;
  const [bodies] = useState(() => new Map(given.map(event => [event.id, { y: motionValue(yOf(event.start)), squash: motionValue(1) } satisfies Body])));
  const [jam] = useState(() => motionValue(0));
  const height = yOf(dayEnd) + 14;
  const floor = Math.max(dayStart, Math.ceil(now / STEP) * STEP, ...events.filter(event => event.start < now).map(event => event.end));
  const over = (event: DayEvent) => event.start < now;

  useEffect(() => () => { for (const body of bodies.values()) body.y.stop(); }, [bodies]);

  function place(next: readonly number[], hand: number | null) {
    const last = drag.current?.starts ?? starts;
    events.forEach((event, i) => {
      if (i === hand) return;
      const { y, squash } = bodies.get(event.id)!;
      const goal = yOf(next[i]);
      if (next[i] === last[i] && hand !== null) return;
      if (reduced) y.set(goal);
      else {
        animate(y, goal, PUSH);
        if (hand !== null) animate(squash, [squash.get(), 0.92, 1], { duration: 0.34, times: [0, 0.3, 1], ease: "easeOut" });
      }
    });
    if (drag.current) drag.current.starts = next;
    setStarts(next);
  }

  function settle(next: readonly number[]) {
    const done = events.map((event, i) => ({ ...event, start: next[i], end: next[i] + event.end - event.start }));
    setEvents(done);
    if (next.some((start, i) => start !== events[i].start)) onChange?.(done);
  }

  const localY = (event: { clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    return (event.clientY - box.top) / (box.height / height || 1);
  };

  function grab(event: ReactPointerEvent<HTMLElement>, index: number) {
    if (event.button !== 0 || drag.current || over(events[index])) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    const { y } = bodies.get(events[index].id)!;
    y.stop();
    drag.current = { index, y: localY(event), from: y.get(), moved: false, starts };
  }
  function pull(event: ReactPointerEvent) {
    const at = drag.current;
    if (!at) return;
    const moved = localY(event) - at.y;
    if (!at.moved) {
      if (Math.abs(moved) < SLOP) return;
      at.moved = true;
      setHeld(events[at.index].id);
    }
    const minute = dayStart + ((at.from + moved - HEAD) / HOUR) * 60;
    const free = nudge(events, at.index, minute, floor, dayEnd);
    const give = Math.sign(free.over) * 14 * (1 - Math.exp(-Math.abs(free.over) / 60));
    bodies.get(events[at.index].id)!.y.set(yOf(minute - free.over) + give);
    jam.set(free.over > 0 ? Math.min(1, free.over / 60) : 0);
    const { starts: next } = nudge(events, at.index, Math.round((minute - free.over) / STEP) * STEP, floor, dayEnd);
    if (next.some((start, i) => start !== at.starts[i])) place(next, at.index);
  }
  function drop(cancelled = false) {
    const at = drag.current;
    if (!at) return;
    const next = cancelled ? events.map(event => event.start) : at.starts;
    drag.current = null;
    setHeld(null);
    if (!at.moved) return;
    place(next, null);
    settle(next);
    if (reduced) jam.set(0);
    else animate(jam, 0, LAND);
    const { y } = bodies.get(events[at.index].id)!;
    if (reduced) y.set(yOf(next[at.index]));
    else animate(y, yOf(next[at.index]), LAND);
  }
  function key(event: KeyboardEvent, index: number) {
    const step = event.key === "ArrowDown" ? STEP : event.key === "ArrowUp" ? -STEP : 0;
    if (!step || over(events[index])) return;
    event.preventDefault();
    const { starts: next } = nudge(events, index, events[index].start + step, floor, dayEnd);
    place(next, null);
    settle(next);
  }

  const end = starts[starts.length - 1] + events[events.length - 1].end - events[events.length - 1].start;
  const hours = Array.from({ length: Math.floor((dayEnd - dayStart) / 60) + 1 }, (_, i) => dayStart + i * 60);
  const heldIndex = events.findIndex(event => event.id === held);

  return (
    <div ref={root} role="group" aria-label={title} data-day-nudge="" className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height }}>
      <span className="absolute top-0 left-0 flex items-baseline gap-2.5">
        <span className="text-[22px] leading-7 font-semibold tracking-[-0.4px]">{title}</span>
        <span className="flex gap-[5px] text-[15px] leading-5 text-dl-ink-muted">Done by <Roll text={clock(end)} className="font-medium text-dl-ink-primary" /></span>
      </span>
      {hours.map(minute => (
        <span key={minute} aria-hidden="true" className="absolute left-0 text-[13px] leading-4 text-dl-ink-faint tabular-nums" style={{ top: yOf(minute) - 3 }}>{hourName(minute)}</span>
      ))}
      {heldIndex >= 0 && (
        <motion.span aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute right-0 rounded-[14px] border-[1.5px] border-dashed border-dl-hairline-strong"
          style={{ left: LEFT, top: yOf(events[heldIndex].start), height: ((events[heldIndex].end - events[heldIndex].start) / 60) * HOUR - 4 }} />
      )}
      <span aria-hidden="true" className="pointer-events-none absolute right-0 h-[1.5px] rounded-full bg-dl-danger" style={{ left: LEFT, top: yOf(now) }}>
        <span className="absolute -top-[3px] -left-[3.5px] size-[7.5px] rounded-full bg-dl-danger" />
      </span>
      {events.map((event, i) => {
        const long = event.end - event.start;
        const from = clock(starts[i]);
        const to = clock(starts[i] + long);
        return (
          <Block key={event.id} body={bodies.get(event.id)!} jam={jam} held={held === event.id} over={over(event)} reduced={reduced} height={(long / 60) * HOUR - 4}
            hue={calendars[event.calendar ?? ""] ?? "var(--dl-ink-faint)"} title={event.title} from={from} to={to} moved={starts[i] !== event.start}
            label={`${event.title}, ${from} to ${to}`}
            onPointerDown={e => grab(e, i)} onPointerMove={pull} onPointerUp={() => drop()} onPointerCancel={() => drop(true)} onKeyDown={e => key(e, i)} />
        );
      })}
      <span role="status" className="sr-only">{held === null ? `Done by ${clock(end)}` : ""}</span>
    </div>
  );
}

function Block({ body, jam, held, over, reduced, height, hue, title, from, to, moved, label, ...handlers }: {
  body: Body; jam: MotionValue<number>; held: boolean; over: boolean; reduced: boolean; height: number; hue: string; title: string; from: string; to: string; moved: boolean; label: string;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void; onPointerMove: (event: ReactPointerEvent) => void; onPointerUp: () => void; onPointerCancel: () => void; onKeyDown: (event: KeyboardEvent) => void;
}) {
  const small = height < 30;
  const scaleY = useTransform(() => (over || reduced ? 1 : body.squash.get() * (1 - 0.05 * jam.get())));
  return (
    <motion.button type="button" aria-label={label} aria-disabled={over || undefined} {...handlers}
      className={cn("dl-focus-ring absolute top-0 right-0 touch-none text-left", small ? "rounded-[9px]" : "rounded-[14px]", over ? "cursor-default" : held ? "cursor-grabbing" : "cursor-grab")}
      style={{ left: LEFT, height, y: body.y, scaleY, originY: 1, zIndex: held ? 20 : 1 }}>
      <motion.span className="absolute inset-0 rounded-[inherit] bg-dl-canvas" initial={false}
        animate={{ rotate: held && !reduced ? -1.2 : 0, x: held && !reduced ? 5 : 0, scale: held && !reduced ? 1.015 : 1 }} transition={LAND}
        style={{
          boxShadow: held ? "0 16px 30px -8px rgb(0 0 0 / 0.24), 0 2px 6px rgb(0 0 0 / 0.07)" : "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.05), 0 1px 3px rgb(0 0 0 / 0.05)",
          transition: "box-shadow var(--dl-motion-enter)",
        }}>
        <span className="absolute w-[4px] rounded-full" style={{ background: hue, left: 9, top: small ? 4 : 8, bottom: small ? 4 : 8, opacity: over ? 0.4 : 1 }} />
        <span className={cn("absolute inset-y-0 right-3 left-[22px] flex", small ? "items-center justify-between" : "flex-col justify-center", over && "opacity-45")}>
          <span className={cn("truncate font-medium tracking-[-0.1px]", small ? "text-[13px] leading-4" : "text-[15px] leading-[18px]")}>{title}</span>
          <span className="flex gap-1 text-[13px] leading-4 text-dl-ink-muted">
            <Roll text={from} className={moved ? "font-medium text-dl-ink-primary" : ""} /> to <Roll text={to} className={moved ? "font-medium text-dl-ink-primary" : ""} />
          </span>
        </span>
      </motion.span>
    </motion.button>
  );
}
