"use client";

import { type Easing, AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { EASE_ENTER, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ActionStateButtonProps {
  onAction: (signal: AbortSignal) => Promise<void>;
  /** Real progress, 0 to 1. Left out, the edge slows down before the end and waits. */
  progress?: number;
  labels?: Partial<Record<"idle" | "pending" | "failed" | "done", string>>;
  /** Leave Live in place indefinitely when omitted. */
  resetAfter?: number;
}

const LABELS = { idle: "Publish", pending: "Publishing", failed: "Try again", done: "Live" };
const LABEL_FOR = {
  draft: "idle", running: "pending", failed: "failed", finishing: "pending", live: "done", cancelled: "idle",
} as const;
type Phase = keyof typeof LABEL_FOR;

function Label({ text, done, reduced }: { text: string; done: boolean; reduced: boolean }) {
  return (
    <AnimatePresence initial={false}>
      <motion.span key={text} className="absolute inset-0 flex items-center justify-center gap-3"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: T_PRESS } }}
        transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
        {done && (
          <svg width="18" height="16" viewBox="0 0 18 16" fill="none">
            <motion.path d="M1 8.5 6.5 14 17 2" stroke="currentColor" strokeWidth="2.4"
              strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: reduced ? 1 : 0 }}
              animate={{ pathLength: 1 }} transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }} />
          </svg>
        )}
        {text}
      </motion.span>
    </AnimatePresence>
  );
}

export function ActionStateButton({ onAction, progress, labels, resetAfter }: ActionStateButtonProps) {
  const [phase, setPhase] = useState<Phase>("draft");
  const request = useRef<AbortController | null>(null);
  const reduced = useReducedMotion();
  const edge = useMotionValue(0);
  const clipPath = useTransform(edge, value => `inset(0 ${100 - value * 100}% 0 0)`);
  const measured = phase === "running" ? progress : undefined;

  useLayoutEffect(() => () => request.current?.abort(), []);

  useLayoutEffect(() => {
    edge.stop();
    if (phase === "failed" || phase === "live") return;
    const current = edge.get();
    let target = 0;
    let duration = T_TRAVEL;
    let ease: Easing = EASE_TRAVEL;
    if (phase === "finishing") {
      target = 1;
      duration = T_ENTER;
    } else if (measured !== undefined) {
      target = Math.min(1, Math.max(0, measured));
      duration = T_PRESS;
      ease = EASE_PRESS;
    } else if (phase === "running") {
      target = Math.max(current, reduced ? 0.56 : 0.9);
      duration = 5;
      ease = t => 1 - (1 - t) ** 4;
    }
    const animation = animate(edge, target, {
      duration: reduced || target === current ? 0 : duration,
      ease,
      onComplete: () => { if (phase === "finishing") setPhase("live"); },
    });
    return () => animation.stop();
  }, [edge, phase, measured, reduced]);

  useLayoutEffect(() => {
    if (phase !== "live" || resetAfter === undefined) return;
    const timer = setTimeout(() => setPhase("draft"), resetAfter);
    return () => clearTimeout(timer);
  }, [phase, resetAfter]);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setPhase("cancelled");
  }

  async function activate() {
    if (request.current) return cancel();
    if (phase === "live" || phase === "finishing") return;
    const controller = new AbortController();
    request.current = controller;
    setPhase("running");
    try {
      await onAction(controller.signal);
      if (!controller.signal.aborted) setPhase("finishing");
    } catch {
      if (!controller.signal.aborted) {
        edge.stop();
        setPhase("failed");
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  const texts = { ...LABELS, ...labels };
  const text = texts[LABEL_FOR[phase]];
  const locked = phase === "live" || phase === "finishing";
  return (
    <>
      <motion.button type="button" data-state={phase}
        aria-label={phase === "running" ? `${text}, press to cancel` : text}
        aria-disabled={locked || undefined} onClick={activate}
        onKeyDown={event => {
          if (event.key === "Escape" && request.current) {
            event.stopPropagation();
            cancel();
          }
        }}
        className="dl-focus-ring-offset relative h-[62px] w-[220px] shrink-0 cursor-pointer touch-manipulation overflow-hidden rounded-full bg-white font-sans text-[20px] leading-6 font-semibold tracking-[-0.2px] text-[#09090b] select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] shadow-[0_10px_20px_rgba(0,0,0,0.14)] aria-disabled:cursor-default dark:ring-1 dark:ring-white/25"
        whileTap={reduced || locked ? undefined : { scale: 0.97 }}
        animate={{ x: phase === "live" && !reduced ? [0, 4, 0] : 0 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS, x: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_ENTER } }}>
        <span aria-hidden className="pointer-events-none absolute inset-0">
          <Label text={text} done={phase === "live"} reduced={reduced} />
          <motion.span className="absolute inset-0 bg-[#09090b] text-white" style={{ clipPath }}>
            <motion.span className="absolute inset-0 bg-[#dc2626]" initial={false}
              animate={{ opacity: phase === "failed" ? 1 : 0 }} transition={{ duration: T_PRESS }} />
            <Label text={text} done={phase === "live"} reduced={reduced} />
          </motion.span>
        </span>
      </motion.button>
      <span role="status" className="sr-only">
        {phase === "cancelled" ? `${texts.pending} cancelled` : phase === "failed" ? `${texts.pending} failed. ${text}` : phase === "draft" ? "" : text}
      </span>
    </>
  );
}
