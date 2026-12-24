"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, bezier } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

export interface PeekSheetRow {
  label: string;
  value: string;
}

export const DEFAULT_TITLE = "Lake trail";
export const DEFAULT_ROWS: PeekSheetRow[] = [
  { label: "Distance", value: "8.2 km" },
  { label: "Climb", value: "310 m" },
];
export const DEFAULT_ACTION = "Start";

export type PeekStop = "peek" | "half" | "full";
export const STOPS: readonly PeekStop[] = ["peek", "half", "full"];
const STOP_NAMES: Record<PeekStop, string> = { peek: "Peek", half: "Half", full: "Full" };

const TITLE_TOP = 26;
const ROWS_TOP = 74;
const ROW_H = 48;
const ACTION_GAP = 10;
const ACTION_H = 56;
const BOTTOM_PAD = 20;
const PEEK_H = 78;
const HALF_H = 164;
const REVEAL_PAD = 8;
const HIDE_SLACK = 6;
export const GRAB_Y = 12;
const MAX_SHEET_W = 480;

export function stopHeights(rowCount: number) {
  const actionTop = ROWS_TOP + ROW_H * rowCount + ACTION_GAP;
  return { peek: PEEK_H, half: HALF_H, full: actionTop + ACTION_H + BOTTOM_PAD };
}

export function revealHeights(rowCount: number) {
  const rows = Array.from({ length: rowCount }, (_, i) => ROWS_TOP + ROW_H * (i + 1) + REVEAL_PAD);
  const action = ROWS_TOP + ROW_H * rowCount + ACTION_GAP + ACTION_H + REVEAL_PAD;
  return [...rows, action];
}

const RUBBER_L = 72;
const RUBBER_C = 0.55;
export function rubber(d: number) {
  if (d <= 0) return 0;
  return (1 - 1 / ((RUBBER_C * d) / RUBBER_L + 1)) * RUBBER_L;
}
export function unrubber(p: number) {
  if (p <= 0) return 0;
  const q = Math.min(p, RUBBER_L - 0.01) / RUBBER_L;
  return (RUBBER_L / RUBBER_C) * (1 / (1 - q) - 1);
}

export function shape(raw: number, lo: number, hi: number) {
  if (raw > hi) return hi + rubber(raw - hi);
  if (raw < lo) return lo - rubber(lo - raw);
  return raw;
}
function unshape(h: number, lo: number, hi: number) {
  if (h > hi) return hi + unrubber(h - hi);
  if (h < lo) return lo - unrubber(lo - h);
  return h;
}

export const FLICK = 500;
const PROJECT_S = 0.16;

export function pickStop(h: number, velocity: number, heights: Record<PeekStop, number>): PeekStop {
  if (velocity <= -FLICK) return "peek";
  if (velocity >= FLICK) return STOPS.find(s => heights[s] > h + 8) ?? "full";
  const aim = h + velocity * PROJECT_S;
  let best: PeekStop = "peek";
  for (const s of STOPS) if (Math.abs(heights[s] - aim) < Math.abs(heights[best] - aim)) best = s;
  return best;
}

export const PARALLAX = 0.22;

const SKY = "#C9D8E6";
const SUN = "#F4F9FD";
const FAR = "#8FB0C9";
const NEAR = "#3F617B";

function Landscape() {
  return (
    <>
      <span className="absolute inset-x-0 bottom-full h-24" style={{ background: SKY }} />
      <span className="absolute inset-x-0 top-[calc(100%-2px)] h-32" style={{ background: NEAR }} />
      <span className="absolute size-[68px] rounded-full" style={{ background: SUN, left: "calc(69% - 34px)", top: "13%" }} />
      <svg
        viewBox="0 136 460 204"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 block h-[60%] w-full"
      >
        <path d="M0 176C80 137.333 163.333 134.667 250 168C336.667 201.333 406.667 194 460 146V340H0V176Z" fill={FAR} />
        <path d="M0 238C106.667 198 260 200 460 244V340H0V238Z" fill={NEAR} />
      </svg>
    </>
  );
}

function cutPicture(h: number, lift: number) {
  return `${(h - 36 - lift).toFixed(2)}px`;
}

export const HOVER_LIFT = 10;
export const PRESS_SINK = 3;
export const HINT_LIFT = 14;
const HINT_DELAY = 600;
const HINT_UP = T_TRAVEL;
const HINT_DOWN = 0.4;
const GRAB_W = 40;
const GRAB_HOT_W = 52;
const STAGGER_MS = 40;
const easeEnter = bezier(EASE_ENTER);
const easePress = bezier(EASE_PRESS);
const easeTravel = bezier(EASE_TRAVEL);
let hinted = false;

type Lift = { from: number; to: number; at: number; ms: number; ease: (t: number) => number; then?: Omit<Lift, "from" | "at" | "then"> };

type Spring = { k: number; c: number };
type Tween = { from: number; to: number; at: number; ms: number };
type Drag = {
  pointerId: number;
  trusted: boolean;
  startY: number;
  base: number;
  from: PeekStop;
  v0: number;
  scale: number;
  travelled: number;
  pulling: boolean;
  samples: { t: number; h: number }[];
  capture?: () => void;
  detach?: () => void;
};

const TAP = 4;
const SETTLE: Spring = { k: 400, c: 28 };
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export interface PeekSheetProps {
  title?: string;
  rows?: PeekSheetRow[];
  /** The one strong action, shown at the full stop. */
  action?: string;
  onAction?: () => void;
  defaultStop?: PeekStop;
  onStopChange?: (stop: PeekStop) => void;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}

export function PeekSheet({
  title = DEFAULT_TITLE,
  rows = DEFAULT_ROWS,
  action = DEFAULT_ACTION,
  onAction,
  defaultStop = "peek",
  onStopChange,
  className,
  style,
  ref,
}: PeekSheetProps) {
  const reduced = useReducedMotion();
  const heights = stopHeights(rows.length);
  const reveals = revealHeights(rows.length);

  const [stop, setStopShown] = useState<PeekStop>(defaultStop);
  const [shown, setShown] = useState(() => reveals.filter(r => heights[defaultStop] >= r).length);
  const [moving, setMoving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [grabbing, setGrabbing] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const grabber = useRef<HTMLDivElement>(null);
  const titleEl = useRef<HTMLParagraphElement>(null);
  const delays = useRef<number[]>([]);
  const [riseDelays, setRiseDelays] = useState<number[]>([]);
  const lastRise = useRef(-Infinity);
  const pointerState = useRef({ hovered: false, pressed: false });
  const frame = useRef(0);
  const clickGuard = useRef(false);
  const live = useRef({ reduced, heights, reveals, onStopChange, shown });
  useLayoutEffect(() => {
    live.current = { reduced, heights, reveals, onStopChange, shown };
  });

  const sim = useRef({
    h: heights[defaultStop], v: 0, target: heights[defaultStop],
    tween: null as Tween | null, drag: null as Drag | null, stop: defaultStop, last: 0,
    lift: 0, liftTween: null as Lift | null,
  });

  function draw() {
    const s = sim.current;
    const shownH = s.h + s.lift;
    if (sheet.current) sheet.current.style.transform = `translateY(${(-shownH).toFixed(2)}px)`;
    if (picture.current) {
      const lift = live.current.reduced ? 0 : (shownH - live.current.heights.peek) * PARALLAX;
      picture.current.style.transform = lift ? `translateY(${(-lift).toFixed(2)}px)` : "";
      picture.current.style.setProperty("--cut", cutPicture(shownH, lift));
    }
    const { reveals: marks, shown: now } = live.current;
    let next = 0;
    while (next < marks.length && s.h >= marks[next] - (next < now ? HIDE_SLACK : 0)) next++;
    if (next !== now) {
      const t = clock();
      for (let i = now; i < next; i++) {
        const at = Math.max(t, lastRise.current + STAGGER_MS);
        delays.current[i] = at - t;
        lastRise.current = at;
      }
      live.current.shown = next;
      setShown(next);
      setRiseDelays([...delays.current]);
    }
  }

  function kick() {
    if (frame.current) return;
    sim.current.last = clock();
    frame.current = requestAnimationFrame(tick);
  }

  function tick() {
    frame.current = 0;
    const s = sim.current;
    const now = clock();
    const dt = Math.min(0.064, Math.max(0, (now - s.last) / 1000));
    s.last = now;
    let still = true;
    const lt = s.liftTween;
    if (lt) {
      const t = lt.ms > 0 ? clamp((now - lt.at) / lt.ms, 0, 1) : 1;
      s.lift = lt.from + (lt.to - lt.from) * lt.ease(t);
      if (t >= 1) s.liftTween = lt.then ? { ...lt.then, from: lt.to, at: now } : null;
      still = false;
    }
    if (s.drag) {
    } else if (s.tween) {
      const t = clamp((now - s.tween.at) / s.tween.ms, 0, 1);
      s.h = s.tween.from + (s.tween.to - s.tween.from) * easeOut(t);
      if (t >= 1) s.tween = null;
      else still = false;
    } else {
      const steps = Math.max(1, Math.ceil(dt / 0.004));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) {
        s.v += (-SETTLE.k * (s.h - s.target) - SETTLE.c * s.v) * step;
        s.h += s.v * step;
      }
      if (Math.abs(s.h - s.target) > 0.05 || Math.abs(s.v) > 1) still = false;
      else {
        s.h = s.target;
        s.v = 0;
      }
    }
    draw();
    if (!still || s.liftTween) frame.current = requestAnimationFrame(tick);
    else if (!s.drag) setMoving(false);
  }

  function liftGoal() {
    const s = sim.current;
    if (live.current.reduced || s.stop !== "peek" || s.drag?.pulling) return 0;
    const { hovered: over, pressed } = pointerState.current;
    return (over ? HOVER_LIFT : 0) - (pressed ? PRESS_SINK : 0);
  }

  function syncLift() {
    const s = sim.current;
    const lt = s.liftTween;
    if (!lt) return;
    const t = lt.ms > 0 ? clamp((clock() - lt.at) / lt.ms, 0, 1) : 1;
    s.lift = lt.from + (lt.to - lt.from) * lt.ease(t);
  }

  function steerLift(press = false) {
    const s = sim.current;
    const goal = liftGoal();
    const lt = s.liftTween;
    if (lt && !lt.then && lt.to === goal) return;
    if (!lt && s.lift === goal) return;
    syncLift();
    s.liftTween = {
      from: s.lift, to: goal, at: clock(),
      ms: (press ? T_PRESS : T_ENTER) * 1000, ease: press ? easePress : easeEnter,
    };
    kick();
  }

  function absorbLift() {
    const s = sim.current;
    syncLift();
    s.h += s.lift;
    s.lift = 0;
    s.liftTween = null;
  }

  function halt() {
    const s = sim.current;
    if (s.tween) {
      const t = clamp((clock() - s.tween.at) / s.tween.ms, 0, 1);
      s.h = s.tween.from + (s.tween.to - s.tween.from) * easeOut(t);
      s.tween = null;
    }
    s.v = live.current.reduced ? 0 : s.v;
  }

  function setStop(next: PeekStop) {
    const s = sim.current;
    if (s.stop !== next) {
      s.stop = next;
      live.current.onStopChange?.(next);
    }
    setStopShown(next);
  }

  function go(next: PeekStop, velocity?: number) {
    const s = sim.current;
    halt();
    if (next !== "peek") absorbLift();
    setStop(next);
    s.target = live.current.heights[next];
    if (live.current.reduced) {
      s.v = 0;
      s.tween = { from: s.h, to: s.target, at: clock(), ms: T_ENTER * 1000 };
    } else {
      if (velocity !== undefined) s.v = velocity;
      s.tween = null;
    }
    setMoving(true);
    kick();
    steerLift();
  }

  function scaleOf() {
    const el = root.current;
    if (!el || !el.offsetHeight) return 1;
    const k = el.getBoundingClientRect().height / el.offsetHeight;
    return k > 0 ? k : 1;
  }

  function detachDrag() {
    const d = sim.current.drag;
    if (!d) return;
    d.detach?.();
    sim.current.drag = null;
  }

  function grab(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    const s = sim.current;
    if (s.drag) {
      if (!trusted || s.drag.trusted) return;
      detachDrag();
    }
    clickGuard.current = false;
    let detach: (() => void) | undefined;
    let capture: (() => void) | undefined;
    if (trusted) {
      const el = event.currentTarget;
      const id = event.pointerId;
      capture = () => {
        try {
          el.setPointerCapture(id);
        } catch {
        }
      };
      const move = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.up(e); };
      const lost = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.cancel(); };
      const esc = (e: KeyboardEvent) => {
        if (e.key === "Escape" && e.isTrusted) {
          e.preventDefault();
          e.stopPropagation();
          handlers.current.cancel();
        }
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", lost, true);
      document.addEventListener("keydown", esc, true);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", lost, true);
        document.removeEventListener("keydown", esc, true);
        try {
          if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
        } catch {
        }
      };
    }
    halt();
    const v0 = s.v;
    s.v = 0;
    const { heights: hs } = live.current;
    s.drag = {
      pointerId: event.pointerId, trusted, startY: event.clientY,
      base: unshape(s.h, hs.peek, hs.full), from: s.stop, v0,
      scale: scaleOf(), travelled: 0, pulling: false, samples: [{ t: clock(), h: s.h }], capture, detach,
    };
    setMoving(true);
    pointerState.current.pressed = true;
    steerLift(true);
  }

  function follow(e: { clientY: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    const dy = (d.startY - e.clientY) / d.scale;
    d.travelled = Math.max(d.travelled, Math.abs(dy));
    if (d.capture && d.travelled >= TAP) {
      d.capture();
      d.capture = undefined;
    }
    const { heights: hs } = live.current;
    if (!d.pulling && d.travelled >= TAP) {
      d.pulling = true;
      syncLift();
      d.base += unshape(s.h + s.lift, hs.peek, hs.full) - unshape(s.h, hs.peek, hs.full);
      s.lift = 0;
      s.liftTween = null;
      setGrabbing(true);
    }
    s.h = shape(d.base + dy, hs.peek, hs.full);
    const t = clock();
    d.samples.push({ t, h: s.h });
    while (d.samples.length > 2 && t - d.samples[0].t > 80) d.samples.shift();
    draw();
  }

  function letGo(e: { clientY: number }) {
    const d = sim.current.drag;
    if (!d) return;
    follow(e);
    detachDrag();
    pointerState.current.pressed = false;
    setGrabbing(false);
    if (d.travelled < TAP) return go(d.from, d.v0);
    guardClick();
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const span = (last.t - first.t) / 1000;
    const v = span > 0.004 ? clamp((last.h - first.h) / span, -2600, 2600) : 0;
    go(pickStop(sim.current.h, v, live.current.heights), v);
  }

  function lost() {
    const d = sim.current.drag;
    if (!d) return;
    detachDrag();
    pointerState.current.pressed = false;
    setGrabbing(false);
    if (d.trusted) {
      clickGuard.current = true;
      const up = (e: PointerEvent) => {
        if (!e.isTrusted) return;
        window.removeEventListener("pointerup", up, true);
        window.setTimeout(() => { clickGuard.current = false; }, 0);
      };
      window.addEventListener("pointerup", up, true);
    }
    go(d.from, 0);
  }

  function guardClick() {
    clickGuard.current = true;
    window.setTimeout(() => { clickGuard.current = false; }, 0);
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }>({
    move: () => {}, up: () => {}, cancel: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = { move: follow, up: letGo, cancel: lost };
  });

  const synthetic = (e: ReactPointerEvent) => {
    const d = sim.current.drag;
    return !e.nativeEvent.isTrusted && d !== null && !d.trusted && d.pointerId === e.pointerId;
  };

  function swallowed() {
    if (!clickGuard.current) return false;
    clickGuard.current = false;
    return true;
  }

  function onSheetClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (swallowed() || sim.current.drag) return;
    if (sim.current.stop !== "full") return go("full");
    const target = event.target as Node;
    if (grabber.current?.contains(target) || titleEl.current?.contains(target)) go("peek");
  }

  function setHover(on: boolean) {
    if (pointerState.current.hovered === on) return;
    pointerState.current.hovered = on;
    setHovered(on);
    steerLift();
  }
  const unwatchHover = useRef<(() => void) | null>(null);
  function watchSyntheticHover() {
    unwatchHover.current?.();
    const onMove = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      unwatchHover.current?.();
      if (!(e.target instanceof Node && sheet.current?.contains(e.target))) setHover(false);
    };
    window.addEventListener("pointermove", onMove, true);
    unwatchHover.current = () => {
      window.removeEventListener("pointermove", onMove, true);
      unwatchHover.current = null;
    };
  }
  function onSheetEnter(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    if (event.nativeEvent.isTrusted) unwatchHover.current?.();
    else watchSyntheticHover();
    setHover(true);
  }
  function onSheetLeave(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    unwatchHover.current?.();
    setHover(false);
  }

  function onPictureClick() {
    if (sim.current.drag) return;
    go("peek");
  }

  function onActionClick() {
    if (swallowed()) return;
    onAction?.();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (sim.current.drag) return;
    const i = STOPS.indexOf(sim.current.stop);
    const key = event.key;
    let next: PeekStop | null = null;
    if (key === "ArrowUp" || key === "ArrowRight" || key === "PageUp") next = STOPS[Math.min(i + 1, 2)];
    else if (key === "ArrowDown" || key === "ArrowLeft" || key === "PageDown") next = STOPS[Math.max(i - 1, 0)];
    else if (key === "Home") next = "peek";
    else if (key === "End") next = "full";
    else if (key === "Enter" || key === " ") next = sim.current.stop === "full" ? "peek" : "full";
    if (!next) return;
    event.preventDefault();
    go(next);
  }

  function onSheetKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || sim.current.drag || sim.current.stop === "peek") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.nativeEvent.isTrusted) grabber.current?.focus({ preventScroll: true });
    go("peek");
  }

  useLayoutEffect(() => {
    draw();
  }, [reduced]);

  const hint = useRef(() => {});
  useLayoutEffect(() => {
    hint.current = () => {
      const s = sim.current;
      if (hinted || s.drag || s.stop !== "peek" || s.liftTween || s.lift) return;
      hinted = true;
      s.liftTween = {
        from: 0, to: HINT_LIFT, at: clock(), ms: HINT_UP * 1000, ease: easeEnter,
        then: { to: 0, ms: HINT_DOWN * 1000, ease: easeTravel },
      };
      kick();
    };
  });
  useEffect(() => {
    const el = root.current;
    if (hinted || reduced || !el || typeof IntersectionObserver === "undefined") return;
    if (typeof window.matchMedia !== "function" || !window.matchMedia("(hover: none)").matches) return;
    let timer = 0;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting) || timer) return;
      observer.disconnect();
      timer = window.setTimeout(() => hint.current(), HINT_DELAY);
    }, { threshold: 0.5 });
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [reduced]);

  useEffect(() => {
    const s = sim.current;
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      s.drag?.detach?.();
      unwatchHover.current?.();
    };
  }, []);

  const index = STOPS.indexOf(stop);
  const atRest = stop === "peek" && !moving;
  const hot = hovered && stop === "peek" && !grabbing;
  const block = (i: number): CSSProperties => {
    const on = i < shown;
    const rise = reduced ? "" : "translateY(14px)";
    const wait = `${Math.round(riseDelays[i] ?? 0)}ms`;
    return on
      ? {
        opacity: 1, transform: "none",
        transition: `opacity ${T_ENTER}s cubic-bezier(${EASE_ENTER}) ${wait}, transform ${T_ENTER}s cubic-bezier(${EASE_ENTER}) ${wait}`,
      }
      : {
        opacity: 0, transform: rise || "none",
        transition: `opacity ${T_EXIT}s cubic-bezier(${EASE_EXIT}), transform 0s linear ${T_EXIT}s`,
      };
  };

  return (
    <div
      ref={node => {
        root.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      data-peek-sheet=""
      data-stop={stop}
      className={cn("pointer-events-none relative isolate overflow-hidden font-sans select-none", className)}
      style={style}
      onReset={() => {
        detachDrag();
        unwatchHover.current?.();
        pointerState.current = { hovered: false, pressed: false };
        setHovered(false);
        setGrabbing(false);
        go("peek");
      }}
    >
      <div className="@container absolute inset-0">
        <div
          ref={picture}
          aria-hidden="true"
          data-part="picture"
          className="absolute inset-0 [clip-path:inset(-96px_0px_var(--cut)_0px)] @min-[481px]:[clip-path:none]"
          style={{ background: SKY, "--cut": cutPicture(heights[defaultStop], 0), pointerEvents: atRest ? "none" : "auto" } as CSSProperties}
          onClick={onPictureClick}
        >
          <Landscape />
        </div>
      </div>
      <div
        ref={sheet}
        role="group"
        aria-label={title}
        data-part="sheet"
        className={cn(
          "pointer-events-auto absolute top-full right-0 left-0 mx-auto h-full rounded-[30px] bg-dl-canvas shadow-[0_-10px_15px_rgb(0_0_0/0.12)]",
          grabbing ? "cursor-grabbing" : "cursor-pointer",
        )}
        style={{ maxWidth: MAX_SHEET_W, transform: `translateY(${-heights[defaultStop]}px)`, touchAction: "none" }}
        onKeyDown={onSheetKeyDown}
        onClick={onSheetClick}
        onPointerEnter={onSheetEnter}
        onPointerLeave={onSheetLeave}
        onPointerDown={grab}
        onPointerMove={e => { if (synthetic(e)) follow(e); }}
        onPointerUp={e => { if (synthetic(e)) letGo(e); }}
        onPointerCancel={e => { if (synthetic(e)) lost(); }}
        onDragStart={e => e.preventDefault()}
      >
        <div
          ref={grabber}
          role="slider"
          tabIndex={0}
          aria-label="Sheet height"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={2}
          aria-valuenow={index}
          aria-valuetext={STOP_NAMES[stop]}
          data-part="grabber"
          className="absolute top-0 left-1/2 flex h-6 w-24 -translate-x-1/2 justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-dl-ink-primary"
          onKeyDown={onKeyDown}
        >
          <span
            aria-hidden="true"
            data-part="handle"
            data-hot={hot || undefined}
            className={cn(
              "mt-2.5 h-[5px] rounded-[3px] transition-[clip-path,background-color] motion-reduce:transition-none",
              reduced && hot ? "bg-dl-ink-faint" : "bg-dl-hairline-strong",
            )}
            style={{
              width: GRAB_HOT_W,
              clipPath: `inset(0px ${hot && !reduced ? 0 : (GRAB_HOT_W - GRAB_W) / 2}px round 3px)`,
              transitionDuration: `${T_ENTER}s`,
              transitionTimingFunction: `cubic-bezier(${EASE_ENTER})`,
            }}
          />
        </div>
        <p
          ref={titleEl}
          className="absolute right-8 left-8 m-0 truncate text-[26px] leading-[34px] font-semibold tracking-[-0.7px] text-dl-ink-primary"
          style={{ top: TITLE_TOP }}
        >
          {title}
        </p>
        {rows.map((row, i) => (
          <div
            key={row.label}
            data-block={i}
            data-shown={i < shown || undefined}
            inert={i >= shown}
            className="absolute right-8 left-8 flex h-12 items-center justify-between gap-4 font-medium whitespace-nowrap"
            style={{ top: ROWS_TOP + ROW_H * i, ...block(i) }}
          >
            <span className="text-[18px] text-dl-ink-primary">{row.label}</span>
            <span className="text-[17px] text-dl-ink-muted tabular-nums">{row.value}</span>
          </div>
        ))}
        <button
          type="button"
          data-block={rows.length}
          data-shown={rows.length < shown || undefined}
          inert={rows.length >= shown}
          className="absolute right-8 left-8 flex h-14 cursor-pointer items-center justify-center rounded-[28px] bg-dl-inverse text-[18px] font-semibold text-dl-ink-inverse outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary"
          style={{ top: ROWS_TOP + ROW_H * rows.length + ACTION_GAP, ...block(rows.length) }}
          onClick={onActionClick}
        >
          {action}
        </button>
      </div>
    </div>
  );
}
