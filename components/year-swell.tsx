"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export const CELL = 12;
export const PITCH = 15;
const BAND_HEIGHT = 7 * PITCH - (PITCH - CELL);
export const BAND_GAP = 12;
const BAND_PITCH = BAND_HEIGHT + BAND_GAP;

const GROW = 0.7;
const GROW_SPREAD = 495;
const PUSH = 5;
const PUSH_SPREAD = 1125;
const REACH = 75;

const SLOP = 8;

export type SwellTransform = { dx: number; dy: number; scale: number };

export function swellAt(cx: number, cy: number, px: number, py: number, strength = 1): SwellTransform {
  const ox = cx - px;
  const oy = cy - py;
  const d2 = ox * ox + oy * oy;
  const d = Math.sqrt(d2);
  if (d >= REACH || strength <= 0) return { dx: 0, dy: 0, scale: 1 };
  const push = d > 0 ? PUSH * strength * Math.exp(-d2 / PUSH_SPREAD) * Math.min(1, d / PITCH) : 0;
  return {
    dx: d > 0 ? (ox / d) * push : 0,
    dy: d > 0 ? (oy / d) * push : 0,
    scale: 1 + GROW * strength * Math.exp(-d2 / GROW_SPREAD),
  };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_MS = 86_400_000;

const stamp = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const weekday = (time: number) => (new Date(time).getUTCDay() + 6) % 7;

export function formatDay(date: string): string {
  const t = new Date(stamp(date));
  return `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`;
}

export function formatRange(from: string, to: string): string {
  if (from === to) return formatDay(from);
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${formatDay(from)} to ${new Date(stamp(to)).getUTCDate()}`
    : `${formatDay(from)} to ${formatDay(to)}`;
}

export const formatCount = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export type YearDay = {
  /** ISO `YYYY-MM-DD`. */
  date: string;
  count: number;
  /** Shade, 0 (none) to 4 (most). Defaults to quarters of the busiest day. */
  level?: 0 | 1 | 2 | 3 | 4;
};

type Cell = Omit<YearDay, "level"> & {
  level: number;
  week: number;
  band: number;
  col: number;
  row: number;
  x: number;
  y: number;
};

export function layoutDays(days: readonly YearDay[], weeksPerRow: number) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const max = sorted.reduce((m, d) => Math.max(m, d.count), 0);
  const origin = sorted.length ? stamp(sorted[0].date) - weekday(stamp(sorted[0].date)) * DAY_MS : 0;
  const cells: Cell[] = sorted.map(day => {
    const time = stamp(day.date);
    const week = Math.floor((time - origin) / (7 * DAY_MS));
    const band = Math.floor(week / weeksPerRow);
    const col = week % weeksPerRow;
    const row = weekday(time);
    return {
      ...day,
      level: day.level ?? (day.count > 0 ? Math.min(4, Math.ceil((day.count / max) * 4)) : 0),
      week,
      band,
      col,
      row,
      x: col * PITCH + CELL / 2,
      y: band * BAND_PITCH + row * PITCH + CELL / 2,
    };
  });
  const bands = cells.length ? cells[cells.length - 1].band + 1 : 1;
  const at = new Map(cells.map((c, i) => [`${c.band}:${c.col}:${c.row}`, i]));
  return {
    cells,
    bands,
    at,
    total: cells.reduce((sum, c) => sum + c.count, 0),
    width: weeksPerRow * PITCH - (PITCH - CELL),
    height: bands * BAND_PITCH - BAND_GAP,
  };
}
type Layout = ReturnType<typeof layoutDays>;

export function runAround(cells: readonly { date: string; count: number }[], index: number): [number, number] | null {
  if (!cells[index]?.count) return null;
  const next = (a: number, b: number) => cells[b]?.count > 0 && stamp(cells[b].date) - stamp(cells[a].date) === DAY_MS;
  let from = index;
  let to = index;
  while (from > 0 && cells[from - 1].count > 0 && next(from - 1, from)) from--;
  while (to < cells.length - 1 && next(to, to + 1)) to++;
  return [from, to];
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function hitDay(layout: Layout, weeksPerRow: number, x: number, y: number): number | null {
  const band = clamp(Math.floor((y + BAND_GAP / 2) / BAND_PITCH), 0, layout.bands - 1);
  const row = clamp(Math.round((y - band * BAND_PITCH - CELL / 2) / PITCH), 0, 6);
  const col = clamp(Math.round((x - CELL / 2) / PITCH), 0, weeksPerRow - 1);
  return layout.at.get(`${band}:${col}:${row}`) ?? null;
}

const DIGIT_HEIGHT = 46;
const PLACES = [3, 2, 1, 0];
const DIGIT_MASK = "[mask-image:linear-gradient(to_bottom,transparent,#000_8px,#000_calc(100%-8px),transparent)]";
const TRAVEL = "transition-[transform,opacity] duration-[var(--dl-motion-travel-duration)] ease-[var(--dl-motion-travel-ease)] motion-reduce:transition-opacity";
const ARRIVE = "[transition-delay:60ms,110ms]";
const LEAVE = "opacity-0 [transition-duration:var(--dl-motion-travel-duration),90ms]";

function Total({ value, home }: { value: number; home: number }) {
  const digits = String(value).length;
  const comma = digits > 3 ? digits : String(home).length;
  return (
    <span data-total={formatCount(value)} aria-hidden="true" className="absolute top-0 left-0 block h-[46px]">
      {PLACES.map(place => {
        const on = place < digits;
        const length = on ? digits : String(home).length;
        const index = Math.max(0, length - 1 - place);
        const commas = length > 3 && place < 3 ? 1 : 0;
        const digit = Math.floor((on ? value : home) / 10 ** place) % 10;
        return (
          <span
            key={place}
            className={cn("absolute top-0 left-0 block h-[46px] w-[var(--dw)] overflow-hidden", DIGIT_MASK, TRAVEL, on ? ARRIVE : LEAVE)}
            style={{ transform: `translateX(calc(${index} * var(--dw) + ${commas} * var(--cw)))` }}
          >
            <span className={cn("block", TRAVEL)} style={{ transform: `translateY(${-digit * DIGIT_HEIGHT}px)` }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => (
                <span key={n} className="block h-[46px] text-center">
                  {n}
                </span>
              ))}
            </span>
          </span>
        );
      })}
      <span
        className={cn("absolute top-0 left-0 block", TRAVEL, digits > 3 ? ARRIVE : LEAVE)}
        style={{ transform: `translateX(calc(${Math.max(1, comma - 3)} * var(--dw)))` }}
      >
        ,
      </span>
    </span>
  );
}

const SHADES = [
  "",
  "bg-[color-mix(in_srgb,var(--dl-hue-green)_28%,var(--dl-bg-canvas))]",
  "bg-[color-mix(in_srgb,var(--dl-hue-green)_56%,var(--dl-bg-canvas))]",
  "bg-dl-green",
  "bg-[color-mix(in_srgb,var(--dl-hue-green)_66%,var(--dl-ink-primary))]",
];

type CellProps = {
  index: number;
  date: string;
  count: number;
  unit: string;
  level: number;
  col: number;
  left: number;
  top: number;
  tabbable: boolean;
  selected: boolean;
  dim: boolean;
  quiet: boolean;
};

const DayCell = memo(function DayCell(p: CellProps) {
  return (
    <div
      role="gridcell"
      tabIndex={p.tabbable ? 0 : -1}
      aria-selected={p.selected}
      aria-label={`${formatDay(p.date)}, ${p.date.slice(0, 4)}, ${formatCount(p.count)} ${p.count === 1 ? p.unit.replace(/s$/, "") : p.unit}`}
      data-index={p.index}
      data-date={p.date}
      data-level={p.level}
      data-dim={p.dim || undefined}
      data-quiet={p.quiet || undefined}
      className="absolute rounded-[3.6px] bg-[var(--dl-border-hairline)] outline-offset-1 outline-dl-ink-primary focus-visible:outline-[1.5px] focus-visible:outline-solid data-[pointed]:outline-[1.5px] data-[pointed]:outline-solid"
      style={{ left: p.left, top: p.top, width: CELL, height: CELL }}
    >
      {p.level > 0 && (
        <span data-light={p.col} className="absolute inset-0 rounded-[inherit] group-data-[lit=false]/swell:opacity-0">
          <span
            className={cn(
              "absolute inset-0 rounded-[inherit] transition-opacity duration-[var(--dl-motion-enter-duration)] ease-[var(--dl-motion-enter-ease)]",
              SHADES[p.level],
              p.quiet && "opacity-30",
              p.dim && "opacity-0 duration-[var(--dl-motion-exit-duration)] ease-[var(--dl-motion-exit-ease)]",
            )}
          />
        </span>
      )}
    </div>
  );
});

export type YearSwellProps = {
  days: readonly YearDay[];
  /** The word after the total, also read with each day's count. */
  unit?: string;
  /** Weeks across before the range wraps onto a second band. */
  weeksPerRow?: number;
  /** The picked week, as the date of any day in it. */
  week?: string | null;
  defaultWeek?: string | null;
  onWeekChange?: (week: string | null) => void;
  "aria-label"?: string;
  className?: string;
};

type Kind = "rest" | "day" | "week";
const STEPS: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
const EMPTY = { day: null as number | null, lastDay: null as number | null, lit: null as number | null };

export function YearSwell({
  days,
  unit = "commits",
  weeksPerRow = 26,
  week: controlled,
  defaultWeek = null,
  onWeekChange,
  "aria-label": label = "Commits",
  className,
}: YearSwellProps) {
  const reduced = useReducedMotion();
  const layout = useMemo(() => layoutDays(days, weeksPerRow), [days, weeksPerRow]);
  const { cells, width, height } = layout;

  const [own, setOwn] = useState<string | null>(defaultWeek);
  const picked = controlled === undefined ? own : controlled;
  const pickedWeek = useMemo(() => cells.find(c => c.date === picked)?.week ?? null, [cells, picked]);
  const [point, setPoint] = useState(EMPTY);
  const [active, setActive] = useState(0);
  const [message, setMessage] = useState("");
  const [weekMemory, setWeekMemory] = useState("");

  const show = useCallback((day: number | null) => {
    const lit = (last: number | null) => (day === null ? null : live.current.cells[day]?.count ? day : last);
    setPoint(p => (p.day === day ? p : { day, lastDay: day ?? p.lastDay, lit: lit(p.lit) }));
  }, []);

  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const nodes = useRef<HTMLElement[]>([]);
  const rect = useRef<DOMRect | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);

  const sim = useRef({ x: 0, y: 0, tx: 0, ty: 0, k: 0, on: false, frame: 0, time: 0, moved: new Set<number>() });
  const live = useRef({ cells, reduced });

  const paint = useCallback(function paint(time: number) {
    const s = sim.current;
    const dt = s.time ? Math.min(48, Math.max(0, time - s.time)) : 16;
    s.time = time;
    const goal = s.on ? 1 : 0;
    const follow = 1 - Math.exp(-dt / 35);
    s.x += (s.tx - s.x) * follow;
    s.y += (s.ty - s.y) * follow;
    s.k += (goal - s.k) * (1 - Math.exp(-dt / (s.on ? 70 : 50)));
    if (Math.abs(s.tx - s.x) < 0.05) s.x = s.tx;
    if (Math.abs(s.ty - s.y) < 0.05) s.y = s.ty;
    if (Math.abs(goal - s.k) < 0.004) s.k = goal;

    const list = live.current.cells;
    const strength = live.current.reduced ? 0 : s.k;
    for (let i = 0; i < list.length; i++) {
      const el = nodes.current[i];
      if (!el) continue;
      const { dx, dy, scale } = swellAt(list[i].x, list[i].y, s.x, s.y, strength);
      if (scale - 1 > 0.002 || Math.abs(dx) + Math.abs(dy) > 0.05) {
        el.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${scale.toFixed(3)})`;
        el.style.zIndex = String(Math.round(scale * 100) - 99);
        s.moved.add(i);
      } else if (s.moved.delete(i)) {
        el.style.transform = "";
        el.style.zIndex = "";
      }
    }
    const moving = s.x !== s.tx || s.y !== s.ty || s.k !== goal;
    s.frame = moving ? requestAnimationFrame(paint) : 0;
    if (!moving) s.time = 0;
  }, []);

  const aim = useCallback((to: { x: number; y: number } | null) => {
    const s = sim.current;
    if (to) {
      if (s.k < 0.02) {
        s.x = to.x;
        s.y = to.y;
      }
      s.tx = to.x;
      s.ty = to.y;
    }
    s.on = !!to;
    if (!s.frame) s.frame = requestAnimationFrame(paint);
  }, [paint]);

  useLayoutEffect(() => {
    live.current = { cells, reduced };
    const el = reduced && point.day !== null ? nodes.current[point.day] : undefined;
    el?.setAttribute("data-pointed", "");
    return () => el?.removeAttribute("data-pointed");
  }, [cells, reduced, point.day]);

  useLayoutEffect(() => {
    nodes.current = [];
    gridRef.current?.querySelectorAll<HTMLElement>("[data-index]").forEach(el => {
      nodes.current[Number(el.dataset.index)] = el;
    });
    const s = sim.current;
    return () => {
      cancelAnimationFrame(s.frame);
      s.frame = 0;
    };
  }, [cells]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const light = () => {
      if (grid.dataset.lit === "true") return;
      grid.dataset.lit = "true";
      grid.querySelectorAll<HTMLElement>("[data-light]").forEach(el => {
        el.animate?.([{ opacity: 0 }, { opacity: 1 }], {
          duration: live.current.reduced ? 170 : 240,
          delay: live.current.reduced ? 0 : Number(el.dataset.light) * 22,
          easing: "cubic-bezier(0.25, 0.8, 0.25, 1)",
          fill: "backwards",
        });
      });
    };
    if (typeof IntersectionObserver === "undefined") {
      light();
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      light();
    }, { threshold: 0.3 });
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const choose = useCallback((index: number | null) => {
    const next = index === null ? null : cells[index].date;
    const w = index === null ? null : cells[index].week;
    if (controlled === undefined) setOwn(next);
    onWeekChange?.(next);
    const sum = cells.reduce((t, c) => (w === null || c.week === w ? t + c.count : t), 0);
    const range = w === null ? [] : cells.filter(c => c.week === w);
    setMessage(
      range.length
        ? `${formatCount(sum)} ${unit}, ${formatRange(range[0].date, range[range.length - 1].date)}`
        : `${formatCount(sum)} ${unit}`,
    );
  }, [cells, controlled, onWeekChange, unit]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reset = () => {
      setOwn(defaultWeek);
      setPoint(EMPTY);
      setActive(0);
      setMessage("");
      setWeekMemory("");
      aim(null);
    };
    root.addEventListener("reset", reset);
    return () => root.removeEventListener("reset", reset);
  }, [aim, defaultWeek]);

  useEffect(() => {
    if (pickedWeek === null) return;
    const esc = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !event.isTrusted || !rootRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      choose(null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [pickedWeek, choose]);

  useEffect(() => {
    const drop = () => (rect.current = null);
    window.addEventListener("scroll", drop, { capture: true, passive: true });
    window.addEventListener("resize", drop, { passive: true });
    return () => {
      window.removeEventListener("scroll", drop, { capture: true });
      window.removeEventListener("resize", drop);
    };
  }, []);

  const local = (clientX: number, clientY: number) => {
    const box = (rect.current ??= gridRef.current!.getBoundingClientRect());
    const scale = box.width ? width / box.width : 1;
    return { x: (clientX - box.left) * scale, y: (clientY - box.top) * scale };
  };
  const track = (event: PointerEvent) => {
    const p = local(event.clientX, event.clientY);
    const to = { x: clamp(p.x, 0, width), y: clamp(p.y, 0, height) };
    aim(to);
    const day = hitDay(layout, weeksPerRow, to.x, to.y);
    if (day !== null) show(day);
  };
  const leave = () => {
    rect.current = null;
    aim(null);
    show(null);
  };

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const from = press.current;
    press.current = null;
    const real = event.detail > 0;
    if (real && from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) return;
    if (pickedWeek !== null) return choose(null);
    let index: number | null = null;
    if (real) {
      rect.current = null;
      const p = local(event.clientX, event.clientY);
      if (p.x >= -PITCH && p.y >= -PITCH && p.x <= width + PITCH && p.y <= height + PITCH) {
        index = hitDay(layout, weeksPerRow, p.x, p.y);
      }
    }
    const cell = (event.target as Element).closest<HTMLElement>("[data-index]");
    index ??= cell ? Number(cell.dataset.index) : null;
    if (index !== null) choose(index);
  };

  const keyTo = (index: number) => {
    aim(cells[index]);
    show(index);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cell = (event.target as Element).closest<HTMLElement>("[data-index]");
    if (!cell || event.metaKey || event.ctrlKey || event.altKey) return;
    const index = Number(cell.dataset.index);
    if (event.key === "Escape") {
      if (pickedWeek === null) return;
      event.preventDefault();
      event.stopPropagation();
      return choose(null);
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) choose(pickedWeek === null ? index : null);
      return;
    }
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = cells.length - 1;
    else if (event.key in STEPS) {
      const time = stamp(cells[index].date) + STEPS[event.key] * DAY_MS;
      const found = cells.findIndex(c => stamp(c.date) === time);
      next = found < 0 ? index : found;
    } else return;
    event.preventDefault();
    setActive(next);
    keyTo(next);
    if (event.nativeEvent.isTrusted) nodes.current[next]?.focus();
  };
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    if (!cell) return;
    const index = Number(cell.dataset.index);
    setActive(index);
    let visible = false;
    try {
      visible = cell.matches(":focus-visible");
    } catch {}
    if (visible) keyTo(index);
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!gridRef.current?.contains(event.relatedTarget as Node | null)) leave();
  };

  const range = pickedWeek === null ? [] : cells.filter(c => c.week === pickedWeek);
  const kind: Kind = range.length ? "week" : point.day !== null && cells[point.day] ? "day" : "rest";
  const value = range.length
    ? range.reduce((t, c) => t + c.count, 0)
    : kind === "day"
      ? cells[point.day!].count
      : layout.total;
  const run = kind === "day" && point.lit !== null ? runAround(cells, point.lit) : null;
  const weekText = range.length ? formatRange(range[0].date, range[range.length - 1].date) : weekMemory;
  if (weekText !== weekMemory) setWeekMemory(weekText);
  const labels: Record<Kind, string> = {
    rest: unit,
    day: point.lastDay !== null && cells[point.lastDay] ? formatDay(cells[point.lastDay].date) : "",
    week: weekText,
  };

  useLayoutEffect(() => {
    const measure = measureRef.current;
    const root = rootRef.current;
    if (!measure || !root) return;
    let gone = false;
    const read = () => {
      if (gone) return;
      const [zeros, comma] = measure.children as unknown as HTMLElement[];
      if (!zeros.offsetWidth) return;
      root.style.setProperty("--dw", `${zeros.offsetWidth / 10}px`);
      root.style.setProperty("--cw", `${comma.offsetWidth / 10}px`);
    };
    read();
    document.fonts?.ready.then(read, () => {});
    return () => void (gone = true);
  }, []);

  const digits = String(value).length;

  return (
    <div
      ref={rootRef}
      data-year-swell=""
      data-readout={kind}
      className={cn("relative shrink-0 select-none font-sans", className)}
      style={{ width, "--dw": "23px", "--cw": "9px" } as React.CSSProperties}
    >
      <p className="sr-only">{`${formatCount(value)} ${labels[kind]}`}</p>
      <div className="relative h-[46px] whitespace-nowrap" aria-hidden="true">
        <span className="text-[38px] leading-[46px] font-semibold tracking-[-1.4px] text-dl-ink-primary tabular-nums">
          <Total value={value} home={layout.total} />
          <span ref={measureRef} className="invisible absolute top-0 left-0">
            <span className="absolute">0000000000</span>
            <span className="absolute">,,,,,,,,,,</span>
          </span>
        </span>
        <span
          className={cn("absolute top-[14px] left-0 block text-[17px] leading-8 font-medium text-dl-ink-muted tabular-nums", TRAVEL, "[transition-delay:60ms]")}
          style={{ transform: `translateX(calc(${digits} * var(--dw) + ${digits > 3 ? 1 : 0} * var(--cw) + 10px))` }}
        >
          {(["rest", "day", "week"] as const).map(k => (
            <span
              key={k}
              data-label={k}
              data-active={k === kind || undefined}
              className="absolute top-0 left-0 opacity-0 transition-opacity duration-[90ms] ease-[var(--dl-motion-exit-ease)] data-[active]:opacity-100 data-[active]:delay-100 data-[active]:duration-[var(--dl-motion-enter-duration)] data-[active]:ease-[var(--dl-motion-enter-ease)]"
            >
              {labels[k]}
            </span>
          ))}
        </span>
      </div>

      <div
        ref={gridRef}
        role="grid"
        aria-label={label}
        data-lit="false"
        className="group/swell relative isolate mt-6 cursor-pointer touch-pan-y"
        style={{ width, height }}
        onPointerEnter={event => {
          rect.current = null;
          track(event);
        }}
        onPointerMove={track}
        onPointerDown={event => {
          press.current = { x: event.clientX, y: event.clientY };
          rect.current = null;
          track(event);
        }}
        onPointerLeave={leave}
        onPointerCancel={leave}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {Array.from({ length: layout.bands * 7 }, (_, r) => (
          <div role="row" key={r}>
            {cells.map((c, i) =>
              c.band * 7 + c.row === r ? (
                <DayCell
                  key={c.date}
                  index={i}
                  date={c.date}
                  count={c.count}
                  unit={unit}
                  level={c.level}
                  col={c.col}
                  left={c.col * PITCH}
                  top={c.band * BAND_PITCH + c.row * PITCH}
                  tabbable={i === Math.min(active, cells.length - 1)}
                  selected={c.week === pickedWeek}
                  dim={pickedWeek !== null && c.week !== pickedWeek}
                  quiet={run !== null && (i < run[0] || i > run[1])}
                />
              ) : null,
            )}
          </div>
        ))}
      </div>
      <p role="status" className="sr-only">
        {message}
      </p>
    </div>
  );
}
