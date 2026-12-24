"use client";

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type Petal = { name: string; score: number; previous: number };
export type PetalScoreProps = {
  items: readonly [Petal, Petal, Petal, Petal, Petal, Petal];
  "aria-label"?: string;
};

const radius = (score: number) => 36 + 0.82 * score;
const hub = 27;
const turn = [0, 12, 4, 0, -4, -12];
const openingLength = [1, .9, .72, .52, .33, .16];
const openingWidth = [30, 27.6, 22.8, 17.4, 12, 6.6];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function outline(length: number, width: number) {
  const end = -hub - length;
  const mid = -hub - length / 2;
  const side = width * 1.15;
  return `M0 -${hub} C${-side} ${mid} ${-width} ${end} 0 ${end} S${side} ${mid} 0 -${hub}Z`;
}

function growth(ms: number, i: number, sample: number) {
  const start = i * 68;
  const peak = 480 + i * 62;
  if (ms <= 440) return sample * Math.max(0, (ms - start) / (440 - start)) ** 1.45;
  if (ms < peak) return mix(sample, 1.045, Math.sin((ms - 440) / (peak - 440) * Math.PI / 2));
  return mix(1.045, 1, travelEase((ms - peak) / (T_EXIT * 1000)));
}

function Digit({ digit, place, reduced }: { digit: number; place: number; reduced: boolean }) {
  const reel = useMotionValue(0);
  const y = useTransform(reel, n => -29 * n);
  const initial = useRef(digit);
  useEffect(() => {
    reel.stop();
    if (reduced) reel.set(digit);
    else if (initial.current === digit && reel.get() === 0) {
      const steps = place === 0 ? digit + 10 : digit;
      const halfway = Math.round(steps * .56);
      animate(reel, [0, halfway, halfway, steps], {
        duration: T_MICRO * 2, times: [0, .47, .53, 1], ease: ["easeInOut", "linear", "easeInOut"],
        onComplete: () => reel.jump(digit),
      });
    } else {
      animate(reel, digit, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    }

    return () => reel.stop();
  }, [digit, place, reduced, reel]);
  return (
    <span className="relative -mx-[3px] h-[29px] overflow-hidden px-[3px] [mask-image:linear-gradient(transparent,black_18%,black_82%,transparent)]">
      <span className="invisible">{digit}</span>
      <motion.span className="absolute left-1/2 top-0 flex -translate-x-1/2 flex-col items-center" style={{ y }}>
        {Array.from({ length: 20 }, (_, i) => <span key={i}>{i % 10}</span>)}
      </motion.span>
    </span>
  );
}

export function PetalScore({ items, "aria-label": label = "Scores" }: PetalScoreProps) {
  const reduced = useReducedMotion();
  const [selected, select] = useState(-1);
  const [elapsed, setElapsed] = useState(0);
  const [animated, setWeights] = useState(() => Array<number>(6).fill(0));
  const current = useRef(animated);
  const weights = reduced ? items.map((_, i) => Number(i === selected)) : animated;
  const root = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setSeen(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (reduced || !seen) return;
    const opening = animate(0, 960, { duration: .96, ease: "linear", onUpdate: setElapsed });
    return () => opening.stop();
  }, [reduced, seen]);
  useEffect(() => {
    const from = current.current;
    const to = from.map((_, i) => Number(i === selected));
    if (from.every((w, i) => w === to[i])) return;
    const morph = animate(0, 1, {
      duration: reduced ? 0 : selected < 0 ? T_ENTER : T_TRAVEL, ease: EASE_TRAVEL,
      onUpdate(t) {
        current.current = from.map((w, i) => mix(w, to[i], t));
        setWeights(current.current);
      },
    });
    return () => morph.stop();
  }, [selected, reduced]);

  const average = Math.round(items.reduce((sum, item) => sum + item.score, 0) / 6);
  const active = items[selected];
  const score = active?.score ?? average;
  const ms = reduced ? 960 : elapsed;
  const reveal = Math.min(1, Math.max(0, (ms - 610) / (T_ENTER * 1000)));
  const total = weights.reduce((a, b) => a + b, 0);
  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) * 310 / rect.width - 155;
    const y = (event.clientY - rect.top) * 288 / rect.height - 144;
    select(Math.hypot(x, y) <= hub || Math.abs(x) > 155 || Math.abs(y) > 144
      ? -1 : (Math.round(Math.atan2(x, -y) * 3 / Math.PI) + 6) % 6);
  }
  return (
    <div ref={root} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={6}
      aria-valuenow={selected + 1} aria-valuetext={active ? `${active.name} ${score}, previous ${active.previous}` : `Average ${average}`}
      className="dl-focus-ring relative flex h-[288px] w-[310px] touch-pan-y select-none items-center justify-center rounded-[14px] font-sans tracking-[-0.2px] text-dl-ink-primary"
      onPointerMove={point} onPointerDown={point} onPointerLeave={() => select(-1)}
      onPointerCancel={() => select(-1)} onBlur={() => select(-1)}
      onKeyDown={e => {
        if (e.key === "Escape" && selected >= 0) {
          e.stopPropagation();
          e.preventDefault();
          select(-1);
        } else if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          const forward = e.key === "ArrowRight" || e.key === "ArrowUp";
          select(i => forward ? (i + 1) % 6 : i <= 0 ? 5 : i - 1);
        }
      }}>
      <svg className="pointer-events-none absolute inset-0" viewBox="-155 -144 310 288" aria-hidden>
        {items.map(({ name, score, previous }, i) => {
          const open = weights[i];
          const muted = total - open;
          const lean = weights.reduce((angle, w, j) => angle + w * turn[(i - j + 6) % 6], 0);
          const length = (radius(score) * (1 - .05 * muted) - hub + 5 * open) * growth(ms, i, openingLength[i]);
          const width = (31 + 15 * open - 10 * muted) * growth(ms, i, openingWidth[i] / 31);
          const mark = 5 + 3 * open;
          const outside = previous > score;
          const theta = i * Math.PI / 3;
          const distance = radius(score) + (i % 3 ? 23 : i === 0 ? 21 : 18.5) + 5 * open;
          const x = Math.sin(theta) * distance + [0, 18.5, 12.5, 0, -20, -23][i];
          const y = -Math.cos(theta) * distance;
          return (
            <g key={name}>
              <g transform={`rotate(${60 * i + lean})`}>
                <path d={outline(length, width)}
                  fill={`color-mix(in srgb, var(--dl-border-strong) ${muted * 100}%, var(--dl-ink-primary))`} />
                <line x1={-mark} x2={mark} y1={-radius(previous)} y2={-radius(previous)}
                  stroke={outside ? "var(--dl-ink-faint)" : "var(--dl-ink-inverse)"} strokeWidth="2" strokeLinecap="round"
                  opacity={reveal * (1 - muted)} />
              </g>
              <text transform={`translate(${x.toFixed(2)} ${(y + 5).toFixed(2)})`} textAnchor="middle" fontSize="14" fontWeight={500 + 100 * open}
                opacity={reveal} fill={`color-mix(in srgb, var(--dl-ink-primary) ${open * 100}%, color-mix(in srgb, var(--dl-ink-faint) ${muted * 100}%, var(--dl-ink-muted)))`}>
                {name}
              </text>
            </g>
          );
        })}
      </svg>
      <span aria-hidden className="pointer-events-none flex text-[24px] leading-[29px] font-semibold proportional-nums">
        {(seen || reduced) && String(score).split("").map((char, i, digits) => {
          const place = digits.length - 1 - i;
          return <Digit key={place} digit={Number(char)} place={place} reduced={reduced} />;
        })}
      </span>
      <span className="sr-only" aria-live="polite">{active?.name ?? "Average"} {score}</span>
    </div>
  );
}
