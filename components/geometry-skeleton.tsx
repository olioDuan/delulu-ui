"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SkeletonRowStatus = "loading" | "ready" | "failed";

export interface SkeletonRow {
  id: string;
  name: string;
  role: string;
  status: SkeletonRowStatus;
}

export interface GeometrySkeletonProps {
  rows: SkeletonRow[];
  /** Called by the Retry button of a failed row. */
  onRetry?: (id: string) => void;
  /** A row that loads faster than this shows no skeleton at all. In ms. */
  delay?: number;
  /** Gap between the rows that settle together, top to bottom. In ms. */
  stagger?: number;
  "aria-label"?: string;
  className?: string;
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase()).join("");

type Show = "bar" | "text" | "none";

function Fill({ index, breathe }: { index: number; breathe: boolean }) {
  return (
    <motion.span
      aria-hidden="true"
      className="absolute inset-0 bg-dl-filler-strong"
      initial={false}
      animate={breathe ? { opacity: [1, 0.72, 1] } : { opacity: 1 }}
      transition={breathe ? { duration: 1.8, ease: "easeInOut", repeat: Infinity, delay: index * 0.14 } : { duration: 0 }}
    />
  );
}

function fade(visible: boolean, enter: number, exit: number, delay: number): CSSProperties {
  return {
    opacity: visible ? 1 : 0,
    transitionProperty: "opacity",
    transitionTimingFunction: visible ? "var(--dl-motion-enter-ease)" : "var(--dl-motion-exit-ease)",
    transitionDuration: `${visible ? enter : exit}ms`,
    transitionDelay: `${delay}ms`,
  };
}

function wipe(revealed: boolean, part: "text" | "bar"): CSSProperties {
  const edge = revealed ? 0 : 100;
  return {
    opacity: 1,
    clipPath: part === "text" ? `inset(0 ${edge}% 0 0)` : `inset(0 0 0 ${100 - edge}%)`,
    transitionProperty: revealed ? "clip-path" : "none",
    transitionTimingFunction: "var(--dl-motion-travel-ease)",
    transitionDuration: "var(--dl-motion-travel-duration)",
  };
}

function Cell({ show, wiping, settle, index, still, className, children }: {
  show: Show;
  wiping: boolean;
  settle: number;
  index: number;
  still: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const text = wiping ? wipe(show === "text", "text") : fade(show === "text", 240, 0, show === "text" ? settle : 0);
  const bar = !wiping ? fade(show === "bar", 240, 170, show === "bar" ? 0 : settle)
    : show === "text" ? wipe(true, "bar") : { ...fade(show === "bar", 240, 170, 0), clipPath: "inset(0 0 0 0%)" };
  return (
    <span className={cn("relative inline-block", className)}>
      <span className="block" data-text="" style={text}>{children}</span>
      <span aria-hidden="true" data-bar="" className="absolute inset-x-0 top-1 bottom-1 overflow-hidden rounded-full" style={bar}>
        <Fill index={index} breathe={!still && show === "bar"} />
      </span>
    </span>
  );
}

function Avatar({ name, show, settle, index, still }: {
  name: string;
  show: Show;
  settle: number;
  index: number;
  still: boolean;
}) {
  return (
    <span aria-hidden="true" className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-dl-subtle text-[12px] leading-4 font-medium text-dl-ink-muted">
      <span style={fade(show === "text", 240, 0, show === "text" ? settle : 0)}>{initials(name)}</span>
      <span data-bar="" className="absolute inset-0" style={fade(show === "bar", 240, 170, show === "bar" ? 0 : settle)}>
        <Fill index={index} breathe={!still && show === "bar"} />
      </span>
    </span>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 motion-safe:animate-spin" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Row({ row, index, delay, stagger, reduced, onRetry }: {
  row: SkeletonRow;
  index: number;
  delay: number;
  stagger: number;
  reduced: boolean;
  onRetry?: (id: string) => void;
}) {
  const pending = row.status === "loading";
  const failed = row.status === "failed";
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setLit(true), delay);
    return () => {
      window.clearTimeout(timer);
      setLit(false);
    };
  }, [pending, delay]);
  const [last, setLast] = useState(row.status);
  const [retried, setRetried] = useState(false);
  if (last !== row.status) {
    setRetried(last === "failed" ? pending : retried && last === "loading" && row.status === "ready");
    setLast(row.status);
  }
  const retrying = retried && pending;
  const wiping = retried && !reduced;
  const settle = reduced || retried ? 0 : index * stagger;
  const show: Show = failed ? "none" : pending ? (lit || retried ? "bar" : "none") : "text";

  return (
    <li className="flex h-[52px] items-center gap-3" data-status={row.status} data-retried={retried ? "" : undefined}>
      <Avatar name={row.name} show={show} settle={settle} index={index} still={reduced} />
      <span className="relative grid min-w-0 flex-1 justify-items-start">
        <Cell show={show} wiping={wiping} settle={settle} index={index} still={reduced} className="min-w-0 [grid-area:1/1] [&>span:first-child]:truncate">
          <span className="text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary">{row.name}</span>
        </Cell>
        <AnimatePresence initial={false}>
          {failed && (
            <motion.span key="failed" role="alert"
              className="truncate self-center text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-muted [grid-area:1/1]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
              exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}>
              Couldn’t load
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <span className="relative grid shrink-0 items-center justify-items-end">
        <Cell show={show} wiping={wiping} settle={settle} index={index} still={reduced} className="[grid-area:1/1]">
          <span className="text-[13px] leading-[18px] text-dl-ink-muted tabular-nums">{row.role}</span>
        </Cell>
        <AnimatePresence initial={false}>
          {(failed || retrying) && (
            <motion.button
              key="retry"
              type="button"
              aria-label={retrying ? "Retrying" : undefined}
              aria-disabled={retrying || undefined}
              onClick={() => { if (!retrying) onRetry?.(row.id); }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
              exit={{ opacity: 0, scale: reduced ? 1 : 0.92, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              className={cn("dl-focus-ring relative grid h-8 shrink-0 place-items-center rounded-[10px] bg-dl-subtle px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary [grid-area:1/1]",
                "transition-[background-color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press",
                retrying ? "cursor-default" : "hover:bg-dl-hover motion-safe:active:scale-[.97]")}
            >
              <span className="[grid-area:1/1]" style={fade(!retrying, 240, 170, 0)}>Retry</span>
              <span className="grid place-items-center [grid-area:1/1]" style={fade(retrying, 240, 170, 0)}>
                <Spinner />
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </span>
    </li>
  );
}

export function GeometrySkeleton({
  rows,
  onRetry,
  delay = 150,
  stagger = 45,
  "aria-label": ariaLabel = "Members",
  className,
}: GeometrySkeletonProps) {
  const reduced = useReducedMotion();
  const busy = rows.some(row => row.status === "loading");
  return (
    <ul
      aria-label={ariaLabel}
      aria-busy={busy}
      className={cn("m-0 flex w-[328px] max-w-full list-none flex-col rounded-[16px] bg-dl-canvas dark:bg-dl-surface px-[18px] py-2 shadow-dl-border-rest", className)}
    >
      {rows.map((row, index) => (
        <Row key={row.id} row={row} index={index} delay={delay} stagger={stagger} reduced={reduced} onRetry={onRetry} />
      ))}
    </ul>
  );
}
