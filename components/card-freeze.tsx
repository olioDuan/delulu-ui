"use client";

import {
  animate,
  motion,
  motionValue,
  type AnimationPlaybackControls,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_MICRO,
  T_PRESS,
  easeMicro,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { CardNetworkMark, LockIcon, SnowflakeIcon } from "./card-freeze/marks";

export type CardFreezeState = "rest" | "freezing" | "frozen" | "unfreezing";
type LockPhase = "hidden" | "locking" | "locked" | "unlocking";

export interface CardFreezeProps {
  /** Controlled frozen state. */
  frozen?: boolean;
  /** Initial frozen state when uncontrolled. */
  defaultFrozen?: boolean;
  /** Called when the user toggles the freeze button. */
  onFrozenChange?: (frozen: boolean) => void;
  /** Card brand label (top-left). Defaults to `"Delulu"`. */
  brand?: string;
  /** Card last four digits (bottom-left). Defaults to `"4242"`. */
  last4?: string;
  /** Disables the freeze button. */
  disabled?: boolean;
  className?: string;
  /** Accessible label for the group. */
  "aria-label"?: string;
}

const CARD_W = 292;
const CARD_H = 178;
const ARC_CX = 292;
const ARC_CY = 188;
const MAX_R = 356;
const ARC_STEPS = 108;

const FREEZE_DURATION = 0.56;
const UNFREEZE_DURATION = 0.3;
const MIN_REVERSAL_DURATION = 0.12;
const LOCK_SETTLE_MS = 75;
const UNLOCK_LEAD_MS = 115;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function frostClipPath(radius: number, grainScale = 1, phase = 0): string {
  if (radius <= 0.5) return `circle(0px at ${ARC_CX}px ${ARC_CY}px)`;
  if (radius >= MAX_R - 0.5) return "none";
  const envelope = clamp(radius / 18, 0, 1) * clamp((MAX_R - radius) / 14, 0, 1);
  const start = 0.94 * Math.PI;
  const span = 0.62 * Math.PI;
  const pts: string[] = [`${ARC_CX + 16}px ${ARC_CY + 16}px`];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const theta = start + (span * i) / ARC_STEPS;
    const crystal =
      (Math.sin(i * 1.9 + phase) * 0.65 +
        Math.cos(i * 4.3 + phase * 0.7) * 0.55 +
        Math.sin(i * 9.7) * 0.35) *
      envelope *
      grainScale;
    const rr = Math.max(0, radius + crystal);
    const x = (ARC_CX + rr * Math.cos(theta)).toFixed(1);
    const y = (ARC_CY + rr * Math.sin(theta)).toFixed(1);
    pts.push(`${x}px ${y}px`);
  }
  return `polygon(${pts.join(", ")})`;
}

export function CardFreeze({
  frozen: frozenProp,
  defaultFrozen = false,
  onFrozenChange,
  brand = "Delulu",
  last4 = "4242",
  disabled = false,
  className,
  "aria-label": ariaLabel = "Card",
}: CardFreezeProps) {
  const reduced = useReducedMotion();
  const [innerFrozen, setInnerFrozen] = useState(defaultFrozen);
  const isFrozen = frozenProp ?? innerFrozen;

  const [prevProp, setPrevProp] = useState(frozenProp);
  const [phase, setPhase] = useState<CardFreezeState>(() => (isFrozen ? "frozen" : "rest"));
  const [lockPhase, setLockPhase] = useState<LockPhase>(() => (isFrozen ? "locked" : "hidden"));
  const [announce, setAnnounce] = useState("");

  if (frozenProp !== undefined && frozenProp !== prevProp) {
    setPrevProp(frozenProp);
    setAnnounce(frozenProp ? "Card frozen" : "Card unfrozen");
    if (!reduced) {
      setPhase(frozenProp ? "freezing" : "unfreezing");
      setLockPhase(prev => {
        if (frozenProp) return prev === "unlocking" ? "locked" : "hidden";
        return prev === "locked" || prev === "locking" || prev === "unlocking" ? "unlocking" : "hidden";
      });
    }
  }

  const frostRef = useRef<HTMLDivElement>(null);
  const fringeRef = useRef<HTMLDivElement>(null);
  const [progress] = useState(() => motionValue(isFrozen ? 1 : 0));
  const [frostOpacity] = useState(() => motionValue(isFrozen ? 1 : 0));

  const progressAnim = useRef<AnimationPlaybackControls | null>(null);
  const opacityAnim = useRef<AnimationPlaybackControls | null>(null);
  const timerRef = useRef<number | null>(null);
  const targetRef = useRef(isFrozen);
  const mountedRef = useRef(false);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applyFrostFrame = useCallback(
    (p: number) => {
      const frost = frostRef.current;
      const fringe = fringeRef.current;
      if (!frost) return;
      if (reduced) {
        frost.style.clipPath = "none";
        if (fringe) {
          fringe.style.clipPath = "none";
          fringe.style.opacity = "0";
        }
        return;
      }
      const r = p * MAX_R;
      frost.style.clipPath = frostClipPath(r, 1, 0);
      frost.style.opacity = r <= 0.5 ? "0" : "1";
      if (fringe) {
        const spreading = r > 0.5 && r < MAX_R - 0.5;
        fringe.style.clipPath = spreading ? frostClipPath(r + 2.0, 1.2, 1.9) : `circle(0px at ${ARC_CX}px ${ARC_CY}px)`;
        fringe.style.opacity = spreading ? "1" : "0";
      }
    },
    [reduced],
  );

  useEffect(() => {
    applyFrostFrame(progress.get());
    if (reduced && frostRef.current) {
      frostRef.current.style.opacity = String(frostOpacity.get());
    }
    const unsubProgress = progress.on("change", v => applyFrostFrame(v));
    const unsubOpacity = frostOpacity.on("change", v => {
      if (reduced && frostRef.current) frostRef.current.style.opacity = String(v);
    });
    return () => {
      unsubProgress();
      unsubOpacity();
    };
  }, [applyFrostFrame, frostOpacity, progress, reduced]);

  useEffect(() => {
    progressAnim.current?.stop();
    opacityAnim.current?.stop();
    clearPendingTimer();
    const target = targetRef.current;
    if (reduced) {
      progress.set(target ? 1 : 0);
      frostOpacity.set(target ? 1 : 0);
    } else {
      frostOpacity.set(1);
      progress.set(target ? 1 : 0);
    }
  }, [clearPendingTimer, frostOpacity, progress, reduced]);

  const runFreezeMotion = useCallback(() => {
    clearPendingTimer();
    progressAnim.current?.stop();
    opacityAnim.current?.stop();

    if (reduced) {
      progress.set(1);
      opacityAnim.current = animate(frostOpacity, 1, { duration: T_ENTER, ease: EASE_ENTER });
      return;
    }

    const current = progress.get();
    if (current >= 0.995) {
      progress.set(1);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (!targetRef.current) return;
        setPhase("frozen");
        setLockPhase("locked");
      }, 0);
      return;
    }

    const duration = Math.max(MIN_REVERSAL_DURATION, (1 - current) * FREEZE_DURATION);
    const controls = animate(progress, 1, { duration, ease: EASE_TRAVEL });
    progressAnim.current = controls;
    controls.then(() => {
      if (progressAnim.current !== controls || !targetRef.current) return;
      progressAnim.current = null;
      setPhase("frozen");
      setLockPhase("locking");
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (targetRef.current) setLockPhase("locked");
      }, LOCK_SETTLE_MS);
    });
  }, [clearPendingTimer, frostOpacity, progress, reduced]);

  const runUnfreezeMotion = useCallback(
    (hadLock: boolean) => {
      clearPendingTimer();
      progressAnim.current?.stop();
      opacityAnim.current?.stop();

      if (reduced) {
        progress.set(0);
        opacityAnim.current = animate(frostOpacity, 0, { duration: T_EXIT, ease: EASE_EXIT });
        return;
      }

      const runRetreat = () => {
        const current = progress.get();
        if (current <= 0.005) {
          progress.set(0);
          setPhase("rest");
          return;
        }
        const duration = Math.max(MIN_REVERSAL_DURATION, current * UNFREEZE_DURATION);
        const controls = animate(progress, 0, { duration, ease: EASE_EXIT });
        progressAnim.current = controls;
        controls.then(() => {
          if (progressAnim.current !== controls || targetRef.current) return;
          progressAnim.current = null;
          setPhase("rest");
        });
      };

      if (hadLock) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          if (targetRef.current) return;
          setLockPhase("hidden");
          runRetreat();
        }, UNLOCK_LEAD_MS);
      } else {
        runRetreat();
      }
    },
    [clearPendingTimer, frostOpacity, progress, reduced],
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      targetRef.current = isFrozen;
      return;
    }
    if (targetRef.current === isFrozen) return;
    targetRef.current = isFrozen;
    if (isFrozen) {
      runFreezeMotion();
    } else {
      runUnfreezeMotion(progress.get() >= 0.995);
    }
  }, [isFrozen, progress, runFreezeMotion, runUnfreezeMotion]);

  useEffect(() => {
    return () => {
      clearPendingTimer();
      progressAnim.current?.stop();
      opacityAnim.current?.stop();
    };
  }, [clearPendingTimer]);

  const setFrozen = useCallback(
    (next: boolean) => {
      if (disabled || next === isFrozen) return;
      if (frozenProp === undefined) {
        setInnerFrozen(next);
        setAnnounce(next ? "Card frozen" : "Card unfrozen");
        if (!reduced) {
          if (next) {
            const atFull = progress.get() >= 0.995;
            setPhase(atFull ? "frozen" : "freezing");
            setLockPhase(atFull ? "locked" : "hidden");
          } else {
            const hadLock = lockPhase === "locked" || lockPhase === "locking" || lockPhase === "unlocking";
            setPhase("unfreezing");
            setLockPhase(hadLock ? "unlocking" : "hidden");
          }
        }
      }
      onFrozenChange?.(next);
    },
    [disabled, frozenProp, isFrozen, lockPhase, onFrozenChange, progress, reduced],
  );

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Escape" && isFrozen) {
      e.preventDefault();
      setFrozen(false);
    }
  }

  const effectivePhase: CardFreezeState = reduced ? (isFrozen ? "frozen" : "rest") : phase;
  const effectiveLock: LockPhase = reduced ? (isFrozen ? "locked" : "hidden") : lockPhase;
  const lockVisible = effectiveLock !== "hidden";
  const lockOpen = effectiveLock === "locking" || effectiveLock === "unlocking";
  const fullyCovered = effectivePhase === "frozen" || effectiveLock === "unlocking";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-state={effectivePhase}
      data-frozen={isFrozen ? "" : undefined}
      className={cn("relative shrink-0 font-sans select-none", className)}
      style={{ width: CARD_W, height: 250 }}
    >
      <div
        className="relative overflow-hidden rounded-[22px]"
        style={{
          width: CARD_W,
          height: CARD_H,
          backgroundColor: fullyCovered ? "#dfe9ee" : "#18181b",
          boxShadow: "0 18px 34px rgb(0 0 0 / 0.16)",
        }}
      >
        <span className="pointer-events-none absolute top-[20px] left-[22px] text-[18px] leading-[22px] font-semibold tracking-[-0.3px] whitespace-nowrap text-[#fafafa]">
          {brand}
        </span>
        <span className="pointer-events-none absolute top-[136px] left-[22px] text-[17px] leading-[21px] font-medium whitespace-nowrap text-[#fafafa] tabular-nums">
          {last4}
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute top-[124px] left-[230px] h-[28px] w-[40px]">
          <CardNetworkMark />
        </span>

        <div
          ref={fringeRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[#dfe9ee]/35"
          style={{ opacity: 0, clipPath: `circle(0px at ${ARC_CX}px ${ARC_CY}px)` }}
        />

        <div
          ref={frostRef}
          aria-hidden="true"
          data-frost-layer=""
          className="pointer-events-none absolute inset-0 bg-[#dfe9ee]"
          style={{
            opacity: isFrozen ? 1 : 0,
            clipPath: isFrozen ? "none" : `circle(0px at ${ARC_CX}px ${ARC_CY}px)`,
          }}
        >
          <span className="absolute top-[20px] left-[22px] text-[18px] leading-[22px] font-semibold tracking-[-0.3px] whitespace-nowrap text-[#7e95a1]">
            {brand}
          </span>
          <span className="absolute top-[136px] left-[22px] text-[17px] leading-[21px] font-medium whitespace-nowrap text-[#7e95a1] tabular-nums">
            {last4}
          </span>
        </div>

        <motion.div
          aria-hidden="true"
          data-lock={effectiveLock}
          className="pointer-events-none absolute top-[118px] left-[226px] flex size-[42px] items-center justify-center rounded-full bg-[#fdfefe]"
          initial={false}
          animate={
            effectiveLock === "unlocking"
              ? { opacity: 0, scale: reduced ? 1 : 0.72 }
              : lockVisible
                ? { opacity: 1, scale: 1 }
                : { opacity: 0, scale: reduced ? 1 : 0 }
          }
          transition={
            reduced
              ? { duration: lockVisible ? T_ENTER : T_EXIT, ease: lockVisible ? EASE_ENTER : EASE_EXIT }
              : effectiveLock === "unlocking"
                ? { duration: UNLOCK_LEAD_MS / 1000, ease: EASE_EXIT }
                : lockVisible
                  ? {
                      scale: { duration: T_MICRO, ease: easeMicro },
                      opacity: { duration: T_ENTER * 0.6, ease: EASE_ENTER },
                    }
                  : { duration: 0 }
          }
        >
          <LockIcon open={lockOpen} reduced={reduced} />
        </motion.div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[22px]"
          style={{ boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.08)" }}
        />
      </div>

      <motion.button
        type="button"
        aria-label="Freeze card"
        aria-pressed={isFrozen}
        disabled={disabled}
        onClick={() => setFrozen(!isFrozen)}
        onKeyDown={handleKeyDown}
        whileTap={reduced || disabled ? undefined : { scale: 0.92 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}
        className={cn(
          "absolute top-[202px] left-[122px] flex size-[48px] cursor-pointer items-center justify-center rounded-full outline-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
          "disabled:cursor-not-allowed disabled:opacity-45",
        )}
        style={{
          backgroundColor: isFrozen ? "#18181b" : "#ffffff",
          color: isFrozen ? "#fafafa" : "#18181b",
          boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.08), 0 4px 6px rgb(0 0 0 / 0.10)",
          transition: `background-color ${T_PRESS}s cubic-bezier(0.2, 0, 0, 1), color ${T_PRESS}s cubic-bezier(0.2, 0, 0, 1)`,
        }}
      >
        <SnowflakeIcon />
      </motion.button>

      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
