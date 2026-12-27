"use client";

import {
  animate,
  AnimatePresence,
  cancelFrame,
  frame,
  motion,
  useIsPresent,
  useMotionValue,
  usePresence,
  usePresenceData,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { X } from "lucide-react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const W = 340;
const H = 182;
const PITCH_X = 32;
const PITCH_Y = 38;
const DAY_W = 48;
const FIRST_X = 71;
const ROW_H = 30;
const PILL_LEFT = FIRST_X - 13;
const HIT_LEFT = FIRST_X - PITCH_X / 2;
const HIT_TOP = -(PITCH_Y - ROW_H) / 2;
const GAP = 6;
const UNDO_W = 56;
const UNDO_H = 28;
const HANDLE_HIT_W = 24 + 2 * 8;
const HANDLE_HIT_H = 14 + 2 * 6;
const TIMES_PAD = 7;

const SLOP = 8;
const HANDLE_SLOP = 3;
const HOLD_MS = 240;
const ASK_MS = 3000;
const UNDO_MS = 6000;

const FOLLOW = { type: "spring", stiffness: 1400, damping: 75 } as const;
const SETTLE = { type: "spring", stiffness: 360, damping: 34 } as const;
const STICK = 0.62;
const BAND = 8;
const BAND_SOFT = 30;
const SHADE = 0.7;
const LIFT = 1.03;
const HANDLE_LIFT = 1.12;
const SWAP_FROM = 0.35;
const SWAP_S = 0.11;
const SWAP_GAP_MS = 90;
const RECENTER_S = 0.1;

export type Week = boolean[][];
type Run = { a: number; b: number };
type Shown = Run & { id: number; born: "fresh" | "split" };
type Part = "start" | "end" | "move";
type Slot = Run & { row: number };

interface Paint {
  type: "paint";
  kind: "pointer" | "key";
  id: number | string;
  trusted: boolean;
  base: Week;
  path: number[];
  touch: boolean;
  last?: { x: number; y: number };
}

interface Grab {
  type: "grab";
  kind: "pointer";
  id: number;
  trusted: boolean;
  row: number;
  run: Shown;
  part: Part;
  handle: boolean;
  inBar: boolean;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  drag: { ox: number; oy: number; x0: number; y0: number; w0: number; slot: Slot } | null;
}

interface Pending {
  type: "pending";
  kind: "pointer";
  id: number;
  trusted: boolean;
  cell: number;
  x: number;
  y: number;
  handle: boolean;
  touch: boolean;
  timer: number;
}

type Gesture = Paint | Grab | Pending;
type End = "release" | "lost" | "cancel";

type Held = { row: number; id: number; from: Run; to: Slot; part: Part; handle: boolean; dragging: boolean };
type Asked = { row: number; id: number; trusted: boolean };
type Removed = Run & { key: number; row: number };
type Box = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  w: MotionValue<number>;
  thrown: boolean;
  rest: { x: number; y: number; w: number };
};

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const clock = (hour: number) => hour % 12 || 12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const band = (v: number, lo: number, hi: number) =>
  v < lo ? lo - BAND * Math.tanh((lo - v) / BAND_SOFT) : v > hi ? hi + BAND * Math.tanh((v - hi) / BAND_SOFT) : v;
const stick = (f: number, at: number, lo: number, hi: number) => (Math.abs(f - at) > STICK ? clamp(Math.round(f), lo, hi) : at);
const widthOf = ({ a, b }: Run) => PITCH_X * (b - a + 1) - GAP;

export function runsOf(row: readonly boolean[]): Run[] {
  const runs: Run[] = [];
  row.forEach((on, c) => {
    if (!on) return;
    const last = runs[runs.length - 1];
    if (last && last.b === c - 1) last.b = c;
    else runs.push({ a: c, b: c });
  });
  return runs;
}

export function cellsBetween(x0: number, y0: number, x1: number, y1: number) {
  const out: [number, number][] = [];
  let cx = Math.floor(x0);
  let cy = Math.floor(y0);
  const ex = Math.floor(x1);
  const ey = Math.floor(y1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const tdx = dx ? 1 / Math.abs(dx) : Infinity;
  const tdy = dy ? 1 / Math.abs(dy) : Infinity;
  let tx = dx ? (sx > 0 ? cx + 1 - x0 : x0 - cx) * tdx : Infinity;
  let ty = dy ? (sy > 0 ? cy + 1 - y0 : y0 - cy) * tdy : Infinity;
  let guard = Math.abs(ex - cx) + Math.abs(ey - cy);
  while ((cx !== ex || cy !== ey) && guard-- > 0) {
    if (tx < ty) {
      cx += sx;
      tx += tdx;
    } else {
      cy += sy;
      ty += tdy;
    }
    out.push([cx, cy]);
  }
  return out;
}

function compose(s: Paint, cols: number): Week {
  const next = s.base.map(row => row.slice());
  for (const k of s.path) next[Math.floor(k / cols)][k % cols] = true;
  return next;
}

function place(cells: Week, row: number, from: Run, to: Run | null): Week {
  const next = cells.map(r => r.slice());
  for (let c = from.a; c <= from.b; c++) next[row][c] = false;
  if (to) for (let c = to.a; c <= to.b; c++) next[row][c] = true;
  return next;
}

function relocate(cells: Week, row: number, from: Run, to: Slot): Week {
  const next = place(cells, row, from, null);
  for (let c = to.a; c <= to.b; c++) next[to.row][c] = true;
  return next;
}

const same = (x: Week, y: Week) => x.every((row, r) => row.every((on, c) => on === y[r][c]));

const span = ({ a, b }: Run, startHour: number) => `${clock(startHour + a)} to ${clock(startHour + b + 1)}`;

export function describeDay(day: string, row: readonly boolean[], startHour: number) {
  const runs = runsOf(row);
  if (!runs.length) return `${day}, none`;
  return `${day}, ${runs.map(run => span(run, startHour)).join(" and ")}`;
}

function track(prev: { shown: Shown[][]; next: number }, cells: Week, keep?: number) {
  let next = prev.next;
  const shown = cells.map((row, r) => {
    const before = prev.shown[r] ?? [];
    const overlap = (o: Run, run: Run) => Math.min(o.b, run.b) - Math.max(o.a, run.a) + 1;
    const runs = runsOf(row).map(run => ({
      run,
      best: before
        .filter(o => overlap(o, run) > 0)
        .sort((x, y) => Number(y.id === keep) - Number(x.id === keep) || overlap(y, run) - overlap(x, run) || x.a - y.a)[0],
    }));
    const claims = new Map<number, number>();
    runs.forEach(({ run, best }, i) => {
      if (!best) return;
      const holder = claims.get(best.id);
      if (holder === undefined || run.b - run.a > runs[holder].run.b - runs[holder].run.a) claims.set(best.id, i);
    });
    return runs.map(({ run, best }, i): Shown =>
      best && claims.get(best.id) === i ? { ...run, id: best.id, born: best.born } : { ...run, id: next++, born: best ? "split" : "fresh" });
  });
  return { shown, next };
}

function Hour({ value, fade }: { value: number; fade: boolean }) {
  const opacity = useMotionValue(fade ? SWAP_FROM : 1);
  useEffect(() => {
    if (!fade) return;
    const run = animate(opacity, 1, { duration: SWAP_S, ease: "linear" });
    return () => run.stop();
  }, [fade, opacity]);
  return <motion.span data-hour="" className="inline-block" style={{ opacity }}>{value}</motion.span>;
}

function Times({ hours, startHour, reduced, dragging }: { hours: Run; startHour: number; reduced: boolean; dragging: boolean }) {
  const from = clock(startHour + hours.a);
  const to = clock(startHour + hours.b + 1);
  const length = hours.b - hours.a + 1;
  const [now, setNow] = useState({ from, to, fade: false });
  const swapped = useRef(0);
  const ref = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLSpanElement>(null);
  const shift = useMotionValue(0);
  const placed = useRef(false);
  const anchor = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (now.from === from && now.to === to) return;
    const wait = swapped.current + SWAP_GAP_MS - Date.now();
    const swap = () => {
      swapped.current = Date.now();
      setNow({ from, to, fade: true });
    };
    if (wait <= 0) {
      swap();
      return;
    }
    const timer = window.setTimeout(swap, wait);
    return () => window.clearTimeout(timer);
  }, [from, now, to]);

  useLayoutEffect(() => {
    if (length < 2) {
      anchor.current = null;
      return;
    }
    const el = ref.current!;
    const fit = () => {
      const wide = parseFloat(getComputedStyle(el).width) || el.offsetWidth;
      const first = el.querySelector<HTMLElement>("[data-hour]");
      const digit = first ? first.offsetWidth / String(now.from).length : 0;
      const basis = dragging ? wide + (4 - String(now.from).length - String(now.to).length) * digit : wide;
      const scale = length === 2 && basis ? Math.min(1, (PITCH_X * 2 - GAP - 2 * TIMES_PAD) / basis) : 1;
      el.style.transition = placed.current && !reduced ? `transform ${T_PRESS}s cubic-bezier(${EASE_PRESS.join()})` : "";
      el.style.transform = scale < 1 ? `scale(${scale})` : "";
      placed.current = true;
      return scale;
    };
    const scale = fit();
    const mid = word.current;
    if (mid) {
      const at = mid.offsetLeft + mid.offsetWidth / 2 - el.offsetWidth / 2;
      if (anchor.current !== null && at !== anchor.current && !reduced) {
        shift.stop();
        shift.jump(shift.get() + (anchor.current - at) * scale);
        animate(shift, 0, { duration: RECENTER_S, ease: EASE_PRESS });
      }
      anchor.current = at;
    }
    void document.fonts?.ready.then(fit);
  }, [dragging, length, now, reduced, shift]);

  return (
    <motion.span className="flex" style={{ x: shift }}>
      <span ref={ref} className="relative flex" data-times="">
        <AnimatePresence initial={false}>
          {length > 1 && (
            <motion.span className="flex" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: T_EXIT * 0.6 } }} transition={{ duration: T_PRESS }}>
              <Hour key={now.from} value={now.from} fade={now.fade} />
              <span ref={word} className="whitespace-pre"> to </span>
              <Hour key={`to-${now.to}`} value={now.to} fade={now.fade} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </motion.span>
  );
}

function Handle({ id, on, lifted, row, x, y, w, reduced }: {
  id: number; on: boolean; lifted: boolean; row: number; x: MotionValue<number>; y: MotionValue<number>; w: MotionValue<number>;
  reduced: boolean; }) {
  const transform = useTransform([x, y, w], ([x, y, w]: number[]) => `translate3d(${x + w / 2}px, ${y}px, 0)`);
  return (
    <motion.div data-handle={id} data-row={row} data-shown={on ? "" : undefined}
      className={`absolute z-[2] grid place-items-center ${lifted ? "cursor-grabbing" : "cursor-grab"}`}
      style={{
        left: PILL_LEFT - HANDLE_HIT_W / 2, top: ROW_H - HANDLE_HIT_H / 2, width: HANDLE_HIT_W, height: HANDLE_HIT_H,
        transform, pointerEvents: on ? "auto" : "none", touchAction: "none",
      }}>
      <motion.span className="flex h-[14px] w-[24px] items-center justify-center gap-[3px] rounded-[5px] bg-white shadow-[inset_0_0_0_1px_#d4d4d4]"
        initial={false}
        animate={reduced ? { opacity: on ? 1 : 0, scale: 1, y: 0 } : on ? { opacity: 1, scale: lifted ? HANDLE_LIFT : 1, y: 0 } : { opacity: 0, scale: 0.6, y: -5 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}>
        {[0, 1, 2].map(i => <span key={i} className="h-[6px] w-[2px] rounded-full bg-[#9a9a9a]" />)}
      </motion.span>
    </motion.div>
  );
}

function Pill({ run, hours, row, held, dragging, lifted, handle, handleLifted, asking, startHour, focusCol, reduced, boxes }: {
  run: Shown; hours: Run; row: number; held: boolean; dragging: boolean; lifted: boolean; handle: boolean; handleLifted: boolean;
  asking: boolean; startHour: number; focusCol: number | null; reduced: boolean; boxes: RefObject<Map<number, Box>>; }) {
  const restX = PITCH_X * run.a;
  const restY = PITCH_Y * row;
  const restW = widthOf(run);
  const x = useMotionValue(restX);
  const y = useMotionValue(restY);
  const w = useMotionValue(restW);
  const grow = useMotionValue(run.born === "fresh" && !reduced ? 0 : 1);
  const opacity = useMotionValue(reduced ? 0 : 1);
  const lift = useMotionValue(1);
  const [present, safeToRemove] = usePresence();
  const week = usePresenceData() as Week | undefined;
  const absorbed = !present && !!week?.[row]?.slice(run.a, run.b + 1).every(Boolean);

  useLayoutEffect(() => {
    const map = boxes.current;
    const own: Box = { x, y, w, thrown: false, rest: { x: x.get(), y: y.get(), w: w.get() } };
    map.set(run.id, own);
    return () => {
      if (map.get(run.id) === own) map.delete(run.id);
    };
  }, [boxes, run.id, w, x, y]);

  useEffect(() => {
    const own = boxes.current.get(run.id);
    if (own) own.rest = { x: restX, y: restY, w: restW };
    if (!present || held) return;
    const thrown = !!own?.thrown;
    if (own) own.thrown = false;
    if (reduced) {
      x.jump(restX);
      y.jump(restY);
      w.jump(restW);
      return;
    }
    const transition = thrown ? SETTLE : { duration: T_PRESS, ease: EASE_PRESS };
    animate(x, restX, transition);
    animate(y, restY, transition);
    animate(w, restW, transition);
  }, [boxes, held, present, reduced, restW, restX, restY, run.id, w, x, y]);

  useEffect(() => {
    if (reduced) lift.jump(1);
    else animate(lift, lifted ? LIFT : 1, { duration: T_PRESS, ease: EASE_PRESS });
  }, [lift, lifted, reduced]);

  useEffect(() => {
    if (present) {
      const size = animate(grow, 1, { duration: T_PRESS, ease: EASE_PRESS });
      const fade = animate(opacity, 1, { duration: T_PRESS });
      return () => {
        size.stop();
        fade.stop();
      };
    }
    if (absorbed) {
      const timer = window.setTimeout(() => safeToRemove?.(), T_PRESS * 1000);
      return () => window.clearTimeout(timer);
    }
    const size = reduced ? null : animate(grow, 0, { duration: T_EXIT, ease: EASE_EXIT });
    const fade = animate(opacity, 0, { duration: T_EXIT, ease: EASE_EXIT, onComplete: () => safeToRemove?.() });
    return () => {
      size?.stop();
      fade.stop();
    };
  }, [absorbed, grow, opacity, present, reduced, safeToRemove]);

  const transform = useTransform([x, y, lift], ([x, y, s]: number[]) => `translate3d(${x}px, ${y}px, 0)${s !== 1 ? ` scale(${s})` : ""}`);
  const clipPath = useTransform([w, grow], ([w, g]: number[]) => {
    if (g >= 1) return "none";
    const side = (ROW_H / 2) * (1 - g);
    const inset = (w / 2) * (1 - g);
    return `inset(${side}px ${inset}px ${side}px ${inset}px round 15px)`;
  });
  const long = hours.b - hours.a >= 2;
  const roll = reduced ? { opacity: 0 } : { opacity: 0, y: 12 };
  return (
    <>
    <motion.div aria-hidden className={`absolute overflow-hidden rounded-[15px] ${asking ? "bg-[#dc2626]" : "bg-dl-inverse"}`} data-pill=""
      style={{
        left: PILL_LEFT, top: 0, width: w, height: ROW_H, transform, clipPath, opacity,
        zIndex: held ? 1 : undefined, willChange: held ? "transform" : undefined,
        boxShadow: dragging ? "0 0 0 2px var(--dl-bg-subtle)" : undefined,
        transition: `background-color ${T_PRESS}s`,
      }}>
      {focusCol !== null && (
        <span className={`absolute top-[24px] size-[4px] rounded-full opacity-0 group-focus-visible:opacity-70 ${asking ? "bg-white" : "bg-dl-ink-inverse"}`}
          style={{ left: focusCol * PITCH_X + 11 }} />
      )}
      <motion.div className={`absolute inset-0 grid grid-cols-[minmax(0,1fr)] place-items-center text-[14px] leading-none font-semibold whitespace-nowrap tabular-nums ${asking ? "text-white" : "text-dl-ink-inverse"}`}
        style={{ transition: `color ${T_PRESS}s` }}
        animate={{ opacity: absorbed ? 0 : 1 }} transition={{ duration: T_EXIT * 0.6 }}>
        <motion.span className="flex [grid-area:1/1]" initial={false}
          animate={{ opacity: asking ? 0 : 1, y: asking && !reduced ? -12 : 0 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }}>
          <Times hours={hours} startHour={startHour} reduced={reduced} dragging={dragging} />
        </motion.span>
        <AnimatePresence initial={false}>
          {asking && (
            <motion.span className="flex [grid-area:1/1]" initial={roll} animate={{ opacity: 1, y: 0 }} exit={roll}
              transition={{ duration: T_PRESS, ease: EASE_PRESS }}>
              {long ? "Remove?" : <X data-cross="" size={14} strokeWidth={2.5} />}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
    <Handle id={run.id} on={handle && present} lifted={handleLifted && !reduced} row={row} x={x} y={y} w={w} reduced={reduced} />
    </>
  );
}

function Undo({ left, top, reduced, grid, onUndo }: {
  left: number; top: number; reduced: boolean; grid: RefObject<HTMLDivElement | null>;
  onUndo: (event: MouseEvent<HTMLButtonElement>) => void; }) {
  const present = useIsPresent();
  const button = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (!present && document.activeElement === button.current) grid.current?.focus({ preventScroll: true });
  }, [grid, present]);
  return (
    <motion.button ref={button} type="button" tabIndex={present ? 0 : -1}
      className="dl-focus-ring absolute z-10 cursor-pointer rounded-full bg-dl-canvas text-[13px] leading-none font-semibold text-dl-ink-primary shadow-[inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.08),0_1px_2px_rgb(0_0_0/0.04),0_2px_4px_rgb(0_0_0/0.025)]"
      style={{ left, top, width: UNDO_W, height: UNDO_H, pointerEvents: present ? "auto" : "none" }}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
      transition={{ duration: T_ENTER, ease: EASE_ENTER, delay: T_EXIT }}
      onPointerDown={() => (pressed.current = true)}
      onClick={event => {
        const own = event.detail === 0 || pressed.current;
        pressed.current = false;
        if (own && present) onUndo(event);
      }}>
      Undo
    </motion.button>
  );
}

export interface HourPaintProps {
  /** Shown at the start of each row. */
  days?: string[];
  /** Read out for each row; defaults to Monday onwards. */
  dayNames?: string[];
  /** The hour of the first dot, 24-hour clock. */
  startHour?: number;
  /** Dots per row. */
  hours?: number;
  defaultValue?: Week;
  onValueChange?: (value: Week) => void;
  "aria-label"?: string;
}

export function HourPaint({
  days = ["Mon", "Tue", "Wed", "Thu", "Fri"],
  dayNames = DAY_NAMES,
  startHour = 8,
  hours = 9,
  defaultValue,
  onValueChange,
  "aria-label": label = "Availability",
}: HourPaintProps) {
  const rows = days.length;
  const cols = hours;
  const reduced = useReducedMotion();
  const uid = useId();
  const grid = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(() => {
    const cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => !!defaultValue?.[r]?.[c]));
    return { cells, ...track({ shown: [], next: 1 }, cells) };
  });
  const { cells, shown } = view;
  const setCells = useCallback((next: Week) => setView(v => ({ cells: next, ...track(v, next) })), []);
  const committed = useRef(cells);
  const gesture = useRef<Gesture | null>(null);
  const clicked = useRef(false);
  const boxes = useRef(new Map<number, Box>());
  const [held, setHeld] = useState<Held | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [pin, setPin] = useState<number | null>(null);
  const question = useRef<Asked | null>(null);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const askTimer = useRef(0);
  const undoTimer = useRef(0);
  const removals = useRef(0);
  const [active, setActive] = useState(() => cols + 1 < rows * cols ? 1 : 0);
  const [said, setSaid] = useState("");
  const ghostX = useMotionValue(0);
  const ghostY = useMotionValue(0);
  const ghostW = useMotionValue(0);
  const ghostO = useMotionValue(0);
  const ghost = useTransform([ghostX, ghostY], ([x, y]: number[]) => `translate3d(${x}px, ${y}px, 0)`);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  const cover = useRef<{ off: () => void; release: () => void } | null>(null);

  const dayName = (r: number) => dayNames[r] ?? days[r];
  const tally = (week: Week) => {
    const total = week.flat().filter(Boolean).length;
    return `${total} ${total === 1 ? "hour" : "hours"} this week.`;
  };

  const unask = useCallback(() => {
    window.clearTimeout(askTimer.current);
    question.current = null;
    setAsked(null);
  }, []);

  function ask(row: number, run: Shown, trusted: boolean) {
    unask();
    question.current = { row, id: run.id, trusted };
    setAsked(question.current);
    askTimer.current = window.setTimeout(unask, ASK_MS);
    setSaid(`Remove ${dayName(row)} ${span(run, startHour)}?`);
  }

  function dropUndo() {
    window.clearTimeout(undoTimer.current);
    setRemoved(null);
  }

  function remove(row: number, run: Shown) {
    unask();
    dropUndo();
    const next = place(committed.current, row, run, null);
    committed.current = next;
    setCells(next);
    onValueChange?.(next);
    setRemoved({ key: ++removals.current, row, a: run.a, b: run.b });
    undoTimer.current = window.setTimeout(() => setRemoved(null), UNDO_MS);
    setSaid(`Removed ${dayName(row)} ${span(run, startHour)}. You can undo. ${tally(next)}`);
  }

  function undo(e: MouseEvent<HTMLButtonElement>) {
    if (!removed || gesture.current) return;
    const { row, a, b } = removed;
    unask();
    dropUndo();
    const next = place(committed.current, row, { a, b }, { a, b });
    committed.current = next;
    setCells(next);
    onValueChange?.(next);
    setActive(row * cols + a);
    if (e.isTrusted && document.activeElement === e.currentTarget) grid.current!.focus({ preventScroll: true });
    setSaid(`Restored ${dayName(row)} ${span({ a, b }, startHour)}. ${tally(next)}`);
  }

  function tapRun(row: number, run: Shown, trusted: boolean) {
    if (question.current?.id === run.id) remove(row, run);
    else ask(row, run, trusted);
  }

  const runAt = (row: number, col: number) => shown[row]?.find(run => run.a <= col && col <= run.b);

  function showGhost(s: Slot) {
    ghostX.jump(PITCH_X * s.a);
    ghostY.jump(PITCH_Y * s.row);
    ghostW.jump(widthOf(s));
    animate(ghostO, SHADE, { duration: T_PRESS, ease: EASE_PRESS });
  }

  function moveGhost(s: Slot) {
    const to: [MotionValue<number>, number][] = [[ghostX, PITCH_X * s.a], [ghostY, PITCH_Y * s.row], [ghostW, widthOf(s)]];
    for (const [value, v] of to) {
      if (reduced) value.jump(v);
      else animate(value, v, { duration: T_PRESS, ease: EASE_PRESS });
    }
  }

  const hideGhost = () => animate(ghostO, 0, { duration: T_EXIT, ease: EASE_EXIT });

  function trackCover(box: Box) {
    cover.current?.off();
    const written: string[] = [];
    let queued = false;
    let released = false;
    let timer = 0;
    const draw = () => {
      queued = false;
      const left = PILL_LEFT + box.x.get();
      const top = box.y.get();
      const right = left + box.w.get();
      dots.current.forEach((el, k) => {
        if (!el) return;
        const cx = FIRST_X + PITCH_X * (k % cols);
        const cy = PITCH_Y * Math.floor(k / cols) + ROW_H / 2;
        const out = Math.max(left - cx, cx - right, top - cy, cy - top - ROW_H);
        const t = clamp((out + 4) / 12, 0, 1);
        const style = t === 1 ? "" : reduced ? String(t) : `scale(${0.3 + 0.7 * t})`;
        if (written[k] === style) return;
        written[k] = style;
        if (reduced) el.style.opacity = style;
        else el.style.transform = style;
      });
      const { rest } = box;
      if (released && [box.x, box.y, box.w].every(v => !v.isAnimating()) &&
          Math.abs(box.x.get() - rest.x) < 0.5 && Math.abs(box.y.get() - rest.y) < 0.5 && Math.abs(box.w.get() - rest.w) < 0.5) off();
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      frame.render(draw);
    };
    const offs = [box.x, box.y, box.w].map(v => v.on("change", schedule));
    const off = () => {
      offs.forEach(o => o());
      cancelFrame(draw);
      window.clearTimeout(timer);
      dots.current.forEach(el => {
        if (!el) return;
        el.style.transform = "";
        el.style.opacity = "";
      });
      if (cover.current === own) cover.current = null;
    };
    const own = {
      off,
      release: () => {
        released = true;
        schedule();
        timer = window.setTimeout(off, 1000);
      },
    };
    cover.current = own;
    draw();
  }

  const show = (s: Paint) => setCells(compose(s, cols));

  function announce(before: Week, next: Week) {
    const changed = next.map((row, r) => (same([row], [before[r]]) ? "" : describeDay(dayName(r), row, startHour))).filter(Boolean);
    setSaid(`${changed.join(". ")}. ${tally(next)}`);
  }

  function drop(g: Grab, home: boolean) {
    const box = boxes.current.get(g.run.id);
    if (box) box.thrown = true;
    setHeld(null);
    hideGhost();
    cover.current?.release();
    const to = home ? { row: g.row, a: g.run.a, b: g.run.b } : g.drag!.slot;
    setPin(to.row * cols + to.a);
    const before = committed.current;
    const next = relocate(before, g.row, g.run, to);
    if (same(next, before)) return;
    committed.current = next;
    setView(v => {
      const moved = v.shown.map((runs, r) => {
        const rest = runs.filter(o => o.id !== g.run.id);
        return r === to.row ? [...rest, { ...g.run, a: to.a, b: to.b }].sort((x, y) => x.a - y.a) : rest;
      });
      return { cells: next, ...track({ shown: moved, next: v.next }, next, g.run.id) };
    });
    onValueChange?.(next);
    if (to.row === g.row) announce(before, next);
    else setSaid(`Moved from ${dayName(g.row)} to ${dayName(to.row)}, ${span(to, startHour)}. ${tally(next)}`);
  }

  function finish(how: End = "release") {
    let s = gesture.current;
    if (!s) return;
    if (s.type === "pending") {
      window.clearTimeout(s.timer);
      if (how !== "release") {
        gesture.current = null;
        return;
      }
      s = start(s);
    }
    gesture.current = null;
    if (s.type === "grab") {
      if (s.drag) return drop(s, how === "cancel");
      setHeld(null);
      if (how === "release" && (!s.handle || s.inBar)) tapRun(s.row, s.run, s.trusted);
      return;
    }
    const next = how === "cancel" ? s.base : compose(s, cols);
    setCells(next);
    if (s.touch && how !== "cancel") setPin(s.path[s.path.length - 1]);
    if (how === "cancel" || same(next, committed.current)) return;
    const before = committed.current;
    committed.current = next;
    onValueChange?.(next);
    announce(before, next);
  }

  const finisher = useRef(finish);
  useLayoutEffect(() => {
    finisher.current = finish;
  });

  function push(s: Paint, k: number) {
    const at = s.path.indexOf(k);
    if (at >= 0) s.path.length = at + 1;
    else s.path.push(k);
  }

  function paint(kind: Paint["kind"], id: Paint["id"], trusted: boolean, k: number, touch = false) {
    unask();
    dropUndo();
    setPin(null);
    const s: Paint = { type: "paint", kind, id, trusted, touch, base: committed.current.map(row => row.slice()), path: [k] };
    gesture.current = s;
    show(s);
    return s;
  }

  function start(p: { id: number; trusted: boolean; cell: number; x: number; y: number; handle: boolean; touch: boolean }): Paint | Grab {
    const row = Math.floor(p.cell / cols);
    const c = p.cell % cols;
    const run = committed.current[row][c] ? runAt(row, c) : undefined;
    if (!run) {
      const s = paint("pointer", p.id, p.trusted, p.cell, p.touch);
      s.last = local(p.x, p.y);
      return s;
    }
    const box = boxes.current.get(run.id);
    box?.x.stop();
    box?.y.stop();
    box?.w.stop();
    let inBar = false;
    if (box) {
      const at = px(p.x, p.y);
      const left = PILL_LEFT + box.x.get();
      inBar = at.x >= left && at.x <= left + box.w.get() && at.y >= box.y.get() && at.y < box.y.get() + ROW_H;
    }
    const part: Part = p.handle || run.a === run.b ? "move" : c === run.a ? "start" : c === run.b ? "end" : "move";
    const s: Grab = {
      type: "grab", kind: "pointer", id: p.id, trusted: p.trusted, row, run, part, handle: p.handle, inBar,
      x: p.x, y: p.y, lastX: p.x, lastY: p.y, drag: null,
    };
    gesture.current = s;
    setPin(p.cell);
    setHeld({ row, id: run.id, from: run, to: { row, a: run.a, b: run.b }, part, handle: p.handle, dragging: false });
    return s;
  }

  function follow(value: MotionValue<number>, to: number) {
    if (value.get() === to && !value.isAnimating()) return;
    if (reduced) value.jump(to);
    else animate(value, to, FOLLOW);
  }

  function pull(g: Grab, clientX: number, clientY: number) {
    const box = boxes.current.get(g.run.id);
    g.lastX = clientX;
    g.lastY = clientY;
    if (!box) return;
    if (!g.drag) {
      const dx = clientX - g.x;
      const dy = clientY - g.y;
      const far = Math.hypot(dx, dy);
      const slop = g.handle ? HANDLE_SLOP : SLOP;
      if (far < slop) return;
      box.x.stop();
      box.y.stop();
      box.w.stop();
      const slot = { row: g.row, a: g.run.a, b: g.run.b };
      g.drag = { ox: g.x + (dx * slop) / far, oy: g.y + (dy * slop) / far, x0: box.x.get(), y0: box.y.get(), w0: box.w.get(), slot };
      unask();
      dropUndo();
      setHeld({ row: g.row, id: g.run.id, from: g.run, to: slot, part: g.part, handle: g.handle, dragging: true });
      showGhost(slot);
      trackCover(box);
    }
    const rect = grid.current!.getBoundingClientRect();
    const dx = ((clientX - g.drag.ox) * W) / (rect.width || W);
    const dy = ((clientY - g.drag.oy) * H) / (rect.height || H);
    const { x0, y0, w0, slot: was } = g.drag;
    const reach = PITCH_X * cols - GAP;
    const hour = PITCH_X - GAP;
    const homeL = PITCH_X * g.run.a;
    const homeR = homeL + widthOf(g.run);
    let slot: Slot;
    if (g.part === "move") {
      const len = g.run.b - g.run.a;
      const x = band(x0 + dx, 0, reach - widthOf(g.run));
      const y = band(y0 + dy, 0, PITCH_Y * (rows - 1));
      const a = stick(x / PITCH_X, was.a, 0, cols - 1 - len);
      slot = { row: stick(y / PITCH_Y, was.row, 0, rows - 1), a, b: a + len };
      follow(box.x, x);
      follow(box.y, y);
      follow(box.w, widthOf(g.run));
    } else {
      if (g.part === "start") {
        const l = band(x0 + dx, 0, homeR - hour);
        slot = { ...was, a: stick(l / PITCH_X, was.a, 0, g.run.b) };
        follow(box.x, l);
        follow(box.w, homeR - l);
      } else {
        const r = band(x0 + w0 + dx, homeL + hour, reach);
        slot = { ...was, b: stick((r + GAP) / PITCH_X - 1, was.b, g.run.a, cols - 1) };
        follow(box.x, homeL);
        follow(box.w, r - homeL);
      }
      follow(box.y, PITCH_Y * g.row);
    }
    if (slot.row === was.row && slot.a === was.a && slot.b === was.b) return;
    g.drag.slot = slot;
    moveGhost(slot);
    setHeld(h => h && { ...h, to: slot });
  }

  function px(clientX: number, clientY: number) {
    const rect = grid.current!.getBoundingClientRect();
    return { x: ((clientX - rect.left) * W) / (rect.width || W), y: ((clientY - rect.top) * H) / (rect.height || H) };
  }

  function local(clientX: number, clientY: number) {
    const { x, y } = px(clientX, clientY);
    const edge = 1e-6;
    return {
      x: Math.min(cols - edge, Math.max(0, (x - HIT_LEFT) / PITCH_X)),
      y: Math.min(rows - edge, Math.max(0, (y - HIT_TOP) / PITCH_Y)),
    };
  }

  function cellOf(target: EventTarget | null) {
    const el = (target as Element | null)?.closest?.("[data-cell]");
    return el && grid.current?.contains(el) ? Number(el.getAttribute("data-cell")) : null;
  }

  function handleOf(target: EventTarget | null) {
    const el = (target as Element | null)?.closest?.("[data-handle]");
    if (!el || !grid.current?.contains(el)) return null;
    const id = Number(el.getAttribute("data-handle"));
    for (let row = 0; row < rows; row++) {
      const run = shown[row]?.find(o => o.id === id);
      if (run) return row * cols + run.a;
    }
    return null;
  }

  function under(g: Grab, clientX: number, clientY: number) {
    const { x, y } = px(clientX, clientY);
    const { row, a, b } = g.drag!.slot;
    const center = PILL_LEFT + (PITCH_X * (a + b + 1) - GAP) / 2;
    if (Math.abs(x - center) <= HANDLE_HIT_W / 2 && Math.abs(y - row * PITCH_Y - ROW_H) <= HANDLE_HIT_H / 2) return row * cols + a;
    const c = Math.floor((x - HIT_LEFT) / PITCH_X);
    const r = Math.floor((y - HIT_TOP) / PITCH_Y);
    return c >= 0 && c < cols && r >= 0 && r < rows ? r * cols + c : null;
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || gesture.current) return;
    const grip = handleOf(e.target);
    const hit = grip ?? cellOf(e.target);
    const asking = question.current;
    if (asking && (grip !== null || hit === null || !committed.current[Math.floor(hit / cols)][hit % cols])) unask();
    if (hit === null) {
      if (e.pointerType === "touch") setPin(null);
      return;
    }
    clicked.current = true;
    if (e.pointerType !== "touch") e.preventDefault();
    if (e.isTrusted) grid.current!.setPointerCapture?.(e.pointerId);
    const press = { id: e.pointerId, trusted: e.isTrusted, cell: hit, x: e.clientX, y: e.clientY, handle: grip !== null, touch: e.pointerType === "touch" };
    if (e.pointerType !== "touch" || grip !== null) {
      start(press);
      return;
    }
    const s: Pending = { type: "pending", kind: "pointer", ...press, timer: 0 };
    s.timer = window.setTimeout(() => {
      if (gesture.current === s) start(s);
    }, HOLD_MS);
    gesture.current = s;
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    let s = gesture.current;
    if (!s) {
      if (e.pointerType !== "touch" && !e.buttons) setPin(handleOf(e.target) ?? cellOf(e.target));
      return;
    }
    if (s.kind !== "pointer" || s.id !== e.pointerId) return;
    if (!e.buttons) return finish("lost");
    if (s.type === "pending") {
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (Math.hypot(dx, dy) < SLOP) return;
      window.clearTimeout(s.timer);
      if (Math.abs(dy) > Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      s = start(s);
    }
    if (s.type === "grab") return pull(s, e.clientX, e.clientY);
    advance(s, local(e.clientX, e.clientY));
    show(s);
  }

  function advance(s: Paint, p: { x: number; y: number }) {
    const from = s.last ?? p;
    for (const [c, r] of cellsBetween(from.x, from.y, p.x, p.y)) push(s, r * cols + c);
    s.last = p;
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    const s = gesture.current;
    if (!s || s.kind !== "pointer" || s.id !== e.pointerId) return;
    if (s.type === "grab" && (e.clientX !== s.lastX || e.clientY !== s.lastY)) pull(s, e.clientX, e.clientY);
    finish();
    if (s.type === "grab" && s.drag && e.pointerType !== "touch") setPin(under(s, e.clientX, e.clientY));
  }

  function cancelPointer(e: PointerEvent<HTMLDivElement>) {
    const s = gesture.current;
    if (!s || s.kind !== "pointer" || s.id !== e.pointerId) return;
    finish("lost");
  }

  useEffect(() => {
    const el = grid.current!;
    const hold = (e: TouchEvent) => {
      const s = gesture.current;
      if (s?.kind === "pointer" && s.type !== "pending" && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, []);

  useEffect(() => {
    const blur = () => finisher.current("lost");
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, []);

  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !e.isTrusted) return;
      const s = gesture.current;
      if (s?.kind === "pointer" && s.trusted) finisher.current("cancel");
      else if (!s && question.current?.trusted) unask();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [unask]);

  const pinned = pin !== null;
  useEffect(() => {
    if (!asked && !pinned) return;
    const away = (e: Event) => {
      const el = grid.current!;
      const target = e.target as Element;
      if (el.contains(target)) return;
      unask();
      setPin(null);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("click", away, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("click", away, true);
    };
  }, [asked, pinned, unask]);

  useEffect(() => () => {
    if (gesture.current?.type === "pending") window.clearTimeout(gesture.current.timer);
    window.clearTimeout(askTimer.current);
    window.clearTimeout(undoTimer.current);
    cover.current?.off();
  }, []);

  function activate(k: number, trusted: boolean) {
    if (gesture.current) return;
    const row = Math.floor(k / cols);
    const run = committed.current[row][k % cols] ? runAt(row, k % cols) : undefined;
    if (run) return tapRun(row, run, trusted);
    paint("key", "click", false, k);
    finish();
  }

  function click(e: MouseEvent<HTMLDivElement>) {
    const handled = clicked.current && e.detail > 0;
    clicked.current = false;
    if (handled) return;
    const k = cellOf(e.target);
    if (k !== null) activate(k, e.nativeEvent.isTrusted);
  }

  function key(e: KeyboardEvent<HTMLDivElement>) {
    const s = gesture.current;
    const row = Math.floor(active / cols);
    const col = active % cols;
    const run = committed.current[row][col] ? runAt(row, col) : undefined;
    if (e.key === "Escape") {
      if (s) finish("cancel");
      else if (question.current) unask();
      else return;
    } else if (e.key === " " || e.key === "Enter") {
      if (!e.repeat && !s) {
        if (run || e.key === "Enter") activate(active, e.isTrusted);
        else paint("key", "Space", e.isTrusted, active);
      }
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (run && !s) remove(row, run);
    } else {
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [row, col - 1], ArrowRight: [row, col + 1], ArrowUp: [row - 1, col], ArrowDown: [row + 1, col], Home: [row, 0], End: [row, cols - 1],
      };
      const to = moves[e.key];
      if (!to) return;
      const nr = clamp(to[0], 0, rows - 1);
      const nc = clamp(to[1], 0, cols - 1);
      const k = nr * cols + nc;
      let current = s;
      if (!current && e.shiftKey && e.key.startsWith("Arrow")) current = paint("key", "Shift", e.isTrusted, active);
      if (current?.type === "paint" && current.kind === "key") {
        const step = Math.sign(k - active) * (nr === row ? 1 : cols);
        for (let at = active; at !== k; ) {
          at += step;
          push(current, at);
        }
        show(current);
      }
      setActive(k);
    }
    e.preventDefault();
    e.stopPropagation();
  }

  function keyUp(e: KeyboardEvent<HTMLDivElement>) {
    const s = gesture.current;
    if (s?.type !== "paint" || s.kind !== "key") return;
    if ((s.id === "Space" && e.key === " ") || (s.id === "Shift" && e.key === "Shift")) finish();
  }

  const ar = Math.floor(active / cols);
  const ac = active % cols;
  const activeRun = cells[ar]?.[ac] ? runAt(ar, ac) : undefined;
  const ring = activeRun
    ? { left: PILL_LEFT + PITCH_X * activeRun.a, width: PITCH_X * (activeRun.b - activeRun.a + 1) - 6 }
    : { left: PILL_LEFT + PITCH_X * ac, width: PITCH_X - 6 };
  const cellId = (k: number) => `${uid}-cell-${k}`;
  const pinRun = pin !== null && cells[Math.floor(pin / cols)]?.[pin % cols] ? runAt(Math.floor(pin / cols), pin % cols) : undefined;
  const handleId = pinRun && pinRun.id !== asked?.id ? pinRun.id : null;
  const dragged = held?.dragging ? held : null;
  const covered = dragged ? place(cells, dragged.row, dragged.from, null) : cells;
  const undoCenter = removed ? PILL_LEFT + (PITCH_X * (removed.a + removed.b + 1) - GAP) / 2 : 0;

  return (
    <div className="relative shrink-0" style={{ width: W, height: H }}>
      <div ref={grid} role="grid" tabIndex={0} aria-label={label} aria-activedescendant={cellId(active)}
        aria-multiselectable="true" data-hour-paint=""
        className="group relative touch-pan-y outline-none select-none"
        style={{ width: W, height: H, WebkitTouchCallout: "none", cursor: dragged && dragged.part === "move" ? "grabbing" : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancelPointer}
        onPointerLeave={e => {
          if (e.pointerType !== "touch" && !gesture.current) setPin(null);
        }}
        onLostPointerCapture={e => {
          if (e.target === e.currentTarget && gesture.current?.kind === "pointer" && gesture.current.id === e.pointerId) finish("lost");
        }}
        onClick={click} onKeyDown={key} onKeyUp={keyUp}
        onBlur={() => {
          if (gesture.current?.kind === "key") finish();
        }}>
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {covered.map((row, r) => row.map((on, c) => (
            <span key={`${r}-${c}`} className="absolute size-[8px]"
              style={{
                left: FIRST_X - 4 + PITCH_X * c, top: PITCH_Y * r + (ROW_H - 8) / 2,
                transform: on && !reduced ? "scale(0.3)" : "none",
                opacity: on && reduced ? 0 : 1,
                transition: reduced ? `opacity ${T_PRESS}s` : on ? `transform ${T_PRESS}s cubic-bezier(.2,0,0,1)` : "transform 0.44s var(--dl-motion-micro-ease)",
              }}>
              <span ref={el => { dots.current[r * cols + c] = el; }} className="block size-full rounded-full bg-dl-hairline-strong" />
            </span>
          )))}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <motion.div data-ghost="" className="absolute rounded-[15px] bg-dl-hairline-strong"
            style={{ left: PILL_LEFT, top: 0, width: ghostW, height: ROW_H, transform: ghost, opacity: ghostO }} />
          <AnimatePresence initial={false} custom={cells}>
            {shown.flatMap((runs, r) => runs.map(run => {
              const mine = held?.id === run.id ? held : null;
              return (
                <Pill key={run.id} run={run} row={r} startHour={startHour} reduced={reduced} boxes={boxes}
                  held={!!mine} dragging={!!mine?.dragging} lifted={!!mine?.dragging && mine.part === "move"}
                  handleLifted={!!mine?.dragging && mine.handle} hours={mine?.dragging ? mine.to : run} asking={asked?.id === run.id}
                  handle={handleId === run.id}
                  focusCol={ar === r && activeRun?.id === run.id ? ac - run.a : null} />
              );
            }))}
          </AnimatePresence>
        </div>
        <span aria-hidden className="pointer-events-none absolute rounded-full opacity-0 group-focus-visible:opacity-100"
          style={{ left: ring.left - 3, top: PITCH_Y * ar - 3, width: ring.width + 6, height: ROW_H + 6, boxShadow: "var(--dl-focus-ring)" }} />
        {days.map((day, r) => (
          <div key={r} role="row" className="contents">
            <div role="rowheader" aria-label={dayNames[r] ?? day}
              className="absolute flex items-center text-[16px] leading-none font-bold"
              style={{ left: 0, top: PITCH_Y * r, width: DAY_W, height: ROW_H }}>
              <span aria-hidden className="relative">
                <span className="text-dl-ink-faint">{day}</span>
                <span className="absolute inset-0 text-dl-ink-primary"
                  style={{ opacity: covered[r].some(Boolean) || dragged?.to.row === r ? 1 : 0, transition: `opacity ${T_PRESS}s` }}>{day}</span>
              </span>
            </div>
            {Array.from({ length: cols }, (_, c) => {
              const k = r * cols + c;
              return (
                <div key={c} id={cellId(k)} role="gridcell" aria-selected={cells[r][c]}
                  aria-label={`${dayNames[r] ?? day} ${clock(startHour + c)} to ${clock(startHour + c + 1)}`}
                  data-cell={k}
                  className="absolute cursor-pointer"
                  style={{ left: HIT_LEFT + PITCH_X * c, top: HIT_TOP + PITCH_Y * r, width: PITCH_X, height: PITCH_Y }} />
              );
            })}
          </div>
        ))}
      </div>
      <AnimatePresence>
        {removed && (
          <Undo key={removed.key} grid={grid} reduced={reduced} onUndo={undo}
            left={clamp(undoCenter - UNDO_W / 2, 0, W - UNDO_W)} top={PITCH_Y * removed.row + (ROW_H - UNDO_H) / 2} />
        )}
      </AnimatePresence>
      <span role="status" aria-live="polite" className="sr-only">{said}</span>
    </div>
  );
}
