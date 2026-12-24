"use client";

import { animate, AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { EASE_ENTER, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type UptimeDay = {
  date: string;
  uptime: number;
  incident?: { status: "slow" | "down"; hour: number; time: string; duration: string };
};

export interface UptimeLensProps {
  days: readonly UptimeDay[];
  uptime: number;
  "aria-label"?: string;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const hours = Array.from({ length: 24 }, (_, i) => i);
const width = 360;

function lens(count: number, center: number) {
  const weights = Array.from({ length: count }, (_, i) => Math.exp(-((i - center) ** 2) / 18));
  const unit = width / weights.reduce((sum, w) => sum + 1 + 4.16 * w, 0);
  let left = 0;
  return weights.map(weight => {
    const pitch = unit * (1 + 4.16 * weight);
    left += pitch;
    return { x: left - pitch / 2, w: unit * (0.5 + 2.78 * weight), weight };
  });
}

function dayAt(count: number, x: number) {
  let low = 0, high = count - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (lens(count, mid)[mid].x < x) low = mid;
    else high = mid;
  }
  const start = lens(count, low)[low].x;
  const end = lens(count, high)[high].x;
  return low + Math.max(0, Math.min(1, (x - start) / (end - start)));
}

function useAmount(active: boolean, reduced: boolean, duration: number) {
  const value = useRef(0);
  const [amount, setAmount] = useState(0);
  useEffect(() => {
    if (reduced || value.current === Number(active)) return;
    const tween = animate(value.current, Number(active), {
      duration: active ? duration : T_EXIT, ease: EASE_TRAVEL,
      onUpdate(next) {
        value.current = next;
        setAmount(next);
      },
    });
    return () => tween.stop();
  }, [active, duration, reduced]);
  return reduced ? Number(active) : amount;
}

function barPath(x: number, bottom: number, width: number, height: number) {
  const r = width * 0.3;
  const left = x - width / 2, right = left + width, top = bottom - height;
  return `M${left} ${top + r}q0 ${-r} ${r} ${-r}H${right - r}q${r} 0 ${r} ${r}V${bottom - r}q0 ${r} ${-r} ${r}H${left + r}q${-r} 0 ${-r} ${-r}Z`;
}

function Readout({ text, reduced }: { text: string; reduced: boolean }) {
  return text.split(/(\d+)/).map((part, group) => {
    const digits = group % 2 === 1;
    const offset = digits && !reduced ? "70%" : "0%";
    return (digits ? Array.from(part) : [part]).map((char, index) => (
      <span key={group + ":" + (digits ? part.length - index : 0)}
        className="relative inline-grid overflow-hidden align-top">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={char} className="col-start-1 row-start-1"
            initial={{ y: offset, opacity: 0 }} animate={{ y: "0%", opacity: 1 }}
            exit={{ y: "-" + offset, opacity: 0, transition: { duration: T_PRESS } }}
            transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
            {char}
          </motion.span>
        </AnimatePresence>
      </span>
    ));
  });
}

export function UptimeLens({ days, uptime, "aria-label": label = "Uptime" }: UptimeLensProps) {
  const reduced = useReducedMotion();
  const chart = useRef<HTMLButtonElement>(null);
  const [center, setCenter] = useState(0);
  const [mode, setMode] = useState<"rest" | "lens" | "hours">("rest");
  const [expandedDay, setExpandedDay] = useState(0);
  const active = mode !== "rest";
  const open = mode === "hours";
  const zoom = useAmount(active, reduced, T_ENTER);
  const spread = useAmount(open, reduced, T_TRAVEL);
  const count = days.length;
  const selected = Math.min(count - 1, Math.round(center));
  const day = days[selected];

  useEffect(() => {
    if (!active) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.target !== chart.current) return;
      event.preventDefault();
      event.stopPropagation();
      setMode("rest");
    }
    window.addEventListener("keydown", escape, true);
    function outside(event: Event) {
      if (!chart.current?.contains(event.target as Node)) setMode("rest");
    }
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [active]);

  if (!day) return null;
  const incident = day.incident;
  const title = open && incident ? incident.duration : (active ? day.uptime : uptime).toFixed(2) + "%";
  const subtitle = active ? day.date + (open && incident ? ", " + incident.time : "") : count + " days";
  const cells = lens(count, center);
  const pitch = width / count;
  const compressed = (width - 137.5) / Math.max(1, count - 1);
  const anchor = days[expandedDay]?.incident?.hour ?? 12;

  function point(event: PointerEvent<HTMLButtonElement>) {
    if (open || event.isPrimary === false && event.isTrusted) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    setCenter(count === 1 ? 0 : dayAt(count, width * (event.clientX - box.left) / box.width));
    setMode("lens");
  }

  return (
    <div className="h-[170px] w-[361px] font-sans whitespace-pre text-dl-ink-primary tabular-nums"
      data-uptime-lens={mode} onReset={() => setMode("rest")}>
      <span className="sr-only" role="status">{title}, {subtitle}</span>
      <div aria-hidden className="grid h-9 text-[30px] leading-9 font-semibold tracking-[-1px]">
        <AnimatePresence initial={false}>
          <motion.span className="col-start-1 row-start-1" key={open && incident ? "duration" : "rate"}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: T_PRESS } }}
            transition={{ duration: T_EXIT }}>
            <Readout text={title} reduced={reduced} />
          </motion.span>
        </AnimatePresence>
      </div>
      <div aria-hidden className="grid h-5 text-[14px] leading-5 text-dl-ink-muted">
        <AnimatePresence initial={false}>
          <motion.span className="col-start-1 row-start-1" key={active ? "date" : "count"}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: T_PRESS } }}
            transition={{ duration: T_EXIT }}>
            <Readout text={subtitle} reduced={reduced} />
          </motion.span>
        </AnimatePresence>
      </div>
      <button type="button" ref={chart} aria-label={label} aria-expanded={open}
        className="dl-focus-ring relative mt-5 block h-[62px] w-[360px] touch-pan-y cursor-pointer"
        onPointerMove={point} onPointerDown={point}
        onPointerLeave={() => { if (!open) setMode("rest"); }}
        onPointerCancel={() => setMode("rest")}
        onBlur={() => setMode("rest")}
        onClick={() => {
          if (!open) setExpandedDay(selected);
          setMode(open ? "rest" : "hours");
        }}
        onKeyDown={event => {
          const key = event.key;
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
          event.preventDefault();
          const step = key === "ArrowLeft" || key === "ArrowDown" ? -1 : 1;
          const next = key === "Home" ? 0 : key === "End" ? count - 1
            : active ? selected + step : step > 0 ? 0 : count - 1;
          setCenter(Math.min(count - 1, Math.max(0, next)));
          setMode("lens");
        }}>
        <svg aria-hidden width={width} height="62" className="pointer-events-none">
          {cells.flatMap(({ x, w, weight }, i) => {
            const status = days[i].incident?.status;
            const ratio = status === "slow" ? 0.62 : status ? 0.38 : 1;
            const cx = mix((i + 0.5) * pitch, x, zoom);
            const size = mix(pitch / 2, w, zoom);
            const height = (34 + 22 * weight * zoom) * ratio;
            const base = 47 + 11 * zoom;
            const color = status === "slow" ? "var(--dl-status-warning)" : status ? "var(--dl-status-danger)" : "currentColor";
            if (i === expandedDay && (open || spread > 0)) {
              return hours.map(hour => {
                const main = hour === anchor;
                const end = compressed * i + 11 + hour * 5;
                const h = mix(height, main && status ? 26 : 36, spread);
                const bar = mix(main ? size : 0, 3, spread);
                return <path key={main ? i : "h" + hour} data-hour={hour}
                  d={barPath(mix(cx, end, spread), mix(base, 48, spread), bar, h)}
                  fill={main ? color : "currentColor"} opacity={main ? 1 : spread} />;
              });
            }
            const end = (i + 0.5) * compressed + (i > expandedDay ? 137.5 - compressed : 0);
            const bar = mix(size, compressed / 2, spread);
            const h = mix(height, 34 * ratio, spread);
            const emphasis = Math.min(1, weight * 8);
            return <path key={i}
              d={barPath(mix(cx, end, spread), mix(base, 47, spread), bar, h)} fill={color}
              opacity={status ? 1 : mix(mix(1, 0.14 + 0.86 * emphasis, zoom), 0.14, spread)} />;
          })}
        </svg>
      </button>
    </div>
  );
}
