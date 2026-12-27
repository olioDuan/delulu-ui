"use client";

import { motion, MotionConfig } from "motion/react";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { HUES } from "@/lib/hues";
import { Face } from "@/lib/kit";

export interface StepBackPage {
  name: string;
  content: ReactNode;
}

export interface StepBackProps {
  pages?: readonly StepBackPage[];
  /** The page you stand in to begin with. */
  start?: number;
  onPage?: (name: string) => void;
}

const W = 340;
const H = 252;
const AISLE = 22;
const WALK = { type: "spring", visualDuration: 0.6, bounce: 0.14 } as const;

export function StepBack({ pages = DEFAULT_PAGES, start = 0, onPage }: StepBackProps) {
  const [at, setAt] = useState<number | null>(start);
  const back = useRef<HTMLButtonElement>(null);
  const doors = useRef<(HTMLButtonElement | null)[]>([]);
  const last = useRef(start);
  const byHand = useRef(false);
  useEffect(() => {
    if (byHand.current) (at === null ? doors.current[last.current] : back.current)?.focus({ preventScroll: true });
    byHand.current = false;
    if (at !== null) last.current = at;
  }, [at]);
  function walk(to: number | null, event: MouseEvent | KeyboardEvent) {
    byHand.current = event.isTrusted;
    setAt(to);
  }
  const cols = Math.ceil(Math.sqrt(pages.length));
  const rows = Math.ceil(pages.length / cols);
  const spot = (i: number) => ({ x: (i % cols) * (W + AISLE), y: Math.floor(i / cols) * (H + AISLE) });
  const far = Math.min(W / (cols * (W + AISLE) - AISLE), H / (rows * (H + AISLE) - AISLE));
  const from = at === null ? null : spot(at);
  const camera = from
    ? { x: -from.x, y: -from.y, scale: 1 }
    : { x: (W - (cols * (W + AISLE) - AISLE) * far) / 2, y: (H - (rows * (H + AISLE) - AISLE) * far) / 2, scale: far };
  const round = at === null ? 22 / far : 26;

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative overflow-hidden rounded-[26px] font-sans text-dl-ink-primary select-none"
        style={{ width: W, height: H }}
        onKeyDown={e => {
          if (e.key === "Escape" && at !== null) {
            e.preventDefault();
            walk(null, e.nativeEvent);
          }
        }}>
        <motion.div className="absolute top-0 left-0 origin-top-left" initial={false} animate={camera} transition={WALK}>
          {pages.map((page, i) => (
            <motion.section
              key={page.name}
              aria-label={page.name}
              className="absolute overflow-hidden bg-dl-canvas"
              style={{ left: spot(i).x, top: spot(i).y, width: W, height: H }}
              initial={false}
              animate={{ borderRadius: round }}
              transition={WALK}>
              <div inert={at !== i} className="size-full">
                <span className="absolute top-5 left-16 text-[24px] leading-9 font-semibold tracking-[-0.5px]">{page.name}</span>
                <div className="absolute inset-x-6 top-[76px]">{page.content}</div>
              </div>
              {at === null && (
                <button
                  ref={el => {
                    doors.current[i] = el;
                  }}
                  type="button"
                  aria-label={`Go to ${page.name}`}
                  onClick={e => {
                    walk(i, e);
                    onPage?.(page.name);
                  }}
                  className="dl-focus-ring absolute inset-0"
                  style={{ borderRadius: round }}
                />
              )}
            </motion.section>
          ))}
        </motion.div>
        <motion.button
          ref={back}
          type="button"
          aria-label="All pages"
          onClick={e => walk(null, e)}
          disabled={at === null}
          className="dl-focus-ring absolute top-5 left-5 grid size-9 grid-cols-[7px_7px] place-content-center gap-[3px] rounded-[12px] bg-dl-inverse"
          initial={false}
          animate={{ opacity: at === null ? 0 : 1, scale: at === null ? 0.4 : 1 }}
          transition={{ duration: 0.2 }}>
          {[0, 1, 2, 3].map(i => (
            <span key={i} className="size-[7px] rounded-[2.5px] bg-dl-canvas" />
          ))}
        </motion.button>
      </div>
    </MotionConfig>
  );
}

const PLANS = [
  ["9:00", "Water the ferns"],
  ["11:30", "Call the printer"],
  ["15:00", "Walk with Ana"],
];
const WEEK = [40, 62, 30, 74, 52, 66, 46];

export const DEFAULT_PAGES: readonly StepBackPage[] = [
  {
    name: "Today",
    content: PLANS.map(([time, plan]) => (
      <span key={time} className="flex h-12 items-center gap-5 text-[17px]">
        <span className="w-12 text-dl-ink-faint tabular-nums">{time}</span>
        <span className="font-medium">{plan}</span>
      </span>
    )),
  },
  {
    name: "People",
    content: (
      <div className="grid grid-cols-3 gap-y-3">
        {["Mina", "Omar", "Ana", "Jun", "Elin", "Theo"].map(name => (
          <span key={name} className="flex flex-col items-center gap-1 text-[14px]">
            <Face name={name} size={46} />
            {name}
          </span>
        ))}
      </div>
    ),
  },
  {
    name: "Money",
    content: (
      <>
        <span className="text-[42px] leading-[50px] font-semibold tracking-[-1.4px]">€3,180</span>
        <div className="mt-6 flex h-[74px] items-end gap-3">
          {WEEK.map((high, i) => (
            <span key={i} className="flex-1 rounded-[7px]" style={{ height: high, background: i === 3 ? HUES[0] : "var(--dl-border-strong)" }} />
          ))}
        </div>
      </>
    ),
  },
  {
    name: "Notes",
    content: (
      <p className="text-[18px] leading-[29px]">
        Ask about the second key. Buy the thick paper, not the glossy one. The blue door sticks when it rains.
      </p>
    ),
  },
];
