"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface MiniPageProps {
  /** The article: headings, paragraphs, lists, code and figures, in any order. */
  children: ReactNode;
  /** How much of it shows at once, in pixels. */
  height?: number;
  className?: string;
}

interface Block {
  kind: "head" | "text" | "box";
  top: number;
  height: number;
  lines: number;
  last: number;
  title: string;
  color: string;
}

const MINI = 84;
const INSET = 8;
const PARTS = "h1, h2, h3, h4, p, li, pre, figure, img, blockquote, table";

function measure(page: HTMLElement): Block[] {
  return Array.from(page.querySelectorAll<HTMLElement>(PARTS))
    .filter(element => !element.parentElement?.closest("figure, pre, blockquote, table, li"))
    .map(element => {
      const style = getComputedStyle(element);
      const kind = /^H\d$/.test(element.tagName) ? "head" : /^(P|LI|BLOCKQUOTE)$/.test(element.tagName) ? "text" : "box";
      const title = element.textContent ?? "";
      const lines = Math.max(1, Math.round(element.offsetHeight / (parseFloat(style.lineHeight) || 22)));
      return {
        kind,
        top: element.offsetTop,
        height: element.offsetHeight,
        lines,
        last: lines === 1 ? clamp((title.length * 7) / element.offsetWidth, 0.2, 1) : 0.3 + ((title.length * 13) % 50) / 100,
        title,
        color: style.backgroundColor,
      };
    });
}

export function MiniPage({ children, height = 300, className }: MiniPageProps) {
  const reduced = useReducedMotion();
  const page = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(height);
  const [blocks, setBlocks] = useState<readonly Block[]>([]);
  const [at, setAt] = useState(0);
  const [read, setRead] = useState(height);
  const [near, setNear] = useState<Block | null>(null);

  useLayoutEffect(() => {
    const element = page.current!;
    const look = () => {
      setFull(Math.max(height, element.scrollHeight));
      setBlocks(measure(element));
    };
    look();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(look);
    observer.observe(element.firstElementChild!);
    return () => observer.disconnect();
  }, [height, children]);

  const scale = Math.min(0.42, height / full);
  const frame = height * scale;
  const heads = blocks.filter(block => block.kind === "head");
  const here = heads.filter(block => block.top <= at + 40).pop() ?? heads[0];

  const go = (top: number, smooth = false) => page.current!.scrollTo({ top, behavior: smooth && !reduced ? "smooth" : "auto" });
  const pull = usePull<number>({
    start: p => {
      const inside = p.y - at * scale;
      if (inside >= 0 && inside <= frame) return inside;
      go(p.y / scale - height / 2, true);
      return frame / 2;
    },
    move: p => p.moved && go((p.y - p.from) / scale),
  });

  return (
    <MotionConfig reducedMotion="user">
      <div data-pad className={cn("relative flex w-full gap-5 font-sans text-dl-ink-primary", className)} style={{ height }}>
        <div
          ref={page}
          tabIndex={0}
          role="region"
          aria-label={blocks[0]?.title || "Article"}
          onScroll={e => {
            const top = e.currentTarget.scrollTop;
            setAt(top);
            setRead(before => Math.max(before, top + height));
          }}
          className="dl-focus-ring relative -mx-2.5 min-w-0 flex-1 px-2.5 overflow-y-auto overscroll-contain rounded-[10px] [scrollbar-width:none]"
          style={{ maskImage: "linear-gradient(transparent, #000 14px, #000 calc(100% - 40px), transparent)" }}>
          <div>{children}</div>
        </div>
        <div
          {...pull}
          aria-hidden="true"
          onPointerOver={e => e.pointerType === "mouse" && setNear(null)}
          onPointerMoveCapture={e => {
            if (e.pointerType !== "mouse" || e.buttons) return setNear(null);
            const box = e.currentTarget.getBoundingClientRect();
            const y = ((e.clientY - box.top) / box.height) * height;
            setNear(heads.filter(block => block.top * scale <= y + 5).pop() ?? null);
          }}
          onPointerLeave={() => setNear(null)}
          className="relative shrink-0 cursor-pointer touch-none select-none"
          style={{ width: MINI }}>
          <svg width={MINI} height={height} className="absolute inset-0 overflow-visible">
            {blocks.map((block, b) => {
              const top = block.top * scale;
              if (block.kind === "box") {
                const plain = block.color === "rgba(0, 0, 0, 0)";
                return (
                  <rect
                    key={b}
                    x={INSET}
                    y={top}
                    width={MINI - INSET * 2}
                    height={Math.max(4, block.height * scale)}
                    rx="3"
                    fill={plain ? "var(--dl-filler-bar-strong)" : block.color}
                  />
                );
              }
              const step = (block.height * scale) / block.lines;
              const on = block.top < read - 30;
              return Array.from({ length: block.lines }, (_, i) => {
                const thick = block.kind === "head" ? 4 : Math.min(2, step * 0.5);
                const long = (MINI - INSET * 2) * (i === block.lines - 1 ? block.last : 1 - ((i * 7 + b * 5) % 9) / 100);
                return (
                  <rect
                    key={`${b}-${i}`}
                    x={INSET}
                    y={top + step * (i + 0.5) - thick / 2}
                    width={long}
                    height={thick}
                    rx={thick / 2}
                    fill={on ? (block.kind === "head" ? "var(--dl-ink-primary)" : "var(--dl-ink-muted)") : "var(--dl-border-strong)"}
                    className="transition-[fill] duration-300"
                  />
                );
              });
            })}
          </svg>
          <span
            className="absolute inset-x-0 top-0 cursor-grab rounded-[10px] border-2 border-dl-ink-primary bg-dl-ink-primary/4 transition-[background-color] hover:bg-dl-ink-primary/8 active:cursor-grabbing"
            style={{ height: frame, transform: `translateY(${at * scale}px)` }}
          />
          <AnimatePresence>
            {near && (
              <motion.span
                className="pointer-events-none absolute top-0 rounded-full bg-dl-inverse px-3 py-1.5 text-[13px] leading-4 font-medium whitespace-nowrap text-dl-ink-inverse"
                style={{ right: MINI + 8 }}
                initial={{ opacity: 0, x: 6, y: near.top * scale - 8 }}
                animate={{ opacity: 1, x: 0, y: near.top * scale - 8 }}
                exit={{ opacity: 0, x: 6 }}
                transition={{ type: "spring", visualDuration: 0.22, bounce: 0.15, opacity: { duration: 0.12 } }}>
                {near.title}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <nav aria-label="Contents" className="sr-only">
          {heads.map(block => (
            <button key={block.top} type="button" aria-current={block === here || undefined} onClick={() => go(block.top - 12, true)}>
              {block.title}
            </button>
          ))}
        </nav>
      </div>
    </MotionConfig>
  );
}
