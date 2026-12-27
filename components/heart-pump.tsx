"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import {
  useEffect, useLayoutEffect, useRef, useState,
  type ComponentPropsWithoutRef, type KeyboardEvent, type PointerEvent,
} from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, easeMicro, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface HeartPumpProps
  extends Omit<ComponentPropsWithoutRef<"button">, "children" | "onChange" | "type" | "className" | "style"> {
  /** Likes before this visitor's presses. A long press returns to it. */
  count: number;
  /** Called with this visitor's own presses: after each one, and with 0 after an undo. */
  onChange?: (mine: number) => void;
}

export const HOLD_GRACE_MS = 220;
export const HOLD_UNDO_MS = 1100;
export const MAX_HEARTS = 12;
const ANNOUNCE_MS = 700;

const RED = "#dc2626";
const PUMPED = 88 / 96;
const PUMPED_GLYPH = 50 / 44;
const FILL_RADIUS = 49;

const HEART = "M17.3878 32.6174C17.3878 32.6174 0.0028031 20.7224 0.0028031 9.3764C-0.0489362 7.28596 0.616908 5.24086 1.88948 3.58158C3.16205 1.92231 4.96457 0.748978 6.99694 0.256931C9.02931 -0.235117 11.1689 -0.0161894 13.0595 0.877264C14.9501 1.77072 16.4776 3.28479 17.3878 5.1674C18.298 3.28479 19.8255 1.77072 21.7161 0.877264C23.6067 -0.0161894 25.7463 -0.235117 27.7787 0.256931C29.811 0.748978 31.6136 1.92231 32.8861 3.58158C34.1587 5.24086 34.8245 7.28596 34.7728 9.3764C34.7728 20.7224 17.3878 32.6174 17.3878 32.6174Z";

function Heart({ width }: { width: number }) {
  return (
    <svg width={width} height={width * 32.6174 / 34.7756} viewBox="0 0 34.7756 32.6174" fill="currentColor" className="block overflow-visible">
      <path d={HEART} />
    </svg>
  );
}

const mod = (n: number) => ((n % 10) + 10) % 10;
const spread = (n: number, step: number) => (n * step) % 1;

type Flight = { id: number; x: number; rise: number; size: number; duration: number };

function flightFor(id: number, speed: number, low: boolean): Flight {
  const rise = 72 + 50 * speed + 6 * spread(id, 0.618);
  const turn = id >> 1;
  return {
    id,
    x: (turn % 2 ? 1 : -1) * (low ? 58 + 16 * spread(id, 0.754) : 16 + 40 * spread(id, 0.754)),
    rise: Math.round(low ? rise * 0.45 : rise),
    size: low ? [14, 12, 16][turn % 3] : [24, 20, 14, 18][turn % 4],
    duration: 0.9 + 0.3 * spread(id, 0.37),
  };
}

function launch(slots: readonly (Flight | null)[], flight: Flight) {
  let target = slots.indexOf(null);
  if (target < 0) target = slots.reduce((oldest, slot, i) => slot!.id < slots[oldest]!.id ? i : oldest, 0);
  return slots.map((slot, i) => i === target ? flight : slot);
}

function Face({ face, position }: { face: number; position: MotionValue<number> }) {
  const y = useTransform(position, at => `${(mod(face - at + 5) - 5) * 100}%`);
  return <motion.span className="absolute inset-0 text-center" style={{ y }}>{face}</motion.span>;
}

function Digit({ digit, rising }: { digit: number; rising: boolean }) {
  const position = useMotionValue(digit);
  const goal = useRef(digit);
  useLayoutEffect(() => {
    const from = goal.current;
    if (mod(from) === digit) return;
    goal.current = from + (rising ? mod(digit - from) : -mod(from - digit));
    position.stop();
    animate(position, goal.current, { duration: T_TRAVEL, ease: EASE_TRAVEL });
  }, [digit, rising, position]);
  return (
    <span className="relative block h-[29px] overflow-hidden">
      <span className="invisible">{digit}</span>
      {Array.from({ length: 10 }, (_, face) => <Face key={face} face={face} position={position} />)}
    </span>
  );
}

function squash(value: MotionValue<number>, peak: number, rest: number) {
  value.stop();
  animate(value, [value.get(), peak, rest], { duration: T_MICRO, times: [0, 0.3, 1], ease: [EASE_PRESS, easeMicro] });
}

function glide(value: MotionValue<number>, to: number, duration: number, ease: typeof EASE_ENTER | typeof EASE_TRAVEL | typeof EASE_PRESS | "linear" = EASE_TRAVEL) {
  value.stop();
  animate(value, to, { duration, ease });
}

type Hold = { id: number; draining: boolean; done: boolean; timers: number[]; off: () => void };

export function HeartPump({ count, onChange, "aria-label": label = "Like", ...rest }: HeartPumpProps) {
  const reduced = useReducedMotion();
  const [mine, setMine] = useState(0);
  const [rising, setRising] = useState(true);
  const [holding, setHolding] = useState(false);
  const [hearts, setHearts] = useState<readonly (Flight | null)[]>(() => Array<Flight | null>(MAX_HEARTS).fill(null));
  const total = count + mine;
  const [announced, setAnnounced] = useState(total);
  const liked = mine > 0;
  const pumping = liked && !reduced && hearts.some(Boolean);

  const button = useRef<HTMLButtonElement>(null);
  const presses = useRef(0);
  const lastPress = useRef(-Infinity);
  const flights = useRef(0);
  const hold = useRef<Hold | null>(null);
  const swallow = useRef(false);
  const base = useRef(1);

  const fill = useMotionValue(0);
  const scaleX = useMotionValue(1);
  const scaleY = useMotionValue(1);
  const glyph = useMotionValue(1);
  const clip = useTransform(fill, value => `circle(${value * FILL_RADIUS}px at 50% 50%)`);
  const under = useTransform(fill, value => value >= 0.999 ? 0 : 1);
  const cover = reduced ? { clipPath: "none", opacity: fill } : { clipPath: clip, opacity: 1 };

  function settle() {
    glide(scaleX, base.current, T_TRAVEL);
    glide(scaleY, base.current, T_TRAVEL);
  }

  useEffect(() => {
    if (pumping) return;
    base.current = 1;
    settle();
    glide(glyph, 1, T_TRAVEL);
  }, [pumping]);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(total), ANNOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [total]);

  function press() {
    const now = performance.now();
    const gap = now - lastPress.current;
    lastPress.current = now;
    const again = presses.current > 0;
    presses.current += 1;
    setMine(presses.current);
    setRising(true);
    onChange?.(presses.current);

    if (reduced) {
      glide(fill, 1, T_ENTER, EASE_ENTER);
      return;
    }
    if (fill.get() < 1) glide(fill, 1, T_TRAVEL, EASE_ENTER);
    if (!again) {
      squash(scaleX, 0.94, 1);
      squash(scaleY, 0.94, 1);
      squash(glyph, 0.62, 1);
      return;
    }
    const speed = Math.min(1, Math.max(0, (700 - gap) / 550));
    const added = Array.from({ length: speed > 0.4 ? 2 : 1 }, (_, i) => flightFor(++flights.current, speed, i === 1));
    setHearts(slots => added.reduce(launch, slots));
    base.current = PUMPED;
    squash(scaleX, PUMPED * 1.07, PUMPED);
    squash(scaleY, PUMPED * 0.86, PUMPED);
    squash(glyph, PUMPED_GLYPH * 0.86, PUMPED_GLYPH);
  }

  function undo() {
    if (presses.current === 0) return;
    presses.current = 0;
    lastPress.current = -Infinity;
    setMine(0);
    setRising(false);
    onChange?.(0);
    glide(fill, 0, reduced ? T_EXIT : T_TRAVEL);
    if (!reduced) squash(glyph, 0.82, 1);
  }

  function endHold(how: "up" | "held" | "gone") {
    const active = hold.current;
    if (!active) return;
    hold.current = null;
    active.timers.forEach(window.clearTimeout);
    active.off();
    setHolding(false);
    if (how !== "gone" && (active.draining || active.done)) {
      swallow.current = true;
      const clear = () => window.setTimeout(() => { swallow.current = false; }, 0);
      if (how === "up") clear();
      else window.addEventListener("pointerup", clear, { once: true });
    }
    if (active.draining && !active.done) glide(fill, 1, T_TRAVEL);
    if (!reduced) settle();
  }

  const end = useRef(endHold);
  useLayoutEffect(() => { end.current = endHold; });
  useEffect(() => () => end.current("held"), []);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button > 0 || event.isPrimary === false) return;
    endHold("held");
    swallow.current = false;
    const id = event.pointerId;
    const trusted = event.nativeEvent.isTrusted;
    const ours = (native: Event) => (native as globalThis.PointerEvent).pointerId === id && native.isTrusted === trusted &&
      (trusted || !(native.target instanceof Node) || !!button.current?.contains(native.target));
    const listeners = new AbortController();
    const listen = (type: string, handler: (native: Event) => void, capture = true) =>
      window.addEventListener(type, handler, { capture, signal: listeners.signal });
    listen("pointerup", native => { if (ours(native)) end.current("up"); });
    listen("pointercancel", native => { if (ours(native)) end.current("gone"); });
    listen("pointermove", native => {
      if (ours(native) && (native as globalThis.PointerEvent).buttons === 0) end.current("gone");
    });
    listen("blur", () => end.current("held"), false);

    const active: Hold = { id, draining: false, done: false, timers: [], off: () => listeners.abort() };
    hold.current = active;
    if (!reduced) {
      glide(scaleX, base.current * 0.95, T_PRESS, EASE_PRESS);
      glide(scaleY, base.current * 0.95, T_PRESS, EASE_PRESS);
    }
    if (presses.current === 0) return;
    active.timers = [
      window.setTimeout(() => {
        active.draining = true;
        setHolding(true);
        glide(fill, 0, (HOLD_UNDO_MS - HOLD_GRACE_MS) / 1000, "linear");
      }, HOLD_GRACE_MS),
      window.setTimeout(() => {
        active.done = true;
        setHolding(false);
        undo();
      }, HOLD_UNDO_MS),
    ];
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) press();
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      endHold("held");
      undo();
    }
  }

  const digits = String(total);
  return (
    <div data-heart-pump="" data-liked={liked} data-pumping={pumping} data-holding={holding}
      className="relative h-[206px] w-[160px] font-sans text-dl-ink-primary select-none">
      <div data-hearts="" aria-hidden="true" className="pointer-events-none absolute top-[110px] left-[80px]">
        {hearts.map((flight, slot) => (
          <span key={slot} className="absolute">
            {flight && (
              <motion.span key={flight.id} data-flying="" data-rise={flight.rise}
                className="absolute block"
                style={{ left: -flight.size / 2, top: -flight.size / 2, color: RED }}
                initial={{ x: 0, y: -30, scale: 0.6, opacity: 0 }}
                animate={{ x: flight.x, y: -flight.rise, scale: [0.6, 1, 0.55], opacity: [0, 1, 0.8, 0] }}
                transition={{
                  duration: flight.duration,
                  ease: "easeOut",
                  scale: { duration: flight.duration, times: [0, 0.35, 1], ease: "linear" },
                  opacity: { duration: flight.duration, times: [0, 0.12, 0.55, 1], ease: "linear" },
                }}
                onAnimationComplete={() => setHearts(slots => slots.map(other => other?.id === flight.id ? null : other))}>
                <Heart width={flight.size} />
              </motion.span>
            )}
          </span>
        ))}
      </div>

      <button {...rest} ref={button} type="button" aria-label={label} aria-keyshortcuts="Backspace Delete"
        onPointerDown={onPointerDown}
        onPointerLeave={event => {
          if (event.pointerType === "mouse" && hold.current?.draining) endHold("held");
        }}
        onLostPointerCapture={event => { if (hold.current?.id === event.pointerId) endHold("held"); }}
        onBlur={() => endHold("held")}
        onContextMenu={event => event.preventDefault()}
        onClick={() => {
          if (swallow.current) swallow.current = false;
          else press();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={event => { if (event.key === " ") event.preventDefault(); }}
        className="group absolute top-[62px] left-[32px] size-24 cursor-pointer touch-manipulation rounded-full outline-none select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]">
        <motion.span aria-hidden className="absolute inset-0" style={{ scaleX, scaleY }}>
          {([
            [!liked, "shadow-[0_8px_22px_rgb(0_0_0/0.08)]"],
            [pumping, "shadow-[0_18px_34px_rgb(0_0_0/0.18)]"],
            [liked && !pumping, "shadow-[0_14px_28px_rgb(0_0_0/0.22)]"],
          ] as const).map(([on, shadow]) => (
            <motion.span key={shadow} className={`absolute inset-0 rounded-full ${shadow}`}
              initial={false} animate={{ opacity: on ? 1 : 0 }} transition={{ duration: T_ENTER }} />
          ))}
          <motion.span className="absolute inset-0 rounded-full border border-dl-ink-primary/5 bg-dl-canvas" style={{ opacity: under }} />
          <motion.span data-fill="" className="absolute inset-0 rounded-full" style={{ ...cover, backgroundColor: RED }} />
          <span className="absolute inset-0 rounded-full group-focus-visible:shadow-[var(--dl-focus-ring)]" />
        </motion.span>
        <motion.span aria-hidden className="absolute inset-0" style={{ opacity: under }}>
          <motion.span className="absolute inset-0 flex items-center justify-center" style={{ scale: glyph }}>
            <Heart width={34.78} />
          </motion.span>
        </motion.span>
        <motion.span data-fill="" aria-hidden className="absolute inset-0 text-white" style={cover}>
          <motion.span className="absolute inset-0 flex items-center justify-center" style={{ scale: glyph }}>
            <Heart width={34.78} />
          </motion.span>
        </motion.span>
      </button>

      <div aria-hidden="true" data-count={total}
        className="absolute top-[170px] left-0 flex h-9 w-full items-center justify-center text-[24px] leading-[29px] font-semibold tracking-[-0.6px] tabular-nums">
        {[...digits].map((digit, i) => reduced ? (
          <span key={digits.length - i} className="relative block">
            <span className="invisible">{digit}</span>
            <AnimatePresence initial={false}>
              <motion.span key={digit} className="absolute inset-0 text-center" initial={{ opacity: 0 }}
                animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: T_EXIT, ease: EASE_EXIT }}>{digit}</motion.span>
            </AnimatePresence>
          </span>
        ) : <Digit key={digits.length - i} digit={Number(digit)} rising={rising} />)}
      </div>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announced} likes</span>
    </div>
  );
}
