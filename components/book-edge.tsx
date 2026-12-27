"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent as P } from "react";
import { Roll } from "@/lib/roll";
import { HUES } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface BookEdgeProps {
  pages?: number;
  /** The page to begin with. */
  start?: number;
  /** Bookmarks: a color for a page. */
  marks?: Readonly<Record<number, string>>;
  onPage?: (page: number) => void;
}

const MARKS = { 9: HUES[2], 47: HUES[0] };
const W = 344;
const H = 112;
const FOOT = 100;
const tidy = (value: number) => Math.round(value * 100) / 100;

export function BookEdge({ pages = 64, start = 23, marks = MARKS, onPage }: BookEdgeProps) {
  const reduced = useReducedMotion();
  const [page, setPage] = useState(start);
  const [now, setNow] = useState(start);
  const [point, setPoint] = useState<number | null>(null);
  const spread = useMotionValue(0);
  const [open, setOpen] = useState(0);
  const flick = useMotionValue(start);
  const held = useRef(false);
  useMotionValueEvent(flick, "change", setNow);
  useMotionValueEvent(spread, "change", setOpen);

  function go(next: number, quick = false) {
    const to = Math.min(pages, Math.max(1, next));
    if (to === page) return;
    setPage(to);
    onPage?.(to);
    if (reduced) flick.set(to);
    else
      animate(
        flick,
        to,
        quick
          ? { type: "spring", visualDuration: 0.16, bounce: 0 }
          : { duration: Math.min(0.9, 0.26 + Math.abs(to - page) * 0.018), ease: [0.3, 0, 0.2, 1] },
      );
  }
  const at = (event: P<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(pages, Math.max(1, Math.round(((event.clientX - box.left - 12) / (box.width - 24)) * (pages - 1)) + 1));
  };
  function key(event: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (by) {
      event.preventDefault();
      go(page + by);
    }
  }

  const lines = Array.from({ length: pages }, (_, i) => {
    const n = i + 1;
    const d = n - now;
    const side = Math.max(-1, Math.min(1, d));
    let x = 12 + (i / (pages - 1)) * (W - 24) + side * 13 * Math.exp(-Math.abs(Math.max(0, Math.abs(d) - 1)) / 5);
    let up = 0;
    if (point !== null) {
      const p = n - point;
      x += Math.sign(p) * 6 * open * Math.exp(-((Math.abs(p) - 1) ** 2) / 16) * (p ? 1 : 0);
      up = open * 13 * Math.exp(-(p ** 2) / 5);
    }
    const lean = side * (15 + 6 * Math.exp(-Math.abs(d) / 6));
    const mine = Math.max(0, 1 - Math.abs(d));
    return { n, x, lean: lean * (1 - mine), high: 48 + up + mine * 16, mine, near: point === n };
  });

  return (
    <div className="flex flex-col items-center font-sans text-dl-ink-primary select-none" style={{ width: W }}>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Page"
        aria-valuemin={1}
        aria-valuemax={pages}
        aria-valuenow={page}
        onKeyDown={key}
        onPointerEnter={() => animate(spread, 1, { duration: 0.18 })}
        onPointerLeave={() => {
          animate(spread, 0, { duration: 0.22 }).then(() => setPoint(null));
        }}
        onPointerDown={e => {
          if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
          held.current = true;
          go(at(e));
        }}
        onPointerMove={e => {
          const n = at(e);
          setPoint(n);
          if (held.current && n !== page) go(n, true);
        }}
        onPointerUp={() => {
          held.current = false;
        }}
        onPointerCancel={() => {
          held.current = false;
        }}
        className="dl-focus-ring relative cursor-pointer touch-none rounded-[18px]"
        style={{ width: W, height: H + 8 }}>
        <svg aria-hidden="true" width={W} height={H} className="absolute inset-x-0 bottom-0 overflow-visible" strokeLinecap="round">
          {lines.map(({ n, x, lean, high, mine, near }) => {
            const a = (lean * Math.PI) / 180;
            const tip = { x: tidy(x + Math.sin(a) * high), y: tidy(FOOT - Math.cos(a) * high) };
            return (
              <g key={n}>
                {marks[n] && <path d={`M${tidy(tip.x - 4)} ${tidy(tip.y - 11)}h8v15l-4 -3.5l-4 3.5Z`} fill={marks[n]} />}
                <line
                  x1={tidy(x)}
                  y1={FOOT}
                  x2={tip.x}
                  y2={tip.y}
                  stroke={mine > 0.5 || near ? "var(--dl-ink-primary)" : n < now ? "var(--dl-ink-muted)" : "var(--dl-border-strong)"}
                  strokeWidth={2.2 + mine * 2.4}
                />
              </g>
            );
          })}
        </svg>
        {point !== null && point !== page && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -translate-x-1/2 text-[14px] leading-5 font-medium tabular-nums"
            style={{ left: 12 + ((point - 1) / (pages - 1)) * (W - 24), top: -6, opacity: open }}>
            {point}
          </span>
        )}
      </div>
      <div className="mt-3 flex h-12 items-center rounded-full bg-dl-canvas px-1.5">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => go(page - 1)}
          className="dl-focus-ring grid size-10 place-items-center rounded-full transition-transform active:scale-90 motion-reduce:transition-none disabled:opacity-25">
          <ChevronLeft size={19} strokeWidth={2.3} />
        </button>
        <span className="flex min-w-[42px] justify-center text-[18px] font-semibold">
          <Roll text={String(page)} />
        </span>
        <button
          type="button"
          aria-label="Next page"
          disabled={page === pages}
          onClick={() => go(page + 1)}
          className="dl-focus-ring grid size-10 place-items-center rounded-full transition-transform active:scale-90 motion-reduce:transition-none disabled:opacity-25">
          <ChevronRight size={19} strokeWidth={2.3} />
        </button>
      </div>
    </div>
  );
}
