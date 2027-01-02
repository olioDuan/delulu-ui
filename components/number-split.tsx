"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { ChevronRight, ChevronUp } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { hueAt } from "@/lib/hues";
import { clamp, useWidth } from "@/lib/kit";

export interface NumberPart {
  name: string;
  value: number;
  /** What it is made of. They should add up to it. */
  parts?: readonly NumberPart[];
}

export interface NumberSplitProps {
  data: NumberPart;
  format?: (value: number) => string;
  /** Whether it starts out split. */
  defaultOpen?: boolean;
  height?: number;
  className?: string;
}

const MOVE = { type: "spring", visualDuration: 0.44, bounce: 0.18, velocity: 0 } as const;
const SIZE = 64;
const HEAD = 82;
const plain = (value: number) => value.toLocaleString("en-US");

export function NumberSplit({ data, format = plain, defaultOpen = false, height = 320, className }: NumberSplitProps) {
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root, 344);
  const [path, setPath] = useState<readonly NumberPart[]>(defaultOpen ? [data] : []);
  const [origin, setOrigin] = useState({ left: 0, share: 1 });
  const open = path.length > 0;
  const head = path[path.length - 1] ?? data;
  const parts = head.parts ?? [];
  const sum = parts.reduce((total, part) => total + part.value, 0) || 1;
  const trail = (part: NumberPart) =>
    (part === head ? path.slice(0, -1) : path)
      .map(({ name }) => name)
      .concat(part.name)
      .join("/");

  const room = height - HEAD - 22;
  const weights = parts.map(part => 0.34 + Math.sqrt(part.value / sum));
  const weight = weights.reduce((a, b) => a + b, 0);
  const lefts = parts.map((_, i) => parts.slice(0, i).reduce((total, part) => total + part.value / sum, 0));
  const tops = parts.map((_, i) => HEAD + 22 + weights.slice(0, i).reduce((a, b) => a + (b / weight) * room, 0));

  const biggest = clamp(width / 5.2, 52, 88);
  const rows = [
    { part: head, top: open ? 0 : height / 2 - biggest * 0.9, high: open ? 56 : biggest * 1.3, size: open ? 40 : biggest, hue: "", index: -1 },
    ...(open
      ? parts.map((part, i) => {
          const high = Math.min((weights[i] / weight) * room, 84);
          return { part, top: tops[i], high, size: clamp(high * 0.72, 22, width * 0.15), hue: hueAt(i), index: i };
        })
      : []),
  ];

  function press(index: number) {
    if (index >= 0) {
      setOrigin({ left: lefts[index], share: parts[index].value / sum });
      setPath([...path, parts[index]]);
    } else if (open) {
      setOrigin({ left: 0, share: 1 });
      setPath(path.slice(0, -1));
    } else if (parts.length) setPath([data]);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} className={cn("relative w-full font-sans text-dl-ink-primary select-none", className)} style={{ height }}>
        <AnimatePresence key={width} initial={false}>
          {rows.map(({ part, top, high, size, hue, index }) => {
            const isHead = index < 0;
            const more = isHead || !!part.parts?.length;
            const Chevron = isHead ? ChevronUp : ChevronRight;
            return (
              <motion.button
                key={trail(part)}
                type="button"
                aria-expanded={isHead ? open : more ? false : undefined}
                disabled={!more}
                onClick={() => press(index)}
                className="dl-focus-ring group absolute -inset-x-2.5 top-0 px-2.5 flex items-center justify-between rounded-[14px] text-left"
                initial={{ opacity: 0, y: isHead ? -40 : top - 34, height: high }}
                animate={{ opacity: 1, y: top, height: high }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ ...MOVE, delay: isHead ? 0 : 0.05 + index * 0.035 }}>
                <span className="sr-only">{`${part.name} ${format(part.value)}`}</span>
                <motion.span
                  aria-hidden="true"
                  className="absolute left-2.5 origin-left leading-none font-semibold tracking-[-0.04em] whitespace-nowrap tabular-nums"
                  style={{ fontSize: SIZE }}
                  initial={{ scale: isHead ? 0.5 : 0.3 }}
                  animate={{ scale: size / SIZE }}
                  transition={{ ...MOVE, delay: isHead ? 0 : 0.05 + index * 0.035 }}>
                  {format(part.value)}
                </motion.span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "ml-auto flex items-center gap-2 text-[16px] text-dl-ink-muted transition-colors group-enabled:group-hover:text-dl-ink-primary",
                    !open && "invisible",
                  )}>
                  {hue && <span className="text-[14px] tabular-nums">{Math.round((part.value / sum) * 100)}%</span>}
                  <span className="font-medium text-dl-ink-primary">{part.name}</span>
                  <Chevron
                    size={16}
                    strokeWidth={2.4}
                    className={cn(
                      "transition-transform motion-reduce:transition-none",
                      more ? (isHead ? "group-hover:-translate-y-0.5" : "group-hover:translate-x-0.5") : "invisible",
                    )}
                  />
                </span>
              </motion.button>
            );
          })}
          {!open && (
            <motion.span
              key="name"
              className="pointer-events-none absolute left-1 text-[17px] text-dl-ink-muted"
              style={{ top: height / 2 - biggest * 0.9 - 24 }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}>
              {data.name}
            </motion.span>
          )}
        </AnimatePresence>
        <motion.div
          key={`bar-${width}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-2 overflow-hidden rounded-full"
          style={{ background: open ? undefined : "var(--dl-ink-primary)" }}
          initial={false}
          animate={{ y: open ? HEAD - 18 : height / 2 + biggest * 0.5 }}
          transition={MOVE}>
          {parts.map((part, i) => (
            <motion.span
              key={`${trail(head)}/${part.name}`}
              className="absolute inset-y-0"
              initial={{
                left: `${(origin.left + lefts[i] * origin.share) * 100}%`,
                width: `${(part.value / sum) * origin.share * 100}%`,
              }}
              animate={{ left: `${lefts[i] * 100}%`, width: `${(part.value / sum) * 100}%` }}
              transition={MOVE}>
              <motion.span
                className="absolute inset-y-0 transition-[background-color] duration-300"
                style={{ background: open ? hueAt(i) : "var(--dl-ink-primary)" }}
                initial={false}
                animate={{ left: open && i ? 2 : 0, right: open && i < parts.length - 1 ? 2 : 0, borderRadius: open ? 3 : 0 }}
                transition={MOVE}
              />
            </motion.span>
          ))}
        </motion.div>
      </div>
    </MotionConfig>
  );
}
