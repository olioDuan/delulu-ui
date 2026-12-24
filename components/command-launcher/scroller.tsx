"use client";

import { useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";

const FADE = 14;
const MIN_THUMB = 28;

export function Scroller({ viewportRef, resetKey, onWheelScroll, onMoved, onHand, children, className }: {
  viewportRef: RefObject<HTMLDivElement | null>;
  resetKey: string;
  onWheelScroll?: () => void;
  onMoved?: () => void;
  onHand?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const thumb = useRef<HTMLDivElement>(null);
  const wheeled = useRef(false);
  const grab = useRef<{ y: number; top: number } | null>(null);

  const draw = useCallback(() => {
    const el = viewportRef.current;
    const bar = thumb.current;
    if (!el || !bar) return;
    const room = el.scrollHeight - el.clientHeight;
    const over = room > 1;
    const top = over && el.scrollTop > 0 ? `transparent, black ${FADE}px` : "black";
    const bottom = over && room - el.scrollTop > 1 ? `black calc(100% - ${FADE}px), transparent` : "black";
    el.style.maskImage = `linear-gradient(to bottom, ${top}, ${bottom})`;
    bar.style.display = over ? "" : "none";
    if (!over) return;
    const height = Math.max(MIN_THUMB, (el.clientHeight / el.scrollHeight) * el.clientHeight);
    bar.style.height = `${height}px`;
    bar.style.transform = `translateY(${(el.scrollTop / room) * (el.clientHeight - height)}px)`;
  }, [viewportRef]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollTop = 0;
    draw();
  }, [resetKey, viewportRef, draw]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [viewportRef, draw]);

  return (
    <div className={cn("relative min-h-0", className)}>
      <div
        ref={viewportRef}
        onWheel={() => {
          wheeled.current = true;
          onHand?.();
        }}
        onTouchStart={onHand}
        onScroll={() => {
          draw();
          onMoved?.();
          if (wheeled.current) onWheelScroll?.();
        }}
        onPointerMove={() => (wheeled.current = false)}
        className="scrollbar-none h-full overflow-y-auto overscroll-contain"
      >
        <div>{children}</div>
      </div>
      <div
        ref={thumb}
        aria-hidden="true"
        data-scroll-thumb
        style={{ display: "none" }}
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.preventDefault();
          onHand?.();
          e.currentTarget.setPointerCapture(e.pointerId);
          grab.current = { y: e.clientY, top: viewportRef.current?.scrollTop ?? 0 };
        }}
        onPointerMove={(e) => {
          const el = viewportRef.current;
          if (!grab.current || !el) return;
          const travel = el.clientHeight - e.currentTarget.offsetHeight;
          if (travel > 0) el.scrollTop = grab.current.top + ((e.clientY - grab.current.y) / travel) * (el.scrollHeight - el.clientHeight);
        }}
        onPointerUp={() => (grab.current = null)}
        onPointerCancel={() => (grab.current = null)}
        className="group absolute top-0 -right-[7px] z-10 flex w-[14px] cursor-default touch-none justify-center pointer-coarse:pointer-events-none"
      >
        <span className="h-full w-1 rounded-full bg-[rgb(var(--dl-shadow-ink)/0.16)] transition-[width,background-color] motion-reduce:transition-none duration-dl-press ease-dl-press group-hover:w-1.5 group-hover:bg-[rgb(var(--dl-shadow-ink)/0.34)] group-active:w-1.5 group-active:bg-[rgb(var(--dl-shadow-ink)/0.45)]" />
      </div>
    </div>
  );
}
