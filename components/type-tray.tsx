"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { Bold, Highlighter, Italic, Underline } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { HUES } from "@/lib/hues";
import { SPRING, clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type TextStyle = "bold" | "italic" | "underline" | "highlight";

export interface TextRun {
  text: string;
  styles: TextStyle[];
}

export interface TypeTrayProps {
  text: string;
  /** The words that are selected to begin with, first and last, counted from 0. */
  defaultSelection?: readonly [number, number];
  /** After every change, with the whole text in runs. */
  onChange?: (runs: TextRun[]) => void;
  className?: string;
}

const TOOLS = [
  { style: "bold", label: "Bold", icon: Bold, key: "b" },
  { style: "italic", label: "Italic", icon: Italic, key: "i" },
  { style: "underline", label: "Underline", icon: Underline, key: "u" },
  { style: "highlight", label: "Highlight", icon: Highlighter, key: "h" },
] as const;
const SIZE = 42;
const WIDE = TOOLS.length * SIZE + 6;
const MARKER = `color-mix(in srgb, ${HUES[4]} 52%, transparent)`;

type Styles = Record<TextStyle, readonly number[]>;
const NONE: Styles = { bold: [], italic: [], underline: [], highlight: [] };

function runsOf(words: readonly string[], styles: Styles) {
  const runs: TextRun[] = [];
  words.forEach((word, i) => {
    const has = TOOLS.map(tool => tool.style).filter(style => styles[style].includes(i));
    const last = runs[runs.length - 1];
    if (last && last.styles.join() === has.join()) last.text += ` ${word}`;
    else runs.push({ text: word, styles: has });
  });
  return runs;
}

export function TypeTray({ text, defaultSelection, onChange, className }: TypeTrayProps) {
  const reduced = useReducedMotion();
  const words = text.split(" ");
  const [range, setRange] = useState<readonly [number, number] | null>(defaultSelection ?? null);
  const [styles, setStyles] = useState(NONE);
  const [origin, setOrigin] = useState(0);
  const [held, setHeld] = useState(false);
  const [tray, setTray] = useState<{ x: number; y: number; tip: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLParagraphElement>(null);
  const spans = useRef<(HTMLElement | null)[]>([]);
  const low = range ? Math.min(...range) : -1;
  const high = range ? Math.max(...range) : -1;
  const picked = range ? words.map((_, i) => i).filter(i => i >= low && i <= high) : [];

  function place() {
    const first = spans.current[low];
    const last = spans.current[high];
    if (!root.current || !first || !last) return setTray(null);
    const room = root.current.offsetWidth;
    const right = last.offsetTop === first.offsetTop ? last.offsetLeft + last.offsetWidth : room;
    const middle = (first.offsetLeft + right) / 2;
    const x = clamp(middle - WIDE / 2, 0, room - WIDE);
    setTray({ x, y: first.offsetTop - 54, tip: clamp(middle - x, 18, WIDE - 18) });
  }
  useLayoutEffect(place, [low, high, text]);

  function wordAt(x: number, y: number) {
    let best = -1;
    let least = Infinity;
    spans.current.forEach((span, i) => {
      if (!span) return;
      const up = Math.max(span.offsetTop - y, y - span.offsetTop - span.offsetHeight, 0);
      const side = Math.max(span.offsetLeft - x, x - span.offsetLeft - span.offsetWidth, 0);
      const away = up * 6 + side;
      if (away < least) [best, least] = [i, away];
    });
    return least < 90 ? best : -1;
  }
  const pull = usePull<number>({
    start: p => {
      const word = wordAt(p.x, p.y);
      setHeld(word >= 0);
      setRange(word < 0 ? null : [word, word]);
      return word;
    },
    move: p => {
      const word = wordAt(p.x, p.y);
      if (word >= 0 && p.from >= 0) setRange([p.from, word]);
    },
    end: () => setHeld(false),
  });

  function press(style: TextStyle, x = (tray?.x ?? 0) + WIDE / 2) {
    if (!range) return;
    const middle = (i: number) => spans.current[i]!.offsetLeft + spans.current[i]!.offsetWidth / 2;
    setOrigin(picked.reduce((best, i) => (Math.abs(middle(i) - x) < Math.abs(middle(best) - x) ? i : best), low));
    const on = picked.every(i => styles[style].includes(i));
    const rest = styles[style].filter(i => !picked.includes(i));
    const next = { ...styles, [style]: on ? rest : [...rest, ...picked].sort((a, b) => a - b) };
    setStyles(next);
    onChange?.(runsOf(words, next));
  }
  function shortcut(e: KeyboardEvent) {
    const tool = (e.metaKey || e.ctrlKey) && TOOLS.find(({ key }) => key === e.key.toLowerCase());
    if (!range || (!tool && e.key !== "Escape")) return;
    e.preventDefault();
    if (tool) return press(tool.style);
    setRange(null);
    page.current?.focus({ preventScroll: true });
  }
  function step(e: KeyboardEvent) {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const to = clamp((range?.[1] ?? -1) + by, 0, words.length - 1);
    setRange([e.shiftKey && range ? range[0] : to, to]);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} data-pad onKeyDown={shortcut} className={cn("relative w-full pt-14 font-sans text-dl-ink-primary", className)}>
        <AnimatePresence>
          {tray && range && !held && (
            <motion.div
              role="toolbar"
              aria-label="Text style"
              className="absolute top-0 left-0 z-10 flex h-12 gap-0.5 rounded-[16px] bg-dl-inverse p-1 text-dl-ink-inverse"
              initial={{ x: tray.x, y: tray.y + 8, opacity: 0, scale: 0.9 }}
              animate={{ x: tray.x, y: tray.y, opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.1 } }}
              transition={{ ...SPRING, opacity: { duration: 0.12 } }}>
              {TOOLS.map(({ style, label, icon: Icon }, i) => {
                const on = picked.every(word => styles[style].includes(word));
                return (
                  <button
                    key={style}
                    type="button"
                    aria-label={label}
                    aria-pressed={on}
                    onClick={() => press(style, tray.x + 4 + (i + 0.5) * SIZE)}
                    className={cn(
                      "grid size-10 place-items-center rounded-[12px] outline-none transition-[opacity,background-color,transform] motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-current active:scale-90",
                      on ? "bg-dl-ink-inverse/18" : "opacity-60 hover:opacity-100",
                    )}>
                    <Icon size={17} strokeWidth={on ? 2.8 : 2.2} />
                  </button>
                );
              })}
              <span
                aria-hidden="true"
                className="absolute -bottom-1 size-3 -translate-x-1/2 rotate-45 rounded-[3px] bg-dl-inverse"
                style={{ left: tray.tip }}
              />
            </motion.div>
          )}
        </AnimatePresence>
        <p
          ref={page}
          {...pull}
          tabIndex={0}
          role="group"
          aria-label="Text"
          onKeyDown={step}
          onTransitionEnd={place}
          className="dl-focus-ring cursor-text touch-none rounded-[10px] text-[23px] leading-[38px] tracking-[-0.3px] select-none">
          {words.map((word, i) => {
            const chosen = i >= low && i <= high;
            const wait = `${Math.abs(i - origin) * 55}ms`;
            const both = (style: TextStyle) => styles[style].includes(i) && styles[style].includes(i + 1);
            const lines = (highlight: boolean, underline: boolean) => ({
              backgroundImage: `linear-gradient(${MARKER} 0 0), linear-gradient(currentColor 0 0)`,
              backgroundRepeat: "no-repeat",
              backgroundPosition: "0 50%, 0 calc(50% + 11px)",
              backgroundSize: `${highlight ? 100 : 0}% 21px, ${underline ? 100 : 0}% 2px`,
              transition: reduced ? undefined : `font-weight 260ms ${wait}, transform 260ms ${wait}, background-size 260ms ${wait}`,
            });
            return (
              <span key={i}>
                <span
                  className="py-1 transition-colors duration-100"
                  style={{
                    background: chosen ? "var(--dl-filler-bar-strong)" : undefined,
                    borderRadius: `${i === low ? 7 : 0}px ${i === high ? 7 : 0}px ${i === high ? 7 : 0}px ${i === low ? 7 : 0}px`,
                  }}>
                  <span
                    ref={el => {
                      spans.current[i] = el;
                    }}
                    className="inline-block leading-[30px]"
                    style={{
                      fontWeight: styles.bold.includes(i) ? 700 : 400,
                      transform: `skewX(${styles.italic.includes(i) ? -11 : 0}deg)`,
                      ...lines(styles.highlight.includes(i), styles.underline.includes(i)),
                    }}>
                    {word}
                  </span>
                  {chosen && i < high && <span style={lines(both("highlight"), both("underline"))}> </span>}
                </span>
                {(!chosen || i === high) && i < words.length - 1 && <span style={lines(both("highlight"), both("underline"))}> </span>}
              </span>
            );
          })}
        </p>
      </div>
    </MotionConfig>
  );
}
