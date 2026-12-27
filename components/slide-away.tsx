"use client";

import { animate, motion, motionValue, useTransform, type MotionValue } from "motion/react";
import { Pin, PinOff } from "lucide-react";
import {
  forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { glass, gloss } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SlideAwayItem = {
  id: string;
  name: string;
  message: string;
};

export interface SlideAwayProps {
  /** Read once, on mount. Key the component to swap in a new list. */
  items?: readonly SlideAwayItem[];
  /** Called when a row is deleted, and with `onRestore` when Undo brings it back. */
  onDelete?: (id: string) => void;
  onRestore?: (id: string) => void;
  /** Called when a row is pinned to the top (`true`) or unpinned (`false`). */
  onPin?: (id: string, pinned: boolean) => void;
  className?: string;
}

export interface SlideAwayHandle {
  /** Brings every deleted row back, unpins every row and closes any open one, as at mount. */
  reset: () => void;
}

export const DEFAULT_ITEMS: readonly SlideAwayItem[] = [
  { id: "mp", name: "Mina Park", message: "The door code changed" },
  { id: "tk", name: "Theo King", message: "Running ten late" },
  { id: "al", name: "Ana Lopez", message: "Got the tickets" },
];

export const ROW_W = 316;
export const ROW_H = 60;
export const PITCH = 72;
export const CAP_OUT = 8;
export const CAP_W = ROW_W + CAP_OUT * 2;
export const OPEN = 96;
export const OPEN_AT = 48;
export const FLICK = 500;
export const DELETE = 190;
const KNEE = 56;
const PAST_KNEE = 0.2;
export const PIN_AT = 44;
const AVATAR = 44;
const STRETCH_MAX = 240;
const UNDO_W = 120;
const UNDO_H = 48;
const UNDO_GAP = 24;
const SLOP = 6;

const MOVE = { type: "spring", stiffness: 340, damping: 30, mass: 1 } as const;
const FILL = { type: "spring", stiffness: 420, damping: 34, mass: 1 } as const;
const SLOT = { type: "spring", stiffness: 300, damping: 29, mass: 1 } as const;
const BADGE = { type: "spring", stiffness: 480, damping: 24, mass: 1 } as const;
const FILL_MS = 230;
const ROWS_AFTER_MS = 70;
const UNDO_AFTER_MS = 170;
const FOLD_X = 0.94;
const FOLD_Y = 0.55;
const RETREAT_MS = 150;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function redWidth(l: number) {
  if (l <= 0) return 0;
  return l + 26 * Math.min(l / 10, 1) * (1 - clamp((l - 26) / 70, 0, 1));
}

export function stretchOf(hand: number) {
  if (hand <= 0) return 0;
  return hand <= KNEE ? hand : KNEE + (hand - KNEE) * PAST_KNEE;
}
function handOf(stretch: number) {
  if (stretch <= 0) return 0;
  return stretch <= KNEE ? stretch : KNEE + (stretch - KNEE) / PAST_KNEE;
}

export function binOpacity(l: number) {
  return clamp((l - 34) / 40, 0, 1);
}

export function lidAngle(l: number, fill: number) {
  return Math.max(10 * clamp((l - 110) / (DELETE - 110), 0, 1), 24 * clamp(fill, 0, 1.2));
}

export function pinOpacity(r: number) {
  return clamp((r - 20) / 24, 0, 1);
}

export function undoTop(count: number) {
  return Math.max(0, count * PITCH - PITCH + ROW_H + UNDO_GAP);
}

function leftPull(raw: number) {
  if (raw <= 0) return 0;
  return raw > CAP_W ? CAP_W + (raw - CAP_W) * 0.3 : raw;
}
function leftRaw(l: number) {
  if (l <= 0) return 0;
  return l > CAP_W ? CAP_W + (l - CAP_W) / 0.3 : l;
}

type Stop = { stop: () => void };
type Channel = "l" | "r" | "fill" | "alpha" | "fold" | "badge" | "pin";
type Pose = {
  l: MotionValue<number>;
  r: MotionValue<number>;
  fill: MotionValue<number>;
  y: MotionValue<number>;
  alpha: MotionValue<number>;
  sx: MotionValue<number>;
  sy: MotionValue<number>;
  z: MotionValue<number>;
  badge: MotionValue<number>;
  pinScale: MotionValue<number>;
  ch: Partial<Record<Channel, Stop[]>>;
  slot?: Stop;
  gen: number;
};
type Sample = { t: number; x: number };
type Drag = {
  id: string;
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  scale: number;
  pre: "left" | "right" | null;
  dir: "left" | "right" | null;
  locked: boolean;
  lockDx: number;
  base: number;
  crossed: boolean;
  big: boolean;
  wasOpen: boolean;
  samples: Sample[];
  el: HTMLElement;
};

function velocityOf(samples: readonly Sample[]) {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > 100) break;
    first = samples[i];
  }
  const dt = (last.t - first.t) / 1000;
  return dt < 0.012 ? 0 : (last.x - first.x) / dt;
}

export const SlideAway = forwardRef<SlideAwayHandle, SlideAwayProps>(function SlideAway(
  { items = DEFAULT_ITEMS, onDelete, onRestore, onPin, className }, ref,
) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const callbacks = useRef({ onDelete, onRestore, onPin });
  useLayoutEffect(() => {
    reducedRef.current = reduced;
    callbacks.current = { onDelete, onRestore, onPin };
  });

  const [list] = useState(() => [...items]);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(() => new Set());
  const deletedRef = useRef(deleted);
  const [pinned, setPinned] = useState<ReadonlySet<string>>(() => new Set());
  const pinnedRef = useRef(pinned);
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  const [openedByPerson, setOpenedByPerson] = useState(false);
  const [undo, setUndo] = useState<string | null>(null);
  const undoRef = useRef<string | null>(null);
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const pulledAt = useRef(-Infinity);
  const root = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLLIElement>());
  const timers = useRef(new Set<number>());

  const [poses] = useState(() => new Map<string, Pose>(list.map((item, i) => [item.id, {
    l: motionValue(0), r: motionValue(0), fill: motionValue(0),
    y: motionValue(i * PITCH), alpha: motionValue(1), sx: motionValue(1), sy: motionValue(1), z: motionValue(0),
    badge: motionValue(0), pinScale: motionValue(0.8), ch: {}, gen: 0,
  }])));
  const pose = (id: string) => poses.get(id)!;
  const [undoPose] = useState(() => ({
    y: motionValue(undoTop(list.length)),
    lift: motionValue(8),
    alpha: motionValue(0),
  }));
  const undoAnims = useRef<Stop[]>([]);
  const undoSlot = useRef<Stop | undefined>(undefined);
  const undoY = useTransform(() => undoPose.y.get() + undoPose.lift.get());

  const nameOf = (id: string) => list.find(item => item.id === id)?.name ?? "";

  function later(ms: number, fn: () => void) {
    const t = window.setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }
  function drive(id: string, channel: Channel, ...anims: Stop[]) {
    const p = pose(id);
    p.ch[channel]?.forEach(a => a.stop());
    p.ch[channel] = anims;
  }
  function stopChannel(id: string, channel: Channel) {
    drive(id, channel);
  }
  function halt(id: string) {
    const p = pose(id);
    (Object.keys(p.ch) as Channel[]).forEach(c => p.ch[c]?.forEach(a => a.stop()));
    p.ch = {};
    p.gen++;
  }

  function springTo(id: string, channel: "l" | "r", to: number, velocity?: number) {
    const p = pose(id);
    const value = p[channel];
    stopChannel(id, channel);
    if (reducedRef.current) {
      value.jump(to);
      return;
    }
    drive(id, channel, animate(value, to, { ...MOVE, velocity: velocity ?? value.getVelocity() }));
  }
  function fillTo(id: string, to: number) {
    const p = pose(id);
    stopChannel(id, "fill");
    if (reducedRef.current) p.fill.jump(to);
    else drive(id, "fill", animate(p.fill, to, FILL));
  }
  function badgeTo(id: string, on: boolean) {
    const p = pose(id);
    stopChannel(id, "badge");
    if (reducedRef.current) drive(id, "badge", animate(p.badge, on ? 1 : 0, { duration: on ? T_ENTER : T_EXIT, ease: on ? EASE_ENTER : EASE_EXIT }));
    else drive(id, "badge", animate(p.badge, on ? 1 : 0, BADGE));
  }
  function pinPop(id: string, big: boolean) {
    const p = pose(id);
    stopChannel(id, "pin");
    const to = big ? 1.15 : 0.8;
    if (reducedRef.current) p.pinScale.jump(to);
    else drive(id, "pin", animate(p.pinScale, to, BADGE));
  }

  function setOpen(id: string | null, byPerson = false) {
    openRef.current = id;
    setOpenId(id);
    setOpenedByPerson(id !== null && byPerson);
  }
  function setDeletedSet(next: ReadonlySet<string>) {
    deletedRef.current = next;
    setDeleted(next);
  }
  function setPinnedSet(next: ReadonlySet<string>) {
    pinnedRef.current = next;
    setPinned(next);
  }
  function setUndoId(id: string | null) {
    undoRef.current = id;
    setUndo(id);
  }

  function order() {
    const present = list.filter(item => !deletedRef.current.has(item.id));
    const pins = pinnedRef.current;
    return [...present.filter(item => pins.has(item.id)), ...present.filter(item => !pins.has(item.id))];
  }

  function layoutSlots(except?: string, raise?: string) {
    const rows = order();
    rows.forEach((item, index) => {
      const p = pose(item.id);
      const to = index * PITCH;
      if (item.id === except) return;
      p.slot?.stop();
      p.z.jump(item.id === raise ? 2 : 0);
      if (p.y.get() === to) return;
      if (reducedRef.current) p.y.jump(to);
      else p.slot = animate(p.y, to, { ...SLOT, onComplete: () => p.z.jump(0) });
    });
    const top = undoTop(rows.length);
    undoSlot.current?.stop();
    if (undoPose.alpha.get() === 0 || reducedRef.current) undoPose.y.jump(top);
    else undoSlot.current = animate(undoPose.y, top, SLOT);
  }

  function showUndo(show: boolean) {
    undoAnims.current.forEach(a => a.stop());
    undoAnims.current = [];
    if (show) {
      if (!reducedRef.current) {
        undoPose.lift.jump(8);
        undoAnims.current.push(animate(undoPose.lift, 0, { duration: T_ENTER, ease: EASE_ENTER }));
      } else {
        undoPose.lift.jump(0);
      }
      undoAnims.current.push(animate(undoPose.alpha, 1, { duration: T_ENTER, ease: EASE_ENTER }));
    } else {
      undoAnims.current.push(animate(undoPose.alpha, 0, { duration: T_EXIT, ease: EASE_EXIT }));
    }
  }

  function openRow(id: string, velocity?: number, byPerson = false) {
    const other = openRef.current;
    if (other && other !== id) closeRow(other);
    setOpen(id, byPerson);
    fillTo(id, 0);
    springTo(id, "l", OPEN, velocity);
  }

  function closeRow(id: string, velocity?: number) {
    if (openRef.current === id) setOpen(null);
    fillTo(id, 0);
    springTo(id, "l", 0, velocity);
  }

  function togglePin(id: string, velocity?: number) {
    const was = pinnedRef.current.has(id);
    const next = new Set(pinnedRef.current);
    if (was) next.delete(id);
    else next.add(id);
    setPinnedSet(next);
    if (openRef.current === id) closeRow(id);
    springTo(id, "r", 0, velocity);
    pinPop(id, false);
    badgeTo(id, !was);
    layoutSlots(undefined, id);
    setMessage(`${nameOf(id)} ${was ? "unpinned" : "pinned"}`);
    callbacks.current.onPin?.(id, !was);
  }

  function remove(id: string, moveFocus = false) {
    if (deletedRef.current.has(id)) return;
    const p = pose(id);
    halt(id);
    if (openRef.current === id) setOpen(null);
    else if (openRef.current) closeRow(openRef.current);
    springTo(id, "r", 0);
    const next = new Set(deletedRef.current);
    next.add(id);
    setDeletedSet(next);
    if (moveFocus) focusAfterRemoval(id);
    setMessage(`${nameOf(id)} deleted`);
    callbacks.current.onDelete?.(id);
    const gen = p.gen;
    if (reducedRef.current) {
      drive(id, "alpha", animate(p.alpha, 0, {
        duration: T_EXIT, ease: EASE_EXIT,
        onComplete: () => {
          if (p.gen !== gen) return;
          layoutSlots();
          setUndoId(id);
          showUndo(true);
        },
      }));
      return;
    }
    fillTo(id, 1);
    later(FILL_MS, () => {
      if (p.gen !== gen) return;
      const fold = { duration: T_EXIT, ease: EASE_EXIT };
      drive(id, "fold", animate(p.sx, FOLD_X, fold), animate(p.sy, FOLD_Y, fold));
      drive(id, "alpha", animate(p.alpha, 0, fold));
      later(ROWS_AFTER_MS, () => {
        if (p.gen !== gen) return;
        layoutSlots();
        later(UNDO_AFTER_MS, () => {
          if (p.gen !== gen) return;
          setUndoId(id);
          showUndo(true);
        });
      });
    });
  }

  function restore(id: string, moveFocus = false) {
    if (!deletedRef.current.has(id)) return;
    const p = pose(id);
    halt(id);
    const next = new Set(deletedRef.current);
    next.delete(id);
    setDeletedSet(next);
    if (undoRef.current === id) {
      setUndoId(null);
      showUndo(false);
    }
    const index = order().findIndex(item => item.id === id);
    p.slot?.stop();
    p.y.jump(index * PITCH);
    p.z.jump(0);
    layoutSlots(id);
    p.sx.jump(1);
    p.sy.jump(1);
    p.r.jump(0);
    setMessage(`${nameOf(id)} restored`);
    callbacks.current.onRestore?.(id);
    if (moveFocus) requestAnimationFrame(() => rowEls.current.get(id)?.focus());
    if (reducedRef.current) {
      p.l.jump(0);
      p.fill.jump(0);
      drive(id, "alpha", animate(p.alpha, 1, { duration: T_ENTER, ease: EASE_ENTER }));
      return;
    }
    p.l.jump(OPEN);
    p.fill.jump(1);
    drive(id, "alpha", animate(p.alpha, 1, { duration: T_ENTER, ease: EASE_ENTER }));
    const gen = p.gen;
    later(RETREAT_MS, () => {
      if (p.gen !== gen) return;
      fillTo(id, 0);
      springTo(id, "l", 0);
    });
  }

  function focusAfterRemoval(id: string) {
    const present = order();
    const at = present.findIndex(item => item.id === id);
    const target = present[at + 1] ?? present[at - 1];
    requestAnimationFrame(() => {
      const el = target && target.id !== id ? rowEls.current.get(target.id) : root.current?.querySelector<HTMLElement>("[data-undo]");
      el?.focus();
    });
  }

  function listScale() {
    const el = root.current;
    if (!el || !el.offsetWidth) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth || 1;
  }

  function release(d: Drag) {
    try {
      if (d.trusted && d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
    } catch {
    }
  }

  function finish(commit: boolean, at?: number) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    unlisten.current?.();
    release(d);
    setDragging(null);
    const p = pose(d.id);
    const isPinned = pinnedRef.current.has(d.id);
    if (!d.locked || !commit) {
      if (d.crossed) fillTo(d.id, 0);
      springTo(d.id, "l", d.wasOpen ? OPEN : 0, 0);
      springTo(d.id, "r", 0, 0);
      if (d.big) pinPop(d.id, false);
      if (isPinned && p.badge.get() < 1) badgeTo(d.id, true);
      return;
    }
    if (d.trusted && at !== undefined) pulledAt.current = at;
    const v = velocityOf(d.samples);
    if (d.dir === "left") {
      const l = p.l.get();
      if (l >= DELETE) remove(d.id);
      else if (l > OPEN_AT || -v > FLICK) openRow(d.id, -v, d.trusted);
      else closeRow(d.id, -v);
      return;
    }
    if (p.r.get() >= PIN_AT) {
      togglePin(d.id, v);
      return;
    }
    springTo(d.id, "r", 0, v);
    pinPop(d.id, false);
    if (isPinned) badgeTo(d.id, true);
  }

  function reset() {
    if (drag.current) finish(false);
    const wasPinned = [...pinnedRef.current];
    setPinnedSet(new Set());
    wasPinned.forEach(id => badgeTo(id, false));
    for (const item of list) {
      if (deletedRef.current.has(item.id)) restore(item.id);
      else {
        const p = pose(item.id);
        if (p.l.get() !== 0 || openRef.current === item.id) closeRow(item.id);
        if (p.r.get() !== 0) springTo(item.id, "r", 0);
      }
    }
    setOpen(null);
    layoutSlots();
  }
  useImperativeHandle(ref, () => ({ reset }));

  function onPointerDown(event: ReactPointerEvent<HTMLLIElement>, id: string) {
    if (event.button !== 0 || deletedRef.current.has(id)) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      finish(false);
    }
    const other = openRef.current;
    if (other && other !== id) closeRow(other);
    stopChannel(id, "l");
    stopChannel(id, "r");
    const p = pose(id);
    const l = Math.max(0, p.l.get());
    const r = Math.max(0, p.r.get());
    p.l.jump(l);
    p.r.jump(r);
    drag.current = {
      id, pointerId: event.pointerId, trusted, startX: event.clientX, startY: event.clientY, scale: listScale(),
      pre: l > 0.5 ? "left" : r > 0.5 ? "right" : null,
      dir: null, locked: false, lockDx: 0, base: 0, crossed: false, big: false,
      wasOpen: openRef.current === id, samples: [], el: event.currentTarget,
    };
    if (trusted) listenForRelease();
  }

  const unlisten = useRef<(() => void) | null>(null);
  const handlers = useRef({ move, finish });
  useLayoutEffect(() => {
    handlers.current = { move, finish };
  });
  function listenForRelease() {
    unlisten.current?.();
    const mine = (e: PointerEvent) => {
      const d = drag.current;
      return d !== null && d.trusted && e.isTrusted && d.pointerId === e.pointerId;
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || !mine(e) || (e.target instanceof Node && d.el.contains(e.target))) return;
      handlers.current.move(d, e.clientX, e.clientY, e.timeStamp, e.buttons);
    };
    const onUp = (e: PointerEvent) => {
      if (mine(e)) handlers.current.finish(true, e.timeStamp);
    };
    const onCancel = (e: PointerEvent) => {
      if (mine(e)) handlers.current.finish(false);
    };
    const onBlur = () => {
      if (drag.current?.trusted) handlers.current.finish(true);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
    unlisten.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
      unlisten.current = null;
    };
  }
  useEffect(() => () => unlisten.current?.(), []);

  const ours = (e: ReactPointerEvent) =>
    drag.current !== null && drag.current.pointerId === e.pointerId && drag.current.trusted === e.nativeEvent.isTrusted;

  function onPointerMove(event: ReactPointerEvent<HTMLLIElement>) {
    const d = drag.current;
    if (!d || !ours(event)) return;
    move(d, event.clientX, event.clientY, event.timeStamp, event.buttons);
  }

  function onLostPointerCapture(event: ReactPointerEvent<HTMLLIElement>) {
    const d = drag.current;
    if (d?.trusted && d.locked && d.pointerId === event.pointerId) finish(true, event.timeStamp);
  }

  function move(d: Drag, clientX: number, clientY: number, t: number, buttons: number) {
    if (d.trusted && buttons === 0) {
      finish(true, t);
      return;
    }
    const dx = (clientX - d.startX) / d.scale;
    const dy = (clientY - d.startY) / d.scale;
    const p = pose(d.id);
    if (!d.locked) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        finish(false);
        return;
      }
      d.locked = true;
      d.lockDx = dx;
      d.dir = d.pre ?? (dx < 0 ? "left" : "right");
      d.base = d.dir === "left" ? leftRaw(p.l.get()) : handOf(p.r.get());
      setDragging(d.id);
      if (d.trusted) {
        try {
          d.el.setPointerCapture(d.pointerId);
        } catch {
        }
      }
      if (d.dir === "right" && pinnedRef.current.has(d.id)) badgeTo(d.id, false);
    }
    const travel = dx - d.lockDx;
    let x: number;
    if (d.dir === "left") {
      const l = leftPull(d.base - travel);
      p.l.set(l);
      x = -l;
      if (!d.crossed && l >= DELETE) {
        d.crossed = true;
        fillTo(d.id, 1);
      } else if (d.crossed && l < DELETE) {
        d.crossed = false;
        fillTo(d.id, 0);
      }
    } else {
      const r = stretchOf(d.base + travel);
      p.r.set(r);
      x = r;
      const big = r >= PIN_AT;
      if (big !== d.big) {
        d.big = big;
        pinPop(d.id, big);
      }
    }
    d.samples.push({ t, x });
    if (d.samples.length > 12) d.samples.shift();
  }

  useEffect(() => {
    if (!dragging || !drag.current?.trusted) return;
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
    if (!openId || !openedByPerson) return;
    const onDown = (event: PointerEvent) => {
      if (event.isTrusted && !(event.target instanceof Node && root.current?.contains(event.target))) closeRow(openId);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && openRef.current === openId) closeRow(openId);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  });

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(t => window.clearTimeout(t));
      pending.clear();
      poses.forEach(p => {
        (Object.keys(p.ch) as Channel[]).forEach(c => p.ch[c]?.forEach(a => a.stop()));
        p.slot?.stop();
      });
      undoAnims.current.forEach(a => a.stop());
      undoSlot.current?.stop();
    };
  }, [poses]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLLIElement>, id: string) {
    const trusted = event.nativeEvent.isTrusted;
    const fromButton = event.target !== event.currentTarget;
    const open = openRef.current === id;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(id, trusted);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      openRow(id, undefined, trusted);
    } else if (event.key === "ArrowRight" || (event.key === "Escape" && (open || drag.current))) {
      event.preventDefault();
      if (drag.current?.id === id) finish(false);
      if (event.key === "ArrowRight" && !open) togglePin(id);
      else closeRow(id);
      if (fromButton && trusted) event.currentTarget.focus();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && trusted) {
      event.preventDefault();
      const present = order();
      const at = present.findIndex(item => item.id === id);
      const target = present[at + (event.key === "ArrowDown" ? 1 : -1)];
      if (target) rowEls.current.get(target.id)?.focus();
    }
  }

  const afterPull = (event: ReactMouseEvent) => event.timeStamp - pulledAt.current < 400;

  function onRowClick(event: ReactMouseEvent, id: string) {
    if (!afterPull(event) && openRef.current === id) closeRow(id);
  }

  function onDeleteClick(event: ReactMouseEvent, id: string) {
    event.stopPropagation();
    if (afterPull(event)) return;
    remove(id, event.nativeEvent.isTrusted && event.detail === 0);
  }

  function onUndoClick(event: ReactMouseEvent) {
    const id = undoRef.current;
    if (id) restore(id, event.nativeEvent.isTrusted && event.detail === 0);
  }

  const height = list.length * PITCH - (PITCH - ROW_H);
  return (
    <div
      ref={root}
      data-slide-away=""
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: ROW_W, height }}
    >
      <ul
        aria-label="Messages"
        className="absolute inset-0"
        style={{ clipPath: "inset(-24px -72px -24px -24px)" }}
      >
        {list.map(item => (
          <Row
            key={item.id}
            item={item}
            pose={pose(item.id)}
            open={openId === item.id}
            gone={deleted.has(item.id)}
            pinned={pinned.has(item.id)}
            dragging={dragging === item.id}
            reduced={reduced}
            setEl={el => {
              if (el) rowEls.current.set(item.id, el);
              else rowEls.current.delete(item.id);
            }}
            onPointerDown={e => onPointerDown(e, item.id)}
            onPointerMove={onPointerMove}
            onPointerUp={e => { if (ours(e)) finish(true, e.timeStamp); }}
            onPointerCancel={e => { if (ours(e)) finish(false); }}
            onLostPointerCapture={onLostPointerCapture}
            onKeyDown={e => onKeyDown(e, item.id)}
            onClick={e => onRowClick(e, item.id)}
            onDelete={e => onDeleteClick(e, item.id)}
          />
        ))}
      </ul>
      <motion.button
        type="button"
        data-undo=""
        aria-hidden={undo ? undefined : true}
        tabIndex={undo ? 0 : -1}
        aria-label={undo ? `Undo, bring back ${nameOf(undo)}` : undefined}
        onClick={onUndoClick}
        onMouseDown={e => e.preventDefault()}
        className={cn(
          "absolute top-0 z-[3] flex items-center justify-center rounded-full bg-dl-inverse text-[16px] font-semibold text-dl-ink-inverse outline-none",
          "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
          !undo && "pointer-events-none",
        )}
        style={{
          left: (ROW_W - UNDO_W) / 2, width: UNDO_W, height: UNDO_H,
          y: undoY, opacity: undoPose.alpha,
        }}
      >
        Undo
      </motion.button>
      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
});

function Row({
  item, pose, open, gone, pinned, dragging, reduced, setEl,
  onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onKeyDown, onClick, onDelete,
}: {
  item: SlideAwayItem;
  pose: Pose;
  open: boolean;
  gone: boolean;
  pinned: boolean;
  dragging: boolean;
  reduced: boolean;
  setEl: (el: HTMLLIElement | null) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLLIElement>) => void;
  onClick: (e: ReactMouseEvent) => void;
  onDelete: (e: ReactMouseEvent) => void;
}) {
  const { l, r, fill, badge, pinScale } = pose;
  const left = () => Math.max(0, l.get());
  const right = () => Math.max(0, r.get());
  const shown = useTransform(() => Math.max(clamp(left() / 12, 0, 1), fill.get()));
  const red = () => lerp(redWidth(left()), CAP_W, fill.get());
  const redX = useTransform(() => CAP_W - red());
  const binX = useTransform(() => lerp(CAP_W - OPEN / 2, CAP_W - red() + OPEN / 2, fill.get()) - 10.5);
  const binAlpha = useTransform(() => Math.max(binOpacity(left()), fill.get()));
  const binScale = useTransform(() => lerp(0.7 + 0.3 * binOpacity(left()), 1.18, fill.get()));
  const lid = useTransform(() => (reduced ? 0 : lidAngle(left(), fill.get())));
  const pinTurn = useTransform(() => (reduced ? 0 : ((1.15 - pinScale.get()) / 0.35) * 40));
  const stretch = useTransform(right);
  const avatarClip = useTransform(() => `inset(0px ${STRETCH_MAX - right()}px 0px 0px round ${AVATAR / 2}px)`);
  const trackAlpha = useTransform(() => Math.min(1, right() / 4));
  const roll = useTransform(() => (right() / (AVATAR / 2)) * (180 / Math.PI));
  const pinAlpha = useTransform(() => pinOpacity(right()));
  const badgeScale = useTransform(() => (reduced ? 1 : badge.get()));
  const badgeAlpha = useTransform(() => (reduced ? badge.get() : Math.min(1, badge.get() * 4)));
  const PinIcon = pinned ? PinOff : Pin;

  return (
    <motion.li
      ref={setEl}
      data-row={item.id}
      data-open={open ? "" : undefined}
      data-gone={gone ? "" : undefined}
      data-pinned={pinned ? "" : undefined}
      tabIndex={gone ? -1 : 0}
      aria-hidden={gone || undefined}
      aria-keyshortcuts="Delete ArrowLeft ArrowRight"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onKeyDown={onKeyDown}
      onClick={onClick}
      onMouseDown={e => e.preventDefault()}
      className={cn(
        "group absolute top-0 left-0 touch-pan-y rounded-[18px] outline-none",
        "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary",
        gone ? "pointer-events-none" : dragging ? "cursor-grabbing" : "cursor-grab",
      )}
      style={{ width: ROW_W, height: ROW_H, y: pose.y, opacity: pose.alpha, scaleX: pose.sx, scaleY: pose.sy, zIndex: pose.z }}
    >
      <motion.span aria-hidden data-part="capsule"
        className="pointer-events-none absolute top-0 rounded-[30px] bg-dl-canvas"
        style={{ left: -CAP_OUT, width: CAP_W, height: ROW_H, opacity: shown }} />
      <div className="relative flex h-full items-center gap-[14px]">
        <span aria-hidden className="relative size-[44px] shrink-0">
          <motion.span data-part="avatar" className="absolute top-0 left-0 h-[44px] bg-dl-canvas"
            style={{ width: AVATAR + STRETCH_MAX, clipPath: avatarClip, opacity: trackAlpha }} />
          <motion.span data-part="pin" className="absolute top-[12px] left-[12px] flex size-5 text-dl-ink-primary"
            style={{ opacity: pinAlpha, scale: pinScale, rotate: pinTurn }}>
            <PinIcon size={20} strokeWidth={2} aria-hidden />
          </motion.span>
          <motion.span className="absolute inset-0" style={{ x: stretch }}>
            <motion.span className="absolute inset-0 rounded-full" style={{ backgroundImage: glass(item.name), rotate: roll }} />
            <span className="absolute inset-0 rounded-full" style={{ backgroundImage: gloss(item.name) }} />
          </motion.span>
          <motion.span data-part="badge" className="absolute top-[30px] left-[30px] flex size-5 items-center justify-center rounded-full bg-dl-inverse text-dl-ink-inverse"
            style={{ scale: badgeScale, opacity: badgeAlpha }}>
            <Pin size={12} strokeWidth={2.25} aria-hidden />
          </motion.span>
        </span>
        <motion.span data-part="text" className="flex min-w-0 flex-col whitespace-nowrap" style={{ x: stretch }}>
          <span className="text-[17px] leading-[22px] font-semibold text-dl-ink-primary">{item.name}</span>
          <span className="text-[15px] leading-[20px] text-dl-ink-muted">{item.message}</span>
        </motion.span>
      </div>
      <motion.span aria-hidden={!open || undefined}
        className="pointer-events-none absolute top-0 overflow-hidden rounded-[30px]"
        style={{ left: -CAP_OUT, width: CAP_W, height: ROW_H, opacity: shown }}>
        <motion.button
          type="button"
          data-part="red"
          aria-label={`Delete ${item.name}`}
          aria-hidden={open ? undefined : true}
          tabIndex={open ? 0 : -1}
          onClick={onDelete}
          onMouseDown={e => e.preventDefault()}
          className={cn("absolute top-0 left-0 h-full bg-dl-danger outline-none", open || dragging ? "pointer-events-auto" : "pointer-events-none")}
          style={{ width: CAP_W + 16, x: redX, borderTopLeftRadius: "14px 50%", borderBottomLeftRadius: "14px 50%" }}
        >
          <span aria-hidden className="absolute top-[6px] left-[6px] hidden h-[48px] w-[84px] rounded-full ring-2 ring-white/90 [:focus-visible>&]:block" />
        </motion.button>
        <motion.span aria-hidden className="absolute top-1/2 left-0 -mt-[10.5px] flex"
          style={{ x: binX, opacity: binAlpha, scale: binScale }}>
          <svg width="21" height="21" viewBox="0 0 21 21" fill="none" stroke="white" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="block overflow-visible">
            <path d="M16.625 5.25V17.5C16.625 18.375 15.75 19.25 14.875 19.25H6.125C5.25 19.25 4.375 18.375 4.375 17.5V5.25" />
            <motion.g data-part="lid" style={{ rotate: lid, transformBox: "view-box", transformOrigin: "18.4px 5.25px" }}>
              <path d="M2.625 5.25H18.375" />
              <path d="M7 5.25V3.5C7 2.625 7.875 1.75 8.75 1.75H12.25C13.125 1.75 14 2.625 14 3.5V5.25" />
            </motion.g>
          </svg>
        </motion.span>
      </motion.span>
    </motion.li>
  );
}
