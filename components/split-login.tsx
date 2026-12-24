"use client";

import { AnimatePresence, motion, useAnimate } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { easeMicro, EASE_EXIT, T_ENTER, T_EXIT, T_MICRO } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SplitLoginPhase = "email" | "code" | "done";
export interface SplitLoginProps {
  /** The person shown once signed in. */
  name: string;
  /** Letters in the avatar. Defaults to the first letters of the first two words of `name`. */
  initials?: string;
  defaultEmail?: string;
  /** Checks the six digits. Resolve `true` to sign in, `false` to shake and clear. Defaults to accepting any code. */
  verify?: (code: string) => boolean | Promise<boolean>;
  phase?: SplitLoginPhase;
  defaultPhase?: SplitLoginPhase;
  onPhaseChange?: (phase: SplitLoginPhase) => void;
  onSignedIn?: () => void;
}

const WIDTH = 332;
const HEIGHT = 108;
const PILL_TOP = 22;
const CELL_TOP = 44;
const CELL_W = 48;
const CELL_H = 64;
const PITCH = 56;
const CELLS = 6;
const DEFAULT_NAME_WIDTH = 96;
const cellX = (i: number) => 2 + PITCH * i;

const px = (n: number) => `${+n.toFixed(2)}px`;
const inset = (top: number, right: number, bottom: number, left: number, round: number[]) =>
  `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)} round ${round.map(px).join(" ")})`;

function clips(phase: SplitLoginPhase, i: number, capsule: number) {
  if (phase === "code") {
    const l = cellX(i);
    const r = l + CELL_W;
    return {
      ring: inset(0, WIDTH - r, 0, l, [16, 16, 16, 16]),
      fill: inset(1, WIDTH - r + 1, 1, l + 1, [15, 15, 15, 15]),
    };
  }
  const width = phase === "email" ? WIDTH : capsule;
  const start = (WIDTH - width) / 2;
  const l = start + (i * width) / CELLS;
  const r = start + ((i + 1) * width) / CELLS;
  const first = i === 0;
  const last = i === CELLS - 1;
  const outer = (radius: number) => [first ? radius : 0, last ? radius : 0, last ? radius : 0, first ? radius : 0];
  return {
    ring: inset(0, WIDTH - r, 0, l, outer(32)),
    fill: inset(1, WIDTH - (last ? r - 1 : r + 1), 1, first ? l + 1 : l - 1, outer(31)),
  };
}

function stagger(phase: SplitLoginPhase, i: number) {
  const distance = Math.abs(i - (CELLS - 1) / 2) - 0.5;
  return phase === "code" ? 40 + distance * 50 : phase === "email" ? (2 - distance) * 40 : 0;
}

const t = (property: string, token: string, delay = 0) =>
  `${property} var(--dl-motion-${token})${delay ? ` ${delay}ms` : ""}`;

type DigitCustom = { fall: boolean; reduced: boolean; delay: number; index: number };
const digitVariants = {
  in: ({ reduced }: DigitCustom) => ({ y: reduced ? 0 : "105%", opacity: 0 }),
  rest: ({ reduced, delay }: DigitCustom) => ({
    y: 0,
    opacity: 1,
    transition: reduced
      ? { duration: T_EXIT }
      : { y: { duration: T_MICRO, ease: easeMicro, delay }, opacity: { duration: T_EXIT, delay } },
  }),
  out: ({ fall, reduced, index }: DigitCustom) =>
    fall && !reduced
      ? { y: "105%", opacity: 0, transition: { duration: T_ENTER, delay: index * 0.02, ease: EASE_EXIT } }
      : { opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } },
};

function Digit({ value, index, delay, fall, reduced }: { value: string | undefined; index: number; delay: number; fall: boolean; reduced: boolean }) {
  const custom: DigitCustom = { fall, reduced, delay, index };
  return (
    <div className="absolute grid place-items-center overflow-hidden rounded-[16px] text-[28px] leading-none font-semibold normal-nums"
      style={{ left: cellX(index), top: CELL_TOP, width: CELL_W, height: CELL_H }}>
      <AnimatePresence initial={false} custom={custom}>
        {value && (
          <motion.span key={value} custom={custom} variants={digitVariants} initial="in" animate="rest" exit="out"
            className="col-start-1 row-start-1">{value}</motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]!.toUpperCase()).join("");

const EMPTY = { value: "", from: 0 };

export function SplitLogin({
  name, initials, defaultEmail = "", verify, phase: phaseProp, defaultPhase = "email", onPhaseChange, onSignedIn,
}: SplitLoginProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState<SplitLoginPhase>(defaultPhase);
  const phase = phaseProp ?? inner;
  const [email, setEmail] = useState(defaultEmail);
  const [emailFocused, setEmailFocused] = useState(false);
  const [code, setCode] = useState(EMPTY);
  const [status, setStatus] = useState<"idle" | "checking" | "error">("idle");
  const [nameWidth, setNameWidth] = useState(DEFAULT_NAME_WIDTH);
  const [board, shake] = useAnimate<HTMLDivElement>();
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const focusAfter = useRef<SplitLoginPhase | null>(null);
  const run = useRef(0);
  const timers = useRef(new Set<number>());
  const latest = useRef({ verify, onSignedIn, onPhaseChange });
  useEffect(() => { latest.current = { verify, onSignedIn, onPhaseChange }; });

  const [seen, setSeen] = useState(phase);
  if (seen !== phase) {
    setSeen(phase);
    setCode(EMPTY);
    setStatus("idle");
  }
  const cancel = () => {
    run.current += 1;
    timers.current.forEach(id => window.clearTimeout(id));
    timers.current.clear();
  };
  useEffect(() => cancel, [phase]);
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.current.delete(id); fn(); }, ms);
    timers.current.add(id);
  };

  const capsule = 122 + nameWidth;
  useLayoutEffect(() => {
    const measure = () => {
      const width = measureRef.current?.getBoundingClientRect().width ?? 0;
      if (width > 0) setNameWidth(Math.ceil(width));
    };
    measure();
    document.fonts?.ready.then(measure, () => {});
  }, [name]);

  const go = (next: SplitLoginPhase, focus: boolean) => {
    if (next === phase) return;
    focusAfter.current = focus ? next : null;
    setInner(next);
    latest.current.onPhaseChange?.(next);
    if (next === "done") latest.current.onSignedIn?.();
  };
  useEffect(() => {
    const wanted = focusAfter.current;
    focusAfter.current = null;
    if (wanted !== phase) return;
    (phase === "code" ? codeRef : emailRef).current?.focus({ preventScroll: true });
  }, [phase]);

  const valid = /\S+@\S+/.test(email);
  const submit = (trusted: boolean) => {
    if (phase === "email" && valid) go("code", trusted);
  };

  const fail = () => {
    setStatus("error");
    setCode(EMPTY);
    if (!reduced) void shake(board.current, { x: [0, -8, 8, -6, 6, -3, 0] }, { duration: 0.42, ease: "easeOut" });
    later(() => setStatus("idle"), 460);
  };
  const check = (value: string, from: number) => {
    const id = ++run.current;
    setStatus("checking");
    later(async () => {
      let ok = false;
      try { ok = (await (latest.current.verify ?? (() => true))(value)) === true; } catch { ok = false; }
      if (id !== run.current) return;
      if (ok) go("done", false);
      else fail();
    }, 340 + (CELLS - 1 - from) * 45);
  };
  const onCode = (raw: string) => {
    if (status !== "idle" || phase !== "code") return;
    const value = raw.replace(/\D/g, "").slice(0, CELLS);
    if (value === code.value) return;
    const from = Math.min(code.value.length, value.length);
    setCode({ value, from });
    if (value.length === CELLS) check(value, from);
  };

  const length = code.value.length;
  const frameShown = phase === "code" && status === "idle" && length < CELLS;
  const isEmail = phase === "email";
  const isCode = phase === "code";
  const isDone = phase === "done";
  const ringColor = "color-mix(in srgb, var(--dl-ink-primary) 7%, var(--dl-bg-canvas))";
  const status_ = isDone ? `Signed in as ${name}` : status === "error" ? "Code not recognised" : isCode ? "Enter the verification code" : "";

  return (
    <div role="group" aria-label="Sign in"
      className="relative font-sans text-dl-ink-primary tabular-nums select-none"
      style={{ width: WIDTH, height: HEIGHT }}
      onKeyDown={event => {
        if (event.key !== "Escape" || phase !== "code") return;
        event.preventDefault();
        go("email", event.nativeEvent.isTrusted);
      }}>
      <div aria-hidden className="pointer-events-none absolute left-0 rounded-full shadow-[0_8px_11px_#00000014]"
        style={{ top: PILL_TOP, width: WIDTH, height: CELL_H, opacity: +isEmail,
          transition: t("opacity", isEmail ? "enter" : "exit", isEmail ? 120 : 0) }} />
      <div ref={board} aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0" style={{ opacity: +!isDone, transition: t("opacity", isDone ? "exit" : "enter", isDone ? 200 : 0) }}>
          <motion.div key={reduced ? phase : "still"} className="absolute inset-0"
            initial={{ opacity: reduced ? 0 : 1 }} animate={{ opacity: 1 }} transition={{ duration: T_EXIT }}>
            {[0, 1, 2, 3, 4, 5].map(i => {
              const { ring } = clips(phase, i, capsule);
              const delay = stagger(phase, i);
              return (
                <div key={i} className="absolute left-0" style={{
                  top: PILL_TOP, width: WIDTH, height: CELL_H, background: ringColor, clipPath: ring,
                  transform: `translateY(${isCode ? CELL_TOP - PILL_TOP : 0}px)`,
                  transition: `${t("clip-path", "travel", delay)}, ${t("transform", "travel", delay)}`,
                }} />
              );
            })}
            {[0, 1, 2, 3, 4, 5].map(i => {
              const { fill } = clips(phase, i, capsule);
              const delay = stagger(phase, i);
              return (
                <div key={i} className="absolute left-0 bg-dl-canvas" style={{
                  top: PILL_TOP, width: WIDTH, height: CELL_H, clipPath: fill,
                  transform: `translateY(${isCode ? CELL_TOP - PILL_TOP : 0}px)`,
                  transition: `${t("clip-path", "travel", delay)}, ${t("transform", "travel", delay)}`,
                }} />
              );
            })}
          </motion.div>
        </div>
        <div className="absolute top-0 left-0 rounded-[16px] border-2 border-dl-ink-primary" style={{
          width: CELL_W, height: CELL_H, opacity: +frameShown,
          transform: `translate(${cellX(Math.min(length, CELLS - 1))}px, ${CELL_TOP}px)`,
          transition: `${t("transform", "travel")}, ${t("opacity", frameShown ? "enter" : "exit", frameShown ? 320 : 0)}`,
        }}>
          <motion.span className="absolute top-1/2 left-1/2 -mt-3.5 -ml-px h-7 w-0.5 rounded-[1px] bg-dl-inverse"
            animate={reduced || !frameShown ? { opacity: 1 } : { opacity: [1, 1, 0, 0] }}
            transition={reduced || !frameShown ? { duration: 0 } : { duration: 1.1, times: [0, 0.5, 0.5, 1], repeat: Infinity, ease: "linear" }} />
        </div>
        <div className="absolute inset-0" style={{ opacity: +!isDone, transition: t("opacity", "exit") }}>
          {Array.from({ length: CELLS }, (_, i) => (
            <Digit key={i} index={i} value={code.value[i]} reduced={reduced}
              fall={status === "error"} delay={i >= code.from ? (i - code.from) * 0.045 : 0} />
          ))}
        </div>
      </div>

      <div aria-hidden className="pointer-events-none absolute rounded-full bg-dl-inverse" style={{
        left: (WIDTH - capsule) / 2, top: PILL_TOP, width: capsule, height: CELL_H, opacity: +isDone,
        transition: t("opacity", "enter", isDone ? 160 : 0),
      }} />
      <div aria-hidden className="pointer-events-none absolute" style={{ left: (WIDTH - capsule) / 2, top: PILL_TOP, width: capsule, height: CELL_H }}>
        <div className="absolute top-[11px] left-3 grid size-[42px] place-items-center rounded-full bg-[#d8dccf] text-base leading-none font-semibold text-[#09090b]"
          style={{ opacity: +isDone, transform: `translateX(${isDone ? 0 : -18}px)`,
            transition: isDone ? `${t("opacity", "enter", 240)}, ${t("transform", "travel", 240)}` : t("opacity", "exit") }}>
          {initials ?? initialsOf(name)}
        </div>
        <div className="absolute top-0 left-[66px] flex h-16 items-center text-[19px] leading-none font-semibold tracking-[-0.3px] whitespace-nowrap text-dl-ink-inverse"
          style={{ opacity: +isDone, transition: t("opacity", isDone ? "enter" : "exit", isDone ? 300 : 0) }}>
          {name}
        </div>
        <div className="absolute top-[17px] right-3.5 grid size-[30px] place-items-center rounded-full bg-dl-success"
          style={{ opacity: +isDone, transform: `scale(${isDone ? 1 : 0.4})`,
            transition: isDone ? `${t("opacity", "press", 460)}, ${t("transform", "micro", 460)}` : t("opacity", "exit") }}>
          <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="white" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.1667 4.25 6.375 12.0417 2.8333 8.5" />
          </svg>
        </div>
      </div>
      <span ref={measureRef} aria-hidden className="invisible absolute -z-10 text-[19px] leading-none font-semibold tracking-[-0.3px] whitespace-nowrap">{name}</span>

      <div className="absolute inset-0" inert={!isEmail}>
        <div aria-hidden className="pointer-events-none absolute left-0 rounded-full border-2 border-dl-ink-primary" style={{
          top: PILL_TOP, width: WIDTH, height: CELL_H, opacity: +(isEmail && emailFocused), transition: t("opacity", "press"),
        }} />
        <input ref={emailRef} type="email" aria-label="Email" autoComplete="email" spellCheck={false}
          value={email} onChange={event => setEmail(event.target.value)}
          onFocus={() => setEmailFocused(true)} onBlur={() => setEmailFocused(false)}
          onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); submit(event.nativeEvent.isTrusted); }
          }}
          className="absolute left-0 h-16 appearance-none rounded-l-full bg-transparent pr-2 pl-6 text-[19px] font-medium tracking-[-0.2px] text-dl-ink-primary outline-none"
          style={{
            top: PILL_TOP, width: 276, opacity: +isEmail, transform: `translateY(${isEmail ? 0 : -24}px)`,
            transition: isEmail ? `${t("opacity", "enter", 80)}, ${t("transform", "travel")}` : `${t("opacity", "exit")}, ${t("transform", "travel")}`,
          }} />
        <button type="button" aria-label="Continue" disabled={!valid} onClick={event => submit(event.nativeEvent.isTrusted)}
          className="dl-focus-ring-offset absolute grid size-12 cursor-pointer place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse disabled:cursor-default"
          style={{
            left: WIDTH - 8 - 48, top: PILL_TOP + 8, opacity: isEmail ? (valid ? 1 : 0.4) : 0,
            transform: `scale(${isEmail ? 1 : 0.7})`,
            transition: isEmail ? `${t("opacity", "enter", 100)}, ${t("transform", "enter", 100)}` : `${t("opacity", "exit")}, ${t("transform", "exit")}`,
          }}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.875" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.1667 10h11.6666M10 4.1667 15.8333 10 10 15.8333" />
          </svg>
        </button>
      </div>

      <div className="absolute inset-x-0 top-0 flex justify-center" inert={!isCode}>
        <button type="button" aria-label={`${email}, change email`} onClick={event => go("email", event.nativeEvent.isTrusted)}
          className="dl-focus-ring h-6 max-w-[316px] cursor-pointer truncate rounded-full px-3 text-[15px] leading-6 font-medium text-dl-ink-muted"
          style={{
            opacity: +isCode,
            transform: `translateY(${isCode ? 0 : isEmail ? 20 : -8}px)`,
            transition: isCode ? `${t("opacity", "enter", 140)}, ${t("transform", "travel", 60)}` : `${t("opacity", "exit")}, ${t("transform", "exit")}`,
          }}>
          {email}
        </button>
      </div>

      <input ref={codeRef} aria-label="Verification code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
        value={code.value} disabled={!isCode}
        onChange={event => onCode(event.target.value)}
        onSelect={event => {
          const el = event.currentTarget;
          const end = el.value.length;
          if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end);
        }}
        className="absolute left-0 cursor-text bg-transparent text-transparent opacity-0 outline-none"
        style={{ top: CELL_TOP, width: WIDTH, height: CELL_H, pointerEvents: isCode ? "auto" : "none" }} />
      <p role="status" className="sr-only">{status_}</p>
    </div>
  );
}
