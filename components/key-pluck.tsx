"use client";

import { motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";

export interface Shortcut {
  id: string;
  label: string;
  /** Modifiers first, then one letter, such as ⌘ and J. */
  keys: string[];
}

export interface KeyPluckProps {
  shortcuts?: readonly Shortcut[];
  onChange?: (shortcuts: Shortcut[]) => void;
}

const SHORTCUTS: readonly Shortcut[] = [
  { id: "find", label: "Quick find", keys: ["⌘", "J"] },
  { id: "focus", label: "Focus mode", keys: ["⇧", "⌘", "F"] },
];
const BOARD = [[..."QWERTYUIOP"], [..."ASDFGHJKL"], ["⇧", ..."ZXCVBNM"], ["⌃", "⌥", "⌘", " "]];
const MODS = ["⌃", "⌥", "⇧", "⌘"];
const FLY = { type: "spring", visualDuration: 0.42, bounce: 0.32 } as const;
const inOrder = (keys: string[]) => [...keys].sort((a, b) => (MODS.indexOf(a) + 1 || 9) - (MODS.indexOf(b) + 1 || 9));

export function KeyPluck({ shortcuts = SHORTCUTS, onChange }: KeyPluckProps) {
  const [rows, setRows] = useState<Shortcut[]>(() => shortcuts.map(s => ({ ...s })));
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [clash, setClash] = useState<string | null>(null);
  const [down, setDown] = useState<readonly string[]>([]);
  const board = useRef<HTMLDivElement>(null);
  const [byHand, setByHand] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const press = useCallback(
    (key: string, held?: string[]) => {
      if (!editing || clash) return;
      const mods = held ?? draft.filter(k => MODS.includes(k));
      if (MODS.includes(key)) {
        setDraft(inOrder(held ?? (mods.includes(key) ? mods.filter(k => k !== key) : [...mods, key])));
        return;
      }
      const next = inOrder([...mods, key]);
      if (!mods.length) return;
      setDraft(next);
      const taken = rows.find(row => row.id !== editing && row.keys.join() === next.join());
      if (taken) {
        setClash(taken.id);
        timer.current = setTimeout(() => {
          setClash(null);
          setDraft([]);
        }, 620);
        return;
      }
      const all = rows.map(row => (row.id === editing ? { ...row, keys: next } : row));
      setRows(all);
      onChange?.(all);
      setEditing(null);
      setDraft([]);
    },
    [clash, draft, editing, onChange, rows],
  );

  useEffect(() => {
    if (!editing || !byHand) return;
    const name = (e: globalThis.KeyboardEvent) =>
      ({ Meta: "⌘", Shift: "⇧", Alt: "⌥", Control: "⌃" })[e.key] ?? (e.code.startsWith("Key") ? e.code.slice(3) : "");
    const onDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setEditing(null);
        setDraft([]);
        return;
      }
      const key = name(e);
      if (!key) return;
      e.preventDefault();
      const held = [e.ctrlKey && "⌃", e.altKey && "⌥", e.shiftKey && "⇧", e.metaKey && "⌘"].filter(Boolean) as string[];
      setDown([...held, key]);
      press(key, held);
    };
    const onUp = () => {
      setDown([]);
      setDraft(d => (d.every(k => MODS.includes(k)) ? [] : d));
    };
    addEventListener("keydown", onDown, true);
    addEventListener("keyup", onUp);
    return () => {
      removeEventListener("keydown", onDown, true);
      removeEventListener("keyup", onUp);
    };
  }, [byHand, editing, press]);

  const sunk = editing ? [...draft, ...down] : [];

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: 340 }}>
        <div className="mb-5">
          {rows.map(row => {
            const mine = editing === row.id;
            const caps = mine ? draft : row.keys;
            return (
              <button
                key={row.id}
                type="button"
                aria-label={`${row.label}, ${row.keys.join(" ")}`}
                aria-pressed={mine}
                onClick={e => {
                  setEditing(mine ? null : row.id);
                  setByHand(e.isTrusted);
                  setDraft([]);
                }}
                className="dl-focus-ring flex h-[54px] w-full items-center justify-between rounded-[18px] px-1 text-left">
                <span className="text-[17px] font-medium transition-colors" style={{ color: editing && !mine ? "var(--dl-ink-faint)" : undefined }}>
                  {row.label}
                </span>
                <motion.span
                  className="flex h-10 items-center gap-1.5"
                  animate={clash && (clash === row.id || mine) ? { x: [0, -7, 7, -4, 4, 0] } : { x: 0 }}
                  transition={{ duration: 0.4 }}>
                  {caps.map(key => (
                    <Cap key={`${row.id}-${key}-${mine ? "new" : "set"}-${row.keys.join()}`} name={key} board={board} fly={mine} />
                  ))}
                  {mine && !clash && (
                    <motion.span
                      aria-hidden="true"
                      className="ml-1 h-6 w-[2.5px] rounded-full bg-dl-inverse"
                      animate={{ opacity: [1, 1, 0, 0] }}
                      transition={{ duration: 1, repeat: Infinity, times: [0, 0.5, 0.55, 1] }}
                    />
                  )}
                </motion.span>
              </button>
            );
          })}
        </div>
        <motion.div ref={board} className="flex flex-col items-center gap-1" initial={false} animate={{ opacity: editing ? 1 : 0.5 }}>
          {BOARD.map((line, y) => (
            <div key={y} className="flex gap-1">
              {line.map(key => {
                const pressed = sunk.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    data-key={key}
                    aria-label={key === " " ? "Space" : key}
                    disabled={!editing || key === " "}
                    onClick={() => press(key)}
                    className={cn(
                      "grid h-[31px] place-items-center rounded-[9px] bg-dl-canvas text-[13px] font-medium",
                      key === " " ? "w-[136px]" : MODS.includes(key) ? "w-[42px]" : "w-[30px]",
                    )}
                    style={{
                      transform: pressed ? "translateY(2px)" : undefined,
                      boxShadow: pressed ? "none" : "0 2px 0 var(--dl-border-strong)",
                      color: pressed ? "var(--dl-ink-faint)" : undefined,
                      transition: "transform 90ms, box-shadow 90ms",
                    }}>
                    {key}
                  </button>
                );
              })}
            </div>
          ))}
        </motion.div>
        <span role="status" className="sr-only">
          {clash ? "Already taken" : editing ? "Press the new keys" : ""}
        </span>
      </div>
    </MotionConfig>
  );
}

function Cap({ name, board, fly }: { name: string; board: RefObject<HTMLDivElement | null>; fly: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const key = board.current?.querySelector(`[data-key="${name}"]`)?.getBoundingClientRect();
    const me = el.current?.getBoundingClientRect();
    if (fly && key && me) setFrom({ x: key.left - me.left, y: key.top - me.top });
  }, [board, fly, name]);
  return (
    <motion.span
      ref={el}
      key={from ? "flown" : "still"}
      initial={from ? { x: from.x, y: from.y, rotate: -24, scale: 0.86 } : false}
      animate={{ x: 0, y: 0, rotate: 0, scale: 1 }}
      transition={FLY}
      className="relative z-20 grid size-10 place-items-center rounded-[12px] bg-dl-inverse text-[17px] font-medium text-dl-ink-inverse">
      {name}
    </motion.span>
  );
}
