"use client";

import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect } from "react";
import { T_ENTER, T_EXIT, T_TRAVEL, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface LeapVoteProps {
  /** Total excluding the current person's vote. */
  count: number;
  voted: boolean;
  onVotedChange: (voted: boolean) => void;
}

function flight(t: number) {
  if (t < .22) return 8 * Math.sin(t / .22 * Math.PI / 2);
  if (t < .84) return 8 - 82 * (.5 - .5 * Math.cos((t - .22) / .62 * Math.PI));
  return -74 + 2 * easeMicro((t - .84) / .16);
}

function Triangle({ time, trail, inverse }: {
  time: MotionValue<number>;
  trail: number;
  inverse: boolean;
}) {
  const y = useTransform(time, t => flight(Math.max(0, t - trail * .11)));
  const opacity = useTransform(time, [.23, .46, .61, .85], [0, 1, 1, 0]);
  return (
    <motion.span className="absolute left-6 top-6" style={{ y, opacity: trail ? opacity : 1 }}>
      {[0, 72].map(top => (
        <span key={top} className="absolute h-[22px] w-[26px] bg-current" style={{
          top, opacity: [1, .18, .08][trail],
          maskImage: inverse ? "url(/leap-vote/inverse.svg)" : "url(/leap-vote/triangle.svg)",
        }} />
      ))}
    </motion.span>
  );
}

function Count({ count, progress, reduced }: {
  count: number;
  progress: MotionValue<number>;
  reduced: boolean;
}) {
  const next = String(count + 1);
  const before = String(count).padStart(next.length);
  const y = useTransform(progress, [0, 1], [0, -40]);
  const outgoing = useTransform(progress, [0, .55, 1], [1, reduced ? .45 : .3, 0]);
  const incoming = useTransform(progress, [0, reduced ? 1 : .55], [0, 1]);
  return (
    <span className="flex h-12 overflow-hidden text-[34px] font-semibold leading-[48px] tracking-[-1.2px] tabular-nums">
      {Array.from(next, (digit, i) => (
        <span key={i} className="relative grid min-w-[.57em] place-items-center">
          {before[i] === digit ? digit : (
            <motion.span className="grid" style={{ y: reduced ? 0 : y }}>
              <motion.span className="col-start-1 row-start-1" style={{ opacity: outgoing }}>{before[i]}</motion.span>
              <motion.span className="col-start-1 row-start-1" style={{ y: reduced ? 0 : 40, opacity: incoming }}>{digit}</motion.span>
            </motion.span>
          )}
        </span>
      ))}
    </span>
  );
}

export function LeapVote({ count, voted, onVotedChange }: LeapVoteProps) {
  const reduced = useReducedMotion();
  const time = useMotionValue(Number(voted));
  useLayoutEffect(() => {
    time.stop();
    const target = Number(voted);
    const distance = Math.abs(target - time.get());
    if (!distance) return;
    const duration = reduced ? T_EXIT : T_TRAVEL + (voted ? T_ENTER : T_EXIT);
    const playback = animate(time, target, { duration: duration * distance, ease: "linear" });
    return () => playback.stop();
  }, [time, voted, reduced]);

  const roll = useTransform(time, t => reduced ? t : travelEase(Math.max(0, (t - .32) / .54)));
  const ink = useTransform(time, t => reduced ? t : travelEase(Math.max(0, (t - .77) / .23)));
  const radius = 140 + Math.max(0, String(count + 1).length - 3) * 26;
  const clipPath = useTransform(ink, p => `circle(${p * radius}px at 37px 35px)`);

  return (
    <button type="button" aria-label="Upvote" aria-pressed={voted}
      onClick={() => onVotedChange(!voted)}
      className="dl-focus-ring-offset relative inline-grid h-[72px] min-w-[168px] cursor-pointer rounded-full bg-dl-canvas text-dl-ink-primary shadow-[0_8px_22px_#00000014] select-none motion-safe:transition-transform motion-safe:duration-dl-press motion-safe:ease-dl-press motion-safe:active:scale-[.97]">
      <span className="sr-only" aria-live="polite" aria-atomic="true">{count + Number(voted)} votes</span>
      <motion.span aria-hidden className="absolute inset-0 rounded-full shadow-[0_14px_28px_#00000038]" style={{ opacity: ink }} />
      {[false, true].map(inverse => (
        <motion.span key={`${inverse}-${reduced}`} aria-hidden
          className={`relative col-start-1 row-start-1 flex items-center overflow-hidden rounded-full pl-[70px] pr-6 ${inverse ? "bg-dl-inverse text-dl-ink-inverse" : "ring-1 ring-inset ring-dl-ink-primary/5"}`}
          style={inverse ? reduced ? { opacity: ink } : { clipPath } : undefined}>
          {reduced ? (
            <span className="absolute left-6 top-6 h-[22px] w-[26px] bg-current [mask-image:url(/leap-vote/triangle.svg)]" />
          ) : [2, 1, 0].map(trail => <Triangle key={trail} {...{ time, trail, inverse }} />)}
          <Count count={count} progress={roll} reduced={reduced} />
        </motion.span>
      ))}
    </button>
  );
}
