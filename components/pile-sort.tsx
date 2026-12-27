"use client";

import { animate, motion, motionValue, useTransform, type MotionValue } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type PileSortItem = {
  id: string;
  label: string;
  /** The dot's fill, a content color that stays the same in both themes. */
  tint: string;
};

export interface PileSortProps {
  /** Read once, on mount. Key the component to swap in a new list. */
  items?: readonly PileSortItem[];
  /** Called with the ids in their new order each time a move is dropped. */
  onOrderChange?: (ids: string[]) => void;
  /** Called when the pile opens (`true`) or closes (`false`). */
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export const DEFAULT_ITEMS: readonly PileSortItem[] = [
  { id: "rent", label: "Rent", tint: "var(--dl-hue-blue)" },
  { id: "dentist", label: "Dentist", tint: "var(--dl-hue-pink)" },
  { id: "passport", label: "Passport", tint: "var(--dl-hue-orange)" },
  { id: "flights", label: "Flights", tint: "var(--dl-hue-green)" },
];

export const ROW_W = 290;
export const ROW_H = 56;
export const PITCH = 64;
const LAYER_DROP = 12;
const LAYER_W = [290, 266, 242] as const;
const LAYER_ALPHA = [1, 0.8, 0.55, 0] as const;
const PILE_H = 90;
export const TILT = -2.5;
const SLOP = 4;
export const EARLY = 0.3;
const TURN = 6;
const STAGGER = 0.05;
const MARGIN = 28;

const OPEN = { type: "spring", stiffness: 300, damping: 28, mass: 1 } as const;
const CLOSE = { type: "spring", stiffness: 420, damping: 38, mass: 1 } as const;
const ROOM = { type: "spring", stiffness: 520, damping: 40, mass: 1 } as const;
const DROP = { type: "spring", stiffness: 420, damping: 34, mass: 1 } as const;
const LIFT = { type: "spring", stiffness: 520, damping: 32, mass: 1 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const listHeight = (count: number) => Math.max(ROW_H, count * PITCH - (PITCH - ROW_H));
export const pileTop = (count: number) => Math.max(0, (listHeight(count) - PILE_H) / 2);
export const pileY = (index: number, count: number) => pileTop(count) + Math.min(index, 2) * LAYER_DROP;
const pileScale = (index: number) => LAYER_W[Math.min(index, 2)] / ROW_W;
const pileAlpha = (index: number) => LAYER_ALPHA[Math.min(index, 3)];

export function slotFor(position: number, current: number, count: number, dir: 1 | -1) {
  const down = dir > 0 ? EARLY : 1 - EARLY;
  const up = dir < 0 ? EARLY : 1 - EARLY;
  let target = current;
  while (position - target > down && target < count - 1) target++;
  while (target - position > up && target > 0) target--;
  return target;
}

type Stop = { stop: () => void };
type Pose = {
  e: MotionValue<number>;
  idx: MotionValue<number>;
  slot: MotionValue<number>;
  ox: MotionValue<number>;
  oy: MotionValue<number>;
  rot: MotionValue<number>;
  lift: MotionValue<number>;
  z: MotionValue<number>;
  open?: Stop;
  slotAnim?: Stop;
  drop: Stop[];
  pick: Stop[];
};
type Sample = { t: number; x: number; y: number };
type Drag = {
  id: string;
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  scale: number;
  baseX: number;
  baseY: number;
  pick: number;
  live: boolean;
  target: number;
  dir: 1 | -1;
  turn: number;
  snapshot: string[];
  samples: Sample[];
  el: HTMLElement;
};

function velocityOf(samples: readonly Sample[]) {
  const last = samples[samples.length - 1];
  if (!last) return { x: 0, y: 0 };
  let first = last;
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > 100) break;
    first = samples[i];
  }
  const dt = (last.t - first.t) / 1000;
  return dt < 0.012 ? { x: 0, y: 0 } : { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
}

export function PileSort({ items = DEFAULT_ITEMS, onOrderChange, onOpenChange, className }: PileSortProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const callbacks = useRef({ onOrderChange, onOpenChange });
  useLayoutEffect(() => {
    reducedRef.current = reduced;
    callbacks.current = { onOrderChange, onOpenChange };
  });

  const [list] = useState(() => [...items]);
  const n = list.length;
  const [order, setOrderState] = useState<string[]>(() => list.map(item => item.id));
  const orderRef = useRef(order);
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);
  const byPersonRef = useRef(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const pickRef = useRef<{ id: string; snapshot: string[] } | null>(null);
  const [active, setActive] = useState(list[0]?.id ?? "");
  const [message, setMessage] = useState("");
  const draggedAt = useRef(-Infinity);
  const unlisten = useRef<(() => void) | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const pileButton = useRef<HTMLButtonElement>(null);
  const rowEls = useRef(new Map<string, HTMLLIElement>());
  const describedBy = useId();
  const listId = useId();

  const [poses] = useState(() => new Map<string, Pose>(list.map((item, i) => [item.id, {
    e: motionValue(0), idx: motionValue(i), slot: motionValue(i * PITCH),
    ox: motionValue(0), oy: motionValue(0), rot: motionValue(0), lift: motionValue(0), z: motionValue(n - i),
    drop: [], pick: [],
  }])));
  const pose = (id: string) => poses.get(id)!;
  const [fade] = useState(() => motionValue(1));
  const fadeAnim = useRef<Stop | undefined>(undefined);

  const labelOf = (id: string) => list.find(item => item.id === id)?.label ?? "";
  const position = (id: string) => `position ${orderRef.current.indexOf(id) + 1} of ${n}`;

  function setOrder(next: string[]) {
    orderRef.current = next;
    setOrderState(next);
    next.forEach((id, i) => pose(id).idx.set(i));
  }

  function layoutSlots(except?: string) {
    orderRef.current.forEach((id, i) => {
      if (id === except) return;
      const p = pose(id);
      const to = i * PITCH;
      p.slotAnim?.stop();
      if (p.slot.get() === to) return;
      if (reducedRef.current) p.slot.jump(to);
      else p.slotAnim = animate(p.slot, to, ROOM);
    });
    restack();
  }

  function restack() {
    orderRef.current.forEach((id, i) => {
      const p = pose(id);
      if (p.z.get() <= n) p.z.jump(n - i);
    });
  }

  function moveTo(order: readonly string[], id: string, index: number) {
    const rest = order.filter(other => other !== id);
    rest.splice(index, 0, id);
    return rest;
  }

  function pickUp(id: string) {
    const p = pose(id);
    p.pick.forEach(a => a.stop());
    p.drop.forEach(a => a.stop());
    p.drop = [];
    p.z.jump(n + 1);
    if (reducedRef.current) {
      p.pick = [animate(p.lift, 1, { duration: T_ENTER, ease: EASE_ENTER })];
      return;
    }
    p.pick = [animate(p.rot, TILT, LIFT), animate(p.lift, 1, LIFT)];
  }

  function putDown(id: string, velocity = { x: 0, y: 0 }) {
    const p = pose(id);
    p.pick.forEach(a => a.stop());
    p.pick = [];
    p.drop.forEach(a => a.stop());
    p.slotAnim?.stop();
    const to = orderRef.current.indexOf(id) * PITCH;
    const shown = p.slot.get() + p.oy.get();
    p.slot.jump(to);
    p.oy.jump(shown - to);
    const done = () => {
      if (p.oy.get() === 0 && p.ox.get() === 0 && p.drop.length) {
        p.z.jump(n - orderRef.current.indexOf(id));
        restack();
      }
    };
    if (reducedRef.current) {
      p.oy.jump(0);
      p.ox.jump(0);
      p.rot.jump(0);
      p.drop = [animate(p.lift, 0, { duration: T_EXIT, ease: EASE_EXIT })];
      p.z.jump(n - orderRef.current.indexOf(id));
      restack();
      return;
    }
    p.drop = [
      animate(p.oy, 0, { ...DROP, velocity: velocity.y, onComplete: done }),
      animate(p.ox, 0, { ...DROP, velocity: velocity.x, onComplete: done }),
      animate(p.rot, 0, DROP),
      animate(p.lift, 0, DROP),
    ];
  }

  function commit(id: string, before: readonly string[]) {
    const now = orderRef.current;
    if (now.some((other, i) => other !== before[i])) callbacks.current.onOrderChange?.([...now]);
    setMessage(`${labelOf(id)} dropped, ${position(id)}`);
  }

  function listScale() {
    const el = root.current;
    if (!el || !el.offsetWidth) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth || 1;
  }

  function releaseCapture(d: Drag) {
    try {
      if (d.trusted && d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
    } catch {
    }
  }

  function finish(keep: boolean, at?: number) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    unlisten.current?.();
    releaseCapture(d);
    if (!d.live) {
      const p = pose(d.id);
      if (p.ox.get() || p.oy.get() || p.slot.get() !== orderRef.current.indexOf(d.id) * PITCH) putDown(d.id);
      return;
    }
    setDragging(null);
    if (at !== undefined) draggedAt.current = at;
    if (!keep) {
      setOrder(d.snapshot);
      layoutSlots(d.id);
    }
    putDown(d.id, keep ? velocityOf(d.samples) : undefined);
    if (keep) commit(d.id, d.snapshot);
    else setMessage(`${labelOf(d.id)} back at ${position(d.id)}`);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLLIElement>, id: string) {
    if (event.button !== 0 || !openRef.current || pickRef.current) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      finish(false);
    }
    const p = pose(id);
    p.drop.forEach(a => a.stop());
    p.slotAnim?.stop();
    drag.current = {
      id, pointerId: event.pointerId, trusted, startX: event.clientX, startY: event.clientY, scale: listScale(),
      baseX: p.ox.get(), baseY: p.oy.get(), pick: p.slot.get(), live: false, dir: -1, turn: p.oy.get(),
      target: orderRef.current.indexOf(id), snapshot: [...orderRef.current], samples: [], el: event.currentTarget,
    };
    if (trusted) listenForRelease();
  }

  function move(d: Drag, clientX: number, clientY: number, t: number, buttons: number) {
    if (d.trusted && buttons === 0) {
      finish(true, t);
      return;
    }
    const dx = (clientX - d.startX) / d.scale;
    const dy = (clientY - d.startY) / d.scale;
    if (!d.live) {
      if (Math.hypot(dx, dy) < SLOP) return;
      d.live = true;
      setDragging(d.id);
      if (d.trusted) {
        try {
          d.el.setPointerCapture(d.pointerId);
        } catch {
        }
      }
      pickUp(d.id);
    }
    const p = pose(d.id);
    p.ox.set(d.baseX + dx);
    p.oy.set(d.baseY + dy);
    d.samples.push({ t, x: p.ox.get(), y: p.oy.get() });
    if (d.samples.length > 12) d.samples.shift();
    const oy = p.oy.get();
    if ((oy - d.turn) * d.dir > 0) d.turn = oy;
    else if (Math.abs(oy - d.turn) > TURN) {
      d.dir = d.dir > 0 ? -1 : 1;
      d.turn = oy;
    }
    const target = slotFor((d.pick + oy) / PITCH, d.target, n, d.dir);
    if (target !== d.target) {
      d.target = target;
      setOrder(moveTo(orderRef.current, d.id, target));
      layoutSlots(d.id);
    }
  }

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
    if (event.target !== event.currentTarget) return;
    if (d?.trusted && d.live && d.pointerId === event.pointerId) finish(true, event.timeStamp);
  }

  useEffect(() => {
    if (!dragging || !drag.current?.trusted) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && drag.current?.trusted) {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  function drop(cancel = false) {
    const pick = pickRef.current;
    if (!pick) return;
    pickRef.current = null;
    setPicked(null);
    if (cancel) {
      setOrder(pick.snapshot);
      layoutSlots(pick.id);
    }
    putDown(pick.id);
    if (cancel) setMessage(`${labelOf(pick.id)} back at ${position(pick.id)}`);
    else commit(pick.id, pick.snapshot);
  }

  function onRowKeyDown(event: ReactKeyboardEvent<HTMLLIElement>, id: string) {
    if (!openRef.current) return;
    const trusted = event.nativeEvent.isTrusted;
    const key = event.key;
    const holding = pickRef.current?.id === id;
    if (key === " " || key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (holding) {
        drop();
        return;
      }
      if (drag.current) return;
      pickRef.current = { id, snapshot: [...orderRef.current] };
      setPicked(id);
      pickUp(id);
      setMessage(`${labelOf(id)} picked up, ${position(id)}`);
    } else if (key === "ArrowUp" || key === "ArrowDown" || key === "Home" || key === "End") {
      event.preventDefault();
      const at = orderRef.current.indexOf(id);
      const to = key === "Home" ? 0 : key === "End" ? n - 1 : clamp(at + (key === "ArrowDown" ? 1 : -1), 0, n - 1);
      if (holding) {
        if (to === at) return;
        setOrder(moveTo(orderRef.current, id, to));
        layoutSlots();
        pose(id).z.jump(n + 1);
        setMessage(`${labelOf(id)}, ${position(id)}`);
        return;
      }
      const next = orderRef.current[to];
      if (next && next !== id && trusted) {
        setActive(next);
        rowEls.current.get(next)?.focus();
      }
    } else if (key === "Escape") {
      event.preventDefault();
      if (holding) drop(true);
      else close(trusted);
    }
  }

  function onRowBlur(id: string) {
    if (pickRef.current?.id === id) drop();
  }

  function setOpen(next: boolean, byPerson = false) {
    if (drag.current) finish(true);
    if (pickRef.current) drop();
    const changed = openRef.current !== next;
    openRef.current = next;
    byPersonRef.current = next && byPerson;
    setOpenState(next);
    if (changed) callbacks.current.onOpenChange?.(next);
    if (reducedRef.current) {
      fadeAnim.current?.stop();
      poses.forEach(p => p.open?.stop());
      fadeAnim.current = animate(fade, 0, {
        duration: T_EXIT * fade.get(), ease: EASE_EXIT,
        onComplete: () => {
          poses.forEach(p => p.e.jump(openRef.current ? 1 : 0));
          fadeAnim.current = animate(fade, 1, { duration: T_ENTER, ease: EASE_ENTER });
        },
      });
      return;
    }
    fadeAnim.current?.stop();
    fade.jump(1);
    orderRef.current.forEach((id, i) => {
      const p = pose(id);
      p.open?.stop();
      const v = p.e.get();
      const to = next ? 1 : 0;
      if (v === to && p.e.getVelocity() === 0) return;
      const moving = v > 0.001 && v < 0.999;
      const delay = moving ? 0 : (next ? i : n - 1 - i) * STAGGER;
      p.open = animate(p.e, to, { ...(next ? OPEN : CLOSE), delay, velocity: p.e.getVelocity() });
    });
  }

  function onPileClick(event: ReactMouseEvent) {
    if (openRef.current) return;
    const trusted = event.nativeEvent.isTrusted;
    setOpen(true, trusted);
    setActive(orderRef.current[0]);
    if (trusted && (event.detail === 0 || document.activeElement === pileButton.current)) {
      const first = orderRef.current[0];
      requestAnimationFrame(() => rowEls.current.get(first)?.focus());
    }
  }

  function close(moveFocus: boolean) {
    if (!openRef.current) return;
    const hadFocus = root.current?.contains(document.activeElement) ?? false;
    setOpen(false);
    if (moveFocus && hadFocus) pileButton.current?.focus();
  }

  function onEmptyClick(event: ReactMouseEvent) {
    if (event.timeStamp - draggedAt.current < 300) return;
    close(event.nativeEvent.isTrusted);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!event.isTrusted || !byPersonRef.current) return;
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  });

  useEffect(() => () => {
    fadeAnim.current?.stop();
    poses.forEach(p => {
      p.open?.stop();
      p.slotAnim?.stop();
      p.drop.forEach(a => a.stop());
      p.pick.forEach(a => a.stop());
    });
  }, [poses]);

  const height = listHeight(n);
  const top = pileTop(n);
  const first = labelOf(order[0]);
  return (
    <div
      ref={root}
      data-pile-sort=""
      data-open={open ? "" : undefined}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: ROW_W, height }}
    >
      <div
        aria-hidden
        data-part="empty"
        onClick={onEmptyClick}
        className={cn("absolute", open ? "cursor-default" : "pointer-events-none")}
        style={{ inset: -MARGIN }}
      />
      <motion.ul
        id={listId}
        aria-label="Items"
        aria-hidden={open ? undefined : true}
        className="absolute inset-0"
        style={{ opacity: fade }}
      >
        {list.map(item => (
          <Row
            key={item.id}
            item={item}
            pose={pose(item.id)}
            count={n}
            index={order.indexOf(item.id)}
            open={open}
            active={active === item.id}
            dragging={dragging === item.id}
            picked={picked === item.id}
            describedBy={describedBy}
            setEl={el => {
              if (el) rowEls.current.set(item.id, el);
              else rowEls.current.delete(item.id);
            }}
            onPointerDown={e => onPointerDown(e, item.id)}
            onPointerMove={onPointerMove}
            onPointerUp={e => { if (ours(e)) finish(true, e.timeStamp); }}
            onPointerCancel={e => { if (ours(e)) finish(false); }}
            onLostPointerCapture={onLostPointerCapture}
            onKeyDown={e => onRowKeyDown(e, item.id)}
            onFocus={() => setActive(item.id)}
            onBlur={() => onRowBlur(item.id)}
          />
        ))}
      </motion.ul>
      <button
        ref={pileButton}
        type="button"
        data-part="pile"
        aria-expanded={open}
        aria-controls={listId}
        aria-hidden={open ? true : undefined}
        tabIndex={open ? -1 : 0}
        aria-label={n > 1 ? `${first} and ${n - 1} more` : first}
        onClick={onPileClick}
        onMouseDown={e => e.preventDefault()}
        className={cn(
          "absolute left-0 rounded-[20px] outline-none",
          "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary",
          open ? "pointer-events-none" : "cursor-pointer",
        )}
        style={{ top, width: ROW_W, height: ROW_H + 2 * LAYER_DROP, zIndex: n + 2 }}
      />
      <span id={describedBy} className="sr-only">
        Press Space to pick up, arrow keys to move, Space to drop, Escape to cancel.
      </span>
      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
}

function Row({
  item, pose, count, index, open, active, dragging, picked, describedBy, setEl,
  onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onKeyDown, onFocus, onBlur,
}: {
  item: PileSortItem;
  pose: Pose;
  count: number;
  index: number;
  open: boolean;
  active: boolean;
  dragging: boolean;
  picked: boolean;
  describedBy: string;
  setEl: (el: HTMLLIElement | null) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLLIElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLLIElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
}) {
  const { e, idx, slot, ox, oy, rot, lift, z } = pose;
  const t = () => clamp(e.get(), 0, 1);
  const y = useTransform(() => lerp(pileY(idx.get(), count), slot.get(), e.get()) + oy.get());
  const sx = useTransform(() => lerp(pileScale(idx.get()), 1, t()));
  const surfaceAlpha = useTransform(() => lerp(pileAlpha(idx.get()), 1, t()));
  const contentAlpha = useTransform(() => (idx.get() === 0 ? 1 : clamp((e.get() - 0.4) / 0.5, 0, 1)));
  const contentX = useTransform(() => ((1 - sx.get()) * ROW_W) / 2);
  const countAlpha = useTransform(() => (idx.get() === 0 ? clamp(1 - e.get() * 2.5, 0, 1) : 0));

  return (
    <motion.li
      ref={setEl}
      data-row={item.id}
      data-dragging={dragging ? "" : undefined}
      data-picked={picked ? "" : undefined}
      tabIndex={open ? (active ? 0 : -1) : -1}
      aria-roledescription="sortable item"
      aria-posinset={index + 1}
      aria-setsize={count}
      aria-describedby={describedBy}
      aria-label={item.label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      onMouseDown={ev => ev.preventDefault()}
      className={cn(
        "absolute top-0 left-0 rounded-[20px] outline-none",
        "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary",
        open ? (dragging ? "cursor-grabbing touch-none" : "cursor-grab touch-none") : "pointer-events-none",
      )}
      style={{ width: ROW_W, height: ROW_H, x: ox, y, rotate: rot, zIndex: z }}
    >
      <motion.span aria-hidden className="absolute inset-0" style={{ scaleX: sx, opacity: surfaceAlpha }}>
        <motion.span data-part="lift" className="absolute inset-0 rounded-[20px]"
          style={{ opacity: lift, boxShadow: "0 14px 28px 0 rgb(0 0 0 / 0.22)" }} />
        <span data-part="surface" className="absolute inset-0 rounded-[20px] bg-dl-canvas"
          style={{ boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.05), 0 8px 22px 0 rgb(0 0 0 / 0.08)" }} />
      </motion.span>
      <motion.span aria-hidden data-part="content" className="relative flex h-full items-center gap-[14px] px-[18px]"
        style={{ opacity: contentAlpha, x: contentX }}>
        <span className="mx-0.5 size-5 shrink-0 rounded-[7px]" style={{ backgroundColor: item.tint }} />
        <span className="text-[17px] leading-[21px] font-semibold whitespace-nowrap text-dl-ink-primary">{item.label}</span>
      </motion.span>
      <motion.span aria-hidden data-part="count"
        className="absolute top-0 flex h-full w-9 items-center justify-center text-[17px] font-semibold text-dl-ink-muted tabular-nums"
        style={{ left: 240, opacity: countAlpha }}>
        {count}
      </motion.span>
    </motion.li>
  );
}
