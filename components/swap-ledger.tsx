"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";

export interface SwapAsset {
  symbol: string;
  /** The amount shown on this asset's row. It stays with the asset when the rows trade places. */
  amount: number;
  /** A 26px round mark, drawn by the caller. Decorative. */
  icon: ReactNode;
}

export interface SwapLedgerProps {
  /** Two assets. The first is the top row while not flipped. */
  assets: readonly [SwapAsset, SwapAsset];
  /** How many units of the second asset one unit of the first buys. The flipped line shows the inverse. */
  rate: number;
  flipped?: boolean;
  defaultFlipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  /**
   * Called from the main button. `from` is the top row, `to` the bottom row. Return a promise and the
   * button waits for it: it says `doneLabel` once it resolves, and goes back to `actionLabel` if it rejects.
   */
  onSwap?: (route: { from: SwapAsset; to: SwapAsset }) => unknown;
  /** Label of the main button. */
  actionLabel?: string;
  /** What the main button says, after a check mark, once the swap went through. */
  doneLabel?: string;
  /** Accessible name of the round button on the rate line. */
  flipLabel?: string;
  className?: string;
  "aria-label"?: string;
}

const ROW_TOP = 34;
const ROW_GAP = 124;
const FLIGHT = T_TRAVEL * 1.3;
const FADE = 0.085;
const DONE_MS = 1800;

const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatAmount = (value: number) => amountFormat.format(value);

export function formatRate(value: number) {
  if (value >= 1) return amountFormat.format(value);
  return String(Number(value.toPrecision(2))).replace(/e-(\d+)$/, (_, n) => `0.${"0".repeat(Number(n) - 1)}`);
}

const SLOT_H = "h-[1.22em]";

function DigitSlot({ digit, still }: { digit: number; still: boolean }) {
  return (
    <span aria-hidden="true" className={cn("relative inline-block overflow-hidden align-top", SLOT_H)}>
      <span className="invisible">0</span>
      <span
        className="absolute inset-x-0 top-0 flex h-[1000%] flex-col"
        style={{
          transform: `translateY(${digit * -10}%)`,
          transition: still ? "none" : `transform ${FLIGHT}s cubic-bezier(${EASE_TRAVEL.join(",")})`,
        }}
      >
        {Array.from({ length: 10 }, (_, d) => (
          <span key={d} className={cn("flex-1 text-center", SLOT_H)}>
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

function RollingAmount({ text, still }: { text: string; still: boolean }) {
  const chars = [...text];
  return (
    <span className="inline-flex items-start whitespace-nowrap tabular-nums">
      <span className="sr-only">{text}</span>
      {chars.map((char, i) => {
        const key = chars.length - i;
        return /\d/.test(char) ? (
          <DigitSlot key={`d${key}`} digit={Number(char)} still={still} />
        ) : (
          <span key={`s${key}`} aria-hidden="true">
            {char}
          </span>
        );
      })}
    </span>
  );
}

const sine = (p: number) => Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
const dip = (p: number) => Math.min(1, sine(p) * 1.8);

function FlipGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" strokeWidth="1.41667" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.125 11.3333L4.95833 14.1667L7.79167 11.3333" />
      <path d="M4.95833 14.1667V2.83333" />
      <path d="M14.875 5.66667L12.0417 2.83333L9.20833 5.66667" />
      <path d="M12.0417 2.83333V14.1667" />
    </svg>
  );
}

function DoneCheck({ still }: { still: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <motion.path
        d="M3.5 8.5L6.5 11.5L12.5 4.75"
        initial={still ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: T_TRAVEL, delay: 0.08, ease: EASE_ENTER }}
      />
    </svg>
  );
}

export function SwapLedger({
  assets,
  rate,
  flipped: flippedProp,
  defaultFlipped = false,
  onFlippedChange,
  onSwap,
  actionLabel = "Swap",
  doneLabel = "Swapped",
  flipLabel = "Flip direction",
  className,
  "aria-label": ariaLabel = "Swap",
}: SwapLedgerProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState(defaultFlipped);
  const controlled = flippedProp !== undefined;
  const flipped = controlled ? flippedProp : inner;
  const setFlipped = useCallback(
    (next: boolean) => {
      if (!controlled) setInner(next);
      onFlippedChange?.(next);
    },
    [controlled, onFlippedChange],
  );

  const progress = useMotionValue(flipped ? 1 : 0);
  const turn = useMotionValue(flipped ? 180 : 0);
  const fade = useMotionValue(1);
  const lead = useRef(flipped);
  const flight = useRef(0);
  const turns = useRef(flipped ? 1 : 0);
  const [moving, setMoving] = useState(false);
  const [written, setWritten] = useState(flipped);

  useEffect(() => {
    if (lead.current === flipped) return;
    lead.current = flipped;
    const id = ++flight.current;
    const live = () => id === flight.current;
    const land = () => {
      if (!live()) return;
      setWritten(flipped);
      setMoving(false);
    };
    setMoving(true);
    turns.current += 1;
    if (reduced) {
      turn.set(turns.current * 180);
      animate(fade, 0, { duration: FADE, ease: "linear" }).then(() => {
        if (!live()) return;
        progress.set(flipped ? 1 : 0);
        animate(fade, 1, { duration: FADE, ease: "linear", onComplete: land });
      });
      return;
    }
    fade.set(1);
    animate(turn, turns.current * 180, { duration: FLIGHT, ease: EASE_TRAVEL });
    animate(progress, flipped ? 1 : 0, { duration: FLIGHT, ease: EASE_TRAVEL, onComplete: land });
  }, [flipped, reduced, progress, turn, fade]);

  const y0 = useTransform(progress, (p) => p * ROW_GAP);
  const y1 = useTransform(progress, (p) => -p * ROW_GAP);
  const x = useTransform(progress, (p) => (reduced ? 0 : -12 * sine(p)));
  const opacity = useTransform([progress, fade], ([p, f]: number[]) => (reduced ? 1 : 1 - 0.78 * dip(p)) * f);
  const filter = useTransform(progress, (p) => (reduced ? "none" : dip(p) < 0.01 ? "none" : `blur(${(1.2 * dip(p)).toFixed(2)}px)`));

  const [top, bottom] = flipped ? [assets[1], assets[0]] : assets;
  const [shownTop, shownBottom] = written ? [assets[1], assets[0]] : assets;
  const shownRate = written ? 1 / rate : rate;
  const rateText = `1 ${shownTop.symbol} = ${formatRate(shownRate)} ${shownBottom.symbol}`;

  const [stage, setStage] = useState<"ready" | "waiting" | "done">("ready");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (stage !== "done") return;
    const timer = window.setTimeout(() => setStage("ready"), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [stage]);

  const onAction = async () => {
    if (stage !== "ready") return;
    const result = onSwap?.({ from: top, to: bottom });
    if (result instanceof Promise) {
      setStage("waiting");
      try {
        await result;
      } catch {
        if (mounted.current) setStage("ready");
        return;
      }
      if (!mounted.current) return;
    }
    setStage("done");
  };

  const onFlip = () => {
    if (stage === "waiting") return;
    setStage("ready");
    setFlipped(!flipped);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && moving) {
      event.preventDefault();
      setFlipped(!flipped);
    }
  };

  const rows = assets.map((asset, i) => (
    <motion.div
      key={asset.symbol}
      role="group"
      aria-label={`${asset.symbol} ${formatAmount(asset.amount)}`}
      className="absolute left-6 flex h-11 w-[272px] items-center justify-between will-change-transform transition-none!"
      style={{ top: i === 0 ? ROW_TOP : ROW_TOP + ROW_GAP, y: i === 0 ? y0 : y1, x, opacity, filter }}
    >
      <span className="text-[36px] font-medium leading-[44px] tracking-[-1.2px] text-dl-ink-primary">
        <RollingAmount text={formatAmount(asset.amount)} still={reduced} />
      </span>
      <span className="flex items-center gap-2">
        {asset.icon}
        <span className="text-[15px] font-semibold text-dl-ink-primary">{asset.symbol}</span>
      </span>
    </motion.div>
  ));

  const visible = !moving;
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        "relative h-[294px] w-[320px] rounded-[22px] border border-dl-hairline bg-dl-canvas font-sans text-dl-ink-primary shadow-[0_14px_15px_rgb(0_0_0/0.07)]",
        className,
      )}
    >
      {rows}
      <div
        data-rate=""
        aria-live="polite"
        className="absolute left-6 top-[110px] flex h-[17px] w-[220px] items-start"
        style={{
          opacity: visible ? 1 : 0,
          clipPath: visible || reduced ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
          transition: visible
            ? `opacity ${T_TRAVEL * 0.8}s ease-out, clip-path ${reduced ? 0 : T_TRAVEL}s cubic-bezier(${EASE_TRAVEL.join(",")})`
            : "opacity 0.17s cubic-bezier(0.4,0,1,1)",
        }}
      >
        <span aria-hidden="true" className="absolute left-0 top-2 h-px w-full bg-dl-hover" />
        <span className="relative block bg-dl-canvas pr-3 text-[13px] leading-[17px] text-dl-ink-muted tabular-nums whitespace-nowrap">{rateText}</span>
      </div>
      <button
        type="button"
        aria-label={flipLabel}
        aria-disabled={stage === "waiting" || undefined}
        onClick={onFlip}
        className="dl-focus-ring absolute left-[252px] top-[99px] z-10 flex size-10 items-center justify-center rounded-full border-4 border-dl-canvas bg-dl-inverse text-dl-ink-inverse outline-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press active:scale-95"
      >
        <motion.span className="flex" style={{ rotate: turn }}>
          <FlipGlyph />
        </motion.span>
      </button>
      <button
        type="button"
        disabled={moving}
        aria-label={stage === "done" ? doneLabel : actionLabel}
        aria-busy={stage === "waiting" || undefined}
        aria-disabled={stage !== "ready" || undefined}
        onClick={onAction}
        className="dl-focus-ring absolute left-6 top-[226px] flex h-11 w-[272px] items-center justify-center rounded-full bg-dl-inverse text-[15px] font-semibold text-dl-ink-inverse outline-none transition-[opacity,transform] motion-reduce:transition-none duration-dl-press ease-dl-press active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100 aria-busy:opacity-35 aria-disabled:active:scale-100"
      >
        <AnimatePresence initial={false}>
          <motion.span
            key={stage === "done" ? "done" : "action"}
            aria-hidden="true"
            className="absolute flex items-center gap-2"
            initial={{ opacity: 0, y: reduced ? 0 : 8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
            exit={{ opacity: 0, y: reduced ? 0 : -8, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
          >
            {stage === "done" && <DoneCheck still={reduced} />}
            {stage === "done" ? doneLabel : actionLabel}
          </motion.span>
        </AnimatePresence>
      </button>
      <span role="status" className="sr-only">
        {stage === "done" ? doneLabel : ""}
      </span>
    </div>
  );
}
