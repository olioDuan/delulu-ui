"use client";

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useRef, useState, type PointerEvent } from "react";
import { EASE_TRAVEL, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const plans = ["Monthly", "Yearly"] as const;
export type BillingPeriod = (typeof plans)[number];

export interface PlanRollProps {
  defaultPeriod?: BillingPeriod;
  onPeriodChange?: (period: BillingPeriod) => void;
  "aria-label"?: string;
}

type Grab = {
  id: number;
  trusted: boolean;
  x: number;
  start: number;
  width: number;
  moved: boolean;
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));

export function PlanRoll({
  defaultPeriod = "Monthly",
  onPeriodChange,
  "aria-label": label = "Billing period",
}: PlanRollProps) {
  const [period, setPeriod] = useState(defaultPeriod);
  const selected = plans.indexOf(period);
  const reduced = useReducedMotion();
  const grab = useRef<Grab | null>(null);
  const suppressClick = useRef(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const progress = useMotionValue(selected);
  const clipPath = useTransform(progress, value => {
    const x = clamp(value) * 100;
    return `inset(0 ${100 - x}px 0 ${x}px round 20px)`;
  });
  const y = useTransform(progress, [0, 1], [-92, 0]);

  function choose(index: number, spring = false) {
    if (reduced) progress.jump(index);
    else if (spring) {
      animate(progress, index, {
        type: "spring", stiffness: 530, damping: 44, velocity: progress.getVelocity(),
      });
    } else animate(progress, index, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    if (selected !== index) {
      setPeriod(plans[index]);
      onPeriodChange?.(plans[index]);
    }
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || grab.current) return;
    const button = event.currentTarget;
    if (!event.isTrusted && event.target !== button) return;
    suppressClick.current = false;
    if (event.isTrusted) button.setPointerCapture(event.pointerId);
    grab.current = {
      id: event.pointerId, trusted: event.isTrusted, x: event.clientX,
      width: button.getBoundingClientRect().width || 100, start: clamp(progress.get()), moved: false,
    };
  }

  function matches(event: PointerEvent) {
    const g = grab.current;
    return g && g.trusted === event.isTrusted && g.id === event.pointerId ? g : null;
  }

  function move(event: PointerEvent) {
    const g = matches(event);
    if (!g) return;
    const delta = event.clientX - g.x;
    if (!g.moved && Math.abs(delta) < 3) return;
    if (!g.moved) progress.stop();
    g.moved = true;
    progress.set(clamp(g.start + delta / g.width));
  }

  function cancel() {
    grab.current = null;
    suppressClick.current = true;
    choose(selected);
  }

  return (
    <div className="flex h-[168px] w-[208px] flex-col items-center gap-6 font-sans text-dl-ink-primary select-none">
      <div aria-live="polite" aria-atomic="true" className="relative h-[92px] w-full">
        <span className="sr-only">${selected ? 10 : 12} a month</span>
        <div aria-hidden className="absolute left-0 flex text-[84px] leading-[92px] font-semibold tracking-[-4px] tabular-nums">
          $<span className="-ml-[6px]">1</span>
          <span className="relative h-[92px] w-[60px] overflow-hidden">
            {reduced ? [2, 0].map((digit, index) => (
              <motion.span key={digit} initial={false} animate={{ opacity: Number(index === selected) }}
                transition={{ duration: T_EXIT }} className="absolute inset-0">{digit}</motion.span>
            )) : (
              <motion.span className="flex flex-col" style={{ y }}>
                <span>0</span><span>2</span>
              </motion.span>
            )}
          </span>
        </div>
        <span aria-hidden className="absolute top-[54px] left-[150px] text-[17px] leading-[21px] whitespace-nowrap text-dl-ink-muted">a month</span>
      </div>
      <div role="radiogroup" aria-label={label}
        className="relative flex h-12 w-full touch-pan-y items-center rounded-full bg-dl-hairline px-1 text-[15px] font-semibold text-dl-ink-secondary"
        onPointerMove={move}
        onPointerUp={event => {
          const g = matches(event);
          if (!g) return;
          grab.current = null;
          if (!g.moved) return;
          suppressClick.current = true;
          const index = Math.round(progress.get());
          choose(index, true);
          if (event.isTrusted) buttons.current[index]?.focus({ preventScroll: true });
        }}
        onLostPointerCapture={event => { if (matches(event)) cancel(); }}
        onPointerCancel={event => { if (matches(event)) cancel(); }}
        onKeyDown={event => {
          if (event.key === "Escape" && grab.current) {
            event.stopPropagation();
            cancel();
            buttons.current[selected]?.focus({ preventScroll: true });
            return;
          }
          const index = event.key === "Home" ? 0 : event.key === "End" ? 1 :
            ["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(event.key) ? 1 - selected : null;
          if (index === null) return;
          event.preventDefault();
          if (grab.current) cancel();
          choose(index);
          buttons.current[index]?.focus({ preventScroll: true });
        }}>
        {plans.map((plan, index) => (
          <button key={plan} ref={node => { buttons.current[index] = node; }}
            role="radio" type="button" aria-checked={period === plan} tabIndex={period === plan ? 0 : -1} onPointerDown={start}
            onClick={event => {
              if (!suppressClick.current || !event.detail) choose(index);
            }}
            className="dl-focus-ring-offset h-11 w-[100px] cursor-pointer rounded-full active:cursor-grabbing">
            {plan}
          </button>
        ))}
        <motion.div aria-hidden className="pointer-events-none absolute inset-1 flex items-center bg-dl-inverse text-center text-dl-ink-inverse"
          style={{ clipPath: reduced ? `inset(0 ${100 - selected * 100}px 0 ${selected * 100}px round 20px)` : clipPath }}>
          {plans.map(plan => <span className="w-1/2" key={plan}>{plan}</span>)}
        </motion.div>
      </div>
    </div>
  );
}
