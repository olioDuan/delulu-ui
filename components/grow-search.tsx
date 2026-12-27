"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type MouseEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface GrowSearchItem {
  id: string;
  label: string;
  /** The dot before the label. A content color, so it stays the same in light and dark. */
  color: string;
}

export const DEFAULT_SEARCH_ITEMS: GrowSearchItem[] = [
  { id: "bloom", label: "Bloom create", color: "#c7d2da" },
  { id: "block", label: "Block editor", color: "#dfe3cf" },
  { id: "blog", label: "Blog header", color: "#e7d3e0" },
];

const SIZE = 60;
const BAR = 248;
const WIDE = 320;
const ROW = 48;
const STEP = 50;
const FIRST_ROW = 66;
const FOOT = 18;
const ICON = 22;
const ICON_REST = (SIZE - ICON) / 2;
const ICON_OPEN = 24;
const TEXT_LEFT = 60;
const PAD_RIGHT = 24;
const CARET_GAP = 2;
const HINT_LEFT = 4;
const HINT_EVERY = 2000;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const surfaceHeight = (rows: number) => (rows ? FIRST_ROW + rows * STEP - (STEP - ROW) + FOOT : SIZE);

export function matchItems(items: GrowSearchItem[], query: string, max: number) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return items.filter(item => item.label.toLowerCase().includes(needle)).slice(0, max);
}

function Label({ label, query }: { label: string; query: string }) {
  const needle = query.trim().toLowerCase();
  const at = needle ? label.toLowerCase().indexOf(needle) : -1;
  const end = at < 0 ? 0 : at + needle.length;
  const faint = "font-medium text-dl-ink-faint";
  return (
    <span aria-hidden className="truncate whitespace-pre text-[18px] leading-[22px]">
      {at > 0 && <span className={faint}>{label.slice(0, at)}</span>}
      {at >= 0 && <span data-match="" className="font-semibold text-dl-ink-primary">{label.slice(at, end)}</span>}
      <span className={faint}>{label.slice(end)}</span>
    </span>
  );
}

function Surface({ ring, fill, className }: { ring: MotionValue<string>; fill: MotionValue<string>; className: string }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)}>
      <motion.div data-ring="" className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.05)]" style={{ clipPath: ring }} />
      <motion.div className="absolute inset-0 bg-dl-canvas" style={{ clipPath: fill }} />
    </div>
  );
}

export interface GrowSearchProps {
  items?: GrowSearchItem[];
  /** How many results are listed at most. The component reserves room for this many. */
  maxResults?: number;
  /** Called with the picked item, as the search folds away. */
  onSelect?: (item: GrowSearchItem) => void;
  onQueryChange?: (query: string) => void;
  /** The gray word before the item names shown in the empty field. An empty string shows none. */
  hint?: string;
  "aria-label"?: string;
  className?: string;
}

export function GrowSearch({
  items = DEFAULT_SEARCH_ITEMS, maxResults = 3, onSelect, onQueryChange, hint = "Try",
  "aria-label": label = "Search", className,
}: GrowSearchProps) {
  const reduced = useReducedMotion();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [listed, setListed] = useState("");
  const [active, setActive] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState("");

  const names = useMemo(() => [...items.slice(1), ...items.slice(0, 1)].map(item => item.label), [items]);
  const [roll, setRoll] = useState({ round: 0, tick: 0 });
  const hinted = open && !query && !!hint && names.length > 0;
  const name = names[reduced ? 0 : roll.tick % names.length];

  const results = open ? matchItems(items, query, maxResults) : [];
  const count = results.length;
  const shown = count ? results : matchItems(items, listed, maxResults);
  const current = count ? clamp(active, 0, count - 1) : 0;

  const rows = Math.max(1, Math.min(maxResults, items.length));
  const HEIGHT = surfaceHeight(rows);
  const REST_TOP = (HEIGHT - SIZE) / 2;
  const width = !open ? SIZE : count ? WIDE : BAR;
  const top = count ? 0 : REST_TOP;
  const bottom = count ? surfaceHeight(count) : REST_TOP + SIZE;

  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const byPerson = useRef(false);
  const isOpen = useRef(false);

  const w = useMotionValue(SIZE);
  const y0 = useMotionValue(REST_TOP);
  const y1 = useMotionValue(REST_TOP + SIZE);
  const caretX = useMotionValue(0);
  const hintOpacity = useMotionValue(0);

  const clip = (inset: number) => ([width, top, bottom]: number[]) => {
    const side = (WIDE - width) / 2 + inset;
    const radius = Math.min(SIZE / 2, width / 2, (bottom - top) / 2) - inset;
    return `inset(${top + inset}px ${side}px ${HEIGHT - bottom + inset}px ${side}px round ${radius}px)`;
  };
  const ring = useTransform([w, y0, y1], clip(0));
  const fill = useTransform([w, y0, y1], clip(1));
  const iconX = useTransform(w, v => (WIDE - v) / 2 + ICON_REST + (ICON_OPEN - ICON_REST) * clamp((v - SIZE) / (BAR - SIZE), 0, 1));
  const fieldX = useTransform(w, v => (WIDE - v) / 2 + TEXT_LEFT);

  useEffect(() => {
    if (reduced) {
      w.jump(width); y0.jump(top); y1.jump(bottom);
      return;
    }
    const tall = y1.get() - y0.get();
    const growing = bottom - top > tall + 0.5;
    const folding = bottom - top < tall - 0.5;
    const narrowing = width < w.get() - 0.5;
    const widening = width > w.get() + 0.5;
    const down = growing && widening ? T_PRESS : 0;
    const sides = folding && narrowing ? T_EXIT : narrowing && hintOpacity.get() > 0 ? T_PRESS : 0;
    const vertical = folding ? T_EXIT : T_TRAVEL;
    const runs = [
      animate(w, width, { duration: narrowing || growing ? T_ENTER : T_TRAVEL, ease: EASE_TRAVEL, delay: sides }),
      animate(y1, bottom, { duration: vertical, ease: EASE_TRAVEL, delay: down }),
      animate(y0, top, { duration: vertical, ease: EASE_TRAVEL, delay: growing ? down + T_PRESS / 2 : 0 }),
    ];
    return () => runs.forEach(run => run.stop());
  }, [width, top, bottom, reduced, w, y0, y1, hintOpacity]);

  useLayoutEffect(() => {
    const startOver = () => setRoll(last => ({ round: last.round + 1, tick: 0 }));
    if (!hinted) {
      if (query) {
        hintOpacity.jump(0);
        startOver();
        return;
      }
      const out = animate(hintOpacity, 0, { duration: T_PRESS, ease: EASE_EXIT, onComplete: startOver });
      return () => out.stop();
    }
    const delay = reduced ? 0
      : y1.get() - y0.get() > SIZE + 0.5 ? T_EXIT + T_ENTER
        : Math.abs(w.get() - BAR) > 0.5 ? T_TRAVEL : 0;
    const fade = animate(hintOpacity, 1, { duration: T_ENTER, ease: EASE_ENTER, delay });
    let every: number | undefined;
    const first = reduced || names.length < 2 ? undefined : window.setTimeout(() => {
      const next = () => setRoll(last => ({ ...last, tick: last.tick + 1 }));
      next();
      every = window.setInterval(next, HINT_EVERY);
    }, delay * 1000 + HINT_EVERY);
    return () => {
      fade.stop();
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [hinted, query, reduced, names.length, hintOpacity, w, y0, y1]);

  const placeCaret = useCallback(() => {
    const field = input.current;
    const measure = mirror.current;
    if (!field || !measure) return;
    measure.textContent = field.value.slice(0, field.selectionEnd ?? field.value.length);
    const text = measure.offsetWidth;
    caretX.set(text ? clamp(text - field.scrollLeft, 0, field.clientWidth || text) + CARET_GAP : 0);
    setSelecting(field.selectionStart !== field.selectionEnd);
  }, [caretX]);

  useLayoutEffect(placeCaret, [query, width, placeCaret]);
  useEffect(() => {
    document.fonts?.ready.then(placeCaret, () => {});
  }, [placeCaret]);

  function change(next: string) {
    setQuery(next);
    setActive(0);
    if (matchItems(items, next, maxResults).length) setListed(next);
    onQueryChange?.(next);
  }

  function openUp(trusted: boolean) {
    byPerson.current = trusted;
    isOpen.current = true;
    setPicked("");
    setOpen(true);
    if (trusted) input.current?.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen.current) return;
    isOpen.current = false;
    byPerson.current = false;
    setOpen(false);
    setSelecting(false);
    if (query) change("");
  }

  function pick(item: GrowSearchItem, byKey: boolean, trusted: boolean) {
    const inside = root.current?.contains(document.activeElement);
    close();
    setPicked(item.label);
    onSelect?.(item);
    if (!trusted || !inside) return;
    if (byKey) trigger.current?.focus({ preventScroll: true });
    else input.current?.blur();
  }

  function escape() {
    if (query) return change("");
    const inside = root.current?.contains(document.activeElement);
    close();
    if (inside) trigger.current?.focus({ preventScroll: true });
  }

  const latest = useRef({ escape, close });
  useLayoutEffect(() => { latest.current = { escape, close }; });

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (event.isTrusted && !root.current?.contains(event.target as Node)) latest.current.close();
    };
    const key = (event: globalThis.KeyboardEvent) => {
      const el = root.current;
      if (event.key !== "Escape" || event.isComposing || !el) return;
      if (!byPerson.current && !el.contains(document.activeElement) && !el.matches(":hover")) return;
      const dialog = event.target instanceof Element ? event.target.closest("[role=dialog]") : null;
      if (dialog && !dialog.contains(el)) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current.escape();
    };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      escape();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && count) {
      event.preventDefault();
      setActive((current + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Enter" && count) {
      event.preventDefault();
      pick(results[current], true, event.nativeEvent.isTrusted);
    }
  }

  function onPanelMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (event.target === input.current) return;
    event.preventDefault();
    if (event.nativeEvent.isTrusted && open) {
      byPerson.current = true;
      input.current?.focus({ preventScroll: true });
    }
  }

  const move = reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };
  const activeId = count ? `${listId}-${results[current].id}` : undefined;

  return (
    <div
      ref={root}
      data-grow-search={!open ? "rest" : count ? "results" : "bar"}
      onBlur={event => {
        if (event.currentTarget.contains(event.relatedTarget) || document.activeElement === event.target) return;
        close();
      }}
      className={cn(
        "pointer-events-none relative font-sans select-none",
        "transition-transform motion-reduce:transition-none duration-[var(--dl-motion-press-duration)] [&:has(>[data-grow-trigger]:active)]:scale-[0.96] motion-reduce:!scale-100",
        className,
      )}
      style={{ width: WIDE, height: HEIGHT }}
    >
      <span role="status" className="sr-only">
        {picked ? `${picked} selected` : open && query ? `${count} ${count === 1 ? "result" : "results"}` : ""}
      </span>

      <motion.div aria-hidden className="pointer-events-none absolute inset-0" initial={false}
        animate={{ opacity: open ? 0 : 1 }} transition={{ duration: 0, delay: open ? T_ENTER : 0 }}>
        <Surface ring={ring} fill={fill} className="[filter:drop-shadow(0_8px_11px_#00000014)]" />
      </motion.div>
      <motion.div aria-hidden className="pointer-events-none absolute inset-0" initial={false}
        animate={{ opacity: open ? 1 : 0 }} transition={{ duration: open ? T_ENTER : T_TRAVEL, ease: EASE_TRAVEL }}>
        <Surface ring={ring} fill={fill} className="[filter:drop-shadow(0_18px_17px_#0000002e)]" />
      </motion.div>

      <motion.div
        className={cn("absolute inset-0", open ? "pointer-events-auto cursor-text" : "pointer-events-none")}
        style={{ clipPath: ring }}
        onMouseDown={onPanelMouseDown}
      >
        <motion.div className="absolute inset-x-0 top-0" style={{ y: y0 }}>
          <motion.input
            ref={input}
            type="text"
            role="combobox"
            aria-label={label}
            aria-expanded={count > 0}
            aria-controls={listId}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-hidden={!open || undefined}
            tabIndex={open ? 0 : -1}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={query}
            onChange={event => {
              if (!open) {
                isOpen.current = true;
                setOpen(true);
              }
              change(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onSelect={placeCaret}
            onScroll={placeCaret}
            onKeyUp={placeCaret}
            onPointerDown={event => { if (event.nativeEvent.isTrusted) byPerson.current = true; }}
            className="absolute top-[18px] left-0 h-6 border-0 bg-transparent p-0 text-[20px] leading-6 font-medium text-dl-ink-primary caret-transparent select-text outline-none"
            style={{ x: fieldX, width: (count ? WIDE : BAR) - TEXT_LEFT - PAD_RIGHT }}
            initial={false}
            animate={{ opacity: open ? 1 : 0 }}
            transition={{ duration: open ? T_ENTER : T_PRESS, ease: EASE_TRAVEL, delay: open && !reduced ? T_PRESS / 2 : 0 }}
          />
          {hint && names.length > 0 && (
            <motion.span
              aria-hidden
              data-hint=""
              className="pointer-events-none absolute top-[18px] flex h-6 text-[20px] leading-6 font-medium whitespace-pre text-dl-ink-muted transition-none!"
              style={{ left: HINT_LEFT, x: fieldX, width: BAR - TEXT_LEFT - PAD_RIGHT - HINT_LEFT, opacity: hintOpacity }}
            >
              <span>{hint} </span>
              <span key={roll.round} className="relative min-w-0 flex-1 overflow-hidden">
                <AnimatePresence initial={false}>
                  <motion.span
                    key={reduced ? 0 : roll.tick}
                    data-hint-name=""
                    className="absolute inset-x-0 top-0 truncate"
                    initial={reduced ? false : { y: "100%" }}
                    animate={{ y: "0%" }}
                    exit={{ y: "-100%" }}
                    transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
                  >
                    {name}
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.span>
          )}
          <motion.span aria-hidden className="pointer-events-none absolute top-5 left-0" style={{ x: fieldX }}>
            <motion.span className="block" style={{ x: caretX }}>
              {open && !selecting && (
                <motion.span
                  key={query}
                  data-caret=""
                  className="block h-[22px] w-0.5 rounded-[1px] bg-dl-inverse"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: reduced ? 1 : [1, 1, 0, 0] }}
                  transition={reduced
                    ? { duration: T_ENTER, delay: 0 }
                    : { duration: 1.06, times: [0, 0.5, 0.52, 1], repeat: Infinity, delay: query ? 0 : T_PRESS }}
                />
              )}
            </motion.span>
          </motion.span>
          <span aria-hidden className="pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden">
            <span ref={mirror} className="absolute text-[20px] font-medium whitespace-pre" />
          </span>

          <motion.div
            aria-hidden
            data-highlight={current}
            className="pointer-events-none absolute left-2 w-[304px] rounded-[20px] bg-dl-subtle"
            style={{ top: FIRST_ROW, height: ROW }}
            initial={false}
            animate={{ y: current * STEP, opacity: count ? 1 : 0 }}
            transition={{ y: move, opacity: { duration: count ? T_ENTER : T_PRESS, delay: count && !reduced ? T_ENTER : 0 } }}
          />

          <div id={listId} role="listbox" aria-label={label}>
            {items.map(item => {
              const slot = shown.findIndex(other => other.id === item.id);
              const visible = count > 0 && slot >= 0;
              return (
                <Row
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  item={item}
                  query={count ? query : listed}
                  slot={slot}
                  visible={visible}
                  selected={visible && slot === current}
                  reduced={reduced}
                  onPoint={() => setActive(slot)}
                  onPick={(byKey, trusted) => pick(item, byKey, trusted)}
                />
              );
            })}
          </div>
        </motion.div>
      </motion.div>

      <motion.svg aria-hidden data-grow-icon="" width={ICON} height={ICON} viewBox="0 0 22 22" fill="none"
        stroke="currentColor" strokeWidth={2.01667} strokeLinecap="round" strokeLinejoin="round"
        className="pointer-events-none absolute top-[19px] left-0 text-dl-ink-primary" style={{ x: iconX, y: y0 }}>
        <circle cx="10.0833" cy="10.0833" r="7.3333" />
        <path d="M19.25 19.25 15.3083 15.3083" />
      </motion.svg>

      <button
        ref={trigger}
        type="button"
        data-grow-trigger=""
        aria-label={label}
        aria-expanded={open}
        aria-hidden={open || undefined}
        tabIndex={open ? -1 : 0}
        onClick={event => openUp(event.nativeEvent.isTrusted)}
        className={cn(
          "absolute size-[60px] cursor-pointer rounded-full outline-none focus-visible:shadow-[var(--dl-focus-ring)]",
          open ? "pointer-events-none" : "pointer-events-auto",
        )}
        style={{ left: (WIDE - SIZE) / 2, top: REST_TOP }}
      />
    </div>
  );
}

interface RowProps {
  id: string;
  item: GrowSearchItem;
  query: string;
  slot: number;
  visible: boolean;
  selected: boolean;
  reduced: boolean;
  onPoint: () => void;
  onPick: (byKey: boolean, trusted: boolean) => void;
}

function Row({ id, item, query, slot, visible, selected, reduced, onPoint, onPick }: RowProps) {
  const y = useMotionValue(Math.max(0, slot) * STEP);
  const wasVisible = useRef(visible);
  useLayoutEffect(() => {
    const staying = visible && wasVisible.current;
    wasVisible.current = visible;
    if (slot < 0) return;
    if (!staying || reduced) {
      y.jump(slot * STEP);
      return;
    }
    const run = animate(y, slot * STEP, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    return () => run.stop();
  }, [slot, visible, reduced, y]);
  const delay = visible && !reduced ? T_ENTER + slot * 0.045 : 0;
  return (
    <motion.div
      id={id}
      role="option"
      aria-label={item.label}
      aria-selected={selected}
      aria-hidden={!visible || undefined}
      onPointerMove={visible ? onPoint : undefined}
      onPointerDown={visible ? onPoint : undefined}
      onClick={visible ? event => onPick(false, event.nativeEvent.isTrusted) : undefined}
      className={cn("absolute inset-x-0 cursor-pointer", !visible && "pointer-events-none")}
      style={{ top: FIRST_ROW, height: ROW, y }}
    >
      <motion.div
        className="flex h-full items-center gap-[14px] px-6"
        initial={false}
        animate={{ opacity: visible ? 1 : 0, y: visible || reduced ? 0 : 8 }}
        transition={{
          opacity: visible
            ? { duration: T_ENTER, ease: EASE_ENTER, delay }
            : { duration: T_PRESS, ease: EASE_EXIT },
          y: reduced ? { duration: 0 } : { duration: visible ? T_TRAVEL : T_EXIT, ease: EASE_ENTER, delay },
        }}
      >
        <span aria-hidden className="size-7 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
        <Label label={item.label} query={query} />
      </motion.div>
    </motion.div>
  );
}
