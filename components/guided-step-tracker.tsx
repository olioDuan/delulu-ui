"use client";

import { Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TrackerStep {
  id: string;
  label: string;
}

export type TrackerState = "working" | "error" | "complete";

export interface GuidedStepTrackerProps {
  steps: TrackerStep[];
  /** Index of the current step. Steps before it are done. */
  current: number;
  state?: TrackerState;
  /** One line under the steps, such as "Looking for the TXT record". */
  message?: ReactNode;
  /** Shown under the message, such as a Check again button for an error. */
  action?: ReactNode;
  /** Makes finished steps buttons that jump back to them. */
  onStepSelect?: (index: number) => void;
  className?: string;
}

function Spinner({ reduced }: { reduced: boolean }) {
  return (
    <motion.svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" className="shrink-0"
      animate={reduced ? { opacity: [1, 0.4, 1] } : { rotate: 360 }}
      transition={{ repeat: Infinity, duration: reduced ? 1.6 : 0.9, ease: reduced ? "easeInOut" : "linear" }}>
      <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.75" opacity="0.2" />
      <path d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </motion.svg>
  );
}

function Bang() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M8 3.5v5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="8" cy="12.25" r="1.15" fill="currentColor" />
    </svg>
  );
}

const SPOKEN: Record<string, string> = { done: "done", working: "in progress", error: "needs a fix", complete: "done", pending: "not started" };

export function GuidedStepTracker({
  steps, current, state = "working", message, action, onStepSelect, className,
}: GuidedStepTrackerProps) {
  const reduced = useReducedMotion();
  const [peek, setPeek] = useState<number | null>(null);
  const layout = reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };

  function onKeyDown(event: KeyboardEvent<HTMLOListElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-step-node][role="button"]')];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, at + (event.key === "ArrowRight" ? 1 : -1)))].focus();
  }

  return (
    <div data-step-tracker="" className={cn("flex w-full flex-col items-center gap-[18px] text-dl-ink-primary", className)}>
      <ol aria-label="Progress" onKeyDown={onKeyDown} className="flex h-[34px] w-full items-center gap-2">
        {steps.map((step, i) => {
          const phase = i < current ? "done" : i > current ? "pending" : state;
          const open = phase === "working" || phase === "error" || phase === "complete";
          const selectable = phase === "done" && !!onStepSelect;
          const node = (
            <motion.span
              layout
              whileTap={selectable && !reduced ? { scale: 0.94 } : undefined}
              transition={{ layout, scale: { duration: T_PRESS, ease: EASE_PRESS } }}
              style={{ borderRadius: 17 }}
              {...(selectable ? {
                role: "button",
                tabIndex: 0,
                onClick: () => onStepSelect(i),
                onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onStepSelect(i);
                },
              } : {})}
              data-step-node={phase}
              aria-current={i === current && state !== "complete" ? "step" : undefined}
              aria-label={`${step.label}, ${phase === "pending" ? `step ${i + 1} of ${steps.length}` : SPOKEN[phase]}`}
              onPointerEnter={(event: React.PointerEvent) => event.pointerType === "mouse" && phase === "done" && setPeek(i)}
              onPointerLeave={() => setPeek(p => (p === i ? null : p))}
              onFocus={() => phase === "done" && setPeek(i)}
              onBlur={() => setPeek(p => (p === i ? null : p))}
              className={cn(
                "dl-focus-ring relative flex h-[34px] shrink-0 items-center justify-center gap-2 rounded-[17px]",
                open ? "pr-[15px] pl-[11px]" : "w-[34px]",
                phase === "done" && "bg-dl-inverse text-dl-ink-inverse",
                phase === "working" && "bg-dl-canvas shadow-dl-border-rest",
                phase === "error" && "bg-dl-danger text-white",
                phase === "complete" && "bg-dl-success text-white",
                phase === "pending" && "bg-[rgb(var(--dl-shadow-ink)/0.07)] text-dl-ink-muted",
                selectable && "cursor-pointer",
              )}
            >
              <motion.span layout="position" transition={{ layout }} aria-hidden="true" className="flex items-center gap-2">
                {phase === "done" && <Check size={16} strokeWidth={2.5} />}
                {phase === "working" && <Spinner reduced={reduced} />}
                {phase === "error" && <Bang />}
                {phase === "complete" && <Check size={16} strokeWidth={2.5} />}
                {phase === "pending" && <span className="text-[13px] leading-[18px] font-medium tabular-nums">{i + 1}</span>}
                {open && (
                  <motion.span key={`${step.id}-${phase}`} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }}
                    transition={{ duration: T_ENTER, ease: EASE_ENTER, delay: reduced ? 0 : 0.08 }}
                    className="text-[14px] leading-5 font-medium tracking-[-0.08px] whitespace-nowrap">
                    {step.label}
                  </motion.span>
                )}
              </motion.span>
              <AnimatePresence>
                {peek === i && phase === "done" && (
                  <motion.span
                    role="tooltip"
                    initial={{ opacity: 0, y: reduced ? 0 : 3 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
                    exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
                    className={cn(
                      "pointer-events-none absolute bottom-[calc(100%+6px)] flex h-[30px] items-center rounded-[10px] bg-dl-tooltip px-[11px] text-[13px] leading-[18px] font-medium whitespace-nowrap text-dl-ink-tooltip",
                      i === 0 ? "left-0" : i === steps.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    {step.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.span>
          );
          return (
            <li key={step.id} className="contents">
              {i > 0 && (
                <motion.span layout transition={{ layout }} aria-hidden="true"
                  className="relative h-0.5 min-w-2 flex-1 overflow-hidden rounded-[1px] bg-dl-hairline-strong">
                  <span className="absolute inset-0 origin-left bg-dl-ink-primary"
                    style={{
                      transform: `scaleX(${i <= current ? 1 : 0})`,
                      transition: reduced ? "none" : "transform var(--dl-motion-travel)",
                    }} />
                </motion.span>
              )}
              {node}
            </li>
          );
        })}
      </ol>
      <div aria-live="polite" className="grid w-full justify-items-center">
        <AnimatePresence initial={false}>
          <motion.div
            key={`${current}-${state}`}
            initial={{ opacity: 0, y: reduced ? 0 : 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
            exit={{ opacity: 0, y: reduced ? 0 : -2, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
            className="flex flex-col items-center gap-3 [grid-area:1/1]"
          >
            {message && (
              <p className={cn("text-center text-[14px] leading-5 tracking-[-0.08px]",
                state === "error" ? "text-dl-ink-secondary" : state === "complete" ? "text-dl-ink-primary" : "text-dl-ink-muted")}>
                {message}
              </p>
            )}
            {action}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
