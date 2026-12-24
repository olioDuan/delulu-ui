"use client";

import { ChevronDown } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type DetailStatus = "healthy" | "attention";

export interface DetailItem {
  id: string;
  title: string;
  icon?: ReactNode;
  status?: DetailStatus;
  /** What the status dot means, read by screen readers. Defaults to "Healthy" or "Needs attention". */
  statusLabel?: string;
  /** The details that open under the row. */
  children: ReactNode;
}

export interface ExpandableDetailListProps {
  items: DetailItem[];
  /** `single` keeps one row open at a time; `multiple` lets rows open independently. */
  type?: "single" | "multiple";
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (open: string[]) => void;
  className?: string;
}

const STATUS_LABEL: Record<DetailStatus, string> = { healthy: "Healthy", attention: "Needs attention" };

export function ExpandableDetailList({
  items, type = "single", value, defaultValue = [], onValueChange, className,
}: ExpandableDetailListProps) {
  const [inner, setInner] = useState(defaultValue);
  const open = value ?? inner;
  const set = (next: string[]) => {
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  };
  const toggle = (id: string) => {
    const isOpen = open.includes(id);
    if (type === "single") set(isOpen ? [] : [id]);
    else set(isOpen ? open.filter(o => o !== id) : [...open, id]);
  };
  return (
    <div data-detail-list="" className={cn("flex w-full flex-col gap-2", className)}>
      {items.map(item => (
        <ExpandableDetailCard key={item.id} {...item} open={open.includes(item.id)}
          dimmed={type === "single" && open.length > 0 && !open.includes(item.id)}
          onToggle={() => toggle(item.id)} />
      ))}
    </div>
  );
}

export interface ExpandableDetailCardProps extends Omit<DetailItem, "id"> {
  open: boolean;
  onToggle: () => void;
  /** Steps back to half opacity, for a sibling of the open row. */
  dimmed?: boolean;
  className?: string;
}

export function ExpandableDetailCard({
  title, icon, status, statusLabel, children, open, onToggle, dimmed = false, className,
}: ExpandableDetailCardProps) {
  const reduced = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const lifted = open || hovered;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    onToggle();
    button.current?.focus();
  }

  return (
    <div
      data-detail-card=""
      data-state={open ? "open" : "closed"}
      onKeyDown={onKeyDown}
      onPointerEnter={event => event.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cn("relative isolate w-full rounded-[16px] bg-dl-canvas text-dl-ink-primary shadow-dl-border-rest", className)}
      style={{ opacity: dimmed && !hovered ? 0.5 : 1, transition: `opacity ${reduced ? "var(--dl-motion-exit)" : "var(--dl-motion-travel)"}` }}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 rounded-[16px] shadow-dl-satellite"
        style={{ opacity: lifted ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }} />
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="dl-focus-ring flex h-[54px] w-full items-center gap-3 rounded-[16px] px-4 text-left transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.99]"
      >
        {icon && <span aria-hidden="true" className="grid size-[18px] shrink-0 place-items-center text-dl-ink-secondary [&>svg]:size-[18px]">{icon}</span>}
        <span className="min-w-0 flex-1 truncate text-[14px] leading-5 font-medium tracking-[-0.08px]">{title}</span>
        {status && (
          <span className="grid size-1.5 shrink-0 place-items-center">
            {(["healthy", "attention"] as const).map(tone => (
              <span key={tone} className={cn("size-1.5 rounded-full [grid-area:1/1]", tone === "healthy" ? "bg-dl-success" : "bg-dl-danger")}
                style={{ opacity: status === tone ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }} />
            ))}
            <span className="sr-only">{statusLabel ?? STATUS_LABEL[status]}</span>
          </span>
        )}
        <ChevronDown aria-hidden="true" size={15} strokeWidth={2}
          className="shrink-0 text-dl-ink-muted"
          style={{ transform: `rotate(${open ? 180 : 0}deg)`, transition: reduced ? "none" : "transform var(--dl-motion-travel)" }} />
      </button>
      <div
        id={id}
        role="region"
        aria-label={title}
        inert={!open}
        className="grid"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          transition: reduced ? "none" : "grid-template-rows var(--dl-motion-travel)",
        }}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            className="px-4 pb-4"
            style={{
              opacity: open ? 1 : 0,
              transform: open || reduced ? "none" : "translateY(-4px)",
              transition: open
                ? "opacity var(--dl-motion-enter) 60ms, transform var(--dl-motion-enter) 60ms"
                : "opacity var(--dl-motion-exit), transform var(--dl-motion-exit)",
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DetailStats({ stats }: { stats: { value: string; label: string }[] }) {
  return (
    <dl className="flex w-full pt-1">
      {stats.map(stat => (
        <div key={stat.label} className="flex min-w-0 flex-1 flex-col-reverse">
          <dt className="text-[13px] leading-[18px] text-dl-ink-muted">{stat.label}</dt>
          <dd className="text-[16px] leading-[22px] font-semibold tracking-[-0.25px] tabular-nums">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}
