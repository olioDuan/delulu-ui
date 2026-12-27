"use client";

import { animate } from "motion/react";
import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type HopLabelProps = Omit<ComponentProps<"input">, "type" | "placeholder" | "children"> & {
  label: string;
  /** Float an empty label without moving keyboard focus. */
  floated?: boolean;
};

const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function HopLabel({ label, floated, value, defaultValue, onChange, onFocus, onBlur,
  className, ...props }: HopLabelProps) {
  const [focused, setFocused] = useState(false);
  const [filled, setFilled] = useState(!!String(defaultValue ?? ""));
  const raised = focused || !!floated || (value == null ? filled : !!String(value));
  const reduced = useReducedMotion();
  const letters = useRef<HTMLSpanElement>(null);
  const outline = useRef<HTMLSpanElement>(null);
  const progress = useRef(Number(raised));
  const glyphs = Array.from(new Intl.Segmenter().segment(label), part => part.segment);

  useLayoutEffect(() => {
    const row = letters.current!;
    const border = outline.current!;
    const nodes = Array.from(row.children) as HTMLElement[];
    let offsets: number[] = [];
    let width = 0;
    const draw = (time: number) => {
      progress.current = time;
      const gap = clamp((time - 0.19) / 0.55) * (width * 13 / 18 + 16);
      border.style.clipPath = `polygon(0 0,21px 0,21px 4px,${21 + gap}px 4px,${21 + gap}px 0,100% 0,100% 100%,0 100%)`;
      nodes.forEach((node, i) => {
        const delay = 0.36 * i / Math.max(1, nodes.length - 1);
        const t = clamp((time - delay) / 0.64);
        const p = t * t * (3 - 2 * t);
        const x = (5 - offsets[i] * 5 / 18) * p;
        const y = -30 * p - 10 * Math.sin(Math.PI * p);
        node.style.transform = `translate(${x}px,${y}px) scale(${1 - p * 5 / 18})`;
        node.style.setProperty("--hop-ink", String(p));
      });
    };
    const measure = () => {
      offsets = nodes.map(node => node.offsetLeft);
      width = row.offsetWidth;
      draw(progress.current);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(row);
    const end = Number(raised);
    const distance = Math.abs(end - progress.current);
    const playback = !reduced && distance ? animate(progress.current, end, {
      duration: distance * (raised ? T_TRAVEL / 0.64 : T_EXIT / 0.64),
      ease: "linear", onUpdate: draw,
    }) : undefined;
    if (!playback) draw(end);
    return () => {
      playback?.stop();
      observer?.disconnect();
    };
  }, [label, raised, reduced]);

  return (
    <label className="relative block h-20 w-[300px] max-w-full font-sans font-medium text-dl-ink-primary tabular-nums">
      <span aria-hidden ref={outline} className="pointer-events-none absolute inset-x-0 top-[15px] h-[62px] rounded-[19px] border-2 border-dl-hairline-strong">
        <span className="absolute -inset-[2px] rounded-[inherit] border-2 border-dl-ink-primary transition-opacity duration-dl-press"
          style={{ opacity: Number(raised) }} />
      </span>
      <span aria-hidden ref={letters} className="pointer-events-none absolute top-[33px] left-6 flex whitespace-pre text-[18px]/[26px] text-dl-ink-muted">
        {glyphs.map((glyph, i) => (
          <span key={i} className="relative origin-left">
            {glyph}<span className="absolute inset-0 text-dl-ink-primary opacity-[var(--hop-ink,0)]">{glyph}</span>
          </span>
        ))}
      </span>
      <input {...props} type="text" aria-label={label} value={value} defaultValue={defaultValue}
        className={`absolute inset-x-0 top-[15px] h-[62px] w-full rounded-[19px] bg-transparent px-6 text-[18px]/[26px] outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-dl-ink-primary/20 ${className ?? ""}`}
        onFocus={event => { setFocused(true); onFocus?.(event); }}
        onBlur={event => { setFocused(false); setFilled(!!event.currentTarget.value); onBlur?.(event); }}
        onChange={event => { setFilled(!!event.currentTarget.value); onChange?.(event); }} />
    </label>
  );
}
