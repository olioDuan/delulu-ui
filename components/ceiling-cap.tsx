"use client";

import { useId, useRef, useState } from "react";
import { arrow, clamp, useLoop, useOnScreen, usePull } from "@/lib/kit";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface CeilingCapProps {
  /** What has been spent so far, in dollars. */
  spent?: number;
  /** Calls that do not fit under the ceiling and wait for it to go up. */
  waiting?: number;
  /** The ceiling. Leave it out, and it keeps its own from `start`. */
  cap?: number;
  start?: number;
  /** The top of the scale. */
  max?: number;
  onCap?: (cap: number) => void;
}

const W = 344;
const H = 200;
const HEAD = 236;
const DOTS = 7;

interface Look {
  spent: number;
  push: number;
  past: readonly number[];
}

export function CeilingCap({ spent = 31, waiting = 0, cap: given, start = 46, max = 100, onCap }: CeilingCapProps) {
  const reduced = useReducedMotion();
  const ink = useId();
  const root = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(root);
  const [own, setOwn] = useState(start);
  const [held, setHeld] = useState(false);
  const cap = given ?? own;
  const pressed = waiting > 0 && spent > cap - max * 0.03;
  const yOf = (money: number) => H - 10 - (money / max) * (H - 24);

  function shape({ spent, push, past }: Look) {
    const top = yOf(cap);
    const bump = (x: number) => push * Math.exp(-(((x - HEAD) / 44) ** 2));
    const y = Math.max(yOf(spent), top) - (pressed ? bump(HEAD) : 0);
    let line = "";
    for (let x = 0; x < HEAD; x += 4) line += `${x ? "L" : "M"}${x} ${(yOf(past[x]) - (pressed && past[x] > cap - 0.8 ? bump(x) : 0)).toFixed(1)}`;
    line += `L${HEAD} ${y.toFixed(1)}`;
    let roof = "";
    for (let x = 0; x <= 278; x += 6) roof += `${x ? "L" : "M"}${x} ${(top - 7 - bump(x)).toFixed(1)}`;
    return { line, area: `${line}V${H}H0Z`, roof, y };
  }
  const [first] = useState(() => {
    const past = Array.from({ length: HEAD }, (_, x) => (x / HEAD) ** 1.5 * Math.min(spent, cap));
    return { look: { spent: Math.min(spent, cap), push: 0, past }, drawn: shape({ spent: Math.min(spent, cap), push: 0, past }) };
  });
  const live = useRef({ ...first.look, past: [...first.look.past], speed: 0, owed: 0 });
  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const roof = useRef<SVGPathElement>(null);
  const head = useRef<SVGCircleElement>(null);

  useLoop(dt => {
    const v = live.current;
    v.spent += ((pressed ? cap : Math.min(spent, cap)) - v.spent) * Math.min(1, dt * 5);
    const want = pressed && !reduced ? 3 + Math.min(DOTS, waiting) * 1.5 : 0;
    v.speed += ((want - v.push) * 190 - v.speed * 13) * dt;
    v.push += v.speed * dt;
    for (v.owed += dt * 22; v.owed >= 1; v.owed--) {
      v.past.push(v.spent);
      v.past.shift();
    }
    const now = shape(v);
    line.current?.setAttribute("d", now.line);
    area.current?.setAttribute("d", now.area);
    roof.current?.setAttribute("d", now.roof);
    head.current?.setAttribute("cy", String(now.y));
  }, seen);

  function put(to: number) {
    const next = Math.round(clamp(to, Math.ceil(spent), max * 0.92));
    if (next === cap) return;
    setOwn(next);
    onCap?.(next);
  }
  const pull = usePull<number>({
    start: () => {
      setHeld(true);
      return cap;
    },
    move: p => put(p.from - (p.dy / (H - 24)) * max),
    end: () => setHeld(false),
  });
  const money = Math.min(spent, cap).toFixed(2);

  return (
    <div ref={root} className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: H + 64 }}>
      <div className="flex items-baseline justify-between">
        <Roll text={`$${money}`} className="text-[40px] leading-[46px] font-semibold tracking-[-1.4px]" />
        <span
          className="text-[16px] text-dl-ink-muted transition-opacity duration-200"
          style={{ opacity: waiting ? 1 : 0 }}
          aria-hidden={!waiting}>
          <Roll text={String(Math.max(1, waiting))} className="mr-1 font-medium text-dl-ink-primary" />
          waiting
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0" style={{ height: H }}>
        <svg aria-hidden="true" width={W} height={H} className="absolute inset-0 overflow-visible" strokeLinejoin="round" strokeLinecap="round">
          <defs>
            <linearGradient id={ink} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--dl-ink-primary)" stopOpacity="0.1" />
              <stop offset="1" stopColor="var(--dl-ink-primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path ref={area} d={first.drawn.area} fill={`url(#${ink})`} />
          <path ref={line} d={first.drawn.line} fill="none" stroke="var(--dl-ink-primary)" strokeWidth="2.5" />
          <circle ref={head} cx={HEAD} cy={first.drawn.y} r="5.5" fill="var(--dl-ink-primary)" />
          <path ref={roof} d={first.drawn.roof} fill="none" stroke="var(--dl-ink-primary)" strokeWidth="8" />
          {Array.from({ length: DOTS }, (_, i) => (
            <circle
              key={i}
              cx={HEAD + 17 + i * 14}
              cy={yOf(cap) + 25}
              fill="var(--dl-ink-faint)"
              style={{ r: i < waiting ? 4.5 : 0, transition: "r 220ms cubic-bezier(0.2, 1.4, 0.4, 1)" }}
            />
          ))}
        </svg>
        <button
          type="button"
          role="slider"
          aria-label="Spending ceiling"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={Math.round(max * 0.92)}
          aria-valuenow={cap}
          aria-valuetext={`$${cap}`}
          {...pull}
          onKeyDown={e => {
            const by = arrow(e);
            if (by) put(cap + by * Math.max(1, max / 25));
          }}
          className="dl-focus-ring absolute right-0 flex h-10 w-[74px] cursor-grab touch-none items-center justify-center rounded-full bg-dl-inverse text-[16px] font-medium text-dl-ink-inverse active:cursor-grabbing"
          style={{ top: yOf(cap) - 27, transform: held ? "scale(1.06)" : undefined, transition: "transform 200ms" }}>
          ${cap}
        </button>
      </div>
      <span role="status" className="sr-only">
        {waiting ? `${waiting} calls waiting` : ""}
      </span>
    </div>
  );
}
