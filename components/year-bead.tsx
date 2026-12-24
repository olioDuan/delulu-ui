"use client";

import { animate, useMotionValue } from "motion/react";
import { useLayoutEffect, useRef, type PointerEvent } from "react";
import { EASE_TRAVEL, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

type Milestone = { title: string; date: string };
export interface YearBeadProps {
  items: readonly Milestone[];
  defaultIndex?: number;
  onChange?: (index: number) => void;
  "aria-label"?: string;
}

const width = 330;
const step = 78;
const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x));
type Size = { month: number; title: number };

export function yearLayout(position: number, sizes: Size[]) {
  const cells = sizes.map(({ month, title }, i) => {
    const distance = clamp(1 - Math.abs(position - i));
    const f = distance * distance * (3 - 2 * distance);
    return {
      f, width: month + (title - month) * f,
      scale: 0.35 + 0.65 * f, rise: 18 * (1 - f), opacity: clamp(f * 1.6 - 0.6),
    };
  });
  const remaining = width - cells.reduce((sum, cell) => sum + cell.width, 0);
  const gap = Math.max(10, remaining / (cells.length - 1));
  let left = cells.length === 1 ? remaining / 2 : 0;
  return cells.map(cell => {
    const center = left + cell.width / 2;
    left += cell.width + gap;
    return { ...cell, center };
  });
}

export function YearBead({ items, defaultIndex = 0, onChange, "aria-label": label = "Timeline" }: YearBeadProps) {
  const last = items.length - 1;
  const start = clamp(Math.round(defaultIndex), last);
  const reduced = useReducedMotion();
  const position = useMotionValue(start);
  const target = useRef(start);
  const row = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLSpanElement>(null);
  const centers = useRef<number[]>([]);
  const drag = useRef<{
    start: number; ratio: number; x: number; clientX: number;
    origin: number; moved: boolean; cancel: () => void;
  } | null>(null);

  useLayoutEffect(() => {
    const slider = row.current;
    if (!slider) return;
    centers.current = [];
    const nodes = Array.from(slider.children, cell => ({
      cell: cell as HTMLElement,
      title: cell.firstElementChild as HTMLElement,
      month: cell.lastElementChild as HTMLElement,
    }));
    let sizes: Size[];
    let restingCenters: number[];
    let announced = -1;
    const draw = (value: number) => {
      current = value;
      const index = Math.round(clamp(value, last));
      const layout = yearLayout(reduced ? index : value, sizes);
      layout.forEach(({ center, scale, rise, opacity, f }, i) => {
        const { cell, title, month } = nodes[i];
        centers.current[i] = center;
        cell.style.transform = `translateX(${center}px)`;
        title.style.transform = reduced ? `translateX(${restingCenters[i] - center}px)` : `translateY(${rise}px) scale(${scale})`;
        title.style.opacity = String(opacity);
        month.style.color = `color-mix(in srgb, var(--dl-ink-primary) ${100 * f}%, var(--dl-ink-secondary))`;
      });
      if (announced === index) return;
      announced = index;
      const text = items[index].title + ", " + items[index].date;
      slider.setAttribute("aria-valuenow", String(index));
      slider.setAttribute("aria-valuetext", text);
      live.current!.textContent = text;
    };

    function measure() {
      for (const { title } of nodes) {
        title.style.fontSize = "38px";
        title.style.maxWidth = "none";
      }
      const months = nodes.map(node => node.month.offsetWidth);
      const spare = width - last * 10 - months.reduce((a, b) => a + b, 0);
      const widths = nodes.map(node => node.title.offsetWidth);
      nodes.forEach(({ title }, i) => {
        const limit = months[i] + spare;
        title.style.fontSize = Math.max(24, 38 * Math.min(1, limit / (widths[i] || 1))) + "px";
        title.style.maxWidth = limit + "px";
      });
      sizes = nodes.map(({ title }, i) => ({ month: months[i], title: Math.max(months[i], title.offsetWidth) }));
      restingCenters = reduced ? sizes.map((_, i) => yearLayout(i, sizes)[i].center) : [];
      draw(current);
    }
    position.stop();
    let current = position.get();
    const unsubscribe = position.on("change", draw);
    measure();
    let disposed = false;
    document.fonts?.ready.then(() => { if (!disposed) measure(); });
    return () => {
      disposed = true;
      unsubscribe();
      drag.current?.cancel();
      drag.current = null;
      position.stop();
    };
  }, [items, last, position, reduced]);

  function select(next: number, spring = false) {
    position.stop();
    if (reduced) position.jump(next);
    else if (spring) {
      const velocity = Math.max(-8, Math.min(8, position.getVelocity()));
      animate(position, next, { type: "spring", stiffness: 560, damping: 41, velocity, restDelta: 0.0001 });
    } else if (position.get() !== next) {
      animate(position, next, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    }
    if (next !== target.current) onChange?.(next);
    target.current = next;
  }

  function release(cancelled = false) {
    const active = drag.current;
    if (!active) return;
    active.cancel();
    drag.current = null;
    position.stop();
    const x = active.x;
    const closest = centers.current.reduce((best, center, i, all) =>
      Math.abs(x - center) < Math.abs(x - all[best]) ? i : best, 0);
    select(cancelled ? active.start : active.moved ? Math.round(clamp(position.get(), last)) : closest,
      cancelled || active.moved);
  }

  function grab(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    position.stop();
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = width / (rect.width || width);
    const slider = event.currentTarget;
    const { pointerId, isTrusted } = event;
    const mine = (e: globalThis.PointerEvent) => e.pointerId === pointerId && e.isTrusted === isTrusted &&
      (isTrusted || !(e.target instanceof Node) || slider.contains(e.target));
    const move = (e: globalThis.PointerEvent) => {
      const active = drag.current;
      if (!active || !mine(e)) return;
      if (isTrusted && !e.buttons) return release();
      const delta = (e.clientX - active.clientX) * active.ratio;
      if (!active.moved && Math.abs(delta) < 3) return;
      active.moved = true;
      const raw = active.origin + delta / step;
      const bounded = clamp(raw, last);
      position.set(bounded + (raw - bounded) / 4);
    };
    const up = (e: globalThis.PointerEvent) => { if (mine(e)) release(); };
    const cancelled = (e: globalThis.PointerEvent) => { if (mine(e)) release(true); };
    const blur = () => release();
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      release(true);
    };
    if (event.isTrusted) window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", blur);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancelled);
    drag.current = {
      start: target.current, ratio,
      clientX: event.clientX, x: (event.clientX - rect.left) * ratio, origin: position.get(), moved: false,
      cancel: () => {
        window.removeEventListener("blur", blur);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancelled);
        window.removeEventListener("keydown", escape, true);
      },
    };
  }

  const item = items[start];
  if (!item) return null;
  return (
    <div className="relative w-[330px] select-none font-sans text-dl-ink-primary proportional-nums">
      <div role="slider" ref={row} tabIndex={0} aria-label={label}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={start} aria-valuetext={item.title + ", " + item.date}
        className="peer relative h-[72px] outline-none cursor-grab touch-pan-y overflow-clip [overflow-clip-margin:14px] active:cursor-grabbing"
        onPointerDown={grab}
        onKeyDown={event => {
          if (event.key === "Escape" && drag.current) {
            event.stopPropagation();
            release(true);
            return;
          }
          if (drag.current) return;
          const keys: Record<string, number> = {
            ArrowRight: target.current + 1, ArrowUp: target.current + 1,
            ArrowLeft: target.current - 1, ArrowDown: target.current - 1, Home: 0, End: last,
          };
          if (!Object.hasOwn(keys, event.key)) return;
          event.preventDefault();
          select(clamp(keys[event.key], last));
        }}>
        {items.map(({ title, date }, i) => (
          <span key={i} aria-hidden="true" className="absolute left-0 top-0 flex w-0 flex-col items-center whitespace-nowrap">
            <span className="pointer-events-none w-max origin-bottom truncate text-[38px] leading-[46px] font-bold"
              style={{ opacity: 0, transition: reduced ? `opacity ${T_EXIT}s` : undefined }}>{title}</span>
            <span className="text-[17px] leading-[26px] font-medium"
              onClick={event => { if (!event.detail && !drag.current) select(i); }}>{date}</span>
          </span>
        ))}
      </div>
      <span aria-hidden="true" data-focus=""
        className="pointer-events-none absolute -inset-x-2.5 -top-1 h-20 rounded-[14px] outline-offset-2 outline-transparent peer-focus-visible:outline-2 peer-focus-visible:shadow-[var(--dl-focus-ring)]" />
      <span ref={live} className="sr-only" aria-live="polite">{item.title}, {item.date}</span>
    </div>
  );
}
