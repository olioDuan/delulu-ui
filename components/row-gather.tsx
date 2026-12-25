"use client";

import { AnimatePresence, animate, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { deep, hueOf } from "@/lib/hues";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface GatherRow {
  id: string;
  name: string;
  status: string;
  /** Puts a red dot before the status. */
  late?: boolean;
  amount: number;
}

export interface RowGatherProps {
  rows?: readonly GatherRow[];
  /** What the tray does with the gathered rows, and what their status says afterwards. */
  action?: { label: string; done: string };
  currency?: string;
  onAction?: (ids: string[]) => void;
  onUndo?: (ids: string[]) => void;
}

export const DEFAULT_ROWS: readonly GatherRow[] = [
  { id: "northwind", name: "Northwind", status: "Paid", amount: 1240 },
  { id: "lumen", name: "Lumen", status: "Overdue", late: true, amount: 380 },
  { id: "fern", name: "Fern", status: "Paid", amount: 2150 },
  { id: "harbor", name: "Harbor", status: "Overdue", late: true, amount: 95 },
  { id: "juniper", name: "Juniper", status: "Overdue", late: true, amount: 760 },
];

const W = 340;
const ROW = 48;
const PAD = 8;
const MARK = 28;
const MARK_IN_TRAY = 32;
const MARK_X = 50;
const TRAY_H = 60;
const GAP = 14;
const STEP = 30;
const ROOM = 104;
const FLIGHT = 0.46;
const UNDO_MS = 4200;

export function RowGather({
  rows = DEFAULT_ROWS, action = { label: "Remind", done: "Reminded" }, currency = "$", onAction, onUndo,
}: RowGatherProps) {
  const reduced = useReducedMotion();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [finished, setFinished] = useState<readonly string[]>([]);
  const [undoable, setUndoable] = useState<readonly string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sweep = useRef<{ on: boolean; seen: Set<string> } | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const listH = rows.length * ROW + 2 * PAD;
  const height = listH + GAP + TRAY_H;
  const total = picked.reduce((sum, id) => sum + (rows.find(row => row.id === id)?.amount ?? 0), 0);
  const money = (value: number) => `${currency}${value.toLocaleString("en-US")}`;
  const room = ROOM - 11 * Math.max(0, money(total).length - 6);
  const step = Math.min(STEP, Math.max(20, room) / Math.max(1, picked.length - 1));
  const slot = (index: number) => ({ x: 14 + index * step, y: listH + GAP + (TRAY_H - MARK_IN_TRAY) / 2 });
  const open = picked.length > 0;
  const undoing = !open && undoable.length > 0;

  function set(id: string, on: boolean) {
    setPicked(list => (on ? (list.includes(id) ? list : [...list, id]) : list.filter(other => other !== id)));
    if (on) dismiss();
  }
  function dismiss() {
    clearTimeout(timer.current);
    setUndoable([]);
  }
  function act() {
    const ids = [...picked];
    setPicked([]);
    setFinished(list => [...list, ...ids]);
    setUndoable(ids);
    onAction?.(ids);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setUndoable([]), UNDO_MS);
  }
  function undo() {
    setFinished(list => list.filter(id => !undoable.includes(id)));
    onUndo?.([...undoable]);
    dismiss();
  }

  function start(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0) return;
    const on = !picked.includes(id);
    sweep.current = { on, seen: new Set([id]) };
    set(id, on);
    if (event.pointerType !== "touch") {
      const end = () => { sweep.current = null; };
      window.addEventListener("pointerup", end, { once: true });
      window.addEventListener("pointercancel", end, { once: true });
    } else sweep.current = null;
  }
  function pass(id: string) {
    const now = sweep.current;
    if (!now || now.seen.has(id)) return;
    now.seen.add(id);
    set(id, now.on);
  }

  return (
    <div role="group" aria-label="Rows" data-row-gather="" onReset={() => { setPicked([]); setFinished([]); dismiss(); }}
      className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height }}>
      <ul className="absolute inset-x-0 top-0 m-0 list-none rounded-[26px] bg-dl-canvas p-2 shadow-[0_10px_28px_-10px_rgb(0_0_0/0.13),inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]" style={{ height: listH }}>
        {rows.map(row => {
          const on = picked.includes(row.id);
          const done = finished.includes(row.id);
          return (
            <li key={row.id} style={{ height: ROW }}>
              <button type="button" role="checkbox" aria-checked={on} aria-label={`${row.name}, ${done ? action.done : row.status}, ${money(row.amount)}`}
                onPointerDown={event => start(event, row.id)} onPointerEnter={() => pass(row.id)}
                onClick={event => { if (event.detail === 0) set(row.id, !on); }}
                className="group dl-focus-ring relative flex size-full cursor-pointer items-center rounded-[18px] pr-3 pl-3 text-left">
                <span aria-hidden="true" className="absolute inset-0 rounded-[inherit] bg-dl-subtle" style={{ opacity: on ? 1 : 0, transition: "opacity var(--dl-motion-press)" }} />
                <Box on={on} reduced={reduced} />
                <span aria-hidden="true" className="relative ml-[10px] shrink-0 rounded-[9px] shadow-[inset_0_0_0_1.5px_var(--dl-border-hairline)]"
                  style={{ width: MARK, height: MARK, opacity: on ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }} />
                <span className="relative ml-[11px] min-w-0 flex-1 truncate text-[15px] leading-5 font-medium">{row.name}</span>
                <Status text={done ? action.done : row.status} late={!!row.late && !done} reduced={reduced} />
                <span className="relative w-[62px] text-right text-[15px] leading-5 font-medium tabular-nums">{money(row.amount)}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <motion.div className="absolute overflow-hidden rounded-full bg-dl-inverse text-dl-ink-inverse shadow-[0_16px_30px_-10px_rgb(0_0_0/0.35)]"
        style={{ top: listH + GAP, height: TRAY_H, left: "50%", x: "-50%" }} initial={false}
        animate={{ width: open ? W : undoing ? 168 : 72, opacity: open || undoing ? 1 : 0, scale: open || undoing ? 1 : 0.86, y: open || undoing || reduced ? 0 : -10 }}
        transition={reduced ? { duration: 0, opacity: { duration: T_EXIT } } : { type: "spring", visualDuration: 0.34, bounce: 0.18, opacity: { duration: open || undoing ? T_ENTER : T_EXIT } }}
        inert={!open && !undoing}>
        <motion.div className="absolute inset-y-0 right-2 flex items-center gap-4" initial={false} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: open ? T_ENTER : T_EXIT, delay: open && !reduced ? 0.1 : 0 }} inert={!open}>
          <Roll text={money(total)} className="text-[19px] leading-6 font-semibold tracking-[-0.3px]" />
          <button type="button" onClick={act}
            className="h-11 cursor-pointer rounded-full bg-dl-canvas px-5 text-[15px] leading-5 font-semibold text-dl-ink-primary outline-none transition-transform duration-dl-press ease-dl-press focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-dl-ink-primary active:scale-[.96] motion-reduce:transition-none">{action.label}</button>
        </motion.div>
        <motion.div className="absolute inset-0 flex items-center justify-center gap-3 text-[15px] leading-5 whitespace-nowrap" initial={false} animate={{ opacity: undoing ? 1 : 0 }} transition={{ duration: undoing ? T_ENTER : T_EXIT }} inert={!undoing}>
          <span className="font-medium">{undoable.length} {action.done.toLowerCase()}</span>
          <button type="button" onClick={undo}
            className="h-9 cursor-pointer rounded-full px-1 font-semibold underline decoration-[1.5px] underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-dl-ink-inverse">Undo</button>
        </motion.div>
      </motion.div>

      {rows.map((row, r) => {
        const at = picked.indexOf(row.id);
        return (
          <Mark key={row.id} name={row.name} index={at} home={{ x: MARK_X, y: PAD + r * ROW + (ROW - MARK) / 2 }} slot={at < 0 ? null : slot(at)}
            reduced={reduced} onReturn={() => set(row.id, false)} />
        );
      })}
      <span role="status" className="sr-only">{open ? `${picked.length} selected, ${money(total)}` : undoing ? `${undoable.length} ${action.done.toLowerCase()}` : ""}</span>
    </div>
  );
}

function Box({ on, reduced }: { on: boolean; reduced: boolean }) {
  return (
    <span aria-hidden="true" className="relative size-5 shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_var(--dl-border-strong)]">
      <motion.span className="absolute inset-0 grid place-items-center rounded-[inherit] bg-dl-inverse text-dl-ink-inverse" initial={false}
        animate={{ opacity: on ? 1 : 0, scale: on || reduced ? 1 : 0.7 }} transition={{ duration: on ? T_ENTER : T_EXIT, ease: on ? EASE_ENTER : EASE_EXIT }}>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <motion.path d="M2.4 6.4l2.5 2.4 4.7-5.4" initial={false} animate={{ pathLength: on ? 1 : 0 }} transition={{ duration: reduced ? 0 : on ? 0.22 : 0.1, delay: on && !reduced ? 0.05 : 0 }} />
        </svg>
      </motion.span>
    </span>
  );
}

function Status({ text, late, reduced }: { text: string; late: boolean; reduced: boolean }) {
  return (
    <span className="relative grid h-5 w-[84px] text-[14px] leading-5 text-dl-ink-muted">
      <AnimatePresence initial={false}>
        <motion.span key={text} className="col-start-1 row-start-1 flex items-center gap-1.5 whitespace-nowrap"
          initial={{ opacity: 0, y: reduced ? 0 : 7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -7, transition: { duration: T_EXIT } }} transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
          <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${late ? "bg-dl-danger" : "bg-dl-hairline-strong"}`} />
          <span className={late ? "text-dl-ink-primary" : ""}>{text}</span>
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Mark({ name, index, home, slot, reduced, onReturn }: {
  name: string; index: number; home: { x: number; y: number }; slot: { x: number; y: number } | null; reduced: boolean; onReturn: () => void;
}) {
  const node = useRef<HTMLButtonElement>(null);
  const [flying, setFlying] = useState(false);
  const inTray = slot !== null;
  const goal = slot ?? home;
  const before = useRef({ x: home.x, y: home.y, inTray: false });

  useLayoutEffect(() => {
    const from = before.current;
    before.current = { x: goal.x, y: goal.y, inTray };
    const el = node.current;
    if (!el || (from.x === goal.x && from.y === goal.y && from.inTray === inTray)) return;
    const size = inTray ? MARK_IN_TRAY / MARK : 1;
    const tilt = inTray ? [-7, 5, -3, 6, -5][index % 5] : 0;
    const inset = inTray ? (MARK_IN_TRAY - MARK) / 2 : 0;
    const rest = `translate(${goal.x + inset}px, ${goal.y + inset}px) rotate(${tilt}deg) scale(${size})`;
    if (reduced) {
      el.style.transform = rest;
      return;
    }
    if (from.inTray === inTray) {
      const slide = animate(el, { transform: rest }, { type: "spring", visualDuration: 0.3, bounce: 0.2 });
      return () => slide.stop();
    }
    const now = new DOMMatrix(getComputedStyle(el).transform);
    const [x0, y0] = [now.e, now.f];
    const [x1, y1] = [goal.x + inset, goal.y + inset];
    const spin = inTray ? 22 : -16;
    setFlying(true);
    const fly = animate(0, 1, {
      duration: FLIGHT, ease: [0.45, 0.05, 0.25, 1],
      onUpdate: t => {
        const rise = Math.sin(Math.PI * t);
        const x = x0 + (x1 - x0) * t + rise * 14;
        const y = y0 + (y1 - y0) * t * t + (inTray ? -9 * Math.sin(Math.PI * Math.min(1, t * 2.4)) : 0);
        el.style.transform = `translate(${x}px, ${y}px) rotate(${tilt * t + spin * rise}deg) scale(${1 + ((inTray ? size : 1) - 1) * t + (inTray ? 0 : (MARK_IN_TRAY / MARK - 1) * (1 - t)) + 0.1 * rise})`;
      },
      onComplete: () => {
        el.style.transform = rest;
        setFlying(false);
      },
    });
    return () => fly.stop();
  }, [goal.x, goal.y, inTray, index, reduced]);

  return (
    <button ref={node} type="button" aria-label={`Take ${name} out`} aria-hidden={!inTray || undefined} tabIndex={inTray ? 0 : -1} onClick={onReturn}
      className="absolute top-0 left-0 grid place-items-center rounded-[9px] text-[14px] leading-none font-semibold text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dl-ink-inverse"
      style={{
        width: MARK, height: MARK, background: deep(hueOf(name), 94), transform: `translate(${home.x}px, ${home.y}px)`, zIndex: flying ? 30 : inTray ? 10 + index : 1,
        boxShadow: inTray && !flying ? "0 0 0 2.5px var(--dl-bg-inverse)" : flying ? "0 8px 16px rgb(0 0 0 / 0.25)" : "none", pointerEvents: inTray ? "auto" : "none", cursor: inTray ? "pointer" : undefined,
        transition: "box-shadow var(--dl-motion-press)",
      }}>{name.charAt(0)}</button>
  );
}
