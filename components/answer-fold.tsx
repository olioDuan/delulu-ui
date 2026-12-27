"use client";

import { animate, useMotionValue, useMotionValueEvent, type AnimationPlaybackControls } from "motion/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface AnswerFoldItem {
  id: string;
  question: string;
  answer: ReactNode;
}

export interface AnswerFoldProps {
  items: AnswerFoldItem[];
  /** The open item, or null. Leave out to let the component keep it. */
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (next: string | null) => void;
  className?: string;
}

const GROWN = 21 / 19;
const FADE = 0.4;
const SLIDE = 12;

type Pose = { open: number; dim: number };
const REST: Pose = { open: 0, dim: 0 };

function poseFor(id: string, openId: string | null): Pose {
  return { open: id === openId ? 1 : 0, dim: openId !== null && id !== openId ? 1 : 0 };
}

function between(from: Pose, to: Pose, p: number): Pose {
  if (p >= 1) return to;
  return { open: from.open + (to.open - from.open) * p, dim: from.dim + (to.dim - from.dim) * p };
}

function look(shade: Pose, shape: Pose, reduced: boolean) {
  return {
    track: { gridTemplateRows: `${shape.open}fr` },
    question: {
      transform: shape.open ? `scale(${1 + shape.open * (GROWN - 1)})` : "",
      opacity: shade.dim ? String(1 - FADE * shade.dim) : "",
    },
    bar: {
      transform: shape.open && !reduced ? `rotate(${shape.open * 90}deg)` : "",
      opacity: reduced ? String(1 - shade.open) : "",
    },
    answer: {
      transform: shape.open < 1 && !reduced ? `translateY(${(shape.open - 1) * SLIDE}px)` : "",
      opacity: String(shade.open),
    },
  };
}

export function AnswerFold({ items, value, defaultValue = null, onValueChange, className }: AnswerFoldProps) {
  const uid = useId();
  const [own, setOwn] = useState(defaultValue);
  const openId = value === undefined ? own : value;
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);

  const [first] = useState(() => openId);
  const from = useRef(new Map<string, Pose>());
  const to = useRef(new Map(items.map((item) => [item.id, poseFor(item.id, openId)])));
  const progress = useMotionValue(1);
  const run = useRef<AnimationPlaybackControls | null>(null);
  const still = useRef(reduced);

  const poseAt = useCallback((id: string, p: number) => {
    const target = to.current.get(id) ?? REST;
    return between(from.current.get(id) ?? target, target, p);
  }, []);

  const paint = useCallback(() => {
    for (const row of (root.current?.children ?? []) as HTMLCollectionOf<HTMLElement>) {
      const id = row.dataset.foldRow!;
      const target = to.current.get(id) ?? REST;
      const shade = poseAt(id, progress.get());
      const style = look(shade, still.current ? target : shade, still.current);
      for (const [name, value] of Object.entries(style)) {
        Object.assign(row.querySelector<HTMLElement>(`[data-fold-${name}]`)!.style, value);
      }
      const panel = row.querySelector<HTMLElement>("[data-fold-panel]")!;
      if (shade.open === 0 && target.open === 0) panel.setAttribute("hidden", "until-found");
      else panel.removeAttribute("hidden");
    }
  }, [poseAt, progress]);

  useMotionValueEvent(progress, "change", paint);

  const ids = items.map((item) => item.id).join("\n");
  useLayoutEffect(() => {
    still.current = reduced;
    const next = new Map(ids.split("\n").map((id) => [id, poseFor(id, openId)]));
    const moved = [...next].some(([id, pose]) => {
      const last = to.current.get(id);
      return !last || last.open !== pose.open || last.dim !== pose.dim;
    });
    if (!moved) return paint();

    run.current?.stop();
    const p = progress.get();
    from.current = new Map([...next].map(([id]) => [id, to.current.has(id) ? poseAt(id, p) : next.get(id)!]));
    to.current = next;
    progress.jump(0);
    paint();
    run.current = animate(progress, 1, { duration: openId === null || reduced ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL });
  }, [ids, openId, reduced, paint, poseAt, progress]);

  useEffect(() => () => run.current?.stop(), []);

  const select = useCallback(
    (next: string | null) => {
      setOwn(next);
      onValueChange?.(next);
    },
    [onValueChange],
  );

  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => {
      const answers = [...el.children].map((row) => row.querySelector<HTMLElement>("[data-fold-answer]")!);
      el.style.setProperty("--fold-room", `${Math.max(0, ...answers.map((answer) => answer.offsetHeight))}px`);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    let width = el.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      measure();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [items]);

  useEffect(() => {
    const el = root.current!;
    const found = (event: Event) => {
      const row = ([...el.children] as HTMLElement[]).find((child) => child.contains(event.target as Node));
      if (row && row.dataset.foldRow !== openId) select(row.dataset.foldRow!);
    };
    el.addEventListener("beforematch", found);
    return () => el.removeEventListener("beforematch", found);
  }, [openId, select]);

  return (
    <div ref={root} className={cn("flex w-full flex-col gap-1.5", className)}>
      {items.map((item, i) => {
        const open = item.id === openId;
        const initial = poseFor(item.id, first);
        const style = look(initial, initial, false);
        return (
          <div key={item.id} data-fold-row={item.id}>
            <h3>
              <button
                type="button"
                id={`${uid}q${i}`}
                aria-expanded={open}
                aria-controls={`${uid}a${i}`}
                onClick={() => select(open ? null : item.id)}
                className="group relative flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 py-2 text-left outline-none"
              >
                <span
                  aria-hidden="true"
                  data-focus=""
                  className="pointer-events-none absolute -inset-x-1 inset-y-1 rounded-[8px] outline-dl-ink-primary group-focus-visible:outline-2"
                />
                <span
                  data-fold-question=""
                  style={style.question}
                  className="block max-w-[calc((100%_-_40px)*19/21)] origin-left text-[19px] leading-[23px] font-semibold tracking-[-0.4px] text-dl-ink-primary"
                >
                  {item.question}
                </span>
                <svg
                  aria-hidden="true"
                  width="28"
                  height="28"
                  viewBox="0 0 28 28"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  className="shrink-0 text-dl-ink-primary"
                >
                  <path d="M6 14H22" />
                  <path data-fold-bar="" d="M14 6V22" style={{ ...style.bar, transformOrigin: "14px 14px" }} />
                </svg>
              </button>
            </h3>
            <div data-fold-track="" style={style.track} className="grid">
              <div className="min-h-0 overflow-clip">
                <div data-fold-panel="" id={`${uid}a${i}`} role="region" aria-labelledby={`${uid}q${i}`} className="min-h-[var(--fold-room)]">
                  <div
                    data-fold-answer=""
                    style={style.answer}
                    className="max-w-[300px] pb-2.5 text-[17px] leading-[26px] text-dl-ink-secondary"
                  >
                    {item.answer}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
