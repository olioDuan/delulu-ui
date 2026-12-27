"use client";

import { Check } from "lucide-react";
import { animate, motion, useMotionValue, useMotionValueEvent, useSpring } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, easeMicro, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type Flight = { time: string; price: number };
export type BestOfThreeProps = {
  flights: readonly [Flight, Flight, Flight];
  recommended: 0 | 1 | 2;
  onChoice?: (flight: Flight | null) => void;
};

function minutes(time: string) {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

function duration(amount: number, spoken = false) {
  const part = (n: number, short: string, long: string) => n ? n + " " + (spoken ? long + (n === 1 ? "" : "s") : short) : "";
  return [part(Math.floor(amount / 60), "hr", "hour"), part(amount % 60, "min", "minute")].filter(Boolean).join(" ");
}

function difference(row: Flight, best: Flight) {
  const cost = row.price - best.price;
  const gap = minutes(row.time) - minutes(best.time);
  const amount = Math.abs(gap);
  return {
    cost,
    gap,
    price: (cost < 0 ? "−" : "+") + "$" + Math.abs(cost),
    time: gap ? duration(amount) + (gap < 0 ? " sooner" : " later") : "",
    spoken: (cost ? "$" + Math.abs(cost) + (cost < 0 ? " less" : " more") : "Same price")
      + (gap ? ", " + duration(amount, true) + (gap < 0 ? " sooner" : " later") : ""),
  };
}

const STEP = 72;
const tone = (delta: number) => delta === 0 ? "" : delta < 0
  ? "text-[color-mix(in_srgb,var(--dl-status-success)_75%,var(--dl-ink-primary))]"
  : "text-[color-mix(in_srgb,var(--dl-status-danger)_90%,var(--dl-ink-primary))]";

export function BestOfThree({ flights, recommended, onChoice }: BestOfThreeProps) {
  const reduced = useReducedMotion();
  const [looking, setLooking] = useState(true);
  const [passing, setPassing] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const y = useMotionValue(0);
  const trail = useSpring(y, { stiffness: 530, damping: 40 });
  const target = chosen ?? recommended;
  const searching = looking && !reduced;
  const preview = chosen === null && !searching ? hover ?? focus : null;
  const active = searching ? passing : target;

  useMotionValueEvent(y, "change", value => {
    if (searching) setPassing(Math.round(value / STEP));
  });

  useEffect(() => {
    y.stop();
    const start = y.get();
    const end = target * STEP;
    if (reduced) {
      y.set(end);
      return;
    }
    if (searching) {
      const route = [start, STEP, 2 * STEP, STEP, 0];
      if (recommended !== 1) route.push(STEP);
      const scan = animate(y, route, {
        duration: (route.length - 1) * T_TRAVEL, ease: EASE_TRAVEL,
        onComplete: () => setLooking(false),
      });
      return () => scan.stop();
    }
    if (start === end) return;
    const slide = animate(y, end, chosen === null
      ? { duration: T_MICRO, ease: easeMicro }
      : { duration: T_TRAVEL, ease: EASE_TRAVEL });
    return () => slide.stop();
  }, [chosen, reduced, recommended, searching, target, y]);

  function choose(index: number) {
    const next = chosen === index ? null : index;
    setLooking(false);
    setHover(null);
    setChosen(next);
    onChoice?.(next === null ? null : flights[next]);
  }

  function inspect(index: number) {
    setLooking(false);
    setHover(index);
  }

  const swap = (show: boolean) => ({
    duration: show ? T_EXIT : T_PRESS, delay: show ? 0.08 : 0, ease: EASE_ENTER,
  });
  const fade = (show: boolean) => ({
    duration: reduced || !show ? T_EXIT : T_ENTER, ease: show ? EASE_ENTER : EASE_EXIT,
  });

  return (
    <div role="group" aria-label="Flights" data-flight-list=""
      className="relative h-[216px] w-[346px] font-sans font-semibold whitespace-nowrap text-dl-ink-primary proportional-nums"
      onPointerCancel={() => setHover(null)}>
      <span role="status" className="sr-only">
        {!searching ? "Recommended flight " + flights[recommended].time : ""}
      </span>
      {flights.map((flight, i) => {
        const folded = chosen !== null && i !== chosen;
        const comparing = preview === i && i !== recommended;
        const lit = active === i || comparing;
        const diff = difference(flight, flights[recommended]);
        return (
          <motion.button key={i} type="button" ref={el => { buttons.current[i] = el; }}
            aria-label={flight.time + ", $" + flight.price + (i === recommended ? "" : ", " + diff.spoken)}
            aria-pressed={chosen === i} disabled={folded} aria-hidden={folded} data-comparing={comparing}
            className="group relative flex h-[72px] w-full cursor-pointer items-center justify-between pl-14 outline-none disabled:pointer-events-none"
            initial={false} animate={{ opacity: folded ? 0 : lit ? 1 : 0.59, y: folded && !reduced ? (target - i) * STEP * 0.55 : 0 }}
            transition={{ opacity: fade(lit), y: { duration: reduced ? 0 : folded ? T_EXIT : T_ENTER, ease: folded ? EASE_EXIT : EASE_ENTER } }}
            onPointerEnter={e => { if (e.pointerType !== "touch") inspect(i); }}
            onPointerMove={e => { if (e.pointerType !== "touch") inspect(i); }}
            onPointerLeave={() => setHover(current => current === i ? null : current)}
            onFocus={e => {
              if (e.currentTarget.matches(":focus-visible")) {
                setLooking(false);
                setHover(null);
                setFocus(i);
              }
            }}
            onBlur={() => setFocus(null)}
            onClick={() => choose(i)}
            onKeyDown={e => {
              if (e.key === "Escape" && chosen !== null) choose(i);
              if (chosen !== null) return;
              const offset = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
              if (!offset) return;
              e.preventDefault();
              if (e.isTrusted) buttons.current[(i + offset + 3) % 3]?.focus({ preventScroll: true });
            }}>
            <span aria-hidden="true" data-focus=""
              className="pointer-events-none absolute inset-y-0 -inset-x-2 rounded-[14px] outline-offset-2 outline-transparent group-focus-visible:outline-2 group-focus-visible:shadow-[var(--dl-focus-ring)]" />
            <span className="text-[30px] tracking-[-1px]">{flight.time}</span>
            <span className="grid items-center justify-items-end">
              <motion.span className="col-start-1 row-start-1 text-[24px] tracking-[-0.6px]"
                initial={false} animate={{ opacity: comparing ? 0 : 1 }} transition={swap(!comparing)}>
                ${flight.price}
              </motion.span>
              {i !== recommended && (
                <motion.span className="col-start-1 row-start-1 flex gap-3 text-[17px]"
                  initial={false} animate={{ opacity: comparing ? 1 : 0 }} transition={swap(comparing)}>
                  <span className={tone(diff.cost)}>{diff.price}</span>
                  <span className={tone(diff.gap)}>{diff.time}</span>
                </motion.span>
              )}
            </span>
          </motion.button>
        );
      })}
      <motion.span aria-hidden="true" style={{ y: trail }}
        className="pointer-events-none absolute top-[25px] left-[9px] size-[22px] rounded-full bg-dl-inverse"
        initial={false} animate={{ opacity: searching ? 0.12 : 0 }} transition={{ duration: T_PRESS }} />
      <motion.span aria-hidden="true" style={{ y }} data-seal=""
        className="pointer-events-none absolute top-4 left-0 grid size-10 place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse">
        <motion.svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"
          strokeLinejoin="round" className="absolute" animate={{ opacity: chosen === null ? 1 : 0 }} transition={{ duration: T_PRESS }}>
          <path d="M10 2.5 12 8 17.5 10 12 12 10 17.5 8 12 2.5 10 8 8Z" />
        </motion.svg>
        <motion.span initial={false} animate={{ opacity: chosen === null ? 0 : 1 }} transition={fade(chosen !== null)}>
          <Check size={20} strokeWidth={2.5} />
        </motion.span>
      </motion.span>
    </div>
  );
}
