"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER, T_PRESS, bezier, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type PostSignupPhase = "idle" | "sending" | "sealed";

export interface PostSignupProps {
  /** The address in the field at first. */
  defaultValue?: string;
  /**
   * Called with the address once it is in the envelope. Resolve and the envelope is sealed; reject
   * (or throw) and the letter springs back out and becomes the field again.
   */
  onSubmit?: (email: string) => void | Promise<void>;
  /** Called when a sealed envelope is opened again, by click, Enter, Space or Esc. */
  onReopen?: () => void;
  /** The visible button text. */
  label?: string;
  /** Accessible name of the field. */
  inputLabel?: string;
  className?: string;
  "aria-label"?: string;
}

const W = 309;
const H = 190;
const ENV_W = 176;
const ENV_L = (W - ENV_W) / 2;
const BODY_TOP = 74;
const BODY_H = 116;
const LAYER_TOP = 40;
const LAYER_H = 122;
const PILL_TOP = 23;
const PILL_BOTTOM = 35;
const PILL_R = 32;
const PAPER_L = ENV_L + 16;
const PAPER_R = W - PAPER_L - 144;
const PAPER_RADIUS = 12;
const TEXT_LEFT = 26;
const TEXT_TOP = 44;
const TEXT_MAX = 190;
const PAPER_TEXT_MAX = 120;
const REST_FONT = 18;
const PAPER_FONT = 15;
const RISE = 36;
const SLIDE = 80;
const LIFT = 37;
const SEAL_DROP = 18;
const SINK = 3.5;

export const HOLD = 1100;
export const END = 1400;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (t: number, from: number, to: number) => clamp01((t - from) / (to - from));
const easeEnter = bezier(EASE_ENTER);
const easeIn = (t: number) => t * t * t;

export interface PostSignupFrame {
  /** 0 pill, 1 paper. */
  c: number;
  clip: { t: number; r: number; b: number; l: number; radius: number };
  joinO: number;
  /** The paper's own slide into the envelope, in px. */
  paperY: number;
  /** The paper is gone once the flap has covered it, so its shadow cannot show at the seams. */
  paperO: number;
  /** Everything moves up as the flap closes, and sinks a little when the seal lands. */
  stackY: number;
  envO: number;
  riseY: number;
  /** 1 open flap, -1 closed flap. */
  flapScale: number;
  flapFront: boolean;
  backWhiteO: number;
  foldO: number;
  creaseO: number;
  shadowO: number;
  sealO: number;
  sealY: number;
  sealScale: number;
  checkDraw: number;
}

export function postSignupFrame(t: number): PostSignupFrame {
  const c = travelEase(ramp(t, 0, 400));
  const r = easeEnter(ramp(t, 160, 520));
  const s = travelEase(ramp(t, 440, 800));
  const f = travelEase(ramp(t, 780, 1100));
  const u = travelEase(ramp(t, 800, 1120));
  const drop = ramp(t, 1100, 1280);
  const bump = Math.sin(Math.PI * ramp(t, 1240, 1400));
  return {
    c,
    clip: {
      t: lerp(PILL_TOP, 0, c),
      b: lerp(PILL_BOTTOM, 0, c),
      l: lerp(0, PAPER_L, c),
      r: lerp(0, PAPER_R, c),
      radius: lerp(PILL_R, PAPER_RADIUS, c),
    },
    joinO: 1 - ramp(c, 0, 0.35),
    paperY: s * SLIDE,
    paperO: 1 - ramp(t, 1040, 1100),
    stackY: -u * LIFT + bump * SINK,
    envO: r,
    riseY: (1 - r) * RISE,
    flapScale: 1 - 2 * f,
    flapFront: f >= 0.5,
    backWhiteO: ramp(f, 0.5, 1),
    foldO: 1 - ramp(f, 0.55, 0.9),
    creaseO: ramp(f, 0.7, 1),
    shadowO: ramp(t, 1100, 1400),
    sealO: ramp(drop, 0, 0.4),
    sealY: SEAL_DROP * (easeIn(drop) - 1),
    sealScale: lerp(1.3, 1, easeIn(drop)),
    checkDraw: ramp(t, 1280, 1400),
  };
}

const clipOf = (k: PostSignupFrame["clip"]) =>
  `inset(${k.t}px ${k.r}px ${k.b}px ${k.l}px round ${Math.min(k.radius, (LAYER_H - k.t - k.b) / 2)}px)`;

const RING = "drop-shadow(0 0 0.5px color-mix(in srgb, var(--dl-ink-primary) 22%, transparent)) drop-shadow(0 8px 11px rgb(0 0 0 / 0.08))";

const BODY_PATH = "M0 14C0 4.66667 4.66667 0 14 0H162C171.333 0 176 4.66667 176 14V102C176 111.333 171.333 116 162 116H14C4.66667 116 0 111.333 0 102V14Z";
const FLAP_PATH = "M8 72L80 8C85.3333 3.33333 90.6667 3.33333 96 8L168 72H8Z";
const POCKET_PATH = "M0 8L82 72C86 74.6667 90 74.6667 94 72L176 8V102C176 111.333 171.333 116 162 116H14C4.66667 116 0 111.333 0 102V8Z";
const FOLDS = "M4 112L66 60M172 112L110 60";
const CREASE = "M5 6L80 68C85.3333 72 90.6667 72 96 68L171 6";

function Check({ draw }: { draw: ReturnType<typeof useMotionValue<number>> }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true" className="block">
      <motion.path
        d="M18.3333 5.5L8.25 15.5833L3.66667 11"
        stroke="white"
        strokeWidth="2.56667"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ pathLength: draw }}
      />
    </svg>
  );
}

const textBase = "absolute font-sans font-medium whitespace-nowrap text-dl-ink-primary";

export function PostSignup({
  defaultValue = "",
  onSubmit,
  onReopen,
  label = "Join",
  inputLabel = "Email address",
  className,
  "aria-label": ariaLabel,
}: PostSignupProps) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState(defaultValue);
  const [phase, setPhase] = useState<PostSignupPhase>("idle");
  const [announce, setAnnounce] = useState("");
  const [shake, setShake] = useState(0);

  const T = useMotionValue(0);
  const kick = useMotionValue(0);
  const press = useMotionValue(1);
  const veil = useMotionValue(0);
  const shakeX = useMotionValue(0);
  const fullCheck = useMotionValue(1);
  const metricsX = useMotionValue(0);
  const metricsScale = useMotionValue(PAPER_FONT / REST_FONT);
  const frame = useTransform(T, postSignupFrame);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sealedRef = useRef<HTMLButtonElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const run = useRef<AnimationPlaybackControls | null>(null);
  const extra = useRef<AnimationPlaybackControls | null>(null);
  const token = useRef(0);
  const phaseRef = useRef<PostSignupPhase>("idle");
  const focusAfter = useRef<"input" | "sealed" | null>(null);

  const go = (next: PostSignupPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  const measure = useCallback(() => {
    const el = mirrorRef.current;
    if (!el) return;
    const natural = Math.min(el.scrollWidth, TEXT_MAX);
    const shown = Math.max(natural, 1);
    metricsScale.set(Math.min(PAPER_FONT / REST_FONT, PAPER_TEXT_MAX / shown));
    metricsX.set(W / 2 - (TEXT_LEFT + shown / 2));
  }, [metricsScale, metricsX]);
  useLayoutEffect(measure, [value, measure]);
  useEffect(() => {
    document.fonts?.ready.then(measure, () => {});
  }, [measure]);

  const contract = useTransform(frame, f => f.c);
  const textX = useTransform([contract, metricsX], ([c, x]: number[]) => c * x);
  const textY = useTransform(contract, c => c * 6);
  const textScale = useTransform([contract, metricsScale], ([c, s]: number[]) => lerp(1, s, c));
  const clip = useTransform(frame, f => clipOf(f.clip));
  const joinO = useTransform(frame, f => f.joinO);
  const paperO = useTransform(frame, f => f.paperO);
  const slide = useTransform(frame, f => f.paperY);
  const paperY = useTransform([slide, kick], ([y, k]: number[]) => y - k * 16);
  const stackY = useTransform(frame, f => f.stackY);
  const envO = useTransform(frame, f => f.envO);
  const riseY = useTransform(frame, f => f.riseY);
  const flapScale = useTransform(frame, f => f.flapScale);
  const flapFill = useTransform(frame, f => (f.flapScale > 0 ? "#D4D4D8" : "#FFFFFF"));
  const flapZ = useTransform(frame, f => (f.flapFront ? 4 : 1));
  const backWhiteO = useTransform(frame, f => f.backWhiteO);
  const foldO = useTransform(frame, f => f.foldO);
  const creaseO = useTransform(frame, f => f.creaseO);
  const shadowO = useTransform(frame, f => f.shadowO);
  const sealO = useTransform(frame, f => f.sealO);
  const sealY = useTransform(frame, f => f.sealY);
  const sealScale = useTransform(frame, f => f.sealScale);
  const checkDraw = useTransform(frame, f => f.checkDraw);

  const stop = useCallback(() => {
    run.current?.stop();
    extra.current?.stop();
  }, []);
  useEffect(() => stop, [stop]);

  const travelTo = useCallback(
    (to: number, speed = 1) => {
      run.current?.stop();
      const from = T.get();
      const ms = Math.abs(to - from) / speed;
      if (ms === 0) return Promise.resolve();
      run.current = animate(T, to, { duration: ms / 1000, ease: "linear" });
      return run.current.finished.catch(() => {});
    },
    [T],
  );

  const fadeTo = useCallback(
    (to: number) => {
      extra.current?.stop();
      extra.current = animate(veil, to, { duration: T_ENTER, ease: EASE_ENTER });
      return extra.current.finished.catch(() => {});
    },
    [veil],
  );

  const toIdle = useCallback(
    async (speed: number, pop: boolean) => {
      if (reduced) {
        await fadeTo(0);
      } else {
        if (pop) {
          extra.current?.stop();
          kick.set(1);
          extra.current = animate(kick, 0, { duration: 0.56, ease: easeMicro });
        }
        await travelTo(0, speed);
      }
    },
    [fadeTo, kick, reduced, travelTo],
  );

  const settleToInput = useCallback((id: number, trusted: boolean) => {
    if (token.current !== id) return;
    go("idle");
    if (trusted) {
      const input = inputRef.current;
      if (input) {
        input.focus({ preventScroll: true });
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }
    }
  }, []);

  const nudge = () => {
    setShake(n => n + 1);
    if (reduced) return;
    animate(shakeX, [0, -6, 6, -4, 3, 0], { duration: 0.32, ease: "easeOut" });
  };

  const valid = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

  const submit = async (trusted: boolean) => {
    if (phaseRef.current !== "idle") return;
    const email = value.trim();
    if (!valid(email)) {
      nudge();
      return;
    }
    const id = ++token.current;
    go("sending");
    setAnnounce("Sending");
    if (trusted) focusAfter.current = "sealed";
    const answer = Promise.resolve()
      .then(() => onSubmit?.(email))
      .then(
        () => true,
        () => false,
      );
    if (!reduced) await travelTo(HOLD);
    const ok = await answer;
    if (token.current !== id) return;
    if (ok) {
      if (reduced) await fadeTo(1);
      else await travelTo(END);
      if (token.current !== id) return;
      go("sealed");
      setAnnounce("Subscribed");
      if (focusAfter.current === "sealed" && rootRef.current?.contains(document.activeElement)) {
        sealedRef.current?.focus({ preventScroll: true });
      }
      focusAfter.current = null;
    } else {
      setAnnounce("Could not send. Try again");
      await toIdle(1.2, true);
      focusAfter.current = null;
      settleToInput(id, trusted);
    }
  };

  const reopen = async (trusted: boolean) => {
    const was = phaseRef.current;
    if (was === "idle") return;
    const id = ++token.current;
    stop();
    if (was === "sealed") onReopen?.();
    go("sending");
    setAnnounce("");
    await toIdle(1.5, false);
    settleToInput(id, trusted);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && phaseRef.current !== "idle") {
      event.preventDefault();
      event.stopPropagation();
      void reopen(event.nativeEvent.isTrusted);
    } else if (event.key === "Enter" && event.target === inputRef.current) {
      event.preventDefault();
      void submit(event.nativeEvent.isTrusted);
    }
  };

  const onPressStart = (event: React.PointerEvent) => {
    if (reduced || !event.isTrusted || event.button !== 0) return;
    animate(press, 0.965, { duration: T_PRESS, ease: "easeOut" });
  };
  const onPressEnd = (event: React.PointerEvent) => {
    if (!event.isTrusted || press.get() === 1) return;
    animate(press, 1, { duration: 0.32, ease: easeMicro });
  };

  const idle = phase === "idle";

  const pillO = useTransform(veil, v => 1 - v);

  return (
    <motion.div
      role="group"
      aria-label={ariaLabel ?? "Join the list"}
      data-phase={phase}
      ref={rootRef}
      onKeyDown={onKeyDown}
      className={cn("group relative shrink-0 font-sans select-none", className)}
      style={{ width: W, height: H, x: shakeX }}
    >
      <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ scale: press }}>
        <motion.div className="absolute inset-0" style={{ y: reduced ? 0 : stackY }}>
          {!reduced && (
            <>
              <motion.div className="absolute top-0" style={{ left: ENV_L, width: ENV_W, height: H, opacity: envO, y: riseY }}>
                <motion.div
                  className="absolute rounded-[14px] bg-dl-canvas shadow-[0_14px_14px_rgb(0_0_0/0.1)]"
                  style={{ top: BODY_TOP, width: ENV_W, height: BODY_H, opacity: shadowO }}
                />
                <svg className="absolute" style={{ top: BODY_TOP, left: 0 }} width={ENV_W} height={BODY_H} viewBox="0 0 176 116" fill="none">
                  <path d={BODY_PATH} fill="#D4D4D8" />
                </svg>
                <motion.svg
                  className="absolute"
                  style={{ top: BODY_TOP, left: 0, opacity: backWhiteO }}
                  width={ENV_W}
                  height={BODY_H}
                  viewBox="0 0 176 116"
                  fill="none"
                >
                  <path d={BODY_PATH} fill="white" />
                </motion.svg>
              </motion.div>
              <motion.div className="absolute top-0" style={{ left: ENV_L, width: ENV_W, height: H, opacity: envO, y: riseY, zIndex: flapZ }}>
                <motion.svg
                  className="absolute"
                  style={{ top: 4, left: 0, scaleY: flapScale, originY: 1 }}
                  width={ENV_W}
                  height={72}
                  viewBox="0 0 176 72"
                  fill="none"
                >
                  <motion.path d={FLAP_PATH} style={{ fill: flapFill }} />
                </motion.svg>
              </motion.div>
            </>
          )}

          <div className="absolute inset-0 z-[2]" style={{ clipPath: "inset(-60px -60px 0 -60px)" }}>
            <motion.div
              className="absolute left-0"
              style={{ top: LAYER_TOP, width: W, height: LAYER_H, y: reduced ? 0 : paperY, opacity: reduced ? pillO : paperO }}
            >
              <div className="absolute inset-0" style={{ filter: RING }}>
                <motion.div className="absolute inset-0 bg-dl-canvas" style={{ clipPath: clip }} />
              </div>
              <motion.span
                ref={mirrorRef}
                className={cn(textBase, "overflow-hidden text-[18px] leading-[22px] text-ellipsis")}
                style={{
                  left: TEXT_LEFT,
                  top: TEXT_TOP,
                  maxWidth: TEXT_MAX,
                  x: textX,
                  y: textY,
                  scale: textScale,
                  opacity: idle || reduced ? 0 : 1,
                }}
              >
                {value}
              </motion.span>
              <motion.span
                className="absolute flex h-12 items-center justify-center rounded-full bg-dl-inverse text-[16px] leading-none font-semibold whitespace-nowrap text-dl-ink-inverse"
                style={{ left: W - 8 - 75, top: 31, width: 75, opacity: joinO }}
              >
                {label}
              </motion.span>
            </motion.div>
          </div>

          {!reduced && (
            <motion.div className="absolute top-0 z-[5]" style={{ left: ENV_L, width: ENV_W, height: H, opacity: envO, y: riseY }}>
              <svg className="absolute" style={{ top: BODY_TOP, left: 0 }} width={ENV_W} height={BODY_H} viewBox="0 0 176 116" fill="none">
                <path d={POCKET_PATH} fill="white" />
                <motion.path d={FOLDS} stroke="#E4E4E7" strokeWidth="2" strokeLinecap="round" style={{ opacity: foldO }} />
                <motion.path
                  d={CREASE}
                  stroke="#E4E4E7"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ opacity: creaseO }}
                />
              </svg>
              <motion.div
                className="absolute flex size-11 items-center justify-center rounded-full bg-dl-success"
                style={{ left: 66, top: BODY_TOP + 46, opacity: sealO, y: sealY, scale: sealScale }}
              >
                <Check draw={checkDraw} />
              </motion.div>
            </motion.div>
          )}
        </motion.div>

        {reduced && (
          <motion.div className="absolute" style={{ left: ENV_L, top: (H - BODY_H) / 2, width: ENV_W, height: BODY_H, opacity: veil }}>
            <svg
              width={ENV_W}
              height={BODY_H}
              viewBox="0 0 176 116"
              fill="none"
              className="absolute inset-0 drop-shadow-[0_14px_14px_rgb(0_0_0/0.1)]"
            >
              <path d={BODY_PATH} fill="white" />
              <path d={CREASE} stroke="#E4E4E7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="absolute flex size-11 items-center justify-center rounded-full bg-dl-success" style={{ left: 66, top: 46 }}>
              <Check draw={fullCheck} />
            </div>
          </motion.div>
        )}
      </motion.div>

      <motion.input
        ref={inputRef}
        type="text"
        inputMode="email"
        autoCapitalize="off"
        autoComplete="email"
        enterKeyHint="send"
        spellCheck={false}
        aria-label={inputLabel}
        aria-invalid={shake > 0 && !valid(value) ? true : undefined}
        readOnly={!idle}
        tabIndex={idle ? 0 : -1}
        value={value}
        onChange={event => setValue(event.target.value)}
        className={cn(
          "absolute z-10 h-[22px] border-0 bg-transparent p-0 font-sans text-[18px] leading-[22px] font-medium text-dl-ink-primary outline-none",
          !idle && "pointer-events-none",
        )}
        style={{ left: TEXT_LEFT, top: LAYER_TOP + 55 - 11, width: TEXT_MAX, opacity: reduced ? pillO : idle ? 1 : 0 }}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute rounded-full opacity-0 shadow-(--dl-focus-ring) transition-opacity duration-dl-exit",
          idle && "group-has-[input:focus-visible]:opacity-100",
        )}
        style={{ left: 0, top: PILL_TOP + LAYER_TOP, width: W, height: 64 }}
      />
      <button
        type="button"
        aria-label={label}
        aria-disabled={!idle}
        tabIndex={idle ? 0 : -1}
        onClick={event => void submit(event.nativeEvent.isTrusted)}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className={cn(
          "dl-focus-ring absolute z-10 cursor-pointer appearance-none rounded-full bg-transparent p-0 [-webkit-tap-highlight-color:transparent]",
          !idle && "pointer-events-none",
        )}
        style={{ left: W - 8 - 75, top: LAYER_TOP + 31, width: 75, height: 48 }}
      />
      <button
        ref={sealedRef}
        type="button"
        aria-label="Subscribed. Edit address"
        inert={phase !== "sealed"}
        onClick={event => void reopen(event.nativeEvent.isTrusted)}
        onPointerDown={onPressStart}
        onPointerUp={onPressEnd}
        onPointerLeave={onPressEnd}
        onPointerCancel={onPressEnd}
        className="dl-focus-ring absolute z-10 cursor-pointer appearance-none rounded-[14px] bg-transparent p-0 [-webkit-tap-highlight-color:transparent]"
        style={{ left: ENV_L, top: (H - BODY_H) / 2, width: ENV_W, height: BODY_H }}
      />

      <span role="status" aria-live="polite" className="sr-only">
        {announce}
      </span>
    </motion.div>
  );
}
