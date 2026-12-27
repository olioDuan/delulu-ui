"use client";

import { AnimatePresence, animate, motion, MotionConfig, useMotionValue, useTransform } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { BOUNCY, arrow, clamp, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface MouthSlideProps {
  /** From the worst to the best. */
  words?: readonly string[];
  /** The word to begin with. */
  start?: number;
  onSend?: (index: number) => void;
}

const WORDS = ["Awful", "Not great", "Fine", "Nice", "Lovely"];

export function MouthSlide({ words = WORDS, start = Math.floor(words.length / 2), onSend }: MouthSlideProps) {
  const reduced = useReducedMotion();
  const last = words.length - 1;
  const moodOf = (index: number) => (index / last) * 2 - 1;
  const indexOf = (mood: number) => Math.round(((mood + 1) / 2) * last);
  const mood = useMotionValue(moodOf(start));
  const [word, setWord] = useState(start);
  const [held, setHeld] = useState(false);
  const [sent, setSent] = useState(false);
  const blink = useMotionValue(1);

  const mouth = useTransform(mood, m => {
    const side = 32 + Math.abs(m) * 6;
    const corner = 29 - m * 13;
    const middle = 29 + m * 25 + corner * 0.2;
    const open = clamp((m - 0.45) / 0.55);
    return `M${-side} ${corner}Q0 ${middle} ${side} ${corner}Q0 ${middle - open * 27} ${-side} ${corner}Z`;
  });
  const cornerY = useTransform(mood, m => 29 - m * 13);
  const cornerX = useTransform(mood, m => 32 + Math.abs(m) * 6);
  const otherX = useTransform(cornerX, x => -x);
  const eyes = useTransform(mood, m => {
    const arc = clamp((m - 0.5) / 0.5);
    const y = -16 + 3 * arc + clamp((-m - 0.3) / 0.7) * 2;
    const wide = 6.5 * (0.02 + arc);
    return [-24, 24].map(x => `M${x - wide} ${y}Q${x} ${-16 - 13 * arc} ${x + wide} ${y}`).join("");
  });
  const eyeWidth = useTransform(mood, m => 13 - 6.5 * clamp((m - 0.5) / 0.5));
  const brow = useTransform(mood, m => clamp((-m - 0.15) / 0.5));
  const brows = useTransform(mood, m => {
    const sad = clamp(-m) * 5;
    return `M-36 ${-31 + sad}L-15 ${-34 - sad}M36 ${-31 + sad}L15 ${-34 - sad}`;
  });
  const tilt = useTransform(mood, [-1, 1], reduced ? [0, 0] : [-7, 7]);
  const drop = useTransform(mood, [-1, 0, 1], reduced ? [0, 0, 0] : [7, 0, -5]);

  function settle(index: number) {
    setWord(index);
    if (reduced) mood.set(moodOf(index));
    else animate(mood, moodOf(index), BOUNCY);
  }
  function send() {
    setSent(true);
    if (!reduced) animate(blink, [1, 0.08, 1], { duration: 0.32 });
    onSend?.(word);
  }
  const pull = usePull<number>({
    start: () => {
      mood.stop();
      setHeld(true);
      return mood.get();
    },
    move: p => {
      const next = clamp(p.from - p.dy / 52, -1, 1);
      mood.set(next);
      setWord(indexOf(next));
    },
    end: () => {
      setHeld(false);
      settle(indexOf(mood.get()));
    },
  });

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex w-[300px] flex-col items-center font-sans text-dl-ink-primary select-none">
        <motion.div
          role="slider"
          tabIndex={0}
          aria-label="How was it"
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={word}
          aria-valuetext={words[word]}
          aria-disabled={sent}
          onKeyDown={e => {
            const by = arrow(e);
            if (by && !sent) settle(clamp(word + by, 0, last));
          }}
          {...(sent ? {} : pull)}
          className="dl-focus-ring size-[164px] cursor-grab touch-none rounded-full bg-dl-canvas active:cursor-grabbing"
          style={{ rotate: tilt, y: drop }}
          animate={{ scale: held ? 1.03 : sent ? [1, 1.08, 1] : 1 }}
          transition={sent ? { duration: 0.42 } : BOUNCY}>
          <svg
            aria-hidden="true"
            viewBox="-82 -82 164 164"
            className="size-full overflow-visible"
            fill="none"
            stroke="var(--dl-ink-primary)"
            strokeLinecap="round"
            strokeLinejoin="round">
            <motion.g style={{ scaleY: blink, originY: 0.5 }}>
              <motion.path d={eyes} strokeWidth={eyeWidth} />
            </motion.g>
            <motion.path d={brows} strokeWidth="5" style={{ opacity: brow }} />
            <motion.path d={mouth} strokeWidth="6.5" fill="var(--dl-ink-primary)" />
            {[cornerX, otherX].map((x, i) => (
              <motion.circle
                key={i}
                cx={x}
                cy={cornerY}
                fill="var(--dl-ink-primary)"
                stroke="none"
                initial={false}
                animate={{ r: sent ? 3.2 : held ? 9 : 7 }}
                transition={BOUNCY}
              />
            ))}
          </svg>
        </motion.div>
        <div aria-hidden="true" className="relative mt-5 h-8 w-full text-center">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={word}
              className="absolute inset-x-0 text-[24px] leading-8 font-semibold tracking-[-0.5px]"
              initial={{ opacity: 0, y: 12, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -12, filter: "blur(4px)" }}
              transition={{ duration: 0.22 }}>
              {words[word]}
            </motion.span>
          </AnimatePresence>
        </div>
        <motion.button
          type="button"
          layout
          onClick={() => (sent ? setSent(false) : send())}
          whileTap={{ scale: 0.96 }}
          transition={{ type: "spring", visualDuration: 0.3, bounce: 0.2 }}
          className={cn(
            "dl-focus-ring mt-5 h-12 px-6 text-[16px] font-medium transition-colors duration-[220ms]",
            sent ? "bg-dl-canvas text-dl-ink-primary" : "bg-dl-inverse text-dl-ink-inverse",
          )}
          style={{ borderRadius: 999 }}>
          <motion.span layout="position" key={String(sent)} className="block" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {sent ? "Sent" : "Send"}
          </motion.span>
        </motion.button>
        <span role="status" className="sr-only">
          {sent ? `Sent, ${words[word]}` : ""}
        </span>
      </div>
    </MotionConfig>
  );
}
