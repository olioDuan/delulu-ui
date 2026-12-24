"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type CSSProperties, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface IntentHoverCardProps {
  /** The trigger text. It gets the intent line underneath. */
  trigger: ReactNode;
  /** Card content. */
  children: ReactNode;
  /** How long the pointer must rest before the card opens, in ms. The line fills over this time. */
  openDelay?: number;
  /** Grace period after the pointer leaves the trigger or card, in ms. */
  closeDelay?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * When the card is already open, a pointer entering the trigger empties the line and refills
   * it over `openDelay`, without closing or reopening the card. Off by default.
   */
  replayIntent?: boolean;
  /**
   * `portal` (default) renders the card in document.body, fixed under the trigger.
   * `inline` renders it in place, under the nearest positioned ancestor and aligned to its start.
   */
  placement?: "portal" | "inline";
  /** Gap between the trigger line and the card. */
  offset?: number;
  className?: string;
  cardClassName?: string;
}

const RETRACT = 0.14;
const subscribe = () => () => {};

export function IntentHoverCard({
  trigger, children, openDelay = 360, closeDelay = 140, open: openProp, defaultOpen = false,
  onOpenChange, replayIntent = false, placement = "portal", offset = 10, className, cardClassName,
}: IntentHoverCardProps) {
  const [own, setOwn] = useState(defaultOpen);
  const open = openProp ?? own;
  const [intent, setIntent] = useState(false);
  const reduced = useReducedMotion();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const replayTimer = useRef<number | undefined>(undefined);
  const [replay, setReplay] = useState<"reset" | "fill" | null>(null);
  const [fixed, setFixed] = useState<CSSProperties | null>(null);

  function setOpen(next: boolean) {
    window.clearTimeout(timer.current);
    window.clearTimeout(replayTimer.current);
    setReplay(null);
    setIntent(false);
    if (next === open) return;
    if (openProp === undefined) setOwn(next);
    onOpenChange?.(next);
  }

  function rest() {
    window.clearTimeout(timer.current);
    if (open) {
      if (replayIntent && !reduced) {
        window.clearTimeout(replayTimer.current);
        setReplay("reset");
      }
      return;
    }
    setIntent(true);
    timer.current = window.setTimeout(() => setOpen(true), openDelay);
  }

  function away() {
    window.clearTimeout(timer.current);
    setIntent(false);
    if (open) timer.current = window.setTimeout(() => setOpen(false), closeDelay);
  }

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    window.clearTimeout(replayTimer.current);
  }, []);

  useEffect(() => {
    if (replay !== "reset") return;
    const frame = requestAnimationFrame(() => {
      setReplay("fill");
      replayTimer.current = window.setTimeout(() => setReplay(null), openDelay);
    });
    return () => cancelAnimationFrame(frame);
  }, [replay, openDelay]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !card.current?.contains(target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });

  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  useLayoutEffect(() => {
    if (!open || placement !== "portal") return;
    const place = () => {
      const rect = button.current?.getBoundingClientRect();
      if (rect) setFixed({ position: "fixed", top: rect.bottom + offset, left: rect.left });
    };
    place();
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [open, placement, offset]);

  const filled = replay === "reset" ? false : open || intent;
  const fill = reduced || replay === "reset"
    ? { transitionDuration: "0s" }
    : replay === "fill"
      ? { transitionDuration: `${openDelay}ms`, transitionTimingFunction: "linear" }
    : intent && !open
      ? { transitionDuration: `${openDelay}ms`, transitionTimingFunction: "linear" }
      : { transitionDuration: `${RETRACT}s`, transitionTimingFunction: "cubic-bezier(.2,0,0,1)" };

  const panel = (
    <AnimatePresence>
      {open && (placement === "inline" || fixed) && (
        <motion.div key="card" ref={card} id={`${id}-card`} role="group" aria-label="Preview"
          initial={{ opacity: 0, y: reduced ? 0 : -4, scale: reduced ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
          exit={{ opacity: 0, scale: reduced ? 1 : 0.98, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
          onPointerEnter={event => { if (event.pointerType !== "touch") window.clearTimeout(timer.current); }}
          onPointerLeave={event => { if (event.pointerType !== "touch") away(); }}
          onKeyDown={event => {
            if (event.key !== "Escape") return;
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
          onBlur={event => {
            const to = event.relatedTarget as Node | null;
            if (to && !card.current?.contains(to) && to !== button.current) setOpen(false);
          }}
          style={{ ...(placement === "inline" ? { top: `calc(100% + ${offset}px)`, left: 0 } : fixed), "--bridge": `${offset}px` } as CSSProperties}
          className={cn(
            "z-50 w-[296px] max-w-[calc(100vw-24px)] origin-top-left rounded-[16px] bg-dl-canvas p-4 font-sans text-dl-ink-primary shadow-dl-overlay-float",
            placement === "inline" && "absolute",
            "before:absolute before:inset-x-0 before:bottom-full before:h-[var(--bridge)]",
            cardClassName,
          )}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button ref={button} type="button"
        aria-expanded={open} aria-controls={open ? `${id}-card` : undefined}
        aria-describedby={open ? `${id}-card` : undefined}
        onPointerEnter={event => { if (event.pointerType !== "touch") rest(); }}
        onPointerLeave={event => { if (event.pointerType !== "touch") away(); }}
        onFocus={event => {
          if (!event.currentTarget.matches(":focus-visible")) return;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setOpen(true), RETRACT * 1000);
        }}
        onBlur={event => {
          const to = event.relatedTarget as Node | null;
          if (!to || !card.current?.contains(to)) setOpen(false);
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
          }
        }}
        onClick={() => setOpen(!open)}
        className={cn("dl-focus-ring relative inline-flex flex-col items-start gap-px rounded-[3px] text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary outline-none", className)}>
        <span>{trigger}</span>
        <span aria-hidden className="relative h-0.5 w-full overflow-hidden rounded-[1px] bg-dl-hairline-strong">
          <span data-intent-fill="" data-filled={filled ? "" : undefined}
            className="absolute inset-0 origin-left rounded-[1px] bg-dl-ink-primary transition-transform motion-reduce:transition-none"
            style={{ transform: `scaleX(${filled ? 1 : 0})`, ...fill }} />
        </span>
      </button>
      {placement === "inline" ? panel : mounted ? createPortal(panel, document.body) : null}
    </>
  );
}
