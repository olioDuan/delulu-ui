"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface SentenceWord {
  id: string;
  /** Accessible name only. It is never drawn. */
  label: string;
  options: readonly string[];
  /** Starting option. Defaults to the first one. */
  defaultValue?: string;
}

export type SentencePart = string | SentenceWord;

export type SentenceValues = Readonly<Record<string, string>>;

export interface SentencePreferencesProps {
  parts?: readonly SentencePart[];
  /** Controlled values by word id. Words that are missing fall back to their default. */
  values?: SentenceValues;
  defaultValues?: SentenceValues;
  /** Fires on every save: the whole sentence, and the id of the word that changed. */
  onValuesChange?: (values: SentenceValues, changed: string) => void;
  className?: string;
  "aria-label"?: string;
}

export const DEFAULT_SENTENCE: readonly SentencePart[] = [
  "Tell me about",
  { id: "topic", label: "Topic", options: ["new songs", "concerts", "all"] },
  "by",
  { id: "channel", label: "Channel", options: ["text", "push", "email"], defaultValue: "push" },
  "and send the rest",
  "as a",
  { id: "cadence", label: "Rest of it", options: ["Sunday recap", "nightly recap", "instantly"] },
];

const CHIP_H = 38;
const ITEM_H = 36;
const ITEM_STEP = 38;
const POP_PAD = 6;
const CHIP_RADIUS = 8;
const POP_RADIUS = 16;
const DIM = 0.28;
const TRAVEL_EASE = "cubic-bezier(0.45, 0, 0.1, 1)";
const EXIT_EASE = "cubic-bezier(0.4, 0, 1, 1)";
const PRESS_EASE = "cubic-bezier(0.2, 0, 0, 1)";
const EXIT_RATE = T_TRAVEL / T_EXIT;

const ms = (seconds: number) => seconds * 1000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const canAnimate = (el: Element | null): el is HTMLElement => !!el && typeof el.animate === "function";

interface Anchor {
  left: number;
  top: number;
  width: number;
  slot: number;
  gen: number;
}

interface Unit {
  text?: string;
  word?: SentenceWord;
}

function toUnits(parts: readonly SentencePart[]): Unit[] {
  const units: Unit[] = [];
  let pending: string | undefined;
  for (const part of parts) {
    if (typeof part === "string") {
      if (pending !== undefined) units.push({ text: pending });
      pending = part;
    } else {
      units.push({ text: pending, word: part });
      pending = undefined;
    }
  }
  if (pending !== undefined) units.push({ text: pending });
  return units;
}

function startValue(word: SentenceWord, given?: string) {
  return given !== undefined && word.options.includes(given) ? given : (word.defaultValue ?? word.options[0]);
}

function currentTranslate(el: HTMLElement) {
  const transform = getComputedStyle(el).transform;
  const match = /^matrix\(([^)]+)\)$/.exec(transform);
  if (!match) return { x: 0, y: 0 };
  const m = match[1].split(",").map(Number);
  return { x: m[4] || 0, y: m[5] || 0 };
}

function scaleOf(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  return el.offsetWidth && rect.width ? rect.width / el.offsetWidth : 1;
}

interface ChipProps {
  word: SentenceWord;
  value: string;
  open: boolean;
  listId: string | undefined;
  activeId: string | undefined;
  flashKey: number;
  reduced: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onKeyUp: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
}

function Chip({ word, value, open, listId, activeId, flashKey, reduced, buttonRef, onClick, onKeyDown, onKeyUp }: ChipProps) {
  const [shown, setShown] = useState(value);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (value !== shown) {
    setLeaving(shown);
    setShown(value);
  }

  const button = useRef<HTMLButtonElement | null>(null);
  const shape = useRef<HTMLSpanElement>(null);
  const wash = useRef<HTMLSpanElement>(null);
  const current = useRef<HTMLSpanElement>(null);
  const outgoing = useRef<HTMLSpanElement>(null);
  const lastWidth = useRef<number | null>(null);
  const anims = useRef<Animation[]>([]);
  const previous = useRef(shown);

  useLayoutEffect(() => {
    const el = button.current;
    if (!el) return;
    const w1 = el.offsetWidth;
    const w0 = lastWidth.current;
    lastWidth.current = w1;
    if (leaving === null) return;
    const from = previous.current;
    previous.current = shown;
    for (const anim of anims.current) anim.cancel();
    anims.current = [];
    const settle = () => setLeaving(now => (now === leaving ? null : now));
    const incoming = current.current;
    const old = outgoing.current;
    if (!canAnimate(incoming) || !canAnimate(old) || w0 === null) {
      setLeaving(null);
      return;
    }
    const dir = word.options.indexOf(shown) >= word.options.indexOf(from) ? 1 : -1;
    const roll = reduced ? [] : [`translateY(${dir * 100}%)`, "translateY(0%)"];
    const gone = reduced ? [] : ["translateY(0%)", `translateY(${-dir * 100}%)`];
    const enter = incoming.animate(
      reduced
        ? { opacity: [0, 1] }
        : { transform: roll, opacity: [0, 1] },
      { duration: ms(reduced ? T_ENTER : T_TRAVEL), delay: reduced ? 0 : 60, easing: reduced ? "ease-out" : TRAVEL_EASE, fill: "backwards" },
    );
    const exit = old.animate(
      reduced ? { opacity: [1, 0] } : { transform: gone, opacity: [1, 0] },
      { duration: ms(T_EXIT), easing: EXIT_EASE, fill: "forwards" },
    );
    anims.current.push(enter, exit);
    exit.onfinish = settle;
    exit.oncancel = settle;
    const box = shape.current;
    if (canAnimate(box) && !reduced && w1 !== w0) {
      const full = Math.max(w0, w1);
      box.style.right = w0 > w1 ? `${w1 - w0}px` : "";
      const inset = (w: number) => `inset(0px ${full - w}px 0px 0px round ${CHIP_RADIUS}px)`;
      const grow = box.animate(
        { clipPath: [inset(w0), inset(w1)] },
        { duration: ms(T_TRAVEL), easing: TRAVEL_EASE },
      );
      const reset = () => { box.style.right = ""; };
      grow.onfinish = reset;
      grow.oncancel = reset;
      anims.current.push(grow);
    }
  }, [shown, leaving, reduced, word.options]);

  const lastFlash = useRef(flashKey);
  useLayoutEffect(() => {
    if (lastFlash.current === flashKey) return;
    lastFlash.current = flashKey;
    const layer = wash.current;
    if (!canAnimate(layer)) return;
    anims.current.push(layer.animate(
      { opacity: [0, 1, 0], offset: [0, 0.3, 1] },
      { duration: 640, delay: reduced ? 0 : 120, easing: "ease-in-out" },
    ));
  }, [flashKey, reduced]);

  useEffect(() => () => anims.current.forEach(anim => anim.cancel()), []);

  return (
    <button
      ref={el => {
        button.current = el;
        buttonRef(el);
      }}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listId}
      aria-activedescendant={activeId}
      aria-label={`${word.label}: ${value}`}
      data-sentence-word={word.id}
      data-open={open ? "" : undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      className="dl-focus-ring relative inline-block cursor-pointer rounded-[10px] px-2 py-0.5 font-semibold text-dl-ink-primary outline-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]"
    >
      <span ref={shape} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[10px] bg-dl-canvas">
        <span ref={wash} className="absolute inset-0 rounded-[10px] bg-dl-filler-strong opacity-0" />
      </span>
      <span className="relative block overflow-y-clip whitespace-nowrap">
        <span ref={current} className="block">{shown}</span>
        {leaving !== null && (
          <span ref={outgoing} aria-hidden="true" className="absolute inset-x-0 top-0 block">{leaving}</span>
        )}
      </span>
    </button>
  );
}

interface PopupProps {
  word: SentenceWord;
  value: string;
  anchor: Anchor;
  open: boolean;
  index: number;
  lit: boolean;
  reduced: boolean;
  listId: string;
  optionId: (index: number) => string;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
  onExited: () => void;
}

function Popup({ word, value, anchor, open, index, lit, reduced, listId, optionId, onHover, onPick, onExited }: PopupProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const clip = useRef<Animation | null>(null);
  const fade = useRef<Animation | null>(null);
  const exited = useRef(onExited);
  useLayoutEffect(() => {
    exited.current = onExited;
  });
  const slot = anchor.slot;
  const count = word.options.length;

  useLayoutEffect(() => {
    const box = surface.current;
    const layer = wrap.current;
    if (!canAnimate(box) || !canAnimate(layer)) {
      if (!open) exited.current();
      return;
    }
    if (!fade.current) {
      const x = POP_PAD;
      const y = POP_PAD - 1 + slot * ITEM_STEP;
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const from = `inset(${y}px ${w - x - anchor.width}px ${h - y - CHIP_H}px ${x}px round ${CHIP_RADIUS}px)`;
      const to = `inset(0px 0px 0px 0px round ${POP_RADIUS}px)`;
      if (!reduced) {
        clip.current = box.animate({ clipPath: [from, to] }, { duration: ms(T_TRAVEL), easing: TRAVEL_EASE, fill: "both" });
        clip.current.onfinish = () => {
          if (clip.current && clip.current.playbackRate < 0) exited.current();
        };
      }
      fade.current = layer.animate({ opacity: [0, 1] }, { duration: ms(reduced ? T_ENTER : T_PRESS), easing: reduced ? "ease-out" : PRESS_EASE, fill: "both" });
      if (reduced) {
        fade.current.onfinish = () => {
          if (fade.current && fade.current.playbackRate < 0) exited.current();
        };
      }
      return;
    }
    const rate = open ? 1 : -1;
    if (clip.current) clip.current.playbackRate = open ? 1 : -EXIT_RATE;
    fade.current.playbackRate = rate;
    clip.current?.play();
    fade.current.play();
  }, [open, reduced, slot, anchor.width]);

  useEffect(() => () => {
    clip.current?.cancel();
    fade.current?.cancel();
  }, []);

  const rowAt = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = surface.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const scale = el.offsetHeight && rect.height ? rect.height / el.offsetHeight : 1;
    return clamp(Math.floor(((event.clientY - rect.top) / scale - POP_PAD) / ITEM_STEP), 0, count - 1);
  };

  const style: CSSProperties = {
    left: anchor.left - POP_PAD,
    top: anchor.top + 1 - POP_PAD - slot * ITEM_STEP,
    minWidth: Math.max(112, anchor.width + POP_PAD * 2),
    filter: "drop-shadow(0 20px 20px rgb(0 0 0 / 0.18))",
  };

  return (
    <div
      ref={wrap}
      data-sentence-popup={word.id}
      className={cn("absolute z-20 w-max", !open && "pointer-events-none")}
      style={style}
    >
      <div
        ref={surface}
        id={listId}
        role="listbox"
        aria-label={word.label}
        onPointerMove={event => onHover(rowAt(event))}
        onPointerDown={event => onHover(rowAt(event))}
        onMouseDown={event => event.preventDefault()}
        className="relative flex flex-col gap-0.5 rounded-[16px] bg-dl-canvas p-1.5 shadow-[inset_0_0_0_1px_rgb(9_9_11/0.07)]"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1.5 h-9 rounded-[10px] bg-dl-inverse transition-[transform,opacity] duration-dl-travel ease-dl-travel motion-reduce:transition-opacity motion-reduce:duration-dl-press"
          style={{
            width: "calc(100% - 12px)",
            transform: `translateY(${POP_PAD + index * ITEM_STEP}px)`,
            opacity: lit ? 1 : 0,
            transitionDuration: lit ? undefined : "var(--dl-motion-press-duration)",
          }}
        />
        {word.options.map((option, i) => (
          <div
            key={option}
            id={optionId(i)}
            role="option"
            aria-selected={option === value}
            onClick={() => onPick(i)}
            className={cn(
              "relative flex cursor-pointer items-center whitespace-nowrap rounded-[10px] px-2 pr-7 font-semibold transition-colors duration-dl-press ease-dl-press",
              lit && i === index ? "text-dl-ink-inverse" : "text-dl-ink-faint",
            )}
            style={{ height: ITEM_H }}
          >
            {option}
          </div>
        ))}
      </div>
    </div>
  );
}

type Flight = { x: number; y: number };

export function SentencePreferences({
  parts = DEFAULT_SENTENCE,
  values: controlled,
  defaultValues,
  onValuesChange,
  className,
  "aria-label": ariaLabel = "Notification preferences",
}: SentencePreferencesProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const units = useMemo(() => toUnits(parts), [parts]);
  const words = useMemo(() => units.flatMap(u => (u.word ? [u.word] : [])), [units]);

  const [inner, setInner] = useState<SentenceValues>(() => defaultValues ?? {});
  const source = controlled ?? inner;
  const valueOf = (word: SentenceWord) => startValue(word, source[word.id]);
  const values: SentenceValues = Object.fromEntries(words.map(word => [word.id, valueOf(word)]));

  const [openId, setOpenId] = useState<string | null>(null);
  const [anchors, setAnchors] = useState<Record<string, Anchor>>({});
  const [cursor, setCursor] = useState({ index: 0, lit: false });
  const [flashes, setFlashes] = useState<Record<string, number>>({});
  const [announce, setAnnounce] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const chips = useRef(new Map<string, HTMLButtonElement>());
  const unitEls = useRef<(HTMLElement | null)[]>([]);
  const suppressSpace = useRef(false);

  const listId = (id: string) => `${uid}-list-${id}`;
  const optionId = (id: string, index: number) => `${uid}-opt-${id}-${index}`;

  const layout = useRef<Flight[] | null>(null);
  const flips = useRef<(Animation | undefined)[]>([]);

  const measure = useCallback(() => {
    const box = root.current;
    if (!box) return [];
    const origin = box.getBoundingClientRect();
    const scale = scaleOf(box);
    return unitEls.current.map(el => {
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      const flight = currentTranslate(el);
      return { x: (rect.left - origin.left) / scale - flight.x, y: (rect.top - origin.top) / scale - flight.y };
    });
  }, []);

  const signature = words.map(word => `${word.id}:${values[word.id]}`).join("|");
  useLayoutEffect(() => {
    const els = unitEls.current;
    const before = layout.current;
    const flying = els.map(el => (el ? currentTranslate(el) : { x: 0, y: 0 }));
    flips.current.forEach(anim => anim?.cancel());
    flips.current = [];
    const after = measure();
    if (before && before.length === after.length && !reduced) {
      els.forEach((el, i) => {
        if (!canAnimate(el)) return;
        const dx = before[i].x + flying[i].x - after[i].x;
        const dy = before[i].y + flying[i].y - after[i].y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
        flips.current[i] = el.animate(
          { transform: [`translate(${dx}px, ${dy}px)`, "translate(0px, 0px)"] },
          { duration: ms(T_TRAVEL), easing: TRAVEL_EASE },
        );
      });
    }
    layout.current = after;
  }, [signature, reduced, measure]);

  useEffect(() => {
    const box = root.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      layout.current = measure();
    });
    observer.observe(box);
    document.fonts?.ready.then(() => {
      layout.current = measure();
    }, () => {});
    return () => observer.disconnect();
  }, [measure]);

  useEffect(() => () => flips.current.forEach(anim => anim?.cancel()), []);

  const open = (word: SentenceWord, keyboard: boolean) => {
    const chip = chips.current.get(word.id);
    const box = root.current;
    if (!chip || !box) return;
    const origin = box.getBoundingClientRect();
    const rect = chip.getBoundingClientRect();
    const scale = scaleOf(box);
    const slot = Math.max(0, word.options.indexOf(valueOf(word)));
    const spot = { left: (rect.left - origin.left) / scale, top: (rect.top - origin.top) / scale, width: chip.offsetWidth };
    setAnchors(a => {
      const old = a[word.id];
      if (old && old.slot === slot) return { ...a, [word.id]: { ...old, ...spot } };
      return { ...a, [word.id]: { ...spot, slot, gen: (old?.gen ?? 0) + 1 } };
    });
    setCursor({ index: slot, lit: keyboard });
    setOpenId(word.id);
  };

  const close = () => setOpenId(null);

  const closeAll = useCallback(() => setOpenId(null), []);
  const gone = (id: string) => {
    setAnchors(a => Object.fromEntries(Object.entries(a).filter(([key]) => key !== id)));
  };

  const pick = (word: SentenceWord, index: number) => {
    const next = word.options[index];
    setOpenId(null);
    if (next === undefined || next === valueOf(word)) return;
    const merged = { ...values, [word.id]: next };
    if (controlled === undefined) setInner(merged);
    setFlashes(f => ({ ...f, [word.id]: (f[word.id] ?? 0) + 1 }));
    setAnnounce(`${word.label} set to ${next}`);
    onValuesChange?.(merged, word.id);
  };

  useEffect(() => {
    if (openId === null) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const inside = target && root.current?.contains(target);
      if (inside && target.closest("[data-sentence-popup], [data-sentence-word]")) return;
      setOpenId(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [openId]);

  const onKeyDown = (word: SentenceWord) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const isOpen = openId === word.id;
    const last = word.options.length - 1;
    if (!isOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        open(word, true);
      }
      return;
    }
    const move = (index: number) => {
      event.preventDefault();
      setCursor({ index: clamp(index, 0, last), lit: true });
    };
    switch (event.key) {
      case "ArrowDown": return move(cursor.index + 1);
      case "ArrowUp": return move(cursor.index - 1);
      case "Home": return move(0);
      case "End": return move(last);
      case "Enter":
      case " ":
        event.preventDefault();
        suppressSpace.current = event.key === " ";
        return pick(word, cursor.index);
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        return close();
      case "Tab":
        return pick(word, cursor.lit ? cursor.index : word.options.indexOf(valueOf(word)));
    }
  };

  const onKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " " && suppressSpace.current) {
      suppressSpace.current = false;
      event.preventDefault();
    }
  };

  const onClick = (word: SentenceWord) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (openId === word.id) return close();
    open(word, event.isTrusted && event.detail === 0);
  };

  const dimmed = openId !== null;

  return (
    <div
      ref={root}
      role="group"
      aria-label={ariaLabel}
      data-sentence-preferences=""
      data-open={openId ?? undefined}
      onReset={closeAll}
      className={cn("relative w-[316px] text-[23px] leading-[34px] tracking-[-0.4px]", className)}
    >
      <div
        className="flex flex-wrap items-center gap-x-[7px] gap-y-2"
        style={{ opacity: dimmed ? DIM : 1, transition: `opacity ${dimmed ? "var(--dl-motion-enter)" : "var(--dl-motion-exit)"}` }}
      >
        {units.map((unit, i) => {
          const word = unit.word;
          return (
            <span
              key={i}
              ref={el => {
                unitEls.current[i] = el;
              }}
              className={cn("inline-flex items-center gap-[7px] whitespace-nowrap", !word && "py-0.5")}
            >
              {unit.text !== undefined && <span className="font-normal text-dl-ink-muted">{unit.text}</span>}
              {word && (
                <Chip
                  word={word}
                  value={values[word.id]}
                  open={openId === word.id}
                  listId={openId === word.id ? listId(word.id) : undefined}
                  activeId={openId === word.id ? optionId(word.id, cursor.index) : undefined}
                  flashKey={flashes[word.id] ?? 0}
                  reduced={reduced}
                  buttonRef={el => {
                    if (el) chips.current.set(word.id, el);
                    else chips.current.delete(word.id);
                  }}
                  onClick={onClick(word)}
                  onKeyDown={onKeyDown(word)}
                  onKeyUp={onKeyUp}
                />
              )}
            </span>
          );
        })}
      </div>
      {words.map(word => {
        const anchor = anchors[word.id];
        if (!anchor) return null;
        const isOpen = openId === word.id;
        return (
          <Popup
            key={`${word.id}-${anchor.gen}`}
            word={word}
            value={values[word.id]}
            anchor={anchor}
            open={isOpen}
            index={cursor.index}
            lit={isOpen && cursor.lit}
            reduced={reduced}
            listId={listId(word.id)}
            optionId={index => optionId(word.id, index)}
            onHover={index => isOpen && setCursor({ index, lit: true })}
            onPick={index => pick(word, index)}
            onExited={() => gone(word.id)}
          />
        );
      })}
      <span role="status" aria-live="polite" className="sr-only">{announce}</span>
    </div>
  );
}
