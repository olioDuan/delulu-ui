import { useEffect, useRef, useState } from "react";
import {
  T_EXIT,
  T_PRESS,
  T_TRAVEL,
  bezier,
  EASE_PRESS,
  travelEase,
} from "@/lib/motion-tokens";

export type Action = {
  id: string;
  label: string;
  icon?: "copy" | "email";
  feedbackLabel?: string;
  announcement?: string;
};

const pressEase = bezier(EASE_PRESS);
const travel = T_TRAVEL * 1000;
const press = T_PRESS * 1000;
const returnAt = press + travel + 120;
const copyReturn = travel + 1000;

type Run = { item: Action; start: number; again: boolean };
const swaps = (item: Action) => !!item.feedbackLabel || item.icon === "copy";
const lengthOf = (item: Action) =>
  swaps(item)
    ? copyReturn + travel
    : item.icon === "email"
      ? returnAt + travel
      : 0;

export function useFeedback() {
  const [elapsed, setElapsed] = useState<Record<string, number>>({});
  const [announcement, say] = useState("");
  const runs = useRef(new Map<string, Run>());
  const frame = useRef(0);
  const speech = useRef(0);
  const timer = useRef(0);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(speech.current);
      window.clearTimeout(timer.current);
    },
    [],
  );

  function tick(now: number) {
    const next: Record<string, number> = {};
    for (const [id, run] of runs.current) {
      let at = Math.max(0, now - run.start);
      if (at >= lengthOf(run.item)) {
        if (!run.again) {
          runs.current.delete(id);
          continue;
        }
        run.start = now;
        run.again = false;
        at = 0;
      }
      next[id] = at;
    }
    setElapsed(next);
    frame.current = runs.current.size ? requestAnimationFrame(tick) : 0;
  }

  function play(item: Action) {
    window.clearTimeout(timer.current);
    say("");
    cancelAnimationFrame(speech.current);
    speech.current = requestAnimationFrame(() =>
      say(item.announcement ?? item.label),
    );
    if (!lengthOf(item)) return;
    const now = performance.now();
    const run = runs.current.get(item.id);
    if (!run) runs.current.set(item.id, { item, start: now, again: false });
    else {
      const at = now - run.start;
      if (!swaps(item)) run.again = at >= returnAt;
      else if (at >= copyReturn)
        run.start = now - Math.max(0, copyReturn + travel - at);
      else if (at > travel) run.start = now - travel;
    }
    if (!frame.current) frame.current = requestAnimationFrame(tick);
  }

  function settle(closing: boolean) {
    const now = performance.now();
    for (const run of runs.current.values()) {
      run.again = false;
      const at = now - run.start;
      if (swaps(run.item) && at < copyReturn)
        run.start = now - copyReturn - Math.max(0, travel - at);
    }
    window.clearTimeout(timer.current);
    if (closing && runs.current.size)
      timer.current = window.setTimeout(() => {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        runs.current.clear();
        setElapsed({});
      }, T_EXIT * 1000);
  }
  return { elapsed, play, settle, announcement };
}

export function ActionFace({
  item,
  elapsed,
  reduced,
  copy,
}: {
  item: Action;
  elapsed: number;
  reduced: boolean;
  copy: boolean;
}) {
  const progress = travelEase(
    Math.min(elapsed, copyReturn + travel - elapsed) / travel,
  );
  const returning = elapsed >= returnAt;
  const flight = returning
    ? travelEase((elapsed - returnAt) / travel) - 1
    : travelEase((elapsed - press) / travel);
  const fold = returning ? 0 : pressEase(elapsed / press);
  const slide = (y: number) =>
    reduced ? undefined : `translateY(${100 * y}%)`;
  return (
    <>
      {item.feedbackLabel ? (
        <span className="relative block h-5 min-w-0 flex-1 overflow-hidden leading-5">
          <span
            className="block truncate"
            style={{ transform: slide(-progress), opacity: 1 - progress }}
          >
            {item.label}
          </span>
          <span
            aria-hidden
            className="absolute inset-0 truncate"
            style={{ transform: slide(1 - progress), opacity: progress }}
          >
            {item.feedbackLabel}
          </span>
        </span>
      ) : (
        item.label
      )}
      {item.icon && (
        <svg
          aria-hidden
          width="16"
          height="16"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          className={copy ? "" : "text-zinc-500"}
          overflow={item.icon === "copy" ? "visible" : "hidden"}
        >
          {item.icon === "copy" ? (
            <>
              <path
                d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"
                opacity={1 - progress}
                transform={
                  reduced
                    ? undefined
                    : `translate(9 9) scale(${1 - progress}) translate(-9 -9)`
                }
              />
              <rect
                x="8"
                y="8"
                width="14"
                height="14"
                rx="2"
                opacity={1 - progress}
                transform={
                  reduced
                    ? undefined
                    : `translate(${6 * progress} ${-6 * progress})`
                }
              />
              <path
                d="M4 12l5 5L20 6"
                pathLength={1}
                strokeDasharray={1}
                strokeDashoffset={reduced ? 0 : 1 - progress}
                opacity={progress}
              />
            </>
          ) : (
            <g
              opacity={reduced ? 1 - Math.abs(flight) : 1}
              transform={reduced ? undefined : `translate(${24 * flight} 0)`}
            >
              <rect x="2" y="7" width="20" height="13" rx="2" />
              <path d="M2 8l10 7 10-7" />
              <path
                d="M2 8l10 -7 10 7"
                opacity={reduced ? 1 - fold : 1}
                transform={
                  reduced
                    ? undefined
                    : `translate(0 8) scale(1 ${1 - 2 * fold}) translate(0 -8)`
                }
              />
            </g>
          )}
        </svg>
      )}
    </>
  );
}
