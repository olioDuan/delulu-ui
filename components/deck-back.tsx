"use client";

import { animate, motion, motionValue, type MotionValue } from "motion/react";
import {
  useEffect, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type DeckBackCard = {
  id: string;
  /** The picture's accessible name. Never shown. */
  label: string;
  /** Picture source, drawn to fill a 150 × 196 card. */
  src: string;
};

export interface DeckBackProps {
  /** Front to back. Four are visible; any more wait hidden behind the last. */
  cards?: readonly DeckBackCard[];
  /** Called with the new front card's id whenever it changes. */
  onFrontChange?: (id: string) => void;
  className?: string;
}

export const DEFAULT_CARDS: readonly DeckBackCard[] = [
  { id: "tennis", label: "Tennis", src: "/deck-back/tennis.svg" },
  { id: "tulips", label: "Tulips", src: "/deck-back/tulips.svg" },
  { id: "rowing", label: "Rowing", src: "/deck-back/rowing.svg" },
  { id: "crossing", label: "Crossing", src: "/deck-back/crossing.svg" },
];

const W = 150;
const H = 196;
const HOME = { x: W / 2, y: 56 + H / 2 };
const SLOTS = [
  { x: 0, y: 0, s: 1 },
  { x: 43, y: -34, s: 132 / W },
  { x: 81, y: -62.5, s: 116 / W },
  { x: 113.5, y: -86.5, s: 101 / W },
] as const;
const VISIBLE = SLOTS.length;

const THROW = 70;
const FLICK = 650;
const TILT = 0.12;
const TILT_MAX = 14;
const LEAN = 0.5;
const LEAN_DIST = 75;
const LIFT_DIST = 90;
const OUT_LEFT = { x: -185, y: 20 };
const OUT_RIGHT = { x: 255, y: 70 };
const OUT_SCALE = 0.82;
const CLEARANCE = 6;
const KEY_FLICK = { x: -900, y: 160 };

const FOLLOW = { type: "spring", stiffness: 520, damping: 42 } as const;
const SETTLE = { type: "spring", visualDuration: T_TRAVEL, bounce: 0.12 } as const;
const RETURN = { type: "spring", visualDuration: T_TRAVEL * 1.2, bounce: 0.25 } as const;
const OUT = { type: "spring", visualDuration: T_TRAVEL * 0.9, bounce: 0 } as const;
const BACK = { type: "spring", visualDuration: T_TRAVEL * 1.5, bounce: 0.14 } as const;
const SCALE_TWEEN = { duration: T_TRAVEL, ease: EASE_TRAVEL } as const;

type Pose = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  scale: MotionValue<number>;
  rotate: MotionValue<number>;
  lift: MotionValue<number>;
  opacity: MotionValue<number>;
  anims: { stop: () => void }[];
  gen: number;
};
type Flight = "over" | "under";
type Sample = { t: number; x: number; y: number };
type Drag = {
  id: string;
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  x0: number;
  y0: number;
  scale: number;
  samples: Sample[];
  detach?: () => void;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function slotPose(slot: number) {
  const f = clamp(slot, 0, VISIBLE - 1);
  const i = Math.min(Math.floor(f), VISIBLE - 2);
  const t = f - i;
  const a = SLOTS[i];
  const b = SLOTS[i + 1];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, s: a.s + (b.s - a.s) * t };
}

export function cycle<T>(order: readonly T[], step: 1 | -1): T[] {
  if (order.length < 2) return [...order];
  return step === 1 ? [...order.slice(1), order[0]] : [order[order.length - 1], ...order.slice(0, -1)];
}

function velocityOf(samples: readonly Sample[]) {
  const last = samples[samples.length - 1];
  if (!last) return { x: 0, y: 0 };
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > 100) break;
    first = samples[i];
  }
  const dt = (last.t - first.t) / 1000;
  if (dt < 0.012) return { x: 0, y: 0 };
  return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
}

export function DeckBack({ cards = DEFAULT_CARDS, onFrontChange, className }: DeckBackProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  useLayoutEffect(() => {
    reducedRef.current = reduced;
  });

  const [order, setOrder] = useState<string[]>(() => cards.map(c => c.id));
  const orderRef = useRef(order);
  const [flights, setFlights] = useState<Record<string, Flight>>({});
  const flightsRef = useRef(flights);
  const [dragging, setDragging] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const deck = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const onFrontRef = useRef(onFrontChange);
  useLayoutEffect(() => {
    onFrontRef.current = onFrontChange;
  });

  const [poses] = useState(() => new Map<string, Pose>(cards.map((c, i) => {
    const p = slotPose(i);
    return [c.id, {
      x: motionValue(p.x), y: motionValue(p.y), scale: motionValue(p.s), rotate: motionValue(0),
      lift: motionValue(0), opacity: motionValue(i < VISIBLE ? 1 : 0), anims: [], gen: 0,
    }];
  })));
  const pose = (id: string) => poses.get(id)!;

  function setFlight(id: string, flight: Flight | null) {
    const next = { ...flightsRef.current };
    if (flight) next[id] = flight;
    else delete next[id];
    flightsRef.current = next;
    setFlights(next);
  }

  function commit(next: string[], announce: boolean) {
    orderRef.current = next;
    setOrder(next);
    onFrontRef.current?.(next[0]);
    if (announce) {
      const front = cards.find(c => c.id === next[0]);
      const position = cards.findIndex(c => c.id === next[0]) + 1;
      if (front) setMessage(`${front.label}, ${position} of ${cards.length}`);
    }
  }

  function halt(id: string) {
    const p = pose(id);
    p.anims.forEach(a => a.stop());
    p.anims = [];
    p.gen++;
  }

  function run(id: string, ...anims: { stop: () => void }[]) {
    pose(id).anims.push(...anims);
  }

  function settle(id: string, spring: object = SETTLE, velocity?: { x: number; y: number }) {
    const p = pose(id);
    const index = orderRef.current.indexOf(id);
    const target = slotPose(index);
    halt(id);
    const hidden = index >= VISIBLE;
    if (reducedRef.current) {
      p.x.jump(target.x);
      p.y.jump(target.y);
      p.scale.jump(target.s);
      p.rotate.jump(0);
      p.lift.jump(0);
      run(id, animate(p.opacity, hidden ? 0 : 1, { duration: hidden ? T_EXIT : T_ENTER }));
      return;
    }
    run(
      id,
      animate(p.x, target.x, { ...spring, velocity: velocity?.x ?? p.x.getVelocity() }),
      animate(p.y, target.y, { ...spring, velocity: velocity?.y ?? p.y.getVelocity() }),
      animate(p.scale, target.s, SCALE_TWEEN),
      animate(p.rotate, 0, spring),
      animate(p.lift, 0, { duration: T_TRAVEL, ease: EASE_EXIT }),
      animate(p.opacity, hidden ? 0 : 1, { duration: hidden ? T_EXIT : T_ENTER }),
    );
  }

  function settleOthers(except: string) {
    for (const id of orderRef.current) {
      if (id !== except && !flightsRef.current[id] && drag.current?.id !== id) settle(id);
    }
  }

  function box(id: string) {
    const p = pose(id);
    const s = p.scale.get();
    const r = (Math.abs(p.rotate.get()) * Math.PI) / 180;
    const w = (W / 2) * s;
    const h = (H / 2) * s;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    return { x: HOME.x + p.x.get(), y: HOME.y + p.y.get(), w: w * cos + h * sin, h: w * sin + h * cos };
  }
  function clear(id: string) {
    const a = box(id);
    return orderRef.current.every((other, i) => {
      if (other === id || i >= VISIBLE || flightsRef.current[other]) return true;
      const b = box(other);
      return Math.abs(a.x - b.x) >= a.w + b.w + CLEARANCE || Math.abs(a.y - b.y) >= a.h + b.h + CLEARANCE;
    });
  }

  function swing(id: string, flight: Flight, side: -1 | 1, velocity: { x: number; y: number }) {
    const p = pose(id);
    halt(id);
    setFlight(id, flight);
    const gen = p.gen;
    let landed = false;
    const land = () => {
      if (landed || p.gen !== gen) return;
      landed = true;
      const v = { x: p.x.getVelocity(), y: p.y.getVelocity() };
      setFlight(id, null);
      settle(id, BACK, v);
    };
    const out = side < 0 ? OUT_LEFT : OUT_RIGHT;
    const x = animate(p.x, out.x, { ...OUT, velocity: velocity.x });
    const y = animate(p.y, out.y + clamp(velocity.y * 0.06, -40, 60), { ...OUT, velocity: velocity.y });
    run(
      id, x, y,
      animate(p.scale, OUT_SCALE, SCALE_TWEEN),
      animate(p.rotate, side * TILT_MAX, OUT),
      animate(p.lift, flight === "over" ? 1 : 0, { duration: T_TRAVEL }),
      animate(p.opacity, 1, { duration: T_ENTER }),
    );
    const unsubscribe = p.x.on("change", () => {
      if (!landed && clear(id)) land();
    });
    run(id, { stop: unsubscribe });
    void x.then(land);
  }

  function fadeTo(id: string) {
    const p = pose(id);
    halt(id);
    setFlight(id, "over");
    run(id, animate(p.opacity, 0, { duration: T_EXIT, ease: EASE_EXIT, onComplete: () => {
      setFlight(id, null);
      settle(id);
    } }));
  }

  function reverse(id: string) {
    setFlight(id, null);
    settle(id, BACK);
  }

  function next(side: -1 | 1, velocity: { x: number; y: number }, announce: boolean) {
    const id = orderRef.current[0];
    if (!id || orderRef.current.length < 2) return;
    commit(cycle(orderRef.current, 1), announce);
    settleOthers(id);
    if (flightsRef.current[id]) return reverse(id);
    if (reducedRef.current) fadeTo(id);
    else swing(id, "over", side, velocity);
  }

  function previous(announce: boolean) {
    const list = orderRef.current;
    const id = list[list.length - 1];
    if (!id || list.length < 2) return;
    commit(cycle(list, -1), announce);
    settleOthers(id);
    if (flightsRef.current[id]) return reverse(id);
    if (reducedRef.current) fadeTo(id);
    else swing(id, "under", -1, { x: -700, y: 400 });
  }

  function deckScale() {
    const el = deck.current;
    if (!el || !el.offsetWidth) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth || 1;
  }

  function lean(distance: number) {
    const p = reducedRef.current ? 0 : LEAN * Math.min(1, distance / LEAN_DIST);
    orderRef.current.forEach((id, i) => {
      if (i === 0 || flightsRef.current[id]) return;
      const target = slotPose(i - p);
      const q = pose(id);
      halt(id);
      run(id, animate(q.x, target.x, FOLLOW), animate(q.y, target.y, FOLLOW), animate(q.scale, target.s, FOLLOW));
    });
  }

  function follow(clientX: number, clientY: number, t: number) {
    const d = drag.current;
    if (!d) return;
    const p = pose(d.id);
    const x = d.x0 + (clientX - d.startX) / d.scale;
    const y = d.y0 + (clientY - d.startY) / d.scale;
    p.x.set(x);
    p.y.set(y);
    const distance = Math.hypot(x, y);
    if (!reducedRef.current) p.rotate.set(clamp(x * TILT, -TILT_MAX, TILT_MAX));
    p.lift.set(Math.min(1, distance / LIFT_DIST));
    d.samples.push({ t, x, y });
    if (d.samples.length > 12) d.samples.shift();
    lean(distance);
  }

  function finish(release: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach?.();
    setDragging(null);
    const p = pose(d.id);
    const x = p.x.get();
    const y = p.y.get();
    const v = velocityOf(d.samples);
    const distance = Math.hypot(x, y);
    const speed = Math.hypot(v.x, v.y);
    const along = distance ? (v.x * x + v.y * y) / distance : 0;
    const thrown = release && ((distance >= THROW && along > -FLICK) || (speed >= FLICK && distance >= 16 && along > speed * 0.5));
    if (thrown) {
      const side = (Math.abs(x) > 8 ? Math.sign(x) : Math.sign(v.x) || -1) as -1 | 1;
      next(side, v, d.trusted);
      return;
    }
    settle(d.id, RETURN, release ? v : { x: 0, y: 0 });
    settleOthers(d.id);
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {},
    end: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = {
      move: e => {
        if (drag.current?.pointerId === e.pointerId) follow(e.clientX, e.clientY, e.timeStamp);
      },
      end: (e, cancel) => {
        if (drag.current?.pointerId === e.pointerId) finish(!cancel);
      },
    };
  });

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>, id: string) {
    if (event.button !== 0 || orderRef.current[0] !== id || flightsRef.current[id]) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      finish(false);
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
    halt(id);
    const p = pose(id);
    drag.current = {
      id, pointerId: event.pointerId, trusted, startX: event.clientX, startY: event.clientY,
      x0: p.x.get(), y0: p.y.get(), scale: deckScale(),
      samples: [{ t: event.timeStamp, x: p.x.get(), y: p.y.get() }], detach,
    };
    run(id, animate(p.scale, 1, { duration: T_TRAVEL, ease: EASE_TRAVEL }), animate(p.opacity, 1, { duration: T_ENTER }));
    setDragging(id);
  }

  const synthetic = (e: ReactPointerEvent) =>
    !e.nativeEvent.isTrusted && drag.current !== null && !drag.current.trusted && drag.current.pointerId === e.pointerId;

  useEffect(() => {
    if (dragging === null || !drag.current?.trusted) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && drag.current?.trusted) {
        event.preventDefault();
        finish(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    return () => {
      drag.current?.detach?.();
      poses.forEach(p => p.anims.forEach(a => a.stop()));
    };
  }, [poses]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && drag.current) {
      event.preventDefault();
      finish(false);
      return;
    }
    if (drag.current) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      next(-1, KEY_FLICK, true);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      previous(true);
    }
  }

  const n = order.length;
  return (
    <div
      ref={deck}
      role="group"
      aria-roledescription="carousel"
      aria-label={`Photos, ${cards.find(c => c.id === order[0])?.label ?? ""} on top`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseDown={e => e.preventDefault()}
      data-deck-back=""
      className={cn("group relative isolate h-[254px] w-[240px] shrink-0 select-none outline-none", className)}
    >
      {cards.map(card => {
        const p = pose(card.id);
        const index = order.indexOf(card.id);
        const flight = flights[card.id];
        const front = index === 0 && !flight;
        const z = flight === "over" ? n + 2 : flight === "under" ? 0 : n - index + 1;
        return (
          <motion.div
            key={card.id}
            data-card={card.id}
            data-index={index}
            data-flight={flight}
            aria-hidden
            onPointerDown={e => onPointerDown(e, card.id)}
            onPointerMove={e => { if (synthetic(e)) follow(e.clientX, e.clientY, e.timeStamp); }}
            onPointerUp={e => { if (synthetic(e)) finish(true); }}
            onPointerCancel={e => { if (synthetic(e)) finish(false); }}
            className={cn(
              "absolute left-0 top-[56px] h-[196px] w-[150px] rounded-[20px]",
              front ? (dragging === card.id ? "cursor-grabbing touch-none" : "cursor-grab touch-none") : "pointer-events-none",
            )}
            style={{ x: p.x, y: p.y, scale: p.scale, rotate: p.rotate, opacity: p.opacity, zIndex: z }}
          >
            <span aria-hidden className="absolute inset-0 rounded-[20px] shadow-[0_10px_24px_rgba(0,0,0,0.14)]" />
            <motion.span
              aria-hidden
              className="absolute inset-0 rounded-[20px] shadow-[0_20px_36px_rgba(0,0,0,0.24)]"
              style={{ opacity: p.lift }}
            />
            <span
              className={cn(
                "absolute inset-0 overflow-hidden rounded-[20px]",
                front && "group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-dl-ink-primary",
              )}
            >
              <img src={card.src} alt="" draggable={false} width={W} height={H} className="block h-full w-full" />
            </span>
          </motion.div>
        );
      })}
      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
}
