"use client";

import { animate, motion, MotionConfig, useMotionValue, useTransform } from "motion/react";
import { Braces, FileCode, FileText, Image as Picture, Table, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { fileHue } from "@/lib/hues";
import { clamp, usePull, useWidth } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface SplitFile {
  name: string;
  /** What shows when it is open. */
  view: ReactNode;
}

export interface TautSplitProps {
  files: readonly SplitFile[];
  /** The name of the file that is open to begin with. */
  defaultFile?: string;
  /** How wide the list starts out: 0 for icons only, 1 for names, 2 for more room than the file. */
  defaultStop?: 0 | 1 | 2;
  height?: number;
  onOpen?: (name: string) => void;
  className?: string;
}

const RAIL = 60;
const MOVE = { type: "spring", visualDuration: 0.34, bounce: 0.24 } as const;
const HUM = { type: "spring", stiffness: 1500, damping: 11 } as const;

const ICONS: [LucideIcon, string][] = [
  [FileText, "md mdx txt pdf doc docx pages"],
  [Table, "csv tsv xls xlsx db parquet"],
  [Picture, "svg png jpg jpeg gif webp fig"],
  [Braces, "json yml yaml toml xml env"],
];
const iconOf = (name: string) => ICONS.find(([, kinds]) => kinds.split(" ").includes(name.split(".").pop()!.toLowerCase()))?.[0] ?? FileCode;

export function TautSplit({ files, defaultFile, defaultStop = 1, height = 280, onOpen, className }: TautSplitProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root, 344);
  const stops = [RAIL, Math.round(clamp(width * 0.42, 148, 240)), Math.round(width * 0.64)];
  const [stop, setStop] = useState<number>(defaultStop);
  const [open, setOpen] = useState(defaultFile ?? files[0]?.name);
  const [held, setHeld] = useState(false);
  const left = useMotionValue(stops[defaultStop]);
  const bow = useMotionValue(0);
  const path = useTransform(() => `M${left.get()} 0Q${left.get() + bow.get() * 2} ${height / 2} ${left.get()} ${height}`);
  const grip = useTransform(() => left.get() + bow.get() - 3.5);
  const pane = useTransform(() => left.get() + 1);

  const spot = stops[stop];
  useLayoutEffect(() => {
    if (!left.isAnimating()) left.set(spot);
  }, [width]);

  function show(name: string) {
    setOpen(name);
    onOpen?.(name);
  }
  function jump(next: number) {
    setStop(next);
    if (reduced) left.set(stops[next]);
    else animate(left, stops[next], MOVE);
  }
  function hum(from = bow.get()) {
    if (reduced) bow.set(0);
    else animate(bow, [from, 0], HUM);
  }
  const pull = usePull<number>({
    start: () => {
      bow.stop();
      setHeld(true);
      return stops[stop];
    },
    move: p => {
      const want = p.from + p.dx;
      const near = stops.reduce((best, x, i) => (Math.abs(x - want) < Math.abs(stops[best] - want) ? i : best), 0);
      if (near !== stop) jump(near);
      const slack = want - stops[near];
      bow.set(Math.sign(slack) * 24 * (1 - Math.exp(-Math.abs(slack) / 34)));
    },
    end: () => {
      setHeld(false);
      hum();
    },
  });
  function key(event: KeyboardEvent) {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    jump(clamp(stop + by, 0, 2));
    hum(by * 12);
  }
  const small = stop === 0;

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        className={cn("relative w-full overflow-hidden rounded-[22px] bg-dl-canvas font-sans text-dl-ink-primary select-none", className)}
        style={{ height }}>
        <div
          role="tablist"
          aria-label="Files"
          aria-orientation="vertical"
          className="absolute inset-y-0 left-0 flex flex-col gap-0.5 p-2.5"
          style={{ width: spot }}
          onKeyDown={e => {
            const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            const next = (files.findIndex(file => file.name === open) + by + files.length) % files.length;
            show(files[next].name);
            (e.currentTarget.children[next] as HTMLElement).focus();
          }}>
          {files.map(file => {
            const Icon = iconOf(file.name);
            const on = file.name === open;
            return (
              <button
                key={file.name}
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={file.name}
                title={small ? file.name : undefined}
                tabIndex={on ? 0 : -1}
                onClick={() => show(file.name)}
                className={cn(
                  "dl-focus-ring flex h-10 shrink-0 items-center gap-2.5 overflow-hidden rounded-[12px] px-2.5 text-[15px] transition-colors",
                  on ? "bg-dl-subtle" : "hover:bg-dl-subtle/60",
                )}>
                <Icon size={19} strokeWidth={2.1} className="shrink-0" style={{ color: fileHue(file.name) ?? "var(--dl-ink-muted)" }} />
                <span className={cn("truncate transition-opacity duration-150", small && "opacity-0", on ? "font-medium" : "text-dl-ink-muted")}>
                  {file.name}
                </span>
              </button>
            );
          })}
        </div>
        <motion.div
          role="tabpanel"
          aria-label={open}
          className="absolute inset-y-0 left-0 overflow-y-auto bg-dl-canvas [scrollbar-width:none]"
          style={{ x: pane, width: width - spot - 1 }}>
          <motion.div
            key={open}
            className="@container p-5"
            style={{ minWidth: Math.round(width * 0.36) }}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}>
            {files.find(file => file.name === open)?.view}
          </motion.div>
        </motion.div>
        <svg aria-hidden="true" width={width} height={height} className="pointer-events-none absolute inset-0">
          <motion.path
            d={path}
            fill="none"
            stroke={held ? "var(--dl-ink-primary)" : "var(--dl-border-strong)"}
            strokeWidth="1.75"
            className="transition-[stroke] duration-200"
          />
        </svg>
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 -mt-5 h-10 w-[7px] rounded-full bg-dl-inverse"
          style={{ x: grip }}
          initial={false}
          animate={{ scaleY: held ? 1.2 : 1 }}
          transition={MOVE}
        />
        <motion.span
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Width of the file list"
          aria-valuemin={0}
          aria-valuemax={2}
          aria-valuenow={stop}
          aria-valuetext={["Icons", "Names", "Wide"][stop]}
          {...pull}
          onKeyDown={key}
          onDoubleClick={() => jump(stop === 0 ? 1 : 0)}
          className="dl-focus-ring absolute inset-y-2 left-0 -ml-3 w-6 cursor-col-resize touch-none rounded-full"
          style={{ x: left }}
        />
      </div>
    </MotionConfig>
  );
}
