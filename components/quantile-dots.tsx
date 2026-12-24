"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface QuantileDotsProps {
  /** One latency per request, in `unit`. Each becomes a dot. */
  samples: readonly number[];
  /** Right end of the axis. Slower samples sit in the last column. */
  max?: number;
  /** Width of one column of dots. The line settles on column edges. */
  binWidth?: number;
  /** The promise: requests faster than this count. */
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  /** Fires once a drag or key press settles. */
  onValueCommit?: (value: number) => void;
  unit?: string;
  /** What the dots are, after "of 100". */
  noun?: string;
  className?: string;
}

const W = 340;
const H = 160;
const BASE_Y = 151;
const ROW = 11.6;
const DOT_R = 4.6;
const RING_R = 3.9;
const LINE_H = 158;
const PILL_W = 68;
const BOX_W = 345;
const MICRO_EASE = "linear(0, 0.05, 0.173, 0.335, 0.509, 0.674, 0.817, 0.933, 1.019, 1.076, 1.108, 1.12, 1.116, 1.103, 1.085, 1.064, 1.044, 1.026, 1.011, 1, 0.992, 0.988, 0.986, 0.986, 0.987, 0.989, 0.992, 0.994, 1)";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function binSamples(samples: readonly number[], max: number, binWidth: number) {
  const bins = Math.max(1, Math.round(max / binWidth));
  const counts = new Array<number>(bins).fill(0);
  for (const s of samples) counts[clamp(Math.floor(s / binWidth), 0, bins - 1)]++;
  return counts;
}

export function countMet(counts: readonly number[], value: number, binWidth: number) {
  return counts.reduce((sum, n, i) => ((i + 0.5) * binWidth < value ? sum + n : sum), 0);
}

function Digit({ digit, fast }: { digit: number; fast: boolean }) {
  return (
    <span className="relative inline-block overflow-hidden"
      style={{ height: 44, letterSpacing: 0, marginRight: "-1.6px", maskImage: "linear-gradient(transparent, #000 20%, #000 80%, transparent)" }}>
      <span className="invisible">0</span>
      <span className="absolute inset-x-0 top-0 flex flex-col items-center"
        style={{
          transform: `translateY(${-digit * 44}px)`,
          transition: `transform ${fast ? "var(--dl-motion-press-duration)" : "var(--dl-motion-travel-duration)"} var(--dl-motion-travel-ease)`,
        }}>
        {Array.from({ length: 10 }, (_, d) => <span key={d} style={{ height: 44 }}>{d}</span>)}
      </span>
    </span>
  );
}

function RollingNumber({ value, fast }: { value: number; fast: boolean }) {
  const chars = [...String(value)];
  return (
    <span className="inline-flex">
      {chars.map((char, i) => <Digit key={chars.length - i} digit={Number(char)} fast={fast} />)}
    </span>
  );
}

type Spring = { k: number; c: number };
const SETTLE: Spring = { k: 520, c: 38 };

class LineMotion {
  x: number;
  v = 0;
  tx: number;
  follow = false;
  private raf = 0;
  private last = 0;

  private paintAt: (x: number) => void;

  constructor(paintAt: (x: number) => void, x: number) {
    this.paintAt = paintAt;
    this.x = this.tx = x;
  }

  set(x: number) {
    this.stop();
    this.x = this.tx = x;
    this.v = 0;
    this.paintAt(x);
  }

  to(x: number, velocity: number, instant: boolean) {
    this.tx = x;
    this.v = velocity;
    if (instant || typeof requestAnimationFrame === "undefined") return this.set(x);
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const n = Math.max(1, Math.ceil(dt / (1 / 240)));
      for (let i = 0; i < n; i++) {
        this.v += (-SETTLE.k * (this.x - this.tx) - SETTLE.c * this.v) * (dt / n);
        this.x += this.v * (dt / n);
      }
      const done = Math.abs(this.x - this.tx) < 0.15 && Math.abs(this.v) < 3;
      if (done) {
        this.x = this.tx;
        this.v = 0;
      }
      this.paintAt(this.x);
      this.raf = done ? 0 : requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

export function QuantileDots({
  samples,
  max = 400,
  binWidth = 20,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  unit = "ms",
  noun = "requests",
  className,
}: QuantileDotsProps) {
  const reduced = useReducedMotion();
  const labelId = useId();
  const counts = useMemo(() => binSamples(samples, max, binWidth), [samples, max, binWidth]);
  const bins = counts.length;
  const pitch = W / bins;
  const x0 = pitch / 2 - 2.5;
  const tallest = Math.max(...counts, 1);
  const row = Math.min(ROW, (BASE_Y - DOT_R) / Math.max(tallest - 1, 1));
  const xOf = (v: number) => x0 + (v / binWidth - 0.5) * pitch;
  const valueAt = (x: number) => clamp(((x - x0) / pitch + 0.5) * binWidth, 0, max);
  const snap = (v: number) => clamp(Math.round(v / binWidth) * binWidth, 0, max);

  const [inner, setInner] = useState(() => defaultValue ?? max * 0.75);
  const current = value ?? inner;
  const [dragging, setDragging] = useState(false);
  const met = countMet(counts, current, binWidth);

  const plot = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const dotsRef = useRef<SVGGElement>(null);
  const live = useRef({ current, controlled: value !== undefined, onValueChange });
  useIsoLayoutEffect(() => {
    live.current = { current, controlled: value !== undefined, onValueChange };
  });

  const [firstX] = useState(() => xOf(current));
  const pillShift = (x: number) => clamp(x, PILL_W / 2, BOX_W - PILL_W / 2) - x;
  const motionRef = useRef<LineMotion | null>(null);
  if (motionRef.current === null) {
    motionRef.current = new LineMotion(x => {
      if (line.current) line.current.style.transform = `translateX(${x}px)`;
      if (pill.current) pill.current.style.translate = `${pillShift(x)}px 0`;
    }, firstX);
  }

  function setValue(next: number) {
    if (next === live.current.current) return;
    live.current.current = next;
    if (!live.current.controlled) setInner(next);
    live.current.onValueChange?.(next);
  }

  useIsoLayoutEffect(() => {
    const motion = motionRef.current!;
    const at = xOf(current);
    if (drag.current || motion.tx === at) return;
    motion.to(at, 0, reduced);
  });
  useEffect(() => () => motionRef.current?.stop(), []);

  const drag = useRef<{
    pointerId: number; grab: number; origin: number;
    samples: { t: number; x: number }[]; release: () => void;
  } | null>(null);
  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent) => void } | null>(null);
  const focusOrigin = useRef<number | null>(null);

  function localX(clientX: number) {
    const el = plot.current!;
    const rect = el.getBoundingClientRect();
    const scale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
    return (clientX - rect.left) / (scale || 1);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const motion = motionRef.current!;
    const x = localX(event.clientX);
    const onHandle = !!(event.target as Element).closest("[data-quantile-handle]");
    const grab = onHandle ? x - motion.x : 0;
    const el = event.currentTarget;
    const doc = el.ownerDocument;
    const ours = (e: PointerEvent) => e.isTrusted || el.contains(e.target as Node);
    const move = (e: PointerEvent) => { if (ours(e)) handlers.current?.move(e); };
    const end = (e: PointerEvent) => { if (ours(e)) handlers.current?.end(e); };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", end);
    doc.addEventListener("pointercancel", end);
    const pointerId = event.pointerId;
    drag.current = {
      pointerId, grab, origin: live.current.current, samples: [],
      release() {
        doc.removeEventListener("pointermove", move);
        doc.removeEventListener("pointerup", end);
        doc.removeEventListener("pointercancel", end);
        try {
          if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
        } catch {
        }
      },
    };
    if (event.isTrusted) {
      try {
        el.setPointerCapture(pointerId);
      } catch {
      }
    }
    setDragging(true);
    follow(x - grab, event.timeStamp);
  }

  function follow(x: number, t: number) {
    const d = drag.current!;
    const motion = motionRef.current!;
    const at = clamp(x, xOf(0), xOf(max));
    motion.set(at);
    setValue(Math.round(valueAt(at)));
    d.samples.push({ t, x: at });
    if (d.samples.length > 6) d.samples.shift();
  }

  function onPointerMove(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    follow(localX(event.clientX) - d.grab, event.timeStamp);
  }

  function land(cancel: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.release();
    setDragging(false);
    const motion = motionRef.current!;
    const next = cancel ? d.origin : snap(live.current.current);
    setValue(next);
    const recent = d.samples.filter(s => d.samples[d.samples.length - 1].t - s.t < 80);
    const dt = recent.length > 1 ? (recent[recent.length - 1].t - recent[0].t) / 1000 : 0;
    const v = !cancel && dt > 0 ? clamp((recent[recent.length - 1].x - recent[0].x) / dt, -2000, 2000) : 0;
    motion.to(xOf(next), v, reduced);
    onValueCommit?.(next);
  }

  function endDrag(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    land(false);
  }

  useIsoLayoutEffect(() => {
    handlers.current = { move: onPointerMove, end: endDrag };
  });
  useEffect(() => () => drag.current?.release(), []);

  useEffect(() => {
    if (!dragging) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted) land(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape") {
      if (drag.current) return land(true);
      if (focusOrigin.current !== null && focusOrigin.current !== current) {
        event.preventDefault();
        setValue(focusOrigin.current);
        onValueCommit?.(focusOrigin.current);
      }
      return;
    }
    const big = binWidth * 5;
    const base = snap(current);
    const moves: Record<string, number> = {
      ArrowRight: base + (event.shiftKey ? big : binWidth),
      ArrowUp: base + (event.shiftKey ? big : binWidth),
      ArrowLeft: base - (event.shiftKey ? big : binWidth),
      ArrowDown: base - (event.shiftKey ? big : binWidth),
      PageUp: base + big,
      PageDown: base - big,
      Home: 0,
      End: max,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = clamp(moves[event.key], 0, max);
    if (next === current) return;
    setValue(next);
    onValueCommit?.(next);
  }

  useIsoLayoutEffect(() => {
    const group = dotsRef.current;
    if (!group || typeof IntersectionObserver === "undefined" || typeof matchMedia === "undefined") return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    group.style.opacity = "0";
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      group.style.opacity = "";
      if (still) {
        group.animate({ opacity: [0, 1] }, { duration: 240, easing: "ease-out" });
        return;
      }
      for (const dot of group.querySelectorAll<SVGGElement>("[data-dot]")) {
        const col = Number(dot.dataset.col);
        const r = Number(dot.dataset.row);
        const cy = Number(dot.firstElementChild?.getAttribute("cy") ?? BASE_Y);
        dot.animate(
          [
            { transform: `translateY(${-cy - 24}px)`, opacity: 0 },
            { opacity: 1, offset: 0.25 },
            { transform: "translateY(0)", opacity: 1 },
          ],
          { duration: 460, delay: col * 32 + r * 22, easing: "cubic-bezier(0.55, 0, 0.35, 1)", fill: "backwards" },
        );
      }
    }, { threshold: 0.35 });
    observer.observe(group.ownerSVGElement ?? group);
    return () => {
      observer.disconnect();
      group.style.opacity = "";
    };
  }, []);

  const settled = useRef(current);
  useEffect(() => {
    if (dragging || settled.current === current) return;
    settled.current = current;
    pill.current?.firstElementChild?.animate?.(
      reduced ? { opacity: [0.6, 1] } : { transform: ["scale(1.06)", "scale(1)"] },
      { duration: reduced ? 170 : 440, easing: reduced ? "ease-out" : MICRO_EASE },
    );
  }, [current, dragging, reduced]);

  const total = samples.length;
  const shown = Math.round(current);
  const ringStroke = dragging ? "var(--dl-status-danger)" : "var(--dl-ink-faint)";

  return (
    <div role="group" aria-labelledby={labelId}
      className={cn("relative h-[256px] w-[345px] font-sans select-none", className)}>
      <p id={labelId} className="flex items-baseline gap-2 whitespace-nowrap">
        <span className="sr-only">{`${met} of ${total} ${noun} under ${shown} ${unit}`}</span>
        <span aria-hidden="true" className="text-[40px] leading-[44px] font-semibold tracking-[-1.6px] text-dl-ink-primary tabular-nums">
          <RollingNumber value={met} fast={dragging} />
        </span>
        <span aria-hidden="true" className="text-[15px] leading-[18px] text-dl-ink-muted">{`of ${total} ${noun}`}</span>
      </p>

      <div ref={plot} onPointerDown={onPointerDown}
        className={cn("absolute top-[78px] left-0 touch-pan-y", dragging ? "cursor-grabbing" : "cursor-pointer")}
        style={{ width: W, height: H }}>
        <svg aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} overflow="visible" className="block">
          <g ref={dotsRef}>
            {counts.map((n, col) => {
              const cx = x0 + col * pitch;
              const hit = (col + 0.5) * binWidth < current;
              return Array.from({ length: n }, (_, r) => {
                const delay = `${r * 14}ms`;
                return (
                  <g key={`${col}-${r}`} data-dot="" data-col={col} data-row={r} data-met={hit || undefined}>
                    <circle cx={cx} cy={BASE_Y - r * row} r={DOT_R} fill="var(--dl-ink-primary)"
                      style={{
                        opacity: hit ? 1 : 0,
                        transform: hit || reduced ? "scale(1)" : "scale(0.7)",
                        transformBox: "fill-box",
                        transformOrigin: "center",
                        transition: `opacity var(--dl-motion-press-duration) ${delay}, transform var(--dl-motion-press-duration) ${delay}`,
                      }} />
                    <circle cx={cx} cy={BASE_Y - r * row} r={RING_R} fill="none" strokeWidth={1.4}
                      style={{
                        stroke: ringStroke,
                        opacity: hit ? 0 : 1,
                        transform: hit && !reduced ? "scale(0.7)" : "scale(1)",
                        transformBox: "fill-box",
                        transformOrigin: "center",
                        transition: `opacity var(--dl-motion-press-duration) ${delay}, transform var(--dl-motion-press-duration) ${delay}, stroke ${dragging ? "var(--dl-motion-press)" : "400ms var(--dl-motion-exit-ease)"}`,
                      }} />
                  </g>
                );
              });
            })}
          </g>
        </svg>

        <div ref={line} className="pointer-events-none absolute top-0 left-0 w-0" style={{ height: LINE_H, transform: `translateX(${firstX}px)` }}>
          <span aria-hidden="true" className="absolute inset-y-0 -left-px w-0.5 bg-dl-ink-primary" />
          <span data-quantile-handle="" aria-hidden="true"
            className={cn("pointer-events-auto absolute inset-y-0 -left-3 w-6", dragging ? "cursor-grabbing" : "cursor-grab")} />
          <span ref={pill} className="absolute -top-6 left-0" style={{ translate: `${pillShift(firstX)}px 0` }}>
            <button
              type="button"
              role="slider"
              data-quantile-handle=""
              aria-label="Promise"
              aria-describedby={labelId}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={shown}
              aria-valuetext={`${shown} ${unit}, ${met} of ${total} ${noun}`}
              aria-orientation="horizontal"
              data-dragging={dragging || undefined}
              onKeyDown={onKeyDown}
              onFocus={() => { focusOrigin.current = current; }}
              onBlur={() => { focusOrigin.current = null; }}
              className={cn(
                "dl-focus-ring-offset pointer-events-auto absolute top-0 flex h-7 touch-none items-center justify-center rounded-[14px] bg-dl-inverse outline-none",
                "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press",
                dragging ? "cursor-grabbing motion-safe:scale-[1.06]" : "cursor-grab",
              )}
              style={{ width: PILL_W, left: -PILL_W / 2 }}
            >
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[14px]"
                style={{
                  boxShadow: "0 8px 9px 0 rgb(0 0 0 / 0.26)",
                  opacity: dragging ? 1 : 0,
                  transition: dragging ? "opacity var(--dl-motion-enter)" : "opacity var(--dl-motion-exit)",
                }} />
              <span className="relative text-[13px] leading-4 font-semibold whitespace-nowrap text-dl-ink-inverse tabular-nums">
                {`${shown} ${unit}`}
              </span>
            </button>
          </span>
        </div>
      </div>

      <span aria-hidden="true" className="absolute top-[241px] left-0 text-[12px] leading-[15px] text-dl-ink-faint tabular-nums">0</span>
      <span aria-hidden="true" className="absolute top-[241px] right-0 text-[12px] leading-[15px] text-dl-ink-faint tabular-nums">
        {`${max} ${unit}`}
      </span>
    </div>
  );
}
