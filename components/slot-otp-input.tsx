"use client";

import { Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type SyntheticEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, easeMicro } from "@/lib/motion-tokens";

export interface SlotOtpInputProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Called once each time every cell is filled. */
  onComplete?: (value: string) => void;
  /** Number of cells. A gap opens in the middle when it is even and at least 6. */
  length?: number;
  /** Seconds before Resend turns into a button. */
  resendAfter?: number;
  onResend?: () => void;
  /** Change it to restart the resend countdown from outside. */
  countdownKey?: string | number;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}

const STAGGER = 0.04;
const CELL_W = 44;
const CELL_H = 52;
const GAP = 8;
const GAP_SPLIT = 14;
const RADIUS = 12;
const u = (px: number) => `calc(${px} * var(--u))`;
const EASE_CSS = "cubic-bezier(0.25, 0.8, 0.25, 1)";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function SlotOtpInput({
  value: valueProp,
  defaultValue = "",
  onValueChange,
  onComplete,
  length = 6,
  resendAfter = 30,
  onResend,
  countdownKey,
  disabled = false,
  className,
  id,
  ...aria
}: SlotOtpInputProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState(defaultValue.replace(/\D/g, "").slice(0, length));
  const value = valueProp ?? inner;
  const complete = value.length === length;
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const setValue = useCallback((next: string) => {
    if (valueProp === undefined) setInner(next);
    onValueChange?.(next);
  }, [valueProp, onValueChange]);

  const completeRef = useRef(onComplete);
  useEffect(() => {
    completeRef.current = onComplete;
  });
  const wasComplete = useRef(false);
  useEffect(() => {
    if (complete && !wasComplete.current) completeRef.current?.(value);
    wasComplete.current = complete;
  }, [complete, value]);

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setValue(event.target.value.replace(/\D/g, "").slice(0, length));
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!digits) return;
    event.preventDefault();
    setValue(digits.slice(0, length));
  }
  function keepCaretAtEnd(event: SyntheticEvent<HTMLInputElement>) {
    const el = event.currentTarget;
    const end = el.value.length;
    if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end);
  }

  const [seconds, setSeconds] = useState(resendAfter);
  const [seenKey, setSeenKey] = useState(countdownKey);
  if (seenKey !== countdownKey) {
    setSeenKey(countdownKey);
    setSeconds(resendAfter);
  }
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds(s => s - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const split = length >= 6 && length % 2 === 0 ? length / 2 : 0;
  const activeIndex = focused && !complete && !disabled ? value.length : -1;
  const gapBefore = (i: number): number => (i === 0 ? 0 : i === split ? GAP_SPLIT : GAP);
  const natural = length * CELL_W + Array.from({ length }, (_, i) => gapBefore(i)).reduce((a, b) => a + b, 0);
  const instant = reduced ? "transition-none!" : undefined;

  return (
    <div
      className={cn("flex max-w-full flex-col items-center font-sans", className)}
      style={{ width: natural, containerType: "inline-size" }}
    >
      <div
        data-cells=""
        className="relative flex items-center"
        style={{ "--u": `min(1px, calc(100cqw / ${natural}))` } as CSSProperties}
      >
        {Array.from({ length }, (_, i) => {
          const digit = value[i];
          const active = i === activeIndex;
          const delay = complete && !reduced ? i * STAGGER : 0;
          const dur = complete ? T_ENTER : 0.14;
          const fade = reduced ? undefined : `${dur}s ${EASE_CSS} ${delay}s`;
          return (
            <motion.div
              key={i}
              aria-hidden="true"
              data-cell=""
              data-gap={gapBefore(i)}
              data-filled={digit ? "" : undefined}
              data-active={active || undefined}
              initial={false}
              animate={{ scale: complete && !reduced ? [1, 1.07, 1] : 1 }}
              transition={complete && !reduced
                ? { duration: 0.34, delay, times: [0, 0.45, 1], ease: "easeOut" }
                : { duration: 0 }}
              className="relative shrink-0"
              style={{
                originX: i === 0 ? 0 : i === length - 1 ? 1 : 0.5,
                width: u(CELL_W),
                height: u(CELL_H),
                marginLeft: gapBefore(i) ? u(gapBefore(i)) : undefined,
                ["--r" as string]: u(RADIUS),
              }}
            >
              <span className={cn(
                "absolute inset-0 rounded-[var(--r)] transition-[background-color,box-shadow] duration-dl-press ease-dl-press",
                active
                  ? "bg-dl-canvas shadow-[var(--dl-focus-ring)]"
                  : "bg-[rgb(var(--dl-shadow-ink)/0.07)]",
                disabled && "opacity-60",
              )} />
              <span
                className={cn("absolute inset-0 rounded-[var(--r)] bg-dl-success", instant)}
                style={{ opacity: complete ? 1 : 0, transition: fade && `opacity ${fade}` }}
              />
              <span
                className={cn("absolute inset-0 flex items-center justify-center leading-none font-semibold tabular-nums", instant)}
                style={{
                  fontSize: `max(14px, ${u(20)})`,
                  color: complete ? "#fff" : "var(--dl-ink-primary)",
                  transition: fade && `color ${fade}`,
                }}
              >
                {digit && (
                  <motion.span
                    key={digit + i}
                    initial={reduced ? false : { opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.3, ease: easeMicro }}
                  >
                    {digit}
                  </motion.span>
                )}
              </span>
              {active && !digit && (
                <motion.span
                  aria-hidden="true"
                  className="absolute top-1/2 left-1/2 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-dl-ink-primary"
                  style={{ height: u(24) }}
                  animate={reduced ? undefined : { opacity: [1, 1, 0, 0] }}
                  transition={{ duration: 1.1, repeat: Infinity, times: [0, 0.5, 0.5, 1], ease: "linear" }}
                />
              )}
            </motion.div>
          );
        })}
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          enterKeyHint="done"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          onChange={onChange}
          onPaste={onPaste}
          onSelect={keepCaretAtEnd}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label={aria["aria-label"] ?? "Verification code"}
          className="absolute inset-0 z-10 h-full w-full cursor-text bg-transparent text-[16px] text-transparent caret-transparent opacity-0 outline-none"
        />
      </div>

      <div data-resend-row="" className="relative mt-3 h-5 w-full">
        <span role="status" className="sr-only">{complete ? "Code complete" : ""}</span>
        <AnimatePresence initial={false}>
          {complete ? (
            <motion.span
              key="done"
              aria-hidden="true"
              data-done=""
              className="absolute inset-0 flex items-center justify-center"
              initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.5 }}
              animate={{
                opacity: 1,
                scale: 1,
                transition: reduced
                  ? { duration: 0 }
                  : { duration: 0.42, ease: easeMicro, delay: 4 * STAGGER + 0.2 },
              }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
            >
              <span className="flex size-5 items-center justify-center rounded-full bg-dl-success text-white">
                <Check size={12} strokeWidth={3} />
              </span>
            </motion.span>
          ) : (
            <motion.div
              key="resend"
              className="absolute inset-0 flex items-center justify-center text-[13px] leading-5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER, delay: reduced ? 0 : 0.12 } }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
            >
              <div data-resend="" className="flex items-center">
                <button
                  type="button"
                  disabled={disabled || seconds > 0}
                  onClick={() => {
                    onResend?.();
                    setSeconds(resendAfter);
                  }}
                  className={cn(
                    "dl-focus-ring rounded-[4px] outline-none transition-colors duration-dl-press ease-dl-press",
                    seconds > 0
                      ? "text-dl-ink-muted"
                      : "font-medium text-dl-ink-primary hover:underline hover:underline-offset-2",
                  )}
                >
                  Resend
                </button>
                <span
                  aria-hidden={seconds === 0}
                  className="overflow-hidden text-dl-ink-muted transition-[max-width,margin-left,opacity] motion-reduce:transition-none duration-dl-enter ease-dl-enter"
                  style={{ maxWidth: seconds > 0 ? "4em" : 0, marginLeft: seconds > 0 ? 6 : 0, opacity: seconds > 0 ? 1 : 0 }}
                >
                  <span className="inline-grid tabular-nums">
                    <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                      {clock(resendAfter).replace(/\d/g, "0")}
                    </span>
                    <span data-countdown="" className="col-start-1 row-start-1 text-left tabular-nums">{clock(seconds)}</span>
                  </span>
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
