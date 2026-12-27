"use client";

import { animate, motion, useMotionValue, type AnimationPlaybackControls } from "motion/react";
import {
  Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type PointerEvent,
} from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { marble } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { compose, rewrite, applyEdit, removed, words as splitWords, type Slot, type Word } from "./draft-tuner/text";

const TRACK = 118;
const THUMB = 22;
const BLEED = 48;
const RECEIPT = { w: 340, h: 60, r: 20 };
const CARD_R = 22;
export const SETTLE_MS = 1100;
export const UNDO_MS = 4000;

export interface DraftStop {
  /** Where the stop sits along the track, 0 to 1. */
  at: number;
  slots: string[];
}

export const DEFAULT_STOPS: DraftStop[] = [
  {
    at: 0,
    slots: [
      "Hi Mina, the invoice is still open.",
      "Could you look this week?",
    ],
  },
  {
    at: 0.4746,
    slots: [
      "Hi Mina, the invoice from November is still open.",
      "Could you take a look this week?",
    ],
  },
  {
    at: 1,
    slots: [
      "Hi Mina, hope the move went well. The invoice from November is still open.",
      "No rush, but could you take a look this week?",
    ],
  },
];

export interface DraftTunerProps {
  recipient?: { name: string };
  stops?: DraftStop[];
  /** Index into `stops` the card starts on. Defaults to the stop nearest the middle of the track. */
  defaultStop?: number;
  /** How long Undo stays after sending. Delivery happens when it ends. */
  undoMs?: number;
  /** Called when the undo window has closed, with the email as it was sent. */
  onSend?: (body: string) => void;
  onUndo?: () => void;
}

type Snap = {
  root: DOMRect;
  body: DOMRect;
  row: DOMRect;
  words: Map<number, DOMRect>;
  clip: { top: number; bottom: number };
  slide: boolean;
};
type Ghost = { id: number; text: string; x: number; y: number };

const inset = (top: number, side: number, bottom: number, r: number) =>
  `inset(${top}px ${side}px ${bottom}px ${side}px round ${r}px)`;
const cardClip = (layer: 0 | 1, top = BLEED, bottom = BLEED) =>
  inset(top + layer, layer, bottom + layer, CARD_R - layer);
const pillClip = (fold: number, layer: 0 | 1) =>
  inset(BLEED + fold + layer, (388 - RECEIPT.w) / 2 + layer, BLEED + fold + layer, RECEIPT.r - layer);
const readClip = (el: HTMLElement | null) => {
  const m = el && /inset\(\s*(-?[\d.]+)px\s+[-\d.]+px\s+(-?[\d.]+)px/.exec(getComputedStyle(el).clipPath || "");
  return m ? { top: Number(m[1]), bottom: Number(m[2]) } : { top: BLEED, bottom: BLEED };
};
const running = (el: Element) =>
  el.getAnimations?.().filter(a => !("transitionProperty" in a)) ?? [];
const play = (el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
  if (!el || typeof el.animate !== "function") return;
  el.animate(keyframes, { fill: "none", ...options });
};
const fromTo = (dx: number, dy: number) => [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0px, 0px)" }];
const ms = (s: number) => Math.round(s * 1000);
const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
const middleStop = (stops: DraftStop[]) =>
  stops.reduce((best, s, i) => (Math.abs(s.at - 0.5) < Math.abs(stops[best].at - 0.5) ? i : best), 0);

function Tone({ on, inks, children }: { on: number; inks: string[]; children: string }) {
  return (
    <span className="relative inline-grid">
      {inks.map((ink, i) => (
        <span key={ink} aria-hidden={i > 0 || undefined} className={"col-start-1 row-start-1 transition-opacity duration-[var(--dl-motion-enter)] " + ink}
          style={{ opacity: i === on ? 1 : 0 }}>{children}</span>
      ))}
    </span>
  );
}

export function DraftTuner({
  recipient = { name: "Mina Park" },
  stops = DEFAULT_STOPS,
  defaultStop: startStop,
  undoMs = UNDO_MS,
  onSend,
  onUndo,
}: DraftTunerProps) {
  const reduced = useReducedMotion();
  const defaultStop = startStop ?? middleStop(stops);
  const slotsFor = (index: number, keep: readonly Slot[] = []): Slot[] =>
    stops[index].slots.map((text, k) => (keep[k]?.edited ? { ...keep[k] } : { text, edited: false }));

  const [stop, setStop] = useState(defaultStop);
  const stopRef = useRef(defaultStop);
  const [slots, setSlots] = useState<Slot[]>(() => slotsFor(defaultStop));
  const slotsRef = useRef(slots);
  const [list, setList] = useState<Word[]>(() =>
    splitWords(compose(slots)).map((text, id) => ({ id, text, tone: "settled" as const })));
  const ids = useRef(list.length);
  const nextId = () => ids.current++;
  const listRef = useRef(list);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [sent, setSent] = useState(false);
  const [fold, setFold] = useState(0);
  const [undoable, setUndoable] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const avatar = useRef<HTMLSpanElement>(null);
  const ghostLayer = useRef<HTMLSpanElement>(null);
  const surface = useRef<(HTMLElement | null)[]>([null, null]);
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const wordEls = useRef(new Map<number, HTMLElement>());
  const pending = useRef<Snap | null>(null);
  const pendingGhosts = useRef<Ghost[]>([]);
  const settleTimer = useRef<number | undefined>(undefined);
  const ghostTimer = useRef<number | undefined>(undefined);
  const undoTimer = useRef<number | undefined>(undefined);
  const x = useMotionValue(stops[defaultStop].at * TRACK);
  const glide = useRef<AnimationPlaybackControls | null>(null);
  const gesture = useRef<{
    id: number; trusted: boolean; grab: number; stop: number; from: number; last: { x: number; t: number }; speed: number;
  } | null>(null);

  const scale = () => {
    const el = root.current;
    return el && el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth || 1 : 1;
  };

  const capture = (slide: boolean) => {
    const el = root.current;
    if (!el) return;
    const map = new Map<number, DOMRect>();
    wordEls.current.forEach((w, id) => map.set(id, w.getBoundingClientRect()));
    pending.current = {
      root: el.getBoundingClientRect(),
      body: body.current!.getBoundingClientRect(),
      row: row.current!.getBoundingClientRect(),
      words: map,
      clip: readClip(surface.current[0]),
      slide,
    };
  };

  const settle = useCallback(() => {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const next = listRef.current.map(w => (w.tone === "settled" ? w : { ...w, tone: "settled" as const }));
      listRef.current = next;
      setList(next);
      setNotice(compose(slotsRef.current));
    }, SETTLE_MS);
  }, []);

  const commit = (nextSlots: Slot[], slide: boolean) => {
    const before = listRef.current;
    capture(slide);
    const next = rewrite(before, compose(nextSlots), nextId, slide ? "diff" : "settled");
    if (slide && !reduced) {
      const snap = pending.current;
      pendingGhosts.current = snap
        ? removed(before, next).flatMap(w => {
            const r = snap.words.get(w.id);
            return r ? [{ id: w.id, text: w.text, x: r.left - snap.body.left, y: r.top - snap.body.top }] : [];
          })
        : [];
    } else pendingGhosts.current = [];
    slotsRef.current = nextSlots;
    listRef.current = next;
    setSlots(nextSlots);
    setList(next);
    if (slide) settle();
    else window.clearTimeout(settleTimer.current);
  };

  const selectStop = (index: number) => {
    if (index === stopRef.current) return;
    stopRef.current = index;
    setStop(index);
    const next = slotsFor(index, slotsRef.current);
    if (compose(next) === compose(slotsRef.current)) {
      slotsRef.current = next;
      setSlots(next);
      return;
    }
    commit(next, true);
  };

  useLayoutEffect(() => {
    const snap = pending.current;
    pending.current = null;
    const el = root.current;
    if (!snap || !el || reduced) {
      pendingGhosts.current = [];
      return;
    }
    const cancel = (node: Element | null) => node && running(node).forEach(a => a.cancel());
    cancel(top.current);
    cancel(row.current);
    cancel(ghostLayer.current);
    cancel(avatar.current);
    surface.current.forEach(cancel);
    wordEls.current.forEach(cancel);

    const k = scale();
    const now = el.getBoundingClientRect();
    const dTop = (snap.root.top - now.top) / k;
    const dRow = (snap.row.top - row.current!.getBoundingClientRect().top) / k;
    const dBody = (snap.body.top - body.current!.getBoundingClientRect().top) / k;
    const slide = { duration: ms(T_TRAVEL), easing: `cubic-bezier(${EASE_TRAVEL.join(",")})` };

    if (!sent) {
      const t = Math.max(0, snap.clip.top + dTop);
      const b = Math.max(0, snap.clip.bottom + (now.bottom - snap.root.bottom) / k);
      if (Math.abs(t - BLEED) + Math.abs(b - BLEED) > 0.5) {
        surface.current.forEach((layer, i) =>
          play(layer, [{ clipPath: cardClip(i as 0 | 1, t, b) }, { clipPath: cardClip(i as 0 | 1) }], slide));
      }
    }
    if (Math.abs(dTop) > 0.5) {
      play(top.current, fromTo(0, dTop), slide);
      play(avatar.current, fromTo(0, dTop), slide);
    }
    if (Math.abs(dRow) > 0.5) play(row.current, fromTo(0, dRow), slide);
    if (!snap.slide) return;

    let fresh = 0;
    wordEls.current.forEach((node, id) => {
      const old = snap.words.get(id);
      if (old) {
        const r = node.getBoundingClientRect();
        const dx = (old.left - r.left) / k;
        const dy = (old.top - r.top) / k;
        if (Math.abs(dx) + Math.abs(dy) > 0.5) play(node, fromTo(dx, dy), slide);
        return;
      }
      play(node, [
        { transform: "translateY(0.55em)", opacity: 0 },
        { transform: "translateY(0)", opacity: 1 },
      ], { duration: ms(T_ENTER), easing: `cubic-bezier(${EASE_ENTER.join(",")})`, delay: Math.min(fresh++, 12) * 28, fill: "backwards" });
    });
    if (pendingGhosts.current.length) {
      const layer = ghostLayer.current;
      play(layer, [
        { transform: `translateY(${dBody}px)`, opacity: 1 },
        { transform: "translateY(0px)", opacity: 0 },
      ], { duration: ms(T_EXIT) + 60, easing: `cubic-bezier(${EASE_EXIT.join(",")})`, fill: "forwards" });
      window.clearTimeout(ghostTimer.current);
      ghostTimer.current = window.setTimeout(() => setGhosts([]), ms(T_EXIT) + 80);
    }
  }, [list]);

  useLayoutEffect(() => {
    const next = pendingGhosts.current;
    setGhosts(shown => (next.length || shown.length ? next : shown));
  }, [list]);

  const nearest = (px: number) =>
    stops.reduce((best, s, i) => (Math.abs(s.at * TRACK - px) < Math.abs(stops[best].at * TRACK - px) ? i : best), 0);
  const moveTo = (px: number, velocity = 0) => {
    glide.current?.stop();
    if (reduced) {
      x.set(px);
      return;
    }
    glide.current = animate(x, px, { ...spring, velocity });
  };

  const local = (clientX: number) => {
    const box = track.current!.getBoundingClientRect();
    const k = box.width / 140 || 1;
    return (clientX - box.left) / k - THUMB / 2;
  };

  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gesture.current || sent) return;
    const trusted = event.isTrusted;
    glide.current?.stop();
    const box = thumb.current!.getBoundingClientRect();
    const onThumb = event.clientX >= box.left - 6 && event.clientX <= box.right + 6;
    const at = local(event.clientX);
    const grab = onThumb ? at - x.get() : 0;
    gesture.current = {
      id: event.pointerId, trusted, grab, stop: stopRef.current, from: x.get(),
      last: { x: event.clientX, t: performance.now() }, speed: 0,
    };
    if (trusted) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      (event.currentTarget.querySelector("[role=slider]") as HTMLElement | null)?.focus({ preventScroll: true });
    }
    setDragging(true);
    if (!onThumb) {
      const px = Math.min(TRACK, Math.max(0, at));
      if (reduced) x.set(px);
      else glide.current = animate(x, px, { ...spring, stiffness: 520 });
      selectStop(nearest(px));
    }
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || event.pointerId !== g.id || event.isTrusted !== g.trusted) return;
    const now = performance.now();
    const px = Math.min(TRACK, Math.max(0, local(event.clientX) - g.grab));
    const dt = Math.max(1, now - g.last.t);
    g.speed = g.speed * 0.6 + (((event.clientX - g.last.x) / dt) * 1000) * 0.4;
    g.last = { x: event.clientX, t: now };
    glide.current?.stop();
    x.set(px);
    selectStop(nearest(px));
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || event.pointerId !== g.id || event.isTrusted !== g.trusted) return;
    gesture.current = null;
    setDragging(false);
    if (g.trusted) event.currentTarget.releasePointerCapture?.(event.pointerId);
    const to = nearest(x.get());
    selectStop(to);
    moveTo(stops[to].at * TRACK, g.speed / (scale() || 1));
  };
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    const g = gesture.current;
    if (event.key === "Escape" && g) {
      event.preventDefault();
      gesture.current = null;
      setDragging(false);
      selectStop(g.stop);
      moveTo(g.from);
      return;
    }
    const at = stopRef.current;
    let to: number;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") to = Math.min(stops.length - 1, at + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") to = Math.max(0, at - 1);
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = stops.length - 1;
    else return;
    event.preventDefault();
    selectStop(to);
    moveTo(stops[to].at * TRACK);
  };

  const onEdit = (value: string) => commit(applyEdit(slotsRef.current, value), false);

  const send = (trusted: boolean) => {
    if (sent) return;
    window.clearTimeout(settleTimer.current);
    window.clearTimeout(undoTimer.current);
    gesture.current = null;
    setDragging(false);
    setFold(((root.current?.offsetHeight ?? 0) - RECEIPT.h) / 2);
    setSent(true);
    setUndoable(true);
    setNotice(`Sent to ${recipient.name}`);
    undoTimer.current = window.setTimeout(() => {
      setUndoable(false);
      onSend?.(compose(slotsRef.current));
    }, undoMs);
    if (trusted) window.requestAnimationFrame(() => undoButton.current?.focus({ preventScroll: true }));
  };
  const undo = (trusted: boolean) => {
    if (!sent || !undoable) return;
    window.clearTimeout(undoTimer.current);
    setSent(false);
    setUndoable(false);
    setNotice(compose(slotsRef.current));
    onUndo?.();
    if (trusted) window.requestAnimationFrame(() => sendButton.current?.focus({ preventScroll: true }));
  };

  const resetAll = () => {
    for (const t of [settleTimer, ghostTimer, undoTimer]) window.clearTimeout(t.current);
    glide.current?.stop();
    gesture.current = null;
    pending.current = null;
    pendingGhosts.current = [];
    stopRef.current = defaultStop;
    const fresh = slotsFor(defaultStop);
    slotsRef.current = fresh;
    const next = splitWords(compose(fresh)).map(text => ({ id: nextId(), text, tone: "settled" as const }));
    listRef.current = next;
    x.set(stops[defaultStop].at * TRACK);
    setStop(defaultStop);
    setSlots(fresh);
    setList(next);
    setGhosts([]);
    setSent(false);
    setUndoable(false);
    setEditing(false);
    setDragging(false);
    setNotice("");
  };

  useEffect(() => () => {
    for (const t of [settleTimer, ghostTimer, undoTimer]) window.clearTimeout(t.current);
    glide.current?.stop();
  }, []);

  const last = stops.length - 1;
  const warm = stop === last && stops.length > 1;
  const short = stops[stop].at <= 0;
  const text = compose(slots);
  const travel = reduced ? { duration: 0.12 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };
  const clipTransition = reduced ? "none" : `clip-path ${ms(T_TRAVEL)}ms cubic-bezier(${EASE_TRAVEL.join(",")})`;
  const hide = (on: boolean) => ({ opacity: on ? 0 : 1 });

  return (
    <div
      ref={root}
      data-draft-tuner={sent ? "sent" : "draft"}
      onReset={resetAll}
      className="relative w-[388px] font-sans text-dl-ink-primary select-none [-webkit-tap-highlight-color:transparent]"
    >
      <span role="status" className="sr-only">{notice}</span>

      <div aria-hidden className="pointer-events-none absolute inset-x-0 [filter:drop-shadow(0_12px_16px_rgb(var(--dl-shadow-ink)/0.09))]"
        style={{ top: -BLEED, bottom: -BLEED }}>
        <div ref={el => { surface.current[0] = el; }} className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.07)]"
          style={{ clipPath: sent ? pillClip(fold, 0) : cardClip(0), transition: clipTransition }} />
        <div ref={el => { surface.current[1] = el; }} className="absolute inset-0 bg-dl-canvas"
          style={{ clipPath: sent ? pillClip(fold, 1) : cardClip(1), transition: clipTransition }} />
      </div>

      <span ref={avatar} className="absolute top-[21px] left-6 z-10 size-7">
        <motion.span
          initial={false}
          className="block size-7 origin-top-left"
          animate={sent ? { x: 16, y: fold - 6, scale: 30 / 28 } : { x: 0, y: 0, scale: 1 }}
          transition={travel}
        >
          <motion.span aria-hidden="true" initial={false} className="block size-full rounded-full" style={{ backgroundImage: marble(recipient.name) }}
            animate={{ rotate: sent && !reduced ? 200 : 0 }} transition={travel} />
        </motion.span>
      </span>

      <motion.div
        initial={false}
        inert={sent}
        className="relative px-6 pt-5 pb-5"
        animate={{ opacity: sent ? 0 : 1 }}
        transition={reduced ? { duration: 0.12 } : sent ? { duration: 0.12, ease: EASE_EXIT } : { duration: T_ENTER, delay: 0.1, ease: EASE_ENTER }}
      >
        <div ref={top} className="flex h-[30px] items-center pl-[38px] text-[15px] leading-[18px] font-semibold">
          {recipient.name}
        </div>

        <div ref={body} className="relative mt-4 text-[16px] leading-[26px] font-normal">
          <p aria-hidden className="relative" style={hide(editing)}>
            {list.map((w, i) => (
              <Fragment key={w.id}>
                {i > 0 && " "}
                <span ref={node => { if (node) wordEls.current.set(w.id, node); else wordEls.current.delete(w.id); }} className="relative inline-block">
                  <span className="transition-opacity duration-[var(--dl-motion-enter)]" style={{ opacity: w.tone === "kept" ? 0 : 1 }}>{w.text}</span>
                  <span className="absolute top-0 left-0 whitespace-nowrap text-dl-ink-muted transition-opacity duration-[var(--dl-motion-enter)]"
                    style={{ opacity: w.tone === "kept" ? 1 : 0 }}>{w.text}</span>
                </span>
              </Fragment>
            ))}
          </p>
          <span ref={ghostLayer} aria-hidden className="pointer-events-none absolute inset-0 text-dl-ink-muted">
            {ghosts.map(g => (
              <span key={g.id} className="absolute whitespace-nowrap" style={{ left: g.x, top: g.y }}>{g.text}</span>
            ))}
          </span>
          <textarea
            aria-label="Message"
            value={text}
            rows={1}
            maxLength={320}
            spellCheck={false}
            onChange={event => onEdit(event.target.value)}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            onKeyDown={event => {
              if (event.key === "Enter" || event.key === "Escape") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            className="absolute inset-0 m-0 block size-full cursor-text resize-none overflow-hidden border-0 bg-transparent p-0 font-[inherit] text-[16px] leading-[26px] text-dl-ink-primary outline-none select-text"
            style={{ opacity: editing ? 1 : 0, whiteSpace: "pre-wrap", overflowWrap: "break-word" }}
          />
        </div>

        <div ref={row} className="relative mt-[58px] h-10 w-[340px]">
          <span className="absolute top-[11px] left-0 text-[13px] leading-4 font-medium">
            <Tone on={warm ? 1 : short ? 2 : 0} inks={["text-dl-ink-secondary", "text-dl-ink-faint", "text-dl-ink-primary"]}>Short</Tone>
          </span>
          <span className="absolute top-[11px] left-[196px] text-[13px] leading-4 font-medium">
            <Tone on={warm ? 1 : 0} inks={["text-dl-ink-faint", "text-dl-ink-primary"]}>Warm</Tone>
          </span>
          <div
            ref={track}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={release}
            onPointerCancel={release}
            className="absolute top-0 left-11 h-10 w-[140px] cursor-pointer touch-none"
          >
            <span aria-hidden className="absolute top-[18px] left-0 h-1 w-full rounded-full bg-dl-hover" />
            <motion.span
              ref={thumb}
              role="slider"
              tabIndex={0}
              aria-label="Tone"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((stops[stop].at) * 100)}
              aria-valuetext={warm ? "Warm" : short ? "Short" : "Neutral"}
              onKeyDown={onKey}
              className="dl-focus-ring absolute top-[9px] left-0 block size-[22px] cursor-grab rounded-full border-2 border-dl-ink-primary bg-dl-canvas active:cursor-grabbing"
              style={{ x }}
            >
              <span aria-hidden className="absolute -inset-0.5 rounded-full shadow-[0_6px_14px_rgb(0_0_0/0.26)] transition-opacity duration-[var(--dl-motion-press)]"
                style={{ opacity: dragging ? 1 : 0 }} />
            </motion.span>
          </div>
          <button
            ref={sendButton}
            type="button"
            onClick={event => send(event.isTrusted)}
            className="dl-focus-ring absolute top-0 left-[244px] flex h-10 cursor-pointer items-center justify-center gap-[7px] rounded-full bg-dl-inverse px-[18px] text-[15px] leading-[18px] font-semibold text-dl-ink-inverse transition-transform motion-reduce:transition-none duration-[var(--dl-motion-press)] active:scale-[0.97]"
          >
            <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0">
              <path d="M3.33333 8L8 3.33333L12.6667 8M8 12.6667V3.33333" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Send
          </button>
        </div>
      </motion.div>

      <motion.div
        initial={false}
        inert={!sent}
        className="absolute inset-x-6 top-1/2 flex h-[60px] -translate-y-1/2 items-center pr-5 pl-[58px]"
        animate={{ opacity: sent ? 1 : 0 }}
        transition={reduced ? { duration: 0.12 } : sent ? { duration: T_ENTER, delay: 0.18, ease: EASE_ENTER } : { duration: T_EXIT, ease: EASE_EXIT }}
      >
        <span className="flex-1 text-[15px] leading-[18px] font-semibold whitespace-nowrap">Sent to {recipient.name}</span>
        <motion.button
          ref={undoButton}
          type="button"
          inert={!undoable}
          initial={false}
          onClick={event => undo(event.isTrusted)}
          className="dl-focus-ring -my-2 -mr-2 cursor-pointer rounded-full px-2 py-2 text-[15px] leading-[18px] font-medium text-dl-ink-secondary"
          animate={{ opacity: undoable ? 1 : 0 }}
          transition={undoable ? { duration: T_ENTER } : { duration: 0.45, ease: EASE_EXIT }}
        >
          Undo
        </motion.button>
      </motion.div>
    </div>
  );
}
