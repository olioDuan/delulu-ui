"use client";

import { Check, ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

export type ReasoningStatus = "thinking" | "done" | "stopped";

export interface ReasoningStep {
  /** What the model did. Pass the running form ("Checking the rate limits") while it is the latest step. */
  label: string;
  /** How long the step took. Shown at the right once the trace is finished and opened. */
  seconds?: number;
}

export interface ReasoningTraceBlockProps {
  status: ReasoningStatus;
  steps: readonly ReasoningStep[];
  /**
   * Seconds spent thinking. When omitted, the block counts from when it saw `thinking`,
   * or, for a trace that was already finished, adds up the steps.
   */
  duration?: number;
  className?: string;
}

const WINDOW = 3;
const PITCH = 30;
const DONE_OPACITY = 0.46;
const STRIKE_START = 0.36;
const STRIKE_STAGGER = 0.09;
const FOLD_HOLD = 420;
export const foldDelay = (count: number) =>
  Math.round((STRIKE_START + Math.max(0, count - 1) * STRIKE_STAGGER + T_TRAVEL) * 1000) + FOLD_HOLD;

const enter = { duration: T_ENTER, ease: EASE_ENTER };
const exit = { duration: T_EXIT, ease: EASE_EXIT };

function Spinner({ reduced }: { reduced: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4", !reduced && "animate-spin motion-reduce:animate-none [animation-duration:900ms]")} aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={1.5} />
      <path d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
      <rect x="3.25" y="3.25" width="9.5" height="9.5" rx="2.25" fill="none" stroke="currentColor" strokeWidth={1.5} />
    </svg>
  );
}

function StatusIcon({ status, reduced }: { status: ReasoningStatus; reduced: boolean }) {
  return (
    <span className="relative size-4 shrink-0" aria-hidden>
      <AnimatePresence initial={false}>
        <motion.span key={status} className={cn("absolute inset-0 grid place-items-center", status === "thinking" ? "text-dl-ink-primary" : "text-dl-ink-secondary")}
          initial={{ opacity: 0, scale: reduced ? 1 : 0.6 }} animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: reduced ? 1 : 0.6, transition: exit }} transition={enter}>
          {status === "thinking" ? <Spinner reduced={reduced} /> : status === "done" ? <Check size={16} strokeWidth={1.75} /> : <StopIcon />}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Tick({ drawn, reduced }: { drawn: boolean; reduced: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className="size-3 shrink-0 text-dl-ink-secondary" fill="none" aria-hidden data-tick="">
      <motion.path d="M2.5 6.4 4.9 8.75 9.5 3.5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
        initial={drawn ? false : { pathLength: reduced ? 1 : 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ pathLength: { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER, delay: 0.06 }, opacity: { duration: T_PRESS } }} />
    </svg>
  );
}

const words: Record<ReasoningStatus, string> = { thinking: "Thinking", done: "Thought for", stopped: "Stopped after" };

export function ReasoningTraceBlock({ status, steps, duration, className }: ReasoningTraceBlockProps) {
  const reduced = useReducedMotion();
  const id = useId();
  const [open, setOpen] = useState(status === "thinking");
  const [pinned, setPinned] = useState(false);
  const [seen, setSeen] = useState(status);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [initialSteps, setInitialSteps] = useState(steps.length);
  const [initialDone, setInitialDone] = useState(status !== "thinking");

  if (seen !== status) {
    setSeen(status);
    if (status === "thinking") {
      setElapsed(0);
      setPinned(false);
      setOpen(true);
      setInitialSteps(0);
      setInitialDone(false);
    }
  }

  useEffect(() => {
    if (status !== "thinking") return;
    const start = Date.now();
    const update = () => setElapsed((Date.now() - start) / 1000);
    const timer = setInterval(update, 200);
    return () => {
      clearInterval(timer);
      update();
    };
  }, [status]);

  useEffect(() => {
    if (status === "thinking" || pinned || !open) return;
    const timer = setTimeout(() => setOpen(false), status === "done" && !initialDone ? foldDelay(steps.length) : FOLD_HOLD);
    return () => clearTimeout(timer);
  }, [status, pinned, open, initialDone, steps.length]);

  const thinking = status === "thinking";
  const total = steps.reduce((sum, step) => sum + (step.seconds ?? 0), 0);
  const measured = elapsed ?? (thinking ? 0 : total);
  const seconds = duration ?? (thinking ? Math.floor(measured) : Math.max(1, Math.round(measured)));
  const time = thinking && seconds < 1 ? "" : `${seconds}s`;
  const announcement = thinking ? "Thinking" : `${words[status]} ${seconds} seconds`;
  const hidden = thinking ? Math.max(0, steps.length - WINDOW) : 0;

  return (
    <div className={cn("flex w-full min-w-0 flex-col items-start", className)}>
      <button type="button" aria-expanded={open} aria-controls={id}
        onClick={() => {
          setOpen(!open);
          setPinned(true);
        }}
        className="dl-focus-ring group inline-flex h-6 cursor-pointer items-center gap-[9px] rounded-[8px] text-[14px] leading-5 tracking-[-0.08px] tabular-nums pointer-coarse:min-h-11">
        <StatusIcon status={status} reduced={reduced} />
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={thinking ? "thinking" : "finished"} className="flex items-center gap-1.5 whitespace-nowrap"
            initial={{ opacity: 0, y: reduced ? 0 : 3 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: exit }} transition={enter}>
            <span className={cn("font-medium", thinking ? "text-dl-ink-primary" : "text-dl-ink-secondary group-hover:text-dl-ink-primary")}>{words[status]}</span>
            {time && <span className={thinking ? "text-dl-ink-muted" : "font-medium text-dl-ink-secondary group-hover:text-dl-ink-primary"}>{time}</span>}
          </motion.span>
        </AnimatePresence>
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden
          className={cn("shrink-0 text-dl-ink-muted transition-[rotate,opacity] duration-dl-press ease-dl-press motion-reduce:transition-opacity",
            open && "rotate-180", thinking && "opacity-0")} />
      </button>
      <span className="sr-only" aria-live="polite">{announcement}</span>
      <div id={id} aria-hidden={!open} inert={!open}
        className={cn("grid w-full transition-[grid-template-rows] motion-reduce:transition-none duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className={cn("min-h-0 overflow-hidden transition-opacity motion-reduce:duration-dl-exit",
          open ? "opacity-100 duration-dl-travel ease-dl-travel" : "opacity-0 duration-dl-exit ease-dl-exit")}>
          <div className="pt-3 pl-[25px]">
            <div className="overflow-hidden" style={thinking ? { maxHeight: WINDOW * PITCH - 8 } : undefined}>
              <ol className="flex flex-col gap-2 transition-transform motion-reduce:transition-none duration-dl-travel ease-dl-travel motion-reduce:duration-0"
                style={{ transform: hidden ? `translateY(${-hidden * PITCH}px)` : undefined }}>
                {steps.map((step, i) => {
                  const age = steps.length - 1 - i;
                  const finished = !thinking || age > 0;
                  const struck = status === "done";
                  return (
                    <li key={i} data-finished={finished ? "" : undefined}
                      className="transition-opacity duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit"
                      style={{ opacity: thinking && age >= WINDOW ? 0 : 1 }}>
                      <motion.div className="flex h-[22px] items-center gap-2"
                        initial={i < initialSteps ? false : { opacity: 0, y: reduced ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} transition={enter}>
                        <span className="relative min-w-0 truncate text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-primary transition-opacity duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit"
                          style={{ opacity: finished ? DONE_OPACITY : 1 }}>
                          {step.label}
                          <motion.span aria-hidden data-strike="" className="pointer-events-none absolute inset-x-0 top-1/2 h-px origin-left bg-current"
                            initial={initialDone ? false : { scaleX: reduced ? 1 : 0, opacity: reduced ? 0 : 1 }}
                            animate={struck ? { scaleX: 1, opacity: 1 } : { scaleX: reduced ? 1 : 0, opacity: reduced ? 0 : 1 }}
                            transition={struck
                              ? { duration: reduced ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL, delay: reduced ? STRIKE_START : STRIKE_START + i * STRIKE_STAGGER }
                              : { duration: 0 }} />
                        </span>
                        {finished && <Tick drawn={i < (initialDone ? initialSteps : initialSteps - 1)} reduced={reduced} />}
                        <span className="flex-1" />
                        {step.seconds !== undefined && (
                          <span className={cn("shrink-0 text-dl-ui-small text-dl-ink-faint transition-opacity duration-dl-travel ease-dl-travel",
                            thinking ? "opacity-0" : "opacity-100")} aria-hidden={thinking}>
                            {step.seconds.toFixed(1)}s
                          </span>
                        )}
                      </motion.div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
