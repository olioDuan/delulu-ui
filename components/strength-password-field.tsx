"use client";

import { ArrowBigUp, Check } from "lucide-react";
import { motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

export interface PasswordRule {
  id: string;
  label: string;
  test: (password: string) => boolean;
}

export const PASSWORD_RULES: readonly PasswordRule[] = [
  { id: "length", label: "8+ chars", test: p => p.length >= 8 },
  { id: "case", label: "Mixed case", test: p => /\p{Ll}/u.test(p) && /\p{Lu}/u.test(p) },
  { id: "number", label: "Number", test: p => /\p{N}/u.test(p) },
  { id: "symbol", label: "Symbol", test: p => /[^\p{L}\p{N}]/u.test(p) },
];

export interface StrengthPasswordFieldProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Rules shown under the field, one meter segment each. Defaults to {@link PASSWORD_RULES}. */
  rules?: readonly PasswordRule[];
  placeholder?: string;
  /** Text next to the check once every rule is met. */
  successLabel?: string;
  /** Milliseconds without typing before a single missing rule is flagged. */
  nudgeAfter?: number;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  "aria-label"?: string;
}

const SEGMENT_GAP = 8;
const EASE_CSS = `cubic-bezier(${EASE_TRAVEL.join(", ")})`;

function EyeIcon({ hidden }: { hidden: boolean }) {
  const reduced = useReducedMotion();
  const transition = reduced ? { duration: 0 } : { duration: T_PRESS, ease: EASE_PRESS };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
      <circle cx="12" cy="12" r="3" />
      <motion.path d="M4 4 20 20" stroke="var(--dl-bg-canvas)" strokeWidth="5" initial={false}
        animate={{ pathLength: hidden ? 1 : 0, opacity: hidden ? 1 : 0 }} transition={transition} />
      <motion.path d="M4 4 20 20" initial={false}
        animate={{ pathLength: hidden ? 1 : 0, opacity: hidden ? 1 : 0 }} transition={transition} />
    </svg>
  );
}

export function StrengthPasswordField({
  value: valueProp,
  defaultValue = "",
  onValueChange,
  rules = PASSWORD_RULES,
  placeholder = "New password",
  successLabel = "Strong password",
  nudgeAfter = 900,
  disabled = false,
  className,
  id,
  name,
  ...aria
}: StrengthPasswordFieldProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const listId = `${uid}-rules`;
  const [inner, setInner] = useState(defaultValue);
  const value = valueProp ?? inner;
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const setValue = useCallback((next: string) => {
    if (valueProp === undefined) setInner(next);
    onValueChange?.(next);
  }, [valueProp, onValueChange]);

  const met = rules.map(rule => rule.test(value));
  const metCount = met.filter(Boolean).length;
  const strong = value !== "" && metCount === rules.length;
  const missingOne = value !== "" && metCount === rules.length - 1;

  const [seen, setSeen] = useState(value);
  const [paused, setPaused] = useState(false);
  if (seen !== value) {
    setSeen(value);
    setPaused(false);
  }
  useEffect(() => {
    if (paused || !missingOne) return;
    const timer = window.setTimeout(() => setPaused(true), nudgeAfter);
    return () => window.clearTimeout(timer);
  }, [paused, missingOne, nudgeAfter, value]);
  const nudge = missingOne && paused;

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setValue(event.target.value);
  }
  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(event.getModifierState("CapsLock"));
  }

  const fill = reduced ? "0s" : `${T_ENTER}s`;
  const ease = "cubic-bezier(0.25, 0.8, 0.25, 1)";
  const wipe = reduced ? "0s" : `${T_TRAVEL}s`;

  return (
    <div className={cn("w-[300px] max-w-full font-sans", className)}>
      <div
        className={cn(
          "relative flex h-10 items-center rounded-[10px] bg-dl-canvas pr-1.5 pl-3.5 shadow-dl-border-rest",
          "transition-shadow duration-dl-press ease-dl-press has-[input:focus]:shadow-[var(--dl-focus-ring)]",
          disabled && "opacity-60",
        )}
      >
        <input
          id={id}
          name={name}
          type={shown ? "text" : "password"}
          value={value}
          onChange={onChange}
          onKeyDown={onKey}
          onKeyUp={onKey}
          onBlur={() => {
            setCapsLock(false);
            setPaused(true);
          }}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label={aria["aria-label"] ?? placeholder}
          aria-describedby={listId}
          aria-invalid={nudge || undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-dl-ink-primary outline-none placeholder:text-dl-ink-faint sm:text-[14px]"
        />
        <span
          aria-hidden="true"
          data-caps=""
          className="mr-0.5 flex size-5 shrink-0 items-center justify-center text-dl-ink-primary"
          style={{
            opacity: capsLock ? 1 : 0,
            transform: capsLock || reduced ? "none" : "translateY(3px) scale(0.8)",
            transition: `opacity ${reduced ? 0 : T_PRESS}s ${ease}, transform ${reduced ? 0 : T_PRESS}s ${ease}`,
          }}
        >
          <ArrowBigUp size={18} strokeWidth={1.5} fill="currentColor" />
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          onClick={() => setShown(s => !s)}
          className={cn(
            "dl-focus-ring flex size-7 shrink-0 items-center justify-center rounded-[7px] text-dl-ink-muted outline-none",
            "transition-[color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:text-dl-ink-primary active:scale-[0.94]",
          )}
        >
          <EyeIcon hidden={shown} />
        </button>
      </div>
      <span role="status" className="sr-only">
        {capsLock ? "Caps Lock is on" : strong ? successLabel : ""}
      </span>

      <div className="relative mt-1.5">
        <div className="relative h-[3px]" aria-hidden="true">
          <div className="grid h-full" style={{ gridTemplateColumns: `repeat(${rules.length}, minmax(0, 1fr))`, columnGap: SEGMENT_GAP }}>
            {rules.map((rule, i) => {
              const flagged = nudge && !met[i];
              return (
                <span key={rule.id} data-segment="" data-met={met[i] || undefined} className="relative overflow-hidden rounded-full bg-[rgb(var(--dl-shadow-ink)/0.12)]">
                  <span
                    className="absolute inset-0 origin-left rounded-full"
                    style={{
                      background: flagged ? "var(--dl-status-danger)" : "var(--dl-ink-primary)",
                      transform: met[i] || flagged ? "scaleX(1)" : "scaleX(0)",
                      transition: `transform ${fill} ${ease}, background-color ${fill} ${ease}`,
                    }}
                  />
                </span>
              );
            })}
          </div>
          <span
            data-strong={strong || undefined}
            className="absolute inset-0 rounded-full bg-dl-success"
            style={{
              clipPath: strong ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
              transition: `clip-path ${wipe} cubic-bezier(0.45, 0, 0.1, 1)`,
            }}
          />
        </div>

        <div className="relative mt-1.5 h-4">
          <ul
            id={listId}
            className="absolute inset-0 grid"
            style={{
              gridTemplateColumns: `repeat(${rules.length}, minmax(0, 1fr))`,
              columnGap: SEGMENT_GAP,
              opacity: strong ? 0 : 1,
              transform: strong && !reduced ? "translateY(-3px)" : "none",
              transition: `opacity ${reduced ? 0 : T_PRESS}s ${EASE_CSS}, transform ${reduced ? 0 : T_ENTER}s ${ease}`,
            }}
          >
            {rules.map((rule, i) => (
              <li
                key={rule.id}
                data-rule={rule.id}
                data-met={met[i] || undefined}
                className="truncate text-[12px] leading-4 whitespace-nowrap"
                style={{
                  color: met[i] ? "var(--dl-ink-primary)" : nudge ? "var(--dl-status-danger)" : "var(--dl-ink-faint)",
                  transition: `color ${fill} ${ease}`,
                }}
              >
                {rule.label}
                <span className="sr-only">{met[i] ? ", met" : ", not met"}</span>
              </li>
            ))}
          </ul>
          <motion.div
            aria-hidden="true"
            className="absolute inset-0 flex items-center gap-1.5 text-[13px] leading-4 text-dl-ink-primary"
            initial={false}
            animate={{ opacity: strong ? 1 : 0, y: strong || reduced ? 0 : 3 }}
            transition={reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER, delay: strong ? 0.1 : 0 }}
          >
            <Check size={14} strokeWidth={2.5} className="text-dl-success" />
            {successLabel}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
