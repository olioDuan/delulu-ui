"use client";

import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState,
  type KeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { bezier, EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
  BUTTON, Fall, OPEN_AT, PULL_DIR, RIBBON_WIDTH, STRIP_X, VIEW,
  breezeAt, extension, polylineLength, rightTailSway, tailPath, tiedChain, toPath, trimStart, wavePoints, type Pt,
} from "./ribbon-finish/chain";

export interface RibbonFinishProps {
  label?: string;
  doneLabel?: string;
  /** Called once, the moment the knot opens. */
  onFinish?: () => void;
  className?: string;
}

export interface RibbonFinishHandle {
  /** Ties the bow again: the fill draws back into the strip and the ribbon returns. */
  reset: () => void;
}

const AUTO_PULL = 0.5;
const KEY_STEP = 16;
const accelerate = bezier(EASE_EXIT);
const LIE = 0.06;
const STIR = 0.6;
const calmEase = bezier(EASE_PRESS);
const stirEase = bezier(EASE_TRAVEL);
const cubic = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;
const STRIP_LEFT = STRIP_X - RIBBON_WIDTH / 2 - BUTTON.x;
const STRIP_RIGHT = BUTTON.x + BUTTON.w - (STRIP_X + RIBBON_WIDTH / 2);
const CHECK_X = STRIP_X - BUTTON.x;

type Mode = "rest" | "drag" | "spring" | "auto" | "fall" | "collect" | "gone" | "reset";
const finished = (mode: Mode) => mode === "fall" || mode === "collect" || mode === "gone" || mode === "reset";
type Env = { from: number; to: number; at: number; dur: number; ease: (x: number) => number };
const still = (v: number): Env => ({ from: v, to: v, at: 0, dur: 0, ease: x => x });
const envAt = (v: Env, now: number) =>
  v.dur <= 0 ? v.to : v.from + (v.to - v.from) * v.ease(Math.min(1, Math.max(0, (now - v.at) / (v.dur * 1000))));
type Grab = { id: number; start: Pt; from: Pt; at: number; trusted: boolean; moved: boolean; still: boolean; samples: [number, Pt][] };

export const RibbonFinish = forwardRef<RibbonFinishHandle, RibbonFinishProps>(function RibbonFinish(
  { label = "Finish", doneLabel = "Finished", onFinish, className, ...rest },
  ref,
) {
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const band = useRef<SVGPathElement>(null);
  const grip = useRef<SVGPathElement>(null);
  const engine = useRef({
    mode: "rest" as Mode,
    pull: [0, 0] as Pt,
    velocity: [0, 0] as Pt,
    target: [0, 0] as Pt,
    shakeAt: -1,
    shook: false,
    auto: { at: 0, from: [0, 0] as Pt },
    fall: null as Fall | null,
    collect: null as { t: number; points: Pt[]; length: number } | null,
    grab: null as Grab | null,
    clock: 0,
    sway: still(0),
    swayTail: still(0),
    drawnSway: 0,
    drawnRight: 0,
    drawnTail: 0,
    inView: typeof IntersectionObserver === "undefined",
    pageShown: true,
    history: [] as { chain: Pt[]; at: number }[],
    raf: 0,
    last: 0,
    timers: [] as number[],
    detach: null as (() => void) | null,
  });
  const root = useRef<HTMLDivElement>(null);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const draw = useCallback((chain: Pt[], now: number) => {
    const e = engine.current;
    band.current?.setAttribute("d", toPath(chain));
    e.history.push({ chain, at: now });
    if (e.history.length > 2) e.history.shift();
  }, []);

  const pose = useCallback((now: number) => {
    const e = engine.current;
    let shake = 0, sway = 0;
    if (e.shakeAt >= 0) {
      const t = (now - e.shakeAt) / 1000;
      if (t > 0.7) e.shakeAt = -1;
      else {
        shake = 0.13 * Math.exp(-t / 0.16) * Math.sin((2 * Math.PI * t) / 0.2);
        sway = 0.12 * Math.exp(-t / 0.22) * Math.sin((2 * Math.PI * t) / 0.34 + 0.4);
      }
    }
    const calm = reducedRef.current;
    const s = calm ? 0 : envAt(e.sway, now);
    const st = calm ? 0 : envAt(e.swayTail, now);
    const wind = breezeAt(e.clock);
    const breeze = { loop: wind.loop * s, left: wind.tail * s, right: wind.tail * st };
    e.drawnSway = s;
    e.drawnTail = st;
    e.drawnRight = breeze.right;
    draw(tiedChain({ pull: e.pull, shake, sway, breeze }), now);
    grip.current?.setAttribute("d", tailPath(e.pull, breeze.right));
  }, [draw]);

  const calmDown = useCallback((now: number) => {
    const e = engine.current;
    e.sway = { from: envAt(e.sway, now), to: 0, at: now, dur: T_PRESS, ease: calmEase };
    e.swayTail = { from: envAt(e.swayTail, now), to: 0, at: now, dur: T_PRESS, ease: calmEase };
  }, []);

  const visible = useCallback(() => engine.current.inView && engine.current.pageShown, []);

  const swaying = useCallback(() => {
    const e = engine.current;
    if (reducedRef.current || finished(e.mode)) return false;
    return e.sway.to > 0 || e.swayTail.to > 0 || e.drawnSway > 0 || e.drawnTail > 0;
  }, []);

  const needsFrames = useCallback(() => {
    const { mode, shakeAt } = engine.current;
    return mode === "spring" || mode === "auto" || mode === "fall" || mode === "collect"
      || (shakeAt >= 0 && mode === "rest") || swaying();
  }, [swaying]);

  const fadeBand = useCallback((to: number, seconds: number, ease: readonly number[], delay = 0) => {
    const el = band.current;
    if (!el) return;
    const from = getComputedStyle(el).opacity;
    el.getAnimations?.().forEach(a => a.cancel());
    el.style.opacity = String(to);
    el.animate?.({ opacity: [from, String(to)] }, { duration: seconds * 1000, delay: delay * 1000, easing: cubic(ease), fill: "backwards" });
  }, []);

  const commit = useCallback(() => {
    const e = engine.current;
    if (finished(e.mode)) return;
    e.grab = null;
    e.detach?.();
    e.sway = still(0);
    e.swayTail = still(0);
    setDone(true);
    onFinishRef.current?.();
    if (reducedRef.current) {
      e.mode = "gone";
      e.fall = null;
      fadeBand(0, T_EXIT, EASE_EXIT);
      e.timers.push(window.setTimeout(() => band.current?.setAttribute("d", ""), T_EXIT * 1000));
      return;
    }
    const [before, current] = e.history.length > 1 ? e.history : [e.history[0], e.history[0]];
    e.fall = new Fall(current.chain, before.chain, (current.at - before.at) / 1000);
    e.mode = "fall";
    grip.current?.setAttribute("d", "");
  }, [fadeBand]);

  const vanish = useCallback(() => {
    const e = engine.current;
    e.fall = null;
    e.collect = null;
    e.mode = "gone";
    band.current?.setAttribute("d", "");
  }, []);

  const stir = useCallback((now: number) => {
    const e = engine.current;
    if (reducedRef.current || e.mode !== "rest" || e.pull[0] || e.pull[1]) return;
    e.sway = { from: envAt(e.sway, now), to: 1, at: now, dur: STIR, ease: stirEase };
    e.swayTail = { from: envAt(e.swayTail, now), to: 1, at: now, dur: STIR, ease: stirEase };
  }, []);

  const tick = useCallback((now: number) => {
    const e = engine.current;
    e.raf = 0;
    if (!visible()) return;
    const dt = Math.min(0.05, Math.max(0, (now - e.last) / 1000));
    e.last = now;
    e.clock += dt;
    if (e.mode === "spring") {
      let left = dt;
      let [x, y] = e.pull, [vx, vy] = e.velocity;
      const k = 520, c = 26;
      while (left > 1e-6) {
        const h = Math.min(1 / 240, left);
        left -= h;
        vx += (-k * (x - e.target[0]) - c * vx) * h;
        vy += (-k * (y - e.target[1]) - c * vy) * h;
        x += vx * h;
        y += vy * h;
      }
      e.pull = [x, y];
      e.velocity = [vx, vy];
      if (Math.hypot(x - e.target[0], y - e.target[1]) < 0.2 && Math.hypot(vx, vy) < 4) {
        e.pull = e.target;
        e.velocity = [0, 0];
        e.mode = "rest";
        stir(now);
      }
      pose(now);
    } else if (e.mode === "auto") {
      const s = Math.min(1, (now - e.auto.at) / (AUTO_PULL * 1000));
      const k = accelerate(s);
      const end: Pt = [PULL_DIR[0] * OPEN_AT, PULL_DIR[1] * OPEN_AT];
      const bow = Math.sin(Math.PI * s) * 6;
      e.pull = [e.auto.from[0] + (end[0] - e.auto.from[0]) * k - bow * PULL_DIR[1], e.auto.from[1] + (end[1] - e.auto.from[1]) * k + bow * PULL_DIR[0]];
      pose(now);
      if (s >= 1) commit();
    } else if (e.mode === "fall" && e.fall) {
      const going = e.fall.step(dt);
      draw(e.fall.p, now);
      if (!going) {
        const points = wavePoints(e.fall.count);
        draw(points, now);
        e.fall = null;
        e.mode = "collect";
        e.collect = { t: -LIE, points, length: polylineLength(points) };
      }
    } else if (e.mode === "collect" && e.collect) {
      const c = e.collect;
      c.t += dt;
      if (c.t >= T_TRAVEL) vanish();
      else if (c.t > 0) draw(trimStart(c.points, c.length * accelerate(c.t / T_TRAVEL)), now);
    } else if ((e.shakeAt >= 0 && e.mode === "rest") || ((e.mode === "rest" || e.mode === "drag") && swaying())) {
      pose(now);
    }
    if (needsFrames() && !e.raf) e.raf = requestAnimationFrame(tick);
  }, [commit, draw, needsFrames, pose, stir, swaying, vanish, visible]);

  const wake = useCallback(() => {
    const e = engine.current;
    if (e.raf || !visible()) return;
    e.last = performance.now();
    e.raf = requestAnimationFrame(tick);
  }, [tick, visible]);

  const play = useCallback(() => {
    const e = engine.current;
    if (finished(e.mode)) return;
    if (reducedRef.current) return commit();
    e.grab = null;
    e.detach?.();
    const now = performance.now();
    calmDown(now);
    e.mode = "auto";
    e.auto = { at: now, from: e.pull };
    wake();
  }, [calmDown, commit, wake]);

  const springTo = useCallback((target: Pt, velocity: Pt = [0, 0]) => {
    const e = engine.current;
    e.target = target;
    if (reducedRef.current) {
      e.pull = target;
      e.velocity = [0, 0];
      e.mode = "rest";
      pose(performance.now());
      return;
    }
    e.velocity = velocity;
    e.mode = "spring";
    wake();
  }, [pose, wake]);

  const release = useCallback((tap = false) => {
    const e = engine.current;
    const g = e.grab;
    if (!g) return;
    e.grab = null;
    e.detach?.();
    if (e.mode !== "drag") return;
    if (tap && !g.moved && g.still) return play();
    const now = performance.now();
    const recent = g.samples.filter(([t]) => now - t < 80);
    let v: Pt = [0, 0];
    if (recent.length > 1) {
      const [t0, p0] = recent[0];
      const [t1, p1] = recent[recent.length - 1];
      const s = Math.max(0.008, (t1 - t0) / 1000);
      v = [(p1[0] - p0[0]) / s, (p1[1] - p0[1]) / s];
    }
    springTo([0, 0], v);
  }, [play, springTo]);

  const toLocal = useCallback((x: number, y: number): Pt => {
    const m = svg.current?.getScreenCTM?.();
    if (!m) return [x, y];
    const p = new DOMPoint(x, y).matrixTransform(m.inverse());
    return [p.x, p.y];
  }, []);

  const onGrab = useCallback((event: ReactPointerEvent<SVGPathElement>) => {
    const e = engine.current;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (finished(e.mode)) return;
    event.preventDefault();
    const trusted = event.nativeEvent.isTrusted;
    if (trusted) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
    }
    e.detach?.();
    const now = performance.now();
    const resting = e.mode === "rest" && !e.pull[0] && !e.pull[1];
    const sway = rightTailSway(e.drawnRight);
    e.pull = [e.pull[0] + sway[0], e.pull[1] + sway[1]];
    e.drawnRight = 0;
    e.drawnTail = 0;
    calmDown(now);
    e.swayTail = still(0);
    e.grab = { id: event.pointerId, start: toLocal(event.clientX, event.clientY), from: e.pull, at: now, trusted, moved: false, still: resting, samples: [[now, e.pull]] };
    e.mode = "drag";
    e.shakeAt = -1;
    wake();
    const move = (ev: PointerEvent) => {
      const g = e.grab;
      if (!g || ev.pointerId !== g.id) return;
      if (ev.isTrusted && ev.buttons === 0) return release();
      if (e.mode !== "drag") return;
      const p = toLocal(ev.clientX, ev.clientY);
      const pull: Pt = [g.from[0] + p[0] - g.start[0], g.from[1] + p[1] - g.start[1]];
      if (Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) > 3) g.moved = true;
      const t = performance.now();
      g.samples.push([t, pull]);
      if (g.samples.length > 8) g.samples.shift();
      e.pull = pull;
      pose(t);
      if (extension(pull) >= OPEN_AT) {
        commit();
        wake();
      }
    };
    const up = (ev: PointerEvent) => {
      if (e.grab && ev.pointerId === e.grab.id) release(ev.type === "pointerup");
    };
    const blur = () => release();
    const key = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || !e.grab?.trusted) return;
      ev.preventDefault();
      release();
    };
    const lost = () => release();
    const target = event.currentTarget;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", blur);
    if (trusted) window.addEventListener("keydown", key);
    target.addEventListener("lostpointercapture", lost);
    e.detach = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", key);
      target.removeEventListener("lostpointercapture", lost);
      e.detach = null;
    };
  }, [calmDown, commit, pose, release, toLocal, wake]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>) => {
    const e = engine.current;
    if (finished(e.mode) || e.mode === "auto" || e.mode === "drag") return;
    const along = Math.max(0, e.target[0] * PULL_DIR[0] + e.target[1] * PULL_DIR[1]);
    let next = along;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = along + KEY_STEP;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = Math.max(0, along - KEY_STEP);
    else if (event.key === "Escape") {
      if (!along && !e.pull[0] && !e.pull[1]) return;
      next = 0;
    } else return;
    event.preventDefault();
    if (next >= OPEN_AT) return play();
    calmDown(performance.now());
    springTo([PULL_DIR[0] * next, PULL_DIR[1] * next]);
  }, [calmDown, play, springTo]);

  const reset = useCallback(() => {
    const e = engine.current;
    e.timers.forEach(clearTimeout);
    e.timers = [];
    e.grab = null;
    e.detach?.();
    if (e.mode === "rest") return;
    if (e.mode === "drag" || e.mode === "spring" || e.mode === "auto") return springTo([0, 0]);
    e.fall = null;
    e.collect = null;
    e.sway = still(0);
    e.swayTail = still(0);
    e.mode = "reset";
    e.pull = [0, 0];
    e.target = [0, 0];
    e.velocity = [0, 0];
    setDone(false);
    fadeBand(0, T_EXIT, EASE_EXIT);
    e.timers.push(window.setTimeout(() => {
      const now = performance.now();
      e.mode = "rest";
      pose(now);
      fadeBand(1, T_ENTER, EASE_ENTER);
      stir(now);
      wake();
    }, (reducedRef.current ? T_EXIT : T_TRAVEL) * 1000));
  }, [fadeBand, pose, springTo, stir, wake]);

  useImperativeHandle(ref, () => ({ reset }), [reset]);

  useEffect(() => {
    const e = engine.current;
    pose(performance.now());
    return () => {
      cancelAnimationFrame(e.raf);
      e.raf = 0;
      e.timers.forEach(clearTimeout);
      e.detach?.();
    };
  }, [pose]);

  useEffect(() => {
    const e = engine.current;
    const now = performance.now();
    if (reduced) {
      e.sway = still(0);
      e.swayTail = still(0);
      if (e.mode === "rest") pose(now);
      return;
    }
    stir(now);
    wake();
  }, [reduced, pose, stir, wake]);

  useEffect(() => {
    const e = engine.current;
    const settle = () => {
      cancelAnimationFrame(e.raf);
      e.raf = 0;
      e.shakeAt = -1;
      const now = performance.now();
      if (e.mode === "spring") {
        e.pull = e.target;
        e.velocity = [0, 0];
        e.mode = "rest";
        stir(now);
        pose(now);
      } else if (e.mode === "auto") {
        e.pull = [PULL_DIR[0] * OPEN_AT, PULL_DIR[1] * OPEN_AT];
        pose(now);
        commit();
      }
      if (e.mode === "fall" || e.mode === "collect") vanish();
    };
    const update = () => {
      if (!visible()) settle();
      else if (needsFrames()) wake();
    };
    const onVisibility = () => {
      e.pageShown = document.visibilityState !== "hidden";
      update();
    };
    document.addEventListener("visibilitychange", onVisibility);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined" && root.current) {
      io = new IntersectionObserver(entries => {
        e.inView = entries[entries.length - 1].isIntersecting;
        update();
      });
      io.observe(root.current);
    }
    onVisibility();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect();
    };
  }, [commit, needsFrames, pose, stir, vanish, visible, wake]);

  const onEnter = (event: ReactPointerEvent) => {
    const e = engine.current;
    if (event.pointerType !== "mouse" || reducedRef.current || e.shook || e.mode !== "rest") return;
    e.shook = true;
    e.shakeAt = performance.now();
    wake();
  };

  const fillClip = done || reduced ? "inset(0 0 0 0)" : `inset(0 ${STRIP_RIGHT}px 0 ${STRIP_LEFT}px)`;
  const fillTransition = reduced
    ? `opacity ${T_ENTER}s ${cubic(EASE_ENTER)}`
    : done
      ? `clip-path ${T_TRAVEL * 1.5}s ${cubic(EASE_TRAVEL)} 0.14s`
      : `clip-path ${T_TRAVEL}s ${cubic(EASE_TRAVEL)}`;

  return (
    <div
      {...rest}
      ref={root}
      data-state={done ? "finished" : "tied"}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: VIEW.w, height: VIEW.h }}
      onPointerEnter={onEnter}
      onPointerLeave={() => { engine.current.shook = false; }}
    >
      <button
        type="button"
        aria-label={done ? doneLabel : label}
        aria-disabled={done || undefined}
        onClick={() => { if (!done) play(); }}
        onKeyDown={onKeyDown}
        className={cn(
          "absolute rounded-full bg-dl-canvas font-sans text-[22px] font-semibold tracking-[-0.2px] text-dl-ink-primary",
          "outline-none focus-visible:[outline:1.5px_solid_var(--dl-ink-primary)] focus-visible:[outline-offset:3px]",
          done ? "cursor-default" : "cursor-pointer",
        )}
        style={{
          left: BUTTON.x - VIEW.x, top: BUTTON.y - VIEW.y, width: BUTTON.w, height: BUTTON.h,
          boxShadow: "0 10px 24px rgb(0 0 0 / 0.14)",
        }}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 flex w-[200px] items-center justify-center leading-none">{label}</span>
        <span
          aria-hidden
          data-fill=""
          className="absolute inset-0 rounded-full bg-dl-ink-primary text-dl-canvas"
          style={{ clipPath: fillClip, opacity: reduced && !done ? 0 : 1, transition: fillTransition }}
        >
          <span className="absolute inset-y-0 left-0 flex w-[200px] items-center justify-center leading-none">{doneLabel}</span>
          <svg className="absolute inset-0 overflow-visible" width={BUTTON.w} height={BUTTON.h} viewBox={`0 0 ${BUTTON.w} ${BUTTON.h}`}>
            <path
              d={`M${CHECK_X - 9.24} 36.44L${CHECK_X - 2.64} 43.04L${CHECK_X + 9.68} 28.96`}
              fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round"
              pathLength={1} strokeDasharray={1}
              style={{
                strokeDashoffset: done ? 0 : 1,
                opacity: reduced ? (done ? 1 : 0) : 1,
                transition: reduced
                  ? `opacity ${T_ENTER}s ${cubic(EASE_ENTER)}`
                  : done ? `stroke-dashoffset ${T_ENTER}s ${cubic(EASE_ENTER)} 0.36s` : `stroke-dashoffset ${T_EXIT}s ${cubic(EASE_EXIT)}`,
              }}
            />
          </svg>
        </span>
      </button>
      <svg
        ref={svg}
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-visible text-dl-ink-primary"
        width={VIEW.w}
        height={VIEW.h}
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      >
        <path ref={band} data-ribbon="" fill="none" stroke="currentColor" strokeWidth={RIBBON_WIDTH} strokeLinecap="butt" strokeLinejoin="bevel" />
        <path
          ref={grip}
          fill="none"
          stroke="transparent"
          strokeWidth={30}
          strokeLinecap="round"
          className={done ? undefined : "cursor-grab touch-none"}
          style={{ pointerEvents: done ? "none" : "stroke" }}
          onPointerDown={onGrab}
        />
      </svg>
      <span role="status" className="sr-only">{done ? doneLabel : ""}</span>
    </div>
  );
});
