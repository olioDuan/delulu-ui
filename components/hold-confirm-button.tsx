"use client";

import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { Check, ShieldOff } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { EASE_EXIT, EASE_PRESS, T_EXIT, T_PRESS } from "@/lib/motion-tokens";

export interface HoldConfirmButtonProps
  extends Omit<ComponentPropsWithoutRef<"button">, "children" | "onClick" | "type"> {
  /** Resting label. */
  label?: string;
  /** Label of the confirmed face, shown after a check mark. */
  confirmedLabel?: string;
  /** Small leading icon of the resting face. Pass `null` for none. */
  icon?: ReactNode;
  /** How long the press has to be held, in milliseconds. */
  holdDuration?: number;
  /** How long the confirmed face stays before it resets, in milliseconds. */
  resetDelay?: number;
  /** Read by screen readers as the button's description. */
  hint?: string;
  /** Announced politely once the hold completes. */
  announcement?: string;
  /** Fires once per completed hold, as the flip begins. */
  onConfirm?: () => void;
  /** Fires when the confirmed face has reset back to the resting face. */
  onReset?: () => void;
  /** Changing this value re-arms the button immediately and in place. */
  resetKey?: string | number;
}

type Phase = "idle" | "holding" | "flipping" | "confirmed";

const RADIUS = 22;
const FADE = T_EXIT / 2;
const MICRO = { type: "spring", stiffness: 460, damping: 24 } as const;

const RAMP = 0.15;
const holdEase = (t: number) =>
  t < RAMP ? t * t / (2 * RAMP) / (1 - RAMP / 2) : (t - RAMP / 2) / (1 - RAMP / 2);

const clipFor = (p: number) => `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0 round ${RADIUS}px)`;

function Face({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      {icon}
      {children}
    </span>
  );
}

const iconClass = "size-4 shrink-0";

export function HoldConfirmButton({
  label = "Revoke access",
  confirmedLabel = "Revoked",
  icon,
  holdDuration = 900,
  resetDelay = 1800,
  hint = "Press and hold to confirm",
  announcement = "Access revoked",
  onConfirm,
  onReset,
  resetKey,
  disabled,
  className,
  ...rest
}: HoldConfirmButtonProps) {
  const reduced = !!useReducedMotion();
  const hintId = useId();
  const plate = useRef<HTMLSpanElement>(null);
  const progress = useMotionValue(0);
  const fade = useMotionValue(1);
  const clipPath = useTransform(progress, clipFor);
  const restOpacity = useTransform([progress, fade], ([p, f]: number[]) => (p >= 1 && f >= 1 ? 0 : 1));
  const [confirmed, setConfirmed] = useState(false);
  const [held, setHeld] = useState(false);
  const restIcon = icon === undefined ? <ShieldOff className={iconClass} /> : icon;

  const phase = useRef<Phase>("idle");
  const fill = useRef<AnimationPlaybackControls | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const run = useRef(0);
  const latest = useRef({ onConfirm, onReset, holdDuration, resetDelay, reduced });
  useEffect(() => {
    latest.current = { onConfirm, onReset, holdDuration, resetDelay, reduced };
  });

  const resetPlate = useCallback(() => {
    run.current++;
    window.clearTimeout(timer.current);
    fill.current?.stop();
    fill.current = undefined;
    progress.set(0);
    fade.set(1);
    if (plate.current) animate(plate.current, { rotateX: 0, opacity: 1 }, { duration: 0 });
  }, [fade, progress]);

  useEffect(() => resetPlate, [resetPlate]);

  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    resetPlate();
    phase.current = "idle";
    setHeld(false);
    setConfirmed(false);
  }, [resetKey, resetPlate]);

  async function backToRest(id: number) {
    await animate(fade, 0, { duration: T_PRESS, ease: "linear" });
    if (run.current !== id) return;
    flushSync(() => setConfirmed(false));
    progress.set(0);
    fade.set(1);
    phase.current = "idle";
    latest.current.onReset?.();
  }

  async function confirm() {
    const id = ++run.current;
    phase.current = "flipping";
    setHeld(false);
    latest.current.onConfirm?.();
    const el = plate.current;
    if (!el) return;
    if (latest.current.reduced) {
      await animate(el, { opacity: 0 }, { duration: FADE, ease: "linear" });
      if (run.current !== id) return;
      flushSync(() => setConfirmed(true));
      await animate(el, { opacity: 1 }, { duration: FADE, ease: "linear" });
    } else {
      await animate(el, { rotateX: 90 }, { duration: T_PRESS, ease: EASE_EXIT });
      if (run.current !== id) return;
      flushSync(() => setConfirmed(true));
      await animate(el, { rotateX: [-90, 0] }, MICRO);
    }
    if (run.current !== id) return;
    phase.current = "confirmed";
    timer.current = window.setTimeout(() => void backToRest(id), latest.current.resetDelay);
  }

  function start() {
    if (disabled || phase.current !== "idle") return;
    phase.current = "holding";
    setHeld(true);
    const from = progress.get();
    fill.current?.stop();
    fill.current = animate(progress, 1, {
      duration: (latest.current.holdDuration * (1 - from)) / 1000,
      ease: from === 0 ? holdEase : "linear",
      onComplete: () => {
        if (phase.current === "holding") void confirm();
      },
    });
  }

  function release() {
    if (phase.current !== "holding") return;
    phase.current = "idle";
    setHeld(false);
    fill.current?.stop();
    fill.current = animate(progress, 0, { duration: T_EXIT, ease: EASE_EXIT });
  }

  const holdKey = (key: string) => key === " " || key === "Enter";

  return (
    <span className="relative inline-flex">
      <button
        {...rest}
        type="button"
        disabled={disabled}
        aria-describedby={hintId}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          if (e.isPrimary === false) return;
          start();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") release();
        }}
        onKeyDown={(e) => {
          if (!holdKey(e.key)) return;
          e.preventDefault();
          if (!e.repeat) start();
        }}
        onKeyUp={(e) => {
          if (!holdKey(e.key)) return;
          e.preventDefault();
          release();
        }}
        onBlur={release}
        onContextMenu={(e) => e.preventDefault()}
        className={[
          "group relative inline-flex h-11 cursor-pointer select-none rounded-full text-[15px] font-medium leading-none",
          "text-dl-ink-primary outline-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]",
          "touch-manipulation disabled:cursor-not-allowed disabled:opacity-50",
          className,
        ].filter(Boolean).join(" ")}
      >
        <motion.span
          className="inline-flex h-full rounded-full [perspective:600px]"
          animate={{ scale: held && !reduced ? 0.98 : 1 }}
          transition={{ duration: T_PRESS, ease: EASE_PRESS }}
        >
          <span
            ref={plate}
            className="relative inline-grid h-full place-items-center rounded-full px-6"
          >
            <motion.span
              aria-hidden
              className="absolute inset-0 rounded-full bg-[color-mix(in_srgb,var(--dl-ink-primary)_6%,transparent)]"
              style={{ opacity: restOpacity }}
            />
            <span className="relative [grid-area:1/1]">
              <Face icon={restIcon}>{label}</Face>
            </span>
            <span className="invisible [grid-area:1/1]" aria-hidden>
              <Face icon={<Check className={iconClass} />}>{confirmedLabel}</Face>
            </span>
            <motion.span
              aria-hidden
              data-fill=""
              className="absolute inset-0 flex items-center justify-center rounded-full bg-dl-danger px-6 text-white"
              style={{ clipPath, opacity: fade }}
            >
              {confirmed ? (
                <Face icon={<Check className={iconClass} />}>{confirmedLabel}</Face>
              ) : (
                <Face icon={restIcon}>{label}</Face>
              )}
            </motion.span>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full outline-2 outline-offset-2 outline-transparent group-focus-visible:shadow-[var(--dl-focus-ring)]"
            />
          </span>
        </motion.span>
      </button>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
      <span role="status" aria-live="polite" className="sr-only">
        {confirmed ? announcement : ""}
      </span>
    </span>
  );
}
