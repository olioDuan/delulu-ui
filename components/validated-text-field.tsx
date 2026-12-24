"use client";

import { ChevronDown, CircleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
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
  T_MICRO,
  T_PRESS,
  T_TRAVEL,
  easeMicro,
} from "@/lib/motion-tokens";
import { MODES, TAKEN_MESSAGE, sampleIsTaken, localError, type FieldMode } from "./validated-text-field/rules";

export type { FieldMode } from "./validated-text-field/rules";
export { sampleIsTaken, localError } from "./validated-text-field/rules";

export interface ValidatedTextFieldProps {
  /** `email` or `handle`. Leave out for an uncontrolled field. */
  mode?: FieldMode;
  defaultMode?: FieldMode;
  onModeChange?: (mode: FieldMode) => void;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Resolves `true` when the handle is already used. Defaults to a sample lookup. */
  isTaken?: (handle: string) => Promise<boolean>;
  /** Wait after the last keystroke before a handle is looked up. */
  debounceMs?: number;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}

const ROW = 32;
const PICK_HOLD_MS = T_PRESS * 1000;

function Check({ delay = 0 }: { delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="text-dl-success">
      <motion.path
        d="M3.5 8.5 6.75 11.5 12.5 4.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: reduced ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={reduced ? { duration: 0 } : { duration: T_MICRO, ease: easeMicro, delay }}
      />
    </svg>
  );
}

function Spinner() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"
      className="text-dl-ink-muted motion-safe:animate-spin">
      <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
      <path d="M12.25 7A5.25 5.25 0 0 0 7 1.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

type Status = "idle" | "checking" | "valid" | "error";

interface Ghost {
  key: number;
  text: string;
  faint: boolean;
}

export function ValidatedTextField({
  mode: modeProp,
  defaultMode = "email",
  onModeChange,
  value: valueProp,
  defaultValue = "",
  onValueChange,
  isTaken = sampleIsTaken,
  debounceMs = 350,
  disabled = false,
  className,
  id,
  ...aria
}: ValidatedTextFieldProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const listId = `${uid}-list`;
  const messageId = `${uid}-message`;

  const [modeInner, setModeInner] = useState(defaultMode);
  const mode = modeProp ?? modeInner;
  const modeIndex = MODES.findIndex(m => m.mode === mode);
  const config = MODES[modeIndex];
  const [valueInner, setValueInner] = useState(defaultValue);
  const value = valueProp ?? valueInner;

  const setValue = useCallback((next: string) => {
    if (valueProp === undefined) setValueInner(next);
    onValueChange?.(next);
  }, [valueProp, onValueChange]);

  const [commit, setCommit] = useState<{ mode: FieldMode; value: string } | null>(null);
  const [checked, setChecked] = useState<{ value: string; taken: boolean } | null>(null);
  const local = value ? localError(mode, value) : null;
  let status: Status = "idle";
  let message: string | null = null;
  if (value) {
    if (local) {
      if (commit && commit.mode === mode && commit.value === value) {
        status = "error";
        message = local;
      }
    } else if (mode === "email") {
      status = "valid";
    } else if (checked && checked.value === value) {
      status = checked.taken ? "error" : "valid";
      if (checked.taken) message = TAKEN_MESSAGE;
    } else {
      status = "checking";
    }
  }

  const pending = useRef<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const lookup = useCallback((handle: string) => {
    if (pending.current === handle) return;
    pending.current = handle;
    const land = (taken: boolean) => {
      if (pending.current === handle) pending.current = null;
      if (alive.current) setChecked({ value: handle, taken });
    };
    isTaken(handle).then(land, () => land(false));
  }, [isTaken]);
  useEffect(() => {
    if (mode !== "handle" || !value || local || checked?.value === value) return;
    const timer = window.setTimeout(() => lookup(value), debounceMs);
    return () => window.clearTimeout(timer);
  }, [mode, value, local, checked, debounceMs, lookup]);

  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const slot = useRef<HTMLDivElement>(null);

  function commitNow() {
    if (!value) return;
    setCommit({ mode, value });
    if (mode === "handle" && !local && checked?.value !== value) lookup(value);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    let next = event.target.value.replace(/\s/g, "");
    if (mode === "handle") next = next.toLowerCase();
    setCommit(null);
    setValue(next);
  }

  const [openInner, setOpen] = useState(false);
  const open = openInner && !disabled;
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const [direction, setDirection] = useState(1);

  const selectMode = useCallback((next: FieldMode) => {
    if (next === mode) return;
    setDirection(MODES.findIndex(m => m.mode === next) > modeIndex ? 1 : -1);
    if (modeProp === undefined) setModeInner(next);
    onModeChange?.(next);
    setValue("");
  }, [mode, modeIndex, modeProp, onModeChange, setValue]);

  const openList = useCallback((at?: number) => {
    window.clearTimeout(closeTimer.current);
    setActive(at ?? modeIndex);
    setPicked(false);
    setOpen(true);
  }, [modeIndex]);

  const closeList = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpen(false);
  }, []);

  const pick = useCallback((index: number, trusted: boolean) => {
    if (!open) return;
    setActive(index);
    setPicked(true);
    selectMode(MODES[index].mode);
    if (trusted) input.current?.focus({ preventScroll: true });
    window.clearTimeout(closeTimer.current);
    if (reduced) setOpen(false);
    else closeTimer.current = window.setTimeout(() => setOpen(false), PICK_HOLD_MS);
  }, [open, reduced, selectMode]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) closeList();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, closeList]);

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    const last = MODES.length - 1;
    const move = (index: number) => {
      event.preventDefault();
      if (open) setActive(Math.max(0, Math.min(last, index)));
      else openList(Math.max(0, Math.min(last, index)));
    };
    switch (event.key) {
      case "ArrowDown":
        if (!open) { event.preventDefault(); openList(); } else move(active + 1);
        break;
      case "ArrowUp":
        if (!open) { event.preventDefault(); openList(); } else move(active - 1);
        break;
      case "Home": move(0); break;
      case "End": move(last); break;
      case "Escape":
        if (open) { event.preventDefault(); event.stopPropagation(); closeList(); }
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) pick(active < 0 ? modeIndex : active, true);
        else openList();
        break;
      case "Tab":
        if (open) closeList();
        break;
    }
  }

  const [prev, setPrev] = useState({ mode, value });
  const [ghost, setGhost] = useState<Ghost | null>(null);
  if (prev.mode !== mode) {
    setPrev({ mode, value });
    if (!reduced) {
      const old = MODES.find(m => m.mode === prev.mode)!;
      setGhost(g => ({ key: (g?.key ?? 0) + 1, text: prev.value || old.placeholder, faint: !prev.value }));
    }
  } else if (prev.value !== value) {
    setPrev({ mode, value });
  }
  const lastMode = useRef(mode);
  useLayoutEffect(() => {
    if (lastMode.current === mode) return;
    lastMode.current = mode;
    const el = slot.current;
    if (reduced || !el || typeof el.animate !== "function") return;
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T_TRAVEL * 1000, easing: "cubic-bezier(0.45, 0, 0.1, 1)" });
  }, [mode, reduced]);

  const rollY = reduced ? 0 : 14;
  const pop = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.96 },
    animate: { opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } },
    exit: { opacity: 0, scale: reduced ? 1 : 0.96, transition: { duration: T_EXIT, ease: EASE_EXIT } },
  };
  const invalid = status === "error";

  return (
    <div ref={root} className={cn("w-[280px] max-w-full font-sans text-[14px]", className)}>
      <div
        data-status={status}
        className={cn(
          "relative flex h-[38px] items-center rounded-[10px] bg-dl-canvas p-[3px] transition-shadow duration-dl-press ease-dl-press",
          invalid
            ? "shadow-[inset_0_0_0_1px_var(--dl-status-danger),0_1px_2px_0_rgb(0_0_0/0.04)]"
            : "shadow-dl-border-rest has-[input:focus]:shadow-[var(--dl-focus-ring)]",
          disabled && "opacity-60",
        )}
      >
        <button
          ref={trigger}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && active >= 0 ? `${uid}-opt-${active}` : undefined}
          aria-label={`Input type, ${config.name}`}
          onClick={event => {
            if (open) { closeList(); return; }
            if (event.isTrusted) trigger.current?.focus({ preventScroll: true });
            openList();
          }}
          onKeyDown={onTriggerKeyDown}
          onKeyUp={event => { if (event.key === " ") event.preventDefault(); }}
          onBlur={event => {
            if (!root.current?.contains(event.relatedTarget as Node | null)) closeList();
          }}
          className="dl-focus-ring flex h-8 w-[62px] shrink-0 items-center justify-between rounded-[7px] bg-[rgb(var(--dl-shadow-ink)/0.06)] pr-1.5 pl-2.5 text-[13px] font-medium text-dl-ink-secondary outline-none transition-[color,background-color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.09)] hover:text-dl-ink-primary disabled:pointer-events-none motion-safe:active:scale-[.97]"
        >
          <span className="relative h-4 min-w-0 flex-1 overflow-hidden">
            <AnimatePresence initial={false} custom={direction}>
              <motion.span
                key={mode}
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
                className="absolute inset-0 flex items-center leading-4 whitespace-nowrap"
              >
                {config.label}
              </motion.span>
            </AnimatePresence>
          </span>
          <motion.span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center text-dl-ink-muted"
            animate={{ rotate: open && !reduced ? 180 : 0 }}
            initial={false}
            transition={{ duration: reduced ? T_PRESS : T_ENTER, ease: EASE_ENTER }}>
            <ChevronDown size={14} />
          </motion.span>
        </button>

        <div ref={slot} className="relative h-8 min-w-0 flex-1">
          <input
            ref={input}
            id={id}
            type={mode === "email" ? "email" : "text"}
            inputMode={mode === "email" ? "email" : "text"}
            value={value}
            disabled={disabled}
            onChange={onChange}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) commitNow();
            }}
            onBlur={event => {
              if (!root.current?.contains(event.relatedTarget as Node | null)) commitNow();
            }}
            placeholder={config.placeholder}
            aria-label={aria["aria-label"] ?? config.name}
            aria-invalid={invalid || undefined}
            aria-describedby={messageId}
            autoCapitalize="none"
            autoComplete={mode === "email" ? "email" : "off"}
            autoCorrect="off"
            spellCheck={false}
            className="h-8 w-full min-w-0 bg-transparent pr-1 pl-2.5 text-[14px] text-dl-ink-primary outline-none placeholder:text-dl-ink-faint"
          />
          <AnimatePresence>
            {ghost && (
              <motion.span
                key={ghost.key}
                aria-hidden="true"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0, transition: { duration: T_TRAVEL, ease: EASE_TRAVEL } }}
                onAnimationComplete={() => setGhost(g => (g?.key === ghost.key ? null : g))}
                className={cn("pointer-events-none absolute inset-y-0 right-1 left-0 flex items-center truncate pl-2.5 text-[14px]",
                  ghost.faint ? "text-dl-ink-faint" : "text-dl-ink-primary")}
              >
                <span className="truncate">{ghost.text}</span>
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="relative size-8 shrink-0" aria-hidden="true">
          <AnimatePresence initial={false}>
            {(status === "valid" || status === "checking") && (
              <motion.span
                key={status}
                className="absolute inset-0 flex items-center justify-center"
                initial={{ opacity: 0, scale: reduced ? 1 : 0.7 }}
                animate={{ opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
                exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              >
                {status === "valid" ? <Check /> : <Spinner />}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {open && (
            <motion.div
              id={listId}
              role="listbox"
              aria-label="Input type"
              initial={pop.initial}
              animate={pop.animate}
              exit={pop.exit}
              onMouseDown={event => event.preventDefault()}
              className="absolute top-full left-0 z-30 mt-1.5 w-[112px] origin-top-left rounded-[12px] bg-dl-canvas p-1 shadow-dl-overlay-float"
            >
              <div className="relative">
                <motion.div aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 rounded-[8px] bg-dl-subtle"
                  style={{ height: ROW }}
                  initial={{ y: Math.max(active, 0) * ROW, opacity: 0 }}
                  animate={{ y: Math.max(active, 0) * ROW, opacity: active >= 0 ? 1 : 0 }}
                  transition={{ duration: T_PRESS, ease: EASE_PRESS }} />
                {MODES.map((option, i) => {
                  const isSelected = option.mode === mode;
                  return (
                    <motion.div
                      key={option.mode}
                      id={`${uid}-opt-${i}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-label={option.name}
                      data-active={active === i || undefined}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER, delay: reduced ? 0 : 0.03 + i * 0.02 }}
                      onPointerMove={() => { if (active !== i) setActive(i); }}
                      onClick={event => pick(i, event.isTrusted)}
                      className="relative flex cursor-default items-center gap-2 rounded-[8px] pr-2 pl-2.5 text-[13px] font-medium text-dl-ink-primary select-none"
                      style={{ height: ROW }}
                    >
                      <span className="min-w-0 flex-1 truncate">{option.label}</span>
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

      <div id={messageId} aria-live="polite" className="relative h-5">
        <AnimatePresence initial={false}>
          {invalid && message && (
            <motion.p
              key={message}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
              exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              className="absolute inset-x-0 top-1.5 flex items-center gap-1.5 px-1 text-[12px] leading-4 text-dl-danger"
            >
              <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2} />
              <span className="min-w-0 truncate">{message}</span>
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
