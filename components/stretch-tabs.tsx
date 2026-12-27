"use client";

import { animate, motion, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EASE_TRAVEL, T_MICRO, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const icons = ["home", "search", "alerts", "profile"] as const;
type Tab = typeof icons[number];
const names = { home: "Home", search: "Search", alerts: "Alerts", profile: "Profile" };
const gestures = {
  home: { y: [0, -4, 1, 0] },
  search: { rotate: [0, -32, 6, 0] },
  alerts: { rotate: [0, 20, -16, 9, -4, 0] },
  profile: { y: [0, 3, -2, 0] },
};

export interface StretchTabsProps {
  defaultValue?: Tab;
  labels?: Partial<Record<Tab, string>>;
  onValueChange?: (value: Tab) => void;
  "aria-label"?: string;
}

function shares(tab: Tab) {
  return icons.map(icon => Number(icon === tab));
}

function interpolate(start: number[], end: number[], progress: number) {
  return start.map((value, i) => value + (end[i] - value) * progress);
}

function useShares(active: Tab, reduced: boolean) {
  const [widths, setWidths] = useState(() => shares(active));
  const from = useRef(widths);
  const to = useRef(widths);
  const progress = useMotionValue(1);
  useMotionValueEvent(progress, "change", value => {
    setWidths(interpolate(from.current, to.current, value));
  });
  useLayoutEffect(() => {
    progress.stop();
    from.current = interpolate(from.current, to.current, progress.get());
    to.current = shares(active);
    progress.set(0);
    if (reduced || from.current[icons.indexOf(active)] === 1) progress.set(1);
    else animate(progress, 1, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    return () => progress.stop();
  }, [active, reduced, progress]);
  return reduced ? shares(active) : widths;
}

function reveal(fraction: number) {
  return `(${fraction * 100}% - ${fraction * 52}px)`;
}

export function StretchTabs({
  defaultValue = "home", labels, onValueChange, "aria-label": label = "Navigation",
}: StretchTabsProps) {
  const [active, setActive] = useState(defaultValue);
  const reduced = useReducedMotion();
  const widths = useShares(active, reduced);
  const row = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: Tab } | null>(null);
  const [changed, setChanged] = useState(false);

  function select(tab: Tab, focus: boolean) {
    if (focus) row.current?.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`)?.focus({ preventScroll: true });
    if (tab === active) return;
    setChanged(true);
    setActive(tab);
    onValueChange?.(tab);
  }

  useEffect(() => {
    function release() { drag.current = null; }
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, []);

  return (
    <div ref={row} role="tablist" aria-label={label}
      className="grid w-max touch-none select-none overflow-clip pr-[174px] font-sans text-base font-semibold tabular-nums"
      onPointerMove={event => {
        if (drag.current?.id !== event.pointerId) return;
        if (event.isTrusted && !event.buttons) {
          drag.current = null;
          return;
        }
        const buttons = event.currentTarget.querySelectorAll("button");
        const scale = event.currentTarget.getBoundingClientRect().width / event.currentTarget.offsetWidth;
        const next = Array.from(buttons).findIndex(button =>
          button.getBoundingClientRect().left > event.clientX + 3 * scale);
        select(icons[next < 0 ? icons.length - 1 : Math.max(0, next - 1)], event.isTrusted);
      }}
      onPointerUp={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}
      onPointerCancel={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}
      onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}
      onKeyDown={event => {
        const index = icons.indexOf(active);
        const keys: Record<string, Tab | undefined> = {
          ArrowLeft: icons[(index + icons.length - 1) % icons.length],
          ArrowRight: icons[(index + 1) % icons.length],
          Home: icons[0], End: icons[icons.length - 1], Escape: drag.current?.start,
        };
        const next = keys[event.key];
        if (!next) return;
        event.preventDefault();
        event.stopPropagation();
        drag.current = null;
        select(next, event.isTrusted);
      }}
    >
      {icons.map((tab, i) => {
        const selected = active === tab;
        const title = labels?.[tab] ?? names[tab];
        const before = widths.slice(0, i).reduce((a, b) => a + b, 0);
        const amount = widths[i];
        const fade = selected
          ? "opacity-100 duration-dl-press ease-dl-enter"
          : "opacity-0 duration-dl-exit ease-dl-press";
        return (
          <button key={tab} type="button" role="tab" data-tab={tab} aria-selected={selected} aria-label={title}
            tabIndex={selected ? 0 : -1}
            className="group relative col-start-1 row-start-1 flex h-[52px] min-w-max cursor-pointer items-center gap-[9px] px-[18px] whitespace-nowrap outline-none"
            style={{
              transform: `translateX(calc(${58 * i}px + ${reveal(before)}))`,
              clipPath: `inset(0 calc(${reveal(1 - amount)}) 0 0 round 26px)`,
            }}
            onPointerDown={event => {
              if (event.button !== 0 || drag.current) return;
              drag.current = { id: event.pointerId, start: active };
              if (event.isTrusted) row.current?.setPointerCapture(event.pointerId);
              select(tab, false);
            }}
            onClick={event => select(tab, event.isTrusted)}
          >
            <span className={`absolute inset-0 bg-dl-inverse transition-opacity motion-reduce:transition-none ${fade}`} />
            <span aria-hidden className="relative grid size-5 place-items-center rounded-full group-focus-visible:outline-2 group-focus-visible:outline-offset-4"
              style={{ transform: `translateX(${2 * amount - 2}px)`, color: selected ? "var(--dl-ink-inverse)" : "var(--dl-ink-secondary)" }}>
              <motion.span initial={false}
                animate={selected && !reduced && changed ? gestures[tab] : { y: 0, rotate: 0 }}
                transition={{ duration: reduced ? 0 : T_MICRO }}
                className="relative size-5 bg-dl-ink-secondary"
                style={{ maskImage: `url(/stretch-tabs/${tab}.svg)`, transformOrigin: tab === "alerts" ? "50% 15%" : "center" }}
              >
                <span className={`absolute inset-0 bg-dl-ink-inverse transition-opacity motion-reduce:transition-none ${fade}`} />
              </motion.span>
            </span>
            <span className={`relative flex-1 text-left text-dl-ink-inverse transition-opacity motion-reduce:transition-none ${fade}`}
              style={{ clipPath: `inset(0 ${(1 - amount) * 100}% 0 0)` }}>
              {title}
            </span>
          </button>
        );
      })}
    </div>
  );
}
