"use client";

import { animate, motion, useMotionValue, useMotionValueEvent, useTransform, type AnimationPlaybackControls, type MotionStyle } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface PhraseLensProps {
  /** The hidden phrase, one entry per word, laid out row by row. */
  words: readonly string[];
  columns?: number;
  /** Milliseconds without activity before a fully shown phrase is covered again. */
  idle?: number;
}

const COL = 132;
const ROW = 46;
const PAD = 4;
const RADIUS = 58;
const TOUCH_RADIUS = 80;
const LIFT = TOUCH_RADIUS + 26;
const TOP = 14;
const FEATHER = 48;
const STEP = 24;

const lensSharp = "radial-gradient(circle at var(--lx) var(--ly), #000 calc(var(--r) - 18px), transparent var(--r))";
const lensBlur = "radial-gradient(circle at var(--lx) var(--ly), transparent calc(var(--r) - 22px), #000 calc(var(--r) - 12px), transparent var(--r))";
const waveSharp = `radial-gradient(circle at var(--ox) var(--oy), #000 calc(var(--rr) - ${FEATHER}px), transparent var(--rr))`;
const waveBlur = `radial-gradient(circle at var(--ox) var(--oy), transparent calc(var(--rr) - ${FEATHER + 8}px), #000 calc(var(--rr) - 30px), transparent var(--rr))`;
const waveBars = `radial-gradient(circle at var(--ox) var(--oy), transparent calc(var(--rr) - ${FEATHER}px), #000 var(--rr))`;

const mask = (image: string): CSSProperties => ({ maskImage: image, WebkitMaskImage: image });
const px = (v: number) => v + "px";

export function PhraseLens({ words, columns = 3, idle = 3200 }: PhraseLensProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);

  const rows = Math.max(1, Math.ceil(words.length / columns));
  const width = (columns - 1) * COL + 96;
  const height = (rows - 1) * ROW + 28;
  const size = useRef({ width, height });

  const root = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  const revealedRef = useRef(false);

  const lx = useMotionValue(0);
  const ly = useMotionValue(0);
  const s = useMotionValue(0);
  const radius = useMotionValue(RADIUS);
  const ox = useMotionValue(0);
  const oy = useMotionValue(0);
  const rr = useMotionValue(0);
  const fade = useMotionValue(0);
  const lift = useMotionValue(0);
  const shift = useMotionValue(0);

  const lxPx = useTransform(lx, px);
  const lyPx = useTransform(ly, px);
  const rPx = useTransform([s, radius], ([v, r]: number[]) => px(Math.max(0, v) * r));
  const discSize = useTransform(radius, r => r * 2);
  const oxPx = useTransform(ox, px);
  const oyPx = useTransform(oy, px);
  const rrPx = useTransform(rr, px);
  const discOpacity = useTransform(s, [0, 0.4, 1], [0, 1, 1]);
  const discScale = useTransform(s, v => Math.max(0, v));
  const invFade = useTransform(fade, v => 1 - v);
  const vars = { "--lx": lxPx, "--ly": lyPx, "--r": rPx, "--ox": oxPx, "--oy": oyPx, "--rr": rrPx } as MotionStyle;

  const drag = useRef<{ id: number; trusted: boolean; touch: boolean } | null>(null);
  const finger = useRef({ x: 0, y: 0 });
  const aside = useRef(0);
  const liftAnim = useRef<AnimationPlaybackControls | undefined>(undefined);
  const shiftAnim = useRef<AnimationPlaybackControls | undefined>(undefined);
  const tap = useRef({ t: 0, x: 0, y: 0 });
  const keyboard = useRef(false);
  const idleTimer = useRef<number | undefined>(undefined);
  const lensAnim = useRef<AnimationPlaybackControls | undefined>(undefined);
  const waveAnim = useRef<AnimationPlaybackControls | undefined>(undefined);
  const moveAnim = useRef<AnimationPlaybackControls[]>([]);

  const point = (event: { clientX: number; clientY: number }) => {
    const box = root.current?.getBoundingClientRect();
    const k = box && box.width ? size.current.width / box.width : 1;
    return { x: (event.clientX - (box?.left ?? 0)) * k, y: (event.clientY - (box?.top ?? 0)) * k };
  };

  const follow = () => {
    if (!drag.current?.touch) return;
    const { x, y } = finger.current;
    const up = lift.get();
    lx.set(x + up * shift.get());
    ly.set(y + up * (Math.max(y - LIFT, TOP) - y));
  };
  useMotionValueEvent(lift, "change", follow);
  useMotionValueEvent(shift, "change", follow);

  const sideFor = (x: number, y: number) => (y - LIFT >= TOP ? 0 : x < size.current.width / 2 ? LIFT : -LIFT);

  const stopRise = () => {
    liftAnim.current?.stop();
    shiftAnim.current?.stop();
  };

  const rise = (x: number, y: number) => {
    finger.current = { x, y };
    aside.current = sideFor(x, y);
    stopRise();
    shift.jump(aside.current);
    lift.jump(reduced ? 1 : 0);
    if (!reduced) liftAnim.current = animate(lift, 1, { duration: T_EXIT, ease: EASE_EXIT });
    follow();
  };

  const moveFinger = (x: number, y: number) => {
    finger.current = { x, y };
    const side = sideFor(x, y);
    if (side !== aside.current) {
      aside.current = side;
      shiftAnim.current?.stop();
      if (reduced) shift.jump(side);
      else shiftAnim.current = animate(shift, side, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    }
    follow();
  };

  const openLens = (x: number, y: number) => {
    moveAnim.current.forEach(a => a.stop());
    moveAnim.current = [];
    lx.set(x);
    ly.set(y);
    radius.jump(drag.current?.touch ? TOUCH_RADIUS : RADIUS);
    if (drag.current?.touch) rise(x, y);
    lensAnim.current?.stop();
    lensAnim.current = reduced
      ? animate(s, 1, { duration: T_EXIT, ease: EASE_ENTER })
      : animate(s, 1, { type: "spring", stiffness: 460, damping: 30 });
  };

  const closeLens = (carry: boolean) => {
    stopRise();
    lensAnim.current?.stop();
    lensAnim.current = animate(s, 0, { duration: reduced ? T_EXIT : T_ENTER, ease: reduced ? EASE_EXIT : EASE_TRAVEL });
    if (carry && !reduced) {
      moveAnim.current = [lx, ly].map(v => animate(v, v.get(), { type: "spring", stiffness: 300, damping: 30, velocity: v.getVelocity() }));
    }
  };

  const closeLensRef = useRef(() => {});
  useLayoutEffect(() => {
    reducedRef.current = reduced;
    size.current = { width, height };
    closeLensRef.current = () => closeLens(false);
  });

  const clearIdle = () => window.clearTimeout(idleTimer.current);

  const hide = useCallback((instant = false) => {
    clearIdle();
    revealedRef.current = false;
    setRevealed(false);
    waveAnim.current?.stop();
    if (instant) {
      rr.set(0);
      fade.set(0);
    } else if (reducedRef.current) {
      waveAnim.current = animate(fade, 0, { duration: T_EXIT, ease: EASE_EXIT });
    } else {
      waveAnim.current = animate(rr, 0, { duration: T_TRAVEL * 1.6, ease: EASE_EXIT });
    }
  }, [fade, rr]);

  const arm = useCallback(() => {
    clearIdle();
    if (!revealedRef.current || idle <= 0) return;
    idleTimer.current = window.setTimeout(() => {
      if (!drag.current) hide();
    }, idle);
  }, [hide, idle]);

  const reveal = (x: number, y: number) => {
    const { width: w, height: h } = size.current;
    ox.set(x);
    oy.set(y);
    const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + FEATHER + 4;
    revealedRef.current = true;
    setRevealed(true);
    waveAnim.current?.stop();
    if (reduced) {
      rr.set(reach);
      waveAnim.current = animate(fade, 1, { duration: T_ENTER, ease: EASE_ENTER });
    } else {
      waveAnim.current = animate(rr, reach, { duration: T_TRAVEL * 2.4, ease: EASE_TRAVEL });
    }
    arm();
  };

  const toggle = (x: number, y: number) => (revealedRef.current ? hide() : reveal(x, y));

  const cover = useCallback(() => {
    drag.current = null;
    keyboard.current = false;
    lensAnim.current?.stop();
    liftAnim.current?.stop();
    shiftAnim.current?.stop();
    moveAnim.current.forEach(a => a.stop());
    s.set(0);
    hide(true);
  }, [hide, s]);

  useEffect(() => {
    const away = () => { if (document.hidden) cover(); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !(drag.current || revealedRef.current || keyboard.current)) return;
      drag.current = null;
      keyboard.current = false;
      closeLensRef.current();
      hide();
    };
    window.addEventListener("blur", cover);
    document.addEventListener("visibilitychange", away);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("blur", cover);
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("keydown", escape);
      clearIdle();
      lensAnim.current?.stop();
      liftAnim.current?.stop();
      shiftAnim.current?.stop();
      waveAnim.current?.stop();
      moveAnim.current.forEach(a => a.stop());
    };
  }, [cover, hide]);

  const owns = (event: PointerEvent) => {
    const d = drag.current;
    return !!d && d.id === event.pointerId && d.trusted === event.isTrusted;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return;
    if (drag.current?.trusted && !event.isTrusted) return;
    const { x, y } = point(event);
    if (event.isTrusted) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
    }
    keyboard.current = false;
    const now = Date.now();
    const last = tap.current;
    if (now - last.t < 420 && Math.hypot(x - last.x, y - last.y) < 36) {
      tap.current = { t: 0, x: 0, y: 0 };
      drag.current = null;
      closeLens(false);
      toggle(x, y);
      return;
    }
    tap.current = { t: now, x, y };
    drag.current = { id: event.pointerId, trusted: event.isTrusted, touch: event.pointerType === "touch" };
    clearIdle();
    openLens(x, y);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) {
      if (!owns(event)) return;
      const { x, y } = point(event);
      if (drag.current.touch) return moveFinger(x, y);
      lx.set(x);
      ly.set(y);
    } else if (revealedRef.current) arm();
  };

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!owns(event)) return;
    drag.current = null;
    closeLens(event.type === "pointerup");
    arm();
  };

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.isTrusted) return;
    const { x, y } = point(event);
    toggle(x, y);
  };

  const place = () => {
    const open = keyboard.current;
    keyboard.current = true;
    if (!open) {
      const { width: w, height: h } = size.current;
      openLens(w / 2, h / 2);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (dir) {
      event.preventDefault();
      const fresh = !keyboard.current;
      place();
      if (fresh) return;
      const { width: w, height: h } = size.current;
      const nx = Math.min(w, Math.max(0, lx.get() + dir[0] * STEP));
      const ny = Math.min(h, Math.max(0, ly.get() + dir[1] * STEP));
      moveAnim.current.forEach(a => a.stop());
      moveAnim.current = [animate(lx, nx, { duration: T_PRESS, ease: EASE_PRESS }), animate(ly, ny, { duration: T_PRESS, ease: EASE_PRESS })];
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const { width: w, height: h } = size.current;
      toggle(keyboard.current ? lx.get() : w / 2, keyboard.current ? ly.get() : h / 2);
    } else if (event.key === "Escape") {
      event.preventDefault();
    }
  };

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (keyboard.current) {
      keyboard.current = false;
      closeLens(false);
    }
    if (revealedRef.current) hide();
  };

  const cell = (i: number) => ({ left: PAD + (i % columns) * COL, top: Math.floor(i / columns) * ROW });
  const layer = "pointer-events-none absolute inset-0";
  const text = "absolute text-xl leading-7 font-medium tracking-[-0.2px] whitespace-nowrap text-dl-ink-primary";
  const phrase = (blur: boolean, style: MotionStyle, key: string) => (
    <motion.div aria-hidden key={key} className={layer} style={style}>
      <div className={blur ? "absolute inset-0 blur-[2.5px]" : "absolute inset-0"}>
        {words.map((word, i) => <span key={i} className={text} style={cell(i)}>{word}</span>)}
      </div>
    </motion.div>
  );
  const waveOpacity = reduced ? fade : 1;

  return (
    <motion.div
      ref={root}
      role="group"
      tabIndex={0}
      aria-label={revealed ? "Recovery phrase, shown" : "Recovery phrase, hidden"}
      data-phrase-lens=""
      className="dl-focus-ring-offset relative cursor-zoom-in touch-none font-sans select-none"
      style={{ width, height, ...vars }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onDoubleClick}
      onMouseDown={event => event.preventDefault()}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <motion.div aria-hidden className={layer} style={{ ...mask(waveBars), opacity: reduced ? invFade : 1 }}>
        {words.map((word, i) => {
          const { left, top } = cell(i);
          return (
            <span key={i} className="absolute h-[13px] rounded-[7px] bg-dl-hairline-strong"
              style={{ left, top: top + 8, width: Math.round((word.length * 9.4 + 6) * 10) / 10 }} />
          );
        })}
      </motion.div>
      {phrase(true, { ...mask(waveBlur), opacity: waveOpacity }, "wave-blur")}
      {phrase(false, { ...mask(waveSharp), opacity: waveOpacity }, "wave-sharp")}
      <motion.span aria-hidden className="pointer-events-none absolute top-0 left-0" style={{ x: lx, y: ly }}>
        <motion.span
          className="absolute rounded-full border border-dl-ink-primary/5 bg-dl-canvas shadow-[0_18px_34px_#0000002e]"
          style={{ width: discSize, height: discSize, x: "-50%", y: "-50%", scale: discScale, opacity: discOpacity }}
        />
      </motion.span>
      {phrase(true, mask(lensBlur), "lens-blur")}
      {phrase(false, mask(lensSharp), "lens-sharp")}
      <span className="sr-only" role="status">{revealed ? words.join(", ") : ""}</span>
    </motion.div>
  );
}
