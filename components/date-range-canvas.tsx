"use client";

import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState, useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

export interface DateRange {
  start: Date | null;
  end: Date | null;
}

export interface DateRangePreset {
  label: string;
  /** The range this preset picks, given today. */
  range: (today: Date) => { start: Date; end: Date };
}

export interface DateRangeCanvasProps {
  value?: DateRange;
  defaultValue?: DateRange;
  onValueChange?: (range: DateRange) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The month shown first. Defaults to the end of the range, then its start, then today. */
  defaultMonth?: Date;
  /** Anchors the presets and `aria-current`. Defaults to the current date. */
  today?: Date;
  presets?: DateRangePreset[];
  /** `sm` is the compact grid for short surfaces. */
  size?: "md" | "sm";
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}

const DAY_MS = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];
const WEEKDAYS = [
  ["S", "Sunday"], ["M", "Monday"], ["T", "Tuesday"], ["W", "Wednesday"],
  ["T", "Thursday"], ["F", "Friday"], ["S", "Saturday"],
] as const;

const toDay = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
const fromDay = (n: number) => {
  const u = new Date(n * DAY_MS);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
};
const partsOf = (n: number) => {
  const u = new Date(n * DAY_MS);
  return { y: u.getUTCFullYear(), m: u.getUTCMonth(), d: u.getUTCDate(), wd: u.getUTCDay() };
};
const dayOf = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / DAY_MS);
const iso = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const short = (n: number) => {
  const p = partsOf(n);
  return `${MONTHS[p.m].slice(0, 3)} ${p.d}`;
};
const spoken = (n: number) => {
  const p = partsOf(n);
  return `${WEEKDAYS[p.wd][1]}, ${MONTHS[p.m]} ${p.d}, ${p.y}`;
};
const shiftMonth = (y: number, m: number, by: number) => {
  const t = y * 12 + m + by;
  return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 };
};

export const DEFAULT_PRESETS: DateRangePreset[] = [
  { label: "Last 7 days", range: today => ({ start: fromDay(toDay(today) - 6), end: today }) },
  { label: "Last 30 days", range: today => ({ start: fromDay(toDay(today) - 29), end: today }) },
  {
    label: "This month",
    range: today => ({
      start: new Date(today.getFullYear(), today.getMonth(), 1),
      end: new Date(today.getFullYear(), today.getMonth() + 1, 0),
    }),
  },
];

const GEOMETRY = {
  md: { cell: 40, row: 32, gap: 4, week: 22, head: 28, wrap: "pt-[14px] px-4 pb-3 gap-2.5", radius: 10, preset: "h-[30px]", trigger: "h-10" },
  sm: { cell: 36, row: 28, gap: 2, week: 18, head: 26, wrap: "pt-2.5 px-3 pb-2 gap-1.5", radius: 8, preset: "h-7", trigger: "h-9" },
} as const;

type Drag = { pointerId: number; anchor: number; x: number; y: number; moved: boolean; before: [number | null, number | null] };

const never = () => () => {};
const readToday = () => toDay(new Date());

export function DateRangeCanvas({
  value,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  defaultMonth,
  today: todayProp,
  presets = DEFAULT_PRESETS,
  size = "md",
  placeholder = "Select dates",
  className,
  "aria-label": ariaLabel = "Date range",
}: DateRangeCanvasProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const g = GEOMETRY[size];
  const width = g.cell * 7;
  const inset = (g.cell - g.row) / 2;

  const clock = useSyncExternalStore(never, readToday, () => 0);
  const today = todayProp ? toDay(todayProp) : clock;

  const [innerRange, setInnerRange] = useState<[number | null, number | null]>(() => [
    defaultValue?.start ? toDay(defaultValue.start) : null,
    defaultValue?.end ? toDay(defaultValue.end) : null,
  ]);
  const range: [number | null, number | null] = value
    ? [value.start ? toDay(value.start) : null, value.end ? toDay(value.end) : null]
    : innerRange;
  const [start, end] = range;

  const [openInner, setOpenInner] = useState(defaultOpen);
  const open = openProp ?? openInner;
  const setOpen = useCallback((next: boolean) => {
    if (openProp === undefined) setOpenInner(next);
    onOpenChange?.(next);
  }, [openProp, onOpenChange]);

  const first = partsOf(defaultMonth ? toDay(defaultMonth) : end ?? start ?? today);
  const [month, setMonth] = useState({ y: first.y, m: first.m });
  const [direction, setDirection] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  const [focusDay, setFocusDay] = useState<number>(start ?? today);
  const [seenToday, setSeenToday] = useState(today);
  if (seenToday !== today) {
    setSeenToday(today);
    if (seenToday === 0 && !defaultMonth && end === null && start === null) {
      setMonth({ y: first.y, m: first.m });
      setFocusDay(today);
    }
  }
  const [sweeping, setSweeping] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const weeksRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const keyed = useRef(false);
  const focusOnOpen = useRef(false);

  function commit(next: [number | null, number | null]) {
    if (next[0] === range[0] && next[1] === range[1]) return;
    if (!value) setInnerRange(next);
    onValueChange?.({ start: next[0] === null ? null : fromDay(next[0]), end: next[1] === null ? null : fromDay(next[1]) });
  }

  const goMonth = useCallback((y: number, m: number) => {
    setMonth(prev => {
      if (prev.y === y && prev.m === m) return prev;
      setDirection(y * 12 + m > prev.y * 12 + prev.m ? 1 : -1);
      return { y, m };
    });
  }, []);

  const firstDay = dayOf(month.y, month.m, 1);
  const lastDay = dayOf(month.y, month.m + 1, 0);
  const gridStart = firstDay - partsOf(firstDay).wd;
  const weekCount = Math.ceil((lastDay - gridStart + 1) / 7);
  const weeks = Array.from({ length: weekCount }, (_, w) => Array.from({ length: 7 }, (_, i) => gridStart + w * 7 + i));

  const picking = start !== null && end === null;
  const shownEnd = picking && hover !== null ? hover : end;
  const lo = start !== null && shownEnd !== null ? Math.min(start, shownEnd) : start;
  const hi = start !== null && shownEnd !== null ? Math.max(start, shownEnd) : start;

  const dayAt = (clientX: number, clientY: number) => {
    const box = weeksRef.current?.getBoundingClientRect();
    if (!box) return null;
    const k = (weeksRef.current!.offsetWidth ? box.width / weeksRef.current!.offsetWidth : 1) || 1;
    const col = Math.min(6, Math.max(0, Math.floor((clientX - box.left) / k / g.cell)));
    const row = Math.min(weekCount - 1, Math.max(0, Math.floor(((clientY - box.top) / k - g.gap / 2) / (g.row + g.gap))));
    return gridStart + row * 7 + col;
  };

  function pickDay(day: number) {
    if (start === null || end !== null) commit([day, null]);
    else commit([Math.min(start, day), Math.max(start, day)]);
    setHover(null);
    setFocusDay(day);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const day = dayAt(event.clientX, event.clientY);
    if (day === null) return;
    drag.current = { pointerId: event.pointerId, anchor: day, x: event.clientX, y: event.clientY, moved: false, before: range };
    try {
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const day = dayAt(event.clientX, event.clientY);
    if (d && d.pointerId === event.pointerId) {
      if (!d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) > 6) {
        d.moved = true;
        setSweeping(true);
        commit([d.anchor, null]);
      }
      if (d.moved && day !== null && day !== hover) setHover(day);
      return;
    }
    if (picking && event.pointerType !== "touch" && day !== hover) setHover(day);
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!d.moved) {
      const captured = !(event.target as HTMLElement).closest?.("[data-day]");
      if (captured && event.type === "pointerup") pickDay(d.anchor);
      return;
    }
    setSweeping(false);
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    if (event.type === "pointercancel") {
      commit(d.before);
      setHover(null);
      return;
    }
    const to = dayAt(event.clientX, event.clientY) ?? hover ?? d.anchor;
    commit([Math.min(d.anchor, to), Math.max(d.anchor, to)]);
    setHover(null);
    setFocusDay(to);
  }

  function moveFocus(day: number, event: KeyboardEvent) {
    event.preventDefault();
    setFocusDay(day);
    const p = partsOf(day);
    goMonth(p.y, p.m);
    if (event.shiftKey && start !== null) {
      commit([Math.min(start, day), Math.max(start, day)]);
    }
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>(`[data-day="${iso(day)}"]`)?.focus({ preventScroll: true });
    });
  }

  function onDayKeyDown(day: number, event: KeyboardEvent<HTMLButtonElement>) {
    const p = partsOf(day);
    const moves: Record<string, () => number> = {
      ArrowLeft: () => day - 1,
      ArrowRight: () => day + 1,
      ArrowUp: () => day - 7,
      ArrowDown: () => day + 7,
      Home: () => day - p.wd,
      End: () => day + 6 - p.wd,
      PageUp: () => { const t = shiftMonth(p.y, p.m, -1); return dayOf(t.y, t.m, Math.min(p.d, partsOf(dayOf(t.y, t.m + 1, 0)).d)); },
      PageDown: () => { const t = shiftMonth(p.y, p.m, 1); return dayOf(t.y, t.m, Math.min(p.d, partsOf(dayOf(t.y, t.m + 1, 0)).d)); },
    };
    if (event.key in moves) moveFocus(moves[event.key](), event);
  }

  function applyPreset(preset: DateRangePreset) {
    const r = preset.range(fromDay(today));
    const next: [number, number] = [toDay(r.start), toDay(r.end)];
    commit(next);
    setHover(null);
    setFocusDay(next[1]);
    const p = partsOf(next[1]);
    goMonth(p.y, p.m);
  }

  const openCanvas = (person: boolean) => {
    focusOnOpen.current = person;
    const p = partsOf(end ?? start ?? today);
    goMonth(p.y, p.m);
    setFocusDay(end ?? start ?? today);
    setOpen(true);
  };
  const closeCanvas = useCallback((returnFocus = false) => {
    setOpen(false);
    setHover(null);
    if (returnFocus) trigger.current?.focus({ preventScroll: true });
  }, [setOpen]);

  useEffect(() => {
    if (!open || !focusOnOpen.current) return;
    focusOnOpen.current = false;
    root.current?.querySelector<HTMLElement>(`[data-day="${iso(focusDay)}"]`)?.focus({ preventScroll: true });
  }, [open, focusDay]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      if (!root.current?.contains(event.target as Node)) closeCanvas();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, closeCanvas]);

  const activePreset = presets.findIndex(preset => {
    if (start === null || end === null) return false;
    const r = preset.range(fromDay(today));
    return toDay(r.start) === start && toDay(r.end) === end;
  });

  const count = start !== null && end !== null ? end - start + 1 : null;
  const pop = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.97, y: reduced ? 0 : -4 },
    animate: { opacity: 1, scale: 1, y: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } },
    exit: { opacity: 0, scale: reduced ? 1 : 0.97, y: reduced ? 0 : -4, transition: { duration: T_EXIT, ease: EASE_EXIT } },
  };
  const slide = reduced ? 0 : 20;
  const bandTransition = reduced ? "none" : sweeping || picking ? "clip-path var(--dl-motion-press)" : "clip-path var(--dl-motion-travel)";
  const focusable = weeks.flat().includes(focusDay) ? focusDay : (start !== null && weeks.flat().includes(start) ? start : firstDay);

  function band(days: number[]) {
    const full = width;
    if (lo === null || hi === null || lo === hi) {
      return { clip: `inset(0 ${full / 2}px 0 ${full / 2}px round ${g.row / 2}px)`, shown: false };
    }
    const a = days.findIndex(d => d >= lo);
    const b = days.filter(d => d <= hi).length - 1;
    if (a === -1 || b === -1 || a > b) {
      const before = days[6] < lo;
      const edge = before ? full : 0;
      return { clip: `inset(0 ${full - edge}px 0 ${edge}px round ${g.radius}px)`, shown: false };
    }
    const startsHere = days[a] === lo;
    const endsHere = days[b] === hi;
    const left = startsHere ? a * g.cell + inset : a * g.cell;
    const right = endsHere ? b * g.cell + inset + g.row : (b + 1) * g.cell;
    const l = startsHere ? g.row / 2 : g.radius;
    const r = endsHere ? g.row / 2 : g.radius;
    return { clip: `inset(0 ${full - right}px 0 ${left}px round ${l}px ${r}px ${r}px ${l}px)`, shown: true };
  }

  const monthKey = `${month.y}-${month.m}`;
  const monthLabel = `${MONTHS[month.m]} ${month.y}`;

  return (
    <div ref={root}
      className={cn("relative font-sans", className)}
      style={{ width: width + (size === "md" ? 32 : 24) }}
      onKeyDownCapture={event => { keyed.current = event.key === "Enter" || event.key === " "; }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          closeCanvas(true);
        }
      }}>
      <button ref={trigger} type="button"
        aria-expanded={open}
        aria-controls={open ? `${uid}-canvas` : undefined}
        aria-label={`${ariaLabel}: ${count !== null ? `${spoken(start!)} to ${spoken(end!)}` : start !== null ? `from ${spoken(start)}, choose an end date` : placeholder}`}
        onClick={() => {
          const person = keyed.current;
          keyed.current = false;
          if (open) closeCanvas();
          else openCanvas(person);
        }}
        className={cn("dl-focus-ring flex w-full items-center gap-2.5 rounded-[10px] bg-dl-canvas px-3 text-left outline-none",
          "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.985]",
          g.trigger, open ? "shadow-[var(--dl-focus-ring)]" : "shadow-dl-border-rest")}>
        <Calendar aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-dl-ink-secondary" />
        <span className="flex min-w-0 flex-1 items-center truncate text-dl-body-medium whitespace-nowrap tabular-nums">
          {start === null ? (
            <span className="font-normal text-dl-ink-muted">{placeholder}</span>
          ) : (
            <>
              <span className="text-dl-ink-primary">{short(start)}</span>
              <span className={cn("whitespace-pre", end === null ? "font-normal text-dl-ink-faint" : "text-dl-ink-primary")}>
                {" – "}{end === null ? "End date" : short(end)}
              </span>
            </>
          )}
        </span>
        {count !== null && (
          <span className="shrink-0 text-dl-ui-small text-dl-ink-muted">{count === 1 ? "1 day" : `${count} days`}</span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div key="canvas" id={`${uid}-canvas`} role="group" aria-label={`Choose ${ariaLabel.toLowerCase()}`}
            {...pop}
            className={cn("absolute top-full left-0 z-30 mt-2 flex w-full origin-top flex-col rounded-[16px] bg-dl-canvas shadow-dl-overlay-float", g.wrap)}>
            <div className="flex items-center gap-1 pl-2.5" style={{ height: g.head }}>
              <span className="relative h-5 min-w-0 flex-1 overflow-hidden">
                <AnimatePresence initial={false} custom={direction} mode="popLayout">
                  <motion.span key={monthKey} id={`${uid}-month`} aria-live="polite" custom={direction}
                    className="absolute inset-0 text-dl-body-medium whitespace-nowrap text-dl-ink-primary"
                    variants={{
                      enter: (dir: number) => ({ x: dir * slide * 0.6, opacity: 0 }),
                      center: { x: 0, opacity: 1 },
                      exit: (dir: number) => ({ x: -dir * slide * 0.6, opacity: 0 }),
                    }}
                    initial="enter" animate="center" exit="exit"
                    transition={{ duration: reduced ? T_PRESS : T_TRAVEL, ease: EASE_TRAVEL }}>
                    {monthLabel}
                  </motion.span>
                </AnimatePresence>
              </span>
              {([["prev", -1, ChevronLeft, "Previous month"], ["next", 1, ChevronRight, "Next month"]] as const).map(([part, by, Icon, label]) => (
                <button key={part} type="button" aria-label={label}
                  onClick={() => { const t = shiftMonth(month.y, month.m, by); goMonth(t.y, t.m); }}
                  className="dl-focus-ring relative flex size-7 items-center justify-center rounded-[8px] text-dl-ink-secondary outline-none hover:bg-[rgb(var(--dl-shadow-ink)/0.05)] motion-safe:active:scale-[.94]">
                  <Icon aria-hidden="true" size={16} strokeWidth={1.75} />
                </button>
              ))}
            </div>

            <div role="grid" aria-labelledby={`${uid}-month`} aria-multiselectable="true"
              className="relative overflow-hidden" style={{ width }}>
              <div role="row" className="flex">
                {WEEKDAYS.map(([letter, name], i) => (
                  <span key={i} role="columnheader" aria-label={name}
                    className="flex items-center justify-center text-dl-ui-caption text-dl-ink-faint"
                    style={{ width: g.cell, height: g.week }}>
                    {letter}
                  </span>
                ))}
              </div>
              <AnimatePresence initial={false} custom={direction} mode="popLayout">
                <motion.div key={monthKey} ref={weeksRef} custom={direction}
                  variants={{
                    enter: (dir: number) => ({ x: dir * slide, opacity: 0 }),
                    center: { x: 0, opacity: 1 },
                    exit: (dir: number) => ({ x: -dir * slide, opacity: 0 }),
                  }}
                  initial="enter" animate="center" exit="exit"
                  transition={{ duration: reduced ? T_PRESS : T_TRAVEL, ease: EASE_TRAVEL }}
                  className="flex touch-manipulation flex-col select-none"
                  style={{ gap: g.gap, paddingTop: g.gap }}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onPointerLeave={event => { if (!drag.current && event.pointerType !== "touch") setHover(null); }}>
                  {weeks.map((days, w) => {
                    const b = band(days);
                    return (
                      <div key={w} role="row" className="relative flex" style={{ height: g.row }}>
                        <span aria-hidden="true" data-band={b.shown || undefined}
                          className="pointer-events-none absolute inset-0 bg-dl-subtle"
                          style={{ clipPath: b.clip, opacity: b.shown ? 1 : 0, transition: `${bandTransition}, opacity var(--dl-motion-press)` }} />
                        {days.map(day => {
                          const p = partsOf(day);
                          const inMonth = p.m === month.m;
                          const isEnd = day === lo || day === hi;
                          const inRange = lo !== null && hi !== null && day >= lo && day <= hi;
                          const selected = start !== null && (end !== null ? day >= start && day <= end : day === start);
                          return (
                            <div key={day} role="gridcell" aria-selected={selected} className="relative" style={{ width: g.cell, height: g.row }}>
                              <button type="button" data-day={iso(day)}
                                tabIndex={day === focusable ? 0 : -1}
                                aria-label={spoken(day)}
                                aria-current={day === today ? "date" : undefined}
                                onClick={() => {
                                  keyed.current = false;
                                  if (suppressClick.current) return;
                                  pickDay(day);
                                }}
                                onKeyDown={event => onDayKeyDown(day, event)}
                                onFocus={() => setFocusDay(day)}
                                className="group absolute inset-0 flex items-center justify-center outline-none">
                                <span aria-hidden="true"
                                  className="absolute rounded-full bg-[rgb(var(--dl-shadow-ink)/0.06)] opacity-0 transition-opacity duration-dl-press ease-dl-press group-hover:opacity-100 group-focus-visible:opacity-0"
                                  style={{ width: g.row, height: g.row }} />
                                {isEnd && (
                                  <motion.span aria-hidden="true" key={`end-${day}`}
                                    className="absolute rounded-full bg-dl-inverse"
                                    style={{ width: g.row, height: g.row }}
                                    initial={{ scale: reduced ? 1 : 0.84, opacity: reduced ? 0 : 1 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    transition={{ duration: reduced ? T_PRESS : T_ENTER, ease: EASE_ENTER }} />
                                )}
                                <span aria-hidden="true"
                                  className="pointer-events-none absolute rounded-full group-focus-visible:shadow-[var(--dl-focus-ring)]"
                                  style={{ width: g.row, height: g.row }} />
                                <span className={"relative text-dl-ui-small tabular-nums " + (
                                  isEnd ? "font-medium text-dl-ink-inverse"
                                    : inRange ? "font-medium text-dl-ink-primary"
                                      : inMonth ? "text-dl-ink-primary" : "text-dl-ink-faint")}>
                                  {p.d}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            </div>

            {presets.length > 0 && (
              <div className="flex gap-1 pt-1" style={{ width }}>
                {presets.map((preset, i) => (
                  <button key={preset.label} type="button"
                    aria-pressed={activePreset === i}
                    onClick={() => applyPreset(preset)}
                    className={cn("dl-focus-ring group relative flex min-w-0 flex-1 items-center justify-center rounded-[8px] px-1 whitespace-nowrap outline-none",
                      "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]", g.preset,
                      activePreset === i ? "text-dl-ink-inverse" : "text-dl-ink-secondary")}>
                    {activePreset === i ? (
                      <motion.span layoutId={`${uid}-preset`} aria-hidden="true" className="absolute inset-0 rounded-[8px] bg-dl-inverse"
                        transition={{ duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL }} />
                    ) : (
                      <span aria-hidden="true" className="absolute inset-0 rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.05)] opacity-0 transition-opacity duration-dl-press ease-dl-press group-hover:opacity-100" />
                    )}
                    <span className="relative text-dl-ui-small-medium">{preset.label}</span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
