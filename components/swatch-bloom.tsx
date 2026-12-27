"use client";

import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL, bezier, easeMicro, travelEase,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { RollHex } from "./swatch-bloom/roll-hex";

export interface SwatchBloomProps {
  /** The starting color, six hex digits with or without `#`. */
  defaultValue?: string;
  /** Called with the new color (six uppercase hex digits, no `#`) whenever it changes. */
  onValueChange?: (hex: string) => void;
  className?: string;
}

const BOX_W = 210;
const BOX_H = 270;
const C = 105;
const PILL = { left: 28.5, top: 105, w: 153, h: 60 };
const DISC = 30;
const REST = { x: PILL.left + DISC, y: PILL.top + DISC };
const OPEN_R = 20;
const OPEN_DISC = 32 / 40;
const CODE = { x: C, y: 243 };
const CODE_RISE = 6;

export const RINGS = [
  { r: 38, size: 3.6 },
  { r: 58, size: 4.75 },
  { r: 78, size: 5.9 },
  { r: 98, size: 7.05 },
] as const;
export const HUES = 18;
const PALETTE = [
  "E89C9C E8B59C E8CE9C E8E89C CEE89C B5E89C 9CE89C 9CE8B5 9CE8CE 9CE8E8 9CCEE8 9CB5E8 9C9CE8 B59CE8 CE9CE8 E89CE8 E89CCE E89CB5",
  "DF7E7E DF9F7E DFBF7E DFDF7E BFDF7E 9FDF7E 7EDF7E 7EDF9F 7EDFBF 7EDFDF 7EBFDF 7E9FDF 7E7EDF 9F7EDF BF7EDF DF7EDF DF7EBF DF7E9F",
  "D56262 D58862 D5AF62 D5D562 AFD562 88D562 62D562 62D588 62D5AF 62D5D5 62AFD5 6288D5 6262D5 8862D5 AF62D5 D562D5 D562AF D56288",
  "CB4646 CB7246 CB9F46 CBCB46 9FCB46 72CB46 46CB46 46CB72 46CB9F 46CBCB 469FCB 4672CB 4646CB 7246CB 9F46CB CB46CB CB469F CB4672",
].map(row => row.split(" "));

const round = (v: number) => Math.round(v * 100) / 100;
export type SwatchDot = { index: number; ring: number; hue: number; hex: string; x: number; y: number; size: number };
export const DOTS: readonly SwatchDot[] = RINGS.flatMap((ring, k) =>
  PALETTE[k].map((hex, h) => {
    const a = (h * (360 / HUES) * Math.PI) / 180;
    return { index: k * HUES + h, ring: k, hue: h, hex, x: round(C + ring.r * Math.cos(a)), y: round(C + ring.r * Math.sin(a)), size: ring.size };
  }),
);

const PICK_R = 15;
const HOVER_R = 22;
export const hoverScale = (size: number) => Math.max(2, 9 / size);
const PUSH_R = 44;
const PUSH = 7;
const NEAR_GROW = 0.25;
const SEL_RING = 3;
const selScale = (size: number) => Math.max(1.45, 8.5 / size);
const RIPPLE_SPRING = { type: "spring", visualDuration: T_ENTER, bounce: 0.15 } as const;

const MORPH_END = 0.4;
const SPREAD_START = 0.12;
const SPREAD_END = 0.62;
const RING_REST = 0.86;
const RING_START = 0.16;
const RING_STEP = 0.1;
const RING_SPAN = 0.54;
const OPEN_TIME = 0.62;
const CLOSE_TIME = 0.4;
const BLOOM_EASE = [0.3, 0.05, 0.4, 1] as const;
const POP = 1.4;
const enterEase = bezier(EASE_ENTER);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const morphOf = (b: number) => travelEase(clamp01(b / MORPH_END));
export const ringProgress = (b: number, k: number) =>
  clamp01(Math.round(((b - RING_START - RING_STEP * k) / RING_SPAN) * 1e6) / 1e6);
export const spreadOf = (b: number) => enterEase(clamp01((b - SPREAD_START) / (SPREAD_END - SPREAD_START)));
export const pop = (q: number) => {
  const t = q - 1;
  return 1 + (POP + 1) * t * t * t + POP * t * t;
};

function swatchAt(b: number, reduced: boolean) {
  const m = reduced ? (b < 0.5 ? 0 : 1) : morphOf(b);
  return { x: lerp(REST.x, C, m), y: lerp(REST.y, C, m), m };
}

export function parseHex(text: string): string | null {
  const match = /#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(text.trim());
  if (!match) return null;
  const h = match[1].toUpperCase();
  return h.length === 3 ? [...h].map(c => c + c).join("") : h;
}

const rgb = (hex: string) => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));

export function nearestByColor(hex: string): number {
  const [r, g, b] = rgb(parseHex(hex) ?? "000000");
  let best = 0;
  let bestD = Infinity;
  for (const dot of DOTS) {
    const [r2, g2, b2] = rgb(dot.hex);
    const mean = (r + r2) / 2;
    const d = (2 + mean / 256) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (2 + (255 - mean) / 256) * (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = dot.index;
    }
  }
  return best;
}

export function nearestDot(x: number, y: number, max = PICK_R): number | null {
  let best: number | null = null;
  let bestD = max;
  for (const dot of DOTS) {
    const d = Math.hypot(dot.x - x, dot.y - y);
    if (d <= bestD) {
      bestD = d;
      best = dot.index;
    }
  }
  return best;
}

const NEAREST = DOTS.map(d => Math.min(...DOTS.filter(o => o !== d).map(o => Math.hypot(o.x - d.x, o.y - d.y))));

export function ripple(index: number, hover: number | null): { x: number; y: number; near: number } {
  if (hover === null || hover === index) return { x: 0, y: 0, near: 0 };
  const h = DOTS[hover];
  const d = DOTS[index];
  const dist = Math.hypot(d.x - h.x, d.y - h.y);
  if (dist >= PUSH_R) return { x: 0, y: 0, near: 0 };
  const near = clamp01((PUSH_R - dist) / (PUSH_R - NEAREST[hover]));
  let x = d.x + ((d.x - h.x) / dist) * PUSH * near;
  let y = d.y + ((d.y - h.y) / dist) * PUSH * near;
  const keep = OPEN_R + SEL_RING + d.size * (1 + NEAR_GROW);
  const r = Math.hypot(x - C, y - C);
  if (r < keep) {
    x = C + ((x - C) * keep) / r;
    y = C + ((y - C) * keep) / r;
  }
  return { x: round(x - d.x), y: round(y - d.y), near };
}

export function stepDot(index: number, dHue: number, dRing: number): number {
  const dot = DOTS[index];
  const ring = Math.min(RINGS.length - 1, Math.max(0, dot.ring + dRing));
  const hue = (dot.hue + dHue + HUES) % HUES;
  return ring * HUES + hue;
}

const normalize = (hex: string) => parseHex(hex) ?? "D9794A";
const indexOf = (hex: string) => {
  const i = DOTS.findIndex(d => d.hex === hex);
  return i < 0 ? null : i;
};

type Drag = { pointerId: number; trusted: boolean; el: HTMLElement };

function Dot({ dot, bloom, rm, selected, hover, reduced }: {
  dot: SwatchDot;
  bloom: MotionValue<number>;
  rm: MotionValue<number>;
  selected: boolean;
  hover: number | null;
  reduced: boolean;
}) {
  const on = hover === dot.index;
  const K = hoverScale(dot.size);
  const pushX = useMotionValue(0);
  const pushY = useMotionValue(0);
  const mult = useMotionValue(selected ? selScale(dot.size) : 1);
  const ringOn = useMotionValue(selected ? 1 : 0);
  const shade = useMotionValue(0);

  const transform = useTransform([bloom, pushX, pushY, rm], ([b, x, y, r]: number[]) => {
    if (r) return "none";
    const q = ringProgress(b, dot.ring);
    const spread = spreadOf(b);
    const g = spread * (RING_REST + (1 - RING_REST) * pop(q));
    const o = swatchAt(b, false);
    return `translate(${(o.x - dot.x) * (1 - g) + x * q}px, ${(o.y - dot.y) * (1 - g) + y * q}px) scale(${Math.max(0, g)})`;
  });
  const opacity = useTransform(bloom, b => clamp01(ringProgress(b, dot.ring) / 0.35));
  const D = dot.size * K;
  const R = D + SEL_RING;
  const colorScale = useTransform(mult, m => m / K);
  const ringScale = useTransform([mult, ringOn], ([m, v]: number[]) => (dot.size * m + SEL_RING * v) / R);

  useEffect(() => {
    const { x, y, near } = ripple(dot.index, hover);
    const size = on && !reduced ? K : selected ? selScale(dot.size) : 1 + NEAR_GROW * (reduced ? 0 : near);
    const ring = on || selected ? 1 : 0;
    const move = reduced
      ? { duration: T_ENTER, ease: EASE_EXIT }
      : hover !== null
        ? RIPPLE_SPRING
        : selected
          ? { type: "spring" as const, visualDuration: T_TRAVEL * 0.8, bounce: 0.35 }
          : { duration: T_EXIT, ease: EASE_EXIT };
    const runs = [
      animate(pushX, reduced ? 0 : x, move),
      animate(pushY, reduced ? 0 : y, move),
      animate(mult, size, move),
      animate(ringOn, ring, reduced || !ring ? { duration: ring ? T_ENTER : T_EXIT, ease: EASE_EXIT } : move),
      animate(shade, on ? 1 : 0, { duration: on ? T_ENTER : T_EXIT, ease: EASE_EXIT }),
    ];
    return () => runs.forEach(run => run.stop());
  }, [dot.index, dot.size, hover, on, selected, reduced, K, pushX, pushY, mult, ringOn, shade]);

  return (
    <motion.span
      role="option"
      aria-selected={selected}
      aria-label={dot.hex}
      data-dot={dot.index}
      data-selected={selected || undefined}
      data-hover={on || undefined}
      className="absolute"
      style={{ left: dot.x, top: dot.y, width: 0, height: 0, transform, opacity, zIndex: on ? 3 : selected ? 2 : 1, willChange: "auto" }}
    >
      <motion.span
        aria-hidden
        data-shade=""
        className="absolute rounded-full shadow-[0_1px_5px_rgba(0,0,0,0.16)]"
        style={{ left: -R, top: -R, width: R * 2, height: R * 2, opacity: shade, scale: ringScale, willChange: "auto" }}
      />
      <motion.span
        aria-hidden
        className="absolute rounded-full bg-white"
        style={{ left: -R, top: -R, width: R * 2, height: R * 2, opacity: ringOn, scale: ringScale, willChange: "auto" }}
      />
      <motion.span
        aria-hidden
        className="absolute rounded-full"
        style={{ left: -D, top: -D, width: D * 2, height: D * 2, backgroundColor: `#${dot.hex}`, scale: colorScale, willChange: "auto" }}
      />
    </motion.span>
  );
}

export function SwatchBloom({ defaultValue = "D9794A", onValueChange, className }: SwatchBloomProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const rm = useMotionValue(0);
  useLayoutEffect(() => {
    reducedRef.current = reduced;
    rm.set(reduced ? 1 : 0);
  });

  const [hex, setHexState] = useState(() => normalize(defaultValue));
  const hexRef = useRef(hex);
  const [selected, setSelectedState] = useState<number | null>(() => indexOf(normalize(defaultValue)));
  const selectedRef = useRef(selected);
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);
  const [message, setMessage] = useState("");
  const onChangeRef = useRef(onValueChange);
  useLayoutEffect(() => {
    onChangeRef.current = onValueChange;
  });

  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const openHex = useRef(hex);
  const [engaged, setEngaged] = useState(false);
  const engagedRef = useRef(false);
  const listId = useId();

  const bloom = useMotionValue(0);
  const px = useRef(-999);
  const py = useRef(-999);
  const lens = useRef(false);
  const [hover, setHoverState] = useState<number | null>(null);
  const hoverRef = useRef<number | null>(null);
  const pulse = useMotionValue(1);
  const bloomAnim = useRef<{ stop: () => void } | null>(null);
  const pulseAnim = useRef<{ stop: () => void } | null>(null);

  const puckX = useTransform([bloom, rm], ([b, r]: number[]) => swatchAt(b, !!r).x - REST.x);
  const puckY = useTransform([bloom, rm], ([b, r]: number[]) => swatchAt(b, !!r).y - REST.y);
  const puckOpacity = useTransform([bloom, rm], ([b, r]: number[]) => (r ? Math.abs(2 * b - 1) : 1));
  const clipAt = (b: number, r: number, grow: number) => {
    const m = swatchAt(b, !!r).m;
    const top = lerp(0, DISC - OPEN_R, m);
    const right = lerp(0, PILL.w - DISC - OPEN_R, m);
    const left = top;
    const radius = lerp(PILL.h / 2, OPEN_R, m) + grow;
    return `inset(${top}px ${right}px ${top}px ${left}px round ${radius}px)`;
  };
  const clip = useTransform([bloom, rm], ([b, r]: number[]) => clipAt(b, r, 0));
  const ringClip = useTransform([bloom, rm], ([b, r]: number[]) => clipAt(b, r, 2));
  const restShadow = useTransform([bloom, rm], ([b, r]: number[]) => 1 - swatchAt(b, !!r).m);
  const openShadow = useTransform([bloom, rm], ([b, r]: number[]) => swatchAt(b, !!r).m);
  const discScale = useTransform([bloom, pulse, rm], ([b, p, r]: number[]) => lerp(1, OPEN_DISC, swatchAt(b, !!r).m) * p);
  const restCodeOpacity = useTransform([bloom, rm], ([b, r]: number[]) => clamp01(1 - swatchAt(b, !!r).m / 0.35));
  const codeOpacity = useTransform(bloom, b => clamp01((b - 0.6) / 0.4));
  const codeY = useTransform([bloom, rm], ([b, r]: number[]) => (r ? 0 : CODE_RISE * (1 - clamp01((b - 0.6) / 0.4))));

  function setOpen(next: boolean) {
    openRef.current = next;
    setOpenState(next);
    if (next) openHex.current = hexRef.current;
    bloomAnim.current?.stop();
    const to = next ? 1 : 0;
    const distance = Math.abs(to - bloom.get());
    bloomAnim.current = animate(bloom, to, { duration: (next ? OPEN_TIME : CLOSE_TIME) * distance, ease: BLOOM_EASE });
    if (!next) {
      setLens(0);
      engagedRef.current = false;
      setEngaged(false);
    }
  }

  function engage() {
    if (engagedRef.current) return;
    engagedRef.current = true;
    setEngaged(true);
  }

  function setLens(to: number) {
    lens.current = !!to;
    const next = lens.current && openRef.current ? nearestDot(px.current, py.current, HOVER_R) : null;
    if (next === hoverRef.current) return;
    hoverRef.current = next;
    setHoverState(next);
  }

  function commitHex(next: string, index: number | null, announce: boolean) {
    selectedRef.current = index;
    setSelectedState(index);
    if (next === hexRef.current) return;
    hexRef.current = next;
    setHexState(next);
    onChangeRef.current?.(next);
    if (announce) setMessage(next);
    if (!reducedRef.current) {
      pulseAnim.current?.stop();
      pulseAnim.current = animate(pulse, [0.9, 1], { duration: T_MICRO, ease: easeMicro });
    }
  }

  function pick(index: number | null, announce: boolean) {
    if (index === null || index === selectedRef.current) return;
    commitHex(DOTS[index].hex, index, announce);
  }

  function close(restore: boolean) {
    endDrag(false);
    if (restore) commitHex(openHex.current, indexOf(openHex.current), true);
    setOpen(false);
  }

  function local(clientX: number, clientY: number) {
    const el = field.current;
    const r = el?.getBoundingClientRect();
    const s = (r && r.width / BOX_W) || 1;
    return { x: (clientX - (r?.left ?? 0)) / s, y: (clientY - (r?.top ?? 0)) / s };
  }

  function track(clientX: number, clientY: number) {
    const p = local(clientX, clientY);
    px.current = p.x;
    py.current = p.y;
    return p;
  }

  function endDrag(release: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (d.trusted) {
      try {
        if (d.el.hasPointerCapture?.(d.pointerId)) d.el.releasePointerCapture(d.pointerId);
      } catch {
      }
    }
    if (release && d.trusted) setMessage(hexRef.current);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!openRef.current || event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      endDrag(false);
    }
    const el = event.currentTarget;
    if (trusted) {
      engage();
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
    }
    drag.current = { pointerId: event.pointerId, trusted, el };
    const p = track(event.clientX, event.clientY);
    setLens(1);
    pick(nearestDot(p.x, p.y), false);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!openRef.current) return;
    const trusted = event.nativeEvent.isTrusted;
    const d = drag.current;
    if (d) {
      if (d.pointerId !== event.pointerId || d.trusted !== trusted) return;
      const p = track(event.clientX, event.clientY);
      setLens(1);
      pick(nearestDot(p.x, p.y), false);
      return;
    }
    if (event.pointerType === "touch") return;
    track(event.clientX, event.clientY);
    setLens(1);
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>, release: boolean) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId || d.trusted !== event.nativeEvent.isTrusted) return;
    endDrag(release);
    if (event.pointerType === "touch" || !release) setLens(0);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isTrusted) engage();
    if (!openRef.current) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    const steps: Record<string, [number, number]> = {
      ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const from = selectedRef.current ?? nearestByColor(hexRef.current);
    pick(selectedRef.current === null ? from : stepDot(from, step[0], step[1]), true);
  }

  function onPaste(event: ReactClipboardEvent<HTMLDivElement>) {
    const parsed = parseHex(event.clipboardData?.getData("text") ?? "");
    if (!parsed) return;
    event.preventDefault();
    if (event.nativeEvent.isTrusted) engage();
    if (!openRef.current) setOpen(true);
    pick(nearestByColor(parsed), true);
  }

  useEffect(() => {
    if (!open || !engaged) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && !event.defaultPrevented && openRef.current) {
        event.preventDefault();
        close(true);
      }
    };
    const onDown = (event: PointerEvent) => {
      if (event.isTrusted && openRef.current && !root.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  });

  useEffect(() => () => {
    bloomAnim.current?.stop();
    pulseAnim.current?.stop();
    const d = drag.current;
    if (d?.trusted) {
      try {
        d.el.releasePointerCapture(d.pointerId);
      } catch {
      }
    }
  }, []);

  return (
    <div
      ref={root}
      role="group"
      aria-label="Color picker"
      data-swatch-bloom=""
      data-state={open ? "open" : "closed"}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: BOX_W, height: BOX_H }}
    >
      <div
        ref={field}
        id={listId}
        role="listbox"
        aria-label="Colors"
        aria-hidden={!open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={e => onPointerEnd(e, true)}
        onPointerCancel={e => onPointerEnd(e, false)}
        onPointerLeave={() => { if (!drag.current) setLens(0); }}
        onMouseDown={e => e.preventDefault()}
        className={cn("absolute left-0 top-0 isolate", open ? "cursor-pointer touch-none" : "pointer-events-none")}
        style={{ width: BOX_W, height: BOX_W }}
      >
        {DOTS.map(dot => (
          <Dot
            key={dot.index}
            dot={dot}
            bloom={bloom}
            rm={rm}
            selected={selected === dot.index}
            hover={hover !== null && Math.hypot(dot.x - DOTS[hover].x, dot.y - DOTS[hover].y) < PUSH_R ? hover : null}
            reduced={reduced}
          />
        ))}
      </div>

      <motion.div
        className="group pointer-events-none absolute"
        style={{ left: PILL.left, top: PILL.top, width: PILL.w, height: PILL.h, x: puckX, y: puckY, opacity: puckOpacity }}
      >
        <motion.span aria-hidden className="absolute inset-0 drop-shadow-[0_8px_11px_rgba(0,0,0,0.08)]" style={{ opacity: restShadow }}>
          <motion.span className="absolute inset-0 bg-dl-canvas" style={{ clipPath: clip }} />
        </motion.span>
        <motion.span aria-hidden className="absolute inset-0 drop-shadow-[0_6px_16px_rgba(0,0,0,0.16)]" style={{ opacity: openShadow }}>
          <motion.span className="absolute inset-0 bg-dl-canvas" style={{ clipPath: clip }} />
        </motion.span>
        <motion.span
          aria-hidden
          className="absolute -inset-[2px] bg-dl-ink-primary opacity-0 transition-opacity duration-[var(--dl-motion-press)] group-has-[:focus-visible]:opacity-100"
          style={{ clipPath: ringClip }}
        />
        <motion.button
          type="button"
          aria-label={`Color ${hex}`}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listId}
          onClick={event => {
            if (event.nativeEvent.isTrusted) engage();
            if (openRef.current) close(false);
            else setOpen(true);
          }}
          className="pointer-events-auto absolute inset-0 cursor-pointer bg-dl-canvas shadow-[inset_0_0_0_1px_rgba(9,9,11,0.05)] outline-none"
          style={{ clipPath: clip }}
        >
          <motion.span
            aria-hidden
            className="absolute left-[10px] top-[10px] size-10 rounded-full"
            style={{ backgroundColor: `#${hex}`, scale: discScale }}
          />
          <motion.span
            aria-hidden
            data-code="rest"
            className="absolute left-[64px] top-1/2 -translate-y-1/2 whitespace-nowrap text-[17px] font-semibold leading-none tracking-[0.2px] text-dl-ink-primary tabular-nums"
            style={{ opacity: restCodeOpacity }}
          >
            <RollHex hex={hex} reduced={reduced} />
          </motion.span>
        </motion.button>
      </motion.div>

      <motion.div
        aria-hidden
        className="pointer-events-none absolute"
        style={{ left: CODE.x, top: CODE.y, width: 0, height: 0, y: codeY, opacity: codeOpacity }}
      >
        <span
          data-code="open"
          className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[20px] font-semibold leading-none tracking-[0.3px] text-dl-ink-primary tabular-nums"
        >
          <RollHex hex={hex} reduced={reduced} />
        </span>
      </motion.div>

      <span className="sr-only" aria-live="polite">{message}</span>
    </div>
  );
}
