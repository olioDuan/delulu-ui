"use client";

import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_PRESS,
  T_TRAVEL,
  T_MICRO,
  easeMicro,
} from "@/lib/motion-tokens";

export interface InlineSelectOption {
  value: string;
  /** Region name, shown on the left. */
  label: string;
  /** Muted, right-aligned reading such as a latency. */
  meta?: string;
  /** Latency in milliseconds. Sets the status dot: under 40 green, 40 to 100 amber, above that red.
   *  When left out, a `meta` such as "34ms" is read instead, and with neither there is no dot. */
  latency?: number;
  disabled?: boolean;
}

export interface InlineSelectFieldProps {
  options: InlineSelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Controlled open state. Leave out for an uncontrolled field. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const ROW = 34;
const PICK_HOLD_MS = T_PRESS * 1000;

function Check({ delay = 0 }: { delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"
      className="text-dl-success">
      <motion.path d="M3.5 8.5 6.75 11.5 12.5 4.75" stroke="currentColor" strokeWidth="1.75"
        strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: reduced ? 1 : 0, opacity: reduced ? 0 : 1 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={reduced
          ? { duration: T_PRESS }
          : { duration: T_MICRO, ease: easeMicro, delay }} />
    </svg>
  );
}

export type LatencyTone = "low" | "medium" | "high";

export function latencyOf(option: InlineSelectOption): number | undefined {
  if (typeof option.latency === "number") return option.latency;
  const match = option.meta?.match(/^\s*(\d+(?:\.\d+)?)\s*ms\s*$/i);
  return match ? Number(match[1]) : undefined;
}

export function latencyTone(ms: number): LatencyTone {
  return ms < 40 ? "low" : ms <= 100 ? "medium" : "high";
}

const TONE_CLASS: Record<LatencyTone, string> = {
  low: "bg-dl-success",
  medium: "bg-dl-warning",
  high: "bg-dl-danger",
};

function LatencyDot({ option }: { option: InlineSelectOption }) {
  const ms = latencyOf(option);
  if (ms === undefined) return null;
  const tone = latencyTone(ms);
  return (
    <span aria-hidden="true" data-latency-dot={tone}
      className={cn("size-1.5 shrink-0 rounded-full", TONE_CLASS[tone])} />
  );
}

function firstEnabled(options: InlineSelectOption[], from: number, step: 1 | -1) {
  for (let i = from; i >= 0 && i < options.length; i += step) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

export function InlineSelectField({
  options,
  value,
  defaultValue,
  onValueChange,
  open: openProp,
  onOpenChange,
  placeholder = "Select",
  disabled = false,
  className,
  id,
  ...aria
}: InlineSelectFieldProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const listId = `${uid}-list`;
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const selectedIndex = options.findIndex(o => o.value === current);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const [openInner, setOpenInner] = useState(false);
  const open = openProp ?? openInner;
  const setOpen = useCallback((next: boolean) => {
    if (openProp === undefined) setOpenInner(next);
    onOpenChange?.(next);
  }, [openProp, onOpenChange]);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const search = useRef({ text: "", timer: 0 });
  const [prevIndex, setPrevIndex] = useState(selectedIndex);
  const [direction, setDirection] = useState(1);
  if (prevIndex !== selectedIndex) {
    setPrevIndex(selectedIndex);
    setDirection(selectedIndex > prevIndex ? 1 : -1);
  }

  const openList = useCallback((at?: number) => {
    window.clearTimeout(closeTimer.current);
    setActive(at ?? (selectedIndex >= 0 ? selectedIndex : firstEnabled(options, 0, 1)));
    setPicked(false);
    setOpen(true);
  }, [options, selectedIndex, setOpen]);

  const closeList = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpen(false);
  }, [setOpen]);

  const pick = useCallback((index: number) => {
    const option = options[index];
    if (!option || option.disabled || !open) return;
    setActive(index);
    setPicked(true);
    if (option.value !== current) {
      if (value === undefined) setInner(option.value);
      onValueChange?.(option.value);
    }
    window.clearTimeout(closeTimer.current);
    if (reduced) setOpen(false);
    else closeTimer.current = window.setTimeout(() => setOpen(false), PICK_HOLD_MS);
  }, [options, open, current, value, onValueChange, reduced, setOpen]);

  useEffect(() => () => {
    window.clearTimeout(closeTimer.current);
    window.clearTimeout(search.current.timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) closeList();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, closeList]);

  function typeahead(char: string) {
    const s = search.current;
    window.clearTimeout(s.timer);
    s.text += char.toLowerCase();
    s.timer = window.setTimeout(() => { s.text = ""; }, 600);
    const cycle = [...s.text].every(c => c === s.text[0]);
    const query = cycle ? s.text[0] : s.text;
    const base = open ? active : selectedIndex;
    const from = base < 0 ? 0 : cycle ? base + 1 : base;
    for (let n = 0; n < options.length; n++) {
      const i = (from + n) % options.length;
      const option = options[i];
      if (!option.disabled && option.label.toLowerCase().startsWith(query)) {
        if (open) setActive(i);
        else openList(i);
        return;
      }
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    const move = (index: number) => {
      if (index < 0) return;
      event.preventDefault();
      if (open) setActive(index);
      else openList(index);
    };
    const step = (dir: 1 | -1) => {
      const base = open ? active : selectedIndex;
      if (!open && (base < 0)) return move(dir === 1 ? firstEnabled(options, 0, 1) : firstEnabled(options, options.length - 1, -1));
      move(firstEnabled(options, base + dir, dir) === -1 ? base : firstEnabled(options, base + dir, dir));
    };
    if (key === "ArrowDown") {
      if (!open) { event.preventDefault(); openList(); } else step(1);
    } else if (key === "ArrowUp") {
      if (event.altKey && open) { event.preventDefault(); pick(active); return; }
      if (!open) { event.preventDefault(); openList(); } else step(-1);
    } else if (key === "Home") move(firstEnabled(options, 0, 1));
    else if (key === "End") move(firstEnabled(options, options.length - 1, -1));
    else if (key === "Escape") {
      if (open) { event.preventDefault(); event.stopPropagation(); closeList(); }
    } else if ((key === "Enter" || key === " ") && !(key === " " && search.current.text)) {
      event.preventDefault();
      if (open) pick(active);
      else openList();
    } else if (key === "Tab") {
      if (open) {
        if (active >= 0 && !options[active]?.disabled && options[active].value !== current) {
          if (value === undefined) setInner(options[active].value);
          onValueChange?.(options[active].value);
        }
        closeList();
      }
    } else if (key.length === 1 && !event.altKey) {
      event.preventDefault();
      typeahead(key);
    }
  }

  const rollY = reduced ? 0 : 20;
  const pop = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.96 },
    animate: { opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } },
    exit: { opacity: 0, scale: reduced ? 1 : 0.96, transition: { duration: T_EXIT, ease: EASE_EXIT } },
  };

  return (
    <div ref={root} className={cn("relative w-[212px] max-w-full font-sans text-[14px]", className)}>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${uid}-opt-${active}` : undefined}
        aria-label={aria["aria-label"]}
        aria-labelledby={aria["aria-labelledby"]}
        onClick={event => {
          if (open) { closeList(); return; }
          if (event.isTrusted) trigger.current?.focus({ preventScroll: true });
          openList();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={event => { if (event.key === " ") event.preventDefault(); }}
        onBlur={event => {
          if (!root.current?.contains(event.relatedTarget as Node | null)) closeList();
        }}
        className="dl-focus-ring flex h-9 w-full items-center gap-2 rounded-[10px] bg-dl-canvas pr-2.5 pl-3 text-left text-dl-ink-primary shadow-dl-border-rest transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press disabled:opacity-50 motion-safe:active:scale-[.97]"
      >
        <span className="relative h-5 min-w-0 flex-1 overflow-hidden">
          <AnimatePresence initial={false} custom={direction}>
            <motion.span
              key={selected?.value ?? "placeholder"}
              custom={direction}
              variants={{
                enter: (dir: number) => ({ y: dir * rollY, opacity: 0 }),
                center: { y: 0, opacity: 1 },
                exit: (dir: number) => ({ y: -dir * rollY, opacity: 0 }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: reduced ? T_PRESS : T_TRAVEL, ease: EASE_TRAVEL }}
              className="absolute inset-0 flex items-center justify-between gap-2 whitespace-nowrap"
            >
              <span className="flex min-w-0 items-center gap-2">
                {selected && <LatencyDot option={selected} />}
                <span className={cn("truncate", !selected && "text-dl-ink-muted")}>
                  {selected?.label ?? placeholder}
                </span>
              </span>
              {selected?.meta && (
                <span className="tabular-nums text-dl-ink-muted">{selected.meta}</span>
              )}
            </motion.span>
          </AnimatePresence>
        </span>
        <motion.span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center text-dl-ink-muted"
          animate={{ rotate: open && !reduced ? 180 : 0 }}
          initial={false}
          transition={{ duration: reduced ? T_PRESS : T_ENTER, ease: EASE_ENTER }}>
          <ChevronDown size={16} />
        </motion.span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={listId}
            role="listbox"
            aria-label={aria["aria-label"]}
            aria-labelledby={aria["aria-labelledby"]}
            initial={pop.initial}
            animate={pop.animate}
            exit={pop.exit}
            onMouseDown={event => event.preventDefault()}
            className="absolute top-full left-0 z-30 mt-1.5 w-max min-w-full origin-top-left rounded-[12px] bg-dl-canvas p-1 shadow-dl-overlay-float"
          >
            <div className="relative">
              <motion.div aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 rounded-[8px] bg-dl-subtle"
                style={{ height: ROW }}
                initial={{ y: Math.max(active, 0) * ROW, opacity: 0 }}
                animate={{ y: Math.max(active, 0) * ROW, opacity: active >= 0 ? 1 : 0 }}
                transition={{ duration: T_PRESS, ease: EASE_PRESS }} />
              {options.map((option, i) => {
                const isSelected = option.value === current;
                return (
                  <motion.div
                    key={option.value}
                    id={`${uid}-opt-${i}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    data-active={active === i || undefined}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: option.disabled ? 0.45 : 1 }}
                    transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER, delay: reduced ? 0 : 0.03 + i * 0.02 }}
                    onPointerMove={() => { if (!option.disabled && active !== i) setActive(i); }}
                    onClick={() => pick(i)}
                    className={cn("relative flex items-center gap-1.5 rounded-[8px] pr-2 pl-2.5 text-dl-ink-primary select-none",
                      option.disabled ? "cursor-not-allowed" : "cursor-default")}
                    style={{ height: ROW }}
                  >
                    <LatencyDot option={option} />
                    <span data-option-label="" className="ml-0.5 min-w-0 flex-1 truncate">{option.label}</span>
                    {option.meta && <span className="shrink-0 tabular-nums text-dl-ink-muted">{option.meta}</span>}
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {isSelected && <Check delay={picked ? 0 : 0.12} />}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

