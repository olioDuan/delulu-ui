"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { cn } from "@/lib/cn";
import { deep, hueOf } from "@/lib/hues";
import { marble } from "@/lib/marble";

export const SPRING = { type: "spring", visualDuration: 0.42, bounce: 0.2 } as const;
export const STEP = { ...SPRING, velocity: 0 } as const;
export const BOUNCY = { type: "spring", visualDuration: 0.4, bounce: 0.42 } as const;

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
export const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const noise = (index: number, salt = 1) => {
  const value = Math.sin(index * 91.7 + salt * 47.3) * 9341.7;
  return value - Math.floor(value);
};

export function useOnScreen(ref: RefObject<Element | null>) {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => setSeen(entries[entries.length - 1].isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return seen;
}

export function useWidth(ref: RefObject<HTMLElement | null>, guess: number) {
  const [width, setWidth] = useState(guess);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => element.offsetWidth && setWidth(element.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function useLoop(step: (dt: number, time: number) => void, on = true) {
  const latest = useRef(step);
  useEffect(() => {
    latest.current = step;
  });
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      const dt = clamp((time - last) / 1000, 0, 0.04);
      last = time;
      if (dt) latest.current(dt, time / 1000);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [on]);
}

export interface Pull<T = void> {
  /** Where the pointer is, from the corner of the nearest `data-pad` parent. */
  x: number;
  y: number;
  /** How far it has come since the press. */
  dx: number;
  dy: number;
  /** Pixels a second. */
  vx: number;
  vy: number;
  moved: boolean;
  /** What `start` returned. */
  from: T;
}

export function usePull<T = void>({
  start,
  move,
  end,
}: {
  start?: (pull: Omit<Pull<T>, "from">) => T;
  move?: (pull: Pull<T>) => void;
  end?: (pull: Pull<T>) => void;
}) {
  const press = useRef<{
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    time: number;
    vx: number;
    vy: number;
    moved: boolean;
    trusted: boolean;
    from: T;
  } | null>(null);

  function read(element: Element, x: number, y: number) {
    const pad = element.closest<HTMLElement>("[data-pad]") ?? (element as HTMLElement);
    const box = pad.getBoundingClientRect();
    const scale = box.width / pad.offsetWidth || 1;
    const at = press.current;
    return {
      x: (x - box.left) / scale,
      y: (y - box.top) / scale,
      dx: at ? (x - at.x) / scale : 0,
      dy: at ? (y - at.y) / scale : 0,
      vx: (at?.vx ?? 0) / scale,
      vy: (at?.vy ?? 0) / scale,
      moved: at?.moved ?? false,
    };
  }
  function finish(event: PointerEvent<Element>) {
    const at = press.current;
    if (!at || at.trusted !== event.isTrusted) return;
    if (event.timeStamp - at.time > 90) at.vx = at.vy = 0;
    const up = event.type === "pointerup";
    const pull = read(event.currentTarget, up ? event.clientX : at.lastX, up ? event.clientY : at.lastY);
    press.current = null;
    end?.({ ...pull, from: at.from });
  }
  return {
    onPointerDown(event: PointerEvent<Element>) {
      if (event.button !== 0) return;
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
      const from = start?.(read(event.currentTarget, event.clientX, event.clientY)) as T;
      press.current = {
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        time: event.timeStamp,
        vx: 0,
        vy: 0,
        moved: false,
        trusted: event.isTrusted,
        from,
      };
    },
    onPointerMove(event: PointerEvent<Element>) {
      const at = press.current;
      if (!at || at.trusted !== event.isTrusted) return;
      if (event.isTrusted && !event.buttons) return finish(event);
      const dt = Math.max(1, event.timeStamp - at.time) / 1000;
      at.vx = lerp(at.vx, (event.clientX - at.lastX) / dt, 0.5);
      at.vy = lerp(at.vy, (event.clientY - at.lastY) / dt, 0.5);
      at.lastX = event.clientX;
      at.lastY = event.clientY;
      at.time = event.timeStamp;
      if (Math.hypot(event.clientX - at.x, event.clientY - at.y) > 3) at.moved = true;
      move?.({ ...read(event.currentTarget, event.clientX, event.clientY), from: at.from });
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  };
}

export function arrow(event: KeyboardEvent) {
  const by = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
  if (by) event.preventDefault();
  return by;
}

export function Go({ quiet, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { quiet?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "dl-focus-ring flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium whitespace-nowrap transition-[transform,opacity,background-color,color] duration-200 active:scale-95 disabled:opacity-25 motion-reduce:transition-none",
        quiet ? "bg-dl-canvas text-dl-ink-primary" : "bg-dl-inverse text-dl-ink-inverse",
        className,
      )}
      {...props}
    />
  );
}

export function Mark({ name, size = 28, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid shrink-0 place-items-center font-semibold text-white", className)}
      style={{ width: size, height: size, borderRadius: size * 0.32, fontSize: size * 0.48, background: deep(hueOf(name)) }}>
      {name[0]}
    </span>
  );
}

export function Face({ name, size = 28, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block shrink-0 rounded-full", className)}
      style={{ width: size, height: size, backgroundImage: marble(name) }}
    />
  );
}
