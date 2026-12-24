"use client";

import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

type Branch = { name: string; title: string };
export interface BranchTrackProps {
  main?: string;
  branches: readonly [Branch, Branch];
  onMergeChange?: (branch: string | null) => void;
}

const AIM_DWELL = 280;

const lanes = [
  { y: 84, start: 48, end: 252, dots: [104, 152, 204, 252],
    path: "M48 44 C68 44 60 84 86 84 H252", arc: "M252 84 C276 84 268 44 296 44" },
  { y: 124, start: 108, end: 276, dots: [164, 220, 276],
    path: "M108 44 C130 44 120 124 146 124 H276", arc: "M276 124 C302 124 282 44 306 44" },
];

export function BranchTrack({ main = "main", branches, onMergeChange }: BranchTrackProps) {
  const reduce = useReducedMotion();
  const [selected, select] = useState<number | null>(null);
  const [merged, setMerged] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const action = useRef<HTMLButtonElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const cancelHover = () => clearTimeout(pending.current);
  useEffect(() => cancelHover, []);

  const fade = (show: boolean) => ({
    duration: show && !reduce ? T_ENTER : T_EXIT, ease: show ? EASE_ENTER : EASE_EXIT,
  });
  const arrival = merged && !reduce ? T_TRAVEL : 0;
  const draw = (show: boolean, delay = 0) => ({
    animate: reduce ? { opacity: +show, pathLength: 1 } : { opacity: 1, pathLength: +show },
    transition: reduce ? { ...fade(show), pathLength: { duration: 0 } }
      : { duration: show ? T_TRAVEL : T_EXIT, ease: EASE_TRAVEL, delay },
  });
  function toggleMerge() {
    if (selected === null) return;
    cancelHover();
    setMerged(!merged);
    onMergeChange?.(merged ? null : branches[selected].name);
  }
  function reset() {
    cancelHover();
    if (merged) onMergeChange?.(null);
    setMerged(false);
    select(null);
  }
  function aimingAtMerge(x: number, y: number) {
    const from = origin.current, to = action.current?.getBoundingClientRect();
    if (!from || !to || y >= to.top || y <= from.y) return false;
    const t = (y - from.y) / (to.top - from.y);
    return x >= from.x + (to.left - from.x) * t && x <= from.x + (to.right - from.x) * t;
  }
  function preview(index: number, at?: { x: number; y: number }) {
    if (merged || selected === index) return;
    cancelHover();
    if (selected === 0 && index === 1) {
      const aiming = !!at && aimingAtMerge(at.x, at.y);
      pending.current = setTimeout(() => select(index), aiming ? AIM_DWELL : T_PRESS * 1000);
    } else select(index);
  }

  return (
    <div role="group" aria-label="Branch history" data-branch-track="" onReset={reset}
      className="relative h-[204px] w-[360px] select-none font-sans text-[13px] leading-4 font-medium text-dl-ink-primary"
      onPointerMove={event => {
        if (!(event.target as Element).closest('[data-lane="1"]')) origin.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerLeave={event => {
        cancelHover();
        origin.current = null;
        if (!merged && event.pointerType !== "touch" && !event.currentTarget.matches(":focus-within")) select(null);
      }}
      onBlur={event => {
        if (!merged && !event.currentTarget.contains(event.relatedTarget)) select(null);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && selected !== null) {
          event.stopPropagation();
          buttons.current[selected]?.focus({ preventScroll: true });
          reset();
        } else if (!merged && ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(event.key)) {
          event.preventDefault();
          const next = selected === 0 ? 1 : 0;
          buttons.current[next]?.focus({ preventScroll: true });
          select(next);
        }
      }}>
      <svg aria-hidden="true" width="360" height="150" fill="none" stroke="currentColor" strokeWidth="2">
        <motion.g initial={false} animate={{ opacity: selected === null || merged ? 1 : 0.22 }}
          transition={fade(selected === null || merged)}>
          <path d="M8 44H292" />
          {[8, 48, 108, 190].map(x => <circle key={x} cx={x} cy="44" r="5.5" fill="currentColor" />)}
          <motion.circle cx="292" cy="44" r="5.5" fill="currentColor" initial={false}
            animate={{ opacity: +!merged }} transition={fade(!merged)} />
        </motion.g>
        {lanes.map(({ path, dots, y, arc }, i) => {
          const active = selected === i;
          const bright = active || selected === null;
          return (
            <motion.g key={y} initial={false} animate={{ opacity: bright ? 1 : 0.22 }} transition={fade(bright)}>
              <motion.path d={path} initial={false} animate={{ strokeWidth: active ? 3 : 2 }}
                transition={{ duration: reduce ? 0 : T_PRESS }} />
              <motion.path d={arc} strokeWidth="3" initial={false} {...draw(active && merged)} />
              {dots.map((x, j) => (
                <g key={x}>
                  <circle cx={x} cy={y} r="5.5" fill="var(--dl-ink-inverse)" />
                  <motion.circle cx={x} cy={y} r="5.5" stroke="none" fill="currentColor" initial={false}
                    animate={{ opacity: +active }}
                    transition={{ ...fade(active), delay: active && !reduce ? j * 0.045 : 0 }} />
                </g>
              ))}
            </motion.g>
          );
        })}
        <motion.path d="M292 44H344" initial={false} {...draw(merged, arrival)} />
        <motion.g initial={false} animate={{ opacity: +merged, scale: reduce || merged ? 1 : 0 }}
          style={{ transformOrigin: "306px 44px" }}
          transition={{ ...fade(merged), delay: arrival,
            scale: reduce ? { duration: 0 } : merged ? { delay: arrival, duration: T_MICRO, ease: easeMicro } : fade(false) }}>
          <circle cx="306" cy="44" r="9" fill="var(--dl-status-success)" stroke="none" />
          <path d="M302 44l3 2.8 5-5.6" stroke="white" strokeLinecap="round" strokeLinejoin="round" />
        </motion.g>
      </svg>
      <motion.span className="absolute top-9 left-[308px]" initial={false}
        onPointerMove={() => { if (!merged) select(null); }}
        animate={{ opacity: merged ? 0 : selected === null ? 1 : 0.3 }} transition={fade(!merged)}>
        {main}
      </motion.span>
      {lanes.map(({ y, start, end }, i) => {
        const active = selected === i;
        const showTitle = active && !merged;
        return (
          <div key={y}>
            <button type="button" ref={node => { buttons.current[i] = node; }} data-lane={i} aria-pressed={active} aria-disabled={merged}
              tabIndex={!merged && (selected ?? 0) === i ? 0 : -1}
              className="dl-focus-ring absolute right-2 h-11 cursor-pointer rounded-[10px] text-left aria-disabled:cursor-default"
              style={{ left: start, top: y - 22, paddingLeft: end + 16 - start }}
              onPointerEnter={e => { if (e.pointerType !== "touch") preview(i, { x: e.clientX, y: e.clientY }); }}
              onPointerMove={e => { if (!e.isTrusted || i === 1) preview(i, { x: e.clientX, y: e.clientY }); }}
              onPointerLeave={cancelHover}
              onFocus={() => { if (!merged) select(i); }}
              onClick={() => { if (!merged) select(i); }}>
              <motion.span initial={false} className={active ? "inline-block font-semibold" : "inline-block"}
                animate={{ opacity: active && merged ? 0 : active || selected === null ? 1 : 0.3,
                  x: i === 0 && merged && !active ? 32 : 0 }}
                transition={{ ...fade(!merged), x: { duration: reduce ? 0 : T_PRESS } }}>{branches[i].name}</motion.span>
            </button>
            <motion.span aria-hidden={!showTitle} initial={false} animate={{ opacity: +showTitle }}
              transition={fade(showTitle)}
              className="absolute top-[175.5px] left-0 max-w-[240px] truncate text-base leading-[21px] font-semibold">
              {branches[i].title}
            </motion.span>
          </div>
        );
      })}
      <button type="button" ref={action} onClick={toggleMerge} disabled={selected === null}
        aria-hidden={selected === null} aria-label={merged ? "Undo" : "Merge"}
        className="dl-focus-ring absolute top-[164px] right-2 h-11 w-[100px] cursor-pointer rounded-full transition-transform duration-dl-press ease-dl-press active:scale-[.97] disabled:pointer-events-none motion-reduce:transition-none motion-reduce:active:scale-100">
        <motion.span aria-hidden initial={false} animate={{ opacity: +(selected !== null && !merged) }}
          transition={{ ...fade(selected !== null && !merged), delay: !merged && selected !== null ? T_EXIT / 2 : 0 }}
          className="absolute inset-x-0 top-1 flex h-9 items-center justify-center gap-[7px] rounded-full bg-dl-inverse text-[15px] font-semibold text-dl-ink-inverse">
          <span className="size-[15px] bg-current" style={{ mask: "url(/branch-track/merge.svg) center no-repeat" }} />
          Merge
        </motion.span>
        <motion.span aria-hidden initial={false} animate={{ opacity: +merged }} transition={{ ...fade(merged), delay: merged ? T_EXIT : 0 }}
          className="absolute inset-y-0 right-0 flex items-center text-sm text-dl-ink-secondary">Undo</motion.span>
      </button>
      <span role="status" className="sr-only">
        {selected !== null && (merged ? `${branches[selected].name} merged into ${main}` : branches[selected].title)}
      </span>
    </div>
  );
}
