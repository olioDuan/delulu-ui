"use client";

import { motion, MotionConfig } from "motion/react";
import { useRef, useState } from "react";
import { BOUNCY, SPRING, arrow, clamp, usePull } from "@/lib/kit";

export interface PieTask {
  id: string;
  name: string;
  /** Which state it is in, counted from 0. */
  state: number;
}

export interface PieStateProps {
  tasks?: readonly PieTask[];
  /** From not planned to finished. The first is a dashed ring, the last a tick, and the pie fills up in between. */
  states?: readonly string[];
  onChange?: (id: string, state: number) => void;
}

export const DEFAULT_TASKS: readonly PieTask[] = [
  { id: "gate", name: "Fix the back gate", state: 4 },
  { id: "shed", name: "Paint the shed", state: 2 },
  { id: "seeds", name: "Order seeds", state: 1 },
  { id: "bench", name: "Build a bench", state: 0 },
];
const STATES = ["Someday", "Next", "Doing", "Nearly", "Done"];

export function PieState({ tasks = DEFAULT_TASKS, states = STATES, onChange }: PieStateProps) {
  const [moved, setMoved] = useState<Readonly<Record<string, number>>>({});
  const [held, setHeld] = useState<string | null>(null);
  const last = states.length - 1;
  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: 326 }}>
        {tasks.map(task => {
          const at = moved[task.id] ?? task.state;
          const set = (to: number) => {
            const next = clamp(to, 0, last);
            if (next === at) return;
            setMoved(all => ({ ...all, [task.id]: next }));
            onChange?.(task.id, next);
          };
          return (
            <motion.div
              key={task.id}
              className="flex h-[58px] items-center gap-4"
              initial={false}
              animate={{ opacity: held === null || held === task.id ? 1 : 0.3 }}
              transition={{ duration: 0.15 }}>
              <Pie
                at={at}
                last={last}
                name={task.name}
                state={states[at]}
                set={set}
                hold={on => setHeld(on ? task.id : null)}
              />
              <span
                className="truncate text-[19px] font-medium tracking-[-0.2px] transition-colors duration-200"
                style={{ color: at === last ? "var(--dl-ink-faint)" : undefined }}>
                {task.name}
              </span>
              <motion.span
                key={at}
                aria-hidden="true"
                className="ml-auto text-[16px] text-dl-ink-muted"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={SPRING}>
                {states[at]}
              </motion.span>
            </motion.div>
          );
        })}
      </div>
    </MotionConfig>
  );
}

function Pie({
  at,
  last,
  name,
  state,
  set,
  hold,
}: {
  at: number;
  last: number;
  name: string;
  state: string;
  set: (to: number) => void;
  hold: (on: boolean) => void;
}) {
  const next = at === last ? 0 : at + 1;
  const dragged = useRef(false);
  const pull = usePull<number>({
    start: () => {
      hold(true);
      dragged.current = false;
      return at;
    },
    move: p => {
      if (p.moved) set(p.from + Math.round((p.dx - p.dy) / 26));
    },
    end: p => {
      hold(false);
      dragged.current = p.moved;
    },
  });
  const done = at === last;
  const part = done ? 1 : at < 2 ? 0 : (at - 1) / (last - 1) + 0.12;
  return (
    <motion.button
      type="button"
      role="slider"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={at}
      aria-valuetext={state}
      {...pull}
      onClick={() => {
        if (!dragged.current) set(next);
        dragged.current = false;
      }}
      onKeyDown={e => {
        const by = arrow(e);
        if (by) set(at + by);
      }}
      whileTap={{ scale: 1.16 }}
      transition={BOUNCY}
      className="dl-focus-ring grid size-10 shrink-0 cursor-pointer touch-none place-items-center rounded-full">
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" className="-rotate-90" fill="none" strokeLinecap="round">
        <circle
          cx="16"
          cy="16"
          r="13.5"
          strokeWidth="3"
          stroke={at === 0 ? "var(--dl-ink-faint)" : "var(--dl-ink-primary)"}
          style={{ strokeDasharray: at === 0 ? "3 5.48" : "8.48 0", transition: "stroke-dasharray 300ms, stroke 300ms" }}
        />
        <motion.circle
          cx="16"
          cy="16"
          r="4.6"
          strokeWidth="9.2"
          strokeLinecap="butt"
          stroke="var(--dl-ink-primary)"
          initial={false}
          animate={{ pathLength: Math.max(0.001, part), opacity: part ? 1 : 0, scale: done ? 1.5 : 1 }}
          transition={SPRING}
        />
        <motion.path
          d="M10.5 16.5L14.5 20.5L22 12.5"
          transform="rotate(90 16 16)"
          strokeWidth="3"
          strokeLinejoin="round"
          stroke="var(--dl-ink-inverse)"
          initial={false}
          animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
          transition={{ duration: 0.2, delay: done ? 0.1 : 0 }}
        />
      </svg>
    </motion.button>
  );
}
