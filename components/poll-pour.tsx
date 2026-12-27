"use client";

import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { deep, pale } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface PollOption {
  id: string;
  label: string;
  /** Votes from everyone else. The current person's vote is added on top. */
  votes: number;
  /** A color that belongs to the answer, such as orange for warmer. Black and gray without one. */
  hue?: string;
}

export interface PollPourProps {
  options: readonly PollOption[];
  /** The option this person voted for, or null before they vote. */
  value: string | null;
  /** Called with the option picked, or with null when the chosen option is picked again to take the vote back. */
  onValueChange: (id: string | null) => void;
  /** Accessible name of the poll. */
  label?: string;
}

const W = 330;
const MIN = 56;
const NUMBER = 70;
const BAR = W - NUMBER - 20;
const PAD = 26;
const GAP = 16;
const POUR = T_TRAVEL + T_ENTER;
const FAINT = 0.36;
const DIGIT = 30;

type Tween = { delay?: number; duration: number; ease?: readonly [number, number, number, number] };
function to(value: MotionValue<number>, target: number, options: Tween, instant: boolean) {
  value.stop();
  if (instant) value.set(target);
  else animate(value, target, options);
}

function Place({ n, place }: { n: MotionValue<number>; place: number }) {
  const p = 10 ** place;
  const y = useTransform(n, v => -((Math.floor(v / p) % 10) + Math.max(0, (v % p) - (p - 1))) * DIGIT);
  const opacity = useTransform(n, v => (place ? Math.min(1, Math.max(0, v - (p - 1))) : 1));
  return (
    <motion.span className="block h-[30px] overflow-hidden" style={{ opacity }}>
      <motion.span className="flex flex-col" style={{ y }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d, i) => (
          <span key={i} className="block h-[30px] leading-[30px]">{d}</span>
        ))}
      </motion.span>
    </motion.span>
  );
}

function Row({ option, count, max, voted, chosen, labelWidth, reduced, onPick, measure }: {
  option: PollOption;
  count: number;
  max: number;
  voted: boolean;
  chosen: boolean;
  labelWidth: number;
  reduced: boolean;
  onPick: () => void;
  measure: (el: HTMLSpanElement | null) => void;
}) {
  const bar = voted ? Math.max(MIN, (count / max) * BAR) : W;
  const inside = bar + GAP + labelWidth > W - NUMBER - 12;
  const offset = voted ? (inside ? PAD : bar + GAP) - (W - labelWidth) / 2 : 0;

  const width = useMotionValue(bar);
  const shift = useMotionValue(offset);
  const gray = useMotionValue(voted ? 1 : 0);
  const black = useMotionValue(chosen ? 1 : 0);
  const shadow = useMotionValue(voted ? 0 : 1);
  const n = useMotionValue(voted ? count : 0);
  const ink = useMotionValue(voted ? (chosen ? 1 : FAINT) : 0);
  const clipPath = useTransform(width, v => `inset(0px ${W - v}px 0px 0px round 28px)`);
  const shadowOpacity = useTransform([width, shadow], ([w, o]: number[]) => o * Math.min(1, Math.max(0, (w - (W - 40)) / 40)));
  const countOpacity = useTransform([width, ink], ([w, i]: number[]) => i * Math.min(1, Math.max(0, (W - 4 - w) / 40)));
  const mounted = useRef(false);
  const wasVoted = useRef(voted);

  useLayoutEffect(() => {
    const instant = !mounted.current;
    mounted.current = true;
    const first = voted && !wasVoted.current;
    wasVoted.current = voted;
    width.stop();
    const pour = first && !(width.get() < W - 0.5);
    const wait = pour && !reduced ? T_PRESS : 0;
    const travel = { delay: wait, duration: pour ? POUR : T_TRAVEL, ease: EASE_TRAVEL };
    to(width, bar, travel, instant || reduced);
    to(shift, offset, travel, instant || reduced);
    to(black, chosen ? 1 : 0, chosen
      ? { duration: T_PRESS, ease: EASE_PRESS }
      : { delay: voted || reduced ? 0 : T_TRAVEL - T_EXIT, duration: T_EXIT, ease: EASE_EXIT }, instant);
    to(gray, voted ? 1 : 0, voted ? { delay: wait, duration: T_ENTER, ease: EASE_ENTER } : { duration: T_EXIT, ease: EASE_EXIT }, instant);
    to(shadow, voted ? 0 : 1, voted
      ? { delay: wait, duration: T_EXIT, ease: EASE_EXIT }
      : { delay: reduced ? 0 : T_TRAVEL - T_PRESS, duration: T_ENTER, ease: EASE_ENTER }, instant);
    to(ink, voted ? (chosen ? 1 : FAINT) : 0, voted
      ? { delay: wait, duration: pour ? T_ENTER : T_PRESS, ease: EASE_ENTER }
      : { duration: reduced ? T_EXIT : T_TRAVEL, ease: EASE_EXIT }, instant);
    if (voted) to(n, count, { delay: wait, duration: pour ? POUR : T_TRAVEL, ease: EASE_TRAVEL }, instant || reduced);
    else if (!reduced) to(n, 0, { duration: T_TRAVEL, ease: EASE_TRAVEL }, instant);
    else to(n, 0, { delay: T_EXIT, duration: 0 }, instant);
    return () => [width, shift, black, gray, shadow, ink, n].forEach(v => v.stop());
  }, [bar, offset, voted, chosen, count, reduced, width, shift, black, gray, shadow, ink, n]);

  const places = String(count + 1).length;
  const label = (
    <motion.span aria-hidden className="absolute inset-0 flex items-center justify-center" style={{ x: shift }}>
      <span className="whitespace-nowrap text-[18px] font-semibold leading-[26px]">{option.label}</span>
    </motion.span>
  );
  return (
    <button type="button" aria-pressed={chosen}
      aria-label={voted ? `${option.label}, ${count} ${count === 1 ? "vote" : "votes"}` : option.label}
      onClick={onPick}
      className="relative block h-14 w-[330px] cursor-pointer rounded-full text-dl-ink-primary outline-none select-none motion-safe:transition-transform motion-safe:duration-dl-press motion-safe:ease-dl-press motion-safe:active:scale-[.98]">
      <motion.span aria-hidden className="absolute inset-0 rounded-full shadow-[0_8px_22px_#00000014]" style={{ opacity: shadowOpacity }} />
      <motion.span aria-hidden className="absolute inset-0" style={{ clipPath }}>
        <span className="absolute inset-0 rounded-full bg-dl-canvas ring-1 ring-inset ring-dl-ink-primary/5" />
        <motion.span className="absolute inset-0 bg-dl-hairline-strong" style={{ opacity: gray, background: option.hue && pale(option.hue) }} />
      </motion.span>
      <motion.span aria-hidden className="absolute inset-0 flex items-center justify-center" style={{ x: shift }}>
        <span ref={measure} className="whitespace-nowrap text-[18px] font-semibold leading-[26px]">{option.label}</span>
      </motion.span>
      <motion.span aria-hidden className="absolute inset-y-0 right-0 flex w-[70px] items-center justify-end text-[24px] font-semibold tracking-[-0.6px] tabular-nums"
        style={{ opacity: countOpacity }}>
        {Array.from({ length: places }, (_, i) => <Place key={places - 1 - i} n={n} place={places - 1 - i} />)}
      </motion.span>
      <motion.span aria-hidden className="absolute inset-0" style={{ clipPath, opacity: black }}>
        <span className="absolute inset-0 bg-dl-inverse" style={{ background: option.hue && deep(option.hue, 92) }} />
        <span className={option.hue ? "text-white" : "text-dl-ink-inverse"}>{label}</span>
      </motion.span>
      <span aria-hidden data-ring="" style={{ right: voted ? -14 : 0 }}
        className="absolute inset-y-0 left-0 rounded-full [:focus-visible>&]:[outline:var(--dl-focus-ring-offset-outline)] [:focus-visible>&]:[outline-offset:var(--dl-focus-ring-offset-gap)] [:focus-visible>&]:[box-shadow:var(--dl-focus-ring-offset)]" />
    </button>
  );
}

export function PollPour({ options, value, onValueChange, label = "Poll" }: PollPourProps) {
  const reduced = useReducedMotion();
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const [widths, setWidths] = useState<number[]>([]);

  const names = options.map(o => o.label).join("\n");
  useLayoutEffect(() => {
    const read = () => {
      const next = labels.current.map(el => el?.offsetWidth ?? 0);
      setWidths(now => (now.join() === next.join() ? now : next));
    };
    read();
    let live = true;
    document.fonts?.ready.then(() => { if (live) read(); }, () => {});
    return () => { live = false; };
  }, [names]);

  const [removed, setRemoved] = useState(false);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(false), 2000);
    return () => clearTimeout(t);
  }, [removed]);
  function pick(id: string) {
    const takeBack = id === value;
    setRemoved(takeBack);
    onValueChange(takeBack ? null : id);
  }

  const counts = options.map(o => o.votes + (o.id === value ? 1 : 0));
  const max = Math.max(1, ...counts);
  const voted = value !== null && options.some(o => o.id === value);
  const chosen = options.find(o => o.id === value);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length].focus();
  }

  return (
    <div role="group" aria-label={label} onKeyDown={move} className="flex w-[330px] flex-col gap-3">
      {options.map((option, i) => (
        <Row key={option.id} option={option} count={counts[i]} max={max} voted={voted}
          chosen={option.id === value} labelWidth={widths[i] ?? 0}
          reduced={reduced} onPick={() => pick(option.id)}
          measure={el => { labels.current[i] = el; }} />
      ))}
      <span className="sr-only" role="status">
        {chosen ? `Voted ${chosen.label}. ${options.map((o, i) => `${o.label} ${counts[i]}`).join(", ")}` : removed ? "Vote removed" : ""}
      </span>
    </div>
  );
}
