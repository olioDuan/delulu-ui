"use client";

import { AnimatePresence, animate, motion, useIsPresent, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TickRailProps {
  /** Each chapter defaults to one tick. */
  items: readonly { title: string; parts?: number }[];
  /** Initial tick, counted across all chapters. */
  defaultIndex?: number;
  onChange?: (index: number, part?: number) => void;
  "aria-label"?: string;
}

const PITCH = 15;
const STEP = 130;
const HEIGHT = 226;
const CARD = 136;
const PAGE_BARS = [210, 190, 204, 120];
const CARD_BARS = [180, 150, 104, 104];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

type View = "rest" | "preview" | "growing";

function Tick({ i, base, at, swell, scrolled }: { i: number; base: number; at: MotionValue<number>; swell: MotionValue<number>; scrolled: MotionValue<number> }) {
  const long = useTransform(() => Math.max(0, 1 - Math.abs(scrolled.get() - i)));
  const clipPath = useTransform(() => {
    const width = mix(mix(base, 34, long.get()), Math.max(16, 52 - 11 * Math.abs(at.get() - i)), swell.get());
    return `inset(0px ${+(52 - width).toFixed(2)}px 0px 0px round 3px)`;
  });
  const muted = useTransform(() => swell.get() * clamp(3 - Math.abs(at.get() - i), 0, 1));
  const ink = useTransform(() => mix(long.get(), Math.max(0, 1 - Math.abs(at.get() - i)), swell.get()));
  return (
    <motion.span aria-hidden="true" data-tick={i} className="pointer-events-none absolute top-[5px] left-0 h-[5px] w-[52px] bg-dl-hairline-strong" style={{ clipPath }}>
      <motion.span className="absolute inset-0 bg-dl-ink-muted" style={{ opacity: muted }} />
      <motion.span className="absolute inset-0 bg-dl-inverse" style={{ opacity: ink }} />
    </motion.span>
  );
}

const TITLE = "block text-[40px] leading-[48px] font-semibold tracking-[-1.5px] whitespace-nowrap";

function Title({ text, mark, instant, direction = 0 }: { direction?: number; text: string; mark: "data-heading" | "data-preview-title"; instant?: boolean }) {
  const present = useIsPresent();
  return (
    <motion.span {...{ [mark]: present ? "" : undefined }} className={`absolute top-0 left-0 ${TITLE}`}
      variants={{
        out: (now: boolean) => ({ opacity: 0, transition: { duration: now ? 0 : T_PRESS, ease: EASE_EXIT } }),
      }}
      initial={instant ? false : { opacity: 0, y: 28 * direction }} animate={{ opacity: 1, y: 0 }} exit="out"
      transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
      {text}
    </motion.span>
  );
}

function CardBar({ j, grow, grouped }: { j: number; grouped: boolean; grow: MotionValue<number> }) {
  const width = CARD_BARS[grouped ? j % 3 : j];
  const x = useTransform(grow, g => mix(20, 0, g));
  const y = useTransform(grow, g => mix(56 + 20 * j, 108 + 26 * j, g));
  const clipPath = useTransform(grow, g => {
    const height = mix(10, 12, g);
    return `inset(0px ${210 - mix(width, PAGE_BARS[j] ?? width, g)}px ${12 - height}px 0px round ${height / 2}px)`;
  });
  const opacity = useTransform(grow, g => !grouped && j === 3 ? g : j > 3 ? 1 - g : 1);
  return <motion.span className="absolute top-0 left-0 h-3 w-[210px] bg-dl-hairline" style={{ x, y, clipPath, opacity }} />;
}

export function TickRail({ items, defaultIndex = 0, onChange, "aria-label": label = "Chapters" }: TickRailProps) {
  const ticks = items.flatMap(({ title, parts = 1 }, chapter) => {
    const count = Number.isSafeInteger(parts) && parts > 0 ? parts : 1;
    return Array.from({ length: count }, (_, part) => ({ title, chapter, part, count }));
  });
  const last = Math.max(0, ticks.length - 1);
  const first = clamp(Math.round(defaultIndex), 0, last);
  const height = Math.max(HEIGHT, ticks.length * PITCH + 1);
  const railTop = -1 + Math.max(0, 15 - ticks.length) * (PITCH / 2);
  const grouped = ticks.length > items.length;
  const describe = (i: number) => {
    const { title, part, count } = ticks[i];
    return count > 1 ? `${title}, part ${part + 1} of ${count}` : `${title}, ${i + 1} of ${ticks.length}`;
  };
  const reduced = useReducedMotion();

  const [view, setViewState] = useState<View>("rest");
  const [cursor, setCursorState] = useState(first);
  const [preview, setPreview] = useState({ start: first - (ticks[first]?.part ?? 0), direction: 0 });
  const previewStart = useRef(preview.start);
  const [current, setCurrentState] = useState(first);
  const [shown, setShown] = useState({ index: first, instant: true });

  const viewRef = useRef<View>("rest");
  const cursorRef = useRef(first);
  const currentRef = useRef(first);
  const setView = (next: View) => { viewRef.current = next; setViewState(next); };
  const setCursor = (next: number) => { cursorRef.current = next; setCursorState(next); };

  const rail = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const landed = useRef<number | null>(null);
  const hush = useRef<number | null>(null);
  const press = useRef<{ id: number; trusted: boolean; stop: () => void } | null>(null);
  const swallow = useRef(false);

  const pointer = useMotionValue(first);
  const offset = useMotionValue(0);
  const at = useTransform(() => pointer.get() + offset.get());
  const swell = useMotionValue(0);
  const card = useMotionValue(0);
  const grow = useMotionValue(0);
  const scrolled = useMotionValue(first);

  const barOffset = useTransform(() => {
    const part = clamp(at.get() - preview.start, 0, (ticks[preview.start]?.count ?? 1) - 1);
    return reduced ? 0 : -30 * part * (1 - grow.get());
  });
  const barClip = useTransform(grow, g =>
    `inset(${mix(56, 108, g)}px 0px ${mix(110, 26, g)}px 0px)`);

  const cardOpacity = useTransform(card, value => value);
  const pageOpacity = useTransform(card, value => 1 - value);
  const cardTop = useTransform(() => {
    const row = reduced ? Math.round(at.get()) : at.get();
    return mix(clamp(railTop + PITCH * (row + 0.5) - 73.5, 0, height - CARD), 0, grow.get());
  });
  const cardX = useTransform(card, value => (reduced ? 0 : (value - 1) * 8));
  const surfaceOpacity = useTransform(grow, value => 1 - value);
  const surfaceClip = useTransform(grow, g => `inset(0px 0px ${(HEIGHT - CARD) * (1 - g)}px 0px round 22px)`);
  const titleX = useTransform(grow, g => mix(20, 0, g));
  const titleY = useTransform(grow, g => mix(19, 42, g));
  const titleScale = useTransform(grow, g => mix(0.5, 1, g));

  function fade(value: MotionValue<number>, to: number) {
    value.stop();
    if (value.get() !== to) animate(value, to, to ? { duration: T_ENTER, ease: EASE_ENTER } : { duration: T_EXIT, ease: EASE_EXIT });
  }
  function move(value: MotionValue<number>, to: number, done?: () => void) {
    value.stop();
    if (reduced) value.jump(to);
    else if (value.get() !== to) return void animate(value, to, { duration: T_TRAVEL, ease: EASE_TRAVEL, onComplete: done });
    done?.();
  }
  function aim(row: number, glide: boolean) {
    pointer.stop();
    offset.stop();
    const from = pointer.get() + offset.get();
    pointer.set(row);
    if (glide && !reduced) {
      offset.set(from - row);
      animate(offset, 0, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    } else offset.set(0);
  }

  function commit(instant = true) {
    const index = pending.current;
    if (index === null) return;
    pending.current = null;
    const el = scroller.current;
    landed.current = index;
    flushSync(() => setShown({ index, instant }));
    if (el) el.scrollTop = index * STEP;
  }
  function finish() {
    commit();
    grow.stop();
    card.stop();
    grow.jump(0);
    card.jump(0);
    setView("rest");
  }

  function setCurrent(index: number) {
    if (index === currentRef.current) return;
    currentRef.current = index;
    setCurrentState(index);
    if (grouped) onChange?.(ticks[index].chapter, ticks[index].part);
    else onChange?.(index);
  }

  function selectPreview(row: number, hysteresis: boolean) {
    const index = Math.round(row);
    setCursor(index);
    const start = index - ticks[index].part;
    const previous = previewStart.current;
    if (start === previous) return;
    if (hysteresis && grouped && row > previous - 0.5 - 0.35 &&
        row < previous + ticks[previous].count - 0.5 + 0.35) return;
    previewStart.current = start;
    setPreview({ start, direction: Math.sign(start - previous) });
  }

  function show(row: number, byKey = false) {
    const entering = viewRef.current !== "preview";
    if (entering && viewRef.current === "growing") {
      commit();
      move(grow, 0);
    }
    if (entering) swell.stop();
    aim(row, byKey || (entering && swell.get() > 0.01));
    selectPreview(row, !entering && !byKey);
    if (!entering) return;
    setView("preview");
    if (reduced) swell.jump(1);
    else move(swell, 1);
    fade(card, 1);
  }

  function hide() {
    if (viewRef.current !== "preview") return;
    setView("rest");
    if (reduced) swell.jump(0);
    else move(swell, 0);
    fade(card, 0);
  }

  function jump(index: number) {
    hush.current = index;
    scrolled.stop();
    swell.stop();
    if (swell.get() > 0.01) scrolled.jump(index);
    else move(scrolled, index);
    pending.current = index;
    setCurrent(index);
    selectPreview(index, false);
    if (reduced) {
      commit(false);
      swell.jump(0);
      grow.jump(0);
      setView("rest");
      fade(card, 0);
      return;
    }
    card.stop();
    aim(index, card.get() > 0.01);
    setView("growing");
    move(swell, 0);
    fade(card, 1);
    move(grow, 1, finish);
  }

  function rowAt(clientY: number) {
    const box = rail.current!.getBoundingClientRect();
    const full = ticks.length * PITCH;
    return clamp(((clientY - box.top) * (full / (box.height || full))) / PITCH - 0.5, 0, last);
  }

  function release() {
    press.current?.stop();
    press.current = null;
    swallow.current = true;
    window.setTimeout(() => { swallow.current = false; });
  }
  function drop() {
    release();
    hide();
  }
  function lift(clientX: number, clientY: number) {
    const box = rail.current!.getBoundingClientRect();
    const width = box.width || 60;
    const tall = box.height || ticks.length * PITCH;
    const inside = clientX >= box.left - 20 && clientX <= box.left + width + 40 && clientY >= box.top - 20 && clientY <= box.top + tall + 20;
    if (!inside) return drop();
    release();
    jump(Math.round(rowAt(clientY)));
  }

  const handlers = useRef({ show, drop, lift, rowAt });
  useLayoutEffect(() => { handlers.current = { show, drop, lift, rowAt }; });

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || press.current) return;
    const { pointerId: id, isTrusted: trusted } = event.nativeEvent;
    const listening = new AbortController();
    const { signal } = listening;
    const mine = (e: PointerEvent) => e.pointerId === id && e.isTrusted === trusted;
    window.addEventListener("pointermove", e => {
      if (!mine(e)) return;
      if (e.isTrusted && e.buttons === 0) return handlers.current.lift(e.clientX, e.clientY);
      handlers.current.show(handlers.current.rowAt(e.clientY));
    }, { signal });
    window.addEventListener("pointerup", e => { if (mine(e)) handlers.current.lift(e.clientX, e.clientY); }, { signal });
    window.addEventListener("pointercancel", e => { if (mine(e)) handlers.current.drop(); }, { signal });
    window.addEventListener("blur", () => handlers.current.drop(), { signal });
    if (trusted) {
      window.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        handlers.current.drop();
      }, { signal, capture: true });
    }
    press.current = { id, trusted, stop: () => listening.abort() };
    hush.current = null;
    show(rowAt(event.clientY));
  }

  function hover(event: ReactPointerEvent) {
    if (press.current || event.pointerType === "touch") return;
    const row = rowAt(event.clientY);
    if (hush.current === Math.round(row)) return;
    hush.current = null;
    show(row);
  }

  function leave(event: ReactPointerEvent) {
    if (press.current || event.pointerType === "touch") return;
    hush.current = null;
    hide();
  }

  function stray(event: ReactPointerEvent) {
    if (press.current || event.pointerType === "touch") return;
    if (rail.current!.contains(event.target as Node) || rail.current!.contains(document.activeElement)) return;
    hide();
  }

  function keys(event: KeyboardEvent) {
    const buttons = rail.current!.querySelectorAll("button");
    if (event.key === "Escape") {
      if (!press.current && viewRef.current !== "preview") return;
      event.stopPropagation();
      if (press.current) drop();
      else hide();
      if (event.nativeEvent.isTrusted) buttons[currentRef.current]?.focus({ preventScroll: true });
      return;
    }
    const from = viewRef.current === "preview" ? cursorRef.current : currentRef.current;
    const to = { ArrowDown: from + 1, ArrowRight: from + 1, ArrowUp: from - 1, ArrowLeft: from - 1, Home: 0, End: last }[event.key];
    if (to === undefined || press.current) return;
    event.preventDefault();
    const index = clamp(to, 0, last);
    hush.current = null;
    show(index, true);
    if (event.nativeEvent.isTrusted) buttons[index]?.focus({ preventScroll: true });
  }

  function scroll() {
    const position = scroller.current!.scrollTop / STEP;
    if (landed.current !== null && Math.abs(position - landed.current) < 0.02) return;
    if (pending.current !== null) return;
    landed.current = null;
    scrolled.stop();
    scrolled.set(position);
    const index = clamp(Math.round(position), 0, last);
    if (index === currentRef.current) return;
    setShown({ index, instant: false });
    setCurrent(index);
  }
  function takeOver() {
    if (viewRef.current === "growing") finish();
    landed.current = null;
  }

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && first) {
      landed.current = first;
      el.scrollTop = first * STEP;
    }
  }, []);
  useEffect(() => () => {
    press.current?.stop();
    for (const value of [offset, swell, card, grow, scrolled]) value.stop();
  }, [offset, swell, card, grow, scrolled]);

  if (!items.length) return null;
  const stop = view === "preview" ? cursor : current;
  return (
    <div data-tick-rail="" data-state={view} onPointerMove={stray} className="relative w-[304px] shrink-0 select-none font-sans text-dl-ink-primary" style={{ height }}>
      <motion.div className="absolute top-0 left-[84px] h-full w-[220px]" style={{ opacity: pageOpacity }}>
        <div ref={scroller} data-page="" tabIndex={-1} onScroll={scroll} onWheel={takeOver} onPointerDown={takeOver}
          className="scrollbar-none absolute inset-0 snap-y snap-mandatory overflow-x-hidden overflow-y-auto"
          style={{ maskImage: "linear-gradient(to bottom, transparent 96px, #000 108px, #000 200px, transparent 212px)" }}>
          <div aria-hidden="true" className="relative" style={{ height: last * STEP + height }}>
            {ticks.map((_, i) => (
              <div key={i} className="absolute inset-x-0 snap-start" style={{ top: i * STEP, height: STEP }}>
                {PAGE_BARS.map((width, j) => (
                  <span key={j} className="absolute left-0 h-3 rounded-full bg-dl-hairline" style={{ top: 108 + 26 * j, width }} />
                ))}
              </div>
            ))}
          </div>
        </div>
        <p className="pointer-events-none absolute top-[42px] left-0 h-12 w-full">
          <AnimatePresence initial={false} custom={shown.instant}>
            <Title key={ticks[shown.index].title} text={ticks[shown.index].title} mark="data-heading" instant={shown.instant} />
          </AnimatePresence>
        </p>
      </motion.div>

      <motion.div aria-hidden="true" data-preview="" className="pointer-events-none absolute top-0 left-[84px] h-[226px] w-[220px]"
        style={{ x: cardX, y: cardTop, opacity: cardOpacity }}>
        <motion.div className="absolute inset-0 drop-shadow-[0px_18px_17px_#0000002e]" style={{ opacity: surfaceOpacity }}>
          <motion.div className="size-full bg-dl-canvas inset-ring inset-ring-[#09090b0d] dark:inset-ring-white/10" style={{ clipPath: surfaceClip, borderRadius: 22 }} />
        </motion.div>
        <motion.div className="absolute top-0 left-0 h-12 w-full origin-top-left" style={{ x: titleX, y: titleY, scale: titleScale }}>
          {grouped ? (
            <Title key={preview.start} text={ticks[preview.start].title} mark="data-preview-title"
              direction={reduced ? 0 : preview.direction} />
          ) : (
            <AnimatePresence initial={false}>
              <Title key={ticks[cursor].title} text={ticks[cursor].title} mark="data-preview-title" />
            </AnimatePresence>
          )}
        </motion.div>
        <motion.div className="absolute inset-0" style={{ clipPath: grouped ? barClip : undefined }}>
          <motion.div data-bars="" style={{ y: barOffset }}>
            {Array.from({ length: 4 + Math.ceil((ticks[preview.start].count - 1) * 1.5) }, (_, j) =>
              <CardBar key={j} j={j} grow={grow} grouped={grouped} />)}
          </motion.div>
        </motion.div>
      </motion.div>

      <nav aria-label={label}>
        <div ref={rail} data-rail="" className="absolute left-0 w-[60px] cursor-pointer touch-none" style={{ top: railTop, height: ticks.length * PITCH }}
          onPointerDown={down} onPointerMove={hover} onPointerLeave={leave} onKeyDown={keys}
          onBlur={event => { if (!press.current && !event.currentTarget.contains(event.relatedTarget)) hide(); }}>
          {ticks.map((item, i) => (
            <button key={i} type="button" aria-label={describe(i)}
              aria-current={i === current ? "location" : undefined} tabIndex={i === stop ? 0 : -1}
              className="dl-focus-ring relative block h-[15px] w-full rounded-[4px]"
              onClick={() => { if (!swallow.current) jump(i); }}>
              <Tick i={i} base={item.count === 1 ? 16 : item.part === 0 ? 20 : 11} at={at} swell={swell} scrolled={scrolled} />
            </button>
          ))}
        </div>
      </nav>
      <span className="sr-only" aria-live="polite">{ticks[current].count > 1 ? describe(current) : ticks[current].title}</span>
    </div>
  );
}
