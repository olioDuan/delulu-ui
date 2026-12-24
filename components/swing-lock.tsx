"use client";

import { animate, motion, type MotionStyle, useMotionValue, useTransform } from "motion/react";
import { useLayoutEffect, useState } from "react";
import { easeMicro, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface SwingLockProps {
  locked?: boolean;
  defaultLocked?: boolean;
  onLockedChange?: (locked: boolean) => void;
  canUnlock?: boolean;
  "aria-label"?: string;
}

const swingStart = T_PRESS + T_EXIT;
const end = swingStart + T_TRAVEL;
const shackle = "M42 44V34a18 18 0 0 1 36 0v29";
const ink = "var(--dl-ink-primary)";
const paper = "var(--dl-bg-canvas)";

function Face({ dark }: { dark: boolean }) {
  return (
    <>
      <span className="absolute inset-0 rounded-[20px]" style={{ background: dark ? ink : paper }} />
      <svg className="absolute inset-0" width="76" height="62" fill={dark ? paper : ink}
        style={{ transform: "rotate(var(--key-turn, 0deg))" }}>
        <circle cx="38" cy="28" r="7" />
        <rect x="34.5" y="28" width="7" height="18" rx="3.5" />
      </svg>
    </>
  );
}

function Mechanism({ locked, refused }: { locked: boolean; refused: number }) {
  const time = useMotionValue(locked ? 0 : end);
  const swing = useTransform(time, t => travelEase((t - swingStart) / T_TRAVEL));
  const shift = useTransform(swing, s => -8 * s);
  const catchLift = useMotionValue(0);
  const shake = useMotionValue(0);
  const dip = useMotionValue(0);
  const lift = useTransform(() =>
    -10 * easeMicro((time.get() - T_PRESS) / T_EXIT) + 6 * swing.get() - catchLift.get());
  const projection = useTransform(swing, s => Math.cos(Math.PI * s));
  const turn = useTransform(time, t =>
    `${45 * (travelEase(t / T_PRESS) - travelEase((t - end + T_ENTER) / T_ENTER))}deg`);
  const radius = useMotionValue(locked ? 50 : 0);
  const clipPath = useTransform(radius, r => `circle(${r}px at 38px 31px)`);

  useLayoutEffect(() => {
    time.stop();
    radius.stop();
    const from = time.get();
    const target = locked ? 0 : end;
    const duration = Math.abs(target - from);
    if (!duration && radius.get() === (locked ? 50 : 0)) return;
    animate(time, target, { duration, ease: "linear" });
    const contact = Math.max(0, from - T_PRESS);
    dip.stop();
    if (locked && contact > 0) {
      animate(dip, [dip.get(), 5, 0], { delay: contact, duration: T_ENTER, times: [0, 0.24, 1], ease: "easeOut" });
    } else if (dip.get()) {
      animate(dip, 0, { duration: T_PRESS });
    }
    animate(radius, locked ? 50 : 0, {
      delay: locked ? contact : Math.max(0, swingStart - from),
      duration: locked ? T_EXIT : T_ENTER, ease: travelEase,
    });
  }, [locked, time, radius, dip]);

  useLayoutEffect(() => {
    if (!refused) return;
    catchLift.stop();
    shake.stop();
    animate(catchLift, [catchLift.get(), 4, 4, 0], { duration: T_PRESS + T_TRAVEL, times: [0, .3, .65, 1] });
    animate(shake, [shake.get(), -5, 5, -3, 2, 0], { delay: T_PRESS, duration: T_TRAVEL });
  }, [refused, catchLift, shake]);

  return (
    <motion.span className="absolute inset-0" style={{ x: shake, y: dip }}>
      <motion.span className="absolute inset-0" style={{ x: shift }}>
        <motion.svg width="156" height="116" style={{ y: lift }}>
          <motion.path d={shackle} fill="none" stroke={ink} strokeWidth="10" strokeLinecap="round"
            vectorEffect="non-scaling-stroke" style={{ scaleX: projection, originX: 0.5, transformBox: "view-box" }} />
        </motion.svg>
        <motion.span className="absolute left-[22px] top-12 h-[62px] w-[76px]" style={{ "--key-turn": turn } as MotionStyle}>
          <Face dark={false} />
          <motion.span className="absolute inset-0" style={{ clipPath }}><Face dark /></motion.span>
        </motion.span>
      </motion.span>
    </motion.span>
  );
}

function Still({ locked }: { locked: boolean }) {
  return (
    <span className="absolute inset-0" style={{ left: locked ? 0 : -8 }}>
      <svg width="120" height="116">
        <path d={shackle} transform={locked ? undefined : "translate(156 -4) scale(-1 1)"}
          fill="none" stroke={ink} strokeWidth="10" strokeLinecap="round" />
      </svg>
      <span className="absolute left-[22px] top-12 h-[62px] w-[76px]"><Face dark={locked} /></span>
    </span>
  );
}

export function SwingLock({ locked, defaultLocked = true, onLockedChange, canUnlock = true,
  "aria-label": label = "Lock", ...attributes }: SwingLockProps) {
  const [internal, setInternal] = useState(defaultLocked);
  const [refused, setRefused] = useState(0);
  const current = locked ?? internal;
  const reduced = useReducedMotion();
  const denied = current && !canUnlock && refused > 0;
  function toggle() {
    if (current && !canUnlock) {
      setRefused(n => n + 1);
      return;
    }
    setRefused(0);
    if (locked === undefined) setInternal(!current);
    onLockedChange?.(!current);
  }
  return (
    <>
      <button {...attributes} type="button" role="switch" aria-checked={current}
        aria-label={`${label}, ${current ? "Locked" : "Unlocked"}`} onClick={toggle}
        className="dl-focus-ring-offset relative block h-[116px] w-[120px] cursor-pointer rounded-[16px] motion-safe:transition-transform motion-safe:duration-dl-press motion-safe:active:scale-[.97]">
        <span aria-hidden="true" className="pointer-events-none absolute inset-0">
          {reduced ? (
            <motion.span key={refused} className="absolute inset-0" initial={{ opacity: 1 }}
              animate={{ opacity: denied ? [1, .48, 1] : 1 }} transition={{ duration: T_EXIT }}>
              {[true, false].map(state => (
                <span key={String(state)} className="absolute inset-0 transition-opacity duration-dl-exit"
                  style={{ opacity: state === current ? 1 : 0 }}>
                  <Still locked={state} />
                </span>
              ))}
            </motion.span>
          ) : <Mechanism locked={current} refused={refused} />}
        </span>
      </button>
      <span role="status" className="sr-only" aria-atomic="true">
        {denied && <span key={refused}>Unlock refused. Still locked.</span>}
      </span>
    </>
  );
}
