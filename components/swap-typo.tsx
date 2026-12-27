"use client";

import { motion, MotionConfig } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { BOUNCY } from "@/lib/kit";

export interface SwapTypoProps {
  /** The address to begin with. */
  start?: string;
  /** The endings it knows, and so can put right. */
  domains?: readonly string[];
  label?: string;
  onChange?: (email: string) => void;
}

const DOMAINS = ["gmail.com", "icloud.com", "outlook.com", "hotmail.com", "yahoo.com", "proton.me"];
interface Letter {
  id: number;
  char: string;
}

export function swapAt(text: string, domains: readonly string[] = DOMAINS): number {
  const start = text.indexOf("@") + 1;
  const host = text.slice(start).toLowerCase();
  if (!start || domains.includes(host)) return -1;
  for (let i = 0; i < host.length - 1; i++) {
    if (domains.includes(host.slice(0, i) + host[i + 1] + host[i] + host.slice(i + 2))) return start + i;
  }
  return -1;
}

export function SwapTypo({ start = "", domains = DOMAINS, label = "Email", onChange }: SwapTypoProps) {
  const [letters, setLetters] = useState<Letter[]>(() => Array.from(start, (char, id) => ({ id, char })));
  const made = useRef(start.length);
  const field = useRef<HTMLInputElement>(null);
  const [hop, setHop] = useState<readonly [number, number] | null>(null);
  const [kept, setKept] = useState(false);
  const [caret, setCaret] = useState<number | null>(null);
  const text = letters.map(letter => letter.char).join("");
  const wrong = kept ? -1 : swapAt(text, domains);

  function flip(i: number) {
    const next = [...letters];
    [next[i], next[i + 1]] = [next[i + 1], next[i]];
    setLetters(next);
    setHop([letters[i].id, letters[i + 1].id]);
    onChange?.(next.map(letter => letter.char).join(""));
  }
  const flipLater = useRef(flip);
  useEffect(() => {
    flipLater.current = flip;
  });
  useEffect(() => {
    if (wrong < 0) return;
    const timer = setTimeout(() => flipLater.current(wrong), 900);
    return () => clearTimeout(timer);
  }, [text, wrong]);

  function type(value: string) {
    let a = 0;
    while (a < letters.length && letters[a].char === value[a]) a++;
    let b = 0;
    while (b < letters.length - a && b < value.length - a && letters[letters.length - 1 - b].char === value[value.length - 1 - b]) b++;
    const fresh = Array.from(value.slice(a, value.length - b), char => ({ id: made.current++, char }));
    setLetters([...letters.slice(0, a), ...fresh, ...letters.slice(letters.length - b)]);
    setKept(false);
    setHop(null);
    onChange?.(value);
  }
  const at = hop ? letters.findIndex(letter => letter.id === hop[1]) : -1;
  const size = Math.min(27, 560 / Math.max(1, letters.length));
  const lift = (id: number) => (hop?.[0] === id ? [0, 24, 0] : hop?.[1] === id ? [0, -26, 0] : 0);

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: 340 }}>
        <label
          className="relative flex h-[72px] cursor-text items-center justify-center overflow-hidden rounded-full bg-dl-canvas font-semibold tracking-[-0.4px]"
          style={{ fontSize: size }}>
          <input
            ref={field}
            type="text"
            inputMode="email"
            autoComplete="email"
            aria-label={label}
            value={text}
            spellCheck={false}
            autoCapitalize="off"
            onChange={e => type(e.target.value)}
            onSelect={e => setCaret(e.currentTarget.selectionStart)}
            onBlur={() => setCaret(null)}
            className="absolute inset-0 size-full cursor-text bg-transparent text-center opacity-0"
            style={{ font: "inherit", letterSpacing: "inherit" }}
          />
          <span aria-hidden="true" className="pointer-events-none flex">
            {letters.map((letter, i) => (
              <motion.span
                key={letter.id}
                layout="position"
                transition={hop ? { type: "spring", visualDuration: 0.42, bounce: 0.24 } : { duration: 0 }}
                className="relative block whitespace-pre">
                {caret === i && <Caret />}
                <motion.span
                  key={hop ? `${hop.join()}${at}` : "still"}
                  className="block"
                  initial={false}
                  animate={{ y: lift(letter.id) }}
                  transition={{ duration: 0.42 }}>
                  {letter.char}
                </motion.span>
              </motion.span>
            ))}
            {!letters.length && <span className="font-normal text-dl-ink-faint">{caret === null ? label : "\u200b"}</span>}
            {caret !== null && caret >= letters.length && (
              <span className="relative">
                <Caret />
              </span>
            )}
          </span>
        </label>
        <div className="mt-4 flex h-9 justify-center">
          {hop && !kept && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...BOUNCY, delay: 0.35 }}
              onClick={e => {
                flip(at);
                setKept(true);
                if (e.isTrusted) field.current?.focus({ preventScroll: true });
              }}
              className="dl-focus-ring rounded-full px-4 text-[16px] font-medium text-dl-ink-muted hover:text-dl-ink-primary">
              Put it back
            </motion.button>
          )}
        </div>
        <span role="status" className="sr-only">
          {hop && !kept ? `Changed to ${text}` : ""}
        </span>
      </div>
    </MotionConfig>
  );
}

function Caret() {
  return (
    <motion.span
      className="absolute inset-y-0 -left-px w-[2.5px] rounded-full bg-dl-inverse"
      animate={{ opacity: [1, 1, 0, 0] }}
      transition={{ duration: 1, repeat: Infinity, times: [0, 0.5, 0.55, 1] }}
    />
  );
}
