"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Mark, clamp, useLoop, useOnScreen } from "@/lib/kit";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface Account {
  name: string;
  /** From 0 to 100. Change it, and the pulse and the order follow. */
  score: number;
}

export interface VitalSignsProps {
  accounts?: readonly Account[];
  /** Below this an account turns red and offers a call. */
  low?: number;
  /** The word on the button, before the name. */
  action?: string;
  onCall?: (name: string) => void;
}

export const DEFAULT_ACCOUNTS: readonly Account[] = [
  { name: "Fern", score: 96 },
  { name: "Lumen", score: 85 },
  { name: "Tern", score: 72 },
  { name: "Harbor", score: 61 },
];
const W = 344;
const ROW = 54;
const TRACE = 150;
const SINK = { type: "spring", visualDuration: 0.55, bounce: 0.18 } as const;

function beat(t: number) {
  const bump = (at: number, wide: number, high: number) => high * Math.exp(-(((t - at) / wide) ** 2));
  return bump(0.2, 0.035, 0.14) - bump(0.3, 0.012, 0.2) + bump(0.335, 0.016, 1) - bump(0.375, 0.016, 0.34) + bump(0.56, 0.055, 0.24);
}

export function VitalSigns({ accounts = DEFAULT_ACCOUNTS, low = 50, action = "Call", onCall }: VitalSignsProps) {
  const [shown, setShown] = useState<Record<string, number>>(() => Object.fromEntries(accounts.map(a => [a.name, a.score])));
  const scoreOf = (account: Account) => shown[account.name] ?? account.score;
  const moving = accounts.some(account => scoreOf(account) !== account.score);
  useEffect(() => {
    if (!moving) return;
    const tick = setInterval(
      () =>
        setShown(now =>
          Object.fromEntries(
            accounts.map(({ name, score }) => {
              const from = now[name] ?? score;
              return [name, from + clamp(score - from, -3, 3)];
            }),
          ),
        ),
      90,
    );
    return () => clearInterval(tick);
  }, [accounts, moving]);

  const order = [...accounts].sort((a, b) => scoreOf(b) - scoreOf(a)).map(a => a.name);
  const risk = accounts.filter(a => scoreOf(a) < low).sort((a, b) => scoreOf(a) - scoreOf(b))[0];

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: accounts.length * ROW + 58 }}>
        {accounts.map(account => {
          const score = scoreOf(account);
          return (
            <motion.div
              key={account.name}
              className="absolute inset-x-0 top-0 flex items-center gap-3"
              style={{ height: ROW }}
              initial={false}
              animate={{ y: order.indexOf(account.name) * ROW }}
              transition={SINK}>
              <Mark name={account.name} size={32} />
              <span className="w-[62px] truncate text-[16px] font-medium">{account.name}</span>
              <Trace score={score} weak={score < low} />
              <Roll
                text={String(Math.round(score))}
                className={`ml-auto text-[20px] font-semibold tracking-[-0.4px] ${score < low ? "text-dl-danger" : ""}`}
              />
            </motion.div>
          );
        })}
        <AnimatePresence>
          {risk && (
            <motion.button
              key={risk.name}
              type="button"
              onClick={() => onCall?.(risk.name)}
              initial={{ opacity: 0, y: -14, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.9 }}
              transition={SINK}
              whileTap={{ scale: 0.96 }}
              className="dl-focus-ring absolute right-0 bottom-0 flex h-11 items-center gap-2 rounded-full bg-dl-inverse px-5 text-[15px] font-medium text-dl-ink-inverse">
              <Phone size={15} strokeWidth={2.4} /> {action} {risk.name}
            </motion.button>
          )}
        </AnimatePresence>
        <span role="status" className="sr-only">
          {risk ? `${risk.name} is low` : ""}
        </span>
      </div>
    </MotionConfig>
  );
}

function Trace({ score, weak }: { score: number; weak: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seen = useOnScreen(canvas);
  const reduced = useReducedMotion();
  const paper = useRef({ past: [] as number[], phase: 0, owed: 0 });

  function advance(steps: number) {
    const s = score / 100;
    const p = paper.current;
    for (let i = 0; i < steps; i++) {
      p.phase = (p.phase + (0.35 + s * 1.25) / 60) % 1;
      p.past.push(beat(p.phase) * Math.max(0.06, s * s) * 1.05);
    }
    p.past = p.past.slice(-TRACE);
  }
  function draw() {
    const el = canvas.current;
    const c = el?.getContext("2d");
    if (!el || !c) return;
    const ratio = Math.min(3, devicePixelRatio || 1);
    if (el.width !== TRACE * ratio) {
      el.width = TRACE * ratio;
      el.height = 44 * ratio;
    }
    const { past } = paper.current;
    const ink = getComputedStyle(el).color;
    const fade = c.createLinearGradient(0, 0, TRACE, 0);
    fade.addColorStop(0, "transparent");
    fade.addColorStop(0.35, ink);
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, TRACE, 44);
    c.strokeStyle = fade;
    c.lineWidth = 2;
    c.lineJoin = "round";
    c.beginPath();
    past.forEach((v, x) => (x ? c.lineTo(x, 30 - v * 25) : c.moveTo(x, 30 - v * 25)));
    c.stroke();
    c.fillStyle = ink;
    c.beginPath();
    c.arc(TRACE - 3.5, 30 - past[TRACE - 3] * 25, 3, 0, 7);
    c.fill();
  }
  useEffect(() => {
    if (reduced || paper.current.past.length < TRACE) advance(TRACE);
    draw();
  });
  useLoop(dt => {
    const p = paper.current;
    p.owed += dt * 60;
    const steps = Math.floor(p.owed);
    p.owed -= steps;
    advance(steps);
    draw();
  }, seen && !reduced);
  return (
    <canvas ref={canvas} aria-hidden="true" style={{ width: TRACE, height: 44, color: weak ? "var(--dl-status-danger)" : "var(--dl-ink-primary)" }} />
  );
}
