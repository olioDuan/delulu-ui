"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_ENTER, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface DoorReelProps {
  /** The moment the doors open. Wins over `seconds`. */
  opensAt?: number | Date;
  /** Or count down this long from mount. Unlike `opensAt`, the server can render it. */
  seconds?: number;
  /** Called once, when the countdown reaches zero while mounted. */
  onOpen?: () => void;
  /** Called when the open pill is pressed. */
  onEnter?: () => void;
  className?: string;
}

const UNITS = ["days", "hr", "min", "sec"] as const;
const W = 352;
const H = 97;
const REST_X = [38, 130, 222, 314];
const END_X = REST_X.map(x => W / 2 + ((x - W / 2) * 85) / 138);
const REST_Y = 38;
const END_Y = 48.5;
const RADIUS = 42;
const LABEL = "Doors open";

const FUSE = T_TRAVEL * 2000;
const SPLIT = T_TRAVEL * 1400;
const FADE = T_ENTER * 1000;
const LAND = T_TRAVEL * 1000;
const CELL = 74;
const CARRY = 70;
const LATE = 2500;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const round = (v: number) => Math.round(v * 100) / 100;

export function splitSeconds(total: number): string[] {
  return [Math.floor(total / 86400), Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
    .map(n => String(n).padStart(2, "0"));
}

function fuseAt(p: number) {
  const gather = travelEase(clamp((p - 0.05) / 0.85));
  return {
    xs: REST_X.map((x, i) => x + (END_X[i] - x) * gather),
    y: REST_Y + (END_Y - REST_Y) * gather,
    r: RADIUS * Math.sin((clamp(p / 0.22) * Math.PI) / 2),
    merge: smooth(clamp((p - 0.25) / 0.7)),
  };
}

export function fusePath(p: number): string {
  if (p <= 0) return "";
  const { xs, y, r, merge } = fuseAt(p);
  const R = round(r);
  let d = xs.map(x => `M${round(x - r)} ${round(y)}A${R} ${R} 0 1 1 ${round(x + r)} ${round(y)}`
    + `A${R} ${R} 0 1 1 ${round(x - r)} ${round(y)}Z`).join("");
  for (let i = 0; i < 3; i++) {
    const gap = xs[i + 1] - xs[i];
    const overlap = 2 * r - gap;
    if (overlap <= 0) continue;
    const cross = Math.acos(gap / (2 * r));
    const angle = cross + (Math.PI / 2 - cross) * merge * clamp(overlap / (0.3 * r));
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const left = xs[i] + r * cos;
    const right = xs[i + 1] - r * cos;
    const handle = (right - left) / 3;
    const top = y - r * sin;
    const bottom = y + r * sin;
    const inX = round(left + handle * sin);
    const outX = round(right - handle * sin);
    const inTop = round(top + handle * cos);
    const inBottom = round(bottom - handle * cos);
    d += `M${round(left)} ${round(top)}C${inX} ${inTop} ${outX} ${inTop} ${round(right)} ${round(top)}`
      + `L${round(right)} ${round(bottom)}C${outX} ${inBottom} ${inX} ${inBottom} ${round(left)} ${round(bottom)}Z`;
  }
  return d;
}

function paint(root: HTMLElement, p: number, reduced: boolean) {
  const find = <T extends Element>(selector: string) => root.querySelectorAll<T & (HTMLElement | SVGElement)>(selector);
  const svg = find<SVGSVGElement>("[data-blob]")[0];
  const ink = find<HTMLElement>("[data-ink]")[0];
  const label = find<HTMLElement>("[data-label]")[0];
  const d = reduced ? (p > 0 ? fusePath(1) : "") : fusePath(p);
  svg.firstElementChild!.setAttribute("d", d);
  svg.style.opacity = String(reduced ? p : 1);
  ink.style.clipPath = d && !reduced ? `path("${d}")` : "inset(100%)";

  const { xs, y } = fuseAt(p);
  const gone = reduced ? clamp(p * 2) : clamp((p - 0.3) / 0.3);
  const size = 1 - 0.3 * clamp(p / 0.6);
  const still = reduced || p <= 0;
  for (const selector of ["[data-group]", "[data-ink-group]"]) {
    find<HTMLElement>(selector).forEach((group, i) => {
      group.style.transform = still ? "" : `translate(${round(xs[i] - REST_X[i])}px, ${round(y - REST_Y)}px)`;
      group.style.opacity = String(1 - gone);
      (group.firstElementChild as HTMLElement).style.transform = still ? "" : `scale(${round(size)})`;
    });
  }
  find<HTMLElement>("[data-unit]").forEach(unit => (unit.style.opacity = String(1 - clamp(p / 0.2))));

  const shown = reduced ? p : smooth(clamp((p - 0.65) / 0.35));
  label.style.opacity = String(round(shown));
  label.style.transform = reduced || shown >= 1 ? "" : `scale(${round(0.9 + 0.1 * shown)})`;
}

function Digit({ value, roll, delay, reduced }: { value: string; roll: boolean; delay: number; reduced: boolean }) {
  const [state, setState] = useState<{ value: string; out: string | null; turn: number }>({ value, out: null, turn: 0 });
  if (state.value !== value) setState({ value, out: roll ? state.value : null, turn: state.turn + 1 });
  else if (!roll && state.out !== null) setState({ ...state, out: null });
  const next = useRef<HTMLSpanElement>(null);
  const prev = useRef<HTMLSpanElement>(null);
  const rolling = state.out !== null;

  useLayoutEffect(() => {
    if (!rolling) return;
    const settle = () => setState(s => ({ ...s, out: null }));
    if (!next.current?.animate || !prev.current) return settle();
    const options: KeyframeAnimationOptions = {
      duration: T_TRAVEL * 1000, delay, fill: "both", easing: `cubic-bezier(${EASE_TRAVEL.join(",")})`,
    };
    const arrive = next.current.animate(
      reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${CELL}px)` }, { transform: "translateY(0px)" }],
      options,
    );
    const leave = prev.current.animate(
      reduced
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: "translateY(0px)", opacity: 1 }, { transform: `translateY(${-CELL}px)`, opacity: 0 }],
      options,
    );
    leave.onfinish = settle;
    return () => {
      arrive.cancel();
      leave.cancel();
    };
  }, [state.turn, rolling, delay, reduced]);

  return (
    <span className="relative block h-[76px] w-[calc(0.6em-3px)]" style={{ clipPath: "inset(0 -8px)" }}>
      {state.out !== null && (
        <span key={`out-${state.turn}`} ref={prev} className="absolute inset-0 flex justify-center">{state.out}</span>
      )}
      <span key={state.turn} ref={next} data-digit="" className="absolute inset-0 flex justify-center">{state.value}</span>
    </span>
  );
}

const windowClass = "flex h-[76px] justify-center text-[62px] leading-[76px] font-semibold tracking-[-3px] tabular-nums";

export function DoorReel({ opensAt, seconds = 0, onOpen, onEnter, className }: DoorReelProps) {
  const reduced = !!useReducedMotion();
  const target = opensAt === undefined ? undefined : +opensAt;
  const [view, setView] = useState<{ left: number | null; roll: boolean; snap: boolean }>(() => ({
    left: target === undefined ? Math.max(0, Math.ceil(seconds)) : null, roll: false, snap: false,
  }));
  const open = view.left === 0;
  const last = useRef(view.left);
  const opened = useRef(onOpen);
  useLayoutEffect(() => {
    opened.current = onOpen;
  });

  useEffect(() => {
    const deadline = target ?? Date.now() + seconds * 1000;
    let timer: number | undefined;
    let at = Date.now();
    const update = (from: "arm" | "tick" | "return") => {
      window.clearTimeout(timer);
      const now = Date.now();
      const left = Math.max(0, Math.ceil((deadline - now) / 1000));
      const before = last.current;
      const snap = from === "return" || document.hidden || before === null || (from === "tick" && now - at > LATE);
      at = now;
      last.current = left;
      setView({ left, snap, roll: !snap && before !== 0 });
      if (left === 0 && before !== null && before > 0) opened.current?.();
      if (left > 0) timer = window.setTimeout(() => update("tick"), deadline - now - (left - 1) * 1000 + 4);
    };
    const back = () => {
      if (!document.hidden) update("return");
    };
    update("arm");
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [target, seconds]);

  const box = useRef<HTMLDivElement>(null);
  const fuse = useRef({ p: 0, to: 0, raf: 0, timer: 0, ready: false });
  const stop = () => {
    cancelAnimationFrame(fuse.current.raf);
    window.clearTimeout(fuse.current.timer);
  };
  useEffect(() => stop, []);

  useLayoutEffect(() => {
    const m = fuse.current;
    const root = box.current!;
    const to = view.left === 0 ? 1 : 0;
    if (!m.ready || view.snap) {
      stop();
      m.ready = true;
      m.p = m.to = to;
      paint(root, to, reduced);
      return;
    }
    if (m.to === to) return paint(root, m.p, reduced);
    stop();
    m.to = to;
    const from = m.p;
    const duration = (reduced ? FADE : to ? FUSE : SPLIT) * Math.abs(to - from);
    let start = -1;
    const frame = (now: number) => {
      if (start < 0) start = now;
      const u = duration ? clamp((now - start) / duration) : 1;
      m.p = from + (to - from) * u;
      paint(root, m.p, reduced);
      if (u < 1) m.raf = requestAnimationFrame(frame);
    };
    const begin = () => (m.raf = requestAnimationFrame(frame));
    if (to && from === 0 && !reduced) m.timer = window.setTimeout(begin, LAND);
    else begin();
  }, [view, reduced]);

  const parts = splitSeconds(view.left ?? 0);
  const spoken = ["day", "hour", "minute", "second"]
    .map((unit, i) => `${Number(parts[i])} ${unit}${Number(parts[i]) === 1 ? "" : "s"}`)
    .join(", ");

  return (
    <div
      ref={box}
      data-door-reel=""
      className={cn(
        "relative h-[97px] w-[352px] shrink-0 font-sans select-none",
        "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press has-[button:active]:scale-[0.97]",
        "motion-reduce:transition-none motion-reduce:has-[button:active]:scale-100",
        className,
      )}
    >
      <div
        role={open ? undefined : "timer"}
        aria-label={open ? undefined : `Opens in ${spoken}`}
        aria-hidden={open || undefined}
        className={cn("absolute inset-0", view.left === null && "invisible")}
      >
        {UNITS.map((unit, i) => (
          <div key={unit} data-group={unit} aria-hidden="true" className="absolute top-0 flex w-[76px] flex-col items-center gap-1" style={{ left: i * 92 }}>
            <div className={cn(windowClass, "text-dl-ink-primary")}>
              {[...parts[i]].map((digit, j) => (
                <Digit key={parts[i].length - j} value={digit} roll={view.roll} delay={(3 - i) * CARRY} reduced={reduced} />
              ))}
            </div>
            <span data-unit="" className="text-[14px] leading-[17px] font-medium text-dl-ink-muted">{unit}</span>
          </div>
        ))}
      </div>

      <svg data-blob="" aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 overflow-visible">
        <path d="" style={{ fill: "var(--dl-bg-inverse)" }} />
      </svg>
      <div data-ink="" aria-hidden="true" className="pointer-events-none absolute inset-0 text-dl-ink-inverse" style={{ clipPath: "inset(100%)" }}>
        {UNITS.map((unit, i) => (
          <div key={unit} data-ink-group="" className="absolute top-0 w-[76px]" style={{ left: i * 92 }}>
            <div className={windowClass}>
              {[...parts[i]].map((digit, j) => (
                <span key={parts[i].length - j} className="flex w-[calc(0.6em-3px)] justify-center">{digit}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <span
        data-label=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[6.5px] flex h-[84px] items-center justify-center text-[34px] font-semibold tracking-[-1.2px] whitespace-nowrap text-dl-ink-inverse"
        style={{ opacity: 0 }}
      >
        {LABEL}
      </span>

      {open && (
        <button
          type="button"
          aria-label={LABEL}
          onClick={onEnter}
          className="absolute top-[6.5px] left-[49px] h-[84px] w-[254px] cursor-pointer touch-manipulation rounded-full outline-dl-ink-primary focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-solid"
        />
      )}
      <span aria-live="polite" className="sr-only">{open ? LABEL : ""}</span>
    </div>
  );
}
