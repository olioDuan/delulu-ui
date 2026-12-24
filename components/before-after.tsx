"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_PRESS, EASE_TRAVEL, T_MICRO, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { After, Before, SCENE_HEIGHT, SCENE_WIDTH } from "./before-after/scene";

const W = SCENE_WIDTH;
const INSET = 20;
const MIN = INSET;
const MAX = W - INSET;
const SNAP_SIDE = 40;
const STEP = 18;
const STEP_BIG = 72;
const SPRING = { type: "spring", stiffness: 240, damping: 31 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toFraction = (px: number) => px / W;
const toPx = (fraction: number) => clamp(fraction * W, MIN, MAX);

export function settlePoint(px: number) {
  const at = clamp(px, MIN, MAX);
  if (at <= MIN + SNAP_SIDE) return MIN;
  if (at >= MAX - SNAP_SIDE) return MAX;
  return at;
}

export interface BeforeAfterProps {
  /** Controlled position of the divider, as the share of the picture that shows Before (0 to 1). */
  value?: number;
  defaultValue?: number;
  /** Called with the new share whenever a person moves the divider, once per move. */
  onValueChange?: (value: number) => void;
  /** Slide the divider in from the left side the first time the picture is seen. */
  intro?: boolean;
  "aria-label"?: string;
  className?: string;
}

interface Drag {
  id: number;
  trusted: boolean;
  el: HTMLElement;
  grab: number;
  startPos: number;
}

export function BeforeAfter({
  value,
  defaultValue = 0.5,
  onValueChange,
  intro = true,
  "aria-label": ariaLabel = "Before and after",
  className,
}: BeforeAfterProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const stage = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const controls = useRef<AnimationPlaybackControls | null>(null);
  const target0 = toPx(value ?? defaultValue);
  const pos = useMotionValue(intro ? MIN : target0);
  const aim = useRef(intro ? MIN : target0);
  const emitted = useRef(target0);
  const sent = useRef<number[]>([]);
  const keyOrigin = useRef<number | null>(null);
  const introPlaying = useRef(false);
  const onChange = useRef(onValueChange);
  const [lifted, setLifted] = useState(false);
  const [pct, setPct] = useState(() => Math.round(toFraction(intro ? MIN : target0) * 100));

  useEffect(() => {
    reducedRef.current = reduced;
    onChange.current = onValueChange;
  });

  const beforeClip = useTransform(pos, v => `inset(0 ${W - v}px 0 0 round 26px 0 0 26px)`);
  const afterClip = useTransform(pos, v => `inset(0 0 0 ${v}px round 0 26px 26px 0)`);
  const knobX = useTransform(pos, v => v - 20);

  useEffect(() => pos.on("change", v => setPct(Math.round(toFraction(v) * 100))), [pos]);
  useEffect(() => () => controls.current?.stop(), []);

  const stop = useCallback(() => {
    controls.current?.stop();
    controls.current = null;
    introPlaying.current = false;
  }, []);

  const glideTo = useCallback(
    (px: number) => {
      stop();
      aim.current = px;
      if (reducedRef.current) {
        pos.set(px);
        return;
      }
      controls.current = animate(pos, px, { ...SPRING, velocity: 0 });
    },
    [pos, stop],
  );

  const emit = useCallback((px: number) => {
    emitted.current = px;
    sent.current.push(px);
    if (sent.current.length > 16) sent.current.shift();
    onChange.current?.(toFraction(px));
  }, []);

  useEffect(() => {
    if (!intro) return;
    let done = false;
    const play = () => {
      if (done) return;
      done = true;
      if (drag.current || emitted.current !== target0) return;
      if (reducedRef.current) {
        pos.set(target0);
        aim.current = target0;
        return;
      }
      introPlaying.current = true;
      aim.current = target0;
      controls.current = animate(pos, target0, { duration: T_TRAVEL * 2.4, ease: EASE_TRAVEL });
    };
    const el = stage.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      play();
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          observer.disconnect();
          play();
        }
      },
      { threshold: 0.6 },
    );
    observer.observe(el);
    return () => {
      done = true;
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (value === undefined) return;
    const px = toPx(value);
    if (drag.current || introPlaying.current) return;
    if (Math.abs(px - emitted.current) < 0.5 || sent.current.some(p => Math.abs(px - p) < 0.5)) return;
    sent.current = [];
    emitted.current = px;
    glideTo(px);
  }, [value, glideTo]);

  const localX = (clientX: number) => {
    const rect = stage.current!.getBoundingClientRect();
    const scale = rect.width > 0 ? W / rect.width : 1;
    return (clientX - rect.left) * scale;
  };

  function endDrag() {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setLifted(false);
    try {
      if (d.trusted && d.el.hasPointerCapture?.(d.id)) d.el.releasePointerCapture(d.id);
    } catch {
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      endDrag();
    }
    const el = event.currentTarget;
    const x = localX(event.clientX);
    const onHandle = !!(event.target as Element).closest("[data-before-after-knob]");
    const now = pos.get();
    stop();
    keyOrigin.current = null;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      handle.current?.setAttribute("data-pointer-focus", "");
      handle.current?.focus({ preventScroll: true });
      event.preventDefault();
    }
    drag.current = { id: event.pointerId, trusted, el, grab: onHandle ? now - x : 0, startPos: now };
    setLifted(true);
    if (!onHandle) follow(x);
  }

  function follow(x: number) {
    const next = clamp(x + (drag.current?.grab ?? 0), MIN, MAX);
    pos.set(next);
    aim.current = next;
    emit(next);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId || d.trusted !== event.nativeEvent.isTrusted) return;
    follow(localX(event.clientX));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId || d.trusted !== event.nativeEvent.isTrusted) return;
    endDrag();
    if (event.type === "pointercancel") {
      glideTo(d.startPos);
      emit(d.startPos);
      return;
    }
    const here = pos.get();
    const rest = settlePoint(here);
    if (rest === here) return;
    emit(rest);
    glideTo(rest);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.currentTarget.removeAttribute("data-pointer-focus");
    if (event.key === "Escape") {
      const d = drag.current;
      const origin = d ? d.startPos : keyOrigin.current;
      if (origin === null) return;
      event.preventDefault();
      event.stopPropagation();
      endDrag();
      keyOrigin.current = null;
      glideTo(origin);
      emit(origin);
      return;
    }
    const big = event.shiftKey ? STEP_BIG : STEP;
    const next =
      event.key === "ArrowLeft" || event.key === "ArrowDown" ? aim.current - big
      : event.key === "ArrowRight" || event.key === "ArrowUp" ? aim.current + big
      : event.key === "Home" ? MIN
      : event.key === "End" ? MAX
      : null;
    if (next === null) return;
    event.preventDefault();
    if (drag.current) return;
    if (keyOrigin.current === null) keyOrigin.current = aim.current;
    const px = clamp(next, MIN, MAX);
    glideTo(px);
    emit(px);
  }

  const knobTransition = (on: boolean) =>
    on
      ? `transform ${T_PRESS}s cubic-bezier(${EASE_PRESS.join(",")})`
      : `transform ${T_MICRO}s var(--dl-motion-micro-ease)`;
  const fade = `opacity ${T_PRESS}s cubic-bezier(${EASE_PRESS.join(",")})`;

  return (
    <div
      ref={stage}
      data-before-after=""
      data-lifted={lifted ? "" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className={cn(
        "relative shrink-0 cursor-grab touch-pan-y select-none data-[lifted]:cursor-grabbing",
        className,
      )}
      style={{ width: SCENE_WIDTH, height: SCENE_HEIGHT }}
    >
      <div className="absolute inset-0 overflow-hidden rounded-[26px] isolate">
        <motion.div aria-hidden="true" data-before-after-layer="after" className="absolute inset-0" style={{ clipPath: afterClip }}>
          <After />
        </motion.div>
        <motion.div aria-hidden="true" data-before-after-layer="before" className="absolute inset-0" style={{ clipPath: beforeClip }}>
          <Before />
        </motion.div>
        <motion.div
          aria-hidden="true"
          className="absolute top-0 left-[-1px] h-full w-0.5 bg-[#18181B]"
          style={{ x: pos }}
        />
      </div>
      <motion.div className="absolute top-[96px] left-0 size-10" style={{ x: knobX }}>
        <div
          data-before-after-knob=""
          className="size-full"
          style={{
            transform: lifted && !reduced ? "scale(1.1)" : "none",
            transition: reduced ? undefined : knobTransition(lifted),
          }}
        >
          <span aria-hidden="true" className="absolute inset-0 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.2),0_2px_8px_rgba(0,0,0,0.12)]" />
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full shadow-[0_10px_10px_rgba(0,0,0,0.32)]"
            style={{ opacity: lifted ? 1 : 0, transition: fade }}
          />
          <div
            ref={handle}
            role="slider"
            tabIndex={0}
            aria-label={ariaLabel}
            aria-orientation="horizontal"
            aria-valuemin={Math.round(toFraction(MIN) * 100)}
            aria-valuemax={Math.round(toFraction(MAX) * 100)}
            aria-valuenow={pct}
            aria-valuetext={`${pct}% before`}
            onKeyDown={onKeyDown}
            onBlur={event => {
              event.currentTarget.removeAttribute("data-pointer-focus");
              keyOrigin.current = null;
            }}
            className="relative flex size-full items-center justify-center rounded-full bg-white text-[#09090B] outline-none data-[pointer-focus]:focus-visible:shadow-none focus-visible:shadow-[0_0_0_2px_#fff,0_0_0_4px_#09090B]"
          >
            <Chevron side="left" spread={lifted && !reduced} />
            <Chevron side="right" spread={lifted && !reduced} />
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function Chevron({ side, spread }: { side: "left" | "right"; spread: boolean }) {
  const dx = spread ? (side === "left" ? -1.5 : 1.5) : 0;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="18"
      height="14"
      viewBox="0 0 18 14"
      fill="none"
      className="absolute top-1/2 left-1/2 -mt-[7px] -ml-[9px]"
      style={{
        transform: `translateX(${dx}px)`,
        transition: `transform ${T_PRESS}s cubic-bezier(${EASE_PRESS.join(",")})`,
      }}
    >
      <path
        d={side === "left" ? "M6 2L1.5 7L6 12" : "M12 2L16.5 7L12 12"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
