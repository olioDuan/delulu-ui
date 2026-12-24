"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { EASE_ENTER, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type GiveWayPicture = { name: string; src: string };
type Pictures = readonly [GiveWayPicture, GiveWayPicture, GiveWayPicture, GiveWayPicture];
export interface GiveWayProps {
  pictures?: Pictures;
  onSelect?: (picture: GiveWayPicture, index: number) => void;
  "aria-label"?: string;
}

const defaults: Pictures = [
  { name: "Dunes", src: "/give-way/dunes.svg" },
  { name: "Harbor", src: "/give-way/harbor.svg" },
  { name: "Grove", src: "/give-way/grove.svg" },
  { name: "Heath", src: "/give-way/heath.svg" },
];

const indices = [0, 1, 2, 3];

function edges(active: number) {
  return indices.map(i => active < 0 ? i * 76 : i * 36 + (i > active ? 160 : 0)).concat(304);
}

function Strip({ picture, index, selected, seams, sample, reduced }: {
  picture: GiveWayPicture;
  index: number;
  selected: boolean;
  seams: MotionValue<number[]>;
  sample: boolean;
  reduced: boolean;
}) {
  const width = useTransform(() => seams.get()[index + 1] - seams.get()[index]);
  const x = useTransform(() => seams.get()[index] + index * 8 + (width.get() - 196) / 2);
  const clipPath = useTransform(() => {
    const inset = (196 - width.get()) / 2;
    return `inset(0px ${inset}px round ${Math.min(24, width.get() / 2)}px)`;
  });
  const imageX = useTransform(() => sample ? -Math.min(27, (196 - width.get()) / 2) : 0);
  const left = useTransform(() => (196 - width.get()) / 2 + 18);
  const opacity = useTransform(() => Math.min(1, Math.max(0, sample ? (width.get() - 116) / 56 : (width.get() - 188) / 8)));
  const y = useTransform(() => reduced ? 0 : 10 * (1 - opacity.get()));

  return (
    <motion.div className="absolute inset-y-0 left-0 w-[196px] bg-dl-subtle" style={{ x, clipPath }}>
      <motion.div className="absolute inset-0 bg-cover bg-center" style={{
        x: imageX, backgroundImage: `url(${JSON.stringify(picture.src)})`,
      }} />
      <motion.div initial={false} animate={{ opacity: selected ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : selected ? T_ENTER : T_EXIT / 2, ease: EASE_ENTER }}>
        <motion.div className="absolute inset-0" style={{ opacity }}>
          <div className="absolute inset-x-0 bottom-0 h-20" style={{
            background: sample ? "linear-gradient(transparent, #0004)" : "linear-gradient(transparent, #0009 45%)",
          }} />
          <motion.span className="absolute bottom-4 left-0 max-w-40 truncate text-[22px] leading-7 font-semibold tracking-[-0.5px] text-white"
            style={{ x: left, y }}>{picture.name}</motion.span>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

function Layout({ pictures, active, reduced }: { pictures: Pictures; active: number; reduced: boolean }) {
  const seams = useMotionValue(edges(active));
  useLayoutEffect(() => {
    if (reduced) return;
    seams.stop();
    const from = seams.get();
    const to = edges(active);
    if (from.every((v, i) => v === to[i])) return;
    const progress = animate(0, 1, {
      duration: T_TRAVEL, ease: EASE_TRAVEL,
      onUpdate: t => seams.set(from.map((v, i) => v + (to[i] - v) * t)),
    });
    return () => progress.stop();
  }, [active, reduced, seams]);

  return (
    <motion.div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden"
      initial={{ opacity: reduced ? 0 : 1 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: T_EXIT, ease: EASE_ENTER }}>
      {pictures.map((picture, index) => (
        <Strip key={index} {...{ picture, index, seams, reduced }} selected={active === index} sample={pictures === defaults} />
      ))}
    </motion.div>
  );
}

export function GiveWay({ pictures = defaults, onSelect, "aria-label": label = "Pictures" }: GiveWayProps) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const target = edges(active);

  useLayoutEffect(() => {
    if (active < 0) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setActive(-1);
    }
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [active]);

  return (
    <div role="group" aria-label={label} ref={root} className="relative h-[220px] w-[328px] shrink-0"
      onPointerLeave={e => { if (e.pointerType !== "touch") setActive(-1); }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setActive(-1); }}>
      <AnimatePresence initial={false}>
        <Layout key={reduced ? active : "travel"} {...{ pictures, active, reduced }} />
      </AnimatePresence>
      {pictures.map((picture, i) => (
        <button key={i} type="button"
          aria-label={picture.name}
          aria-expanded={active === i}
          className="group absolute inset-y-0 cursor-pointer outline-none"
          style={{
            left: target[i] + i * 8 - (i > 0 ? 4 : 0),
            width: target[i + 1] - target[i] + (i === 0 || i === 3 ? 4 : 8),
          }}
          onPointerEnter={e => { if (e.pointerType !== "touch") setActive(i); }}
          onPointerMove={e => { if (e.pointerType !== "touch") setActive(i); }}
          onPointerDown={e => { touch.current = e.pointerType === "touch"; }}
          onPointerCancel={() => { touch.current = false; }}
          onFocus={() => { if (!touch.current) setActive(i); }}
          onClick={() => {
            touch.current = false;
            setActive(i);
            if (active === i) onSelect?.(picture, i);
          }}
          onKeyDown={e => {
            touch.current = false;
            if (e.key === "Escape") {
              if (active >= 0 && e.isTrusted) e.stopPropagation();
              setActive(-1);
              return;
            }
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              const index = active < 0 ? i : active;
              setActive(index);
              if (!e.repeat) onSelect?.(pictures[index], index);
              return;
            }
            const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
            if (!step) return;
            e.preventDefault();
            const next = ((active < 0 ? i : active) + step + 4) % 4;
            setActive(next);
            if (e.isTrusted) root.current?.querySelectorAll("button")[next].focus({ preventScroll: true });
          }}
        >
          <span aria-hidden className="pointer-events-none absolute inset-y-0 rounded-[24px] group-focus-visible:shadow-[var(--dl-focus-ring)]"
            style={{ left: i > 0 ? 4 : 0, right: i < 3 ? 4 : 0 }} />
        </button>
      ))}
    </div>
  );
}
