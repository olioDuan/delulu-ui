"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { HUES } from "@/lib/hues";
import { BOUNCY, Face, usePull, useWidth } from "@/lib/kit";
import { Roll } from "@/lib/roll";

export interface Notice {
  id: string;
  who: string;
  /** What they did, right after the name. */
  did: string;
  when?: string;
}

export interface DotSweepProps {
  notices: readonly Notice[];
  title?: string;
  /** The ones that have been read already. */
  defaultRead?: readonly string[];
  /** After every change, with the ones that are still unread. */
  onChange?: (unread: string[]) => void;
  /** When one of them is pressed. */
  onOpen?: (id: string) => void;
  className?: string;
}

const ROW = 52;
const TOP = 56;
const DOT = 10;

export function DotSweep({ notices, title = "Notifications", defaultRead = [], onChange, onOpen, className }: DotSweepProps) {
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const width = useWidth(root, 344);
  const target = useWidth(head, 130) + 24;
  const all = notices.map(notice => notice.id);
  const [unread, setUnread] = useState(() => all.filter(id => !defaultRead.includes(id)));
  const [before, setBefore] = useState<readonly string[]>([]);
  const fresh = unread.length > 0;

  function change(next: string[]) {
    setUnread(next);
    onChange?.(next);
  }
  function wipe(y: number) {
    const id = all[Math.floor((y - TOP) / ROW)];
    if (id && unread.includes(id)) change(unread.filter(other => other !== id));
  }
  const pull = usePull({
    start: p => {
      setBefore(unread);
      wipe(p.y);
    },
    move: p => wipe(p.y),
  });

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        data-pad
        className={cn("relative w-full font-sans text-dl-ink-primary select-none", className)}
        style={{ height: TOP + all.length * ROW }}>
        <div className="flex h-11 items-center">
          <span ref={head} className="text-[22px] font-semibold tracking-[-0.6px]">
            {title}
          </span>
          <motion.span
            key={unread.length}
            role="status"
            aria-label={`${unread.length} unread`}
            className="ml-2.5 flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-[15px] font-semibold text-white"
            style={{ background: HUES[0] }}
            initial={{ scale: 1.22 }}
            animate={{ scale: fresh ? 1 : 0 }}
            transition={BOUNCY}>
            <Roll text={String(unread.length)} />
          </motion.span>
          <button
            type="button"
            onClick={() => {
              if (fresh) setBefore(unread);
              change(fresh ? [] : [...before]);
            }}
            disabled={!fresh && !before.length}
            className="dl-focus-ring ml-auto h-9 rounded-full px-3 text-[15px] font-medium text-dl-ink-muted transition-colors hover:text-dl-ink-primary disabled:invisible">
            {fresh ? "Mark all read" : "Undo"}
          </button>
        </div>
        <ul className="absolute inset-x-0" style={{ top: TOP }}>
          {notices.map(notice => {
            const on = unread.includes(notice.id);
            return (
              <li key={notice.id} style={{ height: ROW }}>
                <button
                  type="button"
                  onClick={() => {
                    if (on) change(unread.filter(id => id !== notice.id));
                    onOpen?.(notice.id);
                  }}
                  className="dl-focus-ring flex h-full w-full items-center gap-3 rounded-[14px] pr-3 pl-9 text-left text-[15px] transition-colors hover:bg-dl-canvas/70 active:bg-dl-canvas">
                  <Face name={notice.who} size={32} />
                  <span className={cn("min-w-0 flex-1 truncate transition-colors duration-300", !on && "text-dl-ink-muted")}>
                    <span className="font-semibold">{notice.who}</span> {notice.did}
                  </span>
                  {notice.when && <span className="shrink-0 text-[14px] text-dl-ink-muted tabular-nums">{notice.when}</span>}
                  <span className="sr-only">{on ? "Unread" : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <AnimatePresence>
          {all.map(
            (id, i) =>
              unread.includes(id) && (
                <motion.span
                  key={id}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 z-10 rounded-full"
                  style={{ width: DOT, height: DOT, background: HUES[0] }}
                  initial={{ scale: 0, x: 13, y: TOP + (i + 0.5) * ROW - DOT / 2 }}
                  animate={{ scale: 1 }}
                  exit={{
                    x: [null, 4, Math.min(target, width)],
                    y: [null, TOP + i * ROW - 20, 17],
                    scale: [1, 1.25, 0.5],
                    transition: { duration: 0.4, ease: [0.4, 0, 0.7, 1], delay: fresh ? 0 : i * 0.045 },
                  }}
                />
              ),
          )}
        </AnimatePresence>
        <button
          type="button"
          aria-label="Sweep down to mark as read"
          disabled={!fresh}
          {...pull}
          onKeyDown={e => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            setBefore(unread);
            change([]);
          }}
          className="dl-focus-ring absolute left-0 w-9 cursor-ns-resize touch-none rounded-full disabled:pointer-events-none"
          style={{ top: TOP, height: all.length * ROW }}
        />
      </div>
    </MotionConfig>
  );
}
