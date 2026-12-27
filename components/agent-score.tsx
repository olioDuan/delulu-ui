"use client";

import { AnimatePresence, animate, motion, motionValue, useMotionValueEvent, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { HUES, deep, pale } from "@/lib/hues";
import { EASE_ENTER, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ScorePart {
  agent: string;
  /** Seconds from the start of the run. */
  start: number;
  end: number;
  /** What the agent is doing, in a few words. */
  text: string;
  /** The part that handed it over, by its place in the list. */
  from?: number;
}

export interface AgentScoreProps {
  /** Top to bottom. */
  agents?: readonly string[];
  parts?: readonly ScorePart[];
  /** Seconds of the run played per second. 0 leaves the playhead where it is. */
  speed?: number;
  defaultTime?: number;
  onSeek?: (time: number) => void;
}

export const DEFAULT_AGENTS = ["Planner", "Writer", "Checker"];
export const DEFAULT_PARTS: readonly ScorePart[] = [
  { agent: "Planner", start: 0, end: 15, text: "Splitting the launch in three" },
  { agent: "Writer", start: 13, end: 32, text: "Drafting the announcement", from: 0 },
  { agent: "Checker", start: 30, end: 46, text: "Checking 12 links", from: 1 },
  { agent: "Writer", start: 45, end: 55, text: "Fixing two dead links", from: 2 },
  { agent: "Planner", start: 53, end: 60, text: "Booking Tuesday, 9 am", from: 3 },
];

const W = 336;
const TOP = 84;
const LANE = 52;
const BAR = 34;
const COLORS = [HUES[3], HUES[0], HUES[1], HUES[2]];
const clock = (time: number) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, "0")}`;

export function AgentScore({ agents = DEFAULT_AGENTS, parts = DEFAULT_PARTS, speed = 9, defaultTime = 0, onSeek }: AgentScoreProps) {
  const reduced = useReducedMotion();
  const length = Math.max(1, ...parts.map(part => part.end));
  const [time] = useState(() => motionValue(speed && !defaultTime ? 0 : defaultTime));
  const [second, setSecond] = useState(Math.floor(time.get()));
  const [playing, setPlaying] = useState(speed > 0);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; time: number; moved: boolean } | null>(null);
  const [held, setHeld] = useState(false);

  useMotionValueEvent(time, "change", value => setSecond(Math.min(Math.floor(value + 1e-6), length)));

  useEffect(() => {
    if (!playing || !speed) return;
    if (reduced) return time.set(length);
    const run = animate(time, length, { duration: Math.max(0, length - time.get()) / speed, ease: "linear", onComplete: () => setPlaying(false) });
    return () => run.stop();
  }, [playing, speed, length, reduced, time]);

  const xOf = (value: number) => (value / length) * W;
  const yOf = (agent: string) => TOP + agents.indexOf(agent) * LANE + LANE / 2;
  const hueOf = (agent: string) => COLORS[Math.max(0, agents.indexOf(agent)) % COLORS.length];
  const bottom = TOP + agents.length * LANE;
  const height = bottom + 62;

  const active = parts.filter(part => second >= part.start && (second < part.end || (second >= length && part.end >= length))).reverse();
  const lead = active[0];

  function seek(value: number, animated = false) {
    setPlaying(false);
    const goal = Math.min(length, Math.max(0, value));
    time.stop();
    if (animated && !reduced) animate(time, goal, { type: "spring", visualDuration: 0.35, bounce: 0 });
    else time.set(goal);
    onSeek?.(goal);
  }
  const localX = (event: { clientX: number }) => {
    const box = root.current!.getBoundingClientRect();
    return (event.clientX - box.left) / (box.width / W || 1);
  };
  function grab(event: ReactPointerEvent<HTMLElement>, onHead: boolean) {
    if (event.button !== 0) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    event.stopPropagation();
    const x = localX(event);
    if (!onHead) seek((x / W) * length, true);
    drag.current = { x, time: onHead ? time.get() : (x / W) * length, moved: false };
    setPlaying(false);
    setHeld(true);
  }
  function pull(event: ReactPointerEvent) {
    const at = drag.current;
    if (!at) return;
    const x = localX(event);
    if (!at.moved && Math.abs(x - at.x) < 2) return;
    at.moved = true;
    seek(at.time + ((x - at.x) / W) * length);
  }
  function drop() {
    drag.current = null;
    setHeld(false);
  }
  function key(event: KeyboardEvent) {
    const step = event.shiftKey ? 5 : 1;
    const now = Math.round(time.get());
    const goal = event.key === "ArrowRight" || event.key === "ArrowUp" ? now + step : event.key === "ArrowLeft" || event.key === "ArrowDown" ? now - step
      : event.key === "Home" ? 0 : event.key === "End" ? length : null;
    if (goal !== null) seek(goal);
    else if (event.key === " ") {
      if (!playing && time.get() >= length) time.set(0);
      setPlaying(!playing);
    } else return;
    event.preventDefault();
  }
  const grip = { onPointerMove: pull, onPointerUp: drop, onPointerCancel: drop };
  const headX = useTransform(time, value => xOf(value));
  const pillX = useTransform(headX, x => Math.min(W - 31, Math.max(31, x)) - 31);

  return (
    <div ref={root} role="group" aria-label="Run" data-agent-score="" className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height }}
      onReset={() => { time.set(0); setPlaying(speed > 0); }}>
      <div className="absolute inset-x-0 top-0 grid h-[30px] overflow-hidden text-[22px] leading-[30px] font-semibold tracking-[-0.5px] whitespace-nowrap">
        <AnimatePresence initial={false}>
          <motion.span key={lead ? parts.indexOf(lead) : "none"} className="col-start-1 row-start-1" initial={{ opacity: 0, y: reduced ? 0 : 14 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduced ? 0 : -12, transition: { duration: T_EXIT } }} transition={{ duration: T_ENTER, ease: EASE_ENTER }}>{lead?.text}</motion.span>
        </AnimatePresence>
      </div>
      <div className="absolute inset-x-0 top-[36px] flex h-5 gap-3.5 text-[14px] leading-5 text-dl-ink-muted">
        {agents.map(agent => {
          const on = active.some(part => part.agent === agent);
          return (
            <span key={agent} className="flex items-center gap-1.5" style={{ color: on ? "var(--dl-ink-primary)" : undefined, opacity: on ? 1 : 0.55, transition: "opacity var(--dl-motion-enter), color var(--dl-motion-enter)" }}>
              <span aria-hidden="true" className="h-[7px] rounded-full" style={{ width: on ? 16 : 7, background: on ? hueOf(agent) : "var(--dl-border-strong)", transition: reduced ? "none" : "width var(--dl-motion-micro), background-color var(--dl-motion-enter)" }} />
              {agent}
            </span>
          );
        })}
      </div>

      <div className="absolute inset-x-0 cursor-pointer touch-none" style={{ top: TOP - 6, height: agents.length * LANE + 12 }} onPointerDown={event => grab(event, false)} {...grip} />
      <svg aria-hidden="true" width={W} height={height} fill="none" className="pointer-events-none absolute inset-0 overflow-visible">
        {Array.from({ length: Math.floor(length / 10) + 1 }, (_, i) => (
          <path key={i} d={`M${Math.min(W - 1, Math.max(1, xOf(i * 10)))} ${bottom + 4}v${i % 3 ? 5 : 9}`} stroke="var(--dl-border-strong)" strokeWidth="1.5" strokeLinecap="round" />
        ))}
        {parts.map((part, i) => {
          const source = part.from === undefined ? undefined : parts[part.from];
          return source && <Handoff key={i} time={time} at={part.start} x={xOf(part.start)} from={yOf(source.agent)} to={yOf(part.agent)} hue={hueOf(source.agent)} />;
        })}
      </svg>
      {parts.map((part, i) => (
        <Bar key={i} part={part} hue={hueOf(part.agent)} left={xOf(part.start) + 1} width={xOf(part.end - part.start) - 2} top={yOf(part.agent) - BAR / 2} time={time}
          name={parts.findIndex(other => other.agent === part.agent) === i ? part.agent : ""} />
      ))}

      <motion.span aria-hidden="true" className="pointer-events-none absolute left-0 w-[2.5px] rounded-full bg-dl-inverse" style={{ x: headX, marginLeft: -1.25, top: TOP - 4, height: agents.length * LANE + 26 }} />
      <motion.button type="button" role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={length} aria-valuenow={second} aria-valuetext={`${clock(second)}${lead ? `, ${lead.agent}: ${lead.text}` : ""}`} onPointerDown={event => grab(event, true)} {...grip} onKeyDown={key}
        className="dl-focus-ring-offset absolute left-0 grid h-9 w-[62px] touch-none cursor-grab place-items-center rounded-full bg-dl-inverse text-[15px] leading-5 font-semibold text-dl-ink-inverse active:cursor-grabbing"
        style={{ x: pillX, top: bottom + 18, scale: held && !reduced ? 1.06 : 1, transition: "scale var(--dl-motion-press)" }}>
        <span className="tabular-nums">{clock(second)}</span>
      </motion.button>
    </div>
  );
}

function Bar({ part, hue, left, width, top, time, name }: { part: ScorePart; hue: string; left: number; width: number; top: number; time: MotionValue<number>; name: string }) {
  const clipPath = useTransform(time, value => `inset(0 ${(100 * (1 - Math.min(1, Math.max(0, (value - part.start) / (part.end - part.start))))).toFixed(2)}% 0 0)`);
  const label = "absolute inset-y-0 left-3.5 flex items-center text-[14px] leading-5 font-semibold whitespace-nowrap";
  return (
    <div aria-hidden="true" className="pointer-events-none absolute overflow-hidden rounded-full" style={{ left, width, top, height: BAR, background: pale(hue, 26) }}>
      {name && <span className={label} style={{ color: `color-mix(in srgb, ${hue} 70%, var(--dl-ink-primary))` }}>{name}</span>}
      <motion.div className="absolute inset-0" style={{ clipPath, background: deep(hue, 96) }}>
        {name && <span className={`${label} text-white`}>{name}</span>}
      </motion.div>
    </div>
  );
}

function Handoff({ time, at, x, from, to, hue }: { time: MotionValue<number>; at: number; x: number; from: number; to: number; hue: string }) {
  const down = Math.sign(to - from);
  const d = `M${x - 5} ${from + (down * BAR) / 2 - down * 4}C${x - 5} ${from + down * 34} ${x + 13} ${to - down * 36} ${x + 13} ${to - (down * BAR) / 2 + down * 4}`;
  const pathLength = useTransform(time, [at - 1.4, at + 0.4], [0, 1]);
  const opacity = useTransform(time, [at - 1.4, at - 1.2], [0, 1]);
  return (
    <g strokeLinecap="round" strokeWidth="3.5">
      <path d={d} stroke={pale(hue, 26)} />
      <motion.path d={d} stroke={hue} style={{ pathLength, opacity }} />
    </g>
  );
}
