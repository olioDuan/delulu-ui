"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import {
  useEffect, useId, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface PatchFitProps {
  /** The code line above the change. */
  above?: string;
  /** The two lines the change replaces. */
  before?: [string, string];
  /** The line that replaces them. */
  after?: string;
  /** The code line below the change. */
  below?: string;
  /** Start with the change already in. */
  defaultApplied?: boolean;
  onAppliedChange?: (applied: boolean) => void;
  className?: string;
}

export const RESET_EVENT = "patch-fit:reset";

const CHAR = 9;
const SLOT_X = 20;
const SLOT_Y = 88;
const OLD_H = 68;
const NEW_H = 40;
const PIECE_H = 44;
const PIECE_Y = 100;
const SEATED_Y = 106;
const PARK_GAP = 42;
const RADIUS = 10;
const TAB = 8;
const NOTCH = 9;
const PUSH_RUN = 84;
const OUT_DX = -24;
const OUT_DY = 116;
const RISE = 112;
const HEIGHT = 280;

const COMMIT = 0.45;
const DRAG_SLOP = 4;
const MAGNET = 22;

const EASE_ARRIVE = [0.35, 0, 0.65, 0.7] as const;
const EASE_DEPART = [0.35, 0.25, 0.4, 1] as const;
const EASE_RETREAT = [0.4, 0, 0.4, 1] as const;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};
const n = (v: number) => Math.round(v * 100) / 100;

export function notchPath(w: number, h: number, notch: number, out = 0) {
  const r = RADIUS + out;
  const left = -out, top = -out, right = w + out, bottom = h + out, cy = h / 2;
  const nr = Math.max(0, notch - out);
  const dy = Math.sqrt(Math.max(0, nr * nr - out * out));
  const bite = nr > out ? `V${n(cy - dy)}A${n(nr)} ${n(nr)} 0 ${out ? 1 : 0} 0 ${n(right)} ${n(cy + dy)}` : "";
  return `M${left + r} ${top}H${n(right - r)}A${r} ${r} 0 0 1 ${n(right)} ${top + r}${bite}V${n(bottom - r)}A${r} ${r} 0 0 1 ${n(right - r)} ${n(bottom)}H${left + r}A${r} ${r} 0 0 1 ${left} ${n(bottom - r)}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`;
}

export function tabPath(w: number, h: number, tab: number, out = 0) {
  const r = RADIUS + out;
  const left = -out, top = -out, right = w + out, bottom = h + out, cy = h / 2;
  const tr = tab + out;
  const dy = Math.sqrt(Math.max(0, tr * tr - out * out));
  const bump = tab > 0.05 ? `V${n(cy + dy)}A${n(tr)} ${n(tr)} 0 0 1 ${left} ${n(cy - dy)}` : "";
  return `M${left + r} ${top}H${n(right - r)}A${r} ${r} 0 0 1 ${n(right)} ${top + r}V${n(bottom - r)}A${r} ${r} 0 0 1 ${n(right - r)} ${n(bottom)}H${left + r}A${r} ${r} 0 0 1 ${left} ${n(bottom - r)}${bump}V${top + r}A${r} ${r} 0 0 1 ${left + r} ${top}Z`;
}

function magnet(push: number, travel: number) {
  const contact = PARK_GAP / travel;
  const reach = MAGNET / travel;
  const d = push - contact;
  return Math.abs(d) >= reach ? push : contact + Math.sign(d) * reach * (Math.abs(d) / reach) ** 1.7;
}

type Target = 0 | 1;
type Kind = "piece" | "old";
type Grab = {
  kind: Kind;
  id: number;
  trusted: boolean;
  x0: number;
  s0: number;
  scale: number;
  moved: boolean;
  wasMoving: boolean;
  samples: { at: number; s: number }[];
  off: () => void;
};

export function PatchFit({
  above = "const total = items",
  before = [".map(price)", ".reduce(sum)"],
  after = ".sumBy(price)",
  below = "return total",
  defaultApplied = false,
  onAppliedChange,
  className,
}: PatchFitProps) {
  const reduced = useReducedMotion();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");

  const width = Math.max(152, CHAR * Math.max(after.length, ...before.map(line => line.length)) + 35);
  const travel = width + PARK_GAP;
  const parkX = SLOT_X + travel;
  const contactX = SLOT_X + width;
  const oldRun = travel - OUT_DX;

  const [applied, setApplied] = useState(defaultApplied);
  const [held, setHeld] = useState<Kind | null>(null);
  const [said, setSaid] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const pieceRef = useRef<HTMLButtonElement>(null);
  const oldRef = useRef<HTMLButtonElement>(null);
  const target = useRef<Target>(defaultApplied ? 1 : 0);
  const running = useRef<AnimationPlaybackControls[]>([]);
  const token = useRef(0);
  const moving = useRef(false);
  const grab = useRef<Grab | null>(null);
  const dragged = useRef(false);

  const push = useMotionValue(defaultApplied ? 1 : 0);
  const settle = useMotionValue(defaultApplied ? 1 : 0);
  const knock = useMotionValue(0);
  const liftPiece = useMotionValue(0);
  const liftOld = useMotionValue(0);
  const fade = useMotionValue(1);

  const position = () => (settle.get() > 0 ? 1 + settle.get() : push.get());

  const pieceLeft = (p: number) => parkX - travel * p;
  const closing = (w: number) => smooth(w / 0.7);
  const pieceX = useTransform(() => pieceLeft(push.get()) + knock.get() - TAB);
  const pieceY = useTransform(() => lerp(PIECE_Y, SEATED_Y, closing(settle.get())));
  const pieceH = useTransform(() => lerp(PIECE_H, NEW_H, closing(settle.get())));
  const tab = useTransform(() => TAB * (1 - smooth(settle.get() / 0.45)));
  const pieceD = useTransform(() => tabPath(width, pieceH.get(), tab.get()));
  const pieceRing = useTransform(() => tabPath(width, pieceH.get(), tab.get(), 3));
  const white = useTransform(() => smooth((settle.get() - 0.1) / 0.6));
  const inkText = useTransform(() => clamp((white.get() - 0.46) / 0.08));
  const paperText = useTransform(() => 1 - inkText.get());
  const labelY = useTransform(() => (pieceH.get() - 20) / 2);
  const pieceShadow = useTransform(() => ((0.14 + 0.08 * liftPiece.get()) / 0.22) * (1 - smooth(settle.get() / 0.6)));

  const out = () => clamp((contactX - pieceLeft(push.get())) / PUSH_RUN);
  const oldX = useTransform(() => {
    const w = settle.get();
    const q = out();
    return w > 0 ? SLOT_X + OUT_DX + oldRun * w : SLOT_X + OUT_DX * q;
  });
  const oldY = useTransform(() => {
    const w = settle.get();
    const q = out();
    return w > 0 ? SLOT_Y + OUT_DY - RISE * clamp(w) ** 2.4 : SLOT_Y + OUT_DY * q * (1.5 - 0.5 * q);
  });
  const oldShadow = useTransform(() =>
    Math.max(clamp(out() * 3) * (0.14 / 0.22) * (1 - smooth((settle.get() - 0.65) / 0.35)), 0.8 * liftOld.get()));
  const gray = useTransform(() => smooth((settle.get() - 0.35) / 0.5));
  const dim = useTransform(() => clamp(out() * 2.5));
  const inkLines = useTransform(() => 1 - dim.get());
  const mutedLines = useTransform(() => dim.get() * (1 - gray.get()));

  const slotY = useTransform(() => lerp(SLOT_Y, SEATED_Y, closing(settle.get())));
  const slotD = useTransform(() => {
    const e = closing(settle.get());
    return notchPath(width, lerp(OLD_H, NEW_H, e), NOTCH * (1 - e));
  });
  const slotOpacity = useTransform(() => clamp(out() * 12) * (1 - smooth((settle.get() - 0.4) / 0.5)));
  const aboveY = useTransform(() => 60 + 18 * clamp(settle.get()));
  const belowY = useTransform(() => 164 - 10 * clamp(settle.get()));

  const halt = () => {
    token.current += 1;
    running.current.forEach(control => control.stop());
    running.current = [];
    moving.current = false;
    knock.set(0);
    fade.set(1);
  };

  const tween = (value: MotionValue<number>, to: number, seconds: number, ease: readonly [number, number, number, number], done?: () => void) => {
    const mine = token.current;
    running.current.push(animate(value, to, {
      duration: seconds,
      ease,
      onComplete: () => { if (mine === token.current) done?.(); },
    }));
  };

  const spring = (value: MotionValue<number>, to: number, velocity: number, stiffness: number, damping: number, done?: () => void) => {
    const mine = token.current;
    running.current.push(animate(value, to, {
      type: "spring", stiffness, damping, velocity, restDelta: 0.001, restSpeed: 0.01,
      onComplete: () => { if (mine === token.current) done?.(); },
    }));
  };

  const rest = () => { moving.current = false; };

  const slam = (value: MotionValue<number>, wall: number, velocity: number, done: () => void) => {
    const mine = token.current;
    const sign = wall > value.get() ? 1 : -1;
    let caught = false;
    const arrive = () => {
      if (caught || mine !== token.current) return;
      caught = true;
      flight.stop();
      value.set(wall);
      done();
    };
    const flight = animate(value.get(), wall + sign * 0.06, {
      type: "spring", stiffness: 380, damping: 38, velocity: clamp(velocity, -9, 9), restDelta: 0.001, restSpeed: 0.01,
      onUpdate: next => {
        if (caught || mine !== token.current) return;
        if ((next - wall) * sign >= 0) arrive();
        else value.set(next);
      },
      onComplete: arrive,
    });
    running.current.push(flight);
  };

  const seat = (over = 0) => {
    push.set(1);
    const mine = token.current;
    running.current.push(animate(knock, [-over, -3, 0], { duration: 0.16, times: [0, 0.4, 1], ease: "easeOut" }));
    running.current.push(animate(0, 1, {
      duration: 0.05,
      onComplete: () => { if (mine === token.current) tween(settle, 1, 0.44, EASE_TRAVEL, rest); },
    }));
  };

  const fly = (to: Target, velocity?: number) => {
    halt();
    moving.current = true;
    const thrown = velocity !== undefined;
    if (reduced) {
      tween(fade, 0, 0.1, EASE_EXIT, () => {
        push.set(to);
        settle.set(to);
        tween(fade, 1, T_EXIT, EASE_ENTER, rest);
      });
      return;
    }
    const w = settle.get();
    const p = push.get();
    if (to === 1) {
      if (w > 0) {
        push.set(1);
        if (thrown) spring(settle, 1, clamp(velocity, -6, 6), 340, 29, rest);
        else tween(settle, 1, 0.44 * Math.max(0.35, Math.sqrt(clamp(1 - w))), EASE_TRAVEL, rest);
      } else if (p >= 1) {
        seat((p - 1) * travel);
      } else if (thrown) {
        slam(push, 1, velocity, () => seat());
      } else {
        tween(push, 1, 0.52 * Math.max(0.4, Math.sqrt(1 - p)), EASE_ARRIVE, () => seat());
      }
      return;
    }
    const retreat = () => {
      const from = push.get();
      if (thrown) spring(push, 0, clamp(velocity, -6, 6), 340, 29, rest);
      else tween(push, 0, 0.54 * Math.max(0.4, Math.sqrt(Math.abs(from))), w > 0 ? EASE_DEPART : EASE_RETREAT, rest);
    };
    if (w > 0) {
      push.set(1);
      if (thrown) slam(settle, 0, velocity, retreat);
      else tween(settle, 0, 0.4 * Math.max(0.35, Math.sqrt(clamp(w))), EASE_ARRIVE, () => {
        settle.set(0);
        retreat();
      });
    } else retreat();
  };

  const go = (to: Target, velocity?: number, trusted = false) => {
    const changed = to !== target.current;
    target.current = to;
    setApplied(to === 1);
    if (changed) {
      setSaid(to === 1 ? `Replaced ${before.join(" ")} with ${after}` : `Restored ${before.join(" ")}`);
      onAppliedChange?.(to === 1);
      const [from, next] = to === 1 ? [pieceRef.current, oldRef.current] : [oldRef.current, pieceRef.current];
      if (trusted && from && document.activeElement === from) next?.focus({ preventScroll: true });
    }
    fly(to, velocity);
  };

  const drive = (drag: Grab, raw: number) => {
    let p: number;
    let w = 0;
    if (drag.kind === "piece" && drag.s0 <= 1) {
      p = raw > 1 ? 1 + (raw - 1) * 0.12 : raw < 0 ? raw * 0.2 : magnet(raw, travel);
    } else if (raw > 1) {
      p = 1;
      w = raw > 2 ? 1 + (raw - 2) * 0.12 : raw - 1;
    } else {
      p = raw < 0 ? raw * 0.2 : raw;
    }
    push.set(p);
    settle.set(w);
  };

  const release = (cancelled: boolean) => {
    const drag = grab.current;
    if (!drag) return;
    grab.current = null;
    drag.off();
    setHeld(null);
    animate(drag.kind === "piece" ? liftPiece : liftOld, 0, { duration: T_EXIT, ease: EASE_EXIT });
    if (drag.moved || cancelled) dragged.current = true;
    if (!drag.moved) {
      if (drag.wasMoving) go(target.current, undefined, drag.trusted);
      return;
    }
    if (cancelled) return go(target.current, 0, drag.trusted);
    const now = performance.now();
    const recent = drag.samples.filter(sample => now - sample.at < 90);
    const first = recent[0], last = recent[recent.length - 1];
    const velocity = first && last && last.at > first.at ? ((last.s - first.s) / (last.at - first.at)) * 1000 : 0;
    const thrown = position() + velocity * 0.1;
    const to: Target = drag.kind === "piece" ? (thrown >= COMMIT ? 1 : 0) : thrown <= 2 - COMMIT ? 0 : 1;
    go(to, velocity, drag.trusted);
  };

  const down = (kind: Kind, event: ReactPointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    if (grab.current || event.button !== 0) return;
    const s = position();
    if (kind === "piece" ? s >= 2 : s <= 0) return;
    const element = event.currentTarget;
    const trusted = event.nativeEvent.isTrusted;
    const pointerId = event.pointerId;
    const wasMoving = moving.current;
    halt();
    if (trusted) element.setPointerCapture?.(pointerId);
    const host = root.current!;
    const ours = (e: PointerEvent) =>
      e.pointerId === pointerId && e.isTrusted === trusted && (trusted || host.contains(e.target as Node));
    const move = (e: PointerEvent) => {
      const drag = grab.current;
      if (!drag || !ours(e)) return;
      if (trusted && e.buttons === 0) return release(false);
      const dx = (e.clientX - drag.x0) / drag.scale;
      if (!drag.moved && Math.abs(dx) < DRAG_SLOP) return;
      drag.moved = true;
      const raw = drag.kind === "piece" ? drag.s0 - dx / travel : drag.s0 + dx / oldRun;
      drive(drag, raw);
      drag.samples.push({ at: performance.now(), s: raw });
      if (drag.samples.length > 12) drag.samples.shift();
    };
    const up = (e: PointerEvent) => { if (ours(e)) release(false); };
    const cancel = (e: PointerEvent) => { if (ours(e)) release(true); };
    const lost = (e: PointerEvent) => { if (ours(e)) release(false); };
    const blur = () => release(true);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      release(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", blur);
    element.addEventListener("lostpointercapture", lost);
    if (trusted) window.addEventListener("keydown", key, true);
    grab.current = {
      kind, id: pointerId, trusted, x0: event.clientX, s0: s, moved: false, wasMoving, samples: [],
      scale: host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth || 1 : 1,
      off: () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("blur", blur);
        window.removeEventListener("keydown", key, true);
        element.removeEventListener("lostpointercapture", lost);
      },
    };
    setHeld(kind);
    animate(kind === "piece" ? liftPiece : liftOld, 1, { duration: T_PRESS, ease: EASE_PRESS });
  };

  const heading = (to: Target) => to === target.current && (moving.current || position() === 2 * to);

  const click = (to: Target, event: ReactMouseEvent) => {
    if (dragged.current && event.detail !== 0) return;
    if (heading(to)) return;
    go(to, undefined, event.nativeEvent.isTrusted);
  };

  const keys = (event: ReactKeyboardEvent) => {
    const to = event.key === "ArrowLeft" ? 1 : event.key === "ArrowRight" || event.key === "Escape" ? 0 : null;
    if (to === null || grab.current) return;
    event.preventDefault();
    if (event.key === "Escape") event.stopPropagation();
    if (heading(to)) return;
    go(to, undefined, event.nativeEvent.isTrusted);
  };

  const reset = useRef<() => void>(() => {});
  useEffect(() => {
    reset.current = () => {
      const home: Target = defaultApplied ? 1 : 0;
      grab.current?.off();
      grab.current = null;
      setHeld(null);
      liftPiece.set(0);
      liftOld.set(0);
      setSaid("");
      if (target.current !== home || position() !== 2 * home) {
        target.current = home;
        setApplied(home === 1);
        fly(home);
      }
    };
  });
  useEffect(() => {
    const host = root.current!;
    const listen = () => reset.current();
    host.addEventListener(RESET_EVENT, listen);
    return () => {
      host.removeEventListener(RESET_EVENT, listen);
      grab.current?.off();
      grab.current = null;
      token.current += 1;
      running.current.forEach(control => control.stop());
    };
  }, []);

  const shadow = `patch-fit-shadow-${id}`;
  const line = "absolute top-0 left-0 whitespace-pre font-mono text-[15px] leading-5 tracking-normal";
  const button =
    "group absolute top-0 left-0 block touch-pan-y appearance-none border-0 bg-transparent p-0 text-left outline-none [-webkit-tap-highlight-color:transparent]";
  const svg = "pointer-events-none absolute top-0 overflow-visible";

  return (
    <motion.div
      ref={root}
      data-patch-fit=""
      data-applied={applied}
      onKeyDown={keys}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: SLOT_X * 2 + travel + width, height: HEIGHT, opacity: fade }}
    >
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <filter id={shadow} filterUnits="userSpaceOnUse" x={-60} y={-60} width={width + 130} height={200} colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceAlpha" stdDeviation="13" />
          <feOffset dy="12" result="blur" />
          <feFlood floodColor="#000" floodOpacity="0.22" />
          <feComposite in2="blur" operator="in" />
        </filter>
      </svg>

      <motion.svg aria-hidden="true" width={width} height={OLD_H} className={cn(svg, "left-0")} style={{ x: SLOT_X, y: slotY, opacity: slotOpacity }}>
        <motion.path data-slot="" d={slotD} className="fill-dl-hairline" />
      </motion.svg>
      <motion.code className={cn(line, "text-dl-ink-primary")} style={{ x: SLOT_X, y: aboveY }}>{above}</motion.code>
      <motion.code className={cn(line, "text-dl-ink-primary")} style={{ x: SLOT_X, y: belowY }}>{below}</motion.code>

      <motion.button
        ref={oldRef}
        type="button"
        data-part="old"
        aria-label={applied ? `Put back ${before.join(" ")}` : before.join(" ")}
        aria-disabled={!applied}
        tabIndex={applied ? 0 : -1}
        onPointerDown={event => down("old", event)}
        onClick={event => click(0, event)}
        className={cn(button, applied ? (held === "old" ? "cursor-grabbing" : "cursor-grab") : "cursor-default")}
        style={{ x: oldX, y: oldY, width, height: OLD_H }}
      >
        <svg aria-hidden="true" width={width} height={OLD_H} className={cn(svg, "left-0")}>
          <motion.path d={notchPath(width, OLD_H, NOTCH)} filter={`url(#${shadow})`} style={{ opacity: oldShadow }} />
          <path d={notchPath(width, OLD_H, NOTCH)} className="fill-dl-canvas" />
          <motion.path d={notchPath(width, OLD_H, NOTCH)} className="fill-dl-hairline" style={{ opacity: gray }} />
          <path
            d={notchPath(width, OLD_H, NOTCH)}
            className={cn(
              "fill-dl-ink-primary opacity-0 transition-opacity duration-150",
              applied && (held === "old" ? "opacity-[0.05]" : "group-hover:opacity-[0.05]"),
            )}
          />
          <path
            d={notchPath(width, OLD_H, NOTCH, 3)}
            fill="none"
            strokeWidth="2"
            className={cn("stroke-dl-ink-primary opacity-0", applied && "group-focus-visible:opacity-100")}
          />
        </svg>
        {before.map((text, i) => (
          <span key={i} aria-hidden="true" className="absolute left-[18px] block h-5" style={{ top: 8 + 32 * i }}>
            <motion.code className={cn(line, "text-dl-ink-primary")} style={{ opacity: inkLines }}>{text}</motion.code>
            <motion.code className={cn(line, "text-dl-ink-muted")} style={{ opacity: mutedLines }}>{text}</motion.code>
            <motion.code className={cn(line, "text-dl-ink-faint")} style={{ opacity: gray }}>{text}</motion.code>
          </span>
        ))}
      </motion.button>

      <motion.button
        ref={pieceRef}
        type="button"
        data-part="piece"
        aria-label={applied ? after : `Push in ${after}`}
        aria-disabled={applied}
        tabIndex={applied ? -1 : 0}
        onPointerDown={event => down("piece", event)}
        onClick={event => click(1, event)}
        className={cn(button, applied ? "cursor-default" : held === "piece" ? "cursor-grabbing" : "cursor-grab")}
        style={{ x: pieceX, y: pieceY, width: width + TAB, height: PIECE_H }}
      >
        <svg aria-hidden="true" width={width} height={PIECE_H} className={cn(svg, "left-2")}>
          <motion.path d={pieceD} filter={`url(#${shadow})`} style={{ opacity: pieceShadow }} />
          <motion.path data-piece="" d={pieceD} className="fill-dl-ink-primary" />
          <motion.path d={pieceD} className="fill-dl-canvas" style={{ opacity: white }} />
          <motion.path
            d={pieceRing}
            fill="none"
            strokeWidth="2"
            className={cn("stroke-dl-ink-primary opacity-0", !applied && "group-focus-visible:opacity-100")}
          />
        </svg>
        <motion.span aria-hidden="true" className="absolute top-0 left-[26px] block h-5" style={{ y: labelY }}>
          <motion.code className={cn(line, "text-dl-canvas")} style={{ opacity: paperText }}>{after}</motion.code>
          <motion.code className={cn(line, "text-dl-ink-primary")} style={{ opacity: inkText }}>{after}</motion.code>
        </motion.span>
      </motion.button>

      <span className="sr-only" aria-live="polite">{said}</span>
    </motion.div>
  );
}
