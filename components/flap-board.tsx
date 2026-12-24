"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { T_ENTER } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface FlapBoardProps {
  /**
   * Every line the board can show, in order. The board shows `rows` of them from `index`, and
   * advancing moves the whole window up one line, wrapping at the end. Characters outside A to Z, 0 to 9
   * and space are shown as they are.
   */
  lines: readonly string[];
  /** How many lines are on the board at once. */
  rows?: number;
  /** Flaps per line. Longer lines are cut, shorter ones padded with blank flaps. */
  columns?: number;
  /** The first visible line. Controlled when given. */
  index?: number;
  defaultIndex?: number;
  /** Called with the next index when the board is clicked or activated with Enter or Space. */
  onIndexChange?: (index: number) => void;
  /** Plays a soft click as each flap lands. Off by default, and it has no on-screen control. */
  sound?: boolean;
  /** Accessible name of the board when it can be advanced. */
  "aria-label"?: string;
  className?: string;
}

const FLAP_W = 28;
const FLAP_GAP = 3;
const ROW_GAP = 8;
const PERSPECTIVE = 170;

const FOLD_MS = 56;
const FALL_MS = 76;
const LAND_MS = 176;
const COL_DELAY = 26;
const ROW_DELAY = 110;
const BASE_STEPS = 3;
const STEP_ROWS = 3;
const REBOUND_DEG = 8;

const FOLD_EASE = "cubic-bezier(0.55, 0, 0.9, 0.55)";
const FALL_EASE = "cubic-bezier(0.5, 0, 0.9, 0.6)";
const REBOUND_EASE = "cubic-bezier(0.2, 0.6, 0.4, 1)";

const LETTERS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGITS = " 0123456789";
const MIXED = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function drumFor(target: string) {
  if (DIGITS.includes(target) && target !== " ") return DIGITS;
  if (LETTERS.includes(target)) return LETTERS;
  return MIXED;
}

export function flapSequence(target: string, steps: number, from?: string) {
  const drum = drumFor(target);
  const at = drum.indexOf(target);
  if (at < 0) return [target];
  const out: string[] = [];
  for (let back = steps; back >= 1; back--) out.push(drum[(at - back + drum.length * 4) % drum.length]);
  if (out[0] !== undefined && out[0] === from) out[0] = drum[(at - steps - 1 + drum.length * 4) % drum.length];
  out.push(target);
  return out;
}

let audio: AudioContext | undefined;
let lastTick = 0;

function tick() {
  if (typeof window === "undefined" || typeof AudioContext === "undefined") return;
  const now = performance.now();
  if (now - lastTick < 28) return;
  lastTick = now;
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    if (ctx.state !== "running") return;
    const length = Math.floor(ctx.sampleRate * 0.022);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.value = 0.16;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
  } catch {
  }
}

interface FlapParts {
  root: HTMLElement;
  top: HTMLElement;
  bottom: HTMLElement;
  foldTop: HTMLElement;
  fallBottom: HTMLElement;
  glyphs: [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  shades: [HTMLElement, HTMLElement, HTMLElement];
}

interface FlapOptions {
  delay: number;
  steps: number;
  instant: boolean;
  sound: boolean;
}

const canAnimate = (el: HTMLElement) => typeof el.animate === "function";

class Flap {
  shown: string;
  private queue: string[] = [];
  private running = false;
  private start: number | undefined;
  private land: number | undefined;
  private sound = false;
  private goal: string;
  private heading: string;
  private anims: Animation[] = [];
  private dead = false;

  private parts: FlapParts;

  constructor(parts: FlapParts) {
    this.parts = parts;
    this.shown = this.goal = this.heading = parts.root.dataset.char ?? " ";
  }

  private paint(selected: (0 | 1 | 2 | 3)[], char: string) {
    for (const i of selected) this.parts.glyphs[i].textContent = char;
  }

  private commit(char: string) {
    this.shown = char;
    this.parts.root.dataset.char = char;
  }

  retarget(char: string, { delay, steps, instant, sound }: FlapOptions) {
    if (this.dead) return;
    this.sound = sound;
    if (!instant && char === this.goal && (this.running || this.start !== undefined)) return;
    this.goal = char;
    if (instant) {
      this.halt();
      if (char === this.shown) return;
      this.paint([0, 1, 2, 3], char);
      this.commit(char);
      if (canAnimate(this.parts.top)) {
        this.parts.glyphs.forEach(glyph =>
          glyph.animate({ opacity: [0, 1] }, { duration: T_ENTER * 1000, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" }),
        );
      }
      return;
    }
    const sequence = flapSequence(char, steps, this.running ? this.heading : this.shown);
    if (!this.running && sequence.length && char === this.shown) {
      window.clearTimeout(this.start);
      this.start = undefined;
      this.queue = [];
      return;
    }
    this.queue = sequence;
    if (this.running) return;
    window.clearTimeout(this.start);
    this.start = window.setTimeout(() => {
      this.start = undefined;
      this.running = true;
      this.next();
    }, delay);
  }

  private next() {
    if (this.dead) return;
    while (this.queue.length && this.queue[0] === this.shown) this.queue.shift();
    const char = this.queue.shift();
    if (char === undefined) {
      this.running = false;
      this.heading = this.shown;
      return;
    }
    const last = this.queue.length === 0;
    this.heading = char;
    this.flip(char, last);
  }

  private flip(char: string, last: boolean) {
    const { foldTop, fallBottom, shades } = this.parts;
    this.paint([0, 3], char);
    const fall = last ? LAND_MS : FALL_MS;
    if (canAnimate(foldTop)) {
      this.anims.push(
        foldTop.animate(
          [{ transform: "rotateX(0deg)" }, { transform: "rotateX(-90deg)" }],
          { duration: FOLD_MS, easing: FOLD_EASE, fill: "forwards" },
        ),
        shades[0].animate({ opacity: [0, 0.14] }, { duration: FOLD_MS, easing: FOLD_EASE, fill: "forwards" }),
        shades[1].animate({ opacity: [0, 0.1] }, { duration: FOLD_MS, easing: FOLD_EASE, fill: "forwards" }),
        fallBottom.animate(
          last
            ? [
                { transform: "rotateX(90deg)", easing: FALL_EASE, offset: 0 },
                { transform: "rotateX(0deg)", easing: REBOUND_EASE, offset: 0.43 },
                { transform: `rotateX(${REBOUND_DEG}deg)`, easing: FALL_EASE, offset: 0.7 },
                { transform: "rotateX(0deg)", offset: 1 },
              ]
            : [{ transform: "rotateX(90deg)" }, { transform: "rotateX(0deg)" }],
          { delay: FOLD_MS, duration: fall, easing: last ? "linear" : FALL_EASE, fill: "both" },
        ),
        shades[2].animate(
          { opacity: [0.14, 0] },
          { delay: FOLD_MS, duration: FALL_MS, easing: FALL_EASE, fill: "both" },
        ),
      );
    }
    window.clearTimeout(this.land);
    this.land = window.setTimeout(() => {
      this.land = undefined;
      this.paint([1, 2], char);
      this.commit(char);
      this.cancelAnimations();
      if (this.sound) tick();
      this.next();
    }, FOLD_MS + fall);
  }

  private cancelAnimations() {
    for (const animation of this.anims) animation.cancel();
    this.anims = [];
  }

  private halt() {
    window.clearTimeout(this.start);
    window.clearTimeout(this.land);
    this.start = this.land = undefined;
    this.queue = [];
    this.running = false;
    this.heading = this.shown;
    this.cancelAnimations();
    this.paint([0, 1, 2, 3], this.shown);
  }

  destroy() {
    this.dead = true;
    window.clearTimeout(this.start);
    window.clearTimeout(this.land);
    this.cancelAnimations();
  }
}

const SHADE = "pointer-events-none absolute inset-0 bg-black opacity-0";
const HALF_BASE = "absolute left-0 h-[19px] w-[28px] overflow-hidden bg-dl-canvas [backface-visibility:hidden]";
const GLYPH = "absolute left-0 h-[38px] w-[28px] text-center text-[22px] font-semibold leading-[38px] tabular-nums text-dl-ink-primary";

function FlapCell({ initial, register }: { initial: string; register: (flap: Flap | null) => void }) {
  const root = useRef<HTMLSpanElement>(null);
  const [first] = useState(initial);
  useEffect(() => {
    const el = root.current!;
    const q = <T extends HTMLElement>(part: string) => el.querySelector<T>(`[data-part="${part}"]`)!;
    const flap = new Flap({
      root: el,
      top: q("top"),
      bottom: q("bottom"),
      foldTop: q("fold"),
      fallBottom: q("fall"),
      glyphs: [q("top-glyph"), q("bottom-glyph"), q("fold-glyph"), q("fall-glyph")],
      shades: [q("fold-shade"), q("bottom-shade"), q("fall-shade")],
    });
    register(flap);
    return () => {
      register(null);
      flap.destroy();
    };
  }, [register]);
  const glyph = first.trim();
  return (
    <span
      ref={root}
      data-flap=""
      data-char={first}
      className="relative block h-[38px] w-[28px]"
      style={{ perspective: PERSPECTIVE }}
    >
      <span data-part="bottom" className={cn(HALF_BASE, "top-[19px] rounded-b-[5px]")}>
        <span className={cn(GLYPH, "-top-[19px]")} data-part="bottom-glyph">{glyph}</span>
        <i data-part="bottom-shade" className={SHADE} />
      </span>
      <span data-part="top" className={cn(HALF_BASE, "top-0 rounded-t-[5px]")}>
        <span className={cn(GLYPH, "top-0")} data-part="top-glyph">{glyph}</span>
      </span>
      <span data-part="fold" className={cn(HALF_BASE, "top-0 rounded-t-[5px] origin-bottom")} style={{ transformOrigin: "50% 100%" }}>
        <span className={cn(GLYPH, "top-0")} data-part="fold-glyph">{glyph}</span>
        <i data-part="fold-shade" className={SHADE} />
      </span>
      <span
        data-part="fall"
        className={cn(HALF_BASE, "top-[19px] rounded-b-[5px]")}
        style={{ transformOrigin: "50% 0%", transform: "rotateX(90deg)" }}
      >
        <span className={cn(GLYPH, "-top-[19px]")} data-part="fall-glyph">{glyph}</span>
        <i data-part="fall-shade" className={SHADE} />
      </span>
      <span aria-hidden="true" className="pointer-events-none absolute top-[18.5px] left-0 h-px w-[28px] bg-dl-hover" />
    </span>
  );
}

const fit = (line: string, columns: number) => Array.from(line.toUpperCase().padEnd(columns).slice(0, columns));
const spoken = (line: string) => line.replace(/\s+/g, " ").trim();

export function FlapBoard({
  lines,
  rows = 3,
  columns = 12,
  index,
  defaultIndex = 0,
  onIndexChange,
  sound = false,
  "aria-label": label = "Next departure",
  className,
}: FlapBoardProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState(defaultIndex);
  const count = lines.length;
  const wrap = (n: number) => (count ? ((n % count) + count) % count : 0);
  const current = wrap(index ?? inner);
  const advanceable = count > rows;

  const visible = useMemo(
    () => Array.from({ length: Math.min(rows, count) }, (_, r) => lines[(current + r) % count] ?? ""),
    [lines, rows, count, current],
  );
  const grid = useMemo(() => visible.map(line => fit(line, columns)), [visible, columns]);
  const flaps = useRef<(Flap | null)[]>([]);
  const registrars = useRef<((flap: Flap | null) => void)[]>([]);
  const registrar = useCallback((slot: number) => {
    return (registrars.current[slot] ??= (flap: Flap | null) => {
      flaps.current[slot] = flap;
    });
  }, []);

  const shownText = grid.map(row => row.join("")).join("\n");
  const settings = useRef({ reduced, sound });
  useEffect(() => {
    settings.current = { reduced, sound };
  });
  useEffect(() => {
    grid.forEach((row, r) =>
      row.forEach((char, c) => {
        flaps.current[r * columns + c]?.retarget(char, {
          delay: r * ROW_DELAY + c * COL_DELAY,
          steps: BASE_STEPS + (r % STEP_ROWS),
          instant: settings.current.reduced,
          sound: settings.current.sound,
        });
      }),
    );
  }, [shownText, columns]);

  const advance = () => {
    const next = wrap(current + 1);
    if (index === undefined) setInner(next);
    onIndexChange?.(next);
  };

  const face = (
    <span aria-hidden="true" className="flex flex-col" style={{ gap: ROW_GAP }}>
      {grid.map((row, r) => (
        <span key={r} className="flex" style={{ gap: FLAP_GAP }}>
          {row.map((char, c) => (
            <FlapCell key={c} initial={char} register={registrar(r * columns + c)} />
          ))}
        </span>
      ))}
    </span>
  );

  return (
    <div className={cn("relative inline-block", className)} data-flap-board="" style={{ width: columns * FLAP_W + (columns - 1) * FLAP_GAP }}>
      {advanceable ? (
        <button
          type="button"
          aria-label={label}
          onClick={advance}
          className="dl-focus-ring block cursor-pointer touch-manipulation rounded-[10px] outline-none"
        >
          {face}
        </button>
      ) : (
        <div>{face}</div>
      )}
      <div role="status" className="sr-only">
        {visible.map(spoken).join(", ")}
      </div>
    </div>
  );
}
