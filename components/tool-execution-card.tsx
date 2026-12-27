"use client";

import { motion } from "motion/react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { T_ENTER } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type ToolStatus = "running" | "success" | "error";

export interface ToolOutput {
  /** The result, one line each. It shows in a code panel. */
  lines: string[];
  /** A faint last line for what is not shown, such as `11 more rows`. */
  more?: string;
}

export interface ToolCall {
  id: string;
  /** The tool's name, such as `query_postgres`. */
  name: string;
  status: ToolStatus;
  /** What came back in a few words, such as `14 rows`. */
  summary?: string;
  /** How long it ran, or has been running. */
  duration?: string;
  output?: ToolOutput;
  /** Why it failed. A failed call shows it under the name, next to Retry. */
  error?: string;
}

interface SharedProps {
  onRetry?: (id: string) => void;
  className?: string;
}

export interface ToolExecutionCardProps extends SharedProps {
  call: ToolCall;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface ToolExecutionGroupProps extends SharedProps {
  calls: ToolCall[];
  /** The call whose result is open. One at a time. */
  openId?: string | null;
  defaultOpenId?: string | null;
  onOpenChange?: (id: string | null) => void;
}

const press =
  "dl-focus-ring cursor-pointer transition-[transform,background-color] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]";

function StatusDot({ status }: { status: ToolStatus }) {
  const reduced = useReducedMotion();
  const enter = reduced ? { initial: { opacity: 0 }, animate: { opacity: 1 } } : { initial: { opacity: 0, scale: 0.6 }, animate: { opacity: 1, scale: 1 } };
  return (
    <span className="relative grid size-[18px] shrink-0 place-items-center" aria-hidden="true">
      {status === "running" ? (
        <motion.svg
          key="running" width="18" height="18" viewBox="0 0 18 18" fill="none" className="text-dl-ink-primary"
          animate={reduced ? { opacity: [1, 0.4, 1] } : { rotate: 360 }}
          transition={{ repeat: Infinity, duration: reduced ? 1.6 : 0.7, ease: reduced ? "easeInOut" : "linear" }}
        >
          <circle cx="9" cy="9" r="7" stroke="currentColor" strokeWidth="2" opacity="0.15" />
          <path d="M9 2a7 7 0 0 1 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </motion.svg>
      ) : (
        <motion.span
          key={status}
          {...enter}
          transition={{ duration: T_ENTER, ease: "easeOut" }}
          className={cn("grid size-full place-items-center rounded-full text-white", status === "success" ? "bg-dl-success" : "bg-dl-danger")}
        >
          {status === "success" ? (
            <Check className="size-[11px]" strokeWidth={3.5} />
          ) : (
            <svg viewBox="0 0 12 12" className="size-[11px]" aria-hidden>
              <path d="M6 2.5v4.25" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="6" cy="9.4" r="1.15" fill="currentColor" />
            </svg>
          )}
        </motion.span>
      )}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : "Copy output"}
      onClick={event => {
        if (event.isTrusted) void navigator.clipboard?.writeText(text).catch(() => {});
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1400);
      }}
      className={cn(press, "absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-[10px] text-dl-ink-muted hover:text-dl-ink-primary")}
    >
      {copied ? <Check aria-hidden="true" className="size-[15px] text-dl-success" /> : <Copy aria-hidden="true" className="size-[15px]" />}
    </button>
  );
}

function ToolRow({
  call,
  open,
  onToggle,
  onRetry,
}: {
  call: ToolCall;
  open: boolean;
  onToggle: () => void;
  onRetry?: (id: string) => void;
}) {
  const panelId = useId();
  const expandable = call.status === "success" && !!call.output;
  const failed = call.status === "error";
  const head = (
    <>
      <StatusDot status={call.status} />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-baseline gap-2.5">
          <span className="truncate text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary">{call.name}</span>
          {call.summary && <span className="shrink-0 text-[13px] leading-[18px] text-dl-ink-muted">{call.summary}</span>}
        </span>
        <span
          className="grid transition-[grid-template-rows] duration-dl-travel ease-dl-travel motion-reduce:transition-none"
          style={{ gridTemplateRows: failed && call.error ? "1fr" : "0fr" }}
        >
          <span className="min-h-0 overflow-hidden">
            <span className="block truncate text-[13px] leading-[18px] text-dl-danger">{call.error}</span>
          </span>
        </span>
      </span>
      <span className="flex-1" />
      {call.duration && <span className="shrink-0 text-[13px] leading-[18px] text-dl-ink-muted tabular-nums">{call.duration}</span>}
      {expandable && (
        <ChevronDown
          aria-hidden="true"
          className="size-[15px] shrink-0 text-dl-ink-muted transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press"
          style={{ transform: open ? "rotate(180deg)" : undefined }}
        />
      )}
    </>
  );
  const frame = "flex min-h-[50px] w-full items-center gap-2.5 px-3.5 py-[11px] text-left";
  return (
    <div data-tool-row="" data-status={call.status}>
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className={cn(frame, "dl-focus-ring cursor-pointer rounded-[14px] transition-colors duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.03)]")}
        >
          {head}
        </button>
      ) : (
        <div className={frame}>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">{head}</div>
          {failed && (
            <button
              type="button"
              onClick={() => onRetry?.(call.id)}
              className={cn(press, "h-[34px] shrink-0 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.06)] px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-primary hover:bg-[rgb(var(--dl-shadow-ink)/0.1)]")}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {call.output && (
        <div
          id={panelId}
          role="region"
          aria-label={`${call.name} output`}
          inert={!open || undefined}
          className="grid transition-[grid-template-rows] duration-dl-travel ease-dl-travel motion-reduce:transition-none"
          style={{ gridTemplateRows: open && expandable ? "1fr" : "0fr" }}
        >
          <div className="min-h-0 overflow-hidden">
            <div
              className="relative mx-1.5 mb-1.5 rounded-[14px] bg-[rgb(var(--dl-shadow-ink)/0.05)] px-3.5 py-3 transition-opacity duration-dl-enter ease-dl-enter"
              style={{ opacity: open ? 1 : 0 }}
            >
              <pre className="overflow-x-auto pr-8 font-mono text-[12.5px] leading-[22px] text-dl-ink-primary scrollbar-none">
                {call.output.lines.join("\n")}
              </pre>
              {call.output.more && <p className="text-[12px] leading-[18px] text-dl-ink-faint">{call.output.more}</p>}
              <CopyButton text={call.output.lines.join("\n")} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Shell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-tool-card=""
      className={cn("flex w-full flex-col gap-px rounded-[16px] bg-dl-canvas p-0.5 text-dl-ink-primary shadow-dl-border-rest", className)}
    >
      {children}
    </div>
  );
}

export function ToolExecutionCard({ call, open, defaultOpen = false, onOpenChange, onRetry, className }: ToolExecutionCardProps) {
  const [inner, setInner] = useState(defaultOpen);
  const shown = open ?? inner;
  return (
    <Shell className={className}>
      <ToolRow
        call={call}
        open={shown}
        onToggle={() => {
          setInner(!shown);
          onOpenChange?.(!shown);
        }}
        onRetry={onRetry}
      />
    </Shell>
  );
}

export function ToolExecutionGroup({ calls, openId, defaultOpenId = null, onOpenChange, onRetry, className }: ToolExecutionGroupProps) {
  const [inner, setInner] = useState<string | null>(defaultOpenId);
  const shown = openId === undefined ? inner : openId;
  return (
    <Shell className={className}>
      {calls.map(call => (
        <ToolRow
          key={call.id}
          call={call}
          open={shown === call.id}
          onToggle={() => {
            const next = shown === call.id ? null : call.id;
            setInner(next);
            onOpenChange?.(next);
          }}
          onRetry={onRetry}
        />
      ))}
    </Shell>
  );
}
