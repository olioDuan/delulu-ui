"use client";

import { animate, motion, useMotionValue, useSpring, useTransform, type MotionValue } from "motion/react";
import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type InputHTMLAttributes, type MouseEvent, type PointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const WIDTH = 336;
const TEXT_LEFT = 28;
const TEXT_WIDTH = 220;
const EYES_CENTER = { x: 287, y: 34 };
const CELL = 16;
const DOT = 9;
const CELL_MS = 220;
const STAGGER_MS = 32;
const SPREAD_MS = 320;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const stagger = (n: number) => Math.min(STAGGER_MS, SPREAD_MS / Math.max(1, n - 1));
const waveMs = (n: number) => stagger(n) * Math.max(0, n - 1) + CELL_MS;

export function cellProgress(i: number, n: number, ms: number) {
  return travelEase(clamp((ms - i * stagger(n)) / CELL_MS, 0, 1));
}

export function pointerLook(dx: number, dy: number) {
  const distance = Math.hypot(dx, dy);
  if (!distance) return { x: 0, y: 0 };
  const reach = Math.min(1, distance / 60) / distance;
  return { x: dx * reach * 5.5, y: dy * reach * 7 };
}

export function caretLook(x: number) {
  const t = clamp((x - TEXT_LEFT) / TEXT_WIDTH, 0, 1);
  return { x: -5.5 + 4 * t * t, y: 1 };
}

const OPEN = [5, 24, 5, 16.268, 9.925, 10, 16, 10, 22.075, 10, 27, 16.268, 27, 24,
  27, 31.732, 22.075, 38, 16, 38, 9.925, 38, 5, 31.732, 5, 24];
const SHUT = [5, 24, 8.667, 27, 12.333, 28.5, 16, 28.5, 19.667, 28.5, 23.333, 27, 27, 24,
  23.333, 27, 19.667, 28.5, 16, 28.5, 12.333, 28.5, 8.667, 27, 5, 24];

function lidPath(dx: number, p: number) {
  const n = OPEN.map((from, i) => Math.round((from + (SHUT[i] - from) * p + (i % 2 ? 0 : dx)) * 1000) / 1000);
  const curves = [2, 8, 14, 20].map(i => `C${n.slice(i, i + 6).join(" ")}`);
  return `M${n[0]} ${n[1]}${curves.join("")}Z`;
}

function Eye({ dx, lid, x, y }: { dx: number; lid: MotionValue<number>; x: MotionValue<number>; y: MotionValue<number> }) {
  const clip = useId();
  const d = useTransform(lid, p => lidPath(dx, p));
  const lidWidth = useTransform(lid, p => 3.5 * p);
  return (
    <g>
      <clipPath id={clip}>
        <motion.path d={d} />
      </clipPath>
      <motion.path data-lid="" d={d} fill="currentColor" stroke="currentColor" strokeWidth={lidWidth} strokeLinecap="round" strokeLinejoin="round" />
      <g clipPath={`url(#${clip})`}>
        <motion.g data-pupil="" data-look="0,0" style={{ x, y }}>
          <circle cx={16 + dx} cy={24} r={4.5} className="fill-dl-canvas" />
        </motion.g>
      </g>
    </g>
  );
}

export interface PeekPasswordProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "type" | "onChange" | "className" | "size"> {
  /** Shows the password from the start. Hidden by default. */
  defaultRevealed?: boolean;
  onRevealedChange?: (revealed: boolean) => void;
  onChange?: (value: string) => void;
  /** Marks the field invalid. The eyes shake each time this changes to a truthy value. */
  invalid?: boolean | number;
  className?: string;
}

export function PeekPassword({
  defaultValue, defaultRevealed = false, onRevealedChange, onChange, invalid = false, className,
  id, placeholder = "Password", autoComplete = "current-password", onInput, onFocus, onBlur,
  "aria-label": label = "Password", ...inputProps
}: PeekPasswordProps) {
  const reduced = useReducedMotion();
  const fallbackId = useId();
  const inputId = id ?? fallbackId;

  const [value, setValue] = useState(() => String(defaultValue ?? ""));
  const [revealed, setRevealed] = useState(defaultRevealed);
  const [waving, setWaving] = useState(false);
  const [sel, setSel] = useState({ start: 0, end: 0, backward: false });
  const [focused, setFocused] = useState(false);
  const [ghost, setGhost] = useState(false);
  const [ring, setRing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [onScreen, setOnScreen] = useState(() => typeof IntersectionObserver === "undefined");

  const chars = Array.from(value);
  const count = chars.length;
  const shut = !revealed && count > 0;
  const showLetters = revealed || (waving && !reduced);
  const caret = focused || ghost;
  const lifted = caret || hovered;

  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const caretEl = useRef<HTMLSpanElement>(null);
  const selectionEl = useRef<HTMLSpanElement>(null);
  const mask = useRef<number[]>([]);
  const advances = useRef<number[]>([]);
  const bounds = useRef<number[]>([0]);
  const scroll = useRef(0);
  const watching = useRef<"caret" | "pointer" | "none">("none");
  const last = useRef(value);
  const pointerType = useRef("mouse");
  const pointerFocus = useRef(false);
  const anchor = useRef<number | null>(null);

  const lidLeft = useMotionValue(shut ? 1 : 0);
  const lidRight = useMotionValue(shut ? 1 : 0);
  const lookX = useMotionValue(0);
  const lookY = useMotionValue(0);
  const springX = useSpring(lookX, { stiffness: 170, damping: 24, mass: 0.7 });
  const springY = useSpring(lookY, { stiffness: 170, damping: 24, mass: 0.7 });
  const shakeX = useMotionValue(0);
  const eyesOpacity = useMotionValue(1);

  const aim = useCallback((look: { x: number; y: number }) => {
    lookX.set(look.x);
    lookY.set(look.y);
    const text = `${Math.round(look.x * 10) / 10},${Math.round(look.y * 10) / 10}`;
    root.current?.querySelectorAll("[data-pupil]").forEach(pupil => pupil.setAttribute("data-look", text));
  }, [lookX, lookY]);

  const paint = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const cells = el.querySelectorAll<HTMLElement>("[data-cell]");
    const edges = [0];
    let x = 0;
    cells.forEach((cell, i) => {
      const q = mask.current[i] ?? 1;
      const advance = advances.current[i] ?? CELL;
      const letter = cell.querySelector<HTMLElement>("[data-letter]");
      const dot = cell.querySelector<HTMLElement>("[data-dot]")!;
      if (letter) {
        letter.style.transform = `translateX(${x}px)`;
        letter.style.opacity = String(1 - q);
      }
      const center = advance / 2 + (DOT / 2 - advance / 2) * q;
      dot.style.transform = `translateX(${x + center - DOT / 2}px) scale(${0.4 + 0.6 * q})`;
      dot.style.opacity = String(q);
      x += advance + (CELL - advance) * q;
      edges.push(x - 4 * q);
    });
    bounds.current = edges;

    const field = input.current;
    const typed = field?.value ?? "";
    const cellAt = (unit: number) => Math.min(cells.length, Array.from(typed.slice(0, unit)).length);
    const start = cellAt(field?.selectionStart ?? typed.length);
    const end = cellAt(field?.selectionEnd ?? typed.length);
    const caretX = edges[field?.selectionDirection === "backward" ? start : end] ?? 0;
    if (caretX - scroll.current > TEXT_WIDTH - 2) scroll.current = caretX - TEXT_WIDTH + 2;
    if (caretX < scroll.current) scroll.current = caretX;
    scroll.current = clamp(scroll.current, 0, Math.max(0, x + 2 - TEXT_WIDTH));
    el.style.transform = `translateX(${-scroll.current}px)`;
    if (caretEl.current) caretEl.current.style.transform = `translateX(${caretX}px)`;
    if (selectionEl.current) {
      selectionEl.current.style.transform = `translateX(${edges[start] ?? 0}px) scaleX(${(edges[end] ?? 0) - (edges[start] ?? 0)})`;
    }
    if (watching.current === "caret") aim(caretLook(TEXT_LEFT + caretX - scroll.current));
  }, [aim]);

  const measure = useCallback(() => {
    strip.current?.querySelectorAll<HTMLElement>("[data-letter]").forEach((letter, i) => {
      advances.current[i] = parseFloat(getComputedStyle(letter).width) || 10;
    });
  }, []);

  const sync = useCallback(() => {
    const field = input.current;
    if (!field) return false;
    const next = field.value;
    setSel({
      start: field.selectionStart ?? next.length,
      end: field.selectionEnd ?? next.length,
      backward: field.selectionDirection === "backward",
    });
    if (next === last.current) return false;
    last.current = next;
    setValue(next);
    onChange?.(next);
    return true;
  }, [onChange]);

  useLayoutEffect(() => {
    const target = revealed ? 0 : 1;
    mask.current = Array.from({ length: count }, (_, i) => mask.current[i] ?? target);
    measure();
    paint();
  });

  useLayoutEffect(() => {
    const target = revealed ? 0 : 1;
    const from = mask.current.slice();
    const n = from.length;
    if (!n) return;
    if (reduced) {
      mask.current = from.map(() => target);
      paint();
      return;
    }
    const total = waveMs(n);
    const wave = animate(0, total, {
      duration: total / 1000,
      ease: "linear",
      onUpdate: ms => {
        mask.current = mask.current.map((q, i) => (i < n ? from[i] + (target - from[i]) * cellProgress(i, n, ms) : q));
        paint();
      },
      onComplete: () => setWaving(false),
    });
    return () => wave.stop();
  }, [revealed, reduced, paint]);

  useEffect(() => {
    const to = shut ? 1 : 0;
    if ([lidLeft, lidRight].every(lid => !lid.isAnimating() && lid.get() === to)) return;
    if (reduced) {
      lidLeft.set(to);
      lidRight.set(to);
      const fade = animate(eyesOpacity, [0.35, 1], { duration: T_ENTER });
      return () => fade.complete();
    }
    const options = { duration: shut ? T_ENTER : T_TRAVEL, ease: EASE_TRAVEL };
    const lids = [animate(lidLeft, to, options), animate(lidRight, to, { ...options, delay: shut ? 0 : 0.14 })];
    return () => lids.forEach(lid => lid.stop());
  }, [shut, reduced, lidLeft, lidRight, eyesOpacity]);

  useEffect(() => {
    if (shut || reduced || !onScreen) return;
    let timer: number;
    let lids: ReturnType<typeof animate>[] = [];
    const next = () => {
      timer = window.setTimeout(() => {
        lids = [lidLeft, lidRight].map(lid => animate(lid, [0, 1, 0], { duration: 0.22 }));
        next();
      }, 2600 + Math.random() * 3200);
    };
    next();
    return () => {
      window.clearTimeout(timer);
      lids.forEach(lid => lid.complete());
    };
  }, [shut, reduced, onScreen, lidLeft, lidRight]);

  const shaken = useRef(invalid);
  useEffect(() => {
    if (shaken.current === invalid) return;
    shaken.current = invalid;
    const el = root.current;
    if (!invalid || !el) return;
    el.dataset.shakes = String(Number(el.dataset.shakes ?? 0) + 1);
    const shake = reduced
      ? animate(eyesOpacity, [1, 0.3, 1], { duration: T_TRAVEL })
      : animate(shakeX, [0, -6, 5, -4, 2, 0], { duration: 0.42, ease: "easeInOut" });
    return () => shake.complete();
  }, [invalid, reduced, shakeX, eyesOpacity]);

  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => setOnScreen(entries[entries.length - 1].isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const field = input.current;
    const form = field?.form;
    let timer: number | undefined;
    const submit = () => setRevealed(false);
    const reset = () => {
      timer = window.setTimeout(() => {
        sync();
        setGhost(false);
      });
    };
    form?.addEventListener("submit", submit);
    form?.addEventListener("reset", reset);
    return () => {
      window.clearTimeout(timer);
      form?.removeEventListener("submit", submit);
      form?.removeEventListener("reset", reset);
    };
  }, [sync]);

  useEffect(() => {
    const timer = input.current?.value !== last.current ? window.setTimeout(sync) : undefined;
    let gone = false;
    document.fonts?.ready.then(() => {
      if (gone) return;
      measure();
      paint();
    }, () => {});
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [sync, measure, paint]);

  const toggle = () => {
    const next = !revealed;
    if (count && !reduced) setWaving(true);
    setRevealed(next);
    setGhost(false);
    onRevealedChange?.(next);
    if (!count && next && !reduced) [lidLeft, lidRight].forEach(lid => animate(lid, [0, 1, 0], { duration: 0.26 }));
  };

  const offsetAt = (clientX: number) => {
    const field = input.current!;
    const box = field.getBoundingClientRect();
    const x = (clientX - box.left) * (box.width ? TEXT_WIDTH / box.width : 1) + scroll.current;
    const edges = bounds.current;
    let best = 0;
    for (let i = 1; i < edges.length; i++) if (Math.abs(edges[i] - x) < Math.abs(edges[best] - x)) best = i;
    return Array.from(field.value).slice(0, best).join("").length;
  };

  const select = (from: number, to: number) => {
    watching.current = "caret";
    input.current!.setSelectionRange(Math.min(from, to), Math.max(from, to), to < from ? "backward" : "forward");
    sync();
  };

  const pointerDown = (event: PointerEvent<HTMLInputElement>) => {
    pointerType.current = event.pointerType;
    pointerFocus.current = true;
    setRing(false);
    if (event.pointerType === "touch" || event.button !== 0) return;
    anchor.current = offsetAt(event.clientX);
    if (event.nativeEvent.isTrusted) event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const mouseDown = (event: MouseEvent<HTMLInputElement>) => {
    if (pointerType.current === "touch" || event.button !== 0) return;
    event.preventDefault();
    const field = event.currentTarget;
    const at = anchor.current ?? offsetAt(event.clientX);
    if (event.nativeEvent.isTrusted) field.focus({ preventScroll: true });
    if (event.detail > 1) select(0, field.value.length);
    else select(at, at);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    const box = event.currentTarget.getBoundingClientRect();
    const scale = box.width / WIDTH || 1;
    watching.current = "pointer";
    aim(pointerLook((event.clientX - box.left) / scale - EYES_CENTER.x, (event.clientY - box.top) / scale - EYES_CENTER.y));
  };

  const leave = () => {
    setHovered(false);
    if (caret) {
      watching.current = "caret";
      paint();
      return;
    }
    watching.current = "none";
    aim({ x: 0, y: 0 });
  };

  const fade = { transition: "opacity var(--dl-motion-enter)" };

  return (
    <div
      ref={root}
      data-peek-password=""
      data-eyes={shut ? "shut" : "open"}
      className={cn("relative h-[68px] w-[336px] font-sans", className)}
      onPointerMove={move}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={leave}
    >
      <span aria-hidden="true" className="absolute inset-0 rounded-full shadow-[0_8px_22px_rgb(0_0_0/0.08)]" style={{ ...fade, opacity: lifted ? 0 : 1 }} />
      <span aria-hidden="true" className="absolute inset-0 rounded-full shadow-[0_18px_34px_rgb(0_0_0/0.18)]" style={{ ...fade, opacity: lifted ? 1 : 0 }} />
      <span aria-hidden="true" className="absolute inset-0 rounded-full border border-dl-ink-primary/5 bg-dl-canvas" />
      <span aria-hidden="true" className="absolute inset-0 rounded-full shadow-[var(--dl-focus-ring)]" style={{ ...fade, opacity: ring ? 1 : 0 }} />

      <input
        {...inputProps}
        ref={input}
        id={inputId}
        type={revealed ? "text" : "password"}
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        data-empty={count ? undefined : ""}
        onInput={event => {
          const field = event.currentTarget;
          watching.current = "caret";
          setGhost(!event.nativeEvent.isTrusted && document.activeElement !== field && field.value !== "");
          if (!field.value && document.activeElement !== field) {
            watching.current = "none";
            aim({ x: 0, y: 0 });
          }
          sync();
          onInput?.(event);
        }}
        onSelect={event => {
          inputProps.onSelect?.(event);
          sync();
        }}
        onKeyUp={event => {
          inputProps.onKeyUp?.(event);
          sync();
        }}
        onFocus={event => {
          setFocused(true);
          setGhost(false);
          setRing(!pointerFocus.current);
          watching.current = "caret";
          sync();
          onFocus?.(event);
        }}
        onBlur={event => {
          pointerFocus.current = false;
          setFocused(false);
          setGhost(false);
          setRing(false);
          watching.current = "none";
          aim({ x: 0, y: 0 });
          onBlur?.(event);
        }}
        onPointerDown={event => {
          inputProps.onPointerDown?.(event);
          pointerDown(event);
        }}
        onPointerMove={event => {
          inputProps.onPointerMove?.(event);
          if (anchor.current !== null && event.buttons & 1) select(anchor.current, offsetAt(event.clientX));
        }}
        onPointerUp={event => {
          inputProps.onPointerUp?.(event);
          anchor.current = null;
        }}
        onPointerCancel={event => {
          inputProps.onPointerCancel?.(event);
          anchor.current = null;
        }}
        onMouseDown={event => {
          inputProps.onMouseDown?.(event);
          mouseDown(event);
        }}
        onClick={event => {
          inputProps.onClick?.(event);
          if (pointerType.current !== "touch") return;
          const field = event.currentTarget;
          if (field.selectionStart !== field.selectionEnd) return;
          const at = offsetAt(event.clientX);
          select(at, at);
        }}
        className="peer absolute top-0 left-[28px] h-full w-[220px] border-0 bg-transparent p-0 text-[19px] font-medium text-transparent caret-transparent outline-none [-webkit-text-fill-color:transparent] selection:bg-transparent placeholder:text-dl-ink-faint placeholder:[-webkit-text-fill-color:var(--dl-ink-faint)] autofill:[transition:background-color_99999s] data-[empty]:autofill:[-webkit-text-fill-color:var(--dl-ink-primary)] [&::-ms-reveal]:hidden"
      />

      <div data-mirror="" aria-hidden="true" className="pointer-events-none absolute top-0 left-[28px] h-full w-[220px] overflow-hidden text-[19px] font-medium text-dl-ink-primary [font-kerning:none] [font-variant-ligatures:none]">
        <div ref={strip} className="absolute inset-0">
          {focused && sel.start !== sel.end && <span ref={selectionEl} className="absolute top-[22px] left-0 h-6 w-px origin-left bg-dl-ink-primary/15" />}
          {chars.map((char, i) => (
            <span key={i} data-cell="">
              {showLetters && <span data-letter="" className="absolute top-[22px] left-0 leading-6 whitespace-pre">{char}</span>}
              <span data-dot="" className="absolute top-[29.5px] left-0 size-[9px] rounded-full bg-dl-ink-primary" />
            </span>
          ))}
          {caret && !(focused && sel.start !== sel.end) && (
            <span ref={caretEl} data-caret="" className="absolute top-[22px] left-0 h-6 w-0.5">
              <motion.span
                key={`${value.length}:${sel.start}:${sel.end}`}
                className="block size-full rounded-[1px] bg-dl-ink-primary"
                animate={onScreen ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
                transition={onScreen ? { duration: 1.06, times: [0, 0.5, 0.5, 1], repeat: Infinity } : { duration: T_EXIT }}
              />
            </span>
          )}
        </div>
      </div>

      <button
        type="button"
        aria-label="Show password"
        aria-pressed={revealed}
        aria-controls={inputId}
        onMouseDown={event => event.preventDefault()}
        onClick={toggle}
        className="dl-focus-ring absolute top-[10px] left-[258px] h-12 w-[58px] cursor-pointer touch-manipulation rounded-full text-dl-ink-primary outline-none"
      >
        <motion.svg width="58" height="48" viewBox="0 0 58 48" fill="none" aria-hidden="true" className="block overflow-visible" style={{ x: shakeX, opacity: eyesOpacity }}>
          <Eye dx={0} lid={lidLeft} x={reduced ? lookX : springX} y={reduced ? lookY : springY} />
          <Eye dx={26} lid={lidRight} x={reduced ? lookX : springX} y={reduced ? lookY : springY} />
        </motion.svg>
      </button>
    </div>
  );
}
