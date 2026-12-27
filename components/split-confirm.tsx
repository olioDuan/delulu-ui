"use client";

import {
  animate,
  motion,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER, T_PRESS, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SplitConfirmPhase = "rest" | "split" | "done";

export interface SplitConfirmProps {
  /** `rest` is the delete button, `split` asks Keep or Delete, `done` shows Deleted and Undo (controlled). */
  phase?: SplitConfirmPhase;
  defaultPhase?: SplitConfirmPhase;
  onPhaseChange?: (phase: SplitConfirmPhase) => void;
  /** Called when Delete is chosen. */
  onDelete?: () => void;
  /** Called when Keep is chosen, or Esc is pressed while asking. */
  onKeep?: () => void;
  /** Called when Undo is chosen. */
  onUndo?: () => void;
  /** Milliseconds before Undo fades away. Hovering or keyboard focus on the capsule holds it. `null` keeps Undo. */
  undoAfter?: number | null;
  /** The button text at rest. */
  label?: string;
  className?: string;
  "aria-label"?: string;
}

const W = 220;
const H = 54;
const CX = W / 2;

interface Span {
  l: number;
  r: number;
}

const A_REST: Span = { l: 17.5, r: 137.5 };
const A_SPLIT: Span = { l: 0, r: 90 };
const A_POINT: Span = { l: CX, r: CX };
const B_REST: Span = { l: 82.5, r: 202.5 };
const B_SPLIT: Span = { l: 96, r: 220 };
const B_DONE: Span = { l: 14.5, r: 205.5 };
const B_DONE_SHORT: Span = { l: 45, r: 175 };
const PULL = 9;
const SPLIT_MS = 0.74;
const MERGE_MS = 0.5;
const DELETE_MS = 0.52;
const UNDO_MS = 0.56;
const FADE_MS = 0.36;
const ARM_MS = 380;

const ICON_REST_X = 37.5;
const ICON_SPLIT_X = 116;
const KEEP_X = 24;
const DELETE_X = 143;
const REST_TEXT_X = 64.5;

const keyboardFocus = (el: Element) => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpSpan = (a: Span, b: Span, t: number): Span => ({ l: lerp(a.l, b.l, t), r: lerp(a.r, b.r, t) });
const ramp = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));

export interface SplitFrame {
  a: Span;
  b: Span;
  bAbove: boolean;
  redO: number;
  blackO: number;
  shadowO: number;
  labelO: number;
  iconX: number;
  iconDarkO: number;
  iconLightO: number;
  keepO: number;
  deleteO: number;
  doneO: number;
  checkScale: number;
  doneX: number;
  undoO: number;
}

export function splitFrame(p: number, d: number, k: number, u: number, rd = 1): SplitFrame {
  const e = travelEase(clamp01(p));
  const pull = PULL * Math.sin(Math.PI * ramp(p, 0.5, 1));
  const dd = travelEase(clamp01(d));
  const doneSpan = lerpSpan(B_DONE, B_DONE_SHORT, u);

  const aSplit = lerpSpan(A_REST, A_SPLIT, e);
  const bSplit = lerpSpan(B_REST, B_SPLIT, e);
  const a = lerpSpan({ l: aSplit.l, r: aSplit.r - pull }, A_POINT, dd);
  const b = lerpSpan({ l: bSplit.l + pull, r: bSplit.r }, doneSpan, dd);

  const swap = ramp(p, 0.44, 0.66);
  const gone = 1 - ramp(d, 0, 0.3);
  const red = travelEase(ramp(p, 0.38, 0.72));

  return {
    a,
    b,
    bAbove: d > 0.001,
    redO: red * rd * (1 - k),
    blackO: k,
    shadowO: 1 - dd,
    labelO: (1 - ramp(p, 0, 0.12)) * (1 - ramp(d, 0, 0.2)),
    iconX: lerp(ICON_REST_X, ICON_SPLIT_X, travelEase(ramp(p, 0.06, 0.94))),
    iconDarkO: (1 - swap) * gone,
    iconLightO: swap * gone,
    keepO: ramp(p, 0.78, 1) * (1 - ramp(d, 0, 0.25)),
    deleteO: ramp(p, 0.8, 1) * (1 - ramp(d, 0, 0.25)),
    doneO: ramp(d, 0.55, 0.9),
    checkScale: easeMicro(ramp(d, 0.5, 1)),
    doneX: doneSpan.l + 16,
    undoO: ramp(d, 0.7, 1) * (1 - ramp(u, 0, 0.6)),
  };
}

function clipOf(s: Span) {
  const h = Math.min(H, Math.max(0, s.r - s.l));
  const t = (H - h) / 2;
  return `inset(${t}px ${W - s.r}px ${t}px ${s.l}px round ${h / 2}px)`;
}

function useFrameValue<T>(frame: MotionValue<SplitFrame>, pick: (f: SplitFrame) => T) {
  return useTransform(frame, pick);
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true" className={className}>
      <g stroke="currentColor" strokeWidth="1.575" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.25 4.5H15.75" />
        <path d="M14.25 4.5V15C14.25 15.75 13.5 16.5 12.75 16.5H5.25C4.5 16.5 3.75 15.75 3.75 15V4.5" />
        <path d="M6 4.5V3C6 2.25 6.75 1.5 7.5 1.5H10.5C11.25 1.5 12 2.25 12 3V4.5" />
      </g>
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg width="19" height="19" viewBox="0 0 19 19" fill="none" aria-hidden="true" className={className}>
      <path
        d="M15.8333 4.75L7.125 13.4583L3.16667 9.5"
        stroke="currentColor"
        strokeWidth="1.97917"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const text = "absolute top-0 left-0 flex h-[54px] items-center text-[17px] leading-none whitespace-nowrap";
const hit =
  "dl-focus-ring absolute top-0 z-30 block cursor-pointer appearance-none rounded-full bg-transparent p-0 [-webkit-tap-highlight-color:transparent]";
const SHADOW = "drop-shadow(0 0 0.5px color-mix(in srgb, var(--dl-ink-primary) 20%, transparent)) drop-shadow(0 8px 11px rgb(0 0 0 / 0.08))";

export function SplitConfirm({
  phase: phaseProp,
  defaultPhase = "rest",
  onPhaseChange,
  onDelete,
  onKeep,
  onUndo,
  undoAfter = 5000,
  label = "Delete project",
  className,
  "aria-label": ariaLabel,
}: SplitConfirmProps) {
  const reduced = useReducedMotion();
  const gooId = `goo-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const [innerPhase, setInnerPhase] = useState<SplitConfirmPhase>(defaultPhase);
  const phase = phaseProp ?? innerPhase;

  const [expired, setExpired] = useState(false);
  const [prevPhase, setPrevPhase] = useState(phase);
  const [armed, setArmed] = useState(phase !== "split");
  const [announce, setAnnounce] = useState("");
  if (prevPhase !== phase) {
    setPrevPhase(phase);
    setExpired(false);
    setArmed(phase !== "split");
    setAnnounce(
      phase === "split" ? "Keep or delete" : phase === "done" ? "Deleted. Undo is available" : prevPhase === "done" ? "Restored" : "Kept",
    );
  }
  const undoable = phase === "done" && !expired;

  const p = useMotionValue(phase === "rest" ? 0 : 1);
  const d = useMotionValue(phase === "done" ? 1 : 0);
  const k = useMotionValue(phase === "done" ? 1 : 0);
  const u = useMotionValue(0);
  const rd = useMotionValue(1);
  const veil = useMotionValue(1);
  const press = useMotionValue(1);
  const frame = useTransform([p, d, k, u, rd], ([pv, dv, kv, uv, rv]: number[]) => splitFrame(pv, dv, kv, uv, rv));

  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<"main" | "keep" | "undo" | null>(null);

  const gooOn = useMotionValue(0);
  const gooFilter = useTransform([gooOn, d], ([on, dv]: number[]) => (on && dv < 0.001 ? `url(#${gooId})` : "none"));
  const runs = useRef<Record<"p" | "d" | "k" | "u" | "rd" | "veil" | "press", AnimationPlaybackControls | null>>({
    p: null,
    d: null,
    k: null,
    u: null,
    rd: null,
    veil: null,
    press: null,
  });
  const live = useRef({ p: 0, d: 0, count: 0 });
  const settle = useCallback(
    (key: "p" | "d") => {
      live.current[key] = 0;
      if (live.current.p || live.current.d) return;
      gooOn.set(0);
      if (rootRef.current) rootRef.current.dataset.state = "rest";
    },
    [gooOn],
  );
  const run = useCallback(
    (key: "p" | "d", mv: MotionValue<number>, to: number, base: number, delay = 0) => {
      runs.current[key]?.stop();
      const from = mv.get();
      if (from === to) return settle(key);
      const id = ++live.current.count;
      live.current[key] = id;
      gooOn.set(1);
      if (rootRef.current) rootRef.current.dataset.state = "moving";
      runs.current[key] = animate(mv, to, {
        duration: Math.max(0.2, base * Math.abs(to - from)),
        ease: "linear",
        delay,
        onComplete: () => {
          if (live.current[key] === id) settle(key);
        },
      });
    },
    [gooOn, settle],
  );
  const tween = useCallback((key: "k" | "u" | "rd", mv: MotionValue<number>, to: number, delay = 0, duration = FADE_MS) => {
    runs.current[key]?.stop();
    if (mv.get() === to) return;
    runs.current[key] = animate(mv, to, { duration, ease: "linear", delay });
  }, []);

  const fadeIn = useCallback(() => {
    runs.current.veil?.stop();
    veil.set(0);
    runs.current.veil = animate(veil, 1, { duration: T_ENTER, ease: EASE_ENTER });
  }, [veil]);

  useEffect(() => {
    const goal = { p: phase === "rest" ? 0 : 1, d: phase === "done" ? 1 : 0 };
    const stillAt = p.get() === goal.p && d.get() === goal.d;
    if (reduced) {
      for (const key of ["p", "d", "k", "u", "rd"] as const) runs.current[key]?.stop();
      p.set(goal.p);
      d.set(goal.d);
      k.set(goal.d);
      u.set(0);
      rd.set(1);
      settle("p");
      settle("d");
      if (!stillAt) fadeIn();
      return;
    }
    const toDone = goal.d === 1;
    const undoing = goal.d === 0 && d.get() > 0.001;
    run("p", p, goal.p, goal.p === 1 ? SPLIT_MS : phase === "rest" && d.get() > 0 ? UNDO_MS : MERGE_MS);
    run("d", d, goal.d, toDone ? DELETE_MS : UNDO_MS);
    tween("k", k, goal.d, toDone || undoing ? 0.12 : 0);
    tween("rd", rd, undoing ? 0 : 1, 0, 0.2);
  }, [phase, reduced, p, d, k, u, rd, run, tween, fadeIn, settle]);

  useEffect(() => {
    const target = phase === "done" && expired ? 1 : 0;
    if (reduced) u.set(target);
    else tween("u", u, target);
  }, [expired, phase, reduced, u, tween]);

  useEffect(() => {
    const runsNow = runs.current;
    return () => {
      for (const control of Object.values(runsNow)) control?.stop();
    };
  }, []);

  useEffect(() => {
    if (phase !== "split") return;
    const id = window.setTimeout(() => setArmed(true), ARM_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  const [held, setHeld] = useState(false);
  const holds = useRef({ pointer: false, focus: false });
  const hold = (key: "pointer" | "focus", on: boolean) => {
    holds.current[key] = on;
    setHeld(holds.current.pointer || holds.current.focus);
  };
  useEffect(() => {
    if (phase !== "done" || expired || held || undoAfter === null || undoAfter === undefined) return;
    const id = window.setTimeout(() => setExpired(true), undoAfter);
    return () => window.clearTimeout(id);
  }, [phase, expired, held, undoAfter]);

  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (!next) return;
    const target = { main: mainRef, keep: keepRef, undo: undoRef }[next].current;
    if (target && !target.hasAttribute("inert")) target.focus({ preventScroll: true });
  }, [phase]);

  const change = (next: SplitConfirmPhase, focus: "main" | "keep" | "undo", event: { isTrusted: boolean }) => {
    if (event.isTrusted) focusNext.current = focus;
    if (phaseProp === undefined) setInnerPhase(next);
    onPhaseChange?.(next);
  };
  const open = (event: React.MouseEvent) => change("split", "keep", event.nativeEvent);
  const keep = (event: { isTrusted: boolean }) => {
    onKeep?.();
    change("rest", "main", event);
  };
  const remove = (event: React.MouseEvent) => {
    onDelete?.();
    change("done", "undo", event.nativeEvent);
  };
  const undo = (event: React.MouseEvent) => {
    onUndo?.();
    change("rest", "main", event.nativeEvent);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (phase !== "split") return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      keep(event.nativeEvent);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      (event.key === "ArrowLeft" ? keepRef : deleteRef).current?.focus({ preventScroll: true });
    }
  };

  const onPressStart = (event: React.PointerEvent) => {
    if (reduced || !event.isTrusted || event.button !== 0) return;
    runs.current.press?.stop();
    runs.current.press = animate(press, 0.965, { duration: T_PRESS, ease: "easeOut" });
  };
  const onPressEnd = (event: React.PointerEvent) => {
    if (!event.isTrusted || press.get() === 1) return;
    runs.current.press?.stop();
    runs.current.press = animate(press, 1, { duration: 0.32, ease: easeMicro });
  };

  const aClip = useFrameValue(frame, f => clipOf(f.a));
  const bClip = useFrameValue(frame, f => clipOf(f.b));
  const bZ = useFrameValue(frame, f => (f.bAbove ? 2 : 0));
  const redO = useFrameValue(frame, f => f.redO);
  const blackO = useFrameValue(frame, f => f.blackO);
  const shadowO = useFrameValue(frame, f => f.shadowO);
  const labelO = useTransform([useFrameValue(frame, f => f.labelO), veil], ([o, v]: number[]) => o * v);
  const iconX = useFrameValue(frame, f => f.iconX);
  const iconDarkO = useTransform([useFrameValue(frame, f => f.iconDarkO), veil], ([o, v]: number[]) => o * v);
  const iconLightO = useTransform([useFrameValue(frame, f => f.iconLightO), veil], ([o, v]: number[]) => o * v);
  const keepO = useTransform([useFrameValue(frame, f => f.keepO), veil], ([o, v]: number[]) => o * v);
  const deleteO = useTransform([useFrameValue(frame, f => f.deleteO), veil], ([o, v]: number[]) => o * v);
  const doneO = useTransform([useFrameValue(frame, f => f.doneO), veil], ([o, v]: number[]) => o * v);
  const undoO = useTransform([useFrameValue(frame, f => f.undoO), veil], ([o, v]: number[]) => o * v);
  const checkScale = useFrameValue(frame, f => f.checkScale);
  const doneX = useFrameValue(frame, f => f.doneX);
  const doneTextX = useTransform(doneX, x => x + 28);
  const undoX = useTransform(doneX, x => x + 110);

  return (
    <div
      role="group"
      aria-label={ariaLabel ?? label}
      data-phase={phase}
      data-undo={phase === "done" ? (expired ? "gone" : "ready") : "none"}
      data-state="rest"
      ref={rootRef}
      onKeyDown={onKeyDown}
      onPointerEnter={event => event.pointerType !== "touch" && hold("pointer", true)}
      onPointerLeave={() => hold("pointer", false)}
      onFocus={event => hold("focus", keyboardFocus(event.target))}
      onBlur={() => hold("focus", false)}
      className={cn("relative shrink-0 font-sans select-none", className)}
      style={{ width: W, height: H }}
    >
      <svg aria-hidden="true" width="0" height="0" className="pointer-events-none absolute">
        <defs>
          <filter id={gooId} x="-6%" y="-30%" width="112%" height="160%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="3.5" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
          </filter>
        </defs>
      </svg>

      <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ scale: press }}>
        <motion.div className="absolute inset-0" style={{ filter: SHADOW, opacity: shadowO }}>
          <motion.div className="absolute inset-0 bg-dl-canvas" style={{ clipPath: aClip }} />
          <motion.div className="absolute inset-0 bg-dl-canvas" style={{ clipPath: bClip }} />
        </motion.div>

        <motion.div className="absolute inset-0" style={{ filter: gooFilter }}>
          <motion.div data-split-body="keep" className="absolute inset-0 z-[1] bg-dl-canvas" style={{ clipPath: aClip }} />
          <motion.div
            data-split-body="delete"
            className="absolute inset-0 bg-dl-canvas"
            style={{ clipPath: bClip, zIndex: bZ }}
          >
            <motion.div className="absolute inset-0 bg-dl-danger" style={{ opacity: redO }} />
            <motion.div className="absolute inset-0 bg-dl-inverse" style={{ opacity: blackO }} />
          </motion.div>
        </motion.div>

        <div className="absolute inset-0 z-10">
          <motion.div className={cn(text, "font-semibold text-dl-ink-primary")} style={{ x: REST_TEXT_X, opacity: labelO }}>
            {label}
          </motion.div>
          <motion.div className={cn(text, "font-semibold text-dl-ink-primary")} style={{ x: KEEP_X, opacity: keepO }}>
            Keep
          </motion.div>
          <motion.div className={cn(text, "font-semibold text-dl-ink-inverse")} style={{ x: DELETE_X, opacity: deleteO }}>
            Delete
          </motion.div>
          <motion.div className="absolute top-[18px] left-0 size-[18px] text-dl-ink-primary" style={{ x: iconX, opacity: iconDarkO }}>
            <TrashIcon />
          </motion.div>
          <motion.div className="absolute top-[18px] left-0 size-[18px] text-dl-ink-inverse" style={{ x: iconX, opacity: iconLightO }}>
            <TrashIcon />
          </motion.div>
          <motion.div
            className="absolute top-[17.5px] left-0 size-[19px] text-dl-ink-inverse"
            style={{ x: doneX, opacity: doneO, scale: checkScale }}
          >
            <CheckIcon />
          </motion.div>
          <motion.div className={cn(text, "font-semibold text-dl-ink-inverse")} style={{ x: doneTextX, opacity: doneO }}>
            Deleted
          </motion.div>
          <motion.div className={cn(text, "font-medium text-dl-ink-faint")} style={{ x: undoX, opacity: undoO }}>
            Undo
          </motion.div>
        </div>
      </motion.div>

      <button
        ref={mainRef}
        type="button"
        aria-label={label}
        inert={phase !== "rest"}
        onClick={open}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className={hit}
        style={{ left: A_REST.l, width: B_REST.r - A_REST.l, height: H }}
      />
      <button
        ref={keepRef}
        type="button"
        aria-label="Keep"
        inert={phase !== "split"}
        onClick={keep}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className={hit}
        style={{ left: A_SPLIT.l, width: A_SPLIT.r - A_SPLIT.l, height: H }}
      />
      <button
        ref={deleteRef}
        type="button"
        aria-label="Delete"
        inert={phase !== "split" || !armed}
        onClick={remove}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className={hit}
        style={{ left: B_SPLIT.l, width: B_SPLIT.r - B_SPLIT.l, height: H }}
      />
      <button
        ref={undoRef}
        type="button"
        aria-label="Undo delete"
        inert={!undoable}
        onClick={undo}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className={hit}
        style={{ left: B_DONE.l + 108, width: B_DONE.r - B_DONE.l - 108, height: H }}
      />
      <span role="status" aria-live="polite" className="sr-only">
        {announce}
      </span>
    </div>
  );
}
