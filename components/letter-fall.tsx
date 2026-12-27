"use client";

import { motion, MotionConfig } from "motion/react";
import { Undo2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { noise } from "@/lib/kit";

export interface LetterFallProps {
  /** What is going to be deleted, and what has to be typed. */
  name?: string;
  label?: string;
  onDelete?: () => void;
  onUndo?: () => void;
}

const FLOOR = 146;

export function LetterFall({ name = "harbor-api", label = "Delete it", onDelete, onUndo }: LetterFallProps) {
  const letters = useMemo(() => Array.from(name), [name]);
  const [down, setDown] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [gone, setGone] = useState(false);
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const ready = down === letters.length;

  function type(value: string) {
    if (gone) return;
    const typed = Array.from(value);
    if (typed.length < down) return setDown(typed.length);
    let next = down;
    for (const letter of typed.slice(down)) {
      if (letters[next]?.toLowerCase() === letter.toLowerCase()) next++;
      else {
        setWrong(n => n + 1);
        break;
      }
    }
    setDown(next);
  }
  function remove(byHand: boolean) {
    if (!ready) {
      if (byHand) field.current?.focus({ preventScroll: true });
      return;
    }
    setGone(true);
    onDelete?.();
  }
  function back() {
    setGone(false);
    setDown(0);
    onUndo?.();
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex w-[340px] flex-col items-center font-sans text-dl-ink-primary select-none">
        <label className="relative block h-[176px] w-full cursor-text overflow-hidden">
          <input
            ref={field}
            aria-label={`Type ${name} to delete it`}
            value={letters.slice(0, down).join("")}
            readOnly={gone}
            onChange={e => type(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && ready && !gone) remove(true);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="absolute inset-0 size-full cursor-text opacity-0"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-2 flex justify-center leading-[54px] font-semibold tracking-[-0.6px]"
            style={{ fontSize: Math.min(46, 600 / letters.length) }}>
            {letters.map((letter, i) => {
              const fallen = i < down;
              const x = (noise(i, 1) - 0.5) * 44;
              const turn = (noise(i, 2) - 0.5) * 210;
              const rest = FLOOR - 24 - noise(i, 3) * 7;
              const pose = gone
                ? { y: 260, x, rotate: turn * 1.5 }
                : fallen
                  ? { y: [null, rest, rest - 15, rest], x: [null, x * 0.7, x * 0.9, x], rotate: [null, turn * 0.8, turn * 0.94, turn] }
                  : { y: 0, x: 0, rotate: 0 };
              return (
                <span key={i} className="relative">
                  <motion.span
                    className="block origin-center whitespace-pre"
                    initial={false}
                    animate={pose}
                    transition={
                      gone
                        ? { duration: 0.42, ease: [0.5, 0, 0.9, 0.5], delay: noise(i, 4) * 0.14 }
                        : fallen
                          ? { duration: 0.66, times: [0, 0.56, 0.76, 1], ease: ["easeIn", "easeOut", "easeIn"] }
                          : { type: "spring", visualDuration: 0.5, bounce: 0.28, delay: (letters.length - i) * 0.018 }
                    }
                    style={{ color: fallen || gone ? "var(--dl-status-danger)" : "var(--dl-ink-primary)", transition: "color 260ms" }}>
                    <motion.span
                      key={i === down ? wrong : 0}
                      className="block"
                      animate={i === down && wrong ? { x: [0, -5, 5, -3, 3, 0] } : {}}
                      transition={{ duration: 0.34 }}>
                      {letter}
                    </motion.span>
                  </motion.span>
                  {i === down && focused && !gone && <span className="absolute inset-x-[2px] top-[58px] h-[3px] rounded-full bg-dl-inverse" />}
                </span>
              );
            })}
          </span>
        </label>
        <motion.button
          type="button"
          onClick={e => (gone ? back() : remove(e.isTrusted))}
          aria-disabled={!ready && !gone}
          whileTap={{ scale: 0.97 }}
          layout
          transition={{ type: "spring", visualDuration: 0.34, bounce: 0.2 }}
          className={cn(
            "dl-focus-ring flex h-12 items-center gap-2 px-6 text-[16px] font-medium transition-colors duration-[240ms]",
            gone ? "bg-dl-inverse text-dl-ink-inverse" : ready ? "bg-dl-danger text-white" : "bg-dl-canvas text-dl-ink-faint",
          )}
          style={{ borderRadius: 999 }}>
          <motion.span
            layout="position"
            key={gone ? "undo" : "delete"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex items-center gap-2">
            {gone ? (
              <>
                <Undo2 size={17} strokeWidth={2.3} /> Undo
              </>
            ) : (
              label
            )}
          </motion.span>
        </motion.button>
        <span role="status" className="sr-only">
          {gone ? `${name} deleted` : `${down} of ${letters.length} letters`}
        </span>
      </div>
    </MotionConfig>
  );
}
