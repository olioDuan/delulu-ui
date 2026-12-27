"use client";

import {
  animate,
  motion,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER, T_MICRO, T_PRESS, bezier, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ConsentChoices {
  /** The always-on category is not listed: it is on, and locked. */
  stats: boolean;
  ads: boolean;
}

export interface ConsentUnfoldProps {
  /** Starting state of the two switches a person can change. */
  defaultStats?: boolean;
  defaultAds?: boolean;
  /** Called once with the final choices when Save or Allow is pressed. */
  onSave?: (choices: ConsentChoices) => void;
  /** Called when the pill has shrunk to a dot and gone. */
  onDismissed?: () => void;
  /**
   * Gone or showing. Leave it out and the component keeps its own state. A change from outside
   * plays the same move (the dot grows back into the pill) and is not echoed through `onDismissed`.
   */
  dismissed?: boolean;
  title?: string;
  chooseLabel?: string;
  allowLabel?: string;
  saveLabel?: string;
  neededLabel?: string;
  statsLabel?: string;
  adsLabel?: string;
  "aria-label"?: string;
  className?: string;
}

const W = 320;
const H = 266;
const CY = H / 2;
const PILL_W = 306;
const PILL_H = 64;
const DOT = 12;

const OPEN_MS = 760;
const CLOSE_MS = 480;
const DOT_MS = 440;
const RESTORE_MS = 520;

const enterEase = bezier(EASE_ENTER);
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const seg = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const ROWS = [
  [0.28, 0.58],
  [0.38, 0.68],
  [0.48, 0.78],
] as const;
const SAVE = [0.76, 1] as const;
const LOCK = [0.8, 1] as const;
const BUTTONS = [0, 0.26] as const;
const STEP = 0.5;

export interface SurfaceBox {
  /** Distances from each side of the 320 by 266 box, and the corner radius. */
  top: number;
  right: number;
  bottom: number;
  left: number;
  radius: number;
  /** Width and height of the box that is left. */
  width: number;
  height: number;
  /** How open the surface is, 0 pill to 1 open (travel eased; stepped in reduced motion). */
  open: number;
  /** 1 while visible, 0 once the dot has gone. */
  alpha: number;
  /** How much of the pill's own content is still showing while it turns into the dot. */
  content: number;
}

export function surfaceBox(p: number, d: number, reduced = false): SurfaceBox {
  const open = reduced ? (p >= STEP ? 1 : 0) : travelEase(clamp(p));
  const wide = reduced ? open : travelEase(seg(p, 0, 0.5));
  let width = lerp(PILL_W, W, wide);
  let height = lerp(PILL_H, H, open);
  let radius = lerp(PILL_H / 2, 30, open);
  let alpha = 1;
  let content = 1;
  if (reduced) {
    alpha = 1 - clamp(d);
    content = alpha;
  } else {
    const shrink = travelEase(seg(d, 0, 0.75));
    const tail = seg(d, 0.75, 1);
    width = lerp(width, DOT, shrink) * (1 - tail);
    height = lerp(height, DOT, shrink) * (1 - tail);
    radius = lerp(radius, DOT / 2, shrink) * (1 - tail);
    alpha = 1 - tail;
    content = 1 - seg(d, 0, 0.3);
  }
  radius = Math.min(radius, width / 2, height / 2);
  const x = (W - width) / 2;
  const y = (H - height) / 2;
  return { top: y, right: x, bottom: y, left: x, radius, width, height, open, alpha, content };
}

const inset = (b: SurfaceBox, grow = 0) =>
  `inset(${b.top + grow}px ${b.right + grow}px ${b.bottom + grow}px ${b.left + grow}px round ${Math.max(0, b.radius - grow)}px)`;

const FOCUS = "focus-visible:[box-shadow:var(--dl-focus-ring)]";

type Phase = "pill" | "open" | "gone";

export function ConsentUnfold({
  defaultStats = false,
  defaultAds = false,
  onSave,
  onDismissed,
  dismissed,
  title = "Cookies",
  chooseLabel = "Choose",
  allowLabel = "Allow",
  saveLabel = "Save",
  neededLabel = "Needed",
  statsLabel = "Stats",
  adsLabel = "Ads",
  "aria-label": ariaLabel = "Cookie preferences",
  className,
}: ConsentUnfoldProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const startGone = dismissed === true;
  const p = useMotionValue(0);
  const d = useMotionValue(startGone ? 1 : 0);
  const [phase, setPhase] = useState<Phase>(startGone ? "gone" : "pill");
  const [stats, setStats] = useState(defaultStats);
  const [ads, setAds] = useState(defaultAds);
  const [note, setNote] = useState("");
  const heading = useRef<Phase>(phase);
  const run = useRef<AnimationPlaybackControls | null>(null);
  const run2 = useRef<AnimationPlaybackControls | null>(null);
  const before = useRef<ConsentChoices>({ stats: defaultStats, ads: defaultAds });
  const choose = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const callbacks = useRef({ onSave, onDismissed });

  useEffect(() => {
    reducedRef.current = reduced;
    callbacks.current = { onSave, onDismissed };
  });

  const stop = () => {
    run.current?.stop();
    run2.current?.stop();
  };

  const play = useCallback((mv: MotionValue<number>, to: number, ms: number, done?: () => void) => {
    const dist = Math.abs(to - mv.get());
    if (dist === 0) {
      done?.();
      return null;
    }
    const total = reducedRef.current ? T_ENTER * 1000 : ms;
    return animate(mv, to, { duration: (total / 1000) * dist, ease: "linear", onComplete: done });
  }, []);

  const go = useCallback(
    (next: Phase, echo = true) => {
      heading.current = next;
      setPhase(next);
      stop();
      if (next === "open") {
        run.current = play(d, 0, RESTORE_MS);
        run2.current = play(p, 1, OPEN_MS);
      } else if (next === "pill") {
        run.current = play(d, 0, RESTORE_MS);
        run2.current = play(p, 0, CLOSE_MS);
      } else {
        run.current = play(p, 0, CLOSE_MS, () => {
          run2.current = play(d, 1, DOT_MS, () => {
            if (echo) callbacks.current.onDismissed?.();
          });
        });
      }
    },
    [d, p, play],
  );

  useEffect(
    () => () => {
      run.current?.stop();
      run2.current?.stop();
    },
    [],
  );

  useEffect(() => {
    if (dismissed === undefined) return;
    if (dismissed && heading.current !== "gone") go("gone", false);
    else if (!dismissed && heading.current === "gone") go("pill", false);
  }, [dismissed, go]);

  const open = (event: { isTrusted: boolean }) => {
    if (heading.current !== "pill") return;
    before.current = { stats, ads };
    go("open");
    setNote("Cookie choices open");
    if (event.isTrusted) requestAnimationFrame(() => first.current?.focus({ preventScroll: true }));
  };

  const finish = (choices: ConsentChoices) => {
    if (heading.current === "gone") return;
    setStats(choices.stats);
    setAds(choices.ads);
    setNote("Cookie choices saved");
    callbacks.current.onSave?.(choices);
    go("gone");
  };

  const cancel = (event: { isTrusted: boolean }) => {
    if (heading.current !== "open") return;
    setStats(before.current.stats);
    setAds(before.current.ads);
    setNote("Cookie choices closed");
    go("pill");
    if (event.isTrusted) requestAnimationFrame(() => choose.current?.focus({ preventScroll: true }));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || heading.current !== "open") return;
    event.stopPropagation();
    cancel(event.nativeEvent);
  };

  const box = useTransform(() => surfaceBox(p.get(), d.get(), reducedRef.current));
  const clip = useTransform(() => inset(box.get()));
  const clipIn = useTransform(() => inset(box.get(), 1));
  const alpha = useTransform(() => box.get().alpha);
  const content = useTransform(() => box.get().content);
  const shadowAlpha = useTransform(() => (0.07 + 0.09 * box.get().open) * box.get().alpha);
  const shadowY = useTransform(() => 7 + 10 * box.get().open);
  const titleX = useTransform(() => lerp(7 + 26, 24, box.get().open));
  const titleY = useTransform(() => lerp(CY - 12, 20, box.get().open));
  const pillAlpha = useTransform(() => {
    const v = p.get();
    return reducedRef.current ? 1 - seg(v, 0, STEP) : 1 - seg(v, BUTTONS[0], BUTTONS[1]);
  });

  const heads = phase === "open";
  return (
    <div
      data-consent-unfold=""
      data-state={phase}
      role="group"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn("relative text-dl-ink-primary", className)}
      style={{ width: W, height: H }}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ filter: "blur(7px)", opacity: shadowAlpha, y: shadowY }}
      >
        <motion.div className="absolute inset-0 bg-black" style={{ clipPath: clip }} />
      </motion.div>
      <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ opacity: alpha }}>
        <motion.div
          className="absolute inset-0"
          style={{ clipPath: clip, background: "rgb(var(--dl-shadow-ink) / 0.07)" }}
        />
        <motion.div className="absolute inset-0 bg-dl-canvas" style={{ clipPath: clipIn }} />
      </motion.div>

      <motion.div className="absolute inset-0" style={{ clipPath: clip, opacity: content }} inert={phase === "gone"}>
        <motion.p
          className="absolute top-0 left-0 text-[17px] leading-6 font-semibold whitespace-nowrap"
          style={{ x: titleX, y: titleY }}
        >
          {title}
        </motion.p>

        <motion.div className="absolute inset-0" style={{ opacity: pillAlpha }} inert={phase !== "pill"}>
          <button
            ref={choose}
            type="button"
            onClick={event => open(event.nativeEvent)}
            className={cn(
              "absolute top-[109px] left-[124px] h-12 w-[95px] cursor-pointer rounded-full bg-dl-subtle text-[15px] font-semibold text-dl-ink-primary outline-none",
              "transition-transform motion-reduce:transition-none duration-[140ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.97] motion-reduce:active:scale-100",
              FOCUS,
            )}
            style={{ WebkitTapHighlightColor: "transparent" }}
          >
            {chooseLabel}
          </button>
          <button
            type="button"
            onClick={() => finish({ stats: true, ads: true })}
            className={cn(
              "absolute top-[109px] left-[225px] h-12 w-20 cursor-pointer rounded-full bg-dl-inverse text-[15px] font-semibold text-dl-ink-inverse outline-none",
              "transition-transform motion-reduce:transition-none duration-[140ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.97] motion-reduce:active:scale-100",
              FOCUS,
            )}
            style={{ WebkitTapHighlightColor: "transparent" }}
          >
            {allowLabel}
          </button>
        </motion.div>

        <div className="absolute inset-0" inert={!heads}>
          <SwitchRow
            top={56}
            label={neededLabel}
            on
            locked
            span={ROWS[0]}
            lock
            p={p}
            reducedRef={reducedRef}
            buttonRef={first}
          />
          <SwitchRow
            top={102}
            label={statsLabel}
            on={stats}
            onToggle={() => setStats(v => !v)}
            span={ROWS[1]}
            p={p}
            reducedRef={reducedRef}
          />
          <SwitchRow
            top={148}
            label={adsLabel}
            on={ads}
            onToggle={() => setAds(v => !v)}
            span={ROWS[2]}
            p={p}
            reducedRef={reducedRef}
          />
          <SaveButton label={saveLabel} p={p} reducedRef={reducedRef} onPress={() => finish({ stats, ads })} />
        </div>
      </motion.div>

      <span role="status" aria-live="polite" className="sr-only">
        {note}
      </span>
    </div>
  );
}

interface RowProps {
  top: number;
  label: string;
  on: boolean;
  locked?: boolean;
  lock?: boolean;
  onToggle?: () => void;
  span: readonly [number, number];
  p: MotionValue<number>;
  reducedRef: { current: boolean };
  buttonRef?: { current: HTMLButtonElement | null };
}

function SwitchRow({ top, label, on, locked, lock, onToggle, span, p, reducedRef, buttonRef }: RowProps) {
  const amt = useMotionValue(on ? 1 : 0);
  const squash = useMotionValue(0);
  const nudge = useMotionValue(0);
  const runs = useRef<AnimationPlaybackControls[]>([]);

  useEffect(() => {
    if (Math.abs(amt.get() - (on ? 1 : 0)) < 0.001) return;
    runs.current.forEach(r => r.stop());
    runs.current = [
      animate(
        amt,
        on ? 1 : 0,
        reducedRef.current ? { duration: T_PRESS, ease: "linear" } : { duration: T_MICRO, ease: easeMicro },
      ),
    ];
  }, [amt, on, reducedRef]);

  useEffect(() => {
    const live = runs.current;
    return () => live.forEach(r => r.stop());
  }, []);

  const press = () => {
    if (locked) {
      if (reducedRef.current) return;
      nudge.stop();
      animate(nudge, [0, -3, 0], { duration: T_MICRO, times: [0, 0.3, 1], ease: "easeOut" });
      return;
    }
    if (!reducedRef.current) {
      squash.stop();
      animate(squash, 1, {
        duration: T_PRESS * 0.8,
        ease: "easeOut",
        onComplete: () => {
          animate(squash, 0, { duration: T_MICRO, ease: easeMicro });
        },
      });
    }
    onToggle?.();
  };

  const rise = useTransform(() => {
    const v = seg(p.get(), span[0], span[1]);
    return reducedRef.current ? seg(p.get(), STEP, 1) : v;
  });
  const opacity = useTransform(() => {
    const dim = lock ? 1 - 0.6 * (reducedRef.current ? seg(p.get(), STEP, 1) : seg(p.get(), LOCK[0], LOCK[1])) : 1;
    return rise.get() * dim;
  });
  const y = useTransform(() => (reducedRef.current ? 0 : 10 * (1 - enterEase(rise.get()))));
  const trackOn = useTransform(() => clamp(amt.get()));
  const thumbX = useTransform(() => 18 * amt.get() + nudge.get());
  const sx = useTransform(() => 1 + 0.22 * squash.get());
  const sy = useTransform(() => 1 - 0.16 * squash.get());

  return (
    <motion.div className="absolute left-6 h-11 w-[272px]" style={{ top, opacity, y }}>
      <button
        ref={buttonRef}
        type="button"
        role="switch"
        aria-checked={on}
        aria-disabled={locked || undefined}
        data-locked={locked ? "" : undefined}
        onClick={press}
        className={cn(
          "flex h-11 w-full cursor-pointer items-center justify-between rounded-[14px] text-[16px] font-medium text-dl-ink-primary outline-none",
          locked && "cursor-default",
          FOCUS,
        )}
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        <span>{label}</span>
        <span aria-hidden="true" className="relative h-7 w-[46px] shrink-0 rounded-full" style={{ background: "var(--dl-border-strong)" }}>
          <motion.span className="absolute inset-0 rounded-full bg-dl-inverse" data-track-on="" style={{ opacity: trackOn }} />
          <motion.span
            data-thumb=""
            className="absolute top-[3px] left-[3px] size-[22px] rounded-full bg-dl-canvas"
            style={{ x: thumbX, scaleX: sx, scaleY: sy }}
          />
        </span>
      </button>
    </motion.div>
  );
}

function SaveButton({
  label,
  p,
  reducedRef,
  onPress,
}: {
  label: string;
  p: MotionValue<number>;
  reducedRef: { current: boolean };
  onPress: () => void;
}) {
  const rise = useTransform(() => (reducedRef.current ? seg(p.get(), STEP, 1) : seg(p.get(), SAVE[0], SAVE[1])));
  const y = useTransform(() => (reducedRef.current ? 0 : 10 * (1 - enterEase(rise.get()))));
  return (
    <motion.div className="absolute top-[206px] left-3 h-12 w-[296px]" style={{ opacity: rise, y }}>
      <button
        type="button"
        onClick={onPress}
        className={cn(
          "h-12 w-full cursor-pointer rounded-full bg-dl-inverse text-[16px] font-semibold text-dl-ink-inverse outline-none",
          "transition-transform motion-reduce:transition-none duration-[140ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] motion-reduce:active:scale-100",
          FOCUS,
        )}
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        {label}
      </button>
    </motion.div>
  );
}
