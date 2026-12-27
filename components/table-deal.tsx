"use client";

import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { easeMicro, travelEase, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const cards = [
  { rank: "7", name: "Seven of hearts", path: "M16 28C13 25 4 19 4 11a7 7 0 0 1 12-4 7 7 0 0 1 12 4c0 8-9 14-12 17Z" },
  { rank: "Q", name: "Queen of spades", path: "M16 2C13 5 4 12 4 19c0 6 7 8 11 4l-2 6h6l-2-6c4 4 11 2 11-4 0-7-9-14-12-17Z" },
  { rank: "4", name: "Four of diamonds", path: "M16 2 27 16 16 30 5 16Z" },
];

const flight = T_TRAVEL + T_PRESS;
const landed = flight + 2 * T_ENTER;
const end = landed + T_ENTER;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function pose(time: number, i: number) {
  const side = i - 1;
  const t = clamp((time - i * T_ENTER) / flight);
  const air = clamp(t / 0.8);
  const arc = 4 * air * (1 - air);
  const slide = 1 - (1 - clamp((t - 0.8) / 0.2)) ** 2;
  const fan = travelEase(clamp((time - landed) / T_ENTER));
  const deck = [-2, 2, 6][i] + (i ? 92 * travelEase(clamp(time / T_ENTER)) : 0);
  const x = deck * (1 - air) + (side * 106 + 7) * air - 7 * slide - side * 9 * fan;
  const y = (-3 + 2 * i) * (1 - air) + 7 * air - 39 * arc + (side ? 3 : -13) * fan;
  const tilt = [0, 2, 5][i] * (1 - air) - 16 * arc + side * 12 * fan;
  const flip = 180 * travelEase(clamp((air - 0.22) / 0.67));
  return `translate3d(${x}px,${y}px,0) rotate(${tilt}deg) perspective(650px) rotateY(${flip}deg)`;
}

const surface = "absolute inset-0 rounded-[16px] border border-[#09090b0d] shadow-[0_18px_34px_#0000002e] backface-hidden";

function PlayingCard({ index, clock, open, reduced, active, highlight, toggle }: {
  index: number;
  clock: MotionValue<number>;
  open: boolean;
  reduced: boolean;
  active: number | null;
  highlight: (index: number | null) => void;
  toggle: (trusted: boolean) => void;
}) {
  const card = cards[index];
  const transform = useTransform(clock, time => pose(reduced ? (time < end / 2 ? 0 : end) : time, index));
  const selected = active === index;
  const spread = active === null ? 0 : Math.sign(index - active) * 7;
  return (
    <motion.button type="button"
      aria-label={open ? `${card.name}, gather cards` : "Deal cards"}
      aria-hidden={!open && index !== 0} tabIndex={open || !index ? 0 : -1}
      className="dl-focus-ring-offset absolute left-1/2 top-1/2 -ml-12 -mt-[68px] h-[136px] w-24 cursor-pointer rounded-[16px]"
      style={{ transform, zIndex: selected ? 4 : 3 - index, transformStyle: "preserve-3d" }}
      onPointerEnter={e => { if (open && e.pointerType !== "touch") highlight(index); }}
      onPointerLeave={() => highlight(null)}
      onFocus={() => { if (open) highlight(index); }}
      onBlur={() => highlight(null)}
      onClick={event => toggle(event.isTrusted)}>
      <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0"
        style={{ transformStyle: "preserve-3d" }}
        initial={false}
        animate={{ x: reduced ? 0 : -spread, y: selected && !reduced ? -14 : 0 }}
        transition={{ duration: reduced ? 0 : T_ENTER, ease: easeMicro }}>
        <span className={`${surface} bg-dl-inverse`}>
          <span className="absolute inset-0 m-auto size-10 bg-dl-ink-inverse"
            style={{ mask: "url(/table-deal/back.svg) center no-repeat" }} />
        </span>
        <span className={`${surface} bg-dl-canvas ${index === 1 ? "text-dl-ink-primary" : "text-dl-danger"}`}
          style={{ transform: "rotateY(180deg)" }}>
          <span className="absolute left-[11px] top-2 text-2xl font-semibold leading-7 tracking-[-1px] tabular-nums">{card.rank}</span>
          <svg className="absolute left-[54px] top-[94px] size-8 fill-current" viewBox="0 0 32 32">
            <path d={card.path} />
          </svg>
        </span>
      </motion.span>
    </motion.button>
  );
}

export function TableDeal({ defaultDealt = false, onDealtChange, className }: {
  defaultDealt?: boolean;
  onDealtChange?: (dealt: boolean) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultDealt);
  const requested = useRef(defaultDealt);
  const [active, setActive] = useState<number | null>(null);
  const [settled, setSettled] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const clock = useMotionValue(defaultDealt ? end : 0);
  const reduced = useReducedMotion();
  const opacity = useTransform(clock, time => reduced ? Math.abs(1 - 2 * time / end) : 1);

  useLayoutEffect(() => {
    clock.stop();
    const target = open ? end : 0;
    const remaining = Math.abs(target - clock.get());
    const duration = remaining * (reduced ? T_EXIT / end : open ? 1 : T_EXIT / T_ENTER);
    const animation = animate(clock, target, {
      duration, ease: "linear", onComplete: () => setSettled(true),
    });
    return () => animation.stop();
  }, [clock, open, reduced]);

  function toggle(trusted: boolean) {
    if (open && trusted) root.current?.querySelector("button")?.focus({ preventScroll: true });
    setActive(null);
    setSettled(settled && requested.current !== open);
    requested.current = !requested.current;
    setOpen(requested.current);
    onDealtChange?.(requested.current);
  }

  return (
    <motion.div style={{ opacity }} ref={root} role="group" aria-label="Playing cards" data-dealt={open} data-settled={settled}
      className={`relative h-[244px] w-[344px] select-none ${className ?? ""}`}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          toggle(event.isTrusted);
        }
      }}>
      <span aria-hidden="true" className="absolute left-1/2 top-1/2 -ml-12 -mt-[68px] h-[136px] w-24 cursor-pointer"
        onClick={event => toggle(event.isTrusted)} />
      {cards.map((card, index) => (
        <PlayingCard key={card.rank} index={index} clock={clock} open={open} reduced={reduced}
          active={settled ? active : null} highlight={setActive} toggle={toggle} />
      ))}
      <span role="status" className="sr-only">{open ? cards.map(card => card.name).join(", ") : "Cards gathered"}</span>
    </motion.div>
  );
}
