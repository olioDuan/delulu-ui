"use client";

import { AnimatePresence, animate, motion, motionValue, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface FacetBlotsProps {
  rows: readonly (readonly string[])[];
  records: readonly (readonly string[])[];
  value: readonly string[];
  onValueChange: (next: string[]) => void;
}

function Digit({ digit, count }: { digit: string; count: number }) {
  const measure = useRef<HTMLSpanElement>(null);
  const width = useMotionValue<number | "auto">("auto");
  const track = useRef<HTMLSpanElement>(null);
  const previous = useRef({ digit, count });
  const position = useMotionValue(0);
  const y = useTransform(position, n => `${-100 * n}%`);
  const [initial] = useState(digit);

  useLayoutEffect(() => {
    const glyph = measure.current!;
    let target: number | undefined;
    const sync = () => {
      const next = parseFloat(getComputedStyle(glyph).width);
      if (!Number.isFinite(next) || next === target) return;
      target = next;
      width.stop();
      const current = width.get();
      if (current === "auto") width.set(next);
      else if (current !== next) animate(width, next, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(glyph);
    return () => observer.disconnect();
  }, [digit, width]);

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { digit, count };
    if (old.digit === digit) return;
    const root = track.current!;
    position.stop();
    const here = position.get();
    const direction = count > old.count ? 1 : -1;
    const target = direction > 0 ? Math.ceil(here) + 1 : Math.floor(here) - 1;
    const faces = Array.from(root.children) as HTMLElement[];
    const distance = (face: HTMLElement) => face.textContent ? Math.abs(Number(face.dataset.slot) - here) : Infinity;
    const returning = faces.find(face => face.textContent === digit && distance(face) < 1);
    const slot = returning ? Number(returning.dataset.slot) : target;
    if (!returning) {
      const spare = faces.find(face => distance(face) >= 1)!;
      spare.textContent = digit;
      spare.dataset.slot = String(slot);
      spare.style.transform = `translateY(${100 * slot}%)`;
    }
    for (const face of faces) {
      if (Number(face.dataset.slot) !== slot && distance(face) >= 1) face.textContent = "";
    }
    animate(position, slot, { duration: T_TRAVEL, ease: EASE_TRAVEL });
  }, [count, digit, position]);

  return <motion.span className="relative block h-full shrink-0" style={{ width, clipPath: "inset(0 -1em)" }}>
    <span ref={measure} className="invisible block w-max">{digit}</span>
    <motion.span ref={track} className="absolute inset-0" style={{ y }}>
      <span className="absolute inset-0 flex justify-center" data-slot="0">{initial}</span>
      <span className="absolute inset-0 flex justify-center" data-slot="-1" />
      <span className="absolute inset-0 flex justify-center" data-slot="1" />
    </motion.span>
  </motion.span>;
}

function Chip({ label, selected, disabled, toggle, widths, index, reduced }: {
  label: string; selected: boolean; disabled: boolean; toggle: () => void;
  widths: MotionValue<number>[]; index: number; reduced: boolean;
}) {
  const width = widths[index];
  const x = useTransform(() => widths.reduce((sum, w, i) =>
    sum + Math.sign(i - index) * 12 * (1 - w.get()), 0));
  const inset = useTransform(width, n => `inset(0 ${12 * (1 - n)}px round 25px)`);
  const edge = useTransform(width, n => `inset(0 ${12 * (1 - n)}px round 26px)`);
  const gap = useTransform(width, n => `inset(0 ${12 * (1 - n)}px round 27px)`);
  const halo = useTransform(width, n => `inset(0 ${12 * (1 - n)}px round 29px)`);
  const shift = useTransform(width, n => 12 * (n - 1));
  const radius = useMotionValue(selected ? 1 : 0);
  const circle = useTransform(radius, n => `circle(${n * 145}% at var(--px,50%) var(--py,50%))`);
  const pressed = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const goal = Number(selected);
    for (const v of [width, radius]) {
      v.stop();
      if (reduced) v.set(goal);
      else if (v.get() !== goal) animate(v, goal, {
        delay: selected ? 0 : T_PRESS, duration: selected ? T_TRAVEL : T_EXIT, ease: EASE_TRAVEL,
      });
    }
    return () => { width.stop(); radius.stop(); };
  }, [selected, reduced, radius, width]);

  return <motion.div style={{ x }} className="group relative shrink-0 drop-shadow-[0_8px_11px_rgb(0_0_0/0.08)]">
    <motion.span aria-hidden style={{ clipPath: halo }} className="pointer-events-none absolute -inset-1 hidden bg-dl-ink-primary group-has-focus-visible:block" />
    <motion.span aria-hidden style={{ clipPath: gap }} className="pointer-events-none absolute -inset-0.5 hidden bg-dl-canvas group-has-focus-visible:block" />
    <motion.span aria-hidden style={{ clipPath: edge }} className="pointer-events-none absolute -inset-px bg-dl-ink-primary/5" />
    <motion.button type="button" aria-label={label} aria-pressed={selected} disabled={disabled} style={{ clipPath: inset }}
      whileTap={reduced || disabled ? undefined : { scale: .97 }} transition={{ duration: T_PRESS }}
      className="relative flex h-[50px] cursor-pointer items-center whitespace-nowrap pr-5 pl-11 outline-none disabled:cursor-default"
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect();
        pressed.current = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
      }}
      onPointerCancel={() => { pressed.current = null; }}
      onClick={event => {
        const point = event.detail ? pressed.current : null;
        const el = event.currentTarget;
        el.style.setProperty("--px", `${100 * (point?.x ?? .5)}%`);
        el.style.setProperty("--py", `${100 * (point?.y ?? .5)}%`);
        pressed.current = null;
        toggle();
      }}>
      <motion.span aria-hidden className="absolute inset-0 flex items-center bg-dl-canvas pl-11"
        animate={{ opacity: disabled ? .62 : 1 }} transition={{ duration: T_EXIT }}>
        <motion.span style={{ x: shift }}>{label}</motion.span>
      </motion.span>
      <motion.span aria-hidden className="absolute inset-0 flex items-center bg-dl-ink-primary pl-11 text-dl-ink-inverse"
        style={{ clipPath: reduced ? "none" : circle }} initial={false}
        animate={{ opacity: reduced ? Number(selected) : 1 }} transition={{ duration: T_EXIT }}>
        <motion.span style={{ x: shift }}>{label}</motion.span>
      </motion.span>
      <svg aria-hidden className="absolute left-5 text-dl-ink-inverse" width="16" height="16" viewBox="0 0 16 16" fill="none">
        <motion.path d="M2 8.5 6 12 14 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
          initial={false} animate={{ pathLength: reduced ? 1 : Number(selected), opacity: Number(selected) }}
          transition={{ duration: reduced ? T_EXIT : selected ? T_ENTER : T_PRESS }} />
      </svg>
      <span aria-hidden className="invisible">{label}</span>
    </motion.button>
  </motion.div>;
}

function Row({ labels, value, matches, onValueChange, reduced }: {
  labels: readonly string[]; matches: FacetBlotsProps["records"]; reduced: boolean;
} & Pick<FacetBlotsProps, "value" | "onValueChange">) {
  const [widths] = useState(() => labels.map(label => motionValue(Number(value.includes(label)))));
  return <div className="flex gap-2.5">
    {labels.map((label, index) => {
      const selected = value.includes(label);
      return <Chip key={label} {...{ label, index, selected, widths, reduced }}
        disabled={!selected && !matches.some(record => record.includes(label))}
        toggle={() => onValueChange(selected ? value.filter(item => item !== label) : [...value, label])} />;
    })}
  </div>;
}

export function FacetBlots({ rows, records, value, onValueChange }: FacetBlotsProps) {
  const reduced = useReducedMotion();
  const matches = records.filter(record => value.every(label => record.includes(label)));
  const count = matches.length;
  const digits = String(count).padStart(String(records.length).length, " ");
  return <div role="group" aria-label="Filters" className="flex w-max flex-col items-center gap-2.5 font-sans text-[17px] font-semibold text-dl-ink-primary">
    {rows.map(labels => <Row key={JSON.stringify(labels)} {...{ labels, value, matches, onValueChange, reduced }} />)}
    <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{count} results</span>
    <div aria-hidden className="mt-4 flex h-[46px] text-[40px] leading-[46px] tracking-[-1.5px] proportional-nums">
      {[...digits].map((digit, i) => reduced ? (
        <span key={digits.length - i} className="relative h-full">
          <span className="invisible">{digit}</span>
          <AnimatePresence initial={false}>
            <motion.span key={digit} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              exit={{ opacity: 0 }} transition={{ duration: T_EXIT }}>{digit}</motion.span>
          </AnimatePresence>
        </span>
      ) : <Digit key={digits.length - i} {...{ digit, count }} />)}
    </div>
  </div>;
}
