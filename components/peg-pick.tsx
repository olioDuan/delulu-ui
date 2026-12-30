"use client";

import { motion, MotionConfig } from "motion/react";
import { useRef, useState } from "react";
import { BOUNCY, Face, Go, clamp, useLoop } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface PegPickProps {
  people?: readonly string[];
  question?: string;
  answer?: (name: string) => string;
  onPick?: (name: string) => void;
}

const PEOPLE: readonly string[] = ["Mina", "Omar", "Ana", "Jun", "Elin"];
const W = 330;
const TOP = 48;
const DROP = 34;
const OVER = 16;

interface Run {
  path: readonly number[];
  goal: number;
  at: number;
  hit: number;
}

export function PegPick({ people = PEOPLE, question = "Who goes first?", answer = name => `${name} goes first`, onPick }: PegPickProps) {
  const reduced = useReducedMotion();
  const rows = people.length - 1;
  const step = Math.min(58, (W - 44) / rows);
  const floor = TOP + rows * DROP;
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ball = useRef<SVGCircleElement>(null);
  const pegs = useRef<(SVGCircleElement | null)[]>([]);
  const run = useRef<Run | null>(null);
  const xOf = (row: number, i: number) => W / 2 + (i - row / 2) * step;
  const pegOf = (row: number, i: number) => (row * (row + 1)) / 2 + i;

  function done(goal: number) {
    run.current = null;
    setPicked(people[goal]);
    setBusy(false);
    onPick?.(people[goal]);
  }

  useLoop(dt => {
    const r = run.current;
    const el = ball.current;
    if (!r || !el) return;
    r.at += dt / (r.at < 0 ? 0.2 : 0.3);
    if (r.at < 0) {
      el.setAttribute("cy", String(TOP - OVER - 18 + (1 + r.at) ** 2 * 18));
      return;
    }
    if (r.at >= rows) {
      const fall = Math.min(1, r.at - rows);
      el.setAttribute("cx", String(xOf(rows, r.goal)));
      el.setAttribute("cy", String(floor - OVER + fall * fall * 44));
      el.style.opacity = String(1 - clamp((fall - 0.7) / 0.3));
      if (fall === 1) done(r.goal);
      return;
    }
    const row = Math.floor(r.at);
    const part = r.at - row;
    const i = r.path.slice(0, row).reduce((sum, right) => sum + right, 0);
    if (r.hit < row) {
      r.hit = row;
      pegs.current[pegOf(row, i)]?.animate?.([{ transform: "scale(1.9)" }, { transform: "scale(1)" }], { duration: 320, easing: "ease-out" });
    }
    el.setAttribute("cx", String(xOf(row, i) + (r.path[row] ? 1 : -1) * (step / 2) * part));
    el.setAttribute("cy", String(TOP - OVER + r.at * DROP - Math.sin(part * Math.PI) * 15 * (1 - part * 0.4)));
  }, busy);

  function drop() {
    if (busy) return;
    const goal = Math.floor(Math.random() * people.length);
    if (reduced) return done(goal);
    const path: number[] = Array.from({ length: rows }, (_, i) => (i < goal ? 1 : 0));
    for (let i = path.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [path[i], path[j]] = [path[j], path[i]];
    }
    run.current = { path, goal, at: -1, hit: -1 };
    setPicked(null);
    setBusy(true);
    ball.current?.setAttribute("cx", String(W / 2));
    ball.current?.setAttribute("cy", String(TOP - OVER - 18));
    if (ball.current) ball.current.style.opacity = "1";
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col items-center font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <div className="relative" style={{ width: W, height: floor + 74 }}>
          <svg aria-hidden="true" width={W} height={floor + 40} className="absolute inset-0 overflow-visible">
            {Array.from({ length: rows }, (_, row) =>
              Array.from({ length: row + 1 }, (_, i) => (
                <circle
                  key={`${row}-${i}`}
                  ref={el => {
                    pegs.current[pegOf(row, i)] = el;
                  }}
                  cx={xOf(row, i)}
                  cy={TOP + row * DROP}
                  r="5"
                  fill="var(--dl-ink-faint)"
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />
              )),
            )}
            <circle ref={ball} cx={W / 2} cy={TOP - OVER - 18} r="11" fill="var(--dl-ink-primary)" />
          </svg>
          {people.map((name, i) => {
            const won = picked === name;
            return (
              <motion.span
                key={name}
                className="absolute"
                style={{ left: xOf(rows, i) - 20, top: floor + 20 }}
                initial={false}
                animate={won ? { y: [10, -22, 0], scale: 1.2, opacity: 1 } : { y: 0, scale: 1, opacity: picked ? 0.35 : 1 }}
                transition={won ? { duration: 0.5, times: [0, 0.45, 1], ease: ["easeOut", "easeIn"] } : { duration: 0.2 }}>
                <Face name={name} size={40} />
              </motion.span>
            );
          })}
        </div>
        <span role="status" className="mt-2 h-8 text-[22px] font-semibold tracking-[-0.5px]">
          <motion.span key={picked} className="block" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={BOUNCY}>
            {picked ? answer(picked) : question}
          </motion.span>
        </span>
        <Go className="mt-4" disabled={busy} onClick={drop}>
          {picked ? "Drop it again" : "Drop the ball"}
        </Go>
      </div>
    </MotionConfig>
  );
}
