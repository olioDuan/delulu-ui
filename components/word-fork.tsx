"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ForkOption {
  word: string;
  /** How likely the model found it, in percent. */
  chance: number;
  /** How the sentence goes on after it. Left out, the rest stays as it is. */
  then?: readonly ForkWord[];
}
export type ForkWord = string | { word: string; options: readonly ForkOption[] };

export interface WordForkProps {
  words?: readonly ForkWord[];
  /** The word opened at first, by its place in the sentence. */
  defaultOpen?: number | null;
  onChange?: (text: string) => void;
}

const LEAVE: ForkWord = {
  word: "leave.",
  options: [{ word: "leave.", chance: 52 }, { word: "talk.", chance: 18 }, { word: "swim.", chance: 9 }, { word: "sing.", chance: 4 }],
};
export const DEFAULT_WORDS: readonly ForkWord[] = [
  "The",
  {
    word: "harbor",
    options: [
      { word: "harbor", chance: 46 },
      { word: "station", chance: 21, then: ["was", "full,", "so", "we", "stood", "by", "the", "door."] },
      { word: "kitchen", chance: 12, then: ["smelled", "of", "bread", "and", "burnt", "sugar."] },
      { word: "moon", chance: 3, then: ["came", "up", "over", "the", "water", "and", "stayed."] },
    ],
  },
  "was",
  {
    word: "quiet",
    options: [
      { word: "quiet", chance: 41, then: ["and", "nobody", "wanted", "to", LEAVE] },
      { word: "empty", chance: 23, then: ["except", "for", "one", "small", "boat."] },
      { word: "cold", chance: 14, then: ["so", "we", "walked", "home", "early."] },
      { word: "golden", chance: 6, then: ["and", "the", "whole", "town", "came", "out."] },
    ],
  },
  "and", "nobody", "wanted", "to",
  LEAVE,
];

const W = 336;
const LINE = 42;
const TEXT_H = LINE * 3;
const PANEL_GAP = 20;
const ROW = 46;
const PAD = 8;
const BAR = 118;
const PACE = 0.07;

const textOf = (word: ForkWord) => (typeof word === "string" ? word : word.word);
const heat = (chance: number, usual: number) => {
  const share = chance / usual;
  return share > 0.8 ? "var(--dl-ink-primary)" : share > 0.4 ? "var(--dl-hue-blue)" : share > 0.2 ? "var(--dl-hue-violet)" : "var(--dl-hue-pink)";
};

interface Token { key: number; word: ForkWord; turn: number; chance?: number }
let serial = 0;
const tokens = (words: readonly ForkWord[], fresh: boolean): Token[] => words.map((word, i) => ({ key: serial++, word, turn: fresh ? i : -1 }));

export function WordFork({ words = DEFAULT_WORDS, defaultOpen = null, onChange }: WordForkProps) {
  const reduced = useReducedMotion();
  const [line, setLine] = useState<Token[]>(() => tokens(words, false));
  const [open, setOpen] = useState<number | null>(() => (defaultOpen === null ? null : line[defaultOpen]?.key ?? null));
  const [trying, setTrying] = useState<string | null>(null);
  const [pointer, setPointer] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const wordRefs = useRef(new Map<number, HTMLButtonElement>());
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const at = line.findIndex(token => token.key === open);
  const token = at < 0 ? null : line[at];
  const options = token && typeof token.word !== "string" ? token.word.options : [];
  const [shown, setShown] = useState(options);
  if (options.length && options !== shown) setShown(options);
  const usual = Math.max(1, ...shown.map(option => option.chance));

  useLayoutEffect(() => {
    if (open === null) return;
    const word = wordRefs.current.get(open);
    if (!word || !root.current) return;
    const scale = root.current.getBoundingClientRect().width / W || 1;
    const box = word.getBoundingClientRect();
    setPointer((box.left + box.width / 2 - root.current.getBoundingClientRect().left) / scale);
  }, [open, line, trying]);

  function pick(option: ForkOption) {
    if (!token || typeof token.word === "string" || option.word === token.word.word) return setTrying(null);
    const next = line.map(item => ({ ...item, turn: -1 }));
    const picked: Token = { ...next[at], word: { ...token.word, word: option.word }, chance: option.chance };
    const rest = option.then ? tokens(option.then, true) : next.slice(at + 1);
    const sentence = [...next.slice(0, at), picked, ...rest];
    setLine(sentence);
    setTrying(null);
    onChange?.(sentence.map(item => textOf(item.word)).join(" "));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open !== null) {
      event.preventDefault();
      event.stopPropagation();
      wordRefs.current.get(open)?.focus();
      setOpen(null);
      setTrying(null);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || !options.length) return;
    event.preventDefault();
    const now = optionRefs.current.findIndex(node => node === document.activeElement);
    const next = now < 0 ? options.findIndex(option => option.word === (token && textOf(token.word))) : (now + step + options.length) % options.length;
    optionRefs.current[next]?.focus();
  }

  return (
    <div ref={root} data-word-fork="" className="relative font-sans text-dl-ink-primary" style={{ width: W, height: TEXT_H + PANEL_GAP + 4 * ROW + 2 * PAD }} onKeyDown={onKeyDown}
      onReset={() => { setLine(tokens(words, false)); setOpen(null); setTrying(null); }}>
      <p className="absolute inset-x-0 m-0 text-[26px] font-semibold tracking-[-0.6px]" style={{ bottom: 4 * ROW + 2 * PAD + PANEL_GAP, lineHeight: `${LINE}px` }}>
        <AnimatePresence initial={false} mode="popLayout">
          {line.map((item, i) => {
            const active = item.key === open;
            const text = active && trying ? trying : textOf(item.word);
            const doubtful = trying !== null && i > at;
            const forks = typeof item.word !== "string";
            const color = forks ? heat(active && trying ? options.find(option => option.word === trying)?.chance ?? usual : item.chance ?? 100, active ? usual : 46) : undefined;
            return (
              <motion.span key={item.key} className="inline-block whitespace-pre"
                initial={{ opacity: 0, y: reduced ? 0 : 9, filter: reduced ? "none" : "blur(5px)" }}
                animate={{ opacity: doubtful ? 0.22 : 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, transition: { duration: T_EXIT / 2, ease: EASE_EXIT } }}
                transition={{ duration: item.turn < 0 ? T_EXIT : 0.32, ease: EASE_ENTER, delay: item.turn < 0 ? 0 : 0.12 + item.turn * PACE }}>
                {forks ? (
                  <button type="button" ref={node => { if (node) wordRefs.current.set(item.key, node); else wordRefs.current.delete(item.key); }}
                    aria-expanded={active} aria-label={text}
                    onClick={() => { setTrying(null); setOpen(active ? null : item.key); }}
                    className={cn(
                      "relative -mx-[5px] cursor-pointer rounded-[10px] px-[5px] leading-[36px] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--dl-ink-primary)]",
                      "transition-[background-color,box-shadow] duration-dl-press motion-reduce:transition-none",
                      active ? "bg-dl-canvas shadow-[0_4px_14px_-2px_rgb(0_0_0/0.13)]" : "hover:bg-dl-canvas/70",
                    )} style={{ color }}>
                    <Swap text={text} reduced={reduced} />
                    {!active && <span aria-hidden="true" className="absolute inset-x-[5px] bottom-0 h-[2px] bg-[radial-gradient(circle,currentColor_1px,transparent_1.2px)] bg-[length:6px_2px] opacity-30" />}
                  </button>
                ) : text}
                {" "}
              </motion.span>
            );
          })}
        </AnimatePresence>
      </p>

      <motion.div className="absolute inset-x-0 bottom-0 rounded-[26px] bg-dl-canvas shadow-[0_18px_40px_-12px_rgb(0_0_0/0.18),inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]" style={{ padding: PAD, originY: 0 }} initial={false}
        animate={{ opacity: open === null ? 0 : 1, y: open === null && !reduced ? -8 : 0, scale: open === null && !reduced ? 0.98 : 1 }} transition={{ duration: open === null ? T_EXIT : T_ENTER, ease: open === null ? EASE_EXIT : EASE_ENTER }}
        inert={open === null} role="group" aria-label="Other words" onPointerLeave={() => setTrying(null)}>
        <motion.span aria-hidden="true" className="absolute -top-[7px] left-0 h-[8px] w-[20px] bg-dl-canvas [clip-path:path('M0_8C4_8_7_0_10_0S16_8_20_8Z')]" initial={false}
          animate={{ x: Math.min(W - 44, Math.max(24, (pointer ?? W / 2) - 10)) }} transition={reduced ? { duration: 0 } : { type: "spring", visualDuration: 0.32, bounce: 0.15 }} />
        {shown.map((option, i) => {
          const chosen = token !== null && textOf(token.word) === option.word;
          const color = heat(option.chance, usual);
          return (
            <button key={i} type="button" ref={node => { optionRefs.current[i] = node; }} aria-pressed={chosen} aria-label={`${option.word}, ${option.chance}%`}
              onPointerEnter={event => { if (event.pointerType !== "touch") setTrying(chosen ? null : option.word); }}
              onFocus={event => { if (event.target.matches(":focus-visible")) setTrying(chosen ? null : option.word); }}
              onClick={() => pick(option)}
              className="group dl-focus-ring relative flex w-full cursor-pointer items-center rounded-[18px] pr-4 pl-4 text-left text-[17px] leading-6 font-medium" style={{ height: ROW }}>
              <span aria-hidden="true" className="absolute inset-0 rounded-[inherit] bg-dl-subtle" style={{ opacity: chosen ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }} />
              <span aria-hidden="true" className="absolute inset-0 rounded-[inherit] bg-dl-subtle opacity-0 transition-opacity duration-dl-press group-hover:opacity-60 motion-reduce:transition-none" />
              <span className="relative w-[104px] truncate" style={{ fontWeight: chosen ? 600 : 500 }}>{option.word.replace(/[.,]$/, "")}</span>
              <span className="relative h-[9px] flex-1">
                <motion.span className="absolute inset-y-0 left-0 rounded-full" initial={false} animate={{ width: Math.max(9, (option.chance / usual) * BAR) }} style={{ background: color }}
                  transition={reduced ? { duration: 0 } : { type: "spring", visualDuration: 0.4, bounce: 0.1, delay: i * 0.03 }} />
              </span>
              <span className="relative text-[15px] leading-5 text-dl-ink-muted tabular-nums">{option.chance}%</span>
            </button>
          );
        })}
      </motion.div>
      <span role="status" className="sr-only">{line.map(item => textOf(item.word)).join(" ")}</span>
    </div>
  );
}

function Swap({ text, reduced }: { text: string; reduced: boolean }) {
  return (
    <span className="relative inline-grid overflow-hidden align-bottom">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={text} className="col-start-1 row-start-1" initial={{ y: reduced ? 0 : "55%", opacity: 0 }} animate={{ y: 0, opacity: 1 }}
          exit={{ y: reduced ? 0 : "-45%", opacity: 0, transition: { duration: T_EXIT / 1.5 } }} transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
