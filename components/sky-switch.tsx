"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { EASE_TRAVEL, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface SkySwitchProps {
  defaultChecked?: boolean;
  onCheckedChange?: (night: boolean) => void;
  onProgress?: (progress: number) => void;
  "aria-label"?: string;
}

const stars = [[22, 20, 2.2], [38, 42, 1.6], [52, 18, 1.8], [30, 50, 1.2], [60, 40, 2.2]];
const clamp = (p: number) => Math.max(0, Math.min(1, p));

function Sky({ p }: { p: number }) {
  const dusk = Math.min(1, 2 * p);
  const night = Math.max(0, 2 * p - 1);
  return (
    <>
      <rect width="132" height="64" fill="#c9d8e6" />
      <rect width="132" height="64" fill="#8a8fae" opacity={dusk} />
      <rect width="132" height="64" fill="#1b2233" opacity={night} />
      <path fill="white" opacity={1 - p}
        transform={`translate(${70 + 14 * dusk} ${22 * night}) scale(${1 - 0.22 * dusk} 1) translate(-70 0)`}
        d="M70 64Q72 50 86 52Q92 40 106 44Q120 46 132 54V64Z" />
      {stars.map(([x, y, r], i) => {
        const start = 0.14 + i * 0.065;
        const light = 0.35 * clamp((p - start) / (0.5 - start)) +
          0.65 * clamp((p - 0.5) / (0.26 + i * 0.06));
        return <circle key={x} cx={x} cy={y} r={r} fill="white" opacity={light}
          transform={`translate(${16 * (p - 1)} 0)`} />;
      })}
      <g transform={`translate(${34 + 64 * p} 32) rotate(${(p - 1) * 153}) scale(${1 - (dusk - night) / 24})`}>
        <circle r="24" fill="#efc25a" />
        <circle r="24" fill="#f6dcae" opacity={dusk} />
        <circle r="24" fill="#f4f4f5" opacity={night} />
        <g fill="#d4d4d8" opacity={night}>
          <circle cx="-8" cy="-6" r="5" />
          <circle cx="5" cy="6" r="7" />
          <circle cx="7" cy="-10" r="3.5" />
        </g>
      </g>
    </>
  );
}

type Drag = { id: number; x: number; start: number; travel: number; moved: boolean };

export function SkySwitch({
  defaultChecked = false, onCheckedChange, onProgress, "aria-label": label = "Night mode",
}: SkySwitchProps) {
  const reduced = useReducedMotion();
  const [checked, setChecked] = useState(defaultChecked);
  const [p, setP] = useState(Number(defaultChecked));
  const progress = useMotionValue(Number(defaultChecked));
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);

  useMotionValueEvent(progress, "change", value => {
    setP(clamp(value));
    onProgress?.(clamp(value));
  });

  function settle(next: boolean, velocity?: number) {
    progress.stop();
    const target = Number(next);
    if (progress.get() !== target) {
      if (!reduced && velocity !== undefined) {
        animate(progress, target, { type: "spring", stiffness: 550, damping: 46, velocity });
      } else {
        animate(progress, target, { duration: reduced ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL });
      }
    }
    if (checked !== next) {
      setChecked(next);
      onCheckedChange?.(next);
    }
  }

  function release(event?: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || (event && event.pointerId !== active.id)) return;
    drag.current = null;
    suppressClick.current = active.moved;
    if (active.moved) {
      progress.stop();
      settle(progress.get() >= 0.5, Math.max(-5, Math.min(5, progress.getVelocity())));
    } else {
      settle(checked);
    }
  }

  const releaseOnBlur = useRef(release);
  useEffect(() => {
    releaseOnBlur.current = release;
  });
  useEffect(() => {
    const blur = () => releaseOnBlur.current();
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, []);

  return (
    <button type="button" role="switch" aria-label={label} aria-checked={checked}
      className="dl-focus-ring-offset block h-16 w-[132px] touch-pan-y select-none overflow-hidden rounded-full cursor-grab active:cursor-grabbing"
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return;
        suppressClick.current = false;
        progress.stop();
        drag.current = {
          id: event.pointerId, x: event.clientX, start: clamp(progress.get()), moved: false,
          travel: (event.currentTarget.getBoundingClientRect().width || 132) * 64 / 132,
        };
        if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const active = drag.current;
        if (!active || active.id !== event.pointerId) return;
        if (event.isTrusted && !event.buttons) return release(event);
        const dx = event.clientX - active.x;
        if (!active.moved && Math.abs(dx) < 3) return;
        active.moved = true;
        progress.set(clamp(active.start + dx / active.travel));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onClick={event => {
        if (suppressClick.current && event.detail > 0) return;
        settle(!checked);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && !drag.current) return;
        if (!["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) {
          suppressClick.current = true;
          drag.current = null;
        }
        settle(event.key === "Escape" ? checked : ["ArrowRight", "ArrowUp"].includes(event.key));
      }}
    >
      <svg aria-hidden="true" className="pointer-events-none" width="132" height="64" viewBox="0 0 132 64">
        {reduced ? <>
          <Sky p={0} />
          <g opacity={p}><Sky p={1} /></g>
        </> : <Sky p={p} />}
      </svg>
    </button>
  );
}
