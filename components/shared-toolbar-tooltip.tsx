"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Command } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const CONFIRM_MS = 900;
const TIP_RADIUS = 16;

export interface ToolbarTip {
  id: string;
  /** Name of the tool. Also the button's accessible name. */
  label: string;
  /** An optional second line under the name. */
  description?: string;
  /** Keys shown in the shortcut chamber, such as ["⌘", "K"]. */
  shortcut?: string[];
  icon: ReactNode;
  /** A toggle stays pressed after a click, like Bold. It sets aria-pressed and takes a selected fill. */
  toggle?: boolean;
}

export interface SharedToolbarTooltipProps {
  items: ToolbarTip[];
  "aria-label"?: string;
  /** Called on every click with the button's id. A toggle also tells you its new state. */
  onSelect?: (id: string, pressed?: boolean) => void;
  /** The toggles that start pressed. */
  defaultPressed?: string[];
  /** Wait before the first tip shows. Moving between buttons shows the next tip at once. */
  delayMs?: number;
  /** How long the tip waits after the pointer leaves before it goes away. */
  graceMs?: number;
  className?: string;
}

function DrawCheck({ on, reduced }: { on: boolean; reduced: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" pathLength={1}
        style={{
          strokeDasharray: 1,
          strokeDashoffset: on ? 0 : 1,
          transition: reduced || !on ? "none" : "stroke-dashoffset var(--dl-motion-travel) 60ms",
        }} />
    </svg>
  );
}

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((key, i) => (
        <span key={i} className="grid h-5 min-w-5 place-items-center rounded-full bg-dl-ink-tooltip/16 px-1 text-[11px] leading-none">
          {key === "⌘" ? <Command aria-hidden="true" className="size-2.5" strokeWidth={2.25} /> : key}
        </span>
      ))}
    </span>
  );
}

export function SharedToolbarTooltip({
  items,
  "aria-label": ariaLabel = "Formatting",
  onSelect,
  defaultPressed = [],
  delayMs = 400,
  graceMs = 150,
  className,
}: SharedToolbarTooltipProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [shown, setShown] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [center, setCenter] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const wait = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);
  const anchor = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const last = useRef<{ id: string; center: number; width: number } | null>(null);
  const touched = useRef(false);
  const live = useRef(false);
  const [pressed, setPressed] = useState<string[]>(defaultPressed);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const confirmTimer = useRef<number | undefined>(undefined);

  function select(tip: ToolbarTip) {
    if (tip.toggle) {
      const on = !pressed.includes(tip.id);
      setPressed(prev => (on ? [...prev, tip.id] : prev.filter(id => id !== tip.id)));
      setNote(`${tip.label} ${on ? "on" : "off"}`);
      onSelect?.(tip.id, on);
      return;
    }
    window.clearTimeout(confirmTimer.current);
    setConfirmed(tip.id);
    setNote(`${tip.label} done`);
    confirmTimer.current = window.setTimeout(() => setConfirmed(null), CONFIRM_MS);
    onSelect?.(tip.id);
  }
  useEffect(() => () => window.clearTimeout(confirmTimer.current), []);

  const clear = () => {
    window.clearTimeout(wait.current);
    window.clearTimeout(leaveTimer.current);
  };

  function show(id: string) {
    const el = buttons.current.get(id);
    if (el) setCenter(el.offsetLeft + el.offsetWidth / 2);
    setShown(id);
  }

  function enter(id: string, immediate = false) {
    window.clearTimeout(leaveTimer.current);
    setHot(id);
    live.current = true;
    if (shown === id) return;
    window.clearTimeout(wait.current);
    if (immediate || shown !== null) show(id);
    else wait.current = window.setTimeout(() => show(id), delayMs);
  }

  function leave(now = false) {
    window.clearTimeout(wait.current);
    window.clearTimeout(leaveTimer.current);
    setHot(null);
    live.current = false;
    if (now) setShown(null);
    else leaveTimer.current = window.setTimeout(() => setShown(null), graceMs);
  }

  useEffect(() => clear, []);

  const away = hot !== null || shown !== null;
  useEffect(() => {
    if (!away) return;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || bar.current?.contains(event.target as Node)) return;
      if (live.current) leave();
    };
    document.addEventListener("pointermove", onMove);
    return () => document.removeEventListener("pointermove", onMove);
  }, [away]);

  const item = items.find(it => it.id === shown);

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!shown || !el || !anchor.current) {
      last.current = null;
      return;
    }
    const now = { id: shown, center, width: el.offsetWidth };
    const before = last.current;
    last.current = now;
    if (!before || before.id === now.id || reduced || !el.animate) return;
    const timing = { duration: T_TRAVEL * 1000, easing: TRAVEL };
    if (before.center !== now.center) {
      anchor.current.animate([{ transform: `translateX(${before.center - now.center}px)` }, { transform: "none" }], timing);
    }
    if (now.width > before.width) {
      const inset = (now.width - before.width) / 2;
      el.animate([{ clipPath: `inset(-8px ${inset}px -8px ${inset}px round ${TIP_RADIUS}px)` }, { clipPath: `inset(-8px -8px -8px -8px round ${TIP_RADIUS}px)` }], timing);
    }
  }, [shown, center, reduced]);

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={ariaLabel}
      onPointerLeave={event => { if (event.pointerType !== "touch") leave(); }}
      onKeyDown={event => { if (event.key === "Escape" && shown) { event.stopPropagation(); leave(true); } }}
      className={cn("relative flex w-max items-center rounded-full bg-dl-canvas p-[5px] font-sans shadow-dl-border-rest", className)}
    >
      <div className="pointer-events-none absolute bottom-full left-0 mb-2 h-0 w-full">
        <AnimatePresence>
          {item && (
            <div key="tip" ref={anchor} className="absolute bottom-0 flex w-0 justify-center" style={{ left: center }}>
              <motion.div
                ref={bubble}
                id={`${uid}-tip`}
                role="tooltip"
                initial={reduced ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0, transition: { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER } }}
                exit={{ opacity: 0, y: 2, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
                style={{ borderRadius: TIP_RADIUS }}
                className="flex w-max items-stretch bg-dl-tooltip text-dl-ink-tooltip shadow-dl-satellite"
              >
                <motion.div
                  key={item.id}
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: reduced ? 0 : T_PRESS, ease: EASE_PRESS } }}
                  className={cn("flex items-center gap-2 pl-3.5 text-[12px] leading-4 font-medium whitespace-nowrap", item.shortcut ? "pr-1.5" : "pr-3.5", item.description ? "py-[7px]" : "h-8")}
                >
                  <span className="flex flex-col">
                    <span>{item.label}</span>
                    {item.description && <span className="mt-0.5 text-[11px] leading-[14px] font-normal text-dl-ink-inverse-muted">{item.description}</span>}
                  </span>
                  {item.shortcut && <Keys keys={item.shortcut} />}
                </motion.div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
      {items.map((it, i) => {
        const lit = (tip?: ToolbarTip) => !!tip?.toggle && pressed.includes(tip.id);
        const on = lit(it);
        const joined = { left: on && lit(items[i - 1]), right: on && lit(items[i + 1]) };
        const done = confirmed === it.id;
        const layer = (shown: boolean) => ({
          opacity: shown ? 1 : 0,
          transform: shown || reduced ? "none" : "scale(0.6)",
          transition: reduced ? "opacity var(--dl-motion-press)" : "opacity var(--dl-motion-press), transform var(--dl-motion-micro)",
        });
        return (
          <button
            key={it.id}
            ref={node => { if (node) buttons.current.set(it.id, node); else buttons.current.delete(it.id); }}
            type="button"
            aria-label={it.label}
            aria-pressed={it.toggle ? on : undefined}
            aria-describedby={shown === it.id ? `${uid}-tip` : undefined}
            aria-keyshortcuts={it.shortcut?.join("+").replace("⌘", "Meta")}
            data-hot={hot === it.id ? "" : undefined}
            onPointerDown={() => { touched.current = true; }}
            onPointerMove={event => { if (event.pointerType !== "touch") enter(it.id); }}
            onFocus={() => {
              if (!touched.current) enter(it.id, true);
              touched.current = false;
            }}
            onBlur={() => { if (!live.current) leave(true); }}
            onClick={() => select(it)}
            className={cn(
              "dl-focus-ring grid size-[38px] shrink-0 cursor-pointer place-items-center outline-none transition-[background-color,color,border-radius,transform] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.94] [&_svg]:size-[17px]",
              on
                ? "bg-[rgb(var(--dl-shadow-ink)/0.09)] text-dl-ink-primary"
                : "text-dl-ink-secondary hover:text-dl-ink-primary data-[hot]:bg-dl-subtle data-[hot]:text-dl-ink-primary",
            )}
            style={{
              borderTopLeftRadius: joined.left ? 0 : 19, borderBottomLeftRadius: joined.left ? 0 : 19,
              borderTopRightRadius: joined.right ? 0 : 19, borderBottomRightRadius: joined.right ? 0 : 19,
            }}
          >
            <span className="grid place-items-center [grid-area:1/1]" style={layer(!done)}>{it.icon}</span>
            {!it.toggle && (
              <span className="grid place-items-center [grid-area:1/1]" style={layer(done)}><DrawCheck on={done} reduced={reduced} /></span>
            )}
          </button>
        );
      })}
      <span role="status" aria-live="polite" className="sr-only">{note}</span>
    </div>
  );
}
