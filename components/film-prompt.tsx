"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { GRADIENTS, LAYERS, SCENES, type FilmScene, type Layer, type Mark } from "./film-prompt/scenes";

export { LAYERS, SCENES, type FilmScene, type Mark } from "./film-prompt/scenes";

export const WIDTH = 360;
export const PICTURE = { w: 212, h: 176 };
const RADIUS = 20;
const EVEN_GAP = 8;
export const SLIM = 40;
const BLEED = 6;

export const DEVELOP_MS = [1900, 3000, 2400, 3400] as const;
const developMs = (i: number) => DEVELOP_MS[i % DEVELOP_MS.length];

export const LAYER_TIMING: Record<Layer, readonly [number, number]> = {
  blocks: [0, 0.45],
  far: [0.2, 0.4],
  near: [0.32, 0.4],
  haze: [0.55, 0.42],
  detail: [0.6, 0.4],
};

type Phase = "rest" | "developing" | "ready" | "clearing";

export function layoutFrames(count: number, picked: number | null) {
  if (picked === null || count < 2) {
    const w = (WIDTH - EVEN_GAP * (count - 1)) / count;
    return Array.from({ length: count }, (_, i) => ({ x: i * (w + EVEN_GAP), w }));
  }
  const gap = (WIDTH - PICTURE.w - SLIM * (count - 1)) / (count - 1);
  let x = 0;
  return Array.from({ length: count }, (_, i) => {
    const w = i === picked ? PICTURE.w : SLIM;
    const box = { x, w };
    x += w + gap;
    return box;
  });
}

const windowClip = (k: number, w: number) =>
  `inset(${k}px ${(PICTURE.w - w) / 2 + k}px round ${RADIUS + BLEED - k}px)`;

const ease = (curve: readonly number[]) => `cubic-bezier(${curve.join(",")})`;

export interface FilmPromptProps {
  /** The prompt the bar starts with. */
  defaultPrompt?: string;
  /** Up to four pictures. Each generation shows them again, starting one further along. */
  scenes?: readonly FilmScene[];
  onGenerate?: (prompt: string) => void;
  onStop?: () => void;
  /** The picked frame's position, or `null` when every frame is even again. */
  onPickChange?: (index: number | null) => void;
  className?: string;
}

export function FilmPrompt({
  defaultPrompt = "One lamp left on",
  scenes = SCENES,
  onGenerate,
  onStop,
  onPickChange,
  className,
}: FilmPromptProps) {
  const reduced = useReducedMotion();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const pictures = scenes.slice(0, 4);
  const count = pictures.length;
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [phase, setPhase] = useState<Phase>("rest");
  const [generation, setGeneration] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const frames = useRef<(HTMLButtonElement | null)[]>([]);
  const timers = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
  }, []);
  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const pick = useCallback((next: number | null) => {
    setPicked(prev => {
      if (prev !== next) onPickChange?.(next);
      return next;
    });
  }, [onPickChange]);

  const develop = useCallback(() => {
    setPhase("developing");
    later(Math.max(...Array.from({ length: count }, (_, i) => developMs(i))) + 60, () => setPhase("ready"));
  }, [later, count]);

  const clear = useCallback((then?: () => void) => {
    clearTimers();
    pick(null);
    setPhase("clearing");
    later(T_EXIT * 1000, () => {
      setPhase("rest");
      if (then) later(50, then);
    });
  }, [clearTimers, later, pick]);

  const generate = useCallback(() => {
    if (phase === "clearing") return;
    if (phase === "developing") {
      clear();
      onStop?.();
      return;
    }
    if (!prompt.trim()) return;
    onGenerate?.(prompt.trim());
    if (phase === "rest") develop();
    else clear(() => {
      setGeneration(g => g + 1);
      develop();
    });
  }, [phase, prompt, clear, develop, onGenerate, onStop]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const reset = () => {
      clear(() => setGeneration(0));
      setPrompt(defaultPrompt);
    };
    el.addEventListener("reset", reset);
    return () => el.removeEventListener("reset", reset);
  }, [clear, defaultPrompt]);

  const onFrameKey = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: count - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      const next = Math.max(0, Math.min(count - 1, to));
      frames.current[next]?.focus();
      if (picked !== null) pick(next);
    } else if (event.key === "Escape" && picked !== null) {
      event.preventDefault();
      pick(null);
    }
  };

  const shown = phase === "developing" || phase === "ready";
  const working = phase === "developing";
  const layout = layoutFrames(count, picked);
  const travel = reduced ? "none" : `transform ${T_TRAVEL}s ${ease(EASE_TRAVEL)}, clip-path ${T_TRAVEL}s ${ease(EASE_TRAVEL)}`;
  const clipTravel = reduced ? "none" : `clip-path ${T_TRAVEL}s ${ease(EASE_TRAVEL)}`;
  const status = phase === "developing" ? "Developing four pictures"
    : phase === "ready" ? (picked === null ? `${count} pictures ready` : `Picture ${picked + 1} of ${count} open`)
    : "";

  return (
    <div ref={root} data-film-prompt="" data-phase={phase} className={cn("relative flex w-[360px] flex-col gap-5", className)}>
      <Gradients prefix={id} />
      <div role="group" aria-label="Pictures" className="relative" style={{ height: PICTURE.h }}>
        {pictures.map((_, i) => {
          const scene = pictures[(i + generation) % count];
          const { x, w } = layout[i];
          const d = developMs(i);
          const fade = (layer: Layer) => {
            if (phase === "clearing" || phase === "rest") return `opacity ${T_EXIT}s ${ease(EASE_EXIT)}`;
            const [delay, length] = LAYER_TIMING[layer];
            return `opacity ${Math.round(d * length)}ms cubic-bezier(0.35,0.1,0.3,1)${delay ? ` ${Math.round(d * delay)}ms` : ""}`;
          };
          const zoom = reduced || phase !== "rest" ? 1 : 1.06;
          const settle = reduced || phase !== "developing" ? "none" : `transform ${d}ms cubic-bezier(0.2,0.7,0.2,1)`;
          const open = picked === i;
          return (
            <button
              key={i}
              ref={el => { frames.current[i] = el; }}
              type="button"
              disabled={phase !== "ready"}
              aria-pressed={phase === "ready" ? open : undefined}
              aria-label={phase === "ready" ? scene.label : `Frame ${i + 1}`}
              data-frame={i}
              data-open={open ? "" : undefined}
              onClick={() => pick(open ? null : i)}
              onKeyDown={event => onFrameKey(event, i)}
              className="group pointer-events-none absolute top-0 left-0 outline-none"
              style={{
                width: PICTURE.w + BLEED * 2,
                height: PICTURE.h + BLEED * 2,
                transform: `translate(${+(x + w / 2 - PICTURE.w / 2 - BLEED).toFixed(2)}px, ${-BLEED}px)`,
                transition: travel,
              }}
            >
              <span aria-hidden="true" data-ring=""
                className="absolute inset-0 bg-dl-halo opacity-0 group-focus-visible:opacity-100"
                style={{ clipPath: windowClip(1, w), transition: `${clipTravel === "none" ? "" : `${clipTravel}, `}opacity ${T_PRESS}s` }} />
              <span aria-hidden="true"
                className="absolute inset-0 bg-dl-ink-primary opacity-0 group-focus-visible:opacity-100"
                style={{ clipPath: windowClip(4, w), transition: `${clipTravel === "none" ? "" : `${clipTravel}, `}opacity ${T_PRESS}s` }} />
              <span data-window="" className={cn("absolute inset-0 overflow-hidden bg-dl-hover", phase === "ready" && "pointer-events-auto cursor-pointer")}
                style={{ clipPath: windowClip(BLEED, w), transition: clipTravel }}>
                <span aria-hidden="true" className="absolute" data-zoom={zoom}
                  style={{ left: BLEED, top: BLEED, width: PICTURE.w, height: PICTURE.h, transform: `scale(${zoom})`, transition: settle }}>
                  {LAYERS.map(layer => (
                    <span key={layer} data-layer={layer} className="absolute inset-0" style={{ opacity: shown ? 1 : 0, transition: fade(layer) }}>
                      <Picture marks={scene[layer]} paint={id} />
                    </span>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex h-14 items-center justify-between gap-3 rounded-[28px] border border-[rgb(var(--dl-shadow-ink)/0.05)] bg-dl-canvas pr-[7px] pl-[22px] shadow-[0_8px_11px_rgb(0_0_0/0.08)]">
        <input
          aria-label="Prompt"
          value={prompt}
          onChange={event => setPrompt(event.target.value)}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (phase === "rest" || phase === "ready") generate();
          }}
          className="h-full min-w-0 flex-1 bg-transparent font-sans text-[16px] font-medium text-dl-ink-primary outline-none"
        />
        <button
          type="button"
          aria-label={working ? "Stop" : "Generate"}
          disabled={!working && !prompt.trim()}
          onClick={generate}
          className={cn(
            "relative grid size-[42px] shrink-0 place-items-center rounded-full transition-colors duration-dl-press ease-dl-press dl-focus-ring-offset disabled:cursor-default",
            working || prompt.trim() ? "bg-dl-inverse text-dl-ink-inverse" : "bg-[rgb(var(--dl-shadow-ink)/0.08)] text-dl-ink-faint",
          )}
        >
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 19 19" fill="none" stroke="currentColor"
            strokeWidth="1.78125" strokeLinecap="round" strokeLinejoin="round" data-icon="arrow"
            className="absolute"
            style={{
              opacity: working ? 0 : 1,
              transform: working && !reduced ? "scale(.6)" : "scale(1)",
              transition: working ? `opacity ${T_EXIT}s ${ease(EASE_EXIT)}, transform ${T_EXIT}s ${ease(EASE_EXIT)}`
                : `opacity ${T_ENTER}s ${ease(EASE_ENTER)}, transform var(--dl-motion-micro)`,
            }}>
            <path d="M3.95833 9.5L9.5 3.95833L15.0417 9.5" />
            <path d="M9.5 15.0417V3.95833" />
          </svg>
          <span aria-hidden="true" data-icon="stop" className="absolute size-3 rounded-[3px] bg-current"
            style={{
              opacity: working ? 1 : 0,
              transform: working || reduced ? "scale(1)" : "scale(.6)",
              transition: working ? `opacity ${T_ENTER}s ${ease(EASE_ENTER)}, transform var(--dl-motion-micro)`
                : `opacity ${T_EXIT}s ${ease(EASE_EXIT)}, transform ${T_EXIT}s ${ease(EASE_EXIT)}`,
            }} />
        </button>
      </div>

      <span role="status" aria-live="polite" className="sr-only">{status}</span>
    </div>
  );
}

function Gradients({ prefix }: { prefix: string }) {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <defs>
        {Object.entries(GRADIENTS).map(([name, { radial, stops }]) => {
          const children = stops.map(([offset, color, opacity = 1]) => (
            <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
          ));
          return radial
            ? <radialGradient key={name} id={`${prefix}-${name}`}>{children}</radialGradient>
            : <linearGradient key={name} id={`${prefix}-${name}`} x1="0" y1="0" x2="0" y2="1">{children}</linearGradient>;
        })}
      </defs>
    </svg>
  );
}

function Picture({ marks, paint }: { marks: readonly Mark[]; paint: string }) {
  const color = (value?: string) => value?.startsWith("@") ? `url(#${paint}-${value.slice(1)})` : value;
  return (
    <svg width={PICTURE.w} height={PICTURE.h} viewBox="0 0 212 176" className="block" overflow="hidden">
      {marks.map((mark, k) => (
        <path key={k} d={mark.d}
          fill={mark.fill ? color(mark.fill) : "none"}
          stroke={color(mark.stroke)} strokeWidth={mark.width} strokeLinecap="round" strokeLinejoin="round"
          fillRule={mark.evenodd ? "evenodd" : undefined} opacity={mark.opacity} />
      ))}
    </svg>
  );
}
