"use client";

import {
  AnimatePresence,
  animate,
  motion,
  motionValue,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_MICRO,
  T_PRESS,
  T_TRAVEL,
  easeMicro,
  travelEase,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { inkFor } from "./palette-fan/ink";
import { LockIcon, ShuffleIcon } from "./palette-fan/marks";

export const DEFAULT_PALETTES: readonly (readonly string[])[] = [
  ["#26323c", "#4f6d7a", "#c0d6df", "#e8dab2", "#dd6e42"],
  ["#2b2d42", "#5c677d", "#c0d6df", "#e3cfbd", "#ef8354"],
  ["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"],
  ["#003049", "#d62828", "#f77f00", "#fcbf49", "#eae2b7"],
  ["#355070", "#6d597a", "#b56576", "#e56b6f", "#eaac8b"],
  ["#1b263b", "#415a77", "#778da9", "#e0e1dd", "#ffb703"],
];

export interface PaletteFanProps {
  /** Controlled swatch colors (hex). */
  colors?: readonly string[];
  /** Initial colors when uncontrolled. Defaults to the first palette. */
  defaultColors?: readonly string[];
  /** Called with the next colors. Locked swatches always keep the color they had. */
  onColorsChange?: (colors: string[]) => void;
  /** Controlled locked swatch indexes. */
  locked?: readonly number[];
  defaultLocked?: readonly number[];
  onLockedChange?: (locked: number[]) => void;
  /** Palettes the shuffle button cycles through, five hex colors each. */
  palettes?: readonly (readonly string[])[];
  className?: string;
  "aria-label"?: string;
}

const STACK_W = 322;
const STACK_H = 282;
const COUNT = 5;
const BAR_W = 58;
const BAR_H = 196;
const BAR_TOP = 10;
const BAR_STEP = 66;
const LOCK_LIFT = 20;
const BOX_H = 232;
const BOX_PAD = (BOX_H - BAR_H) / 2;
const DIP_DEPTH = 64;
const LOCKED_RIPPLE = 3 / DIP_DEPTH;
const WAVE_STEP = 0.07;
const DIP_DURATION = 0.56;
const COLOR_DURATION = 0.36;
const SHUFFLE_BUSY_MS = Math.round((WAVE_STEP * (COUNT - 1) + DIP_DURATION) * 1000) + 40;
const GAP = BAR_STEP - BAR_W;
const CARD_W = 90;
const CARD_RADIUS = 14;
const OTHER_W = 50;
const HEX_TOP = 16;
const HEX_LEFT = 14;
const CHECK = 20;
const COPIED_MS = 1000;

function barWidths(ts: readonly number[]) {
  const all = ts.reduce((sum, t) => sum + t, 0);
  return ts.map(t => BAR_W + (CARD_W - BAR_W + BAR_W - OTHER_W) * t - (BAR_W - OTHER_W) * all);
}
export function barLayout(ts: readonly number[]) {
  const w = barWidths(ts);
  let x = 0;
  return w.map((width, i) => {
    const at = { x, width, radius: Math.min(width / 2, lerp(BAR_W / 2, CARD_RADIUS, ts[i])) };
    x += width + GAP;
    return at;
  });
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const norm = (hex: string) => hex.toLowerCase();

function luminance(hex: string) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.replace(/./g, "$&$&") : h;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function currentPalette(colors: readonly string[], locked: readonly number[], palettes: readonly (readonly string[])[]) {
  let best = -1;
  let bestScore = 0;
  palettes.forEach((p, k) => {
    let score = 0;
    colors.forEach((c, i) => {
      if (!locked.includes(i) && p[i] && norm(p[i]) === norm(c)) score++;
    });
    if (score > bestScore) {
      best = k;
      bestScore = score;
    }
  });
  return bestScore >= 3 ? best : -1;
}

export function PaletteFan({
  colors: colorsProp,
  defaultColors,
  onColorsChange,
  locked: lockedProp,
  defaultLocked,
  onLockedChange,
  palettes = DEFAULT_PALETTES,
  className,
  "aria-label": ariaLabel = "Palette",
}: PaletteFanProps) {
  const reduced = useReducedMotion();
  const [innerColors, setInnerColors] = useState<readonly string[]>(() => defaultColors ?? palettes[0]);
  const [innerLocked, setInnerLocked] = useState<readonly number[]>(() => defaultLocked ?? []);
  const colors = colorsProp ?? innerColors;
  const locked = lockedProp ?? innerLocked;

  const [wave, setWave] = useState(0);
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState("");
  const busyTimer = useRef<number | null>(null);
  const cursor = useRef(0);
  const rotate = useMotionValue(0);
  const rotateAnim = useRef<AnimationPlaybackControls | null>(null);

  const [active, setActive] = useState<number | null>(null);
  const [ts] = useState(() => Array.from({ length: COUNT }, () => motionValue(0)));
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const runs = ts.map((t, i) => {
      const target = i === active ? 1 : 0;
      t.stop();
      if (reduced) {
        t.set(target);
        return undefined;
      }
      return t.get() === target ? undefined : animate(t, target, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    });
    return () => runs.forEach(r => r?.stop());
  }, [active, reduced, ts]);

  useEffect(() => {
    if (active === null) return;
    const away = (event: PointerEvent) => {
      if (event.isTrusted && !rootRef.current?.contains(event.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [active]);

  useEffect(
    () => () => {
      if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
      rotateAnim.current?.stop();
    },
    [],
  );

  const shuffle = useCallback(() => {
    const at = currentPalette(colors, locked, palettes);
    const from = at === -1 ? cursor.current : at;
    const next = (from + 1) % palettes.length;
    cursor.current = next;
    const target = colors.map((c, i) => (locked.includes(i) ? c : palettes[next][i] ?? c));
    if (colorsProp === undefined) setInnerColors(target);
    onColorsChange?.(target);
    setWave(w => w + 1);
    setBusy(true);
    setAnnounce("Palette shuffled");
    if (busyTimer.current !== null) window.clearTimeout(busyTimer.current);
    busyTimer.current = window.setTimeout(() => {
      busyTimer.current = null;
      setBusy(false);
    }, reduced ? 220 : SHUFFLE_BUSY_MS);
    if (!reduced) {
      rotateAnim.current?.stop();
      rotateAnim.current = animate(rotate, rotate.get() + 360, { duration: 0.7, ease: EASE_TRAVEL });
    }
  }, [colors, colorsProp, locked, onColorsChange, palettes, reduced, rotate]);

  const toggleLock = useCallback(
    (i: number) => {
      const on = !locked.includes(i);
      const next = on ? [...locked, i].sort() : locked.filter(k => k !== i);
      if (lockedProp === undefined) setInnerLocked(next);
      onLockedChange?.(next);
      setAnnounce(on ? `Color ${i + 1} locked` : `Color ${i + 1} unlocked`);
    },
    [locked, lockedProp, onLockedChange],
  );

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      data-state={busy ? "shuffling" : "rest"}
      data-locked={locked.join(",")}
      data-open={active ?? undefined}
      onPointerLeave={event => {
        if (event.pointerType === "mouse") setActive(null);
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActive(null);
      }}
      className={cn("relative shrink-0 font-sans select-none", className)}
      style={{ width: STACK_W, height: STACK_H }}
    >
      {colors.slice(0, COUNT).map((color, i) => (
        <Swatch
          key={i}
          index={i}
          color={color}
          locked={locked.includes(i)}
          wave={wave}
          reduced={reduced}
          ts={ts}
          open={active === i}
          onOpen={() => setActive(i)}
          onToggle={() => toggleLock(i)}
          onCopied={hex => setAnnounce(`Copied ${hex}`)}
        />
      ))}

      <motion.button
        type="button"
        aria-label="Shuffle palette"
        onClick={shuffle}
        data-busy={busy ? "" : undefined}
        whileTap={reduced ? undefined : { scale: 0.92 }}
        transition={{ duration: T_PRESS, ease: EASE_PRESS }}
        className={cn(
          "absolute top-[238px] left-[139px] flex size-[44px] cursor-pointer items-center justify-center rounded-full outline-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
          "transition-[background-color,color] duration-150 ease-out",
          busy ? "bg-dl-inverse text-dl-ink-inverse" : "bg-dl-canvas text-dl-ink-primary",
        )}
        style={{
          boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.06), 0 8px 11px rgb(0 0 0 / 0.08)",
        }}
      >
        <motion.span style={{ rotate }} className="flex">
          <ShuffleIcon />
        </motion.span>
      </motion.button>

      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

function Slot({ ch, reduced }: { ch: string; reduced: boolean }) {
  return (
    <span className="relative inline-block">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={ch}
          className="inline-block"
          initial={{ opacity: 0, x: reduced ? 0 : "-55%" }}
          animate={{ opacity: 1, x: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
          exit={{ opacity: 0, x: reduced ? 0 : "55%", transition: { duration: T_EXIT } }}
        >
          {ch}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Swatch({
  index,
  color,
  locked,
  wave,
  reduced,
  ts,
  open,
  onOpen,
  onToggle,
  onCopied,
}: {
  index: number;
  color: string;
  locked: boolean;
  wave: number;
  reduced: boolean;
  ts: MotionValue<number>[];
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onCopied: (hex: string) => void;
}) {
  const lockedRef = useRef(locked);
  const seenWave = useRef(wave);
  const target = useRef(color);
  const anims = useRef<{ dip?: AnimationPlaybackControls; fill?: AnimationPlaybackControls }>({});

  const fill = useMotionValue(color);
  const dip = useMotionValue(0);
  const lift = useMotionValue(locked ? 1 : 0);
  const lockOp = useMotionValue(locked ? 1 : 0);
  const height = useTransform([dip, lift], ([d, l]: number[]) => BAR_H + LOCK_LIFT * l - DIP_DEPTH * d * (lockedRef.current ? LOCKED_RIPPLE : 1));
  const x = useTransform(ts, (values: number[]) => barLayout(values)[index].x);
  const width = useTransform(ts, (values: number[]) => barLayout(values)[index].width);
  const radius = useTransform(ts, (values: number[]) => barLayout(values)[index].radius);
  const clipPath = useTransform([height, radius], ([h, r]: number[]) => `inset(${((BOX_H - h) / 2).toFixed(2)}px 0px round ${r.toFixed(2)}px)`);
  const lockY = useTransform(height, h => BOX_H / 2 + h / 2 - 36);
  const lockX = useTransform(width, w => w / 2 - 9);
  const lockScale = useTransform(lockOp, v => 0.6 + 0.4 * clamp01(v));
  const hexY = useTransform(height, h => (BAR_H - h) / 2 + HEX_TOP);
  const ink = useTransform(fill, c => inkFor(c));

  useEffect(() => {
    const isWave = wave !== seenWave.current;
    seenWave.current = wave;
    const delay = isWave && !reduced ? index * WAVE_STEP : 0;
    if (isWave && !reduced) {
      anims.current.dip?.stop();
      anims.current.dip = animate(dip, [dip.get(), 1, 0], {
        duration: DIP_DURATION,
        delay,
        times: [0, 0.42, 1],
        ease: [travelEase, easeMicro],
      });
    }
    if (target.current !== color) {
      target.current = color;
      anims.current.fill?.stop();
      anims.current.fill = animate(fill, color, {
        duration: reduced ? T_ENTER : COLOR_DURATION,
        delay: delay + (isWave && !reduced ? 0.08 : 0),
        ease: EASE_TRAVEL,
      });
    }
  }, [color, dip, fill, index, reduced, wave]);

  useEffect(() => {
    lockedRef.current = locked;
    const a: AnimationPlaybackControls[] = [];
    if (reduced) {
      lift.set(locked ? 1 : 0);
      a.push(animate(lockOp, locked ? 1 : 0, { duration: locked ? T_ENTER : T_EXIT, ease: locked ? EASE_ENTER : EASE_EXIT }));
    } else if (locked) {
      a.push(animate(lift, 1, { duration: T_MICRO, ease: easeMicro }));
      a.push(animate(lockOp, 1, { duration: T_MICRO, ease: easeMicro }));
    } else {
      a.push(animate(lift, 0, { duration: T_TRAVEL, ease: EASE_TRAVEL }));
      a.push(animate(lockOp, 0, { duration: T_EXIT, ease: EASE_EXIT }));
    }
    return () => a.forEach(c => c.stop());
  }, [lift, lockOp, locked, reduced]);

  const reveal = useMotionValue(0);
  const wipe = useMotionValue(0);
  const hexO = useMotionValue(0);
  const checkDraw = useMotionValue(0);
  const checkO = useMotionValue(0);
  const hexHit = useTransform(reveal, r => (r > 0 ? "auto" : "none"));
  const hexClip = useTransform([reveal, wipe], ([r, w]: number[]) => `inset(${(w * 100).toFixed(2)}% -4px ${((1 - r) * 100).toFixed(2)}% -4px)`);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const hexRuns = useRef<AnimationPlaybackControls[]>([]);
  const run = (a: AnimationPlaybackControls) => hexRuns.current.push(a);
  const stopHex = () => {
    hexRuns.current.forEach(a => a.stop());
    hexRuns.current = [];
  };
  const clearCopied = () => {
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = null;
    setCopied(false);
  };
  const live = useRef({ open, reduced });
  useEffect(() => {
    live.current = { open, reduced };
  });

  const revealCode = useCallback(() => {
    const calm = live.current.reduced;
    if (calm) {
      reveal.set(1);
      hexRuns.current.push(animate(hexO, 1, { duration: T_ENTER, ease: EASE_ENTER }));
      return;
    }
    if (reveal.get() > 0) hexRuns.current.push(animate(hexO, 1, { duration: T_PRESS, ease: EASE_PRESS }));
    else hexO.set(1);
    if (reveal.get() < 1) hexRuns.current.push(animate(reveal, 1, { duration: T_ENTER * (1 - reveal.get()), ease: EASE_ENTER }));
  }, [reveal, hexO]);

  const t = ts[index];
  useEffect(() => {
    stopHex();
    if (!open) {
      if (copiedTimer.current !== null) clearCopied();
      run(animate(hexO, 0, { duration: T_PRESS, ease: EASE_PRESS }));
      run(animate(checkO, 0, { duration: T_PRESS, ease: EASE_PRESS }));
      return;
    }
    wipe.set(0);
    if (reduced || t.get() >= 0.5) {
      revealCode();
      return;
    }
    hexO.set(1);
    reveal.set(0);
    const off = t.on("change", v => {
      if (v < 0.5) return;
      off();
      revealCode();
    });
    return off;
  }, [open, reduced, t, revealCode, hexO, checkO, reveal, wipe]);

  const copy = (event: React.MouseEvent) => {
    const hex = norm(color);
    if (event.nativeEvent.isTrusted) navigator.clipboard?.writeText(hex).catch(() => {});
    onCopied(hex);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => {
      copiedTimer.current = null;
      setCopied(false);
      stopHex();
      const calm = live.current.reduced;
      run(animate(checkO, 0, { duration: T_EXIT, ease: EASE_EXIT }));
      wipe.set(0);
      if (calm) {
        reveal.set(1);
        run(animate(hexO, 1, { duration: T_ENTER, ease: EASE_ENTER }));
      } else {
        reveal.set(0);
        hexO.set(1);
        run(animate(reveal, 1, { duration: T_ENTER, ease: EASE_ENTER }));
      }
    }, COPIED_MS);
    if (copied) return;
    setCopied(true);
    stopHex();
    if (reduced) {
      run(animate(hexO, 0, { duration: T_EXIT, ease: EASE_EXIT }));
      checkDraw.set(1);
      run(animate(checkO, 1, { duration: T_ENTER, ease: EASE_ENTER }));
      return;
    }
    run(animate(wipe, 1, { duration: T_EXIT, ease: EASE_EXIT }));
    checkO.set(1);
    checkDraw.set(0);
    run(animate(checkDraw, 1, { duration: T_ENTER, delay: T_EXIT * 0.6, ease: EASE_ENTER }));
  };

  useEffect(
    () => () => {
      anims.current.dip?.stop();
      anims.current.fill?.stop();
      hexRuns.current.forEach(a => a.stop());
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const firstTap = useRef(false);
  const onPointerDown = (event: ReactPointerEvent) => {
    firstTap.current = event.pointerType !== "mouse" && !open;
    if (firstTap.current) onOpen();
  };

  const lockInk = luminance(color) > 0.55 ? "#26323c" : "#ffffff";
  const code = norm(color).replace("#", "").toUpperCase();

  return (
    <motion.div
      data-bar={index}
      className="pointer-events-none absolute left-0"
      style={{ x, top: BAR_TOP, width, height: BAR_H }}
      onPointerEnter={event => {
        if (event.pointerType === "mouse") onOpen();
      }}
    >
      <button
        type="button"
        aria-label={`Color ${index + 1}, ${norm(color)}`}
        aria-pressed={locked}
        onPointerDown={onPointerDown}
        onClick={() => {
          if (firstTap.current) {
            firstTap.current = false;
            return;
          }
          onToggle();
        }}
        onFocus={onOpen}
        data-swatch={index}
        data-locked={locked ? "" : undefined}
        className={cn(
          "pointer-events-none absolute inset-0 cursor-pointer outline-none",
          "focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-dl-ink-primary",
        )}
        style={{ borderRadius: open ? CARD_RADIUS : BAR_W / 2 }}
      >
        <motion.span
          aria-hidden="true"
          data-swatch-body=""
          className="pointer-events-auto absolute left-0 block w-full"
          style={{
            top: -BOX_PAD,
            height: BOX_H,
            backgroundColor: fill,
            clipPath,
          }}
        >
          <motion.span
            data-lock-icon=""
            className="pointer-events-none absolute top-0 left-0 flex"
            style={{ x: lockX, y: lockY, opacity: lockOp, scale: lockScale, color: lockInk }}
          >
            <LockIcon />
          </motion.span>
        </motion.span>
      </button>
      <motion.button
        type="button"
        aria-label={`Copy ${norm(color)}`}
        inert={!open}
        onClick={copy}
        onFocus={onOpen}
        data-hex={index}
        data-copied={copied ? "" : undefined}
        className={cn(
          "absolute top-0 cursor-pointer rounded-[6px] outline-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
          !open && "pointer-events-none",
        )}
        style={{ left: HEX_LEFT, y: hexY, color: ink, pointerEvents: open ? hexHit : "none" }}
      >
        <motion.span
          aria-hidden="true"
          className="block text-[22px] leading-none font-semibold whitespace-nowrap tabular-nums [writing-mode:vertical-rl]"
          style={{ opacity: hexO, clipPath: hexClip }}
        >
          {[...code].map((ch, i) => (
            <Slot key={i} ch={ch} reduced={reduced} />
          ))}
        </motion.span>
        <motion.svg
          aria-hidden="true"
          data-check=""
          width={CHECK}
          height={CHECK}
          viewBox="0 0 20 20"
          fill="none"
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2"
          style={{ opacity: checkO }}
        >
          <motion.path
            d="M4 10.5 8.2 14.5 16 6"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ pathLength: checkDraw }}
          />
        </motion.svg>
      </motion.button>
    </motion.div>
  );
}
