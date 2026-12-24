"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER, T_EXIT, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ThreadPerson {
  name: string;
  initials: string;
  text: string;
  /** Avatar fill. A content color, the same in both themes. */
  color?: string;
}

export interface ThreadEdit {
  /** The assistant's name. Its avatar is the spark. */
  name: string;
  change: { from: string; to: string };
}

export type ThreadReply = ThreadPerson | ThreadEdit;

export interface ThreadFoldProps {
  comment?: ThreadPerson;
  replies?: readonly ThreadReply[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const COMMENT: ThreadPerson = { name: "Mena", initials: "MO", text: "Can the header be shorter?", color: "#d8dccf" };
const REPLIES: readonly ThreadReply[] = [
  { name: "Mina", initials: "MP", text: "Yes, 48 is plenty.", color: "#d6d3cd" },
  { name: "Agent", change: { from: "72", to: "48" } },
];

const AVATAR = 36;
const STACKED = 26 / AVATAR;
const STACKED_FILL = 22 / 26;
const ROW = 72;
const COLUMN_X = 18;
const rowY = (i: number) => ROW * (i + 1) + 20;
const STACK_X = 63;
const STACK_STEP = 18;
const STACK_Y = 80;
const LINE_TOP = 46;
const LINE_FOLDED = 26;
const lineOpen = (n: number) => ROW * n - 52;

const OPEN_S = T_TRAVEL * 1.5;
const FOLD_S = T_TRAVEL * 1.2;
const WORDS_S = 0.9;
const WORDS_DELAY = 0.22;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from));

export function threadFrame(g: number, s: number, n: number) {
  const paths = Array.from({ length: n }, (_, i) => {
    const rank = n > 1 ? i / (n - 1) : 0;
    return {
      across: travelEase(ramp(g, 0.15 * rank, 0.4 + 0.3 * rank)),
      along: travelEase(ramp(g, 0.15 - 0.1 * rank, 1)),
    };
  });
  const step = n > 1 ? 0.25 / (n - 1) : 0;
  return {
    avatars: paths.map(({ across, along }, i) => {
      const apart = ramp(g, 0, 0.4);
      return {
        x: lerp(STACK_X + STACK_STEP * i, COLUMN_X, across),
        y: lerp(STACK_Y, rowY(i), along),
        scale: lerp(STACKED, 1, along),
        fill: lerp(STACKED_FILL, 1, apart),
        gap: lerp(1, 0.9, apart),
        ink: ramp(g, 0.45, 0.9),
      };
    }),
    line: lerp(LINE_FOLDED, lineOpen(n), paths[n - 1]?.along ?? 0),
    count: 1 - ramp(g, 0, 0.15),
    replies: Array.from({ length: n }, (_, i) => {
      const end = i * step + 0.35;
      const shown = travelEase(ramp(s, i * step, end));
      return {
        shown,
        x: 12 * (shown - 1),
        strike: travelEase(ramp(s, end + 0.02, end + 0.22)),
        next: travelEase(ramp(s, end + 0.2, Math.min(1, end + 0.4))),
      };
    }),
  };
}

type Frame = ReturnType<typeof threadFrame>;
const PAINTED = "motion-reduce:transition-none!";
const px = (v: number) => Math.round(v * 100) / 100;

function Spark({ size, className }: { size: number; className?: string }) {
  return <span className={className} style={{ width: size, height: size, mask: "url(/thread-fold/spark.svg) center / contain no-repeat" }} />;
}

function Avatar({ frame, veil, index, reply }: { frame: MotionValue<Frame>; veil: MotionValue<number>; index: number; reply: ThreadReply }) {
  const transform = useTransform(frame, f => {
    const a = f.avatars[index];
    return a ? `translate(${px(a.x - AVATAR / 2)}px, ${px(a.y - AVATAR / 2)}px) scale(${px(a.scale * 1000) / 1000})` : "none";
  });
  const fill = useTransform(frame, f => f.avatars[index]?.fill ?? 1);
  const gap = useTransform(frame, f => f.avatars[index]?.gap ?? 1);
  const ink = useTransform(frame, f => f.avatars[index]?.ink ?? 0);
  const spark = useTransform(frame, f => {
    const a = f.avatars[index];
    return a ? lerp(13 / 17, 1, (a.scale - STACKED) / (1 - STACKED)) / (a.scale * a.fill) : 1;
  });
  const edit = "change" in reply;
  return (
    <motion.span
      aria-hidden="true"
      data-thread-avatar=""
      className={cn("pointer-events-none absolute top-0 left-0 size-9", PAINTED)}
      style={{ transform, opacity: veil }}
    >
      <motion.span className={cn("absolute inset-0 rounded-full bg-dl-subtle", PAINTED)} style={{ scale: gap }} />
      <motion.span
        className={cn(
          "absolute inset-0 grid place-items-center rounded-full text-[14px] leading-[17px] font-semibold",
          edit ? "bg-dl-inverse text-dl-ink-inverse" : "text-[#09090b]",
          PAINTED,
        )}
        style={{ scale: fill, backgroundColor: edit ? undefined : (reply.color ?? "#d6d3cd") }}
      >
        {edit ? (
          <motion.span className={cn("grid place-items-center", PAINTED)} style={{ scale: spark }}>
            <Spark size={17} className="bg-current" />
          </motion.span>
        ) : (
          <motion.span className={PAINTED} style={{ opacity: ink }}>{reply.initials}</motion.span>
        )}
      </motion.span>
    </motion.span>
  );
}

const name = "block h-5 text-[15px] leading-5 font-semibold text-dl-ink-primary";
const body = "block h-6 truncate text-[16px] leading-6";

function Reply({ frame, words, veil, index, reply }: {
  frame: MotionValue<Frame>;
  words: MotionValue<number>;
  veil: MotionValue<number>;
  index: number;
  reply: ThreadReply;
}) {
  const opacity = useTransform(() => px((frame.get().replies[index]?.shown ?? 0) * words.get() * veil.get()));
  const transform = useTransform(frame, f => `translateX(${px(f.replies[index]?.x ?? 0)}px)`);
  const strike = useTransform(frame, f => `scaleX(${px(f.replies[index]?.strike ?? 0)})`);
  const next = useTransform(frame, f => f.replies[index]?.next ?? 0);
  const slide = useTransform(frame, f => `translateX(${px(-6 * (1 - (f.replies[index]?.next ?? 0)))}px)`);
  return (
    <motion.li
      data-thread-reply=""
      className={cn("absolute left-[50px] w-[280px] whitespace-nowrap", PAINTED)}
      style={{ top: ROW * (index + 1), opacity, transform }}
    >
      <span className={name}>{reply.name}</span>
      {"change" in reply ? (
        <>
          <span className="sr-only">{`Changed ${reply.change.from} to ${reply.change.to}`}</span>
          <span aria-hidden="true" className="flex h-6 items-center gap-1.5 text-[16px] leading-6 tabular-nums">
            <span className="relative font-medium text-dl-ink-faint">
              {reply.change.from}
              <motion.span data-thread-strike="" className="absolute inset-x-0 top-1/2 h-[1.25px] origin-left bg-current" style={{ transform: strike }} />
            </span>
            <motion.span data-thread-edit="" className={cn("flex items-center gap-1.5", PAINTED)} style={{ opacity: next, transform: slide }}>
              <span className="size-3.5 bg-dl-ink-faint" style={{ mask: "url(/thread-fold/arrow.svg) center / contain no-repeat" }} />
              <span className="font-semibold text-dl-ink-primary">{reply.change.to}</span>
            </motion.span>
          </span>
        </>
      ) : (
        <span className={cn(body, "text-dl-ink-secondary")}>{reply.text}</span>
      )}
    </motion.li>
  );
}

export function ThreadFold({
  comment = COMMENT,
  replies = REPLIES,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
}: ThreadFoldProps) {
  const reduced = !!useReducedMotion();
  const listId = useId();
  const [inner, setInner] = useState(defaultOpen);
  const open = openProp ?? inner;
  const n = replies.length;
  const counted = `${n} ${n === 1 ? "reply" : "replies"}`;

  const [announce, setAnnounce] = useState("");
  const [announced, setAnnounced] = useState(open);
  if (announced !== open) {
    setAnnounced(open);
    setAnnounce(open ? `${counted} shown` : "Replies hidden");
  }

  const g = useMotionValue(open ? 1 : 0);
  const s = useMotionValue(open ? 1 : 0);
  const w = useMotionValue(open ? 1 : 0);
  const veil = useMotionValue(1);
  const frame = useTransform([g, s], ([gv, sv]: number[]) => threadFrame(gv, sv, n));
  const runs = useRef<Partial<Record<"g" | "s" | "w" | "veil", AnimationPlaybackControls>>>({});

  useEffect(() => {
    const to = open ? 1 : 0;
    const running = runs.current;
    for (const run of Object.values(running)) run.stop();

    if (reduced) {
      const moved = g.get() !== to || s.get() !== to;
      g.set(to);
      s.set(to);
      w.set(to);
      if (moved) {
        veil.set(0);
        running.veil = animate(veil, 1, { duration: T_ENTER, ease: EASE_ENTER });
      } else veil.set(1);
      return;
    }

    veil.set(1);
    const go = (key: "g" | "s" | "w", value: MotionValue<number>, base: number, delay = 0, done?: () => void) => {
      const distance = Math.abs(to - value.get());
      if (!distance) return done?.();
      running[key] = animate(value, to, { duration: base * distance, delay, ease: "linear", onComplete: done });
    };
    if (open) {
      go("w", w, T_ENTER);
      go("g", g, OPEN_S);
      go("s", s, WORDS_S, s.get() === 0 ? WORDS_DELAY : 0);
    } else {
      go("w", w, T_EXIT, 0, () => s.set(0));
      go("g", g, FOLD_S, g.get() === 1 ? T_EXIT * 0.7 : 0);
    }
  }, [open, reduced, g, s, w, veil]);

  useEffect(() => {
    const running = runs.current;
    return () => {
      for (const run of Object.values(running)) run.stop();
    };
  }, []);

  const toggle = (next: boolean) => {
    if (openProp === undefined) setInner(next);
    onOpenChange?.(next);
  };

  const line = useTransform(frame, f => `inset(0px 0px ${px(lineOpen(n) - f.line)}px round 1px)`);
  const count = useTransform(() => px(frame.get().count * veil.get()));
  const full = Math.max(lineOpen(n), LINE_FOLDED);

  return (
    <div
      role="group"
      aria-label="Comment thread"
      data-thread-fold=""
      className={cn("relative w-[330px] shrink-0 font-sans select-none", className)}
      style={{ height: ROW * n + 60 }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        event.stopPropagation();
        toggle(false);
      }}
    >
      <span aria-hidden="true" className="absolute top-0.5 left-0 grid size-9 place-items-center rounded-full text-[14px] leading-[17px] font-semibold text-[#09090b]"
        style={{ backgroundColor: comment.color ?? "#d8dccf" }}>
        {comment.initials}
      </span>
      <span className="absolute top-0 left-[50px] w-[280px]">
        <span className={name}>{comment.name}</span>
        <span className={cn(body, "text-dl-ink-secondary")}>{comment.text}</span>
      </span>

      <button
        type="button"
        aria-label={open ? "Hide replies" : `Show ${counted}`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => toggle(!open)}
        className="peer dl-focus-ring absolute z-10 cursor-pointer touch-manipulation appearance-none rounded-full bg-transparent p-0 [-webkit-tap-highlight-color:transparent]"
        style={open
          ? { left: -4, top: 42, width: AVATAR + 8, height: ROW * n + 2 }
          : { left: 44, top: STACK_Y - 20, width: STACK_STEP * (n - 1) + 58, height: 40 }}
      />

      <motion.span aria-hidden="true" data-thread-line="" className="pointer-events-none absolute left-[17px] w-[1.5px] bg-dl-hairline-strong"
        style={{ top: LINE_TOP, height: full, clipPath: line }} />
      <motion.span aria-hidden="true" className="pointer-events-none absolute left-[17px] w-[1.5px] bg-dl-ink-muted opacity-0 transition-opacity duration-dl-press peer-hover:opacity-100"
        style={{ top: LINE_TOP, height: full, clipPath: line }} />

      <ul id={listId} data-thread-replies="" aria-label="Replies" aria-hidden={!open || undefined} inert={!open} className="pointer-events-none">
        {replies.map((reply, i) => (
          <Reply key={i} index={i} reply={reply} frame={frame} words={w} veil={veil} />
        ))}
      </ul>

      {replies.map((reply, i) => (
        <Avatar key={i} index={i} reply={reply} frame={frame} veil={veil} />
      ))}

      <motion.span
        aria-hidden="true"
        data-thread-count=""
        className={cn("pointer-events-none absolute text-[15px] leading-[18px] font-semibold text-dl-ink-secondary tabular-nums peer-hover:text-dl-ink-primary", PAINTED)}
        style={{ left: STACK_X + STACK_STEP * (n - 1) + 13 + 10, top: STACK_Y - 9, opacity: count }}
      >
        {n}
      </motion.span>

      <span aria-live="polite" className="sr-only">{announce}</span>
    </div>
  );
}
