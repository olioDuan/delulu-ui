"use client";

import { AnimatePresence, animate, motion, motionValue, type MotionValue } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";
import { marble } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type LaneRelayLane = { id: string; title: string };
export type LaneRelayCard = { id: string; title: string; lane: string; who?: string };
export type LaneRelayMove = { card: string; from: string; to: string; index: number };

export interface LaneRelayProps {
  /** The columns, left to right. */
  lanes?: readonly LaneRelayLane[];
  /** Cards in board order; each lane lists its cards in the order they appear here. */
  defaultCards?: readonly LaneRelayCard[];
  /** The lane whose cards wear the green check. Defaults to the last lane. */
  doneLane?: string;
  onCardsChange?: (cards: LaneRelayCard[]) => void;
  onMove?: (move: LaneRelayMove) => void;
  className?: string;
}

export const DEFAULT_LANES: readonly LaneRelayLane[] = [
  { id: "next", title: "Next" },
  { id: "now", title: "Now" },
  { id: "done", title: "Done" },
];
export const DEFAULT_CARDS: readonly LaneRelayCard[] = [
  { id: "copy", title: "Copy edits", lane: "next", who: "Mena" },
  { id: "dark", title: "Dark mode", lane: "next", who: "Theo" },
  { id: "search", title: "Search", lane: "now", who: "Mina" },
  { id: "login", title: "Login", lane: "done", who: "Ana" },
];

const LANE_W = 124;
const STEP = 138;
const HEAD = 32;
const CARD_H = 48;
const ROW = 56;
const TILT = 3.5;
const KEY_LIFT = -6;

const DROP = { type: "spring", visualDuration: T_TRAVEL, bounce: 0.2 } as const;
const TRAVEL = { duration: T_TRAVEL, ease: EASE_TRAVEL } as const;
const CLOSE = { duration: T_TRAVEL * 1.6, ease: EASE_TRAVEL } as const;
const TAP_SLOP = 4;
const HOP = { rise: 6, reach: 8, up: 0.18 } as const;
const HOP_DOWN = { type: "spring", visualDuration: 0.26, bounce: 0.35 } as const;
const TILT_SPRING = { type: "spring", stiffness: 380, damping: 26 } as const;

type Kind = "drop" | "travel" | "close" | "hop";
type Carry = { id: string; from: string; lane: string; index: number; mode: "pointer" | "keyboard" };
type CardMotion = { x: MotionValue<number>; y: MotionValue<number>; rotate: MotionValue<number> };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
type Hops = Readonly<Record<string, "up" | "down">>;
const without = (hops: Hops, id: string): Hops =>
  id in hops ? Object.fromEntries(Object.entries(hops).filter(([key]) => key !== id)) : hops;
const slotY = (index: number) => HEAD + index * ROW;

export function moveCard(cards: readonly LaneRelayCard[], id: string, lane: string, index: number): LaneRelayCard[] {
  const card = cards.find(c => c.id === id);
  if (!card) return [...cards];
  const rest = cards.filter(c => c.id !== id);
  const members = rest.filter(c => c.lane === lane);
  const moved = { ...card, lane };
  if (index < members.length) {
    rest.splice(rest.indexOf(members[index]), 0, moved);
  } else if (members.length) {
    rest.splice(rest.indexOf(members[members.length - 1]) + 1, 0, moved);
  } else {
    rest.push(moved);
  }
  return rest;
}

function layout(lanes: readonly LaneRelayLane[], cards: readonly LaneRelayCard[], carry: Carry | null) {
  const slots = new Map<string, { x: number; y: number }>();
  lanes.forEach((lane, li) => {
    const members = cards.filter(c => c.lane === lane.id && c.id !== carry?.id);
    members.forEach((card, i) => {
      const row = carry && carry.lane === lane.id && i >= carry.index ? i + 1 : i;
      slots.set(card.id, { x: li * STEP, y: slotY(row) });
    });
  });
  if (carry) {
    const li = Math.max(0, lanes.findIndex(l => l.id === carry.lane));
    slots.set(carry.id, { x: li * STEP, y: slotY(carry.index) });
  }
  return slots;
}

function Roll({ value, reduced }: { value: number; reduced: boolean }) {
  const [previous, setPrevious] = useState(value);
  const [dir, setDir] = useState(1);
  if (previous !== value) {
    setPrevious(value);
    setDir(value > previous ? 1 : -1);
  }
  const chars = Array.from(String(value));
  const offset = reduced ? "0%" : "70%";
  return chars.map((char, index) => (
    <span key={chars.length - index} className="inline-grid overflow-hidden align-top">
      <AnimatePresence initial={false} custom={dir}>
        <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
          variants={{
            from: (d: number) => ({ y: d >= 0 ? offset : "-" + offset, opacity: 0 }),
            to: { y: "0%", opacity: 1 },
            away: (d: number) => ({ y: d >= 0 ? "-" + offset : offset, opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }),
          }}
          initial="from" animate="to" exit="away"
          transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  ));
}

function Check({ show, reduced }: { show: boolean; reduced: boolean }) {
  return (
    <motion.span aria-hidden="true" data-check={show ? "on" : "off"}
      className="pointer-events-none absolute top-[15px] left-[94px] grid size-[18px] place-items-center rounded-full bg-dl-success"
      initial={false}
      animate={show ? { scale: 1, opacity: 1 } : { scale: reduced ? 1 : 0.3, opacity: 0 }}
      transition={show ? { duration: reduced ? T_ENTER : T_MICRO, ease: reduced ? EASE_ENTER : easeMicro } : { duration: T_EXIT, ease: EASE_EXIT }}>
      <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
        <path d="M9.16667 2.75L4.125 7.79167L1.83333 5.5" stroke="white" strokeWidth="1.375" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </motion.span>
  );
}

function Slot({ at, visible, reduced }: { at: { x: number; y: number }; visible: boolean; reduced: boolean }) {
  const [mv] = useState(() => ({ x: motionValue(at.x), y: motionValue(at.y) }));
  const wasVisible = useRef(false);
  useEffect(() => {
    if (!visible) {
      wasVisible.current = false;
      return;
    }
    if (!wasVisible.current || reduced) {
      wasVisible.current = true;
      mv.x.set(at.x);
      mv.y.set(at.y);
      return;
    }
    const a = animate(mv.x, at.x, TRAVEL);
    const b = animate(mv.y, at.y, TRAVEL);
    return () => {
      a.stop();
      b.stop();
    };
  }, [at.x, at.y, visible, reduced, mv]);
  return (
    <motion.span aria-hidden="true" data-slot={visible ? "on" : "off"}
      className="pointer-events-none absolute top-0 left-0 z-0 rounded-[14px] border-[1.5px] border-dl-hairline-strong"
      style={{ x: mv.x, y: mv.y, width: LANE_W, height: CARD_H }}
      initial={false}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={visible ? { duration: T_ENTER, ease: EASE_ENTER } : { duration: T_EXIT, ease: EASE_EXIT }} />
  );
}

function Card({
  card, mv, at, kind, driven, lifted, raised, landing, checked, top, label, hintId, reduced,
  onLanded, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onKeyDown, onBlur,
}: {
  card: LaneRelayCard;
  mv: CardMotion;
  at: { x: number; y: number };
  kind: Kind;
  driven: boolean;
  lifted: boolean;
  raised: boolean;
  landing: boolean;
  checked: boolean;
  top: boolean;
  label: string;
  hintId: string;
  reduced: boolean;
  onLanded: (id: string) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>, id: string) => void;
  onBlur: (id: string) => void;
}) {
  const kindRef = useRef(kind);
  const landed = useRef(onLanded);
  useLayoutEffect(() => {
    kindRef.current = kind;
    landed.current = onLanded;
  });

  useEffect(() => {
    if (driven) return;
    if (reduced) {
      mv.x.set(at.x);
      mv.y.set(at.y);
      landed.current(card.id);
      return;
    }
    const transition = kindRef.current === "drop" ? DROP : kindRef.current === "hop" ? HOP_DOWN : kindRef.current === "close" ? CLOSE : TRAVEL;
    let left = 2;
    const done = () => {
      left -= 1;
      if (left === 0) landed.current(card.id);
    };
    const a = animate(mv.x, at.x, { ...transition, onComplete: done });
    const b = animate(mv.y, at.y, { ...transition, onComplete: done });
    return () => {
      a.stop();
      b.stop();
    };
  }, [at.x, at.y, driven, reduced, mv, card.id]);

  return (
    <motion.button type="button" data-card={card.id} data-lane={card.lane} data-lifted={lifted || undefined}
      aria-label={label} aria-describedby={hintId} aria-pressed={lifted}
      className={cn(
        "absolute top-0 left-0 flex h-12 w-[124px] cursor-grab touch-none items-center rounded-[14px] bg-dl-canvas px-[14px] text-left select-none dl-focus-ring",
        "text-[14px] leading-[17px] font-medium text-dl-ink-primary",
        (lifted || raised) && "cursor-grabbing",
        lifted || landing || top ? "z-20" : "z-10",
      )}
      style={{
        x: mv.x, y: mv.y, rotate: mv.rotate,
        boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.05), 0 8px 11px rgb(0 0 0 / 0.08)",
      }}
      onPointerDown={e => onPointerDown(e, card.id)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={e => onKeyDown(e, card.id)}
      onBlur={() => onBlur(card.id)}>
      <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{ boxShadow: "0 18px 17px rgb(0 0 0 / 0.18)" }}
        initial={false}
        animate={{ opacity: lifted || raised ? 1 : 0 }}
        transition={lifted || raised ? { duration: T_ENTER, ease: EASE_ENTER } : { duration: T_TRAVEL, ease: EASE_EXIT }} />
      <span className="relative whitespace-nowrap">{card.title}</span>
      {card.who && (
        <motion.span aria-hidden="true" className="pointer-events-none absolute top-[15px] left-[94px] size-[18px] rounded-full" style={{ backgroundImage: marble(card.who) }}
          initial={false} animate={{ opacity: checked ? 0 : 1 }} transition={{ duration: checked ? T_EXIT : T_ENTER, delay: checked && !reduced ? 0.06 : 0 }} />
      )}
      <Check show={checked} reduced={reduced} />
    </motion.button>
  );
}

type Drag = {
  id: string;
  mode: "pointer" | "keyboard";
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  baseX: number;
  baseY: number;
  lastX: number;
  dir: number;
  scale: number;
  origin: { lane: string; index: number };
  started: boolean;
  detach?: () => void;
};

export function LaneRelay({
  lanes = DEFAULT_LANES, defaultCards = DEFAULT_CARDS, doneLane, onCardsChange, onMove,
  className,
}: LaneRelayProps) {
  const reduced = useReducedMotion();
  const done = doneLane ?? lanes[lanes.length - 1]?.id;
  const [cards, setCards] = useState<LaneRelayCard[]>(() => [...defaultCards]);
  const [order] = useState(() => defaultCards.map(c => c.id));
  const [carry, setCarryState] = useState<Carry | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [hops, setHops] = useState<Hops>({});
  const [landing, setLanding] = useState<string | null>(null);
  const [top, setTop] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [rows] = useState(() => Math.max(1, ...lanes.map(l => defaultCards.filter(c => c.lane === l.id).length)));

  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const rising = useRef(new Map<string, () => void>());
  const carryRef = useRef<Carry | null>(null);
  const cardsRef = useRef(cards);
  useLayoutEffect(() => {
    cardsRef.current = cards;
  });
  const [motions] = useState(() => new Map<string, CardMotion>());
  const hintId = useId();

  const setCarry = (next: Carry | null) => {
    carryRef.current = next;
    setCarryState(next);
  };

  const slots = useMemo(() => layout(lanes, cards, carry), [lanes, cards, carry]);
  const slotOf = (id: string) => slots.get(id) ?? { x: 0, y: HEAD };

  function motionFor(id: string) {
    let mv = motions.get(id);
    if (!mv) {
      const at = slotOf(id);
      mv = { x: motionValue(at.x), y: motionValue(at.y), rotate: motionValue(0) };
      motions.set(id, mv);
    }
    return mv;
  }

  const laneTitle = (id: string) => lanes.find(l => l.id === id)?.title ?? id;
  const membersOf = (list: readonly LaneRelayCard[], lane: string, except?: string) =>
    list.filter(c => c.lane === lane && c.id !== except);

  function tilt(id: string, dir: number) {
    const mv = motions.get(id);
    if (!mv) return;
    if (reduced) mv.rotate.set(0);
    else animate(mv.rotate, dir * TILT, TILT_SPRING);
  }

  function endHop(id: string) {
    rising.current.get(id)?.();
    rising.current.delete(id);
    setHops(all => without(all, id));
  }

  function hop(d: Drag) {
    const { id } = d;
    const mv = motionFor(id);
    const li = Math.max(0, lanes.findIndex(l => l.id === d.origin.lane));
    const dir = lanes.length < 2 ? 0 : li === lanes.length - 1 ? -1 : 1;
    const up = { duration: HOP.up, ease: EASE_ENTER };
    const moves = reduced ? [] : [
      animate(mv.x, li * STEP + dir * HOP.reach, up),
      animate(mv.y, slotY(d.origin.index) - HOP.rise, up),
      animate(mv.rotate, dir * TILT, up),
    ];
    const timer = window.setTimeout(() => {
      rising.current.delete(id);
      setHops(all => ({ ...all, [id]: "down" }));
      if (!reduced) animate(mv.rotate, 0, HOP_DOWN);
    }, HOP.up * 1000);
    rising.current.set(id, () => {
      window.clearTimeout(timer);
      moves.forEach(move => move.stop());
    });
    setHops(all => ({ ...all, [id]: "up" }));
  }

  function lift(id: string, mode: Carry["mode"], init: Partial<Drag> = {}) {
    const card = cardsRef.current.find(c => c.id === id);
    if (!card) return null;
    const mv = motionFor(id);
    const index = membersOf(cardsRef.current, card.lane).findIndex(c => c.id === id);
    endHop(id);
    if (mode === "pointer") {
      mv.x.stop();
      mv.y.stop();
      mv.rotate.stop();
    } else tilt(id, 0);
    const d: Drag = {
      id, mode, pointerId: -1, trusted: true, startX: 0, startY: 0,
      baseX: mv.x.get(), baseY: mv.y.get(), lastX: mv.x.get(), dir: 0, scale: 1,
      origin: { lane: card.lane, index }, started: mode === "keyboard", ...init,
    };
    drag.current = d;
    setLanding(null);
    setTop(id);
    if (mode === "pointer") setPressed(id);
    else setCarry({ id, from: card.lane, lane: card.lane, index, mode });
    return d;
  }

  function finish(commit: boolean, announce = true) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach?.();
    if (!d.started) {
      setPressed(null);
      if (commit) hop(d);
      else tilt(d.id, 0);
      return;
    }
    const target = commit && carryRef.current ? carryRef.current : { ...d.origin };
    const list = cardsRef.current;
    const card = list.find(c => c.id === d.id);
    const next = moveCard(list, d.id, target.lane, target.index);
    const changed = next.some((c, i) => c.id !== list[i]?.id || c.lane !== list[i]?.lane);
    tilt(d.id, 0);
    setCarry(null);
    setLanding(d.id);
    if (changed) {
      cardsRef.current = next;
      setCards(next);
      onCardsChange?.(next);
      onMove?.({ card: d.id, from: d.origin.lane, to: target.lane, index: target.index });
    }
    if (!announce || !card) return;
    const count = membersOf(next, target.lane).length;
    if (!commit) setMessage(`${card.title} returned to ${laneTitle(d.origin.lane)}`);
    else if (changed) setMessage(`${card.title} moved to ${laneTitle(target.lane)}, ${target.index + 1} of ${count}`);
    else if (d.mode === "keyboard") setMessage(`${card.title} dropped in ${laneTitle(target.lane)}`);
  }

  function boardScale() {
    const el = board.current;
    if (!el || !el.offsetWidth) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth || 1;
  }

  function follow(clientX: number, clientY: number) {
    const d = drag.current;
    if (!d || d.mode !== "pointer") return;
    const mv = motionFor(d.id);
    const x = d.baseX + (clientX - d.startX) / d.scale;
    const y = d.baseY + (clientY - d.startY) / d.scale;
    mv.x.set(x);
    mv.y.set(y);
    if (!d.started) {
      if (Math.hypot(clientX - d.startX, clientY - d.startY) <= TAP_SLOP * d.scale) return;
      d.started = true;
      setPressed(null);
      tilt(d.id, 0);
      setCarry({ id: d.id, from: d.origin.lane, lane: d.origin.lane, index: d.origin.index, mode: "pointer" });
    }
    const dx = x - d.lastX;
    d.lastX = x;
    if (Math.abs(dx) > 0.6 && Math.sign(dx) !== d.dir) {
      d.dir = Math.sign(dx);
      tilt(d.id, d.dir);
    }
    const li = clamp(Math.round(x / STEP), 0, lanes.length - 1);
    const lane = lanes[li].id;
    const index = clamp(Math.round((y - HEAD) / ROW), 0, membersOf(cardsRef.current, lane, d.id).length);
    const current = carryRef.current;
    if (current && (current.lane !== lane || current.index !== index)) setCarry({ ...current, lane, index });
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {},
    end: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = {
      move: e => {
        if (drag.current?.pointerId === e.pointerId) follow(e.clientX, e.clientY);
      },
      end: (e, cancel) => {
        if (drag.current?.pointerId === e.pointerId) finish(!cancel);
      },
    };
  });

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      finish(false, false);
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
    lift(id, "pointer", {
      pointerId: event.pointerId, trusted, startX: event.clientX, startY: event.clientY, scale: boardScale(), detach,
    });
  }

  const synthetic = (e: ReactPointerEvent) =>
    !e.nativeEvent.isTrusted && drag.current !== null && !drag.current.trusted && drag.current.pointerId === e.pointerId;
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(e)) follow(e.clientX, e.clientY);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(e)) finish(true);
  };
  const onPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(e)) finish(false, false);
  };

  useEffect(() => {
    if (carry?.mode !== "pointer" && pressed === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && drag.current?.trusted) finish(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const stops = rising.current;
    return () => {
      drag.current?.detach?.();
      stops.forEach(stop => stop());
    };
  }, []);

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, id: string) {
    const d = drag.current;
    if (d && d.mode === "pointer") {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
      return;
    }
    const pick = event.key === " " || event.key === "Enter";
    if (!d) {
      if (!pick) return;
      event.preventDefault();
      if (event.repeat) return;
      const card = cardsRef.current.find(c => c.id === id);
      if (lift(id, "keyboard") && card) setMessage(`${card.title} lifted. Arrow keys move it, Space drops it, Escape cancels.`);
      return;
    }
    if (d.id !== id) return;
    if (pick) {
      event.preventDefault();
      if (!event.repeat) finish(true);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
      return;
    }
    const current = carryRef.current;
    if (!current) return;
    let li = lanes.findIndex(l => l.id === current.lane);
    let index = current.index;
    if (event.key === "ArrowLeft") li -= 1;
    else if (event.key === "ArrowRight") li += 1;
    else if (event.key === "ArrowUp") index -= 1;
    else if (event.key === "ArrowDown") index += 1;
    else return;
    event.preventDefault();
    li = clamp(li, 0, lanes.length - 1);
    const lane = lanes[li].id;
    const count = membersOf(cardsRef.current, lane, id).length;
    index = clamp(index, 0, count);
    if (lane === current.lane && index === current.index) return;
    if (lane !== current.lane) tilt(id, li > lanes.findIndex(l => l.id === current.lane) ? 1 : -1);
    setCarry({ ...current, lane, index });
    setMessage(`${laneTitle(lane)}, ${index + 1} of ${count + 1}`);
  }

  function onBlur(id: string) {
    if (drag.current?.mode === "keyboard" && drag.current.id === id) finish(false);
  }

  const onLanded = (id: string) => {
    setLanding(current => (current === id ? null : current));
    setHops(all => (all[id] === "down" ? without(all, id) : all));
  };

  const counts = lanes.map(l => cards.filter(c => c.lane === l.id).length);
  const width = lanes.length * LANE_W + (lanes.length - 1) * (STEP - LANE_W);
  const height = HEAD + rows * ROW;

  return (
    <div className={cn("relative font-sans", className)} data-lane-relay="">
      <div ref={board} role="group" aria-label="Board" className="relative" style={{ width, height }}>
        {lanes.map((lane, li) => (
          <div key={lane.id} className="absolute top-0 flex items-center gap-1.5 text-[14px] leading-[17px] whitespace-nowrap"
            style={{ left: li * STEP + 2 }}>
            <span className="font-semibold text-dl-ink-primary">{lane.title}</span>
            <span aria-hidden="true" className="text-dl-ink-faint tabular-nums"><Roll value={counts[li]} reduced={reduced} /></span>
            <span className="sr-only">{counts[li]}</span>
          </div>
        ))}
        <Slot at={carry ? slotOf(carry.id) : { x: 0, y: HEAD }} visible={carry !== null} reduced={reduced} />
        {order.map(id => {
          const card = cards.find(c => c.id === id);
          if (!card) return null;
          const lifted = carry?.id === card.id;
          const keyboard = lifted && carry?.mode === "keyboard";
          const at = slotOf(card.id);
          const lane = membersOf(cards, card.lane);
          const raised = pressed === card.id || hops[card.id] === "up";
          const kind: Kind = landing === card.id ? "drop" : hops[card.id] === "down" ? "hop"
            : carry && !lifted && card.lane === carry.from && carry.lane !== carry.from ? "close" : "travel";
          return (
            <Card key={card.id} card={card} mv={motionFor(card.id)}
              at={keyboard && !reduced ? { x: at.x, y: at.y + KEY_LIFT } : at}
              kind={kind} driven={raised || (lifted && carry?.mode === "pointer")} lifted={lifted} raised={raised} landing={landing === card.id}
              checked={card.lane === done && !lifted && landing !== card.id} top={top === card.id}
              label={`${card.title}, ${card.who ? `${card.who}, ` : ""}${laneTitle(card.lane)}, ${lane.indexOf(card) + 1} of ${lane.length}`}
              hintId={hintId} reduced={reduced}
              onLanded={onLanded} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
              onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onKeyDown={onKeyDown} onBlur={onBlur} />
          );
        })}
      </div>
      <span id={hintId} className="sr-only">Press Space to pick up, arrow keys to move, Space to drop</span>
      <span role="status" aria-live="polite" className="sr-only">{message}</span>
    </div>
  );
}
