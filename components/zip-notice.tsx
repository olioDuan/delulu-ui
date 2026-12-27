"use client";

import { animate, motion, MotionConfig, useMotionValue, useMotionValueEvent } from "motion/react";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { arrow, clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ZipNoticeProps {
  title?: string;
  /** What it says once the date is right. */
  done?: string;
  label?: string;
  /** Whether a date will do. By default any real month does. */
  accept?: (month: number, year: number) => boolean;
  onFix?: (month: number, year: number) => void;
}

const W = 332;
const EDGE = 15;
const GAP = 86;
const realMonth = (month: number) => month >= 1 && month <= 12;

export function ZipNotice({ title = "Your card has expired", done = "Paid", label = "New date", accept = realMonth, onFix }: ZipNoticeProps) {
  const reduced = useReducedMotion();
  const zip = useMotionValue(0);
  const [t, setT] = useState(0);
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(0);
  const [refused, setRefused] = useState(false);
  const [fixed, setFixed] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const dragged = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useMotionValueEvent(zip, "change", setT);

  function to(open: 0 | 1, byHand = false) {
    if (reduced) zip.set(open);
    else animate(zip, open, { type: "spring", visualDuration: 0.5, bounce: 0.12 });
    if (open && byHand) field.current?.focus({ preventScroll: true });
  }
  const pull = usePull<number>({
    start: () => {
      dragged.current = false;
      return zip.get();
    },
    move: p => zip.set(clamp(p.from + p.dx / (W - 2 * EDGE))),
    end: p => {
      dragged.current = p.moved;
      if (p.moved) to(zip.get() > 0.4 ? 1 : 0);
    },
  });
  function type(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 4);
    clearTimeout(timer.current);
    setValue(digits.length > 2 ? `${digits.slice(0, 2)} / ${digits.slice(2)}` : digits);
    setRefused(false);
    if (digits.length < 4) return;
    const month = Number(digits.slice(0, 2));
    const year = 2000 + Number(digits.slice(2));
    if (!accept(month, year)) {
      setRefused(true);
      return setWrong(n => n + 1);
    }
    timer.current = setTimeout(() => {
      setFixed(true);
      to(0);
      onFix?.(month, year);
    }, 300);
  }

  const x = EDGE + t * (W - 2 * EDGE);
  const side = (dir: 1 | -1) => {
    let d = "M0 0";
    for (let i = 0; i <= 30; i++) {
      const px = (i / 30) * W;
      const open = px < x ? Math.sin((px / x) * Math.PI) ** 0.45 * t : 0;
      d += `L${px.toFixed(1)} ${(dir * open * GAP * 0.5).toFixed(1)}`;
    }
    return d;
  };
  const inside = t > 0.75 && !fixed;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: 176 }}>
        <div
          role="alert"
          className="absolute inset-x-0 flex items-center justify-center gap-2 text-[22px] font-semibold tracking-[-0.5px]"
          style={{ top: 30 - t * 26 }}>
          {fixed && (
            <motion.span
              aria-hidden="true"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", bounce: 0.5, delay: 0.4 }}
              className="grid size-6 place-items-center rounded-full bg-dl-success text-white">
              <Check size={14} strokeWidth={3.4} />
            </motion.span>
          )}
          <motion.span key={String(fixed)} initial={fixed ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
            {fixed ? done : title}
          </motion.span>
        </div>
        <svg aria-hidden="true" width={W} height="140" viewBox={`0 -70 ${W} 140`} className="absolute top-[26px] overflow-visible">
          <path d={`${side(-1)}L${W} 0${side(1)}`} fill="var(--dl-bg-canvas)" />
          {([-1, 1] as const).map(dir => (
            <g key={dir} fill="none" stroke="var(--dl-ink-primary)">
              <path d={side(dir)} strokeWidth="3" strokeLinecap="round" />
              <path
                d={side(dir)}
                strokeWidth="9"
                strokeDasharray="3 7"
                transform={`translate(0 ${dir * -3.5})`}
                opacity={fixed ? 0.25 : 1}
                style={{ transition: "opacity 200ms" }}
              />
            </g>
          ))}
        </svg>
        <motion.div
          key={wrong}
          className="absolute top-[96px] left-1/2 -translate-1/2"
          initial={false}
          animate={wrong ? { x: [0, -6, 6, -3, 3, 0] } : {}}
          transition={{ duration: 0.36 }}>
          <label
            className="flex items-center gap-3 text-[16px] whitespace-nowrap transition-opacity duration-200"
            style={{ opacity: inside ? 1 : 0, pointerEvents: inside ? "auto" : "none" }}>
            <span className="text-dl-ink-muted">{label}</span>
            <input
              ref={field}
              aria-label={label}
              aria-invalid={refused}
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM / YY"
              value={value}
              tabIndex={inside ? 0 : -1}
              onChange={e => type(e.target.value)}
              className="w-[108px] bg-transparent text-[24px] font-semibold tracking-[-0.4px] outline-none placeholder:text-dl-border-strong"
            />
          </label>
        </motion.div>
        {!fixed && (
          <button
            type="button"
            aria-label={title}
            aria-expanded={t > 0.5}
            {...pull}
            onClick={e => {
              if (!dragged.current) to(t > 0.5 ? 0 : 1, e.isTrusted);
              dragged.current = false;
            }}
            onKeyDown={e => {
              const by = arrow(e);
              if (by) to(by > 0 ? 1 : 0);
            }}
            className="dl-focus-ring absolute top-[96px] grid h-11 w-10 -translate-1/2 cursor-grab touch-none place-items-center rounded-[14px] active:cursor-grabbing"
            style={{ left: x }}>
            <span className="h-[26px] w-[20px] rounded-[8px] bg-dl-inverse" />
            <span
              className="absolute top-[31px] h-5 w-[9px] origin-top rounded-full border-[3px] border-dl-ink-primary"
              style={{ transform: `rotate(${(t - 0.5) * 24}deg)` }}
            />
          </button>
        )}
      </div>
    </MotionConfig>
  );
}
