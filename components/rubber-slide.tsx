"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { EASE_PRESS, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const WIDTH = 290;
const LIMIT = 26;
const clamp = (v: number, max = WIDTH) => Math.max(0, Math.min(max, v));
const integer = (v: number) => Math.round(clamp(v, 100));
const spring = { type: "spring", stiffness: 510, damping: 24 } as const;

function unbend(x: number) {
  const extra = x - clamp(x);
  return clamp(x) + extra / Math.max(0.001, 1 - Math.abs(extra) / LIMIT);
}

function bend(raw: number) {
  const extra = raw - clamp(raw);
  if (extra) return clamp(raw) + extra / (1 + Math.abs(extra) / LIMIT);
  const tick = Math.round(raw / 29) * 29;
  const distance = raw - tick;
  return tick === 0 || tick === WIDTH ? raw :
    raw - Math.sign(distance) * Math.min(Math.abs(distance), clamp((5 - Math.abs(distance)) / 2, 1.5));
}

interface Drag {
  trusted: boolean;
  id: number;
  start: number;
  offset: number;
  pointer: number;
  time: number;
  speed: number;
}

export interface RubberSlideProps {
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  "aria-label"?: string;
}

export function RubberSlide({ defaultValue = 42, onValueChange, "aria-label": label = "Value" }: RubberSlideProps) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(() => integer(defaultValue));
  const current = useRef(value);
  const drag = useRef<Drag | null>(null);
  const idle = useRef<number | undefined>(undefined);
  const x = useMotionValue(value * WIDTH / 100);
  const stretch = useMotionValue(0);
  const tilt = useMotionValue(0);
  const length = useTransform(stretch, s => 1 + s / WIDTH);
  const thickness = useTransform(stretch, s => 1 - s * 5 / (22 * 14));
  const caps = useTransform(stretch, s => `${7 * (1 - s * 5 / (22 * 14)) / (1 + s / WIDTH)}px / 7px`);
  const fill = useTransform([x, stretch], ([p, s]: number[]) => clamp(p / (WIDTH + s), 1));
  const [left, setLeft] = useState(false);
  const [held, setHeld] = useState(false);
  const clicked = useRef(false);

  function publish(next: number) {
    if (next === current.current) return;
    current.current = next;
    setValue(next);
    onValueChange?.(next);
  }

  const upright = useCallback(() => {
    window.clearTimeout(idle.current);
    tilt.stop();
    if (reduced) tilt.jump(0);
    else animate(tilt, 0, spring);
  }, [tilt, reduced]);

  const settle = useCallback((speed = 0) => {
    upright();
    x.stop();
    stretch.stop();
    const target = current.current * WIDTH / 100;
    if (reduced) {
      x.jump(target);
      stretch.jump(0);
      return;
    }
    const extra = stretch.get();
    const velocity = Math.max(-400, Math.min(400, speed));
    const travel = Math.abs(target - x.get()) > LIMIT;
    animate(x, target, { ...spring, damping: travel ? 44 : spring.damping, velocity: extra ? velocity : velocity * 0.15 });
    animate(stretch, 0, { ...spring, velocity: extra ? velocity * (target ? 1 : -1) : 0 });
  }, [reduced, stretch, upright, x]);

  const finish = useCallback((id?: number) => {
    const d = drag.current;
    if (!d || (id !== undefined && id !== d.id)) return;
    drag.current = null;
    setHeld(false);
    settle(performance.now() - d.time < 70 ? d.speed : 0);
  }, [settle]);

  useEffect(() => {
    const blur = () => finish();
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("blur", blur);
      window.clearTimeout(idle.current);
    };
  }, [finish]);

  function local(el: HTMLElement, clientX: number) {
    const rect = el.getBoundingClientRect();
    return (clientX - rect.left) * WIDTH / (rect.width || WIDTH);
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    clicked.current = true;
    if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
    x.stop();
    stretch.stop();
    const p = local(e.currentTarget, e.clientX);
    const grab = Math.abs(p - x.get()) < 18 || (e.target as Element).closest("[data-knob]");
    drag.current = {
      trusted: e.isTrusted, id: e.pointerId, start: current.current,
      offset: grab ? unbend(x.get()) - p : 0,
      pointer: p, time: performance.now(), speed: 0,
    };
    setHeld(true);
    if (!grab) {
      publish(integer(p * 100 / WIDTH));
      x.jump(clamp(p));
      stretch.jump(0);
    }
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!e.buttons) return finish(d.id);
    const pointer = local(e.currentTarget, e.clientX);
    const raw = pointer + d.offset;
    const next = reduced ? clamp(raw) : bend(raw);
    const now = performance.now();
    const dt = Math.max(8, now - d.time) / 1000;
    const fingerSpeed = (pointer - d.pointer) / dt;
    d.speed = (next - x.get()) / dt;
    d.pointer = pointer;
    d.time = now;
    x.set(next);
    stretch.set(Math.abs(next - clamp(next)));
    setLeft(next < 0);
    publish(integer(next * 100 / WIDTH));
    if (!reduced && fingerSpeed) {
      window.clearTimeout(idle.current);
      tilt.stop();
      animate(tilt, -17 * Math.tanh(fingerSpeed / 650), { ...spring, stiffness: 950, damping: 43 });
      idle.current = window.setTimeout(upright, 65);
    }
  }

  function select(next: number) {
    drag.current = null;
    setHeld(false);
    publish(integer(next));
    settle();
  }

  useEffect(() => {
    if (!held || !drag.current?.trusted) return;
    function cancel(e: KeyboardEvent) {
      if (e.key !== "Escape" || !drag.current?.trusted) return;
      e.preventDefault();
      e.stopPropagation();
      select(drag.current.start);
    }
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  });

  return (
    <div className="pointer-events-none relative h-[110px] w-[424px] shrink-0">
      <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
        className="dl-focus-ring pointer-events-auto absolute top-[42px] left-[67px] h-[68px] w-[290px] touch-pan-y cursor-pointer rounded-full select-none"
        onPointerDown={down} onPointerMove={move}
        onPointerUp={e => finish(e.pointerId)} onPointerCancel={e => finish(e.pointerId)}
        onLostPointerCapture={e => finish(e.pointerId)}
        onClick={e => {
          const handled = clicked.current && e.detail > 0;
          clicked.current = false;
          if (!handled && !drag.current) select(e.clientX ? local(e.currentTarget, e.clientX) * 100 / WIDTH : 50);
        }}
        onKeyDown={e => {
          const delta: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
          if (e.key === "Escape" && drag.current) select(drag.current.start);
          else if (e.key === "Home") select(0);
          else if (e.key === "End") select(100);
          else if (Object.hasOwn(delta, e.key)) select(current.current + delta[e.key]);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}>
        <motion.div aria-hidden className="absolute inset-x-0 top-[27px] h-[14px] overflow-hidden bg-dl-hairline-strong"
          style={{ borderRadius: caps, scaleX: length, scaleY: thickness, originX: left ? 1 : 0 }}>
          <motion.div className="h-full origin-left bg-dl-inverse" style={{ scaleX: fill }} />
        </motion.div>
        <motion.div aria-hidden data-knob="" className="absolute top-[17px] -left-[17px] size-[34px] cursor-grab active:cursor-grabbing" style={{ x }}>
          <motion.div className="absolute inset-0 rounded-full border border-black/5 bg-white shadow-[0_18px_34px_#0000002e]"
            animate={{ scale: held && !reduced ? 0.97 : 1 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }} />
          <motion.div className="absolute -top-[51px] -left-[13px] flex h-[42px] w-[60px] items-center justify-center rounded-full bg-dl-inverse text-[18px] font-semibold text-dl-ink-inverse tabular-nums"
            style={{ rotate: tilt, originY: 1 }}>
            {[...String(value)].map((digit, i, digits) => (
              <span className="overflow-hidden leading-[24px]" key={digits.length - i}>
                <AnimatePresence initial={false}>
                  <motion.span key={digit} className="block" initial={reduced ? false : { y: 6, opacity: 0.6 }}
                    animate={{ y: 0, opacity: 1 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }}>{digit}</motion.span>
                </AnimatePresence>
              </span>
            ))}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
