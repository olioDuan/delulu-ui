"use client";

import { Check, RotateCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface InkReplyProps {
  question: string;
  /** One reply, or several that "Try another answer" cycles through. */
  answer: string | string[];
  onLikeChange?: (liked: boolean) => void;
}

const press = "dl-focus-ring cursor-pointer transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]";
const labels = ["Copy reply", "Like reply", "Try another answer"];
const icons = ["copy", "heart"];
const DRY_STEP = 18;
const DRY_MS = 500;
const THINK_MS = 500;
const TURN_MS = 2000 * T_TRAVEL;
const wordClass = "inline-block max-w-full whitespace-pre-wrap wrap-anywhere";
const split = (text: string) => text.trim().split(/\s+/);

export function InkReply({ question, answer, onLikeChange }: InkReplyProps) {
  const answers = typeof answer === "string" ? [answer] : answer.length ? answer : [""];
  return <Conversation key={answers.join("\n")} question={question} answers={answers} onLikeChange={onLikeChange} />;
}

function Conversation({ question, answers, onLikeChange }: Omit<InkReplyProps, "answer"> & { answers: string[] }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const words = split(answers[index]);
  const [count, setCount] = useState(0);
  const [done, setDone] = useState(false);
  const [liked, setLiked] = useState(false);
  const [copy, setCopy] = useState("");
  const [retry, setRetry] = useState<"dry" | "wait" | null>(null);
  const [again, setAgain] = useState(false);
  const [rewinding, setRewinding] = useState(false);
  const text = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const drying = retry === "dry";
  const waiting = count === 0 && !drying;
  const streaming = !waiting && !done && !drying;
  const lines = drying ? Math.max(count, 1) : count;
  const shown = words.slice(0, count).join(" ");

  useLayoutEffect(() => {
    const body = text.current!;
    function fit() {
      const last = body.children[lines - 1] as HTMLElement | undefined;
      const height = last ? last.offsetTop + last.offsetHeight + 15 : 48;
      if (actions.current && !waiting && !drying) {
        actions.current.style.transform = `translateY(${height - body.parentElement!.offsetHeight}px)`;
      }
      body.style.clipPath = `inset(0 ${waiting ? "calc(100% - 84px)" : "0px"} calc(100% - ${height}px) 0 round 24px 24px 24px 8px)`;
    }
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(body);
    observer.observe(body.parentElement!);
    return () => observer.disconnect();
  }, [lines, waiting, drying, index]);

  useEffect(() => {
    if (!streaming) return;
    const last = count >= words.length;
    const timer = window.setTimeout(() => {
      if (last) setDone(true);
      else setCount(count + 1);
    }, 1000 * (last ? T_TRAVEL : T_PRESS * .75));
    return () => clearTimeout(timer);
  }, [count, streaming, words.length]);

  useEffect(() => {
    if (!retry) return;
    const next = (index + 1) % answers.length;
    const step = Math.min(DRY_STEP, (DRY_MS - 1000 * T_ENTER) / Math.max(1, words.length - 1));
    const delay = retry === "wait" ? THINK_MS : reduced ? 1000 * T_EXIT : count > 0 ? step : 1000 * T_ENTER;
    const timer = window.setTimeout(() => {
      if (retry === "wait") {
        setRetry(null);
        setCount(1);
      } else if (reduced) {
        setIndex(next);
        setCount(split(answers[next]).length);
        setDone(true);
        setRetry(null);
      } else if (count > 0) setCount(count - 1);
      else {
        setIndex(next);
        setRetry("wait");
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [retry, count, index, answers, words.length, reduced]);

  useEffect(() => {
    if (!rewinding) return;
    const timer = window.setTimeout(() => {
      setIndex(0);
      setRewinding(false);
    }, 1000 * T_EXIT);
    return () => clearTimeout(timer);
  }, [rewinding]);

  useEffect(() => {
    if (!copy) return;
    const timer = window.setTimeout(() => setCopy(""), 1800);
    return () => clearTimeout(timer);
  }, [copy]);

  function reset() {
    setDone(false);
    setCount(0);
    setCopy("");
    setRetry(null);
    setAgain(false);
  }

  function rewind() {
    reset();
    setLiked(false);
    setRewinding(index !== 0);
  }

  function advance() {
    if (retry) return;
    if (streaming) setDone(true);
    else if (done) reset();
    else {
      if (rewinding) {
        setIndex(0);
        setRewinding(false);
      }
      setCount(reduced ? split(answers[rewinding ? 0 : index]).length : 1);
      setDone(reduced);
    }
  }

  function tryAgain(button: HTMLButtonElement) {
    if (!done || retry) return;
    if (!reduced) {
      button.querySelector("svg")?.animate?.(
        { rotate: ["0deg", "360deg"] },
        { duration: TURN_MS, easing: `cubic-bezier(${EASE_TRAVEL.join(",")})` },
      );
    }
    setDone(false);
    setLiked(false);
    setCopy("");
    setAgain(true);
    setRetry("dry");
    if (!reduced) setCount(count - 1);
  }

  return (
    <div data-ink-reply="" onReset={rewind} className="pointer-events-none w-[360px] max-w-full font-sans font-medium text-dl-ink-primary">
      <style>{`
        @keyframes ink-dot { 0%,100% { opacity:1 } 33% { opacity:.25 } 67% { opacity:.55 } }
        @keyframes ink-word { 0% { opacity:0 } 10% { opacity:.17 } 76% { opacity:.39 } 100% { opacity:1 } }
      `}</style>
      <button type="button" onClick={advance} aria-disabled={retry ? true : undefined}
        aria-label={question + (waiting ? " Show reply" : done ? " Reset reply" : " Stop reply")}
        className={`pointer-events-auto ml-auto block h-12 w-60 max-w-full rounded-3xl rounded-br-[10px] bg-dl-inverse text-[17px] text-dl-ink-inverse ${press}`}>
        {question}
      </button>
      <div className="relative mt-5 grid w-[292px] max-w-full drop-shadow-[0_8px_11px_rgb(0_0_0/0.08)]">
        <button type="button" tabIndex={-1} aria-label={waiting ? "Show reply" : done ? "Reset reply" : "Stop reply"}
          onClick={advance} ref={text}
          className="pointer-events-auto relative block w-full cursor-pointer self-start [grid-area:1/1] bg-dl-canvas px-5 py-[15px] text-left text-[18px] leading-[27px] motion-safe:transition-[clip-path] duration-dl-travel ease-dl-travel">
          {words.map((word, i) => {
            const inked = i < count && !(reduced && drying);
            return (
              <span key={i} aria-hidden="true" data-word="" className={wordClass}
                style={{ opacity: inked ? 1 : 0,
                  animation: streaming && i < count && !reduced ? "ink-word var(--dl-motion-travel-duration) linear both" : undefined,
                  transition: reduced || waiting ? "opacity var(--dl-motion-exit)"
                    : drying ? `opacity ${1000 * T_ENTER}ms linear` : undefined }}>
                {word}{i < words.length - 1 ? " " : ""}
              </span>
            );
          })}
          <span aria-hidden="true" className="absolute top-0 left-0 flex h-12 w-[84px] items-center justify-center gap-1.5 transition-opacity duration-dl-exit"
            style={{ opacity: waiting ? 1 : 0 }}>
            {[1, .55, .25].map((opacity, i) => (
              <span key={i} className="size-[9px] rounded-full bg-dl-inverse transition-transform motion-reduce:transition-none duration-dl-enter ease-dl-enter"
                style={{ opacity, animation: reduced || !waiting ? undefined : `ink-dot 900ms linear ${-300 * ((3-i)%3)}ms infinite`,
                  transform: waiting || reduced ? undefined : `translate(${(i-1)*8}px, 4px) scale(.5)` }} />
            ))}
          </span>
        </button>
        {answers.map((other, k) => k === index ? null : (
          <div key={k} aria-hidden="true" data-sizer="" className="invisible self-start px-5 py-[15px] text-[18px] leading-[27px] [grid-area:1/1]">
            {split(other).map((word, i, all) => (
              <span key={i} className={wordClass}>{word}{i < all.length - 1 ? " " : ""}</span>
            ))}
          </div>
        ))}
      </div>
      <div ref={actions} className="ml-px mt-[10px] flex h-11" inert={!done && !again}>
        {labels.map((label, i) => (
          <button key={label} type="button" aria-label={label} aria-pressed={i === 1 ? liked : undefined}
            aria-disabled={i === 2 && !done ? true : undefined}
            tabIndex={i !== 2 && !done ? -1 : undefined}
            className={`grid size-11 place-items-center rounded-full ${done || (i === 2 && retry) ? "pointer-events-auto" : ""} ${press}`}
            style={{ opacity: done ? 1 : 0, transform: done || reduced ? "none" : "translateY(5px) scale(.8)",
              transition: done && !reduced
                ? `opacity var(--dl-motion-enter) ${i * 65}ms, transform var(--dl-motion-micro) ${i * 65}ms`
                : i === 2 && retry && !reduced
                  ? `opacity var(--dl-motion-exit) ${TURN_MS}ms, transform var(--dl-motion-exit) ${TURN_MS}ms`
                  : "opacity var(--dl-motion-exit), transform var(--dl-motion-exit)" }}
            onClick={async event => {
              if (i === 2) tryAgain(event.currentTarget);
              else if (!done) return;
              else if (i === 0) {
                if (!event.isTrusted) return;
                try {
                  await navigator.clipboard.writeText(shown);
                  setCopy("Copied");
                } catch { setCopy("Copy unavailable"); }
              } else {
                setLiked(!liked);
                onLikeChange?.(!liked);
              }
            }}>
            <span className={`grid size-[38px] place-items-center rounded-full shadow-[0_8px_22px_#00000014] ring-1 ring-dl-ink-primary/5 ${i === 1 && liked ? "bg-dl-inverse text-dl-ink-inverse" : "bg-dl-canvas"}`}>
              {i === 2 ? <RotateCw aria-hidden="true" size={16} strokeWidth={2} /> :
                i === 0 && copy === "Copied" ? <Check size={16} /> :
                <span className="size-4 bg-current" style={{ mask: `url(/ink-reply/${icons[i]}.svg) center no-repeat` }} />}
            </span>
          </button>
        ))}
      </div>
      <span role="status" className="sr-only">{copy || (done ? shown : "")}</span>
    </div>
  );
}
