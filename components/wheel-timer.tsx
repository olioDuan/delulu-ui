"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
} from "react";
import { Bell } from "lucide-react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { PauseIcon, PlayIcon } from "./wheel-timer/icons";
import { RollText } from "./wheel-timer/roll-text";
import { PITCH, RADIUS, STEP, Wheel, releaseVelocity, rowLook, rowOffset, rowTransform } from "./wheel-timer/wheel";

export interface WheelTimerHandle {
  /** Back to the wheels at the default time, in place. */
  reset(): void;
  /** Set the seconds left on a running or paused timer. The readout rolls to it. */
  setRemaining(seconds: number): void;
}

export interface WheelTimerProps {
  defaultHours?: number;
  defaultMinutes?: number;
  /** Largest hour on the hour wheel. */
  maxHours?: number;
  /** Minutes between rows on the minute wheel. It loops. */
  minuteStep?: number;
  onStart?: (seconds: number) => void;
  onComplete?: () => void;
  "aria-label"?: string;
  className?: string;
  ref?: Ref<WheelTimerHandle>;
}

type Mode = "set" | "running" | "paused" | "done";
type EndPhase = "hold" | "shrink" | "ring";
type Which = 0 | 1;

const CENTER_Y = 130;
const HOMES = [{ x: 59, y: CENTER_Y }, { x: 197, y: CENTER_Y }] as const;
const COLUMN_LEFT = [14, 152] as const;
const OVERHANG = 40;
const REST_CLIP = `inset(6px ${OVERHANG}px 6px ${OVERHANG}px round 30px)`;
const runClip = (width: number) => {
  const side = (300 + OVERHANG * 2 - width) / 2;
  return `inset(0px ${side}px 0px ${side}px round 36px)`;
};
const REST_SHADOW = "drop-shadow(0 0 0.5px rgb(9 9 11 / 0.14)) drop-shadow(0 8px 22px rgb(0 0 0 / 0.08))";
const RUN_SHADOW = "drop-shadow(0 14px 14px rgb(0 0 0 / 0.2))";
const FONT_RATIO = 36 / 34;
const LONG_PRESS = 500;
const END_HOLD = 200;
const END_CIRCLE = 72;
const BELL_STAY = 2000;
const BELL_SWING = 900;
const END_NUDGE = 12;
const TAP_SLOP = 5;

const ms = (s: number) => s * 1000;
const clockNow = () => performance.now();
const bez = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;
const TRAVEL = bez(EASE_TRAVEL);
const ENTER = bez(EASE_ENTER);
const EXIT = bez(EASE_EXIT);
const PRESS = bez(EASE_PRESS);
let microEase: string | undefined;
function micro() {
  if (microEase) return microEase;
  const supported = typeof CSS !== "undefined" && CSS.supports?.("animation-timing-function", "linear(0, 1)");
  microEase = supported ? `linear(${Array.from({ length: 29 }, (_, i) => easeMicro(i / 28).toFixed(3)).join(", ")})` : ENTER;
  return microEase;
}

type Styles = Partial<Record<"transform" | "opacity" | "clipPath", string>>;

function morph(el: HTMLElement | null | undefined, to: Styles, timing: { duration: number; delay?: number; easing?: string; from?: Styles }) {
  if (!el) return undefined;
  const keys = Object.keys(to) as (keyof Styles)[];
  if (typeof el.animate !== "function") {
    Object.assign(el.style, to);
    return undefined;
  }
  const now = getComputedStyle(el);
  const start: Styles = {};
  for (const k of keys) start[k] = timing.from?.[k] ?? (now[k] as string);
  for (const a of el.getAnimations()) {
    const frames = (a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [];
    if (frames.some(f => keys.some(k => k in f))) a.cancel();
  }
  return el.animate([start, to] as Keyframe[], {
    duration: timing.duration,
    delay: timing.delay ?? 0,
    easing: timing.easing ?? "linear",
    fill: "both",
  });
}

function settledAnimations(els: (HTMLElement | null | undefined)[]) {
  return els.every(el => !el || typeof el.getAnimations !== "function" || el.getAnimations().every(a => a.playState !== "running"));
}

function boxIn(el: HTMLElement, root: HTMLElement) {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2 };
}

const pad = (n: number) => String(n).padStart(2, "0");
function clock(seconds: number) {
  return { h: String(Math.floor(seconds / 3600)), m: pad(Math.floor((seconds % 3600) / 60)), s: pad(seconds % 60) };
}
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
function spoken(seconds: number, withSeconds = false) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = [h ? plural(h, "hour") : "", m || !h ? plural(m, "minute") : "", withSeconds && seconds % 60 ? plural(seconds % 60, "second") : ""];
  return parts.filter(Boolean).join(" ");
}

export function WheelTimer({
  defaultHours = 1,
  defaultMinutes = 25,
  maxHours = 9,
  minuteStep = 5,
  onStart,
  onComplete,
  "aria-label": label = "Timer",
  className,
  ref,
}: WheelTimerProps) {
  const reduced = useReducedMotion();
  const minuteRows = Math.max(1, Math.round(60 / minuteStep));
  const defaultMinuteRow = Math.min(minuteRows - 1, Math.max(0, Math.round(defaultMinutes / minuteStep)));
  const defaultHour = Math.min(maxHours, Math.max(0, Math.round(defaultHours)));

  const [wheels] = useState(() => [new Wheel(maxHours + 1, false, defaultHour), new Wheel(minuteRows, true, defaultMinuteRow)] as const);
  const [labels] = useState(() => [
    Array.from({ length: maxHours + 1 }, (_, i) => String(i)),
    Array.from({ length: minuteRows }, (_, i) => pad(i * minuteStep)),
  ]);
  const [firstLooks] = useState(() =>
    wheels.map(w => labels[w === wheels[0] ? 0 : 1].map((_, i) => {
      const look = rowLook(rowOffset(i, w.pos, w.count, w.loop));
      return { transform: rowTransform(look), opacity: look.opacity };
    })),
  );

  const [hours, setHours] = useState(defaultHour);
  const [minuteRow, setMinuteRow] = useState(defaultMinuteRow);
  const [mode, setMode] = useState<Mode>("set");
  const [left, setLeft] = useState(0);
  const [announce, setAnnounce] = useState("");
  const preset = hours * 3600 + minuteRow * minuteStep * 60;
  const shown = clock(mode === "set" ? preset : left);

  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const whiteWrap = useRef<HTMLDivElement>(null);
  const whiteFill = useRef<HTMLDivElement>(null);
  const blackWrap = useRef<HTMLDivElement>(null);
  const blackFill = useRef<HTMLDivElement>(null);
  const columns = useRef<(HTMLDivElement | null)[]>([null, null]);
  const items = useRef<HTMLSpanElement[][]>([[], []]);
  const unitLabels = useRef<(HTMLSpanElement | null)[]>([null, null]);
  const startButton = useRef<HTMLButtonElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const digits = useRef<HTMLSpanElement>(null);
  const parts = useRef<(HTMLSpanElement | null)[]>([null, null, null]);
  const colons = useRef<(HTMLSpanElement | null)[]>([null, null]);
  const pauseButton = useRef<HTMLButtonElement>(null);
  const pauseIcon = useRef<HTMLSpanElement>(null);
  const playIcon = useRef<HTMLSpanElement>(null);
  const dismissButton = useRef<HTMLButtonElement>(null);
  const bellScale = useRef<HTMLSpanElement>(null);
  const bellSwing = useRef<HTMLSpanElement>(null);
  const [bell, setBell] = useState(false);

  const live = useRef({ mode, reduced, onStart, onComplete });
  useLayoutEffect(() => {
    live.current = { mode, reduced, onStart, onComplete };
  });

  const raf = useRef(0);
  const lastFrame = useRef(0);
  const committed = useRef([defaultHour, defaultMinuteRow]);
  const lastTick = useRef(0);
  const origin = useRef<[number, number]>([defaultHour, defaultMinuteRow]);

  const tick = useCallback(() => {
    const now = performance.now();
    if (live.current.reduced || now - lastTick.current < 70) return;
    lastTick.current = now;
    surface.current?.animate?.({ transform: ["scale(0.994)", "scale(1)"] }, { duration: ms(T_PRESS), easing: PRESS });
  }, []);

  const paint = useCallback((which: Which) => {
    const w = wheels[which];
    const rows = items.current[which];
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i];
      if (!el) continue;
      const look = rowLook(rowOffset(i, w.pos, w.count, w.loop));
      el.style.transform = rowTransform(look);
      el.style.opacity = look.opacity.toFixed(3);
    }
    const index = w.index;
    if (index !== committed.current[which]) {
      committed.current[which] = index;
      (which === 0 ? setHours : setMinuteRow)(index);
      tick();
    }
  }, [wheels, tick]);

  const frame = useRef((now: number) => {
    void now;
  });
  useLayoutEffect(() => {
    frame.current = (now: number) => {
      const dt = Math.min(0.034, Math.max(0, (now - lastFrame.current) / 1000));
      lastFrame.current = now;
      let moving = false;
      for (const which of [0, 1] as const) {
        const w = wheels[which];
        if (w.mode === "glide" || w.mode === "spring") {
          moving = w.frame(dt) || moving;
          paint(which);
        }
      }
      raf.current = moving ? requestAnimationFrame(t => frame.current(t)) : 0;
    };
  }, [wheels, paint]);

  const kick = useCallback(() => {
    if (raf.current) return;
    lastFrame.current = performance.now();
    raf.current = requestAnimationFrame(t => frame.current(t));
  }, []);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const restOpacity = useCallback((el: HTMLElement | null | undefined) => {
    for (const which of [0, 1] as const) {
      const i = items.current[which].indexOf(el as HTMLSpanElement);
      const w = wheels[which];
      if (i >= 0) return rowLook(rowOffset(i, w.pos, w.count, w.loop)).opacity.toFixed(3);
    }
    return "1";
  }, [wheels]);

  const releaseRows = useCallback(() => {
    for (const el of [...items.current[0], ...items.current[1], ...unitLabels.current]) {
      el?.getAnimations?.().forEach(a => a.cancel());
    }
  }, []);

  const move = useCallback((which: Which, how: (w: Wheel) => void) => {
    releaseRows();
    const w = wheels[which];
    if (!w.moving) origin.current[which] = w.index;
    how(w);
    if (live.current.reduced && w.moving && w.mode !== "drag") w.set(w.wrap(w.target));
    paint(which);
    kick();
  }, [wheels, paint, kick, releaseRows]);

  const grab = useRef<null | {
    which: Which;
    pointerId: number;
    trusted: boolean;
    x: number;
    y: number;
    raw: number;
    scale: number;
    t0: number;
    moved: boolean;
    wasMoving: boolean;
    samples: { t: number; raw: number }[];
  }>(null);

  const endDrag = (event: PointerEvent<HTMLDivElement> | null, cancelled: boolean) => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    const el = columns.current[g.which];
    if (g.trusted && el?.hasPointerCapture?.(g.pointerId)) el.releasePointerCapture(g.pointerId);
    const w = wheels[g.which];
    const now = clockNow();
    if (!cancelled && event && !g.moved && now - g.t0 < 600) {
      if (g.wasMoving) return move(g.which, x => x.release(0));
      const rect = el!.getBoundingClientRect();
      const local = (event.clientY - rect.top) / g.scale - CENTER_Y;
      w.set(w.index);
      if (Math.abs(local) <= 30) {
        swallowClicks(false);
        return start();
      }
      const rows = Math.round(Math.asin(Math.max(-1, Math.min(1, local / RADIUS))) / STEP);
      return move(g.which, x => x.step(rows));
    }
    const v = cancelled || live.current.reduced ? 0 : releaseVelocity(g.samples, now);
    move(g.which, x => x.release(v));
  };

  const whichOf = (el: HTMLElement) => (el.dataset.which === "1" ? 1 : 0) as Which;

  const onColumnPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const which = whichOf(event.currentTarget);
    if (live.current.mode !== "set" || grab.current || event.button !== 0) return;
    if (!event.isTrusted && event.target !== event.currentTarget) return;
    const el = event.currentTarget;
    releaseRows();
    const w = wheels[which];
    const wasMoving = w.moving;
    if (!wasMoving) origin.current[which] = w.index;
    const raw = w.grab();
    const scale = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight || 1 : 1;
    if (event.isTrusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
    }
    const t0 = performance.now();
    grab.current = {
      which, pointerId: event.pointerId, trusted: event.isTrusted, x: event.clientX, y: event.clientY,
      raw, scale, t0, moved: false, wasMoving, samples: [{ t: t0, raw }],
    };
  };

  const matches = (event: PointerEvent) => {
    const g = grab.current;
    return !!g && event.pointerId === g.pointerId && event.isTrusted === g.trusted;
  };

  const onColumnPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || !matches(event)) return;
    const dy = event.clientY - g.y;
    if (!g.moved && Math.hypot(event.clientX - g.x, dy) < TAP_SLOP) return;
    g.moved = true;
    const raw = g.raw - dy / g.scale / PITCH;
    wheels[g.which].drag(raw);
    paint(g.which);
    const t = performance.now();
    g.samples.push({ t, raw });
    if (g.samples.length > 12) g.samples.shift();
  };

  const onColumnPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (matches(event)) endDrag(event, false);
  };
  const onColumnPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (matches(event)) endDrag(null, true);
  };

  const onColumnKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const which = whichOf(event.currentTarget);
    if (live.current.mode !== "set") return;
    const w = wheels[which];
    const k = event.key;
    if (k === "Escape") {
      if (grab.current?.which === which) {
        const g = grab.current;
        grab.current = null;
        const el = columns.current[which];
        if (g.trusted && el?.hasPointerCapture?.(g.pointerId)) el.releasePointerCapture(g.pointerId);
        w.release(0);
      }
      if (!w.moving && w.index === origin.current[which]) return;
      event.preventDefault();
      const back = origin.current[which];
      move(which, x => x.seek(back));
      origin.current[which] = back;
      return;
    }
    if (grab.current) return;
    const steps: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 3, PageDown: -3 };
    if (k in steps) {
      event.preventDefault();
      move(which, x => x.step(steps[k]));
    } else if (k === "Home" || k === "End") {
      event.preventDefault();
      move(which, x => x.seek(k === "Home" ? 0 : x.count - 1));
    } else if (k === "Enter") {
      event.preventDefault();
      start();
    }
  };

  const endAt = useRef(0);
  const leftMs = useRef(0);
  const focusAfter = useRef<"pause" | "start" | "dismiss" | null>(null);
  const endTimers = useRef<number[]>([]);
  const endPhase = useRef<EndPhase | null>(null);
  const completed = useRef(false);

  const clearEnd = useCallback(() => {
    endTimers.current.forEach(id => window.clearTimeout(id));
    endTimers.current = [];
    endPhase.current = null;
  }, []);

  const start = () => {
    if (live.current.mode !== "set") return;
    for (const which of [0, 1] as const) {
      const w = wheels[which];
      if (w.moving) {
        w.set(w.wrap(w.settlingIndex));
        paint(which);
      }
    }
    const h = wheels[0].index;
    const m = wheels[1].index;
    committed.current = [h, m];
    const total = h * 3600 + m * minuteStep * 60;
    if (!total) return;
    setHours(h);
    setMinuteRow(m);
    setLeft(total);
    leftMs.current = total * 1000;
    endAt.current = Date.now() + total * 1000;
    completed.current = false;
    const active = document.activeElement;
    focusAfter.current = active && root.current?.contains(active) ? "pause" : null;
    setMode("running");
    setAnnounce(`Timer started, ${spoken(total)}`);
    live.current.onStart?.(total);
  };

  const backToSet = useCallback((message: string) => {
    clearEnd();
    setBell(false);
    const active = document.activeElement;
    const inside = !!active && (!!pill.current?.contains(active) || active === dismissButton.current);
    focusAfter.current = inside ? "start" : null;
    setMode("set");
    setAnnounce(message);
  }, [clearEnd]);

  const dismiss = useCallback(() => {
    if (live.current.mode === "done") backToSet("Time is up");
  }, [backToSet]);

  const togglePause = () => {
    if (live.current.mode === "running") {
      leftMs.current = Math.max(0, endAt.current - Date.now());
      setMode("paused");
      setAnnounce("Paused");
    } else if (live.current.mode === "paused") {
      endAt.current = Date.now() + leftMs.current;
      setMode("running");
      setAnnounce("Resumed");
    }
  };

  useEffect(() => {
    if (mode !== "running") return;
    const update = () => {
      const remaining = endAt.current - Date.now();
      const seconds = Math.max(0, Math.ceil(remaining / 1000));
      setLeft(seconds);
      if (remaining <= 0) {
        window.clearInterval(id);
        endPhase.current = "hold";
        setMode("done");
        setAnnounce("Time is up");
        if (!completed.current) {
          completed.current = true;
          live.current.onComplete?.();
        }
      }
    };
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [mode]);

  useEffect(() => clearEnd, [clearEnd]);

  const hold = useRef<null | { pointerId: number; trusted: boolean; x: number; y: number; timer: number }>(null);

  const swallow = useRef({ until: 0, held: false });
  const swallowClicks = (held: boolean) => {
    swallow.current = { until: clockNow() + 450, held };
  };
  const onRootPointerEnd = () => {
    if (swallow.current.held) swallowClicks(false);
  };
  const onRootClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (swallow.current.held || clockNow() < swallow.current.until) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const pressBody = (down: boolean) => {
    if (live.current.reduced) return;
    morph(body.current, { transform: down ? "scale(0.97)" : "scale(1)" }, { duration: ms(down ? T_PRESS : T_MICRO), easing: down ? PRESS : micro() });
  };

  const endHold = () => {
    if (!hold.current) return;
    window.clearTimeout(hold.current.timer);
    hold.current = null;
    pressBody(false);
  };

  const onPillPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (live.current.mode === "set" || hold.current || event.button !== 0) return;
    if (live.current.mode === "done" && endPhase.current !== "hold") return;
    if (!event.isTrusted && !event.currentTarget.contains(event.target as Node)) return;
    hold.current = {
      pointerId: event.pointerId, trusted: event.isTrusted, x: event.clientX, y: event.clientY,
      timer: window.setTimeout(() => {
        if (live.current.mode === "done" && endPhase.current !== "hold") return endHold();
        swallowClicks(true);
        endHold();
        backToSet("Timer reset");
      }, LONG_PRESS),
    };
    pressBody(true);
  };
  const holdMatches = (event: PointerEvent) =>
    !!hold.current && event.pointerId === hold.current.pointerId && event.isTrusted === hold.current.trusted;
  const onPillPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (holdMatches(event) && Math.hypot(event.clientX - hold.current!.x, event.clientY - hold.current!.y) > 8) endHold();
  };
  const onPillPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (holdMatches(event)) endHold();
  };
  const onPillKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && live.current.mode !== "set") {
      event.preventDefault();
      if (live.current.mode === "done" && endPhase.current !== "hold") dismiss();
      else backToSet("Timer reset");
    }
  };

  const shownMode = useRef<Mode>("set");
  const generation = useRef(0);

  useLayoutEffect(() => {
    const previous = shownMode.current;
    shownMode.current = mode;
    if (previous === mode) return;
    const rootEl = root.current;
    if (!rootEl) return;
    const gen = ++generation.current;
    const calm = reduced;
    const calmOut = { duration: ms(T_EXIT), easing: EXIT };
    const calmIn = { duration: ms(T_ENTER), delay: ms(T_EXIT) * 0.7, easing: ENTER };
    const [hPart, mPart, sPart] = parts.current;
    const centers = [items.current[0][wheels[0].index], items.current[1][wheels[1].index]];
    const others = [...items.current[0], ...items.current[1]].filter(el => el && !centers.includes(el));
    const fades = [...others, ...unitLabels.current];
    const width = pill.current?.offsetWidth ?? 214;
    const offsets = [hPart, mPart].map((part, i) => {
      const at = part ? boxIn(part, rootEl) : HOMES[i];
      return { x: at.x - HOMES[i].x, y: at.y - HOMES[i].y };
    });
    const toPart = (i: number) => `translate(${offsets[i].x}px, ${offsets[i].y}px) scale(${1 / FONT_RATIO})`;
    const fromPart = (i: number) => `translate(${-offsets[i].x}px, ${-offsets[i].y}px) scale(${FONT_RATIO})`;
    const D = 60;
    const ink = { duration: ms(T_TRAVEL) * 0.5, delay: D + ms(T_TRAVEL) * 0.18, easing: "ease-in-out" };

    if (previous === "set") {
      const settled = settledAnimations([hPart, mPart]);
      if (!calm) {
        morph(body.current, { transform: "scale(1)" }, { duration: ms(T_MICRO), easing: micro(), from: { transform: "scale(0.98)" } });
      }
      for (const el of fades) morph(el, { opacity: "0" }, { duration: ms(T_EXIT), easing: EXIT });
      centers.forEach((el, i) => {
        morph(el, { opacity: "0" }, calm ? { duration: ms(T_EXIT), easing: EXIT } : ink);
        if (!calm) morph(el, { transform: toPart(i) }, { duration: ms(T_TRAVEL), delay: D, easing: TRAVEL });
      });
      [hPart, mPart].forEach((el, i) => {
        if (calm) {
          morph(el, { transform: "translate(0px, 0px) scale(1)" }, { duration: 0 });
          morph(el, { opacity: "1" }, calmIn);
        } else {
          morph(el, { transform: "translate(0px, 0px) scale(1)" }, {
            duration: ms(T_TRAVEL), delay: D, easing: TRAVEL, from: settled ? { transform: fromPart(i) } : undefined,
          });
          morph(el, { opacity: "1" }, { ...ink, from: settled ? { opacity: "0" } : undefined });
        }
      });
      for (const fill of [whiteFill.current, blackFill.current]) {
        if (calm) morph(fill === blackFill.current ? fill : null, { clipPath: runClip(width) }, { duration: 0 });
        else morph(fill, { clipPath: runClip(width) }, { duration: ms(T_TRAVEL), delay: D, easing: TRAVEL });
      }
      morph(blackWrap.current, { opacity: "1" }, calm ? calmIn : ink);
      morph(whiteWrap.current, { opacity: "0" }, calm ? calmIn : { duration: ms(T_EXIT), delay: ink.delay + ink.duration });
      morph(digits.current, { opacity: "1" }, { duration: 0 });
      for (const el of colons.current) morph(el, { opacity: "1" }, calm ? calmIn : { duration: ms(T_ENTER), delay: D + 150, easing: ENTER });
      if (calm) morph(sPart, { opacity: "1", transform: "translate(0px, 0px)" }, calmIn);
      else {
        morph(sPart, { opacity: "1", transform: "translate(0px, 0px)" }, {
          duration: ms(T_ENTER), delay: D + 200, easing: ENTER, from: settled ? { opacity: "0", transform: "translate(0px, 16px)" } : undefined,
        });
      }
      const pauseFrom = settled ? { transform: "scale(0.4)", opacity: "0" } : undefined;
      if (calm) morph(pauseButton.current, { opacity: "1", transform: "scale(1)" }, calmIn);
      else {
        morph(pauseButton.current, { transform: "scale(1)" }, { duration: ms(T_MICRO), delay: D + 240, easing: micro(), from: pauseFrom && { transform: pauseFrom.transform } });
        morph(pauseButton.current, { opacity: "1" }, { duration: ms(T_ENTER), delay: D + 240, easing: ENTER, from: pauseFrom && { opacity: pauseFrom.opacity } });
      }
      morph(pauseIcon.current, { opacity: "1", transform: "scale(1)" }, { duration: 0 });
      morph(playIcon.current, { opacity: "0", transform: "scale(0.6)" }, { duration: 0 });
      if (focusAfter.current === "pause") pauseButton.current?.focus({ preventScroll: true });
      focusAfter.current = null;
      return;
    }

    if (mode === "done") {
      const later = (delay: number, run: () => void) => {
        endTimers.current.push(window.setTimeout(() => {
          if (generation.current === gen) run();
        }, delay));
      };
      const out = { duration: ms(T_EXIT), easing: EXIT };
      const ringAt = END_HOLD + ms(T_TRAVEL);
      later(END_HOLD, () => {
        endPhase.current = "shrink";
        for (const el of [...parts.current, ...colons.current]) morph(el, { opacity: "0" }, out);
        if (calm) {
          morph(pauseButton.current, { opacity: "0" }, out);
          morph(blackWrap.current, { opacity: "0" }, out);
          return;
        }
        morph(digits.current, { transform: `translate(${END_NUDGE}px, 0px)` }, out);
        morph(pauseButton.current, { opacity: "0", transform: `translate(${-END_NUDGE}px, 0px) scale(1)` }, out);
        for (const fill of [whiteFill.current, blackFill.current]) {
          morph(fill, { clipPath: runClip(END_CIRCLE) }, { duration: ms(T_TRAVEL), easing: TRAVEL });
        }
      });
      later(ringAt, () => {
        endPhase.current = "ring";
        const active = document.activeElement;
        if (active && pill.current?.contains(active)) focusAfter.current = "dismiss";
        setBell(true);
        const enter = { duration: ms(T_ENTER), easing: ENTER };
        if (calm) {
          for (const fill of [whiteFill.current, blackFill.current]) morph(fill, { clipPath: runClip(END_CIRCLE) }, { duration: 0 });
          morph(blackWrap.current, { opacity: "1" }, enter);
          morph(bellScale.current, { opacity: "1", transform: "scale(1)" }, enter);
          return;
        }
        morph(bellScale.current, { opacity: "1" }, { ...enter, from: { opacity: "0" } });
        morph(bellScale.current, { transform: "scale(1)" }, { duration: ms(T_MICRO), easing: micro(), from: { transform: "scale(0.6)" } });
        const swing = bellSwing.current;
        if (swing && typeof swing.animate === "function") {
          swing.getAnimations().forEach(a => a.cancel());
          swing.animate(
            { transform: [0, 14, -14, 8, -8, 0].map(deg => `rotate(${deg}deg)`) },
            { duration: BELL_SWING, delay: ms(T_ENTER), easing: "ease-in-out" },
          );
        }
      });
      later(ringAt + BELL_STAY, () => backToSet("Time is up"));
      return;
    }

    if (mode === "set") {
      morph(pauseButton.current, calm ? { opacity: "0" } : { opacity: "0", transform: "scale(0.6)" }, { duration: ms(T_EXIT), easing: EXIT });
      for (const el of [...colons.current, sPart]) morph(el, { opacity: "0" }, { duration: ms(T_EXIT), easing: EXIT });
      morph(digits.current, { opacity: "1" }, { duration: ms(T_EXIT), easing: EXIT });
      morph(bellScale.current, { opacity: "0" }, { duration: ms(T_EXIT), easing: EXIT });
      morph(digits.current, { transform: "translate(0px, 0px)" }, { duration: ms(T_EXIT), easing: EXIT });
      const travel = { duration: ms(T_TRAVEL), delay: calm ? 0 : D, easing: calm ? EXIT : TRAVEL };
      [hPart, mPart].forEach((el, i) => {
        if (calm) morph(el, { opacity: "0" }, { duration: ms(T_EXIT), easing: EXIT });
        else {
          morph(el, { transform: fromPart(i) }, travel);
          morph(el, { opacity: "0" }, ink);
        }
      });
      const rest = rowTransform(rowLook(0));
      const anims: (Animation | undefined)[] = [];
      centers.forEach(el => {
        if (calm) morph(el, { transform: rest }, { duration: 0 });
        else anims.push(morph(el, { transform: rest }, travel));
        anims.push(morph(el, { opacity: "1" }, calm ? calmIn : ink));
      });
      for (const fill of [whiteFill.current, blackFill.current]) {
        if (calm) morph(fill === whiteFill.current ? fill : null, { clipPath: REST_CLIP }, { duration: 0 });
        else morph(fill, { clipPath: REST_CLIP }, travel);
      }
      morph(whiteWrap.current, { opacity: "1" }, calm ? calmIn : { duration: ms(T_PRESS), delay: D });
      morph(blackWrap.current, { opacity: "0" }, calm ? calmOut : ink);
      for (const el of fades) {
        anims.push(morph(el, { opacity: restOpacity(el) }, calm ? calmIn : { duration: ms(T_ENTER), delay: D + ms(T_TRAVEL) * 0.55, easing: ENTER }));
      }
      Promise.all(anims.map(a => a?.finished)).then(() => {
        if (generation.current === gen) releaseRows();
      }, () => {});
      if (focusAfter.current === "start") startButton.current?.focus({ preventScroll: true });
      focusAfter.current = null;
      return;
    }

    const paused = mode === "paused";
    morph(digits.current, { opacity: paused ? "0.42" : "1" }, { duration: ms(paused ? T_ENTER : T_EXIT), easing: paused ? ENTER : EXIT });
    const [incoming, outgoing] = paused ? [playIcon.current, pauseIcon.current] : [pauseIcon.current, playIcon.current];
    morph(outgoing, calm ? { opacity: "0" } : { opacity: "0", transform: "scale(0.6)" }, { duration: ms(T_EXIT), easing: EXIT });
    if (calm) morph(incoming, { opacity: "1", transform: "scale(1)" }, { duration: ms(T_ENTER), easing: ENTER });
    else {
      morph(incoming, { opacity: "1" }, { duration: ms(T_ENTER), easing: ENTER });
      morph(incoming, { transform: "scale(1)" }, { duration: ms(T_MICRO), easing: micro() });
    }
  }, [mode, reduced, wheels, restOpacity, releaseRows, backToSet]);

  useLayoutEffect(() => {
    if (!bell || focusAfter.current !== "dismiss") return;
    focusAfter.current = null;
    dismissButton.current?.focus({ preventScroll: true });
  }, [bell]);

  useImperativeHandle(ref, () => ({
    reset() {
      const g = grab.current;
      if (g) {
        grab.current = null;
        const el = columns.current[g.which];
        if (g.trusted && el?.hasPointerCapture?.(g.pointerId)) el.releasePointerCapture(g.pointerId);
        wheels[g.which].release(0);
      }
      endHold();
      if (live.current.mode === "set") {
        move(0, w => w.seek(defaultHour));
        move(1, w => w.seek(defaultMinuteRow));
        return;
      }
      wheels[0].set(defaultHour);
      wheels[1].set(defaultMinuteRow);
      paint(0);
      paint(1);
      backToSet("");
    },
    setRemaining(seconds) {
      const s = Math.max(0, Math.round(seconds));
      if (live.current.mode === "running") endAt.current = Date.now() + s * 1000;
      else if (live.current.mode === "paused") leftMs.current = s * 1000;
      else return;
      setLeft(s);
    },
  }));

  const setting = mode === "set";
  const units = ["hr", "min"] as const;
  const names = ["Hours", "Minutes"] as const;
  const values = [hours, minuteRow * minuteStep];

  return (
    <div
      ref={root}
      role="group"
      aria-label={label}
      data-wheel-timer=""
      data-mode={mode}
      onClickCapture={onRootClickCapture}
      onPointerUpCapture={onRootPointerEnd}
      onPointerCancelCapture={onRootPointerEnd}
      className={cn("relative h-[260px] w-[300px] shrink-0 font-sans select-none", className)}
    >
      <div ref={body} className="absolute inset-0">
        <div ref={surface} aria-hidden="true" className="pointer-events-none absolute top-[94px] h-[72px]" style={{ left: -OVERHANG, right: -OVERHANG }}>
          <div ref={whiteWrap} className="absolute inset-0" style={{ filter: REST_SHADOW }}>
            <div ref={whiteFill} className="absolute inset-0 bg-dl-canvas" style={{ clipPath: REST_CLIP }} />
          </div>
          <div ref={blackWrap} className="absolute inset-0" style={{ filter: RUN_SHADOW, opacity: 0 }}>
            <div ref={blackFill} className="absolute inset-0 bg-dl-inverse" style={{ clipPath: REST_CLIP }} />
          </div>
        </div>

        <div inert={!setting} className={cn("absolute inset-0", !setting && "pointer-events-none")}>
          <button
            ref={startButton}
            type="button"
            aria-label={`Start timer, ${spoken(preset)}`}
            aria-disabled={preset === 0 || undefined}
            onClick={() => start()}
            className="dl-focus-ring absolute top-[100px] left-0 h-[60px] w-[300px] cursor-pointer rounded-[30px]"
          />
          {([0, 1] as const).map(which => (
            <div
              key={which}
              ref={el => {
                columns.current[which] = el;
              }}
              role="spinbutton"
              tabIndex={0}
              aria-label={names[which]}
              aria-valuemin={0}
              aria-valuemax={which === 0 ? maxHours : (minuteRows - 1) * minuteStep}
              aria-valuenow={values[which]}
              aria-valuetext={plural(values[which], which === 0 ? "hour" : "minute")}
              data-which={which}
              onPointerDown={onColumnPointerDown}
              onPointerMove={onColumnPointerMove}
              onPointerUp={onColumnPointerUp}
              onPointerCancel={onColumnPointerCancel}
              onLostPointerCapture={onColumnPointerCancel}
              onKeyDown={onColumnKeyDown}
              className="group absolute top-0 h-[260px] w-[90px] cursor-grab touch-none outline-none active:cursor-grabbing"
              style={{ left: COLUMN_LEFT[which] }}
            >
              <span aria-hidden="true" className="pointer-events-none absolute inset-x-[14px] top-[103px] h-[54px] rounded-full group-focus-visible:shadow-[var(--dl-focus-ring)]" />
              {labels[which].map((text, i) => (
                <span
                  key={i}
                  ref={el => {
                    if (el) items.current[which][i] = el;
                  }}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-[130px] flex h-0 items-center justify-center text-[36px] leading-none font-semibold tracking-[-1px] text-dl-ink-primary tabular-nums"
                  style={firstLooks[which][i]}
                >
                  {text}
                </span>
              ))}
            </div>
          ))}
          {units.map((unit, which) => (
            <span
              key={unit}
              ref={el => {
                unitLabels.current[which] = el;
              }}
              aria-hidden="true"
              className="pointer-events-none absolute top-[121px] text-[16px] leading-[20px] font-medium text-dl-ink-muted"
              style={{ left: which === 0 ? 94 : 236 }}
            >
              {unit}
            </span>
          ))}
        </div>

        <div inert={setting} className="pointer-events-none absolute inset-x-0 top-[94px] flex h-[72px] justify-center">
          <div
            ref={pill}
            role="timer"
            aria-label={`${spoken(mode === "set" ? preset : left, true)} left`}
            onPointerDown={onPillPointerDown}
            onPointerMove={onPillPointerMove}
            onPointerUp={onPillPointerEnd}
            onPointerCancel={onPillPointerEnd}
            onPointerLeave={onPillPointerEnd}
            onKeyDown={onPillKeyDown}
            onContextMenu={event => event.preventDefault()}
            className={cn("flex h-full items-center gap-[18px] pr-[12px] pl-[28px] [-webkit-touch-callout:none]", !setting && "pointer-events-auto")}
          >
            <span ref={digits} aria-hidden="true" className="flex items-center text-[34px] leading-none font-semibold tracking-[-1.2px] text-dl-ink-inverse tabular-nums">
              <span ref={el => { parts.current[0] = el; }} className="inline-flex" style={{ opacity: 0 }}>
                <RollText text={shown.h} reduced={reduced} />
              </span>
              <span ref={el => { colons.current[0] = el; }} style={{ opacity: 0 }}>:</span>
              <span ref={el => { parts.current[1] = el; }} className="inline-flex" style={{ opacity: 0 }}>
                <RollText text={shown.m} reduced={reduced} />
              </span>
              <span ref={el => { colons.current[1] = el; }} style={{ opacity: 0 }}>:</span>
              <span ref={el => { parts.current[2] = el; }} className="inline-flex" style={{ opacity: 0 }}>
                <RollText text={shown.s} reduced={reduced} />
              </span>
            </span>
            <button
              ref={pauseButton}
              type="button"
              aria-label={mode === "paused" ? "Resume timer" : "Pause timer"}
              onClick={togglePause}
              inert={bell}
              className="dl-focus-ring-offset grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-dl-canvas text-dl-ink-primary"
              style={{ opacity: 0 }}
            >
              <span ref={pauseIcon} className="[grid-area:1/1]">
                <PauseIcon />
              </span>
              <span ref={playIcon} className="[grid-area:1/1]" style={{ opacity: 0 }}>
                <PlayIcon />
              </span>
            </button>
          </div>
          <button
            ref={dismissButton}
            type="button"
            aria-label="Dismiss"
            inert={!bell}
            onClick={dismiss}
            onKeyDown={event => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              dismiss();
            }}
            className={cn(
              "dl-focus-ring-offset absolute top-0 grid size-[72px] cursor-pointer place-items-center rounded-full text-dl-ink-inverse",
              bell ? "pointer-events-auto" : "pointer-events-none",
            )}
            style={{ left: (300 - END_CIRCLE) / 2 }}
          >
            <span ref={bellScale} className="grid place-items-center" style={{ opacity: 0 }}>
              <span ref={bellSwing} className="grid place-items-center" style={{ transformOrigin: "50% 8%" }}>
                <Bell size={26} strokeWidth={2} aria-hidden="true" />
              </span>
            </span>
          </button>
        </div>
      </div>
      <span role="status" className="sr-only">
        {announce}
      </span>
    </div>
  );
}
