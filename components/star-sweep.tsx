"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export const STAR_COUNT = 5;
export const STAR_SIZE = 44;
export const STAR_GAP = 14;
export const STAR_PITCH = STAR_SIZE + STAR_GAP;
export const STRIP_WIDTH = STAR_COUNT * STAR_SIZE + (STAR_COUNT - 1) * STAR_GAP;
export const CONTAINER_HEIGHT = 130;
export const STAR_REST_TOP = 24;
export const STRIP_HIT_TOP = 4;
export const STRIP_HIT_HEIGHT = 68;

export const WAVE_PEAK = -15;
export const WAVE_SIGMA = 104;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function normalizeRating(value: number): number {
  return Math.round(clamp(value, 0, STAR_COUNT) * 2) / 2;
}

export function starCenterX(index: number): number {
  return index * STAR_PITCH + STAR_SIZE / 2;
}

export function waveOffset(pointerX: number, starIndex: number): number {
  const dist = Math.abs(pointerX - starCenterX(starIndex));
  return WAVE_PEAK * Math.exp(-((dist / WAVE_SIGMA) ** 2));
}

export function scoreAtX(x: number): number {
  const clamped = clamp(x, 0, STRIP_WIDTH);
  for (let i = 0; i < STAR_COUNT; i++) {
    const zoneEnd = i === STAR_COUNT - 1 ? STRIP_WIDTH : i * STAR_PITCH + STAR_SIZE + STAR_GAP / 2;
    if (clamped <= zoneEnd || i === STAR_COUNT - 1) {
      return clamped < starCenterX(i) ? i + 0.5 : i + 1;
    }
  }
  return STAR_COUNT;
}

function scoreMidX(score: number): number {
  const idx = Math.max(0, Math.min(STAR_COUNT - 1, Math.ceil(score) - 1));
  const half = score % 1 !== 0;
  return starCenterX(idx) + (half ? -STAR_SIZE / 4 : STAR_SIZE / 4);
}

export function starFillFraction(fill: number, index: number): number {
  return clamp(fill - index, 0, 1);
}

const OMEGA_FOLLOW = 48;
const OMEGA_SETTLE = 30;
const OMEGA_BOUNCE = 26;
const ZETA_BOUNCE = 0.42;
const OMEGA_SCALE = 25;
const ZETA_SCALE = 0.46;

export class StarWave {
  readonly y = new Float64Array(STAR_COUNT);
  readonly vy = new Float64Array(STAR_COUNT);
  readonly s = new Float64Array(STAR_COUNT).fill(1);
  readonly vs = new Float64Array(STAR_COUNT);
  active = false;
  pointerX = 0;
  reduced = false;
  private bounceStar = -1;
  private lastT = -1;

  sweep(pointerX: number) {
    this.active = true;
    this.pointerX = clamp(pointerX, 0, STRIP_WIDTH);
    this.bounceStar = -1;
  }

  leave() {
    this.active = false;
    this.bounceStar = -1;
  }

  land(rating: number) {
    this.active = false;
    if (this.reduced || rating <= 0) {
      this.bounceStar = -1;
      return;
    }
    const last = Math.ceil(rating) - 1;
    this.bounceStar = last;
    if (Math.abs(this.y[last]) < 2.5) {
      this.vy[last] -= 130;
    }
    this.vs[last] += 2.2;
  }

  step(now: number): boolean {
    const dt = this.lastT < 0 ? 1 / 60 : clamp((now - this.lastT) / 1000, 0, 0.05);
    this.lastT = now;

    if (this.reduced) {
      let changed = false;
      for (let i = 0; i < STAR_COUNT; i++) {
        if (this.y[i] !== 0 || this.vy[i] !== 0 || this.s[i] !== 1 || this.vs[i] !== 0) {
          this.y[i] = 0;
          this.vy[i] = 0;
          this.s[i] = 1;
          this.vs[i] = 0;
          changed = true;
        }
      }
      this.bounceStar = -1;
      return changed;
    }

    let busy = this.active;
    for (let i = 0; i < STAR_COUNT; i++) {
      const targetY = this.active ? waveOffset(this.pointerX, i) : 0;
      const bouncy = !this.active && i === this.bounceStar;
      const omegaY = this.active ? OMEGA_FOLLOW : bouncy ? OMEGA_BOUNCE : OMEGA_SETTLE;
      const zetaY = bouncy ? ZETA_BOUNCE : 1;

      for (let sub = 0; sub < 4; sub++) {
        const sdt = dt / 4;
        this.vy[i] += (omegaY * omegaY * (targetY - this.y[i]) - 2 * zetaY * omegaY * this.vy[i]) * sdt;
        this.y[i] += this.vy[i] * sdt;
        this.vs[i] += (OMEGA_SCALE * OMEGA_SCALE * (1 - this.s[i]) - 2 * ZETA_SCALE * OMEGA_SCALE * this.vs[i]) * sdt;
        this.s[i] += this.vs[i] * sdt;
      }

      if (!this.active && Math.abs(this.y[i] - targetY) < 0.03 && Math.abs(this.vy[i]) < 0.6) {
        this.y[i] = targetY;
        this.vy[i] = 0;
      }
      if (Math.abs(this.s[i] - 1) < 0.001 && Math.abs(this.vs[i]) < 0.01) {
        this.s[i] = 1;
        this.vs[i] = 0;
      }

      if (
        Math.abs(this.y[i] - targetY) >= 0.03 ||
        Math.abs(this.vy[i]) >= 0.6 ||
        this.s[i] !== 1 ||
        this.vs[i] !== 0
      ) {
        busy = true;
      }
    }

    if (!busy) this.bounceStar = -1;
    return busy;
  }
}

const CELL = 46;
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const WINDOW_MASK = "linear-gradient(to bottom, transparent, #000 7px, #000 calc(100% - 7px), transparent)";
const wrap = (n: number) => ((((n + 5) % 10) + 10) % 10) - 5;

function DigitCell({ digit, pos }: { digit: number; pos: MotionValue<number> }) {
  const y = useTransform(pos, p => wrap(digit - p) * CELL);
  const opacity = useTransform(pos, p => 1 - 0.7 * Math.min(1, Math.abs(wrap(digit - p))));
  return (
    <motion.span className="absolute inset-0 text-center" style={{ y, opacity }}>
      {digit}
    </motion.span>
  );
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
      fade.set(0.35);
      playing.current = [animate(fade, 1, { duration: T_EXIT, ease: "linear" })];
    } else {
      playing.current = [
        animate(pos, target.current, { type: "spring", stiffness: 680, damping: 46, restDelta: 0.002 }),
      ];
    }
  }, [digit, rising, reduced, pos, fade]);

  useEffect(() => () => playing.current.forEach(p => p.stop()), []);

  return (
    <motion.span
      className="relative inline-block overflow-hidden align-top"
      style={{ height: CELL, opacity: fade, maskImage: WINDOW_MASK, WebkitMaskImage: WINDOW_MASK }}
    >
      <span className="invisible">0</span>
      {DIGITS.map(d => (
        <DigitCell key={d} digit={d} pos={pos} />
      ))}
    </motion.span>
  );
}

function ScoreReadout({ value, reduced }: { value: number; reduced: boolean }) {
  const visible = value > 0;
  const [shown, setShown] = useState(() => ({ value: visible ? value : 0, rising: true }));
  if (visible && shown.value !== value) {
    setShown({ value, rising: value > shown.value });
  }
  const intDigit = Math.floor(shown.value);
  const fracDigit = Math.round((shown.value - intDigit) * 10);

  return (
    <motion.div
      aria-hidden="true"
      data-readout={visible ? shown.value.toFixed(1) : ""}
      initial={false}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={{ duration: visible ? T_ENTER : T_EXIT, ease: visible ? EASE_ENTER : EASE_EXIT }}
      className="pointer-events-none absolute inset-x-0 top-[84px] flex h-[46px] items-center justify-center text-[34px] leading-[46px] font-semibold tracking-[-1px] text-dl-ink-primary tabular-nums"
    >
      <Digit digit={intDigit} rising={shown.rising} reduced={reduced} />
      <span>.</span>
      <Digit digit={fracDigit} rising={shown.rising} reduced={reduced} />
    </motion.div>
  );
}

const STAR_PATH =
  "M22 3.5C23.2 3.5 23.9 4.3 24.4 5.3L28.6 13.9L38 15.3C40.4 15.7 41.2 18.2 39.5 19.9L32.7 26.6L34.3 36C34.7 38.3 32.4 40 30.3 38.9L22 34.5L13.7 38.9C11.6 40 9.3 38.3 9.7 36L11.3 26.6L4.5 19.9C2.8 18.2 3.6 15.7 6 15.3L15.4 13.9L19.6 5.3C20.1 4.3 20.8 3.5 22 3.5Z";

function StarIcon({ className }: { className?: string }) {
  return (
    <svg width={STAR_SIZE} height={STAR_SIZE} viewBox="0 0 44 44" fill="none" className={cn("block size-full", className)}>
      <path d={STAR_PATH} fill="currentColor" />
    </svg>
  );
}

export interface StarSweepProps {
  /** Rating from 0 to 5 in 0.5 increments. Controlled when set. */
  value?: number;
  /** Initial rating when uncontrolled. Defaults to 0. */
  defaultValue?: number;
  /** Called whenever the committed rating changes. */
  onValueChange?: (value: number) => void;
  "aria-label"?: string;
  className?: string;
}

interface Gesture {
  pointerId: number;
  trusted: boolean;
  pointerType: string;
  startX: number;
  origin: number;
  moved: boolean;
  detach?: () => void;
}

const DRAG_SLOP = 3;
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function StarSweep({
  value: controlled,
  defaultValue = 0,
  onValueChange,
  "aria-label": ariaLabel = "Rating",
  className,
}: StarSweepProps) {
  const reduced = useReducedMotion();
  const initial = normalizeRating(controlled ?? defaultValue);

  const [saved, setSaved] = useState(initial);
  const [preview, setPreview] = useState<number | null>(null);
  const [said, setSaid] = useState("");

  const savedRef = useRef(initial);
  const previewRef = useRef<number | null>(null);
  const emitRef = useRef(onValueChange);
  const reducedRef = useRef(reduced);

  const fill = useMotionValue(initial);
  const fillAnim = useRef<AnimationPlaybackControls | null>(null);
  const fillTargetRef = useRef(initial);
  const wave = useRef<StarWave | null>(null);
  if (wave.current === null) wave.current = new StarWave();

  const stripRef = useRef<HTMLDivElement>(null);
  const starRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const starFillRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const rafRef = useRef(0);
  const gestureRef = useRef<Gesture | null>(null);
  const swallowClickRef = useRef(false);
  const focusOriginRef = useRef<number | null>(null);
  const settledRef = useRef<number | null>(null);

  useIsoLayoutEffect(() => {
    emitRef.current = onValueChange;
    reducedRef.current = reduced;
    wave.current!.reduced = reduced;
  });

  const paintFill = useCallback((v: number) => {
    for (let i = 0; i < STAR_COUNT; i++) {
      const el = starFillRefs.current[i];
      if (!el) continue;
      const frac = starFillFraction(v, i);
      const rightPct = (1 - frac) * 100;
      el.style.clipPath = `inset(0 ${rightPct.toFixed(2)}% 0 0)`;
    }
  }, []);

  const paintWave = useCallback(() => {
    const w = wave.current!;
    for (let i = 0; i < STAR_COUNT; i++) {
      const el = starRefs.current[i];
      if (!el) continue;
      const y = w.y[i];
      const s = w.s[i];
      if (y === 0 && s === 1) {
        el.style.transform = "";
      } else {
        el.style.transform = `translateY(${y.toFixed(2)}px) scale(${s.toFixed(4)})`;
      }
    }
  }, []);

  const runWave = useCallback(() => {
    if (rafRef.current) return;
    const tick = (now: number) => {
      const busy = wave.current!.step(now);
      paintWave();
      rafRef.current = busy ? requestAnimationFrame(tick) : 0;
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [paintWave]);

  const animateFillTo = useCallback((target: number, exiting = false) => {
    const next = normalizeRating(target);
    fillTargetRef.current = next;
    fillAnim.current?.stop();
    fillAnim.current = null;
    const cur = fill.get();

    if (reducedRef.current) {
      fill.set(next);
      paintFill(next);
      return;
    }

    const delta = Math.abs(next - cur);
    if (delta < 0.002) {
      fill.set(next);
      paintFill(next);
      return;
    }

    const duration = exiting
      ? clamp(0.11 + delta * 0.036, T_EXIT, T_TRAVEL)
      : clamp(0.12 + delta * 0.044, T_PRESS, T_TRAVEL);
    const controls = animate(fill, next, {
      duration,
      ease: exiting ? EASE_EXIT : EASE_TRAVEL,
    });
    fillAnim.current = controls;
    controls.then(() => {
      if (fillAnim.current === controls) fillAnim.current = null;
    });
  }, [fill, paintFill]);

  useIsoLayoutEffect(() => {
    paintFill(fill.get());
    return fill.on("change", paintFill);
  }, [fill, paintFill]);

  useEffect(() => {
    if (!reduced) return;
    fillAnim.current?.stop();
    fillAnim.current = null;
    const target = previewRef.current ?? savedRef.current;
    fill.set(target);
    paintFill(target);
    wave.current!.leave();
    wave.current!.step(performance.now());
    paintWave();
  }, [fill, paintFill, paintWave, reduced]);

  useEffect(() => {
    if (controlled === undefined) return;
    const next = normalizeRating(controlled);
    if (next === savedRef.current) return;
    savedRef.current = next;
    setSaved(next);
    if (previewRef.current === null) {
      animateFillTo(next, next < fillTargetRef.current);
    }
  }, [animateFillTo, controlled]);

  useEffect(() => () => {
    fillAnim.current?.stop();
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    gestureRef.current?.detach?.();
  }, []);

  const announce = useCallback((rating: number) => {
    setSaid(rating === 0 ? "Rating cleared" : `${rating.toFixed(1)} out of ${STAR_COUNT} stars`);
  }, []);

  const commitRating = useCallback((nextRaw: number, bounce = true) => {
    const next = normalizeRating(nextRaw);
    const prev = savedRef.current;
    previewRef.current = null;
    setPreview(null);
    if (next !== prev) {
      savedRef.current = next;
      setSaved(next);
      emitRef.current?.(next);
    }
    animateFillTo(next, next < prev);
    if (bounce) {
      wave.current!.land(next);
    } else {
      wave.current!.leave();
    }
    runWave();
    announce(next);
  }, [animateFillTo, announce, runWave]);

  const previewAt = useCallback((x: number) => {
    const next = scoreAtX(x);
    wave.current!.sweep(x);
    runWave();
    if (previewRef.current !== next) {
      previewRef.current = next;
      setPreview(next);
      animateFillTo(next, next < fillTargetRef.current);
    }
  }, [animateFillTo, runWave]);

  const localX = (clientX: number) => {
    const rect = stripRef.current!.getBoundingClientRect();
    const scale = rect.width ? STRIP_WIDTH / rect.width : 1;
    return clamp((clientX - rect.left) * scale, 0, STRIP_WIDTH);
  };

  const eventX = (event: { clientX: number; clientY: number; target: EventTarget | null }, trusted: boolean) => {
    if (!trusted && event.clientX === 0 && event.clientY === 0) {
      const hit = (event.target as Element | null)?.closest<HTMLElement>("[data-score]");
      if (hit) return scoreMidX(Number(hit.dataset.score));
    }
    return localX(event.clientX);
  };

  const handlersRef = useRef<{
    move: (e: PointerEvent) => void;
    end: (e: PointerEvent, cancel: boolean) => void;
  }>({ move: () => {}, end: () => {} });

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    swallowClickRef.current = false;
    const trusted = event.nativeEvent.isTrusted;
    if (gestureRef.current) {
      if (!trusted || gestureRef.current.trusted) return;
      gestureRef.current.detach?.();
      gestureRef.current = null;
    }

    const el = event.currentTarget;
    let detach: (() => void) | undefined;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted) handlersRef.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted) handlersRef.current.end(e, false); };
      const cancel = (e: PointerEvent) => { if (e.isTrusted) handlersRef.current.end(e, true); };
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

    const x = eventX(event, trusted);
    gestureRef.current = {
      pointerId: event.pointerId,
      trusted,
      pointerType: event.pointerType || "mouse",
      startX: x,
      origin: savedRef.current,
      moved: false,
      detach,
    };
    previewAt(x);
  }

  function handleMove(event: PointerEvent) {
    const g = gestureRef.current;
    if (g) {
      if (g.pointerId !== event.pointerId) return;
      const x = localX(event.clientX);
      if (Math.abs(x - g.startX) > DRAG_SLOP) g.moved = true;
      previewAt(x);
      return;
    }
    if (event.pointerType === "touch") return;
    const x = localX(event.clientX);
    if (settledRef.current === scoreAtX(x)) return;
    settledRef.current = null;
    previewAt(x);
  }

  function finishGesture(cancel: "escape" | "pointer" | false) {
    const g = gestureRef.current;
    if (!g) return;
    gestureRef.current = null;
    g.detach?.();

    if (cancel) {
      previewRef.current = null;
      setPreview(null);
      animateFillTo(g.origin, g.origin < fillTargetRef.current);
      wave.current!.leave();
      runWave();
      return;
    }

    const chosen = previewRef.current ?? scoreAtX(g.startX);
    const next = !g.moved && chosen === savedRef.current ? 0 : chosen;
    settledRef.current = chosen;
    swallowClickRef.current = true;
    window.setTimeout(() => { swallowClickRef.current = false; }, 0);
    commitRating(next, next > 0);
  }

  useIsoLayoutEffect(() => {
    handlersRef.current = {
      move: handleMove,
      end: (e, cancel) => {
        const g = gestureRef.current;
        if (!g || g.pointerId !== e.pointerId) return;
        finishGesture(cancel ? "pointer" : false);
      },
    };
  });

  const isSyntheticGesture = (e: ReactPointerEvent) =>
    !e.nativeEvent.isTrusted && !!gestureRef.current && !gestureRef.current.trusted;

  function onPointerLeave() {
    if (gestureRef.current) return;
    settledRef.current = null;
    if (previewRef.current === null && !wave.current!.active) return;
    previewRef.current = null;
    setPreview(null);
    const target = savedRef.current;
    animateFillTo(target, target < fillTargetRef.current);
    wave.current!.leave();
    runWave();
  }

  function onStarTargetClick(score: number, event: React.MouseEvent<HTMLElement>) {
    if (swallowClickRef.current && event.detail !== 0) {
      swallowClickRef.current = false;
      return;
    }
    swallowClickRef.current = false;
    const next = score === savedRef.current ? 0 : score;
    commitRating(next, next > 0);
  }

  useEffect(() => {
    const onWindowKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !event.isTrusted) return;
      const g = gestureRef.current;
      if (g?.trusted) {
        event.preventDefault();
        event.stopPropagation();
        finishGesture("escape");
      }
    };
    window.addEventListener("keydown", onWindowKey, true);
    return () => window.removeEventListener("keydown", onWindowKey, true);
  });

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (gestureRef.current) return;
    const cur = savedRef.current;
    const trusted = event.nativeEvent.isTrusted;

    if (event.key === "Escape") {
      const origin = focusOriginRef.current;
      if (origin !== null && origin !== cur) {
        event.preventDefault();
        if (trusted) event.stopPropagation();
        commitRating(origin, origin > 0);
      }
      return;
    }

    const moves: Record<string, number> = {
      ArrowRight: cur + 0.5,
      ArrowUp: cur + 0.5,
      ArrowLeft: cur - 0.5,
      ArrowDown: cur - 0.5,
      PageUp: cur + 1,
      PageDown: cur - 1,
      Home: 0,
      End: STAR_COUNT,
      Delete: 0,
      Backspace: 0,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = normalizeRating(moves[event.key]);
    if (next !== cur) {
      commitRating(next, next > 0);
    }
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      focusOriginRef.current = savedRef.current;
    }
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      focusOriginRef.current = null;
    }
  }

  function onReset() {
    fillAnim.current?.stop();
    fillAnim.current = null;
    gestureRef.current?.detach?.();
    gestureRef.current = null;
    previewRef.current = null;
    settledRef.current = null;
    savedRef.current = initial;
    setPreview(null);
    setSaved(initial);
    setSaid("");
    fill.set(initial);
    paintFill(initial);
    wave.current!.leave();
    wave.current!.step(performance.now());
    paintWave();
  }

  const shown = preview ?? saved;
  const valueText = saved === 0 ? "No rating" : `${saved.toFixed(1)} out of ${STAR_COUNT} stars`;

  return (
    <div
      data-star-sweep=""
      data-rating={saved}
      onReset={onReset}
      className={cn("relative w-[276px] select-none [-webkit-tap-highlight-color:transparent]", className)}
      style={{ height: CONTAINER_HEIGHT }}
    >
      <div
        ref={stripRef}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={STAR_COUNT}
        aria-valuenow={saved}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={e => {
          if (!gestureRef.current || isSyntheticGesture(e)) handleMove(e.nativeEvent);
        }}
        onPointerUp={e => {
          if (isSyntheticGesture(e)) finishGesture(false);
        }}
        onPointerCancel={e => {
          if (isSyntheticGesture(e)) finishGesture("pointer");
        }}
        onPointerLeave={onPointerLeave}
        onClick={e => {
          if (e.target === stripRef.current && e.clientX) {
            onStarTargetClick(scoreAtX(localX(e.clientX)), e);
          }
        }}
        className="dl-focus-ring absolute inset-x-0 cursor-pointer touch-pan-y rounded-[14px] outline-none"
        style={{ top: STRIP_HIT_TOP, height: STRIP_HIT_HEIGHT }}
      >
        {Array.from({ length: STAR_COUNT }, (_, i) => {
          const left = i * STAR_PITCH;
          const top = STAR_REST_TOP - STRIP_HIT_TOP;
          return (
            <span
              key={i}
              ref={el => { starRefs.current[i] = el; }}
              data-star={i}
              aria-hidden="true"
              className="pointer-events-none absolute block origin-center will-change-transform"
              style={{ left, top, width: STAR_SIZE, height: STAR_SIZE }}
            >
              <StarIcon className="text-dl-hairline-strong" />
              <span
                ref={el => { starFillRefs.current[i] = el; }}
                data-star-fill={i}
                className="absolute inset-0 block"
                style={{ clipPath: `inset(0 ${(1 - starFillFraction(initial, i)) * 100}% 0 0)` }}
              >
                <StarIcon className="text-dl-ink-primary" />
              </span>
            </span>
          );
        })}

        {Array.from({ length: STAR_COUNT }, (_, i) => {
          const leftZoneStart = i === 0 ? 0 : i * STAR_PITCH - STAR_GAP / 2;
          const center = starCenterX(i);
          const rightZoneEnd = i === STAR_COUNT - 1 ? STRIP_WIDTH : i * STAR_PITCH + STAR_SIZE + STAR_GAP / 2;
          const leftScore = i + 0.5;
          const rightScore = i + 1;
          return (
            <span key={i} aria-hidden="true" className="contents">
              <span
                data-score={leftScore}
                onClick={e => onStarTargetClick(leftScore, e)}
                className="absolute top-0 bottom-0 block"
                style={{ left: leftZoneStart, width: center - leftZoneStart }}
              />
              <span
                data-score={rightScore}
                onClick={e => onStarTargetClick(rightScore, e)}
                className="absolute top-0 bottom-0 block"
                style={{ left: center, width: rightZoneEnd - center }}
              />
            </span>
          );
        })}
      </div>

      <ScoreReadout value={shown} reduced={reduced} />
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}
