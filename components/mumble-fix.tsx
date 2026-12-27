"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BOUNCY, Go, noise, useLoop, useOnScreen } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface HeardWord {
  text: string;
  /** What else it could have been. A word with other readings is out of focus until one is picked. */
  maybe?: readonly string[];
  /** How sure it is, from 0 to 1. The less sure, the more blurred. */
  sure?: number;
}

export interface MumbleFixProps {
  /** What has been heard so far. Add to it while someone speaks. */
  heard?: readonly HeardWord[];
  /** Called when the button goes down and when it comes up. */
  onListen?: (listening: boolean) => void;
  /** The whole text, every time a word is put right. */
  onFix?: (text: string) => void;
}

export const DEFAULT_HEARD: readonly HeardWord[] = [
  { text: "Book" },
  { text: "the" },
  { text: "small" },
  { text: "haul", sure: 0.35, maybe: ["hall", "haul", "hole"] },
  { text: "for" },
  { text: "someday", sure: 0.55, maybe: ["Sunday", "someday"] },
  { text: "and" },
  { text: "bring" },
  { text: "ten" },
  { text: "cheers", sure: 0.45, maybe: ["chairs", "cheers", "shares"] },
];
const BARS = 28;

export function MumbleFix({ heard = DEFAULT_HEARD, onListen, onFix }: MumbleFixProps) {
  const reduced = useReducedMotion();
  const [fixed, setFixed] = useState<Readonly<Record<number, string>>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [byHand, setByHand] = useState(false);
  const [listening, setListening] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const seen = useOnScreen(wave);
  useEffect(() => {
    if (open === null) return;
    const away = (event: PointerEvent) => {
      if (event.isTrusted && !(event.target as Element).closest("[data-readings]")) setOpen(null);
    };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);

  useEffect(() => {
    if (byHand && Object.keys(fixed).length)
      root.current?.querySelector<HTMLElement>("[data-readings] button, [data-mic]")?.focus({ preventScroll: true });
  }, [byHand, fixed]);

  const quiet = "scaleY(0.14)";
  useLoop(
    (_, time) => {
      [...(wave.current?.children ?? [])].forEach((bar, i) => {
        (bar as HTMLElement).style.transform = `scaleY(${0.25 + 0.75 * Math.abs(Math.sin(time * (5 + noise(i) * 6) + i))})`;
      });
    },
    listening && seen && !reduced,
  );
  function listen(on: boolean) {
    if (on === listening) return;
    setListening(on);
    setOpen(null);
    if (on) setFixed({});
    else
      [...(wave.current?.children ?? [])].forEach(bar => {
        (bar as HTMLElement).style.transform = quiet;
      });
    onListen?.(on);
  }
  function fix(index: number, text: string) {
    const next = { ...fixed, [index]: text };
    setFixed(next);
    setOpen(null);
    onFix?.(heard.map((word, i) => next[i] ?? word.text).join(" "));
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        className="flex w-[330px] flex-col items-center font-sans text-dl-ink-primary select-none"
        onKeyDown={e => {
          if (e.key === "Escape" && open !== null) {
            e.preventDefault();
            e.currentTarget.querySelector<HTMLElement>("[aria-expanded=true]")?.focus({ preventScroll: true });
            setOpen(null);
          }
        }}>
        <div className="flex h-[176px] flex-wrap content-center justify-center gap-x-[7px] gap-y-1 text-[26px] leading-[38px] font-semibold tracking-[-0.6px]">
          {heard.map((word, i) => {
            const doubt = word.maybe && fixed[i] === undefined ? word.maybe : null;
            return (
              <motion.span
                key={i}
                data-readings={doubt ? "" : undefined}
                className="relative"
                style={{ zIndex: open === i ? 5 : 0 }}
                initial={{ opacity: 0, filter: "blur(8px)" }}
                animate={{ opacity: open !== null && open !== i ? 0.25 : 1, filter: "blur(0px)" }}
                transition={{ duration: 0.25 }}>
                {doubt ? (
                  <button
                    type="button"
                    aria-label={`${word.text}, not sure`}
                    aria-haspopup="menu"
                    aria-expanded={open === i}
                    onClick={e => {
                      setOpen(open === i ? null : i);
                      setByHand(e.isTrusted);
                    }}
                    className="dl-focus-ring rounded-[10px]"
                    style={{ filter: open === i ? "none" : `blur(${(1 - (word.sure ?? 0.5)) * 5}px)`, transition: "filter 260ms" }}>
                    {word.text}
                  </button>
                ) : (
                  (fixed[i] ?? word.text)
                )}
                <AnimatePresence>
                  {open === i && doubt && (
                    <motion.span
                      role="menu"
                      className="absolute top-[42px] left-1/2 flex flex-col rounded-[18px] bg-dl-inverse p-1.5 text-[17px] leading-6 font-medium tracking-normal text-dl-ink-inverse"
                      initial={{ opacity: 0, y: -10, x: "-50%", scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={BOUNCY}>
                      {doubt.map((other, k) => (
                        <motion.button
                          key={other}
                          type="button"
                          role="menuitem"
                          autoFocus={byHand && k === 0}
                          initial={{ filter: "blur(6px)" }}
                          animate={{ filter: "blur(0px)" }}
                          transition={{ delay: k * 0.07 }}
                          onClick={() => fix(i, other)}
                          className="rounded-[12px] px-4 py-1.5 whitespace-nowrap transition-colors outline-none hover:bg-dl-ink-inverse/15 focus-visible:bg-dl-ink-inverse/15">
                          {other}
                        </motion.button>
                      ))}
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.span>
            );
          })}
        </div>
        <span ref={wave} aria-hidden="true" className="mb-4 flex h-7 items-center gap-[3px]">
          {Array.from({ length: BARS }, (_, i) => (
            <span
              key={i}
              className="h-full w-[3px] rounded-full bg-dl-inverse"
              style={{ transform: quiet, opacity: listening ? 1 : 0.2, transition: "opacity 200ms" }}
            />
          ))}
        </span>
        <Go
          data-mic=""
          className="touch-none"
          aria-pressed={listening}
          onPointerDown={() => listen(true)}
          onPointerUp={() => listen(false)}
          onPointerLeave={() => listen(false)}
          onPointerCancel={() => listen(false)}
          onKeyDown={e => {
            if ((e.key === " " || e.key === "Enter") && !e.repeat) {
              e.preventDefault();
              listen(true);
            }
          }}
          onKeyUp={() => listen(false)}
          onBlur={() => listen(false)}>
          <Mic size={16} strokeWidth={2.4} /> {listening ? "Listening" : "Hold to speak"}
        </Go>
        <span role="status" className="sr-only">
          {listening ? "" : heard.map((word, i) => fixed[i] ?? word.text).join(" ")}
        </span>
      </div>
    </MotionConfig>
  );
}
