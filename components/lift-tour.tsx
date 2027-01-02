"use client";

import { motion, MotionConfig, useAnimationControls } from "motion/react";
import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { cn } from "@/lib/cn";
import { clamp, useLoop } from "@/lib/kit";

export interface TourStep {
  /** The `data-tour` name of the part it is about. */
  target: string;
  /** What to do there, in a few words. */
  label: string;
  /** What counts as having used it. Typing for a field, pressing for the rest. */
  on?: "click" | "input";
}

export interface LiftTourProps {
  steps: readonly TourStep[];
  /** The app. Its parts are found by their `data-tour` name. */
  children: ReactNode;
  startLabel?: string;
  /** When it ends, and whether every step was seen. */
  onEnd?: (finished: boolean) => void;
  className?: string;
}

interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

const PILL = 44;
const EDGE = 5;
const MOVE = { type: "spring", visualDuration: 0.46, bounce: 0.2, velocity: 0 } as const;

export function LiftTour({ steps, children, startLabel = "Take the tour", onEnd, className }: LiftTourProps) {
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nudge = useAnimationControls();
  const [step, setStep] = useState(-1);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0, pill: 0 });
  const on = step >= 0;
  const last = step === steps.length - 1;
  useEffect(() => () => clearTimeout(timer.current), []);

  const find = () => root.current?.querySelector<HTMLElement>(`[data-tour="${steps[step]?.target}"]`) ?? null;
  useLoop(() => {
    const part = find();
    if (!part || !root.current) return;
    const outer = root.current.getBoundingClientRect();
    const scale = outer.width / root.current.offsetWidth || 1;
    const box = part.getBoundingClientRect();
    const next = {
      x: Math.round((box.left - outer.left) / scale),
      y: Math.round((box.top - outer.top) / scale),
      width: Math.round(box.width / scale),
      height: Math.round(box.height / scale),
      radius: Math.min(parseFloat(getComputedStyle(part).borderRadius) || 0, box.height / scale / 2),
    };
    if (!spot || (Object.keys(next) as (keyof Spot)[]).some(key => next[key] !== spot[key])) setSpot(next);
    const { offsetWidth: width, offsetHeight: height } = root.current;
    const wide = pill.current?.offsetWidth ?? 0;
    if (width !== room.width || height !== room.height || wide !== room.pill) setRoom({ width, height, pill: wide });
  }, on);

  function go(to: number) {
    clearTimeout(timer.current);
    if (to < steps.length) return setStep(to);
    setStep(-1);
    onEnd?.(true);
  }
  function skip() {
    clearTimeout(timer.current);
    setStep(-1);
    onEnd?.(false);
  }
  function used(event: SyntheticEvent, kind: "click" | "input") {
    if (!on || (steps[step].on ?? "click") !== kind || !find()?.contains(event.target as Node)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go(step + 1), kind === "input" ? 900 : 600);
  }
  function guard(event: SyntheticEvent) {
    if (!on || find()?.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "click") nudge.start({ x: [0, -7, 6, -3, 0], transition: { duration: 0.35 } });
  }

  const under = spot ? spot.y + spot.height + EDGE + 11 : 0;
  const above = !!spot && under + PILL > room.height - PILL - 8;
  const middle = spot ? spot.x + spot.width / 2 : 0;
  const centre = clamp(middle, room.pill / 2, Math.max(room.pill / 2, room.width - room.pill / 2));
  const place = on && spot ? { x: centre - room.width / 2, y: (above ? spot.y - EDGE - 11 - PILL : under) - (room.height - PILL) } : { x: 0, y: 0 };

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        className={cn("relative w-full pb-[60px] font-sans text-dl-ink-primary", className)}
        onKeyDown={e => {
          if (e.key !== "Escape" || !on) return;
          e.preventDefault();
          skip();
        }}>
        <div onMouseDownCapture={guard} onClickCapture={guard} onClick={e => used(e, "click")} onInput={e => used(e, "input")}>
          {children}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute -inset-2 bottom-[52px] overflow-hidden rounded-[28px]">
          {spot && (
            <motion.div
              className="absolute top-2 left-2"
              style={{ boxShadow: "0 0 0 2000px color-mix(in srgb, var(--dl-bg-subtle) 80%, transparent)" }}
              initial={false}
              animate={{
                x: spot.x - EDGE,
                y: spot.y - EDGE,
                width: spot.width + EDGE * 2,
                height: spot.height + EDGE * 2,
                borderRadius: spot.radius + EDGE,
                opacity: on ? 1 : 0,
              }}
              transition={{ ...MOVE, opacity: { duration: 0.25 } }}
            />
          )}
        </div>
        <motion.div className="absolute bottom-0 left-1/2 z-10 h-11 w-0" initial={false} animate={place} transition={MOVE}>
          <motion.div animate={nudge}>
            <div
              ref={pill}
              className="relative flex h-11 w-max -translate-x-1/2 items-center rounded-full bg-dl-inverse text-[15px] font-medium whitespace-nowrap text-dl-ink-inverse">
              <motion.span
                aria-hidden="true"
                className="absolute size-3 rounded-[3px] bg-dl-inverse"
                style={{ left: room.pill / 2 - 6, [above ? "bottom" : "top"]: -4, rotate: 45 }}
                initial={false}
                animate={{ scale: on ? 1 : 0, x: clamp(middle - centre, 22 - room.pill / 2, room.pill / 2 - 22) || 0 }}
                transition={MOVE}
              />
              {on ? (
                <>
                  <motion.span
                    key={step}
                    role="status"
                    className="relative pl-4"
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.24 }}>
                    {steps[step].label}
                  </motion.span>
                  <span className="relative ml-3 text-[13px] tabular-nums opacity-60">
                    {step + 1}/{steps.length}
                  </span>
                  <button
                    type="button"
                    aria-label={last ? "Finish" : "Next"}
                    onClick={() => go(step + 1)}
                    className="relative mr-1.5 ml-2 grid size-8 place-items-center rounded-full bg-dl-ink-inverse/18 transition-[background-color,transform] outline-none motion-reduce:transition-none hover:bg-dl-ink-inverse/28 focus-visible:ring-2 focus-visible:ring-current active:scale-90">
                    {last ? <Check size={16} strokeWidth={2.6} /> : <ArrowRight size={16} strokeWidth={2.4} />}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className="h-full rounded-full px-5 outline-none transition-transform motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-dl-ink-primary focus-visible:ring-offset-2 focus-visible:ring-offset-dl-subtle active:scale-95">
                  {startLabel}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
        {on && (
          <motion.button
            type="button"
            onClick={skip}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.25 }}
            className="dl-focus-ring absolute bottom-0 left-1/2 h-11 -translate-x-1/2 rounded-full px-5 text-[15px] font-medium text-dl-ink-muted transition-colors hover:text-dl-ink-primary">
            Skip
          </motion.button>
        )}
      </div>
    </MotionConfig>
  );
}
