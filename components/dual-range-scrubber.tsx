"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type ScrubberThumb = "min" | "max";
export type ScrubberValue = readonly [number, number];

export interface DualRangeScrubberProps {
  /** Visible title above the chart. It also names both thumbs. */
  label?: ReactNode;
  min?: number;
  max?: number;
  step?: number;
  /** Smallest allowed gap between the two thumbs. Defaults to `step`. */
  minDistance?: number;
  value?: ScrubberValue;
  defaultValue?: ScrubberValue;
  onValueChange?: (value: [number, number]) => void;
  /** Fires once a drag, track press or key press settles. */
  onValueCommit?: (value: [number, number]) => void;
  /** Distribution bars drawn above the track, evenly spread from `min` to `max`. */
  histogram?: readonly number[];
  formatValue?: (value: number) => string;
  /** Reads what was typed into an amount. Defaults to the number in it, whatever is around. */
  parseValue?: (text: string) => number;
  disabled?: boolean;
  className?: string;
}

const TRACK = 28;
const THUMB = 20;
const BAR_AREA = 78;
const BAR_MAX = 74;
const BAR_MIN = 4;
const LABEL_GAP = 12;

const readNumber = (text: string) => {
  const digits = text.replace(/[^\d.-]/g, "");
  return digits ? Number(digits) : NaN;
};

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function snap(n: number, min: number, step: number) {
  const snapped = Math.round((n - min) / step) * step + min;
  return Number(snapped.toFixed(10));
}

function edgeShift(center: number, width: number, track: number) {
  if (!width || !track) return 0;
  const spill = TRACK / 2;
  if (center - width / 2 < -spill) return width / 2 - center - spill;
  if (center + width / 2 > track + spill) return track + spill - width / 2 - center;
  return 0;
}

export function DualRangeScrubber({
  label,
  min = 0,
  max = 100,
  step = 1,
  minDistance,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  histogram,
  formatValue = String,
  parseValue = readNumber,
  disabled = false,
  className,
}: DualRangeScrubberProps) {
  const reduced = useReducedMotion();
  const labelId = useId();
  const gap = minDistance ?? step;
  const span = Math.max(max - min, Number.EPSILON);
  const [inner, setInner] = useState<[number, number]>(() => [
    defaultValue?.[0] ?? min,
    defaultValue?.[1] ?? max,
  ]);
  const current: ScrubberValue = value ?? inner;
  const latest = useRef<ScrubberValue>(current);
  useIsoLayoutEffect(() => {
    latest.current = current;
  });

  const [dragging, setDragging] = useState<ScrubberThumb | null>(null);
  const drag = useRef<{ thumb: ScrubberThumb; pointerId: number; grab: number; tap?: number } | null>(null);
  const chart = useRef<HTMLDivElement>(null);
  const thumbs = useRef<Record<ScrubberThumb, HTMLButtonElement | null>>({ min: null, max: null });
  const [typing, setTyping] = useState<{ thumb: ScrubberThumb; text: string } | null>(null);
  const typed = useRef(false);
  const labels = useRef<Record<"min" | "max" | "both", HTMLSpanElement | null>>({ min: null, max: null, both: null });
  const [box, setBox] = useState({ track: 336, min: 34, max: 34, both: 76 });

  const [lo, hi] = current;
  const loPct = ((lo - min) / span) * 100;
  const hiPct = ((hi - min) / span) * 100;

  useIsoLayoutEffect(() => {
    const measure = () => {
      const next = {
        track: chart.current?.clientWidth ?? 0,
        min: labels.current.min?.offsetWidth ?? 0,
        max: labels.current.max?.offsetWidth ?? 0,
        both: labels.current.both?.offsetWidth ?? 0,
      };
      if (!next.track) return;
      setBox(prev => (prev.track === next.track && prev.min === next.min && prev.max === next.max &&
        prev.both === next.both ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined" || !chart.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(chart.current);
    return () => observer.disconnect();
  });

  const commit = useCallback((next: [number, number]) => {
    const [a, b] = latest.current;
    if (next[0] === a && next[1] === b) return false;
    latest.current = next;
    if (value === undefined) setInner(next);
    onValueChange?.(next);
    return true;
  }, [onValueChange, value]);

  const setThumb = useCallback((thumb: ScrubberThumb, raw: number) => {
    const [a, b] = latest.current;
    const v = snap(raw, min, step);
    const next: [number, number] = thumb === "min"
      ? [clamp(v, min, b - gap), b]
      : [a, clamp(v, a + gap, max)];
    return commit(next);
  }, [commit, gap, max, min, step]);

  const valueAt = (clientX: number) => {
    const rect = chart.current!.getBoundingClientRect();
    return min + clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1) * span;
  };

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || drag.current) return;
    const at = valueAt(event.clientX);
    const [a, b] = latest.current;
    const onThumb = (event.target as Element).closest<HTMLElement>("[data-scrubber-thumb]")?.dataset.scrubberThumb as ScrubberThumb | undefined;
    const thumb: ScrubberThumb = onThumb ??
      (Math.abs(at - a) < Math.abs(at - b) || (Math.abs(at - a) === Math.abs(at - b) && at < a) ? "min" : "max");
    const touch = event.pointerType === "touch";
    const grab = onThumb ? at - (thumb === "min" ? a : b) : 0;
    drag.current = { thumb, pointerId: event.pointerId, grab, tap: !onThumb && touch ? at : undefined };
    try {
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
    }
    if (!onThumb && !touch) setThumb(thumb, at);
    if (event.isTrusted && drag.current.tap === undefined) thumbs.current[thumb]?.focus({ preventScroll: true });
    if (!touch) event.preventDefault();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    d.tap = undefined;
    if (dragging !== d.thumb) setDragging(d.thumb);
    setThumb(d.thumb, valueAt(event.clientX) - d.grab);
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(null);
    if (d.tap !== undefined && event.type === "pointerup") setThumb(d.thumb, d.tap);
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
    }
    onValueCommit?.([...latest.current]);
  }

  function onKeyDown(thumb: ScrubberThumb, event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const big = step * 10;
    const at = thumb === "min" ? latest.current[0] : latest.current[1];
    const moves: Record<string, number> = {
      ArrowLeft: at - (event.shiftKey ? big : step),
      ArrowDown: at - (event.shiftKey ? big : step),
      ArrowRight: at + (event.shiftKey ? big : step),
      ArrowUp: at + (event.shiftKey ? big : step),
      PageDown: at - big,
      PageUp: at + big,
      Home: min,
      End: max,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    if (setThumb(thumb, moves[event.key])) onValueCommit?.([...latest.current]);
  }

  function enterTyped() {
    if (!typing) return;
    setTyping(null);
    typed.current = false;
    const next = parseValue(typing.text);
    if (Number.isFinite(next) && setThumb(typing.thumb, next)) onValueCommit?.([...latest.current]);
  }
  useEffect(() => {
    if (!typing || typed.current) return;
    const lapse = window.setTimeout(() => setTyping(null), 2400);
    return () => window.clearTimeout(lapse);
  }, [typing]);

  const amount = (thumb: ScrubberThumb, usable: boolean) => {
    const at = thumb === "min" ? lo : hi;
    const name = thumb === "min" ? "Minimum" : "Maximum";
    const look = "rounded-[8px] whitespace-nowrap tabular-nums";
    if (usable && typing?.thumb === thumb) {
      return (
        <span className={cn("relative inline-grid", look)}>
          <span aria-hidden="true" className="invisible whitespace-pre">{typing.text || "0"}</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={name}
            value={typing.text}
            ref={node => {
              if (!node || !typed.current || document.activeElement === node) return;
              node.focus({ preventScroll: true });
              node.select();
            }}
            onChange={event => setTyping({ thumb, text: event.target.value })}
            onBlur={enterTyped}
            onKeyDown={event => {
              if (event.key === "Enter") {
                enterTyped();
                if (event.nativeEvent.isTrusted) thumbs.current[thumb]?.focus({ preventScroll: true });
              } else if (event.key === "Escape") {
                event.preventDefault();
                setTyping(null);
                typed.current = false;
                if (event.nativeEvent.isTrusted) thumbs.current[thumb]?.focus({ preventScroll: true });
              }
            }}
            className="absolute inset-0 size-full min-w-0 border-0 bg-transparent p-0 text-center underline decoration-dl-ink-muted decoration-1 underline-offset-4 outline-none [font:inherit]"
          />
        </span>
      );
    }
    return (
      <button
        type="button"
        tabIndex={usable ? 0 : -1}
        disabled={disabled}
        aria-label={`Type the ${name.toLowerCase()}, ${formatValue(at)}`}
        onClick={event => {
          typed.current = event.nativeEvent.isTrusted;
          setTyping({ thumb, text: String(at) });
        }}
        className={cn("dl-focus-ring relative cursor-text outline-none after:absolute after:-inset-x-2 after:-inset-y-1.5 after:content-['']", look,
          usable ? "pointer-events-auto" : "pointer-events-none")}
      >
        {formatValue(at)}
      </button>
    );
  };

  const glide = dragging || reduced ? "none" : undefined;
  const labelFade = dragging ? "opacity var(--dl-motion-enter)" : reduced ? "opacity var(--dl-motion-press)" : undefined;
  const move = (pct: number): CSSProperties => ({ transform: `translateX(${pct}cqw)`, transition: glide });

  const loX = (loPct / 100) * box.track;
  const hiX = (hiPct / 100) * box.track;
  const merged = hiX - loX < (box.min + box.max) / 2 + LABEL_GAP;
  const midPct = (loPct + hiPct) / 2;
  const labelShift = (center: number, width: number) =>
    `translateX(calc(-50% + ${edgeShift(center, width, box.track)}px))`;

  const bars = histogram ?? [];
  const tallest = Math.max(...bars, 0) || 1;
  const area = bars.length ? BAR_AREA : 0;
  const fade = reduced ? "opacity var(--dl-motion-press)" : undefined;

  return (
    <div
      role="group"
      aria-labelledby={label ? labelId : undefined}
      data-disabled={disabled || undefined}
      className={cn("flex w-[336px] max-w-full flex-col gap-[18px] font-sans select-none",
        disabled && "pointer-events-none opacity-50", className)}
    >
      {label && <p id={labelId} className="text-dl-body-medium text-dl-ink-primary">{label}</p>}
      <div
        ref={chart}
        className="relative touch-pan-y"
        style={{ height: area + TRACK + 30, marginInline: TRACK / 2, containerType: "inline-size" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {bars.length > 0 && (
          <div aria-hidden="true" className="absolute inset-x-0 top-0 grid items-end gap-x-1"
            style={{ height: BAR_AREA, gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
            {bars.map((v, i) => {
              const center = ((i + 0.5) / bars.length) * 100;
              const inRange = center >= loPct && center <= hiPct;
              return (
                <span key={i} data-in-range={inRange || undefined}
                  className="relative block rounded-[2px] bg-dl-hairline-strong"
                  style={{ height: Math.max(BAR_MIN, (v / tallest) * BAR_MAX) }}>
                  <span className="absolute inset-0 rounded-[2px] bg-dl-ink-primary transition-opacity duration-dl-press ease-dl-press"
                    style={{ opacity: inRange ? 1 : 0, transition: fade }} />
                </span>
              );
            })}
          </div>
        )}

        <div aria-hidden="true" className="absolute inset-x-0" style={{ top: area, height: TRACK }} />
        <div aria-hidden="true" className="pointer-events-none absolute rounded-full bg-dl-hairline-strong"
          style={{ top: area, height: TRACK, insetInline: -TRACK / 2 }} />
        <div aria-hidden="true" className="pointer-events-none absolute bg-dl-ink-primary"
          style={{
            top: area, height: TRACK, insetInline: -TRACK / 2,
            clipPath: `inset(0 ${100 - hiPct}cqw 0 ${loPct}cqw round ${TRACK / 2}px)`,
            transition: glide ?? "clip-path var(--dl-motion-travel)",
          }} />

        {(["min", "max"] as const).map(thumb => {
          const at = thumb === "min" ? lo : hi;
          const pct = thumb === "min" ? loPct : hiPct;
          return (
            <div key={thumb} className="pointer-events-none absolute left-0 w-0 transition-transform motion-reduce:transition-none duration-dl-travel ease-dl-travel"
              style={{ top: area + (TRACK - THUMB) / 2, height: THUMB, ...move(pct) }}>
              <button
                ref={el => { thumbs.current[thumb] = el; }}
                type="button"
                role="slider"
                data-scrubber-thumb={thumb}
                aria-label={thumb === "min" ? "Minimum" : "Maximum"}
                aria-describedby={label ? labelId : undefined}
                aria-valuemin={thumb === "min" ? min : lo + gap}
                aria-valuemax={thumb === "min" ? hi - gap : max}
                aria-valuenow={at}
                aria-valuetext={formatValue(at)}
                aria-orientation="horizontal"
                disabled={disabled}
                onKeyDown={event => onKeyDown(thumb, event)}
                className={cn(
                  "pointer-events-auto absolute top-0 rounded-full bg-dl-canvas shadow-[0_0_0_2px_var(--dl-ink-primary)] outline-none",
                  "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[6px] focus-visible:outline-dl-ink-primary",
                  "touch-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press",
                  "after:absolute after:-inset-[11px] after:content-['']",
                  dragging === thumb ? "cursor-grabbing motion-safe:scale-[0.86]" : "cursor-grab",
                )}
                style={{ left: -THUMB / 2, width: THUMB, height: THUMB, zIndex: dragging ? (dragging === thumb ? 2 : 1) : (thumb === "min") === loPct > 50 ? 2 : 1 }}
              />
            </div>
          );
        })}

        <div className="pointer-events-none absolute inset-x-0 h-5" style={{ top: area + TRACK + 10 }}
          onPointerDown={event => event.stopPropagation()}>
          {(["min", "max"] as const).map(thumb => {
            const pct = thumb === "min" ? loPct : hiPct;
            const x = thumb === "min" ? loX : hiX;
            return (
              <div key={thumb} className="absolute top-0 left-0 w-0 transition-transform motion-reduce:transition-none duration-dl-travel ease-dl-travel" style={move(pct)}>
                <span ref={el => { labels.current[thumb] = el; }} aria-hidden={merged || undefined}
                  className="absolute top-0 left-0 text-dl-body-medium whitespace-nowrap text-dl-ink-primary transition-[opacity,transform] motion-reduce:transition-none duration-dl-enter ease-dl-enter"
                  style={{ transform: labelShift(x, box[thumb]), opacity: merged ? 0 : 1, transition: labelFade }}>
                  {amount(thumb, !merged)}
                </span>
              </div>
            );
          })}
          <div className="absolute top-0 left-0 w-0 transition-transform motion-reduce:transition-none duration-dl-travel ease-dl-travel" style={move(midPct)}>
            <span ref={el => { labels.current.both = el; }} aria-hidden={!merged || undefined}
              className="absolute top-0 left-0 text-dl-body-medium whitespace-nowrap text-dl-ink-primary transition-[opacity,transform] motion-reduce:transition-none duration-dl-enter ease-dl-enter"
              style={{ transform: labelShift((loX + hiX) / 2, box.both), opacity: merged ? 1 : 0, transition: labelFade }}>
              {amount("min", merged)} – {amount("max", merged)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
