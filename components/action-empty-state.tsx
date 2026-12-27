"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";

export type EmptyVariant = "first-run" | "no-results" | "all-clear";

export interface ActionEmptyStateProps {
  /**
   * `first-run` and `no-results` show a small preview of the list that will fill the space.
   * `all-clear` shows a green check instead, and takes no action.
   */
  variant?: EmptyVariant;
  title: string;
  description: string;
  action?: { label: string; onClick?: () => void };
  /** A sample row. It appears in the preview while the action is hovered or focused. */
  previewLabel?: string;
  /** Fade the block in when it mounts. Off by default, so the server markup stays visible. */
  enter?: boolean;
  className?: string;
}

const GHOST_BARS = [118, 92, 132];

const ROW = "relative flex h-[34px] items-center rounded-[10px] bg-dl-canvas dark:bg-dl-surface";

export function ActionEmptyState({
  variant = "first-run",
  title,
  description,
  action,
  previewLabel,
  enter = false,
  className,
}: ActionEmptyStateProps) {
  const reduced = useReducedMotion();
  const [hot, setHot] = useState(false);
  const clear = variant === "all-clear";
  const lift = hot && !reduced ? -2 : 0;

  return (
    <motion.div
      data-variant={variant}
      className={cn("inline-flex flex-col items-center text-center", className)}
      initial={enter ? { opacity: 0, y: reduced ? 0 : 6 } : false}
      animate={{ opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
      exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
    >
      {clear ? (
        <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-dl-success text-white">
          <Check className="size-[22px]" strokeWidth={2.6} />
        </span>
      ) : (
        <div aria-hidden="true" className="flex w-[236px] flex-col gap-1.5">
          {GHOST_BARS.map((width, index) => (
            <div
              key={index}
              data-row=""
              className={cn(ROW, "transition-[transform,opacity,box-shadow] motion-reduce:transition-none duration-dl-press ease-dl-press", index === 0 ? "z-10" : "")}
              style={{
                transform: index === 0 ? `translateY(${lift}px)` : undefined,
                opacity: hot && index > 0 ? 0.55 : 1,
                boxShadow: hot && index === 0 ? "var(--dl-shadow-satellite)" : "var(--dl-shadow-border-rest)",
              }}
            >
              <span
                className="absolute inset-0 flex items-center transition-opacity duration-dl-press ease-dl-press"
                style={{ opacity: hot && index === 0 && previewLabel ? 0 : 1 }}
              >
                <span className="ml-3 size-3 rounded-full bg-dl-filler-strong" />
                <span className="ml-2.5 h-2 rounded-full bg-dl-filler-strong" style={{ width }} />
              </span>
              {index === 0 && previewLabel && (
                <span
                  className="absolute inset-0 flex items-center transition-opacity duration-dl-press ease-dl-press"
                  style={{ opacity: hot ? 1 : 0 }}
                >
                  <span className="ml-3 size-1.5 rounded-full bg-dl-success" />
                  <span className="ml-2.5 truncate text-[13px] leading-[18px] text-dl-ink-primary">{previewLabel}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className={cn("flex flex-col items-center gap-0.5", clear ? "mt-[18px]" : "mt-[18px]")}>
        <h3 className="text-[15px] leading-[22px] font-semibold tracking-[-0.2px] text-dl-ink-primary">{title}</h3>
        <p className="text-[13px] leading-5 text-dl-ink-muted">{description}</p>
      </div>

      {action && !clear && (
        <button
          type="button"
          onClick={action.onClick}
          onPointerEnter={() => setHot(true)}
          onPointerLeave={() => setHot(false)}
          onFocus={event => event.currentTarget.matches(":focus-visible") && setHot(true)}
          onBlur={() => setHot(false)}
          className="dl-focus-ring mt-[18px] h-9 rounded-[10px] bg-dl-inverse px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-inverse transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]"
        >
          {action.label}
        </button>
      )}
    </motion.div>
  );
}
