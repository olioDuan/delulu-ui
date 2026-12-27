"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { Archive, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { SPRING, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";

export type ToastStatus = "success" | "error" | "loading" | "neutral";

export interface ToastAction {
  label: string;
  onClick?: () => void;
}

export interface Toast {
  id: string;
  title: string;
  status?: ToastStatus;
  action?: ToastAction;
  /**
   * Auto dismiss after this many ms. The action button shows the time left, and the
   * countdown freezes while the stack is hovered or holds focus, or while the toast is behind.
   */
  duration?: number;
}

export interface KineticToastStackProps {
  /** Oldest first. The last toast is the front one. */
  toasts: Toast[];
  /** Called when a toast is swiped away or its countdown ends. Remove the toast in your state. */
  onDismiss?: (id: string) => void;
  /** Cards drawn at once. Older toasts wait behind them. */
  maxVisible?: number;
  /** Keep every card fanned out as a list, without hover. The countdown stays frozen. */
  fanned?: boolean;
  "aria-label"?: string;
  className?: string;
}

const CARD = 54;
const GAP = 8;
const PEEK = 9;
const SCALE_STEP = 0.07;
const AWAY = 120;
const THROW = 500;
const GONE = 420;

function useCountdown(duration: number | undefined, running: boolean, onDone: () => void) {
  const fill = useRef<HTMLSpanElement>(null);
  const left = useRef(duration ?? 0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    left.current = duration ?? 0;
    if (fill.current) fill.current.style.transform = "scaleX(1)";
  }, [duration]);
  useEffect(() => {
    if (!duration || !running) return;
    const start = performance.now();
    const from = left.current / duration;
    const node = fill.current;
    const timer = window.setTimeout(() => done.current(), left.current);
    const animation = node?.animate?.(
      [{ transform: `scaleX(${from})` }, { transform: "scaleX(0)" }],
      { duration: left.current, easing: "linear", fill: "forwards" },
    );
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (performance.now() - start));
      animation?.cancel();
      if (node) node.style.transform = `scaleX(${left.current / duration})`;
    };
  }, [running, duration]);
  return fill;
}

function Spinner() {
  return (
    <svg viewBox="0 0 18 18" className="size-[18px] text-dl-ink-primary motion-safe:animate-spin" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="7" stroke="currentColor" strokeOpacity="0.16" strokeWidth="2" />
      <path d="M9 2a7 7 0 0 1 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StatusIcon({ status, reduced }: { status: ToastStatus; reduced: boolean }) {
  let icon: ReactNode;
  if (status === "loading") icon = <Spinner />;
  else if (status === "error") {
    icon = (
      <span className="grid size-5 place-items-center rounded-full bg-dl-danger text-white">
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 2.5v4" />
          <path d="M6 9.2h.01" />
        </svg>
      </span>
    );
  } else if (status === "neutral") {
    icon = (
      <span className="grid size-5 place-items-center rounded-full bg-dl-subtle text-dl-ink-primary">
        <Archive className="size-3" strokeWidth={2.25} />
      </span>
    );
  } else {
    icon = (
      <span className="grid size-5 place-items-center rounded-full bg-dl-success text-white">
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="relative grid size-5 shrink-0 place-items-center">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={status}
          className="grid place-items-center"
          initial={{ opacity: 0, scale: reduced ? 1 : 0.5 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_MICRO, ease: reduced ? EASE_ENTER : easeMicro } }}
          exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
        >
          {icon}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Card({ toast, depth, index, count, expanded, height, reduced, replacing, onDismiss }: {
  toast: Toast;
  depth: number;
  index: number;
  count: number;
  expanded: boolean;
  height: number;
  reduced: boolean;
  replacing: boolean;
  onDismiss?: (id: string) => void;
}) {
  const status = toast.status ?? "success";
  const front = depth === 0;
  const hidden = !front && !expanded;
  const fan = count * CARD + (count - 1) * GAP;
  const collapsed = CARD + PEEK * (count - 1);
  const y = expanded ? (height - fan) / 2 + index * (CARD + GAP) : (height - collapsed) / 2 + PEEK * depth;
  const scale = expanded ? 1 : 1 - SCALE_STEP * depth;
  const move = reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };
  const [settling, setSettling] = useState(replacing);
  const fill = useCountdown(toast.duration, front && !expanded && status !== "loading", () => onDismiss?.(toast.id));

  const x = useMotionValue(0);
  const ink = useTransform(x, [-GONE, -AWAY, 0, AWAY, GONE], [0, 0.85, 1, 0.85, 0]);
  const leaving = useRef(false);
  function leave(side: number, velocity = 0) {
    if (leaving.current) return;
    leaving.current = true;
    if (reduced) return onDismiss?.(toast.id);
    animate(x, side * GONE, { type: "spring", visualDuration: 0.26, bounce: 0, velocity }).then(() => onDismiss?.(toast.id));
  }
  const pull = usePull({
    move: at => {
      if (!leaving.current && at.moved) x.set(at.dx);
    },
    end: at => {
      if (leaving.current) return;
      const thrown = Math.abs(at.vx) > THROW && at.vx * at.dx > 0;
      if (at.moved && (Math.abs(at.dx) > AWAY || thrown)) leave(Math.sign(at.dx), at.vx);
      else animate(x, 0, reduced ? { duration: 0 } : SPRING);
    },
  });
  const swipe = onDismiss && !hidden ? pull : null;

  return (
    <motion.div className="pointer-events-none absolute inset-x-0 top-0 h-[54px]" style={{ zIndex: index + 1, x, opacity: ink }}>
    <motion.div
      role={status === "error" ? "alert" : "status"}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      data-toast={toast.id}
      data-status={status}
      {...swipe}
      onPointerDown={event => { if (!(event.target as Element).closest("button")) swipe?.onPointerDown(event); }}
      onKeyDown={event => {
        if (!onDismiss || (event.key !== "Delete" && event.key !== "Backspace")) return;
        event.preventDefault();
        leave(1);
      }}
      className={cn("pointer-events-auto absolute top-0 left-0 flex h-[54px] w-full origin-bottom items-center gap-3 rounded-[14px] bg-dl-canvas dark:bg-dl-surface px-[15px]",
        swipe && "cursor-grab touch-pan-y select-none active:cursor-grabbing")}
      style={{ boxShadow: front ? "var(--dl-shadow-satellite)" : "var(--dl-shadow-border-rest)" }}
      initial={{ opacity: 0, y: y + (reduced || settling ? 0 : 28), scale: settling && !reduced ? scale * 0.94 : scale }}
      animate={{
        opacity: 1, y, scale,
        transition: {
          y: move,
          scale: settling && !reduced ? { duration: T_ENTER, ease: EASE_ENTER, delay: T_EXIT } : move,
          opacity: { duration: T_ENTER, ease: EASE_ENTER, delay: settling ? T_EXIT : 0 },
        },
      }}
      onAnimationComplete={() => { if (settling) setSettling(false); }}
      exit={{ opacity: 0, scale: reduced ? scale : scale * 0.94, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-dl-exit ease-dl-exit" style={{ opacity: hidden ? 0 : 1 }}>
        <StatusIcon status={status} reduced={reduced} />
        <span className="relative grid min-w-0 flex-1 overflow-hidden text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-primary">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={toast.title} className="truncate [grid-area:1/1]"
              initial={{ opacity: 0, y: reduced ? 0 : 10 }}
              animate={{ opacity: 1, y: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
              exit={{ opacity: 0, y: reduced ? 0 : -10, transition: { duration: T_EXIT, ease: EASE_EXIT } }}>
              {toast.title}
            </motion.span>
          </AnimatePresence>
        </span>
        <AnimatePresence initial={false}>
        {toast.action && (
          <motion.button
            key={toast.action.label}
            initial={{ opacity: 0, scale: reduced ? 1 : 0.9 }}
            animate={{ opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.9, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
            type="button"
            onClick={toast.action.onClick}
            className="dl-focus-ring relative h-[34px] shrink-0 overflow-hidden rounded-[10px] bg-dl-subtle px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]"
          >
            {toast.duration ? (
              <span
                ref={fill}
                aria-hidden="true"
                data-time-left=""
                className="absolute inset-0 origin-left bg-dl-hover"
                style={{ transform: "scaleX(1)" }}
              />
            ) : null}
            <span className="relative">{toast.action.label}</span>
          </motion.button>
        )}
        </AnimatePresence>
      </div>
    </motion.div>
    </motion.div>
  );
}

export function KineticToastStack({
  toasts,
  onDismiss,
  maxVisible = 3,
  fanned = false,
  "aria-label": ariaLabel = "Notifications",
  className,
}: KineticToastStackProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const shown = toasts.slice(-maxVisible);
  const expanded = (fanned || hovered || focused) && shown.length > 1;
  const ids = shown.map(toast => toast.id);
  const [seen, setSeen] = useState<{ ids: string[]; replacing: string[] }>({ ids, replacing: [] });
  if (seen.ids.join("\n") !== ids.join("\n")) {
    const fresh = ids.filter((id, i) => !seen.ids.includes(id) && seen.ids[i] !== undefined && !ids.includes(seen.ids[i]));
    setSeen({ ids, replacing: fresh });
  }
  const height = maxVisible * CARD + (maxVisible - 1) * GAP;

  return (
    <section
      aria-label={ariaLabel}
      data-fanned={expanded}
      className={cn("relative w-[340px] max-w-full", expanded ? "pointer-events-auto" : "pointer-events-none", className)}
      style={{ height }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={event => event.target instanceof HTMLElement && event.target.matches(":focus-visible") && setFocused(true)}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <div className="absolute inset-0">
        <AnimatePresence initial={false}>
          {shown.map((toast, index) => (
            <Card
              key={toast.id}
              toast={toast}
              index={index}
              depth={shown.length - 1 - index}
              count={shown.length}
              expanded={expanded}
              height={height}
              reduced={reduced}
              replacing={seen.replacing.includes(toast.id)}
              onDismiss={onDismiss}
            />
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
