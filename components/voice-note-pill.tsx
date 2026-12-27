"use client";

import { Play, Trash2 } from "lucide-react";
import { animate, AnimatePresence, motion, useMotionValue } from "motion/react";
import { Fragment, useEffect, useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const SAMPLE = 56;
const BARS = 34;
const CANCEL = 80;
const HOLD_PITCH = 5.6;
const PLAY_PITCH = 4.75;
const TRASH_X = 240.5;
const STAGGER = 0.006;
const FLIGHT = T_TRAVEL - (BARS - 1) * STAGGER;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const level = (n: number) => 5 + 25 * Math.abs(Math.sin(n * 1.31) * Math.cos(n * 0.39));

function Readout({ ms, reduced }: { ms: number; reduced: boolean }) {
  const seconds = Math.floor(ms / 1000);
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return (
    <span aria-hidden className="flex overflow-hidden tabular-nums">
      {[...time].map((char, index) => (
        <span className="relative grid" key={time.length - index}>
          <AnimatePresence initial={false}>
            <motion.span key={char} className="col-start-1 row-start-1"
              initial={{ opacity: 0, y: reduced ? 0 : "80%" }}
              animate={{ opacity: 1, y: "0%" }}
              exit={{ opacity: 0, y: reduced ? 0 : "-80%" }}
              transition={{ duration: T_PRESS }}>
              {char}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

export interface VoiceNotePillProps {
  transcript?: string;
  minHoldMs?: number;
  onRecord?: (durationMs: number) => void;
  onDelete?: () => void;
}

export function VoiceNotePill({
  transcript = "Can we move the review to Thursday, I need one more day with the numbers.",
  minHoldMs = 350,
  onRecord,
  onDelete,
}: VoiceNotePillProps) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<"idle" | "holding" | "ready" | "playing" | "deleting">("idle");
  const [binned, setBinned] = useState(false);
  const emptying = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [swipe, setSwipe] = useState(0);
  const hold = useRef<{ id: number | "key"; x: number; start: number } | null>(null);
  const scrub = useRef<{ id: number; position: number; playing: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const playPress = useRef(false);
  const offset = useMotionValue(0);
  const idle = phase === "idle";
  const holding = phase === "holding";
  const playing = phase === "playing";
  const player = playing || phase === "ready";
  const deleting = phase === "deleting";
  const up = player || deleting;
  const sampled = player || binned;
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const progress = duration ? position / duration : 0;
  const sample = Math.floor(duration / SAMPLE);
  const activeWord = playing || position > 0 ? Math.min(words.length - 1, Math.floor(progress * words.length + 1e-8)) : -1;
  const travel = { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL };
  const fade = (show: boolean) => ({
    initial: false as const, animate: { opacity: Number(show) },
    transition: { duration: show && !reduced ? T_ENTER : T_EXIT },
  });

  useEffect(() => () => clearTimeout(emptying.current), []);

  const limit = player ? duration : 0;
  useEffect(() => {
    if (!holding && !playing) return;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (hold.current) setDuration(now - hold.current.start);
      else if (playing) {
        const delta = now - previous;
        setPosition(p => Math.min(limit, p + delta));
      }
      previous = now;
    }, SAMPLE);
    return () => clearInterval(timer);
  }, [holding, playing, limit]);

  function release(cancel = false) {
    const gesture = hold.current;
    if (!gesture) return;
    hold.current = null;
    const ms = performance.now() - gesture.start;
    animate(offset, 0, { type: "spring", stiffness: 490, damping: 34, velocity: offset.getVelocity() });
    setSwipe(0);
    if (cancel || ms < minHoldMs) return setPhase("idle");
    setDuration(ms);
    setPhase("ready");
    onRecord?.(ms);
  }

  function start(id: number | "key", x: number) {
    if (hold.current || player) return;
    clearTimeout(emptying.current);
    setBinned(false);
    hold.current = { id, x, start: performance.now() };
    setPosition(0);
    setDuration(0);
    setPhase("holding");
  }

  function drag(fraction: number) {
    setSwipe(clamp(fraction));
    offset.set(reduced ? 0 : -5 * clamp(fraction));
    if (fraction >= 1) release(true);
  }

  function discard(trusted: boolean) {
    if (!player) return;
    scrub.current = null;
    flushSync(() => {
      setBinned(true);
      setPhase("deleting");
    });
    if (trusted) button.current?.focus({ preventScroll: true });
    onDelete?.();
    clearTimeout(emptying.current);
    emptying.current = setTimeout(() => {
      setPhase("idle");
      setPosition(0);
    }, T_TRAVEL * 1000);
  }

  function reset() {
    clearTimeout(emptying.current);
    release(true);
    scrub.current = null;
    setPhase("idle");
  }

  function seek(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setPosition(duration * clamp((e.clientX - rect.left) / rect.width));
  }

  function endScrub(cancel: boolean) {
    const gesture = scrub.current;
    if (!gesture) return;
    if (cancel) setPosition(gesture.position);
    if (gesture.playing) setPhase("playing");
    scrub.current = null;
  }

  if (playing && position >= duration) setPhase("ready");

  return (
    <div className="relative h-40 w-[332px] select-none font-sans text-base font-medium" data-voice-note={phase}
      onReset={reset}
      onKeyDown={e => {
        if (idle || e.key !== "Escape") return;
        e.stopPropagation();
        if (scrub.current) return endScrub(true);
        reset();
        if (e.isTrusted) button.current?.focus({ preventScroll: true });
      }}>
      <span role="status" className="sr-only">{holding ? "Recording" : playing ? "Playing" : player ? "Voice note ready" : ""}</span>
      <motion.div initial={false} style={{ x: offset }} animate={{ y: up ? 0 : 52 }} transition={travel}
        className="relative h-14 rounded-full">
        <motion.div {...fade(up)} className="absolute inset-0 rounded-full bg-dl-canvas shadow-[0_10px_26px_#0000001a,inset_0_0_0_1px_#09090b0d]" />
        <motion.div initial={false} className="pointer-events-none absolute inset-0 overflow-hidden rounded-full bg-dl-inverse text-dl-ink-inverse"
          animate={{ clipPath: "inset(0px " + (idle ? 78 : 0) + "px round 28px)", opacity: Number(!up) }}
          transition={{ ...travel, opacity: { duration: T_EXIT } }}>
          <motion.span {...fade(idle)} className="absolute inset-0 flex items-center justify-center gap-2.5">
            <span className="size-[19px] bg-current" style={{ mask: "url(/voice-note-pill/mic.svg) center no-repeat" }} />
            Hold to talk
          </motion.span>
          <motion.span {...fade(holding)} className="absolute left-7 top-7 grid place-items-center text-[#f87171]">
            <span className="absolute" style={{ opacity: 1 - swipe }}>
              <motion.span className="block size-2 rounded-full bg-current"
                animate={holding && !reduced ? { scale: [1, 1.35, 1], opacity: [1, 0.55, 1] } : { scale: 1, opacity: 1 }}
                transition={{ duration: 1.25, repeat: holding && !reduced ? Infinity : 0 }} />
            </span>
            <Trash2 size={18} className="absolute" style={{ opacity: swipe, transform: reduced ? undefined : "scale(" + (0.6 + swipe * 0.4) + ")" }} />
          </motion.span>
          <motion.span {...fade(holding)} className="absolute left-[262px] top-4"><Readout ms={duration} reduced={reduced} /></motion.span>
        </motion.div>

        <motion.div initial={false}
          className={cn("pointer-events-none absolute left-12 top-0 flex h-14 w-[188px] items-center", deleting ? "overflow-visible" : "overflow-hidden")}
          animate={{ x: up ? 14 : 0, opacity: Number(!idle), scaleY: reduced ? 1 : idle ? 0.04 : up ? 0.9 : 1 }}
          transition={{ ...travel, opacity: { duration: T_EXIT } }}>
          {Array.from({ length: BARS }, (_, i) => {
            const id = sample - BARS + 1 + i;
            const height = level(sampled ? Math.round(i * sample / (BARS - 1)) : id);
            const clipPath = "inset(" + ((30 - height) / 2) + "px 0px round 1.5px)";
            return (
              <motion.span key={reduced ? i : id} className="absolute h-[30px] w-[3px] bg-dl-ink-inverse"
                initial={reduced ? false : { x: 188, scaleY: 0.1, clipPath: "inset(0px 0px round 1.5px)" }}
                animate={binned
                  ? { x: reduced ? i * PLAY_PITCH : TRASH_X, scaleY: reduced ? 1 : 0.15, clipPath, opacity: 0 }
                  : { x: i * (sampled ? PLAY_PITCH : HOLD_PITCH), scaleY: 1, clipPath, opacity: player ? 1 : id < 0 ? 0 : 0.3 + i / 47 }}
                transition={binned
                  ? { duration: reduced ? T_EXIT : FLIGHT, delay: reduced ? 0 : i * STAGGER, ease: EASE_TRAVEL }
                  : player ? travel : { duration: reduced ? 0 : SAMPLE / 1000, ease: "linear" }}>
                <span className="absolute inset-0 rounded-full bg-dl-ink-primary transition-opacity duration-dl-press"
                  style={{ opacity: sampled ? (i < progress * BARS ? 1 : 0.17) : 0 }} />
              </motion.span>
            );
          })}
        </motion.div>

        <button type="button" ref={button} aria-label={player ? playing ? "Pause" : "Play" : "Hold to talk"}
          className={"dl-focus-ring absolute cursor-pointer touch-none rounded-full " + (player ? "left-1.5 top-1.5 size-11" : holding ? "inset-0"
            : deleting ? "inset-0 after:absolute after:inset-x-0 after:top-full after:h-[52px]" : "inset-y-0 left-[78px] w-44")}
          onContextMenu={e => e.preventDefault()}
          onTouchEnd={e => { if (!playPress.current && e.cancelable) e.preventDefault(); }}
          onPointerDown={e => {
            playPress.current = player;
            if (player || e.button !== 0 || hold.current) return;
            if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
            start(e.pointerId, e.clientX);
          }}
          onPointerMove={e => {
            const gesture = hold.current;
            if (gesture && gesture.id === e.pointerId) drag((gesture.x - e.clientX) / CANCEL);
          }}
          onPointerUp={e => { if (hold.current?.id === e.pointerId) release(); }}
          onPointerCancel={e => { if (hold.current?.id === e.pointerId) release(true); }}
          onLostPointerCapture={e => { if (hold.current?.id === e.pointerId) release(true); }}
          onBlur={() => { if (hold.current?.id === "key") release(true); }}
          onKeyDown={e => {
            if (player) return;
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) start("key", 0);
            } else if (holding && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
              e.preventDefault();
              drag(swipe + (e.key === "ArrowLeft" ? 0.25 : -0.25));
            }
          }}
          onKeyUp={e => {
            if (hold.current?.id === "key" && (e.key === " " || e.key === "Enter")) {
              e.preventDefault();
              release();
            }
          }}
          onClick={e => {
            if (!player || (e.detail && !playPress.current)) return;
            if (position >= duration) setPosition(0);
            setPhase(playing ? "ready" : "playing");
          }}>
          {up && <motion.span className={cn("absolute grid place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse", deleting ? "left-2 top-2 size-10" : "inset-0.5")}
            initial={{ scale: reduced ? 1 : 0.55, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            whileTap={reduced ? undefined : { scale: 0.97 }}
            transition={{ duration: reduced ? T_EXIT : T_MICRO, ease: easeMicro }}>
            {playing ? <span className="h-[15px] w-3 bg-current" style={{ mask: "url(/voice-note-pill/pause.svg) center no-repeat" }} /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
          </motion.span>}
        </button>
        <motion.span {...fade(up)} className="pointer-events-none absolute left-[232px] top-4 text-dl-ink-secondary">
          <Readout ms={position} reduced={reduced} />
        </motion.span>
        {player && <div role="slider" tabIndex={0} aria-label="Playback position" aria-valuemin={0}
          aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
          className="dl-focus-ring absolute left-[62px] top-1.5 h-11 w-[160px] touch-none cursor-ew-resize rounded-[10px]"
          onPointerDown={e => {
            if (e.button !== 0 || scrub.current) return;
            if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
            scrub.current = { id: e.pointerId, position, playing };
            setPhase("ready");
            seek(e);
          }}
          onPointerMove={e => { if (scrub.current?.id === e.pointerId) seek(e); }}
          onPointerUp={e => { if (scrub.current?.id === e.pointerId) { seek(e); endScrub(false); } }}
          onPointerCancel={() => endScrub(true)}
          onLostPointerCapture={() => endScrub(true)}
          onKeyDown={e => {
            const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
            if (!(e.key in steps) && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            setPosition(e.key === "Home" ? 0 : e.key === "End" ? duration : duration * clamp(progress + steps[e.key] / BARS));
          }} />}
        <motion.button type="button" aria-label="Delete recording"
          inert={!player} aria-hidden={!player} initial={false}
          animate={{ opacity: Number(up), scale: reduced || up ? 1 : 0.6 }}
          transition={!up ? { duration: T_EXIT } : reduced ? { duration: T_EXIT, delay: 0.08 } : { duration: T_MICRO, delay: 0.08, ease: easeMicro }}
          className={cn("dl-focus-ring group absolute top-1.5 right-1.5 grid size-11 cursor-pointer place-items-center rounded-full",
            "text-dl-ink-faint transition-colors duration-dl-press hover:text-dl-ink-primary focus-visible:text-dl-ink-primary",
            !player && "pointer-events-none")}
          onClick={e => discard(e.isTrusted)}>
          <motion.svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" className="overflow-visible"
            animate={{ scale: deleting && !reduced ? [1, 0.88, 1] : 1 }}
            transition={{ duration: T_PRESS, delay: T_TRAVEL - T_PRESS }}>
            <g data-part="lid" style={{ transformOrigin: "3px 6px", transitionDelay: deleting ? `${(T_TRAVEL - T_PRESS) * 1000}ms` : "0ms" }}
              className="transition-[rotate] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:group-hover:-rotate-[14deg] motion-safe:group-focus-visible:-rotate-[14deg]">
              <path d="M3 6h18" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </g>
            <g data-part="body">
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
            </g>
          </motion.svg>
        </motion.button>
      </motion.div>
      <motion.div {...fade(player)} inert={!player} className="absolute inset-x-2.5 top-[76px] text-[19px] leading-7 tracking-[-0.2px] text-dl-ink-faint">
        {words.map((word, i) => (
          <Fragment key={i}>
            {i > 0 && " "}
            <button type="button" className="dl-focus-ring relative cursor-pointer rounded-[6px]" aria-current={activeWord === i ? "true" : undefined}
              onClick={() => { setPosition(duration * i / words.length); setPhase("playing"); }}>
              {word}
              <span aria-hidden className="absolute inset-0 text-dl-ink-primary transition-opacity duration-dl-press"
                style={{ opacity: Number(i <= activeWord) }}>{word}</span>
            </button>
          </Fragment>
        ))}
      </motion.div>
    </div>
  );
}
