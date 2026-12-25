"use client";

import { animate, AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { EASE_ENTER, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { hueAt, pale } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type TripGroup = { name: string; trips: number; cents: number };
export interface SpendShiftProps {
  items: readonly TripGroup[];
  label?: string;
  onChange?: (counts: number[]) => void;
}

const OPENING = 0.7;

const money = (cents: number) => "$" + (cents / 100).toFixed(cents % 100 ? 2 : 0);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

function Figures({ value, reduced }: { value: string; reduced: boolean }) {
  const [whole] = value.split(".");
  return (
    <span className="relative flex proportional-nums" style={{ clipPath: "inset(0 -140px)" }}>
      <AnimatePresence initial={false} mode="popLayout">
        {Array.from(value, (char, i) => (
          <motion.span key={char === "$" ? "currency" : i - whole.length} layout={reduced ? false : "position"}
            className="relative inline-grid"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: T_EXIT, ease: EASE_ENTER }}>
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span key={char} className="block"
                initial={{ y: reduced ? 0 : "85%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: reduced ? 0 : "-75%", opacity: 0, transition: { duration: T_EXIT } }}
                transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
                {char}
              </motion.span>
            </AnimatePresence>
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

function ribbon(l: number, r: number, h: number, k: number) {
  const a = Math.min(4, h / 2), b = Math.min(4, k / 2);
  return `M${112+a} ${l} H128 C230 ${l} 230 ${r} 332 ${r} H${348-b}
    q${b} 0 ${b} ${b} V${r+k-b} q0 ${b} ${-b} ${b} H332
    C230 ${r+k} 230 ${l+h} 128 ${l+h} H${112+a}
    q${-a} 0 ${-a} ${-a} V${l+a} q0 ${-a} ${a} ${-a}Z`;
}

type Grab = { id: number; index: number; y: number; scale: number; start: number; time: number; speed: number };

export function SpendShift({ items, label = "Trip spending", onChange }: SpendShiftProps) {
  const reduced = useReducedMotion();
  const original = items.map(item => item.trips);
  const cost = (counts: number[]) => sum(counts.map((n, i) => n * items[i].cents));
  const height = 200 - 5 * (items.length - 1);
  const step = height / sum(original);
  const dollarScale = height / cost(original);
  const [counts, setCounts] = useState(original);
  const [display, setDisplay] = useState(original);
  const [active, setActive] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const [entered, setEntered] = useState(false);
  const grab = useRef<Grab | null>(null);
  const positions = useRef(original);
  const animations = useRef(new Map<number, ReturnType<typeof animate>>());
  const chart = useRef<HTMLDivElement>(null);
  const spent = items.map(item => item.trips * item.cents);
  const priciest = spent.indexOf(Math.max(...spent));
  const selected = active ?? priciest;
  const inspect = active !== null && !held && counts[selected] === original[selected];
  const trips = inspect ? counts[selected] : sum(counts);
  const amount = inspect ? trips * items[selected].cents : cost(counts);

  useEffect(() => {
    const running = animations.current;
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setEntered(true);
        observer?.disconnect();
      }
    });
    if (observer) observer.observe(chart.current!);
    const frame = observer ? 0 : requestAnimationFrame(() => setEntered(true));
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      running.forEach(animation => animation.stop());
    };
  }, []);

  function draw(i: number, value: number) {
    positions.current = positions.current.map((n, k) => (k === i ? clamp(value, original[i]) : n));
    setDisplay(positions.current);
  }

  function settle(i: number, target: number, velocity = 0) {
    animations.current.get(i)?.stop();
    const from = positions.current[i];
    if (reduced || from === target) return draw(i, target);
    animations.current.set(i, animate(from, target, {
      type: "spring", stiffness: 620, damping: 46, velocity,
      onUpdate: value => draw(i, value),
    }));
  }

  function change(i: number, n: number) {
    if (counts[i] === n) return;
    const next = counts.map((c, k) => (k === i ? n : c));
    setCounts(next);
    onChange?.(next);
  }

  function reset() {
    grab.current = null;
    setHeld(false);
    setActive(null);
    original.forEach((n, i) => settle(i, n));
    setCounts(original);
    onChange?.(original);
  }

  function release(id?: number) {
    const drag = grab.current;
    if (!drag || (id !== undefined && drag.id !== id)) return;
    grab.current = null;
    setHeld(false);
    settle(drag.index, counts[drag.index], performance.now() - drag.time < 70 ? drag.speed : 0);
  }

  useEffect(() => {
    function blur() { release(); }
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  });

  function press(e: PointerEvent<SVGElement>, index: number) {
    if (e.button !== 0 || grab.current) return;
    if (e.isTrusted) {
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
      chart.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    }
    animations.current.get(index)?.stop();
    const scale = (chart.current!.getBoundingClientRect().width / 380 || 1) * step;
    grab.current = { id: e.pointerId, index, scale, y: e.clientY, start: positions.current[index], speed: 0, time: e.timeStamp };
    setActive(index);
    setHeld(true);
  }

  function move(e: PointerEvent) {
    const drag = grab.current;
    if (!drag || drag.id !== e.pointerId) return;
    if (e.isTrusted && !e.buttons) return release(e.pointerId);
    const i = drag.index;
    const value = clamp(drag.start + (e.clientY - drag.y) / drag.scale, original[i]);
    const now = e.timeStamp;
    drag.speed = (value - positions.current[i]) * 1000 / Math.max(8, now - drag.time);
    drag.time = now;
    change(i, Math.round(value));
    draw(i, reduced ? Math.round(value) : value);
  }

  return (
    <div ref={chart} role="slider" tabIndex={0} aria-label={label + ", " + items[selected].name}
      aria-valuemin={0} aria-valuemax={original[selected]} aria-valuenow={counts[selected]}
      aria-valuetext={counts[selected] + " trips, " + money(counts[selected] * items[selected].cents)}
      className="dl-focus-ring relative rounded-[12px] h-[280px] w-[380px] select-none font-sans text-dl-ink-primary"
      onReset={reset} onPointerMove={move} onPointerUp={e => release(e.pointerId)}
      onLostPointerCapture={e => release(e.pointerId)} onPointerCancel={e => release(e.pointerId)}
      onPointerLeave={() => { if (!grab.current) setActive(null); }}
      onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setActive(selected); }}
      onBlur={() => { release(); setActive(null); }}
      onKeyDown={e => {
        if (!["Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return reset();
        release();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          setActive((selected + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length);
        } else {
          setActive(selected);
          const n = clamp(counts[selected] + (e.key === "ArrowLeft" ? -1 : 1), original[selected]);
          change(selected, n);
          settle(selected, n);
        }
      }}>
      <span className="sr-only" aria-live="polite">{trips} trips, {money(amount)}</span>
      <div aria-hidden className="absolute left-[72px] right-[72px] top-[5.5px] flex justify-between text-[34px] leading-[41px] font-semibold tracking-[-1.2px]">
        <div className="flex items-baseline gap-[7px]">
          <Figures value={String(trips)} reduced={reduced} />
          <motion.span layout={reduced ? false : "position"} transition={{ duration: T_EXIT, ease: EASE_ENTER }}
            className="text-[14px] leading-[17px] font-medium tracking-[-0.2px] text-dl-ink-muted">trips</motion.span>
        </div>
        <Figures value={money(entered || reduced ? amount : 0)} reduced={reduced} />
      </div>
      <svg aria-hidden width="380" height="272" viewBox="40 30 380 272"
        className="overflow-visible text-[14px] font-medium tracking-[-0.2px] proportional-nums">
        {items.map(({ name, cents, trips: max }, i) => {
          const left = 92 + i * 5 + step * sum(original.slice(0, i));
          const right = 92 + i * 5 + dollarScale * cost(original.slice(0, i));
          const h = display[i] * step, k = display[i] * cents * dollarScale;
          const gap = (max - display[i]) * cents * dollarScale;
          const hot = active === i;
          const strong = selected === i;
          const showPrice = hot && inspect && (h + k) / 2 >= 32 && k >= 20;
          const priceY = right + k / 2 + (h < k - 10 ? -2 : Math.max(0, left - right) * 0.20);
          const hover = () => { if (!grab.current) setActive(i); };
          const hue = hueAt(i);
          const ink = strong ? hue : pale(hue, active === null ? 34 : 18);
          return (
            <g key={name} onPointerMove={hover}>
              <motion.path d={ribbon(left, right, h, k)}
                initial={false} animate={{ fill: ink, clipPath: entered || reduced ? "inset(0% 0% 0% 0%)" : "inset(0% 83% 0% 0%)" }}
                transition={{ duration: reduced ? 0 : T_PRESS, clipPath: { duration: reduced ? 0 : OPENING, ease: EASE_TRAVEL } }} />
              {[[104, left, h], [327, right, k]].map(([x, y, tall]) => (
                <rect key={x} x={x} y={y} width="9" height={Math.max(2, tall)} rx="3" pointerEvents="none"
                  style={{ fill: hue, opacity: !entered && !reduced && x > 104 ? 0 : active === null || strong ? 1 : 0.35, transition: "opacity var(--dl-motion-press)" }} />
              ))}
              <g dominantBaseline="central" fill={strong || active === null ? "currentColor" : "var(--dl-ink-faint)"}
                fontWeight={strong ? 600 : 500}>
                <text x="100" textAnchor="end" y={left + h / 2}>{name}</text>
                <text x="360" y={right + k / 2}>{money(counts[i] * cents)}</text>
              </g>
              <motion.text x="320" y={priceY} textAnchor="end" dominantBaseline="central"
                fill="var(--dl-bg-canvas)" fontWeight="600" pointerEvents="none"
                initial={false} animate={{ opacity: showPrice ? 1 : 0, y: reduced || showPrice ? 0 : 4 }}
                transition={{ duration: showPrice ? T_ENTER : T_EXIT, ease: EASE_ENTER }}>
                {"$" + (cents / 100).toFixed(2)} each
              </motion.text>
              <path fill="none" stroke="var(--dl-ink-faint)" strokeWidth="1.5" strokeDasharray="3 3"
                opacity={Math.min(1, gap / 5)} d={`M333 ${right+k+Math.min(3,gap)} h14 v${Math.max(0,gap-4)} h-14 Z`} />
              <motion.text x="360" y={right + k + gap / 2} dominantBaseline="central" fill="var(--dl-ink-muted)"
                initial={false} animate={{ opacity: counts[i] < max ? 1 : 0 }} transition={{ duration: T_PRESS }}>
                −{money((max - counts[i]) * cents)}
              </motion.text>
              <rect x="104" width="32" y={left} height={max * step} fill="transparent"
                className="touch-none cursor-ns-resize" onPointerDown={e => press(e, i)} />
            </g>
          );
        })}
        {items.map(({ name }, i) => {
          const bottom = 92 + i * 5 + step * (sum(original.slice(0, i)) + display[i]);
          return (
            <g key={name} transform={`translate(120 ${bottom})`}
              pointerEvents={active === i ? "auto" : "none"} className="touch-none cursor-ns-resize"
              onPointerDown={e => press(e, i)} onDoubleClick={reset}>
              <circle r="10" className="pointer-coarse:[r:22px]" fill="transparent" />
              <motion.circle r="9" stroke="currentColor" strokeWidth="2" fill="var(--dl-bg-canvas)"
                initial={false} animate={{ opacity: active === i ? 1 : 0, scale: reduced ? 1 : held ? 0.94 : active === i ? 1 : 0.7 }}
                transition={{ duration: T_PRESS, ease: EASE_ENTER }} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
