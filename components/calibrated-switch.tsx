"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { T_ENTER, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

export interface CalibratedSwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  /**
   * Called with the next value. Return a promise to save it: the switch moves at once, locks and
   * shows a spinner in the thumb until the promise settles, and turns back if it rejects.
   */
  onCheckedChange?: (checked: boolean) => void | Promise<unknown>;
  label: ReactNode;
  /** Shown under a failed save. Receives the value the switch turned back to. */
  errorMessage?: (revertedTo: boolean) => string;
  disabled?: boolean;
  className?: string;
  id?: string;
}

const defaultError = (to: boolean) => `Couldn't save, turned back ${to ? "on" : "off"}`;
const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const PRESS = "cubic-bezier(0.2, 0, 0, 1)";
const ENTER = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const FRONT = `${T_TRAVEL * 0.7}s cubic-bezier(0.3, 0, 0.1, 1)`;
const BACK = `${T_TRAVEL}s cubic-bezier(0.65, 0, 0.15, 1) 50ms`;

function Spinner({ dark, reduced }: { dark: boolean; reduced: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"
      className={cn(!reduced && "animate-spin motion-reduce:animate-none [animation-duration:700ms] [animation-timing-function:linear]")}
      style={{ color: dark ? "#09090b" : "var(--dl-ink-primary)" }}>
      <circle cx="7" cy="7" r="5" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.5" />
      <path d="M12 7A5 5 0 0 0 7 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CalibratedSwitch({
  checked: checkedProp,
  defaultChecked = false,
  onCheckedChange,
  label,
  errorMessage = defaultError,
  disabled = false,
  className,
  id,
}: CalibratedSwitchProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const labelId = `${uid}-label`;
  const errorId = `${uid}-error`;
  const [inner, setInner] = useState(defaultChecked);
  const base = checkedProp ?? inner;
  const [pending, setPending] = useState<boolean | null>(null);
  const [failed, setFailed] = useState<boolean | null>(null);
  const on = pending ?? base;
  const saving = pending !== null;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function toggle() {
    if (disabled || saving) return;
    const next = !on;
    setFailed(null);
    const result = onCheckedChange?.(next);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setPending(next);
      (result as Promise<unknown>).then(
        () => {
          if (!mounted.current) return;
          if (checkedProp === undefined) setInner(next);
          setPending(null);
        },
        () => {
          if (!mounted.current) return;
          setPending(null);
          setFailed(!next);
        },
      );
    } else if (checkedProp === undefined) {
      setInner(next);
    }
  }

  const dur = reduced ? "0s" : `${T_TRAVEL}s`;
  const press = reduced ? "0s" : `${T_PRESS}s`;
  const fade = reduced ? "0s" : `${T_ENTER}s`;

  return (
    <div className={cn("relative flex min-h-[52px] w-full items-center rounded-[14px] px-3 py-2.5 font-sans", className)}>
      <div className="pointer-events-none min-w-0 flex-1 pr-4">
        <span id={labelId} className={cn("block text-[14px] leading-5 text-dl-ink-primary", disabled && "opacity-45")}>{label}</span>
        <div
          id={errorId}
          role="status"
          className="grid"
          style={{
            gridTemplateRows: failed !== null ? "1fr" : "0fr",
            opacity: failed !== null ? 1 : 0,
            transition: `grid-template-rows ${dur} ${TRAVEL}, opacity ${fade} ${ENTER}`,
          }}
        >
          <span data-error="" className="min-h-0 overflow-hidden text-[12px] leading-4 text-dl-danger">
            <span className="block pt-0.5">{failed !== null ? errorMessage(failed) : ""}</span>
          </span>
        </div>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelId}
        aria-describedby={failed !== null ? errorId : undefined}
        aria-busy={saving || undefined}
        disabled={disabled}
        onClick={toggle}
        className={cn(
          "group absolute inset-0 flex items-center justify-end rounded-[14px] px-3 outline-none",
          "transition-colors duration-dl-press ease-dl-press enabled:hover:bg-[rgb(var(--dl-shadow-ink)/0.04)]",
          saving && "cursor-progress",
        )}
      >
        <span
          data-track=""
          data-on={on || undefined}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full p-0.5",
            "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-dl-ink-primary",
            disabled && "opacity-45",
          )}
          style={{
            background: on ? "var(--dl-ink-primary)" : "rgb(var(--dl-shadow-ink) / 0.12)",
            transition: `background-color ${press} ${PRESS}`,
          }}
        >
          <span aria-hidden="true" className="absolute top-1/2 left-[11px] h-[7px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: "var(--dl-ink-inverse)", opacity: on ? 0.9 : 0, transition: `opacity ${press} ${PRESS}` }} />
          <span aria-hidden="true" className="absolute top-1/2 right-[7px] size-1.5 -translate-y-1/2 rounded-full border-[1.5px] border-dl-ink-muted"
            style={{ opacity: on ? 0 : 1, transition: `opacity ${press} ${PRESS}` }} />
          <span
            className="absolute inset-y-0.5"
            style={{
              left: on ? 22 : 2,
              right: on ? 2 : 22,
              transition: reduced ? "none" : `left ${on ? BACK : FRONT}, right ${on ? FRONT : BACK}`,
            }}
          >
            <span
              data-thumb=""
              className={cn(
                "flex size-full items-center justify-center rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.22)]",
                on ? "origin-right" : "origin-left",
                !reduced && "group-active:scale-x-[1.16]",
              )}
              style={{
                background: on ? "var(--dl-bg-canvas)" : "#fff",
                transition: `scale ${press} ${PRESS}, background-color ${press} ${PRESS}`,
              }}
            >
              <span style={{ opacity: saving ? 1 : 0, transition: `opacity ${fade} ${ENTER}` }}>
                <Spinner dark={!on} reduced={reduced} />
              </span>
            </span>
          </span>
        </span>
      </button>
    </div>
  );
}

export function SwitchList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex w-[300px] max-w-full flex-col rounded-[16px] bg-dl-canvas p-1.5 shadow-dl-border-rest", className)}>
      {children}
    </div>
  );
}
