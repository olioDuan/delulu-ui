"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_EXIT, T_TRAVEL, travelEase } from "@/lib/motion-tokens";

export interface PrecisionStepperProps {
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  /** Inclusive lower bound. Integers only. */
  min?: number;
  /** Inclusive upper bound. Integers only. */
  max?: number;
  /** Amount per click or arrow key. Page keys move ten steps. */
  step?: number;
  /** Text after the number, for example "seats". */
  unit?: string;
  /** Shows or hides `unit` with a layout transition. */
  showUnit?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  decrementLabel?: string;
  incrementLabel?: string;
}

const CELL = 28;
const HOLD_DELAY = 380;
const HOLD_INTERVAL = 80;
const HOLD_FAST = 55;
const WINDOW_MASK = "linear-gradient(to bottom, transparent, #000 8px, #000 calc(100% - 8px), transparent)";
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const wrap = (n: number) => ((((n + 5) % 10) + 10) % 10) - 5;

function shortest(a: number, b: number) {
  const up = (((b - a) % 10) + 10) % 10;
  return up > 5 ? up - 10 : up;
}

function Cell({ digit, pos }: { digit: number; pos: MotionValue<number> }) {
  const y = useTransform(pos, (p) => wrap(digit - p) * CELL);
  const opacity = useTransform(pos, (p) => 1 - 0.6 * Math.min(1, Math.abs(wrap(digit - p))));
  return (
    <motion.span aria-hidden="true" className="absolute inset-0 grid place-items-center" style={{ y, opacity }}>
      {digit}
    </motion.span>
  );
}

const TRAVEL_MS = T_TRAVEL * 1000;
const OMEGA = 18;
const OMEGA_BURST = 11;
const BURST_MS = 170;

function travelSlope(u: number) {
  const lo = Math.max(0, u - 0.01);
  const hi = Math.min(1, u + 0.01);
  return (travelEase(hi) - travelEase(lo)) / (hi - lo);
}

class RollTrack {
  private raf = 0;
  private mode: "idle" | "tween" | "spring" = "idle";
  private from = 0;
  private to = 0;
  private start = 0;
  private last = 0;
  private lastRoll = 0;
  private omega = OMEGA;
  private x: number;
  private v = 0;

  private readonly pos: MotionValue<number>;

  constructor(
    pos: MotionValue<number>,
    initial: number,
  ) {
    this.pos = pos;
    this.x = initial;
  }

  roll(to: number, instant: boolean) {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.to = to;
    if (instant) {
      this.x = to;
      this.v = 0;
      this.mode = "idle";
      this.pos.set(to);
      return;
    }
    const now = performance.now();
    if (this.mode === "idle") {
      this.mode = "tween";
      this.from = this.x;
      this.start = -1;
    } else {
      this.omega = now - this.lastRoll < BURST_MS ? OMEGA_BURST : OMEGA;
      this.mode = "spring";
    }
    this.lastRoll = now;
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (now: number) => {
    if (this.mode === "tween") {
      if (this.start < 0) this.start = now;
      const u = (now - this.start) / TRAVEL_MS;
      if (u >= 1) {
        this.x = this.to;
        this.v = 0;
        this.mode = "idle";
      } else {
        this.x = this.from + (this.to - this.from) * travelEase(u);
        this.v = ((this.to - this.from) * travelSlope(u)) / T_TRAVEL;
      }
    } else if (this.mode === "spring") {
      const dt = Math.min(0.034, Math.max(0, (now - this.last) / 1000));
      const d = this.x - this.to;
      const decay = Math.exp(-this.omega * dt);
      const carry = this.v + this.omega * d;
      this.x = this.to + (d + carry * dt) * decay;
      this.v = (this.v - this.omega * carry * dt) * decay;
      if (Math.abs(this.x - this.to) < 0.001 && Math.abs(this.v) < 0.01) {
        this.x = this.to;
        this.v = 0;
        this.mode = "idle";
      }
    }
    this.last = now;
    this.pos.set(this.x);
    this.raf = this.mode === "idle" ? 0 : requestAnimationFrame(this.frame);
  };
}

function Roller({ digit, instant }: { digit: number; instant: boolean }) {
  const reduced = useReducedMotion();
  const pos = useMotionValue(digit);
  const fade = useMotionValue(1);
  const [track] = useState(() => new RollTrack(pos, digit));
  useEffect(() => () => track.dispose(), [track]);
  const target = useRef(digit);
  const previous = useRef(digit);
  const fading = useRef<AnimationPlaybackControls | null>(null);

  useEffect(() => {
    if (previous.current === digit) return;
    const to = target.current + shortest(previous.current, digit);
    previous.current = digit;
    target.current = to;
    track.roll(to, !!reduced || instant);
    if (reduced) {
      fading.current?.stop();
      fade.set(0.25);
      fading.current = animate(fade, 1, { duration: T_EXIT, ease: "linear" });
    }
  }, [digit, reduced, instant, track, fade]);

  useEffect(() => () => fading.current?.stop(), []);

  return (
    <motion.span
      aria-hidden="true"
      className="relative block overflow-hidden"
      style={{ height: CELL, lineHeight: `${CELL}px`, opacity: fade, maskImage: WINDOW_MASK, WebkitMaskImage: WINDOW_MASK }}
    >
      <span className="invisible block text-center">0</span>
      {DIGITS.map((d) => (
        <Cell key={d} digit={d} pos={pos} />
      ))}
    </motion.span>
  );
}

const columnMotion = (reduced: boolean) => ({
  initial: reduced ? { opacity: 0 } : { opacity: 0, y: CELL * 0.4 },
  animate: { opacity: 1, y: 0, transition: { duration: reduced ? T_EXIT : T_TRAVEL, ease: reduced ? "linear" as const : EASE_TRAVEL } },
  exit: reduced ? { opacity: 0, transition: { duration: T_EXIT, ease: "linear" as const } } : { opacity: 0, y: CELL * 0.4, transition: { duration: T_EXIT, ease: EASE_EXIT } },
});

const unitMotion = (reduced: boolean) => ({
  initial: reduced ? { opacity: 0 } : { opacity: 0, x: 4 },
  animate: {
    opacity: 1,
    x: 0,
    transition: reduced
      ? { duration: T_EXIT, ease: "linear" as const }
      : { duration: T_TRAVEL - 0.08, delay: 0.08, ease: EASE_TRAVEL },
  },
  exit: reduced
    ? { opacity: 0, transition: { duration: T_EXIT, ease: "linear" as const } }
    : { opacity: 0, x: 4, transition: { duration: T_EXIT, ease: EASE_ENTER } },
});

const layoutTransition = { layout: { duration: T_TRAVEL, ease: EASE_TRAVEL } };
const layoutTransitionHiding = { layout: { duration: T_TRAVEL, ease: EASE_TRAVEL, delay: 0.07 } };

const buttonClass = cn(
  "relative grid size-10 shrink-0 touch-manipulation place-items-center rounded-[10px] text-dl-ink-primary outline-none",
  "bg-[rgb(var(--dl-shadow-ink)/0.06)] hover:bg-[rgb(var(--dl-shadow-ink)/0.1)]",
  "transition-[background-color,opacity,transform] motion-reduce:transition-none duration-dl-press ease-dl-press active:scale-[0.97]",
  "before:absolute before:-inset-0.5 before:content-['']",
  "dl-focus-ring aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:bg-[rgb(var(--dl-shadow-ink)/0.06)]",
  "disabled:pointer-events-none disabled:opacity-35",
);

export function PrecisionStepper({
  value,
  defaultValue,
  onValueChange,
  min = 0,
  max = 999,
  step = 1,
  unit,
  showUnit = true,
  disabled = false,
  className,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  decrementLabel = "Decrease",
  incrementLabel = "Increase",
}: PrecisionStepperProps) {
  const reduced = useReducedMotion();
  const spinId = useId();
  const clamp = useCallback((n: number) => Math.min(max, Math.max(min, Math.round(n))), [min, max]);
  const controlled = value !== undefined;
  const [inner, setInner] = useState(() => clamp(defaultValue ?? min));
  const current = clamp(controlled ? value : inner);

  const live = useRef({ current, min, max, step, controlled, onValueChange, clamp });
  useIsomorphicLayoutEffect(() => {
    live.current = { current, min, max, step, controlled, onValueChange, clamp };
  });

  const field = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [typedValue, setTypedValue] = useState<number | null>(null);
  const focused = useRef(false);
  const viaPointer = useRef(false);
  const [ring, setRing] = useState(false);
  const maxLength = String(Math.max(Math.abs(min), Math.abs(max))).length;
  const sanitize = (raw: string) => {
    const negative = min < 0 && raw.trimStart().startsWith("-");
    return (negative ? "-" : "") + raw.replace(/\D/g, "").slice(0, maxLength);
  };

  const nudgeY = useMotionValue(0);
  const nudged = useRef(false);
  useEffect(() => {
    nudged.current = false;
  }, [current]);

  const nudge = useCallback(
    (dir: 1 | -1) => {
      if (nudged.current || reduced) return;
      nudged.current = true;
      animate(nudgeY, [0, dir > 0 ? -2 : 2, 0], { duration: T_TRAVEL, ease: EASE_TRAVEL, times: [0, 0.4, 1] });
    },
    [nudgeY, reduced],
  );

  const setValueTo = useCallback((next: number, typed: boolean) => {
    const s = live.current;
    if (next === s.current) return false;
    live.current = { ...s, current: next };
    setTypedValue(typed ? next : null);
    if (!s.controlled) setInner(next);
    s.onValueChange?.(next);
    return true;
  }, []);

  const stepBy = useCallback(
    (dir: 1 | -1, amount = 1) => {
      const s = live.current;
      const next = s.clamp(s.current + dir * amount * s.step);
      if (next === s.current) {
        nudge(dir);
        return false;
      }
      return setValueTo(next, false);
    },
    [nudge, setValueTo],
  );

  const commitDraft = useCallback(() => {
    if (!editing) return;
    setEditing(false);
    if (!/^-?\d+$/.test(draft)) return;
    setValueTo(live.current.clamp(parseInt(draft, 10)), true);
  }, [editing, draft, setValueTo]);

  const beginEdit = () => {
    if (disabled || editing) return;
    setDraft(String(live.current.current));
    setEditing(true);
  };

  useEffect(() => {
    if (!editing || focused.current) return;
    const lapse = window.setTimeout(() => setEditing(false), 1800);
    return () => window.clearTimeout(lapse);
  }, [editing, draft]);

  const holdTimer = useRef<number | undefined>(undefined);
  const stopHold = useCallback(() => {
    window.clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
  }, []);
  useEffect(() => stopHold, [stopHold]);

  const startHold = useCallback(
    (dir: 1 | -1) => {
      stopHold();
      if (!stepBy(dir)) return;
      let steps = 1;
      const tick = () => {
        if (!stepBy(dir)) return stopHold();
        steps += 1;
        holdTimer.current = window.setTimeout(tick, steps > 9 ? HOLD_FAST : HOLD_INTERVAL);
      };
      holdTimer.current = window.setTimeout(tick, HOLD_DELAY);
    },
    [stepBy, stopHold],
  );

  const pressProps = (dir: 1 | -1) => ({
    onMouseDown: (event: ReactMouseEvent) => event.preventDefault(),
    onPointerDown: (event: ReactPointerEvent) => {
      if (disabled || event.button !== 0) return;
      commitDraft();
      startHold(dir);
    },
    onPointerUp: stopHold,
    onPointerCancel: stopHold,
    onPointerLeave: stopHold,
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (disabled || event.detail !== 0) return;
      commitDraft();
      stepBy(dir);
    },
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || event.nativeEvent.isComposing) return;
    const move = (dir: 1 | -1, amount = 1) => {
      event.preventDefault();
      stopHold();
      commitDraft();
      stepBy(dir, amount);
    };
    switch (event.key) {
      case "Enter":
        if (editing) {
          event.preventDefault();
          commitDraft();
        }
        return;
      case "Escape":
        if (editing) {
          event.preventDefault();
          event.stopPropagation();
          setEditing(false);
        }
        return;
      case "ArrowUp":
        return move(1);
      case "ArrowDown":
        return move(-1);
      case "PageUp":
        return move(1, 10);
      case "PageDown":
        return move(-1, 10);
      case "Home":
      case "End": {
        event.preventDefault();
        const to = event.key === "Home" ? min : max;
        commitDraft();
        const from = live.current.current;
        if (to === from) return nudge(event.key === "Home" ? -1 : 1);
        stepBy(to > from ? 1 : -1, Math.abs(to - from) / step);
        return;
      }
      default:
        if (!editing && /^\d$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.currentTarget.select();
          setDraft(String(live.current.current));
          setEditing(true);
        }
    }
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (!editing) setEditing(true);
    setDraft(sanitize(event.target.value));
  };

  const onFocus = (event: FocusEvent<HTMLInputElement>) => {
    focused.current = true;
    setRing(!viaPointer.current);
    viaPointer.current = false;
    beginEdit();
    event.currentTarget.select();
  };

  const onBlur = () => {
    focused.current = false;
    viaPointer.current = false;
    setRing(false);
    commitDraft();
  };

  const onBoxMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    const input = field.current;
    if (disabled || !input || event.button !== 0) return;
    if (editing && document.activeElement === input) return;
    event.preventDefault();
    viaPointer.current = true;
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    else viaPointer.current = false;
    beginEdit();
    input.select();
  };

  const digits = String(Math.abs(current)).split("").map(Number);
  const places = digits.map((digit, i) => ({ digit, place: digits.length - 1 - i }));
  const text = unit && showUnit ? `${current} ${unit}` : String(current);
  const atMin = current <= min;
  const atMax = current >= max;
  const columns = columnMotion(reduced);
  const unitFx = unitMotion(reduced);

  return (
    <MotionConfig reducedMotion="user" transition={unit && !showUnit ? layoutTransitionHiding : layoutTransition}>
      <div id={id} className={cn("inline-flex items-center gap-1.5", className)}>
        <motion.span layout="position" className="flex">
          <button
            type="button"
            tabIndex={-1}
            aria-label={decrementLabel}
            aria-controls={spinId}
            aria-disabled={atMin || undefined}
            disabled={disabled}
            className={buttonClass}
            {...pressProps(-1)}
          >
            <Minus aria-hidden="true" className="size-4" strokeWidth={1.75} />
          </button>
        </motion.span>
        <motion.div
          layout="position"
          data-editing={editing || undefined}
          data-ring={ring || undefined}
          onMouseDown={onBoxMouseDown}
          className={cn(
            "flex h-10 min-w-14 select-none items-center justify-center rounded-[10px] px-3 outline-none",
            "font-sans text-[15px] font-medium tabular-nums text-dl-ink-primary",
            "data-[ring]:outline-2 data-[ring]:outline-offset-2 data-[ring]:outline-transparent data-[ring]:shadow-[var(--dl-focus-ring)]",
            disabled && "opacity-55",
          )}
        >
          <motion.span style={{ y: nudgeY }} className="relative flex items-center">
            <span className="relative inline-grid">
              <span className={cn("flex [grid-area:1/1]", editing && "opacity-0")}>
                <AnimatePresence initial={false} mode="popLayout">
                  {current < 0 && (
                    <motion.span key="sign" layout="position" aria-hidden="true" className="block leading-[28px]" {...columns}>
                      −
                    </motion.span>
                  )}
                  {places.map(({ digit, place }) => (
                    <motion.span key={`place-${place}`} layout="position" className="block" {...columns}>
                      <Roller digit={digit} instant={typedValue === current} />
                    </motion.span>
                  ))}
                </AnimatePresence>
              </span>
              {editing && (
                <span aria-hidden="true" className="invisible whitespace-pre text-center leading-[28px] [grid-area:1/1]">
                  {draft || "\u200b"}
                </span>
              )}
              <input
                ref={field}
                id={spinId}
                role="spinbutton"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                tabIndex={disabled ? -1 : 0}
                readOnly={disabled}
                aria-label={ariaLabel}
                aria-labelledby={ariaLabelledBy}
                aria-valuenow={current}
                aria-valuemin={min}
                aria-valuemax={max}
                aria-valuetext={text}
                aria-disabled={disabled || undefined}
                value={editing ? draft : String(current)}
                onChange={onChange}
                onFocus={onFocus}
                onBlur={onBlur}
                onKeyDown={onKeyDown}
                className={cn(
                  "absolute inset-0 size-full min-w-0 cursor-text border-0 bg-transparent p-0 text-center outline-none",
                  "[font:inherit] leading-[28px] tabular-nums",
                  editing
                    ? "text-dl-ink-primary caret-dl-ink-primary selection:bg-[rgb(var(--dl-shadow-ink)/0.12)]"
                    : "text-transparent caret-transparent selection:bg-transparent",
                )}
              />
            </span>
            <AnimatePresence initial={false} mode="popLayout">
              {unit && showUnit && (
                <motion.span
                  key="unit"
                  layout="position"
                  aria-hidden="true"
                  className="block pl-1.5 leading-[28px] text-dl-ink-muted"
                  {...unitFx}
                >
                  {unit}
                </motion.span>
              )}
            </AnimatePresence>
          </motion.span>
        </motion.div>
        <motion.span layout="position" className="flex">
          <button
            type="button"
            tabIndex={-1}
            aria-label={incrementLabel}
            aria-controls={spinId}
            aria-disabled={atMax || undefined}
            disabled={disabled}
            className={buttonClass}
            {...pressProps(1)}
          >
            <Plus aria-hidden="true" className="size-4" strokeWidth={1.75} />
          </button>
        </motion.span>
      </div>
    </MotionConfig>
  );
}
