"use client";

import { animate, motion, MotionConfig, useMotionValue, useMotionValueEvent } from "motion/react";
import { ChevronsUpDown, Lock } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { hueAt } from "@/lib/hues";
import { SPRING, STEP, arrow, clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TrustAction {
  name: string;
  icon?: ReactNode;
  /** The color of the icon. They take turns otherwise. */
  hue?: string;
  /** Says more, where there is room for it. */
  note?: string;
}

export interface TrustLineProps {
  /** What it can do, from harmless to serious. */
  actions: readonly TrustAction[];
  /** How many of them it does without asking, from the top. */
  defaultAlone?: number;
  /** How many at the end always ask. The line does not go past them. */
  locked?: number;
  /** After every move, with the ones it does without asking. */
  onChange?: (alone: string[]) => void;
  /** What the two halves are called. */
  aloneLabel?: string;
  asksLabel?: string;
  className?: string;
}

const ROW = 44;
const TOP = 30;
const GAP = 48;

export function TrustLine({
  actions,
  defaultAlone = 2,
  locked = 1,
  onChange,
  aloneLabel = "Does it on its own",
  asksLabel = "Asks you first",
  className,
}: TrustLineProps) {
  const reduced = useReducedMotion();
  const most = actions.length - locked;
  const begin = clamp(defaultAlone, 0, most);
  const [alone, setAlone] = useState(begin);
  const [held, setHeld] = useState(false);
  const y = useMotionValue(begin * ROW);
  const goal = useRef(begin);
  useMotionValueEvent(y, "change", value => setAlone(clamp(Math.round(value / ROW), 0, most)));

  function settle(to: number) {
    const next = clamp(to, 0, most);
    if (next !== goal.current) onChange?.(actions.slice(0, next).map(action => action.name));
    goal.current = next;
    if (reduced) y.set(next * ROW);
    else animate(y, next * ROW, SPRING);
  }
  const pull = usePull<number>({
    start: () => {
      setHeld(true);
      y.stop();
      return y.get();
    },
    move: p => {
      const at = p.from + p.dy;
      const end = clamp(at, 0, most * ROW);
      y.set(end + (at - end) * 0.18);
    },
    end: () => {
      setHeld(false);
      settle(Math.round(y.get() / ROW));
    },
  });

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={cn("@container relative w-full font-sans text-dl-ink-primary select-none", className)}
        style={{ height: TOP + actions.length * ROW + GAP }}>
        <div className="flex h-5 items-center justify-between text-[15px] text-dl-ink-muted">
          <span>{aloneLabel}</span>
          <span className="tabular-nums">
            {alone} of {actions.length}
          </span>
        </div>
        <ul>
          {actions.map((action, i) => {
            const free = i < alone;
            const shut = i >= most;
            return (
              <motion.li
                key={action.name}
                className="absolute inset-x-0 top-0 flex items-center gap-3 text-[17px]"
                style={{ height: ROW }}
                initial={false}
                animate={{ y: TOP + i * ROW + (free ? 0 : GAP) }}
                transition={{ ...STEP, bounce: 0.28 }}>
                <span
                  aria-hidden="true"
                  className="grid size-6 shrink-0 place-items-center transition-[color] duration-200 [&>svg]:size-[21px]"
                  style={{ color: free ? (action.hue ?? hueAt(i)) : "var(--dl-ink-faint)" }}>
                  {action.icon}
                </span>
                <span className={cn("font-medium whitespace-nowrap transition-colors duration-200", !free && "text-dl-ink-muted")}>
                  {action.name}
                </span>
                {action.note && <span className="hidden min-w-0 truncate text-[15px] text-dl-ink-muted @md:block">{action.note}</span>}
                {shut && <Lock size={15} strokeWidth={2.4} role="img" aria-label="Always asks" className="ml-auto shrink-0 text-dl-ink-muted" />}
              </motion.li>
            );
          })}
        </ul>
        <motion.button
          type="button"
          role="slider"
          aria-label={asksLabel}
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={most}
          aria-valuenow={alone}
          aria-valuetext={alone ? `From ${actions[alone]?.name ?? "nothing"} on` : "Everything"}
          {...pull}
          onKeyDown={e => {
            const by = arrow(e);
            if (by) settle(goal.current + (e.key === "ArrowUp" || e.key === "ArrowDown" ? -by : by));
          }}
          className="dl-focus-ring absolute inset-x-0 flex cursor-ns-resize touch-none items-center rounded-full"
          style={{ y, top: TOP, height: GAP }}>
          <span className="h-[2.5px] flex-1 rounded-full bg-dl-inverse" />
          <motion.span
            initial={false}
            animate={{ scale: held ? 1.05 : 1 }}
            transition={SPRING}
            className="flex h-9 items-center gap-1.5 rounded-full bg-dl-inverse pr-2.5 pl-4 text-[15px] font-medium text-dl-ink-inverse">
            {asksLabel}
            <ChevronsUpDown size={16} strokeWidth={2.4} className="opacity-70" />
          </motion.span>
        </motion.button>
      </div>
    </MotionConfig>
  );
}
