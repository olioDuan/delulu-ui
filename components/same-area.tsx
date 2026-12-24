"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { EASE_ENTER, EASE_TRAVEL, T_ENTER, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SameAreaRatio = "4:3" | "1:1" | "3:4";

export interface SameAreaProps {
  defaultValue?: SameAreaRatio;
  onValueChange?: (value: SameAreaRatio) => void;
  /** Your own picture, centered in a 204px square and cropped to each shape. Defaults to a landscape. */
  children?: ReactNode;
  "aria-label"?: string;
}

const WIDEST = Math.log(4 / 3);
const OPTIONS = [
  { value: "4:3", t: WIDEST, label: "Landscape 4:3", target: "ratio-wide" },
  { value: "1:1", t: 0, label: "Square 1:1", target: "ratio-square" },
  { value: "3:4", t: -WIDEST, label: "Portrait 3:4", target: "ratio-tall" },
] as const;

const CANVAS = 204;
const PICTURE_AREA = 204 * 153;
const ICON_AREA = 300;
const PILL = 68;
const STEP = 76;
const COVERED = 22;

const size = (area: number, t: number) => ({
  w: Math.sqrt(area) * Math.exp(t / 2),
  h: Math.sqrt(area) * Math.exp(-t / 2),
});
const round = (n: number) => Math.round(n * 1000) / 1000;

function window_(t: number) {
  const { w, h } = size(PICTURE_AREA, t);
  return `inset(${round((CANVAS - h) / 2)}px ${round((CANVAS - w) / 2)}px round 24px)`;
}

function Landscape() {
  return (
    <svg width={CANVAS} height={CANVAS} viewBox="0 0 204 204" className="block">
      <rect width="204" height="204" fill="#dfe3cf" />
      <circle cx="127" cy="66" r="20" fill="#fbfdf3" />
      <path fill="#aebd8c" d="M0 123.4C40.8 105.1 81.6 104 122.4 120.4S190.4 133.6 204 111.2V204H0Z" />
      <path fill="#5f7345" d="M0 154C54.4 135.7 122.4 136.7 204 157.1V204H0Z" />
    </svg>
  );
}

function Frame({ t }: { t: number }) {
  const { w, h } = size(ICON_AREA, t);
  return (
    <svg width="26" height="24" viewBox="0 0 26 24" fill="none" aria-hidden="true">
      <rect x={round(13 - w / 2)} y={round(12 - h / 2)} width={round(w)} height={round(h)} rx="4"
        stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}

function Pill({ t }: { t: number }) {
  const x = ((WIDEST - t) / WIDEST) * STEP;
  return (
    <div data-pill="" className="absolute inset-0 bg-dl-inverse text-dl-ink-inverse"
      style={{ clipPath: `inset(0 ${round(220 - PILL - x)}px 0 ${round(x)}px round 24px)` }}>
      {OPTIONS.map((option, i) => (
        <span key={option.value} className="absolute top-3" style={{
          left: i * STEP + 21,
          opacity: Math.max(0, Math.min(1, (Math.abs(x - i * STEP) - COVERED) / 6)),
        }}>
          <Frame t={option.t} />
        </span>
      ))}
      <span className="absolute top-3" style={{ left: round(x + 21) }}>
        <Frame t={t} />
      </span>
    </div>
  );
}

export function SameArea({
  defaultValue = "4:3", onValueChange, children, "aria-label": label = "Aspect ratio",
}: SameAreaProps) {
  const reduced = useReducedMotion();
  const [value, setValue] = useState<SameAreaRatio>(defaultValue);
  const start = OPTIONS.find(option => option.value === defaultValue)!.t;
  const shape = useMotionValue<number>(start);
  const fade = useMotionValue(1);
  const [t, setT] = useState<number>(start);
  const [from, setFrom] = useState<number | null>(null);
  const [mix, setMix] = useState(1);

  useMotionValueEvent(shape, "change", setT);
  useMotionValueEvent(fade, "change", setMix);

  function select(next: (typeof OPTIONS)[number]) {
    if (next.value === value) return;
    setValue(next.value);
    onValueChange?.(next.value);
    shape.stop();
    fade.stop();
    if (!reduced) {
      setFrom(null);
      animate(shape, next.t, { duration: T_TRAVEL, ease: EASE_TRAVEL });
      return;
    }
    const back = from === next.t;
    const current = from !== null && fade.get() < 0.5 ? from : shape.get();
    const progress = back ? 1 - fade.get() : 0;
    setFrom(back ? shape.get() : current);
    shape.jump(next.t);
    setT(next.t);
    fade.jump(progress);
    setMix(progress);
    animate(fade, 1, { duration: T_ENTER, ease: EASE_ENTER, onComplete: () => setFrom(null) });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = OPTIONS.findIndex(option => option.value === value);
    const last = OPTIONS.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowDown: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowUp: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const group = event.currentTarget;
    if (group.contains(document.activeElement)) group.querySelectorAll("button")[next].focus();
    select(OPTIONS[next]);
  }

  const layers = from === null ? [{ t, opacity: 1 }] : [{ t: from, opacity: 1 - mix }, { t, opacity: mix }];

  return (
    <div className="relative h-[270px] w-[240px] select-none">
      <div aria-hidden="true" className="pointer-events-none absolute top-0 left-[18px] size-[204px] isolate [filter:drop-shadow(0_14px_14px_#00000024)]">
        {layers.map((layer, i) => (
          <div key={i} data-picture="" className="absolute inset-0 mix-blend-plus-lighter"
            style={{ clipPath: window_(layer.t), opacity: layer.opacity }}>
            {children ?? <Landscape />}
          </div>
        ))}
      </div>
      <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="absolute top-[222px] left-[10px] flex gap-2">
        {OPTIONS.map(option => (
          <button key={option.value} type="button" role="radio" aria-label={option.label}
            aria-checked={value === option.value} tabIndex={value === option.value ? 0 : -1} onClick={() => select(option)}
            className="dl-focus-ring-offset flex h-12 w-[68px] cursor-pointer items-center justify-center rounded-full text-dl-ink-muted transition-colors hover:text-dl-ink-primary">
            <Frame t={option.t} />
          </button>
        ))}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {from === null ? <Pill t={t} /> : (
            <div className="absolute inset-0 isolate">
              {layers.map((layer, i) => (
                <div key={i} className="absolute inset-0 mix-blend-plus-lighter" style={{ opacity: layer.opacity }}>
                  <Pill t={layer.t} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
