"use client";

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useId } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, easeMicro, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TrayDropProps {
  /** Fraction downloaded, from 0 to 1 inclusive. */
  progress: "idle" | "unknown" | number;
  onStart: () => void;
  onCancel: () => void;
}

const tray = "M14 40 L14 47 Q14 52 19 52 L28 52 L45 52 Q50 52 50 47 L50 40";
const check = "M18 33 L21 36 Q23 38 25 40 L28 43 L39.7 30 Q41.5 28 43.3 26 L46 23";

export function TrayDrop({ progress, onStart, onCancel }: TrayDropProps) {
  const reduced = useReducedMotion();
  const opening = useId();
  const idle = progress === "idle";
  const unknown = progress === "unknown";
  const done = typeof progress === "number" && progress >= 1;
  const active = !idle && !done;
  const fraction = idle ? 0 : unknown ? 0.28 : Math.min(1, Math.max(0, progress));
  const arc = useMotionValue(fraction);
  const turn = useMotionValue(0);
  const arrow = useMotionValue(0);
  const sink = useMotionValue(0);
  const ink = useTransform(arrow, [0, 14, 32], [1, 0.5, 0.35]);
  const arcOpacity = useTransform(arc, [0, 0.005], [0, 1]);

  useEffect(() => {
    arc.stop();
    if (reduced) arc.set(fraction);
    else animate(arc, fraction, { duration: idle ? T_ENTER : T_PRESS, ease: idle ? EASE_TRAVEL : "linear" });
    return () => arc.stop();
  }, [arc, fraction, idle, reduced]);

  useEffect(() => {
    turn.stop();
    if (unknown && !reduced) {
      animate(turn, turn.get() + 360, { duration: 1, ease: "linear", repeat: Infinity });
    } else if (reduced) turn.set(0);
    else if (!idle) animate(turn, Math.round(turn.get() / 360) * 360, { duration: T_TRAVEL });
    return () => turn.stop();
  }, [turn, unknown, idle, reduced]);

  useEffect(() => {
    if (reduced) {
      arrow.set(0);
      sink.set(0);
      return;
    }
    function drop() {
      if (arrow.get() >= 45) arrow.set(-48);
      animate(arrow, [arrow.get(), -6, 48], {
        duration: T_PRESS + T_ENTER, times: [0, T_PRESS / (T_PRESS + T_ENTER), 1],
        ease: [EASE_PRESS, EASE_EXIT],
      });
      animate(sink, [sink.get(), 4, 0], {
        delay: T_PRESS + 0.13, duration: T_MICRO, times: [0, 0.2, 1], ease: [EASE_ENTER, easeMicro],
      });
    }
    if (active) drop();
    else {
      if (!done) animate(arrow, 0, { duration: T_EXIT, ease: EASE_ENTER });
      animate(sink, 0, { duration: T_EXIT });
    }
    const timer = active ? window.setInterval(drop, 1050) : undefined;
    return () => {
      window.clearInterval(timer);
      arrow.stop();
      sink.stop();
    };
  }, [active, done, reduced, arrow, sink]);

  const delay = done && !reduced ? T_PRESS : 0;
  const finish = { delay, duration: reduced || !done ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL };
  const label = active ? "Cancel download" : done ? "Download again" : "Download";
  return (
    <span className="relative inline-flex">
      <motion.button
        type="button"
        aria-label={label}
        onClick={active ? onCancel : onStart}
        onKeyDown={event => {
          if (event.key === "Escape" && active) {
            event.stopPropagation();
            onCancel();
          }
        }}
        whileTap={reduced ? undefined : { scale: 0.97 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}
        className="dl-focus-ring-offset relative grid size-28 cursor-pointer place-items-center rounded-full text-dl-ink-primary"
      >
        <motion.svg aria-hidden="true" viewBox="0 0 132 132" fill="none" strokeWidth="5"
          className="pointer-events-none absolute -inset-2.5 size-[132px]"
          initial={false} animate={{ opacity: active ? 1 : 0, scale: reduced || active ? 1 : 0.8 }}
          transition={{ delay: idle && !reduced ? T_ENTER : delay, duration: reduced || idle ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
          <circle cx="66" cy="66" r="63" stroke="var(--dl-border-hairline)" />
          <g transform="rotate(-90 66 66)">
            <motion.circle cx="66" cy="66" r="63" stroke="currentColor" strokeLinecap="round"
              style={{ pathLength: arc, opacity: arcOpacity, rotate: turn }} />
          </g>
        </motion.svg>
        <span aria-hidden="true" className="absolute inset-0 rounded-full bg-dl-inverse shadow-[0_14px_28px_#00000038]" />
        <motion.span aria-hidden="true" className="absolute inset-0 rounded-full bg-dl-success"
          initial={false} animate={{ opacity: done ? 1 : 0 }} transition={finish} />
        <svg aria-hidden="true" viewBox="0 0 64 64" className="relative size-16 text-dl-ink-inverse"
          fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <defs><clipPath id={opening}><rect width="64" height="51" /></clipPath></defs>
          <motion.g clipPath={`url(#${opening})`} initial={false}
            animate={{ opacity: done || (reduced && active) ? 0 : 1 }} transition={{ duration: T_PRESS }}>
            <motion.path d="M32 12 V38 M22 28 L32 38 L42 28" style={{ y: arrow, opacity: ink }} />
          </motion.g>
          <motion.path stroke={done ? "white" : "currentColor"} initial={false} style={{ y: sink }}
            animate={{ d: done ? check : tray, strokeWidth: done ? 5 : 4 }}
            transition={{ ...finish, duration: reduced ? 0 : finish.duration }} />
        </svg>
      </motion.button>
      <span className="sr-only" role="status">{done ? "Download complete" : active ? "Downloading" : ""}</span>
      {active && <span className="sr-only" role="progressbar" aria-label="Download progress"
        aria-valuenow={unknown ? undefined : Math.round(fraction * 100)} />}
    </span>
  );
}
