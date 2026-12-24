"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { EASE_TRAVEL, T_EXIT, T_PRESS, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export const WIDTH = 340;
export const HEIGHT = 140;
export const BARS = 41;
const PITCH = 8.375;
const BAR = 5;
const REST = 22;
const MID = HEIGHT / 2;
export const LIFT = 82;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const centerOf = (i: number) => i * PITCH + BAR / 2;

export const gapX = (k: number) => (k <= 0 ? 0 : k >= BARS ? WIDTH : k * PITCH - (PITCH - BAR) / 2);
export const valueAt = (x: number) => Math.round((clamp(x, 0, WIDTH) / WIDTH) * 100);
export const nearestGap = (x: number) => {
  let best = 0;
  for (let k = 1; k <= BARS; k++) if (Math.abs(gapX(k) - x) < Math.abs(gapX(best) - x)) best = k;
  return best;
};
export const gapFor = (value: number) => nearestGap((clamp(value, 0, 100) / 100) * WIDTH);

const SLOW = 150;
const FAST = 900;
const REACH_AHEAD = 7;
const AHEAD = 0.4;
const DECAY_PX = 110;
const DECAY_S = 0.9;
const OMEGA_RISE = 70;
const OMEGA_FALL = 19;
const ZETA_FALL = 0.56;
const STILL_MS = 90;
const SWEEP_MS_PER_PX = 1.6;
const SWEEP_MAX = 360;
export const GLIDE_GAIN = 0.42;

export function wakeLift(speed: number) {
  const t = clamp((speed - SLOW) / (FAST - SLOW), 0, 1);
  return LIFT * t ** 0.9;
}

interface Glide { from: number; to: number; start: number; duration: number; gain: number }

export class Wake {
  split: number;
  pointer = 0;
  offset = 0;
  holding = false;
  reduced = false;
  readonly h = new Float64Array(BARS);
  readonly v = new Float64Array(BARS);
  readonly e = new Float64Array(BARS);
  readonly free = new Uint8Array(BARS).fill(1);
  readonly releaseAt = new Float64Array(BARS).fill(Infinity);
  private readonly age = new Float64Array(BARS).fill(-1);
  speed = 0;
  glide: Glide | null = null;
  private last: number;
  private lastT = -1;
  private stillSince = -1;
  private swept = true;
  private lastLift = 0;

  constructor(split: number) {
    this.split = split;
    this.last = split;
  }

  glideTo(to: number, duration: number, gain: number) {
    if (this.reduced || duration <= 0) {
      this.glide = null;
      this.split = this.last = to;
      return;
    }
    this.glide = { from: this.split, to, start: -1, duration: duration * 1000, gain };
  }

  settle(now: number) {
    if (this.swept) return;
    this.swept = true;
    let far = 0;
    const raised: number[] = [];
    for (let i = 0; i < BARS; i++) {
      if (this.free[i] || (this.e[i] < 0.5 && this.h[i] < 0.5)) continue;
      raised.push(i);
      far = Math.max(far, Math.abs(centerOf(i) - this.split));
    }
    const rate = Math.min(SWEEP_MS_PER_PX, SWEEP_MAX / Math.max(far, 1));
    for (const i of raised) this.releaseAt[i] = now + (far - Math.abs(centerOf(i) - this.split)) * rate;
  }

  step(now: number) {
    const dt = this.lastT < 0 ? 1 / 60 : clamp((now - this.lastT) / 1000, 0, 0.05);
    this.lastT = now;
    let gain = 1;
    const g = this.glide;
    if (g) {
      if (g.start < 0) g.start = now - 1000 / 60;
      const u = (now - g.start) / g.duration;
      this.split = u >= 1 ? g.to : g.from + (g.to - g.from) * travelEase(u);
      gain = g.gain;
      if (u >= 1) this.glide = null;
    } else if (this.holding) {
      this.split = clamp(this.pointer + this.offset, 0, WIDTH);
    }
    const from = this.last;
    const moved = this.split - from;
    this.last = this.split;
    if (dt > 0) this.speed += (Math.abs(moved) / dt - this.speed) * (1 - Math.exp(-dt / 0.035));

    const fade = Math.exp(-Math.abs(moved) / DECAY_PX - dt / DECAY_S);
    for (let i = 0; i < BARS; i++) {
      if (!this.free[i] && now >= this.releaseAt[i]) {
        this.free[i] = 1;
        this.e[i] = 0;
        this.releaseAt[i] = Infinity;
      }
      if (!this.free[i]) this.e[i] *= fade;
    }

    const lift = this.reduced ? 0 : wakeLift(this.speed) * gain;
    const before = this.lastLift;
    this.lastLift = lift;
    if (Math.max(lift, before) > 0.5) {
      const span = Math.abs(moved);
      const lo = Math.min(from, this.split);
      const hi = Math.max(from, this.split);
      const dir = Math.sign(moved);
      for (let i = 0; i < BARS; i++) {
        const c = centerOf(i);
        let amp: number;
        let age = dt;
        if (c >= lo && c <= hi && span > 0) {
          const behind = Math.abs(this.split - c);
          amp = (lift + (before - lift) * (behind / span)) * Math.exp(-behind / DECAY_PX);
          age = (behind / span) * dt;
        } else {
          const ahead = dir === 0 ? Math.abs(c - this.split) : (c - this.split) * dir;
          if (ahead <= 0 || ahead > 3 * REACH_AHEAD) continue;
          amp = AHEAD * lift * Math.exp(-((ahead / REACH_AHEAD) ** 2));
        }
        if (amp > this.e[i] + 0.5 || (this.free[i] && amp > 0.5)) {
          this.e[i] = amp;
          this.free[i] = 0;
          this.releaseAt[i] = Infinity;
          this.swept = false;
          this.age[i] = age;
        }
      }
    }

    let busy = !!this.glide || this.holding;
    for (let i = 0; i < BARS; i++) {
      const target = this.free[i] ? 0 : this.e[i];
      const omega = this.free[i] ? OMEGA_FALL : OMEGA_RISE;
      const zeta = this.free[i] ? ZETA_FALL : 1;
      const span = this.age[i] >= 0 ? this.age[i] : dt;
      this.age[i] = -1;
      for (let s = 0; s < 4; s++) {
        const sdt = span / 4;
        this.v[i] += (omega * omega * (target - this.h[i]) - 2 * zeta * omega * this.v[i]) * sdt;
        this.h[i] += this.v[i] * sdt;
      }
      if (this.free[i] && Math.abs(this.h[i]) < 0.05 && Math.abs(this.v[i]) < 1) {
        this.h[i] = 0;
        this.v[i] = 0;
      }
      if (this.h[i] !== 0 || this.v[i] !== 0 || !this.free[i]) busy = true;
    }

    if (this.holding && !this.glide) {
      if (Math.abs(moved) > 0.25 || this.stillSince < 0) this.stillSince = now;
      else if (now - this.stillSince > STILL_MS) this.settle(now);
    } else {
      this.stillSince = -1;
      if (!this.holding && !this.glide) this.settle(now);
    }
    if (this.speed < 0.5) this.speed = 0;
    else busy = true;
    return busy;
  }

  barHeight(i: number) {
    return Math.max(BAR, REST + this.h[i]);
  }
}

const CELL = 54;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const WINDOW_MASK = "linear-gradient(to bottom, transparent, #000 10px, #000 calc(100% - 10px), transparent)";
const wrap = (n: number) => ((((n + 5) % 10) + 10) % 10) - 5;

function Cell({ digit, pos }: { digit: number; pos: MotionValue<number> }) {
  const y = useTransform(pos, p => wrap(digit - p) * CELL);
  const opacity = useTransform(pos, p => 1 - 0.7 * Math.min(1, Math.abs(wrap(digit - p))));
  return <motion.span className="absolute inset-0 text-center" style={{ y, opacity }}>{digit}</motion.span>;
}

function Digit({ digit, rising, reduced }: { digit: number; rising: boolean; reduced: boolean }) {
  const pos = useMotionValue(digit);
  const fade = useMotionValue(1);
  const shown = useRef(digit);
  const target = useRef(digit);
  const playing = useRef<AnimationPlaybackControls[]>([]);
  useLayoutEffect(() => {
    if (shown.current === digit) return;
    const up = (((digit - shown.current) % 10) + 10) % 10;
    target.current += rising ? up : up - 10 * Number(up > 0);
    shown.current = digit;
    playing.current.forEach(p => p.stop());
    if (reduced) {
      pos.jump(target.current);
      fade.set(0.3);
      playing.current = [animate(fade, 1, { duration: T_EXIT, ease: "linear" })];
    } else {
      playing.current = [animate(pos, target.current, { type: "spring", stiffness: 700, damping: 50, restDelta: 0.002 })];
    }
  }, [digit, rising, reduced, pos, fade]);
  useEffect(() => () => playing.current.forEach(p => p.stop()), []);
  return (
    <motion.span className="relative block overflow-hidden" style={{ height: CELL, opacity: fade, maskImage: WINDOW_MASK, WebkitMaskImage: WINDOW_MASK }}>
      <span className="invisible">0</span>
      {DIGITS.map(d => <Cell key={d} digit={d} pos={pos} />)}
    </motion.span>
  );
}

function Readout({ value, reduced }: { value: number; reduced: boolean }) {
  const [last, setLast] = useState({ value, rising: true });
  if (last.value !== value) setLast({ value, rising: value > last.value });
  const rising = last.value === value ? last.rising : value > last.value;
  const places = String(value).length;
  return (
    <span aria-hidden="true" data-readout={value}
      className="relative block h-[54px] w-[calc(1ch-2px)] text-[46px] leading-[54px] font-semibold tabular-nums text-dl-ink-primary">
      {[2, 1, 0].map(place => {
        const digit = Math.floor(value / 10 ** place) % 10;
        const on = place < places;
        return (
          <motion.span key={place} className="absolute top-0 left-0 w-full" initial={false}
            animate={{ x: `${(places / 2 - place - 0.5) * 100}%`, opacity: on ? 1 : 0 }}
            transition={{
              x: reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL },
              opacity: { duration: on ? T_TRAVEL : T_EXIT, ease: "linear" },
            }}>
            <Digit digit={on ? digit : 0} rising={rising} reduced={reduced} />
          </motion.span>
        );
      })}
    </span>
  );
}

export interface WakeRangeProps {
  /** 0 to 100. Controlled when set. */
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  "aria-label"?: string;
  className?: string;
}

interface Drag {
  pointerId: number;
  trusted: boolean;
  startX: number;
  origin: number;
  moved: boolean;
  detach?: () => void;
}

const GRAB = 8;
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function WakeRange({
  value: controlled, defaultValue = 32, onValueChange, "aria-label": label = "Value", className,
}: WakeRangeProps) {
  const reduced = useReducedMotion();
  const initial = Math.round(clamp(controlled ?? defaultValue, 0, 100));
  const [shown, setShown] = useState(() => valueAt(gapX(gapFor(initial))));
  const engine = useRef<Wake | null>(null);
  if (engine.current === null) engine.current = new Wake(gapX(gapFor(initial)));
  const committed = useRef(shown);
  const emit = useRef(onValueChange);
  useIsoLayoutEffect(() => {
    emit.current = onValueChange;
    engine.current!.reduced = reduced;
  });

  const uid = `wake${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const field = useRef<SVGSVGElement>(null);
  const bars = useRef<(SVGRectElement | null)[]>([]);
  const clip = useRef<SVGRectElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const painted = useRef(new Float64Array(BARS).fill(REST));
  const raf = useRef(0);
  const drag = useRef<Drag | null>(null);
  const focusOrigin = useRef<number | null>(null);
  const [held, setHeld] = useState(false);

  const commit = useCallback((next: number) => {
    if (next === committed.current) return;
    committed.current = next;
    setShown(next);
    emit.current?.(next);
  }, []);

  const paint = useCallback(() => {
    const wake = engine.current!;
    for (let i = 0; i < BARS; i++) {
      const h = wake.barHeight(i);
      if (h === painted.current[i] || (h !== REST && Math.abs(h - painted.current[i]) < 0.02)) continue;
      painted.current[i] = h;
      const bar = bars.current[i];
      bar?.setAttribute("height", h.toFixed(2));
      bar?.setAttribute("y", (MID - h / 2).toFixed(2));
    }
    clip.current?.setAttribute("width", wake.split.toFixed(2));
    if (marker.current) marker.current.style.transform = `translateX(${wake.split.toFixed(2)}px)`;
  }, []);

  const run = useCallback(() => {
    if (raf.current) return;
    const frame = (now: number) => {
      const wake = engine.current!;
      const busy = wake.step(now);
      paint();
      if (wake.holding) commit(valueAt(wake.split));
      raf.current = busy ? requestAnimationFrame(frame) : 0;
    };
    raf.current = requestAnimationFrame(frame);
  }, [paint, commit]);

  const glideTo = useCallback((k: number, duration: number, gain: number) => {
    commit(valueAt(gapX(k)));
    engine.current!.glideTo(gapX(k), duration, gain);
    paint();
    run();
  }, [commit, paint, run]);

  useEffect(() => {
    if (controlled === undefined) return;
    const next = Math.round(clamp(controlled, 0, 100));
    if (next === committed.current) return;
    glideTo(gapFor(next), T_TRAVEL, GLIDE_GAIN);
  }, [controlled, glideTo]);

  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    drag.current?.detach?.();
  }, []);

  const localX = (clientX: number) => {
    const rect = field.current!.getBoundingClientRect();
    const scale = rect.width ? WIDTH / rect.width : 1;
    return clamp((clientX - rect.left) * scale, 0, WIDTH);
  };

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {}, end: () => {},
  });

  function onPointerDown(event: ReactPointerEvent<HTMLSpanElement>) {
    const wake = engine.current!;
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      drag.current.detach?.();
      drag.current = null;
    }
    const el = event.currentTarget;
    let detach: (() => void) | undefined;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, false); };
      const cancel = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, true); };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        try {
          if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
        } catch {
        }
      };
    }
    const x = localX(event.clientX);
    const g = wake.glide;
    drag.current = {
      pointerId: event.pointerId, trusted, startX: x, moved: false, detach,
      origin: nearestGap(g ? g.to : wake.split),
    };
    if (trusted) setHeld(true);
    wake.pointer = x;
    wake.holding = true;
    if (Math.abs(x - wake.split) > GRAB) {
      wake.offset = 0;
      wake.glideTo(x, T_TRAVEL, GLIDE_GAIN);
    } else {
      wake.offset = wake.split - x;
      wake.glide = null;
    }
    run();
  }

  function onMove(event: PointerEvent) {
    const wake = engine.current!;
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const x = localX(event.clientX);
    if (Math.abs(x - d.startX) > 3) d.moved = true;
    wake.pointer = x;
    if (wake.glide) wake.glide.to = x;
    run();
  }

  function finish(cancel: "escape" | "pointer" | false) {
    const wake = engine.current!;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach?.();
    setHeld(false);
    wake.holding = false;
    if (cancel === "escape") return glideTo(d.origin, T_TRAVEL, GLIDE_GAIN);
    const g = wake.glide;
    const k = nearestGap(g ? g.to : wake.split);
    commit(valueAt(gapX(k)));
    if (g) g.to = gapX(k);
    else wake.glideTo(gapX(k), T_PRESS, 0);
    run();
  }

  useIsoLayoutEffect(() => {
    handlers.current = {
      move: onMove,
      end: (e, cancel) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        finish(cancel ? "pointer" : false);
      },
    };
  });

  const synthetic = (e: ReactPointerEvent) => !e.nativeEvent.isTrusted && !!drag.current && !drag.current.trusted;

  useEffect(() => {
    if (!held) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && drag.current?.trusted) {
        event.preventDefault();
        finish("escape");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    const wake = engine.current!;
    if (event.key === "Escape") {
      if (drag.current) return;
      const origin = focusOrigin.current;
      if (origin !== null && origin !== committed.current) {
        event.preventDefault();
        event.stopPropagation();
        glideTo(gapFor(origin), T_TRAVEL, GLIDE_GAIN);
      }
      return;
    }
    if (drag.current) return;
    const k = nearestGap(wake.glide ? wake.glide.to : wake.split);
    const moves: Record<string, number> = {
      ArrowRight: k + 1, ArrowUp: k + 1, ArrowLeft: k - 1, ArrowDown: k - 1,
      PageUp: k + 5, PageDown: k - 5, Home: 0, End: BARS,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = clamp(moves[event.key], 0, BARS);
    if (next !== k) glideTo(next, T_TRAVEL, GLIDE_GAIN);
  }

  const rest = gapX(gapFor(initial));
  return (
    <div className={cn("flex w-[340px] flex-col items-center gap-2.5 select-none", className)}>
      <span className="flex h-14 items-center">
        <Readout value={shown} reduced={reduced} />
      </span>
      <span
        className="relative block cursor-pointer touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerMove={e => { if (synthetic(e)) onMove(e.nativeEvent); }}
        onPointerUp={e => { if (synthetic(e)) finish(false); }}
        onPointerCancel={e => { if (synthetic(e)) finish("pointer"); }}
      >
        <svg
          ref={field}
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={shown}
          aria-orientation="horizontal"
          width={WIDTH}
          height={HEIGHT}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="dl-focus-ring block rounded-[12px] outline-none"
          onKeyDown={onKeyDown}
          onFocus={() => { focusOrigin.current = committed.current; }}
          onBlur={() => { focusOrigin.current = null; }}
        >
          <defs>
            <g id={`${uid}-bars`}>
              {Array.from({ length: BARS }, (_, i) => (
                <rect key={i} ref={el => { bars.current[i] = el; }} data-bar={i}
                  x={i * PITCH} y={MID - REST / 2} width={BAR} height={REST} rx={BAR / 2} />
              ))}
            </g>
            <clipPath id={`${uid}-split`}>
              <rect ref={clip} data-split x={0} y={0} width={rest} height={HEIGHT} />
            </clipPath>
          </defs>
          <use href={`#${uid}-bars`} className="fill-dl-hairline-strong" />
          <use href={`#${uid}-bars`} className="fill-dl-ink-primary" clipPath={`url(#${uid}-split)`} />
        </svg>
      </span>
    </div>
  );
}
