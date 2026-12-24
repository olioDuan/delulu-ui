"use client";

import { Minus, Plus } from "lucide-react";
import { animate, AnimatePresence, motion, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { EASE_PRESS, EASE_TRAVEL, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const ROW = 76;
const CELL = 44;
const PAST = 0.13;
const GLIDE = 0.14;
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

export interface CarryCountProps {
  defaultValue?: number;
  min?: number;
  max?: number;
  onChange?: (value: number) => void;
  "aria-label"?: string;
}

function Reels({ value, down, reduced }: { value: number; down: boolean; reduced: boolean }) {
  const from = down ? Math.ceil(value) : Math.floor(value);
  const to = down ? Math.floor(value) : Math.ceil(value);
  const progress = Math.abs(value - from);
  const length = Math.max(String(from).length, String(to).length);
  const phases = Array.from({ length }, (_, place) =>
    String(from).at(-1 - place) === String(to).at(-1 - place) ? 0 : Math.max(0, 1 - (1 - progress) * 2 ** place));
  const count = String(from).length + (String(to).length - String(from).length) * phases[length - 1];
  if (reduced) {
    const rounded = Math.round(value);
    return <AnimatePresence initial={false}>
      <motion.span key={rounded} className="absolute inset-0 flex items-center justify-center"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: T_EXIT }}>
        {String(rounded).split("").map((d, i) => <span className="w-11" key={i}>{d}</span>)}
      </motion.span>
    </AnimatePresence>;
  }
  return Array.from({ length }, (_, place) => {
    const a = String(from).at(-1 - place);
    const b = String(to).at(-1 - place);
    const phase = phases[place];
    const x = ((count - 1) / 2 - place) * CELL;
    return <span key={place} data-place={place} className="absolute inset-y-0 left-1/2 -ml-[22px] w-11"
      style={{ transform: `translateX(${x}px)` }}>
      {[a, b].map((digit, index) => {
        if (!digit || (index && !phase)) return null;
        const y = (index - phase) * (down ? -ROW : ROW);
        const presence = !a ? phase : !b ? 1 - phase : 1;
        return <span key={digit} className="absolute inset-0"
          style={{ transform: `translateY(${y}px) scale(${0.6 + 0.4 * presence})`, opacity: presence }}>
          {digit}
        </span>;
      })}
    </span>;
  });
}

export function CarryCount({
  defaultValue = 198, min = 0, max = 999, onChange, "aria-label": label = "Count",
}: CarryCountProps) {
  const reduced = useReducedMotion();
  const initial = clamp(Math.round(defaultValue), min, max);
  const position = useMotionValue(initial);
  const target = useRef(initial);
  const committed = useRef(initial);
  const [landed, setLanded] = useState(initial);
  const [announced, setAnnounced] = useState("");
  const [frame, setFrame] = useState({ value: initial, down: false });
  const [pressed, setPressed] = useState(0);
  const gesture = useRef<{ release: (cancel?: boolean, dispose?: boolean) => void } | null>(null);
  const spin = useRef<HTMLDivElement>(null);

  useMotionValueEvent(position, "change", value => {
    setFrame(prev => ({
      value,
      down: prev.value >= Math.ceil(value) || (prev.value > Math.floor(value) && prev.down),
    }));
  });
  useEffect(() => () => {
    gesture.current?.release(false, true);
    position.stop();
  }, [position]);

  function settle(request: number, velocity = 0) {
    position.stop();
    const current = position.get();
    const next = clamp(Math.round(request), min, max);
    target.current = next;
    function finish() {
      position.set(next);
      if (committed.current === next) return;
      committed.current = next;
      setLanded(next);
      setAnnounced(document.activeElement === spin.current ? "" : String(next));
      onChange?.(next);
    }
    if (reduced) return finish();
    const side = next === min ? -1 : next === max ? 1 : 0;
    if (side && (current - next) * side <= 0 && (current !== next || request !== next)) {
      const beyond = next + side * PAST;
      const out = velocity ? clamp(2 * Math.abs(beyond - current) / Math.abs(velocity), T_PRESS, T_TRAVEL)
        : current === next ? T_PRESS : T_TRAVEL;
      const back = T_TRAVEL * 0.6;
      animate(position, [current, beyond, next], {
        duration: out + back, times: [0, out / (out + back), 1],
        ease: [velocity ? [0.25, 0.5, 0.5, 1] : EASE_TRAVEL, EASE_TRAVEL], onComplete: finish,
      });
    } else if (current === next && !velocity) finish();
    else if (velocity || side) {
      animate(position, next, { type: "spring", stiffness: 330, damping: 36, velocity,
        restDelta: 0.001, restSpeed: 0.01, onComplete: finish });
    } else animate(position, next, { duration: T_TRAVEL, ease: EASE_TRAVEL, onComplete: finish });
  }

  function begin(event: ReactPointerEvent<HTMLElement>, direction: number) {
    if (event.button !== 0 || gesture.current) return;
    const { pointerId, isTrusted, currentTarget, clientY } = event;
    if (isTrusted) currentTarget.setPointerCapture(pointerId);
    position.stop();
    const start = position.get();
    const origin = target.current;
    const limit = direction > 0 ? max : min;
    const height = spin.current?.getBoundingClientRect().height || ROW;
    let trail = [{ time: performance.now(), value: start }];
    let velocity = 0;
    let dragged = false;
    let holding = false;
    let raf = 0;
    let timer = 0;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    function release(cancel = false, dispose = false) {
      listeners.abort();
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      gesture.current = null;
      if (dispose) return;
      setPressed(0);
      if (cancel) return settle(origin);
      if (direction) {
        if (!holding) return;
        position.stop();
        const reach = position.get() + velocity * GLIDE;
        return settle(direction > 0 ? Math.ceil(reach) : Math.floor(reach), velocity);
      }
      if (!dragged) return settle(target.current);
      position.stop();
      const first = trail[0];
      const last = trail[trail.length - 1];
      const speed = performance.now() - last.time > 100 ? 0
        : clamp((last.value - first.value) * 1000 / Math.max(16, last.time - first.time), -30, 30);
      settle(position.get() + speed * GLIDE, speed);
    }
    gesture.current = { release };
    if (direction) {
      const spent = origin === limit;
      if (!spent) setPressed(direction);
      settle(origin + direction);
      if (!spent) timer = window.setTimeout(() => {
        holding = true;
        position.stop();
        const base = position.get();
        let first = 0;
        const top = reduced ? 6 : 24;
        const ramp = (top - 3) / 14;
        function tick(now: number) {
          first ||= now;
          const t = (now - first) / 1000;
          velocity = direction * Math.min(top, 3 + 14 * t);
          const distance = t < ramp ? 3 * t + 7 * t * t : 3 * ramp + 7 * ramp * ramp + top * (t - ramp);
          const v = base + direction * distance;
          if (v <= min || v >= max) {
            holding = false;
            setPressed(0);
            settle(v, velocity);
            return;
          }
          position.set(v);
          raf = requestAnimationFrame(tick);
        }
        raf = requestAnimationFrame(tick);
      }, 330);
    }
    const matches = (e: PointerEvent) => e.pointerId === pointerId && e.isTrusted === isTrusted &&
      (isTrusted || !(e.target instanceof Node) || currentTarget.contains(e.target));
    function end(e: PointerEvent) {
      if (!matches(e)) return;
      release(e.isTrusted && e.type === "pointercancel" && !!direction && !holding);
    }
    window.addEventListener("pointermove", e => {
      if (!matches(e)) return;
      if (isTrusted && e.buttons === 0) return release();
      if (direction) return;
      if (Math.abs(clientY - e.clientY) > 3) dragged = true;
      const raw = start + (clientY - e.clientY) / height;
      const bounded = clamp(raw, min, max);
      const value = bounded + 0.18 * Math.tanh(raw - bounded);
      const time = performance.now();
      trail.push({ time, value });
      while (trail.length > 2 && time - trail[0].time > 80) trail = trail.slice(1);
      position.set(value);
    }, options);
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
    currentTarget.addEventListener("lostpointercapture", end, options);
    window.addEventListener("blur", () => release(), options);
    if (isTrusted) window.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        release(true);
      }
    }, { ...options, capture: true });
  }

  function button(direction: number) {
    const plus = direction > 0;
    const Icon = plus ? Plus : Minus;
    const active = pressed === direction;
    const disabled = plus ? frame.value >= max : frame.value <= min;
    return <button type="button" aria-label={plus ? "Increase" : "Decrease"} aria-disabled={disabled}
      className="dl-focus-ring-offset relative size-14 cursor-pointer touch-manipulation rounded-full transition-opacity duration-dl-press [-webkit-touch-callout:none] aria-disabled:cursor-default aria-disabled:opacity-30"
      onPointerDown={e => begin(e, direction)}
      onContextMenu={e => { if (gesture.current) e.preventDefault(); }}
      onClick={e => { if (!e.detail && !gesture.current) settle(target.current + direction); }}>
      <motion.span aria-hidden className="absolute inset-0" initial={false}
        animate={{ scale: active && !reduced ? 52 / 56 : 1 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }}>
        <motion.span className="absolute inset-0 rounded-full shadow-[0_8px_22px_#00000014]" initial={false}
          animate={{ opacity: active ? 0 : 1 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }} />
        <span className="absolute inset-0 grid place-items-center rounded-full border border-dl-ink-primary/5 bg-dl-canvas">
          <Icon size={22} strokeWidth={2.4} />
        </span>
        <motion.span data-ink="" className="absolute inset-0 grid place-items-center rounded-full bg-dl-ink-primary text-dl-canvas"
          initial={false} animate={{ opacity: active ? 1 : 0 }} transition={{ duration: T_PRESS, ease: EASE_PRESS }}>
          <Icon size={22} strokeWidth={2.4} />
        </motion.span>
      </motion.span>
    </button>;
  }

  const value = clamp(frame.value, min, max);
  return <div className="inline-flex select-none items-center gap-[26px] font-sans text-dl-ink-primary"
    onKeyDown={e => { if (e.key === "Escape") gesture.current?.release(true); }}>
    {button(-1)}
    <div ref={spin} role="spinbutton" aria-label={label} aria-valuenow={landed} aria-valuemin={min}
      aria-valuemax={max} tabIndex={0}
      className="dl-focus-ring-offset relative h-[76px] cursor-ns-resize touch-none rounded-[10px] text-center text-[64px] leading-[76px] font-semibold tracking-[-2px] proportional-nums"
      style={{ width: CELL * Math.max(3, String(max).length) }}
      onPointerDown={e => begin(e, 0)}
      onKeyDown={e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const moves: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
        const delta = moves[e.key];
        if (delta === undefined && e.key !== "Home" && e.key !== "End") return;
        e.preventDefault();
        if (!gesture.current) settle(e.key === "Home" ? min : e.key === "End" ? max : target.current + delta);
      }}>
      <span aria-hidden className="pointer-events-none absolute inset-x-0 -inset-y-5 overflow-hidden"
        style={{ maskImage: "linear-gradient(transparent, black 20%, black 80%, transparent)" }}>
        <span className="absolute inset-x-0 top-5 h-[76px]"
          style={{ transform: reduced ? undefined : `translateY(${(value - frame.value) * ROW}px)` }}>
          <Reels value={value} down={frame.down} reduced={reduced} />
        </span>
      </span>
    </div>
    {button(1)}
    <span role="status" className="sr-only">{announced}</span>
  </div>;
}
