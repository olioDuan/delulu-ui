"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";

const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";

export interface SplitDockTab {
  value: string;
  label: string;
  icon: ReactNode;
  /** Shows an unread dot on the icon. */
  badge?: boolean;
  /** The round button on the right while this tab is active. */
  action: { label: string; icon: ReactNode };
}

export interface SplitDockBarProps {
  tabs: SplitDockTab[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Called when the round action button is pressed, with the active tab's value. */
  onAction?: (value: string) => void;
  "aria-label"?: string;
  /** Tighter tabs, for narrow containers. */
  compact?: boolean;
  className?: string;
}

export function SplitDockBar({
  tabs,
  value: valueProp,
  defaultValue,
  onValueChange,
  onAction,
  "aria-label": ariaLabel = "Sections",
  compact = false,
  className,
}: SplitDockBarProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState(defaultValue ?? tabs[0]?.value);
  const value = valueProp ?? inner;
  const active = tabs.find(tab => tab.value === value) ?? tabs[0];
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const root = useRef<HTMLDivElement>(null);
  const orb = useRef<HTMLButtonElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const snap = useRef<{ tabs: Map<string, number>; orb: number; active: string } | null>(null);

  function select(next: string) {
    if (valueProp === undefined) setInner(next);
    if (next !== value) onValueChange?.(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    const keys: Record<string, (i: number) => number> = {
      ArrowRight: i => (i + 1) % tabs.length,
      ArrowLeft: i => (i - 1 + tabs.length) % tabs.length,
      Home: () => 0,
      End: () => tabs.length - 1,
    };
    const move = keys[event.key];
    if (!move) return;
    event.preventDefault();
    const next = tabs[move(tabs.findIndex(tab => tab.value === value))];
    select(next.value);
    refs.current.get(next.value)?.focus();
  }

  const activeValue = active?.value;

  useLayoutEffect(() => {
    if (!activeValue) return;
    const next = { tabs: new Map<string, number>(), orb: orb.current?.offsetLeft ?? 0, active: activeValue };
    refs.current.forEach((el, key) => next.tabs.set(key, el.offsetLeft));
    const prev = snap.current;
    snap.current = next;
    if (!prev || reduced || prev.active === next.active) return;
    const timing = { duration: T_TRAVEL * 1000, easing: TRAVEL };
    const glide = (el: Element | null | undefined, dx: number) => {
      if (el && dx && el.animate) el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], timing);
    };
    refs.current.forEach((el, key) => glide(el, (prev.tabs.get(key) ?? 0) - (next.tabs.get(key) ?? 0)));
    glide(orb.current, prev.orb - next.orb);
    glide(pill.current, (prev.tabs.get(prev.active) ?? 0) - (prev.tabs.get(next.active) ?? 0));
  }, [activeValue, reduced]);

  if (!active) return null;

  return (
    <div ref={root} className={cn("relative flex w-max max-w-full items-center gap-2 font-sans", className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        className="relative flex h-14 items-center rounded-[28px] bg-dl-canvas p-1.5 shadow-dl-overlay-float"
      >
        {tabs.map(tab => {
          const selected = tab.value === active.value;
          return (
            <button
              key={tab.value}
              ref={node => {
                if (node) refs.current.set(tab.value, node);
                else refs.current.delete(tab.value);
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={tab.label}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(tab.value)}
              className={cn(
                "dl-focus-ring relative flex h-11 rounded-[22px] shrink-0 cursor-pointer items-center whitespace-nowrap text-[14px] leading-5 font-medium outline-none",
                selected
                  ? cn("gap-2 text-dl-ink-primary", compact ? "px-3.5" : "px-4")
                  : cn("text-dl-ink-muted hover:text-dl-ink-primary", compact ? "px-[11px]" : "px-[13px]"),
              )}
            >
              {selected && (
                <span ref={pill} aria-hidden="true" className="absolute inset-0 rounded-[22px] bg-dl-subtle" />
              )}
              <span className="relative grid size-5 place-items-center [&_svg]:size-5 [&_svg]:stroke-[1.75]">
                {tab.icon}
                {tab.badge && !selected && (
                  <motion.span
                    initial={reduced ? false : { opacity: 0, scale: 0.4 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER }}
                    data-badge=""
                    aria-hidden="true"
                    className="absolute -top-px -right-px size-[9px] rounded-full bg-dl-danger ring-[1.5px] ring-dl-canvas"
                  />
                )}
              </span>
              {selected && (
                <motion.span
                  className="relative"
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER, delay: 0.06 }}
                >
                  {tab.label}
                </motion.span>
              )}
            </button>
          );
        })}
      </div>
      <button
        ref={orb}
        type="button"
        aria-label={active.action.label}
        onClick={() => onAction?.(active.value)}
        className="dl-focus-ring-offset relative grid size-14 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full bg-dl-inverse text-dl-ink-inverse shadow-dl-overlay-float outline-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press active:scale-95"
      >
        <AnimatePresence initial={false}>
          <motion.span
            key={active.value}
            aria-hidden="true"
            initial={reduced ? false : { opacity: 0, rotate: -60, scale: 0.5 }}
            animate={{ opacity: 1, rotate: 0, scale: 1, transition: reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER } }}
            exit={{ opacity: 0, rotate: 60, scale: 0.5, transition: reduced ? { duration: 0 } : { duration: T_EXIT, ease: EASE_EXIT } }}
            className="absolute inset-0 grid place-items-center [&_svg]:size-5 [&_svg]:stroke-[1.75]"
          >
            {active.action.icon}
          </motion.span>
        </AnimatePresence>
      </button>
    </div>
  );
}
