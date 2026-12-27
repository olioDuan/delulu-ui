"use client";

import { ArrowUpRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_PRESS, T_ENTER, T_MICRO, T_PRESS, easeMicro } from "@/lib/motion-tokens";

export interface CitedSource {
  title: string;
  /** The host the source lives on, such as `docs.lumen.dev`. Its name gives the badge letter. */
  site: string;
  /** The passage that supports the sentence. */
  excerpt: string;
  href?: string;
}

export interface AnswerSentence {
  text: string;
  /** One-based index into `sources`. Add it once the sentence is complete; its badge appears then. */
  cite?: number;
}

export interface CitedStreamAnswerProps {
  /** The answer so far. While `streaming`, append text and the new part fades in. */
  sentences: readonly AnswerSentence[];
  sources: readonly CitedSource[];
  streaming?: boolean;
  className?: string;
}

const JOIN = "\u2060";
const DIM = 0.4;

const enter = { duration: T_ENTER, ease: EASE_ENTER };
const press = { duration: T_PRESS, ease: EASE_PRESS };

function initial(site: string) {
  const parts = site.replace(/^https?:\/\//, "").split(".").filter(Boolean);
  const name = parts.length > 2 ? parts[parts.length - 2] : parts[0] ?? "";
  return name.charAt(0).toUpperCase();
}

function SourceCard({ source, reduced }: { source: CitedSource; reduced: boolean }) {
  return (
    <motion.div className="flex flex-col gap-2.5"
      initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: press }} transition={press}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-[10px] bg-dl-subtle text-dl-ui-small-medium text-dl-ink-secondary">
          {initial(source.site)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-dl-ui-small-medium text-dl-ink-primary">{source.title}</span>
          <span className="truncate text-dl-ui-caption text-dl-ink-muted">{source.site}</span>
        </span>
        {source.href && (
          <a href={source.href} target="_blank" rel="noreferrer" aria-label={`Open ${source.title}`}
            className="dl-focus-ring grid size-7 shrink-0 place-items-center rounded-[10px] text-dl-ink-muted transition-colors duration-dl-press hover:text-dl-ink-primary">
            <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden />
          </a>
        )}
      </div>
      <p className="text-dl-ui-small text-dl-ink-secondary">{source.excerpt}</p>
    </motion.div>
  );
}

export function CitedStreamAnswer({ sentences, sources, streaming = false, className }: CitedStreamAnswerProps) {
  const reduced = useReducedMotion();
  const card = useId();
  const [active, setActive] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const total = sentences.reduce((sum, s) => sum + s.text.length, 0);
  const [known, setKnown] = useState(total);
  const [marks, setMarks] = useState<readonly number[]>([]);
  const [settled] = useState(() => new Set(sentences.flatMap(s => (s.cite ? [s.cite] : []))));
  if (total !== known) {
    setKnown(total);
    setMarks(total > known ? [...marks, known] : []);
  }

  function toggle(cite: number) {
    const next = active === cite ? null : cite;
    setActive(next);
    if (next) setShown(next);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && active) {
      event.stopPropagation();
      setActive(null);
    }
  }

  const source = shown ? sources[shown - 1] : undefined;
  const open = Boolean(active && sources[active - 1]);
  const starts = sentences.map((_, i) => sentences.slice(0, i).reduce((sum, s) => sum + s.text.length, 0));

  const body = sentences.map((sentence, index) => {
    const start = starts[index];
    const offset = start + sentence.text.length;
    const cuts = [start, ...marks.filter(m => m > start && m < offset), offset];
    const parts: ReactNode[] = [];
    for (let k = 0; k < cuts.length - 1; k++) {
      const text = sentence.text.slice(cuts[k] - start, cuts[k + 1] - start);
      if (!text) continue;
      const animated = marks.includes(cuts[k]) && !reduced;
      parts.push(animated
        ? <motion.span key={cuts[k]} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={enter}>{text}</motion.span>
        : <span key={cuts[k]}>{text}</span>);
    }
    const cite = sentence.cite && sources[sentence.cite - 1] ? sentence.cite : undefined;
    const last = index === sentences.length - 1;
    const dim = active !== null && sentence.cite !== active;
    return (
      <span key={index}>
        <span className="transition-opacity duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit" style={{ opacity: dim ? DIM : 1 }}>
          {parts}
        </span>
        {cite && (
          <>
            {JOIN}
            <motion.button type="button"
              aria-label={`Source ${cite}: ${sources[cite - 1].title}`} aria-expanded={active === cite} aria-controls={card}
              onClick={() => toggle(cite)}
              initial={settled.has(cite) || reduced ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: T_MICRO, ease: easeMicro }}
              className="dl-focus-ring relative ml-[5px] inline-grid size-[18px] cursor-pointer place-items-center rounded-full bg-dl-hairline text-[12px] leading-4 font-medium text-dl-ink-secondary tabular-nums transition-[scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:text-dl-ink-primary motion-safe:active:scale-[.92] pointer-coarse:before:absolute pointer-coarse:before:-inset-3">
              {cite}
              <span aria-hidden
                className={cn("absolute inset-0 grid place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse transition-opacity duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit",
                  active === cite ? "opacity-100" : "opacity-0")}>
                {cite}
              </span>
            </motion.button>
          </>
        )}
        {last && streaming && (
          <>
            {JOIN}
            <span aria-hidden className="ml-[5px] inline-block size-[9px] animate-pulse rounded-full bg-dl-ink-primary align-[1px] motion-reduce:animate-none" />
          </>
        )}
        {!last && " "}
      </span>
    );
  });

  return (
    <div className={cn("flex w-full min-w-0 flex-col items-start", className)} onKeyDown={onKeyDown}>
      <p aria-busy={streaming} className="text-[14px] leading-[27px] tracking-[-0.08px] text-dl-ink-primary">{body}</p>
      <div className={cn("grid w-full transition-[grid-template-rows] motion-reduce:transition-none duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className={cn("min-h-0 overflow-clip transition-opacity [overflow-clip-margin:20px] motion-reduce:duration-dl-exit",
          open ? "opacity-100 duration-dl-travel ease-dl-travel" : "opacity-0 duration-dl-exit ease-dl-exit")}>
          <div className="pt-4 pb-6">
            <div id={card} role="region" aria-label="Source" aria-live="polite" inert={!open}
              className="relative w-full max-w-[304px] rounded-[16px] bg-dl-canvas p-3.5 shadow-dl-satellite">
              <AnimatePresence mode="popLayout" initial={false}>
                {source && <SourceCard key={shown} source={source} reduced={reduced} />}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
