"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro, travelEase,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const W = 372;
const H = 220;
const LINE = { x: 28, y: 156, w: 316 };
const PILL = { x: 62.6, y: 80, w: 246.8, h: 60 };
const SLOT = { x: PILL.x + 24, y: PILL.y + 10.24, w: 98.8, h: 39.52 };
const CHIP = { x: PILL.x + 136.8, y: PILL.y + 12 };

export const MIN_W = 1.3;
export const MAX_W = 4.4;
export const IDLE_MS = 1500;
const FOLD = T_TRAVEL * 1.6;
export const FOLD_MS = Math.round(FOLD * 1000 + T_MICRO * 1000 * 0.5);
const UNFOLD = T_TRAVEL;

export type Point = { x: number; y: number; w: number; t: number };
export type Phase = "empty" | "drawing" | "inked" | "folding" | "folded" | "clearing";

export function inkWidth(speed: number) {
  const k = Math.min(1, Math.max(0, (speed - 0.08) / 1.5));
  return MAX_W - (MAX_W - MIN_W) * Math.sqrt(k);
}

const f = (n: number) => Math.round(n * 10) / 10;

export function outline(points: readonly Point[]) {
  const n = points.length;
  if (!n) return "";
  if (n === 1) {
    const { x, y, w } = points[0];
    const r = w / 2;
    return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
  }
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  let nx = 0, ny = 1;
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) { nx = -dy / len; ny = dx / len; }
    const { x, y, w } = points[i];
    left.push([x + nx * w / 2, y + ny * w / 2]);
    right.push([x - nx * w / 2, y - ny * w / 2]);
  }
  const side = (pts: [number, number][]) => {
    let d = "";
    for (let i = 1; i < pts.length - 1; i++) {
      const [cx, cy] = pts[i];
      const [nx2, ny2] = pts[i + 1];
      d += `Q${f(cx)} ${f(cy)} ${f((cx + nx2) / 2)} ${f((cy + ny2) / 2)}`;
    }
    const [lx, ly] = pts[pts.length - 1];
    return d + `L${f(lx)} ${f(ly)}`;
  };
  const rEnd = f(points[n - 1].w / 2);
  const rStart = f(points[0].w / 2);
  const back = [...right].reverse();
  return `M${f(left[0][0])} ${f(left[0][1])}${side(left)}A${rEnd} ${rEnd} 0 0 0 ${f(back[0][0])} ${f(back[0][1])}` +
    `${side(back)}A${rStart} ${rStart} 0 0 0 ${f(left[0][0])} ${f(left[0][1])}Z`;
}

function foldFit(strokes: readonly Point[][]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const p of s) {
    x0 = Math.min(x0, p.x - p.w / 2); x1 = Math.max(x1, p.x + p.w / 2);
    y0 = Math.min(y0, p.y - p.w / 2); y1 = Math.max(y1, p.y + p.w / 2);
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, scale: 1 };
  const scale = Math.min(1, SLOT.w / Math.max(1, x1 - x0), SLOT.h / Math.max(1, y1 - y0));
  return {
    x: SLOT.x + SLOT.w / 2 - scale * (x0 + x1) / 2,
    y: SLOT.y + SLOT.h / 2 - scale * (y0 + y1) / 2,
    scale,
  };
}

const inset = (top: number, side: number, r: number) => `inset(${top}px ${side}px ${top}px ${side}px round ${r}px)`;
const CARD_CLIP = [inset(0, 0, 22), inset(1, 1, 21)];
const PILL_CLIP = [inset(PILL.y, PILL.x, 30), inset(PILL.y + 1, PILL.x + 1, 29)];

type Gesture = {
  id: number; trusted: boolean; stamp: number; base: number; speed: number;
  raw: { x: number; y: number };
  probe: { x: number; y: number; t: number };
};

export interface SignaturePadProps {
  /** The signer's name, printed under the line. */
  name?: string;
  /** Fires when the card folds, with the strokes in writing order. */
  onSign?: (strokes: Point[][]) => void;
  onClear?: () => void;
}

export function SignaturePad({ name = "Mena Ortiz", onSign, onClear }: SignaturePadProps) {
  const reduced = useReducedMotion();
  const [phase, setPhaseState] = useState<Phase>("empty");
  const phaseRef = useRef<Phase>("empty");
  const [, render] = useState(0);
  const strokes = useRef<Point[][]>([]);
  const [cut, setCut] = useState(Infinity);
  const [origin, setOriginState] = useState<{ x: number; key: number } | null>(null);
  const originRef = useRef(origin);
  const setOrigin = useCallback((next: typeof origin) => {
    originRef.current = next;
    setOriginState(next);
  }, []);
  const gesture = useRef<Gesture | null>(null);
  const idle = useRef<number | undefined>(undefined);
  const settle = useRef<number | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const rewindTo = useRef<{ to: number; then: Phase } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const pad = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const lastT = () => {
    const s = strokes.current;
    const last = s[s.length - 1];
    return last ? last[last.length - 1].t : 0;
  };

  const stopTimers = useCallback(() => {
    window.clearTimeout(idle.current);
    window.clearTimeout(settle.current);
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
  }, []);
  useEffect(() => stopTimers, [stopTimers]);

  const finishRewind = useCallback(() => {
    const job = rewindTo.current;
    if (!job) return;
    rewindTo.current = null;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    strokes.current = strokes.current.map(s => s.filter(p => p.t <= job.to)).filter(s => s.length);
    setCut(Infinity);
    if (!strokes.current.length) setOrigin(null);
    setPhase(strokes.current.length ? job.then : "empty");
  }, [setOrigin, setPhase]);

  const rewind = useCallback((to: number, then: Phase) => {
    stopTimers();
    const from = lastT();
    rewindTo.current = { to, then };
    if (reduced || from <= to) {
      setPhase("clearing");
      if (to > 0) setCut(to);
      settle.current = window.setTimeout(finishRewind, reduced && to === 0 ? T_EXIT * 1000 : 0);
      return;
    }
    setPhase("clearing");
    const duration = Math.min(1000, Math.max(380, (from - to) / 2.6));
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setCut(from - (from - to) * travelEase(p));
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else finishRewind();
    };
    frame.current = requestAnimationFrame(tick);
  }, [finishRewind, reduced, setPhase, stopTimers]);

  const fold = useCallback(() => {
    if (!strokes.current.length) return;
    setPhase("folding");
    settle.current = window.setTimeout(() => {
      setPhase("folded");
      onSign?.(strokes.current.map(s => s.slice()));
      if (restoreFocus.current) pill.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
    }, FOLD_MS);
    restoreFocus.current = !!pad.current && document.activeElement === pad.current;
  }, [onSign, setPhase]);

  const scheduleFold = useCallback(() => {
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(fold, IDLE_MS);
  }, [fold]);

  function local(e: { clientX: number; clientY: number }) {
    const el = root.current!;
    const rect = el.getBoundingClientRect();
    const kx = rect.width && el.offsetWidth ? rect.width / el.offsetWidth : 1;
    const ky = rect.height && el.offsetHeight ? rect.height / el.offsetHeight : 1;
    return {
      x: Math.min(W - 6, Math.max(6, (e.clientX - rect.left) / kx)),
      y: Math.min(H - 6, Math.max(6, (e.clientY - rect.top) / ky)),
    };
  }

  function penDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const current = gesture.current;
    if (current && (current.trusted || !e.isTrusted)) return;
    if (current) penUp(current.id);
    const p = phaseRef.current;
    if (p === "folded") return;
    window.clearTimeout(idle.current);
    if (p === "folding") {
      window.clearTimeout(settle.current);
      restoreFocus.current = false;
    }
    if (p === "clearing") finishRewind();
    if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
    const at = local(e);
    const base = lastT() + 1;
    gesture.current = { id: e.pointerId, trusted: e.isTrusted, stamp: e.timeStamp, base, speed: 0, raw: at, probe: { ...at, t: base } };
    strokes.current = [...strokes.current, [{ ...at, w: (MIN_W + MAX_W) / 2 + 0.4, t: base }]];
    if (!originRef.current) setOrigin({ x: Math.min(LINE.w, Math.max(0, at.x - LINE.x)), key: Date.now() });
    setPhase("drawing");
  }

  function penMove(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId || e.isTrusted !== g.trusted) return;
    const native = e.nativeEvent;
    const events = (e.isTrusted && native.getCoalescedEvents?.().length) ? native.getCoalescedEvents() : [native];
    const stroke = strokes.current[strokes.current.length - 1];
    let moved = false;
    for (const ev of events) {
      const raw = local(ev);
      const last = stroke[stroke.length - 1];
      const t = Math.max(last.t + 0.1, g.base + (ev.timeStamp - g.stamp));
      const step = Math.hypot(raw.x - g.raw.x, raw.y - g.raw.y);
      if (step < 0.8) continue;
      if (t - g.probe.t >= 8) {
        const v = Math.hypot(raw.x - g.probe.x, raw.y - g.probe.y) / (t - g.probe.t);
        g.speed = g.speed * 0.55 + v * 0.45;
        g.probe = { ...raw, t };
      }
      g.raw = raw;
      const w = last.w * 0.7 + inkWidth(g.speed) * 0.3;
      stroke.push({ x: last.x + (raw.x - last.x) * 0.85, y: last.y + (raw.y - last.y) * 0.85, w, t });
      moved = true;
    }
    if (moved) render(n => n + 1);
  }

  function penUp(id: number) {
    const g = gesture.current;
    if (!g || g.id !== id) return;
    gesture.current = null;
    const stroke = strokes.current[strokes.current.length - 1];
    const last = stroke[stroke.length - 1];
    if (Math.hypot(g.raw.x - last.x, g.raw.y - last.y) > 0.5) stroke.push({ ...g.raw, w: last.w, t: last.t + 1 });
    render(n => n + 1);
    setPhase("inked");
    scheduleFold();
  }

  function cancelStroke() {
    const g = gesture.current;
    if (!g) return false;
    gesture.current = null;
    if (g.trusted && pad.current?.hasPointerCapture?.(g.id)) pad.current.releasePointerCapture(g.id);
    rewind(g.base - 1, "inked");
    return true;
  }

  function clear() {
    if (!strokes.current.length || phaseRef.current === "folding" || phaseRef.current === "folded") return;
    gesture.current = null;
    rewind(0, "empty");
    onClear?.();
  }

  function unfold(e: { isTrusted: boolean }) {
    if (phaseRef.current !== "folded") return;
    setPhase("inked");
    if (e.isTrusted && document.activeElement === pill.current) pad.current?.focus({ preventScroll: true });
  }

  function reset() {
    stopTimers();
    rewindTo.current = null;
    gesture.current = null;
    strokes.current = [];
    setCut(Infinity);
    setOrigin(null);
    setPhase("empty");
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const p = phaseRef.current;
    if (e.key === "Escape") {
      if (cancelStroke()) return e.preventDefault();
      if (p === "folding") {
        e.preventDefault();
        stopTimers();
        setPhase("inked");
      } else if (p === "inked") window.clearTimeout(idle.current);
    } else if ((e.key === "Backspace" || e.key === "Delete") && (p === "inked" || p === "folding")) {
      e.preventDefault();
      const s = strokes.current;
      rewind(s[s.length - 1][0].t - 1, "inked");
    }
  }

  const folding = phase === "folding" || phase === "folded";
  const inked = strokes.current.length > 0 && phase !== "empty";
  const fit = folding ? foldFit(strokes.current) : { x: 0, y: 0, scale: 1 };
  const travel = (d: number) => ({ duration: reduced ? 0 : d, ease: EASE_TRAVEL });
  const fadingOut = reduced && phase === "clearing" && rewindTo.current?.to === 0;
  const contentShown = !folding;
  const chipDelay = reduced ? T_EXIT : FOLD * 0.55;
  const visible = strokes.current
    .map(s => (cut === Infinity ? s : s.filter(p => p.t <= cut)))
    .filter(s => s.length);

  return (
    <div ref={root} className="relative h-[220px] w-[372px] shrink-0 select-none font-sans font-medium"
      data-signature-pad={phase} onReset={reset}>
      <span role="status" className="sr-only">{phase === "folded" ? "Signed" : ""}</span>

      <div aria-hidden className="pointer-events-none absolute inset-0 [filter:drop-shadow(0_14px_15px_rgb(0_0_0/0.07))]">
        <AnimatePresence initial={false}>
          <motion.div key={reduced ? String(folding) : "surface"} className="absolute inset-0"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
            {[0, 1].map(layer => (
              <motion.div key={layer} initial={false}
                className={"absolute inset-0 " + (layer ? "bg-dl-canvas" : "bg-[rgb(var(--dl-shadow-ink)/0.06)]")}
                animate={{ clipPath: (folding ? PILL_CLIP : CARD_CLIP)[layer] }}
                transition={travel(folding ? FOLD : UNFOLD)} />
            ))}
          </motion.div>
        </AnimatePresence>
      </div>

      <motion.div aria-hidden initial={false} className="pointer-events-none absolute inset-0"
        animate={{ opacity: Number(contentShown) }}
        transition={contentShown ? { duration: T_ENTER, ease: EASE_ENTER, delay: reduced ? T_EXIT : UNFOLD * 0.5 } : { duration: T_EXIT, ease: EASE_EXIT }}>
        <motion.p initial={false} className="absolute left-7 top-[122px] whitespace-nowrap text-[22px] tracking-[-0.3px] text-dl-hairline-strong"
          animate={{ opacity: Number(phase === "empty") }}
          transition={phase === "empty" ? { duration: T_ENTER, ease: EASE_ENTER } : { duration: T_EXIT, ease: EASE_EXIT }}>
          Sign here
        </motion.p>
        <div className="absolute h-[1.5px] rounded-[1px] bg-dl-hairline-strong" style={{ left: LINE.x, top: LINE.y, width: LINE.w }} />
        <AnimatePresence>
          {origin && (
            <motion.div key={origin.key} className="absolute h-[1.5px] rounded-[1px] bg-dl-inverse"
              style={{ left: LINE.x, top: LINE.y, width: LINE.w }}
              initial={reduced
                ? { opacity: 0 }
                : { clipPath: `inset(0px ${LINE.w - origin.x}px 0px ${origin.x}px)`, opacity: 1 }}
              animate={{ clipPath: "inset(0px 0px 0px 0px)", opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              transition={{ duration: reduced ? T_ENTER : T_TRAVEL * 1.6, ease: EASE_ENTER }} />
          )}
        </AnimatePresence>
        <p className="absolute left-7 top-[174px] whitespace-nowrap text-sm text-dl-ink-primary">{name}</p>
      </motion.div>

      <div ref={pad} role="application" tabIndex={folding ? -1 : 0} data-pad=""
        aria-label={`Signature for ${name}. Draw with a pointer.`}
        aria-roledescription="signature pad"
        className={"dl-focus-ring absolute inset-0 touch-none rounded-[22px] outline-none " + (phase === "folded" ? "pointer-events-none" : "")}
        onPointerDown={penDown}
        onPointerMove={penMove}
        onPointerUp={e => { if (gesture.current?.trusted === e.isTrusted) penUp(e.pointerId); }}
        onPointerCancel={e => { if (gesture.current?.trusted === e.isTrusted) penUp(e.pointerId); }}
        onLostPointerCapture={e => { if (gesture.current?.trusted) penUp(e.pointerId); }}
        onKeyDown={onKey} />

      <motion.div key={reduced ? String(folding) : "ink"} aria-hidden data-ink=""
        className="pointer-events-none absolute inset-0 text-dl-ink-primary"
        style={{ originX: 0, originY: 0 }}
        initial={reduced ? { ...fit, opacity: 0 } : false}
        animate={{ ...fit, opacity: Number(!fadingOut) }}
        transition={{ ...travel(folding ? FOLD : UNFOLD), opacity: { duration: reduced ? T_EXIT : 0 } }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 overflow-visible">
          {visible.map((s, i) => (
            <path key={i} d={outline(s)} fill="currentColor"
              data-width={f(s.reduce((sum, p) => sum + p.w, 0) / s.length)} />
          ))}
        </svg>
      </motion.div>

      <button type="button" disabled={!inked || folding}
        className="dl-focus-ring absolute right-[18px] top-[168px] grid h-[29px] cursor-pointer place-items-center rounded-[8px] px-2.5 text-sm disabled:cursor-default"
        aria-hidden={folding || undefined}
        onClick={clear}>
        <motion.span initial={false} className="col-start-1 row-start-1 text-dl-hairline-strong"
          animate={{ opacity: contentShown ? Number(!inked) : 0 }}
          transition={{ duration: inked ? T_EXIT : T_ENTER }}>Clear</motion.span>
        <motion.span initial={false} aria-hidden className="col-start-1 row-start-1 text-dl-ink-secondary"
          animate={{ opacity: contentShown ? Number(inked) : 0 }}
          transition={{ duration: inked ? T_ENTER : T_EXIT, ease: EASE_ENTER }}>Clear</motion.span>
      </button>

      <motion.div aria-hidden initial={false}
        className="pointer-events-none absolute flex h-9 items-center gap-2 rounded-[18px] bg-dl-inverse pl-[11px] pr-[14px] text-[15px] text-dl-ink-inverse"
        style={{ left: CHIP.x, top: CHIP.y, originX: 0.15 }}
        animate={{ opacity: Number(folding), scale: folding || reduced ? 1 : 0.6 }}
        transition={folding
          ? { opacity: { duration: T_ENTER, delay: chipDelay }, scale: { duration: T_MICRO, ease: easeMicro, delay: chipDelay } }
          : { duration: T_EXIT, ease: EASE_EXIT }}>
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <motion.path d="M12.5 3.75L5.625 10.625L2.5 7.5" stroke="currentColor" strokeWidth="1.5625"
            strokeLinecap="round" strokeLinejoin="round" initial={false}
            animate={{ pathLength: folding || reduced ? 1 : 0 }}
            transition={folding ? { duration: T_ENTER, ease: EASE_ENTER, delay: chipDelay + (reduced ? 0 : T_PRESS) } : { duration: 0, delay: T_EXIT }} />
        </svg>
        Signed
      </motion.div>

      {phase === "folded" && (
        <button ref={pill} type="button" aria-label="Signed. Edit signature"
          className="dl-focus-ring absolute cursor-pointer rounded-[30px]"
          style={{ left: PILL.x, top: PILL.y, width: PILL.w, height: PILL.h }}
          onClick={unfold} />
      )}
    </div>
  );
}
