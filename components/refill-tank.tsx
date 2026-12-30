"use client";

import { motion, MotionConfig } from "motion/react";
import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { HUES } from "@/lib/hues";
import { arrow, clamp, useLoop, useOnScreen, usePull } from "@/lib/kit";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface RefillTankProps {
  /** What is left, in dollars. When it goes up, that is poured in. */
  money?: number;
  /** A full tank. */
  full?: number;
  /** Full bottles on the shelf, each a refill you have agreed to, and how many the shelf holds. */
  bottles?: number;
  shelf?: number;
  /** Below this it should refill by itself. Leave it out, and it keeps its own from `start`. */
  line?: number;
  start?: number;
  /** After letting go of the line, and with every key. */
  onLine?: (line: number) => void;
  /** Another bottle for the shelf. Without it there is no plus. */
  onAdd?: () => void;
}

const W = 148;
const H = 232;
const LOW = 5;
const INK = HUES[0];
const POUR = 46;

export function RefillTank({ money = 31, full = 90, bottles = 3, shelf = 3, line: given, start = 14, onLine, onAdd }: RefillTankProps) {
  const reduced = useReducedMotion();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(root);
  const [own, setOwn] = useState(start);
  const [draft, setDraft] = useState<number | null>(null);
  const [shown, setShown] = useState(Math.round(money));
  const [pouring, setPouring] = useState(false);
  const line = draft ?? given ?? own;
  const high = Math.round(full * 0.4);
  const yOf = (dollars: number) => H - (dollars / full) * H;
  const dry = bottles === 0 && shown <= line;

  function body(level: number, swell: number, time: number) {
    const top = yOf(level);
    const wave = Math.min(swell, level * 1.4);
    let path = `M0 ${H}`;
    for (let x = 0; x <= W + 4; x += 6)
      path += `L${x} ${(top + Math.sin(x / 23 + time * 2.4) * wave * 0.55 + Math.sin(x / 13 - time * 3.2) * wave * 0.3).toFixed(1)}`;
    return `${path}V${H}Z`;
  }
  const [first] = useState(() => body(money, 4, 0));
  const live = useRef({ level: money, swell: 4 });
  const liquid = useRef<SVGPathElement>(null);
  const under = useRef<SVGPathElement>(null);

  useLoop((dt, time) => {
    const v = live.current;
    const left = money - v.level;
    const filling = left > (pouring ? 0.2 : 4) && !reduced;
    if (filling) v.level += Math.min(left, POUR * dt);
    else v.level += reduced ? left : left * Math.min(1, dt * 5);
    v.swell = filling ? Math.min(15, v.swell + 40 * dt) : v.swell + ((draft === null ? 4 : 9) - v.swell) * dt * 1.6;
    const path = body(v.level, reduced ? 0 : v.swell, time);
    liquid.current?.setAttribute("d", path);
    under.current?.setAttribute("d", path);
    if (filling !== pouring) setPouring(filling);
    setShown(Math.round(v.level));
  }, seen);

  const within = (to: number) => Math.round(clamp(to, LOW, high));
  function put(to: number) {
    setDraft(null);
    setOwn(within(to));
    onLine?.(within(to));
  }
  const pull = usePull<number>({
    start: () => {
      setDraft(line);
      return line;
    },
    move: p => setDraft(within(p.from - (p.dy / H) * full)),
    end: p => put(p.from - (p.dy / H) * full),
  });

  return (
    <MotionConfig reducedMotion="user">
      <div ref={root} className="relative font-sans text-dl-ink-primary select-none" style={{ width: 330, height: H }}>
        <div
          className="absolute left-0 overflow-hidden rounded-[34px] bg-dl-canvas"
          style={{ width: W, height: H, boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.06)" }}>
          <motion.span
            aria-hidden="true"
            className="absolute left-1/2 w-[9px] -translate-x-1/2 rounded-full"
            style={{ background: INK }}
            initial={false}
            animate={{ height: pouring ? H : 0, opacity: pouring ? 1 : 0 }}
            transition={{ duration: pouring ? 0.22 : 0.16, ease: "easeIn" }}
          />
          <svg aria-hidden="true" width={W} height={H} className="absolute inset-0">
            <defs>
              <clipPath id={id}>
                <path ref={under} d={first} />
              </clipPath>
            </defs>
            <path d={`M0 ${yOf(line)}H${W}`} stroke="var(--dl-ink-primary)" strokeWidth="2" />
            <path ref={liquid} d={first} fill={INK} />
            <path d={`M0 ${yOf(line)}H${W}`} stroke="white" strokeWidth="2" clipPath={`url(#${id})`} />
          </svg>
        </div>
        <button
          type="button"
          role="slider"
          aria-label="Refill below"
          aria-orientation="vertical"
          aria-valuemin={LOW}
          aria-valuemax={high}
          aria-valuenow={line}
          aria-valuetext={`$${line}`}
          {...pull}
          onKeyDown={e => {
            const by = arrow(e);
            if (by) put(line + by);
          }}
          className="dl-focus-ring absolute left-[138px] flex h-[34px] cursor-grab touch-none items-center rounded-full px-3.5 text-[15px] font-medium active:cursor-grabbing"
          style={{
            top: yOf(line) - 17,
            background: dry ? "var(--dl-status-danger)" : "var(--dl-bg-inverse)",
            color: dry ? "white" : "var(--dl-ink-inverse)",
            transform: draft === null ? undefined : "scale(1.07)",
            transition: "background 300ms, transform 200ms",
          }}>
          ${line}
        </button>
        <div className="absolute top-1 right-0 text-right">
          <Roll text={`$${shown}`} className="text-[40px] leading-[44px] font-semibold tracking-[-1.4px]" />
          <div className="mt-0.5 text-[15px] text-dl-ink-muted">Credits</div>
        </div>
        <div className="absolute right-0 bottom-0 flex items-end gap-1.5">
          {Array.from({ length: shelf }, (_, i) => {
            const there = i < bottles;
            return (
              <motion.svg
                key={i}
                width="22"
                height="42"
                viewBox="0 0 22 42"
                aria-hidden="true"
                initial={false}
                animate={{ rotate: pouring && i === bottles ? [0, -62, -62, 0] : 0 }}
                transition={{ duration: 1.3, times: [0, 0.2, 0.8, 1] }}>
                <path
                  d="M8 2h6v7c0 2 6 4 6 9v17a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V18c0-5 6-7 6-9Z"
                  fill={there ? INK : "var(--dl-bg-canvas)"}
                  stroke={there ? INK : "var(--dl-border-strong)"}
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                  style={{ transition: "fill 500ms, stroke 500ms" }}
                />
              </motion.svg>
            );
          })}
          {onAdd && (
            <button
              type="button"
              aria-label="Add a refill"
              disabled={bottles >= shelf}
              onClick={onAdd}
              className="dl-focus-ring ml-1 grid size-[34px] place-items-center rounded-full bg-dl-canvas transition-[transform,opacity] active:scale-95 disabled:opacity-40 motion-reduce:transition-none">
              <Plus size={16} strokeWidth={2.4} />
            </button>
          )}
        </div>
        <span role="status" className="sr-only">
          {dry ? "Out of refills" : `${bottles} refills left`}
        </span>
      </div>
    </MotionConfig>
  );
}
