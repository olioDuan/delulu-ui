"use client";

import { animate, motion, MotionConfig, useAnimate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useRef, useState } from "react";
import { HUES } from "@/lib/hues";
import { arrow, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface AlarmTurnProps {
  /** When it rings, in minutes after midnight. */
  start?: number;
  /** What time it is, in minutes after midnight. */
  now?: number;
  onChange?: (minutes: number) => void;
  onToggle?: (on: boolean) => void;
}

interface Turn {
  angle: number;
  minutes: number;
}

const W = 260;
const R = 92;
const X = W / 2;
const Y = 134;
const TRACK = 67;
const DAY = 1440;
const ROUND = 720;
const SNAP = 5;

const within = (minutes: number) => ((minutes % DAY) + DAY) % DAY;
const snap = (minutes: number) => Math.round(minutes / SNAP) * SNAP;
const angleOf = (p: { x: number; y: number }) => Math.atan2(p.x - X, Y - p.y);
const at = (degrees: number, r: number) => {
  const a = (degrees * Math.PI) / 180;
  return { x: X + Math.sin(a) * r, y: Y - Math.cos(a) * r };
};

export function AlarmTurn({ start = 7 * 60 + 30, now = 23 * 60 + 10, onChange, onToggle }: AlarmTurnProps) {
  const reduced = useReducedMotion();
  const [clock, play] = useAnimate<HTMLDivElement>();
  const time = useMotionValue(start);
  const [shown, setShown] = useState(start);
  const [on, setOn] = useState(true);
  const goal = useRef(start);
  useMotionValueEvent(time, "change", setShown);

  const day = within(snap(shown));
  const digits = `${Math.floor(day / 60) % 12 || 12}:${String(day % 60).padStart(2, "0")}`;
  const half = day < ROUND ? "am" : "pm";
  const night = day < 6 * 60 || day >= 20 * 60;
  const left = within(day - now) || DAY;
  const away = [Math.floor(left / 60) && `${Math.floor(left / 60)} h`, left % 60 && `${left % 60} min`].filter(Boolean).join(" ");
  const knob = at((shown / ROUND) * 360, TRACK);

  function ring() {
    if (reduced) return;
    play(clock.current, { rotate: [0, -3, 3, -3, 3, -2, 2, 0] }, { duration: 0.45, ease: "linear" });
    play("[data-hammer]", { rotate: [0, -24, 24, -24, 24, -24, 24, 0] }, { duration: 0.45, ease: "linear" });
  }
  function settle(to: number) {
    const next = snap(to);
    goal.current = next;
    if (reduced) time.set(next);
    else animate(time, next, { type: "spring", visualDuration: 0.18, bounce: 0 });
    onChange?.(within(next));
    if (!on) turn(true);
    ring();
  }
  function turn(to: boolean) {
    setOn(to);
    onToggle?.(to);
  }
  const pull = usePull<Turn>({
    start: p => {
      time.stop();
      return { angle: angleOf(p), minutes: time.get() };
    },
    move: p => {
      const angle = angleOf(p);
      const by = angle - p.from.angle;
      p.from.angle = angle;
      if (Math.hypot(p.x - X, p.y - Y) < 16) return;
      p.from.minutes += (Math.atan2(Math.sin(by), Math.cos(by)) / (Math.PI * 2)) * ROUND;
      time.set(p.from.minutes);
    },
    end: p => p.moved && settle(p.from.minutes),
  });

  const metal = on ? "var(--dl-ink-primary)" : "var(--dl-border-strong)";
  const face = night ? "var(--dl-ink-primary)" : "var(--dl-bg-canvas)";
  const ink = night ? "var(--dl-ink-inverse)" : "var(--dl-ink-primary)";

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col items-center font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <div ref={clock} data-pad className="relative" style={{ width: W, height: 246, transformOrigin: `${X}px 238px` }}>
          <svg
            aria-hidden="true"
            width={W}
            height="246"
            className="absolute inset-0 overflow-visible [&_*]:transition-[fill,stroke] [&_*]:duration-300">
            {[-34, 34].map(side => (
              <path
                key={side}
                d={`M${X} ${Y + R - 6}v20`}
                stroke={metal}
                strokeWidth="11"
                strokeLinecap="round"
                transform={`rotate(${side} ${X} ${Y})`}
              />
            ))}
            <g data-hammer="" style={{ transformBox: "view-box", transformOrigin: `${X}px ${Y - R}px` }}>
              <path d={`M${X} ${Y - R}v-20`} stroke={metal} strokeWidth="5" />
              <rect x={X - 9} y={Y - R - 30} width="18" height="12" rx="6" fill={metal} />
            </g>
            <circle cx={X} cy={Y} r={R - 4} fill={face} stroke={metal} strokeWidth="8" />
            {Array.from({ length: 12 }, (_, i) => {
              const { x, y } = at(i * 30, TRACK);
              return <circle key={i} cx={x} cy={y} r={i % 3 ? 1.8 : 3} fill={ink} opacity={i % 3 ? 0.45 : 1} />;
            })}
          </svg>
          <button
            type="button"
            aria-label="Alarm"
            aria-pressed={on}
            onClick={() => {
              if (!on) ring();
              turn(!on);
            }}
            className="group dl-focus-ring absolute rounded-[28px]"
            style={{ left: X - 88, top: 0, width: 176, height: 66 }}>
            <svg aria-hidden="true" width="176" height="66" className="absolute inset-0 overflow-visible">
              {[-1, 1].map(side => (
                <path
                  key={side}
                  d="M-31 0A31 31 0 0 1 31 0Z"
                  fill={metal}
                  stroke={metal}
                  strokeWidth="5"
                  strokeLinejoin="round"
                  className="transition-[fill,stroke] duration-300"
                  transform={`rotate(${side * 38} 88 ${Y}) translate(88 ${Y - R - 9})`}
                />
              ))}
            </svg>
          </button>
          <button
            type="button"
            role="slider"
            aria-label="Rings at"
            aria-valuemin={0}
            aria-valuemax={DAY - SNAP}
            aria-valuenow={day}
            aria-valuetext={on ? `${digits} ${half}` : "Off"}
            {...pull}
            onKeyDown={e => {
              const by = arrow(e);
              if (by) settle(goal.current + by * (e.shiftKey ? 60 : SNAP));
            }}
            className="dl-focus-ring absolute cursor-grab touch-none rounded-full active:cursor-grabbing"
            style={{ left: X - R, top: Y - R, width: R * 2, height: R * 2 }}>
            <span
              className="absolute inset-0 flex flex-col items-center justify-center transition-colors duration-300"
              style={{ color: ink, opacity: on ? 1 : 0.35 }}>
              <span className="text-[33px] leading-[36px] font-semibold tracking-[-1px] tabular-nums">{digits}</span>
              <span className="text-[16px] leading-5 opacity-60">{half}</span>
            </span>
            <span
              className="absolute size-[26px] -translate-1/2 rounded-full transition-[background-color,box-shadow] duration-300"
              style={{
                left: knob.x - X + R,
                top: knob.y - Y + R,
                background: on ? HUES[2] : "var(--dl-ink-faint)",
                boxShadow: `0 0 0 4px ${face}`,
              }}
            />
          </button>
        </div>
        <motion.span
          key={String(on)}
          role="status"
          className="mt-3 text-[17px] text-dl-ink-muted tabular-nums"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}>
          {on ? `Rings in ${away}` : "Alarm off"}
        </motion.span>
      </div>
    </MotionConfig>
  );
}
