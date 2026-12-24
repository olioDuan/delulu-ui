"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from "motion/react";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ApprovalRequest {
  id: string;
  /** Who is asking, such as `Database agent`. */
  agent: string;
  title: string;
  /** What will run, and what it touches. They sit in the preview box. */
  command: string;
  scope: string;
  /** A high risk request has to be held to approve. A low risk one takes a click. */
  risk: "low" | "high";
  /** What the receipt says is about to happen, such as `Dropping the index`. */
  receipt: string;
}

export interface ActionApprovalInboxProps {
  requests: ApprovalRequest[];
  /** How long an approval can still be undone, in milliseconds. */
  undoMs?: number;
  /** How long a high risk request has to be held, in milliseconds. */
  holdMs?: number;
  /** Fires once the undo window has closed, which is when the action should actually run. */
  onApprove?: (request: ApprovalRequest) => void;
  onDecline?: (request: ApprovalRequest) => void;
  className?: string;
}

const press =
  "dl-focus-ring cursor-pointer transition-[transform,background-color,opacity] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]";
const button = "h-[42px] rounded-[14px] px-4 text-[14px] leading-5 font-medium tracking-[-0.08px]";
const quiet = "bg-[rgb(var(--dl-shadow-ink)/0.06)] text-dl-ink-primary hover:bg-[rgb(var(--dl-shadow-ink)/0.1)]";

const RAMP = 0.15;
const CHECK_HOLD = 420;
const holdEase = (t: number) =>
  t < RAMP ? t * t / (2 * RAMP) / (1 - RAMP / 2) : (t - RAMP / 2) / (1 - RAMP / 2);

function HoldButton({
  label,
  holdMs,
  onConfirm,
}: {
  label: string;
  holdMs: number;
  onConfirm: () => void;
}) {
  const reduced = useReducedMotion();
  const hintId = useId();
  const progress = useMotionValue(0);
  const clipPath = useTransform(progress, p => `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0 round 12px)`);
  const [held, setHeld] = useState(false);
  const [done, setDone] = useState(false);
  const phase = useRef<"idle" | "holding" | "done">("idle");
  const fill = useRef<AnimationPlaybackControls | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ holdMs, onConfirm });
  useEffect(() => {
    latest.current = { holdMs, onConfirm };
  });
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      fill.current?.stop();
    },
    [],
  );

  function start() {
    if (phase.current !== "idle") return;
    phase.current = "holding";
    setHeld(true);
    const from = progress.get();
    fill.current?.stop();
    fill.current = animate(progress, 1, {
      duration: (latest.current.holdMs * (1 - from)) / 1000,
      ease: from === 0 ? holdEase : "linear",
      onComplete: () => {
        if (phase.current !== "holding") return;
        phase.current = "done";
        setHeld(false);
        setDone(true);
        timer.current = window.setTimeout(() => {
          latest.current.onConfirm();
          timer.current = window.setTimeout(() => {
            progress.set(0);
            setDone(false);
            phase.current = "idle";
          }, 450);
        }, CHECK_HOLD);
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
  const face = <span className="whitespace-nowrap">{label}</span>;
  const swap = (shown: boolean) => ({
    opacity: shown ? 1 : 0,
    transform: shown || reduced ? "none" : "scale(0.7)",
    transition: reduced ? "opacity var(--dl-motion-press)" : "opacity var(--dl-motion-press), transform var(--dl-motion-micro)",
  });

  return (
    <button
      type="button"
      aria-describedby={hintId}
      onPointerDown={event => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (event.isPrimary === false) return;
        start();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={event => {
        if (event.pointerType === "mouse") release();
      }}
      onKeyDown={event => {
        if (!holdKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) start();
      }}
      onKeyUp={event => {
        if (!holdKey(event.key)) return;
        event.preventDefault();
        release();
      }}
      onBlur={release}
      onContextMenu={event => event.preventDefault()}
      className={cn(
        "group relative flex-1 touch-manipulation select-none [-webkit-touch-callout:none] outline-none",
        button,
        "text-dl-ink-primary",
      )}
    >
      <motion.span
        className="absolute inset-0 grid place-items-center rounded-[14px] bg-[rgb(var(--dl-shadow-ink)/0.06)]"
        animate={{ scale: held && !reduced ? 0.98 : 1 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}
      >
        {face}
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 grid place-items-center rounded-[14px] bg-dl-success text-white"
          style={{ clipPath }}
        >
          <span className="[grid-area:1/1]" style={swap(!done)}>{face}</span>
          <svg
            viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
            className="size-5 [grid-area:1/1]" style={swap(done)}
          >
            <path
              d="M20 6 9 17l-5-5" pathLength={1}
              style={{
                strokeDasharray: 1,
                strokeDashoffset: done ? 0 : 1,
                transition: reduced || !done ? "none" : "stroke-dashoffset var(--dl-motion-travel) 60ms",
              }}
            />
          </svg>
        </motion.span>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[14px] group-focus-visible:shadow-[var(--dl-focus-ring)]" />
      </motion.span>
      <span id={hintId} className="sr-only">Press and hold to approve</span>
    </button>
  );
}

function Fold({ open, shell, children, label }: { open: boolean; shell?: boolean; children: ReactNode; label?: string }) {
  return (
    <div
      aria-label={label}
      inert={!open || undefined}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-dl-travel ease-dl-travel motion-reduce:transition-none",
        shell && "rounded-[16px] bg-dl-canvas shadow-dl-border-rest",
      )}
      style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0 }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

export function ActionApprovalInbox({
  requests,
  undoMs = 5000,
  holdMs = 900,
  onApprove,
  onDecline,
  className,
}: ActionApprovalInboxProps) {
  const reduced = useReducedMotion();
  const [decided, setDecided] = useState<Record<string, "approved" | "declined">>({});
  const [receipt, setReceipt] = useState<{ id: string; seq: number } | null>(null);
  const [left, setLeft] = useState(0);
  const latest = useRef({ onApprove, requests });
  useEffect(() => {
    latest.current = { onApprove, requests };
  });

  const pending = requests.filter(request => !decided[request.id]);
  const current = pending[0];
  const handled = requests.length - pending.length;
  const waiting = receipt ? requests.find(request => request.id === receipt.id) : undefined;
  const showCard = !!current && !receipt;
  const showEmpty = !current && !receipt;
  const behind = showCard ? Math.min(2, pending.length - 1) : 0;

  useEffect(() => {
    if (!receipt) return;
    const end = performance.now() + undoMs;
    const tick = window.setInterval(() => setLeft(Math.max(0, end - performance.now())), 200);
    const done = window.setTimeout(() => {
      const request = latest.current.requests.find(item => item.id === receipt.id);
      setDecided(map => ({ ...map, [receipt.id]: "approved" }));
      setReceipt(null);
      if (request) latest.current.onApprove?.(request);
    }, undoMs);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(done);
    };
  }, [receipt, undoMs]);

  function approve() {
    if (!current || receipt) return;
    setLeft(undoMs);
    setReceipt(r => ({ id: current.id, seq: (r?.seq ?? 0) + 1 }));
  }
  function decline() {
    if (!current || receipt) return;
    setDecided(map => ({ ...map, [current.id]: "declined" }));
    onDecline?.(current);
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!current || event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && current.risk === "low") {
      event.preventDefault();
      approve();
    } else if (event.key.toLowerCase() === "d" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      decline();
    }
  }

  const position = current ? requests.indexOf(current) + 1 : 0;

  return (
    <div data-action-approval-inbox="" className={cn("relative w-full pb-[18px] text-dl-ink-primary", className)}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 bottom-[18px]">
        {[2, 1].map(depth => (
          <span
            key={depth}
            className="absolute inset-0 rounded-[16px] bg-dl-canvas shadow-dl-border-rest transition-[transform,opacity] duration-dl-travel ease-dl-travel motion-reduce:transition-none"
            style={{
              opacity: behind >= depth ? 1 : 0,
              transform: behind >= depth ? `translateY(${depth * 9}px) scaleX(${1 - depth * 0.075})` : "none",
            }}
          />
        ))}
      </div>

      <div className="relative flex flex-col" onKeyDown={onKeyDown}>
        <Fold open={showCard} shell label={current ? `Request ${position} of ${requests.length}` : undefined}>
          {current && (
            <motion.div
              key={current.id}
              className="flex flex-col gap-3.5 p-[18px]"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: T_ENTER, ease: "easeOut" }}
            >
              <div className="flex flex-col gap-0.5">
                <div className="flex items-baseline justify-between text-[13px] leading-[18px] text-dl-ink-muted tabular-nums">
                  <span>{current.agent}</span>
                  <span>
                    {position} of {requests.length}
                  </span>
                </div>
                <h3 className="text-dl-heading-section text-dl-ink-primary">{current.title}</h3>
              </div>
              <div className="flex flex-col gap-px rounded-[14px] bg-[rgb(var(--dl-shadow-ink)/0.05)] px-3.5 py-[11px]">
                <p className="truncate text-[14px] leading-5 font-medium tracking-[-0.08px]">{current.command}</p>
                <p className="truncate text-[13px] leading-[18px] text-dl-ink-muted">{current.scope}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={decline}
                  className={cn(press, button, quiet, "w-[92px] shrink-0 px-0")}
                >
                  Decline
                </button>
                {current.risk === "high" ? (
                  <HoldButton label="Hold to approve" holdMs={holdMs} onConfirm={approve} />
                ) : (
                  <button
                    type="button"
                    onClick={approve}
                    className={cn(press, button, "flex-1 bg-dl-inverse text-dl-ink-inverse")}
                  >
                    Approve
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </Fold>

        <Fold open={!!waiting} shell>
          <div role="status" aria-live="polite" className="flex items-center gap-3 px-4 py-[11px]">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-dl-success text-white" aria-hidden="true">
              <Check className="size-3" strokeWidth={3.5} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[14px] leading-5 tracking-[-0.08px] tabular-nums">
              {waiting ? `${waiting.receipt} in ${Math.max(1, Math.ceil(left / 1000))}s` : ""}
            </span>
            {waiting && (
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className={cn(press, "relative h-[34px] shrink-0 overflow-hidden rounded-[10px] px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px]", quiet)}
              >
                {receipt && !reduced && (
                  <motion.span
                    key={receipt.seq}
                    aria-hidden="true"
                    className="absolute inset-0 origin-left bg-[rgb(var(--dl-shadow-ink)/0.08)]"
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: undoMs / 1000, ease: "linear" }}
                  />
                )}
                <span className="relative">Undo</span>
              </button>
            )}
          </div>
        </Fold>

        <Fold open={showEmpty}>
          <div role="status" className="flex flex-col items-center gap-4 py-8 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-dl-success text-white" aria-hidden="true">
              <Check className="size-[26px]" strokeWidth={3} />
            </span>
            <div>
              <p className="text-dl-heading-section">All caught up</p>
              <p className="text-[13px] leading-5 text-dl-ink-muted tabular-nums">
                {handled} {handled === 1 ? "request" : "requests"} handled
              </p>
            </div>
          </div>
        </Fold>
      </div>
    </div>
  );
}
