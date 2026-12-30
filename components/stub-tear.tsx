"use client";

import { animate, motion, MotionConfig, useMotionValue } from "motion/react";
import { useRef, useState } from "react";
import { Go, SPRING, arrow, clamp, noise, usePull } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface StubTearProps {
  title?: string;
  seat?: string;
  time?: string;
  /** Once, when the stub comes off. */
  onUse?: () => void;
}

const H = 148;
const MAIN = 236;
const STUB = 94;
const NOTCH = 10;
const HOLES = 12;
const OFF = 17;

function holes(down: 1 | -1) {
  const cell = (H - NOTCH * 2) / HOLES;
  const r = 2.7;
  const paper = (cell / 2 - r) * down;
  return `v${paper}a${r} ${r} 0 0 0 0 ${r * 2 * down}v${paper}`.repeat(HOLES);
}
const TICKET = `M20 0H${MAIN - NOTCH}a${NOTCH} ${NOTCH} 0 0 0 ${NOTCH} ${NOTCH}${holes(1)}a${NOTCH} ${NOTCH} 0 0 0 ${-NOTCH} ${NOTCH}H20Q0 ${H} 0 ${H - 20}V20Q0 0 20 0Z`;
const SLIP = `M${NOTCH} 0H${STUB - 20}Q${STUB} 0 ${STUB} 20V${H - 20}Q${STUB} ${H} ${STUB - 20} ${H}H${NOTCH}a${NOTCH} ${NOTCH} 0 0 0 ${-NOTCH} ${-NOTCH}${holes(-1)}a${NOTCH} ${NOTCH} 0 0 0 ${NOTCH} ${-NOTCH}Z`;

interface Grip {
  x: number;
  y: number;
  open: number;
}

export function StubTear({ title = "Night ferry", seat = "Deck 2, seat 14", time = "23:10", onUse }: StubTearProps) {
  const reduced = useReducedMotion();
  const [used, setUsed] = useState(false);
  const [dropped, setDropped] = useState(false);
  const off = useRef(false);
  const torn = useRef(0);
  const rotate = useMotionValue(0);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const opacity = useMotionValue(1);

  const rest = () => torn.current * 6;
  const relax = (to: number) => animate(rotate, to, { type: "spring", visualDuration: 0.3, bounce: 0.35 });

  function comeOff() {
    off.current = true;
    torn.current = 1;
    setUsed(true);
    onUse?.();
  }
  function drop(vx = 160, vy = 0) {
    setDropped(true);
    if (reduced) return opacity.set(0);
    const fall = { duration: 0.75, ease: "linear" } as const;
    animate(x, x.get() + clamp(vx, -900, 900) * 0.2 + 16, fall);
    animate(y, y.get() + 230 + clamp(vy, -900, 900) * 0.1, { ...fall, ease: [0.4, 0, 0.9, 0.6] });
    animate(rotate, rotate.get() + 34, fall);
    animate(opacity, 0, { ...fall, delay: 0.25, duration: 0.5 });
  }
  function tear() {
    if (off.current) return;
    comeOff();
    if (reduced) return drop();
    animate(rotate, OFF, { duration: 0.18, ease: "easeIn", onComplete: () => drop() });
  }
  function again() {
    off.current = false;
    torn.current = 0;
    setUsed(false);
    setDropped(false);
    for (const value of [rotate, x, y]) value.jump(0);
    opacity.jump(1);
  }

  const pull = usePull<Grip>({
    start: p => {
      rotate.stop();
      return { x: p.x - MAIN, y: p.y - H, open: rotate.get() };
    },
    move: p => {
      const { x: gx, y: gy, open } = p.from;
      if (!off.current) {
        const by = (Math.hypot(Math.max(0, p.dx), p.dy) / Math.max(70, Math.hypot(gx, gy))) * (180 / Math.PI);
        rotate.set(Math.min(OFF, open + by));
        torn.current = Math.max(torn.current, rotate.get() / OFF);
        if (torn.current < 1) return;
        comeOff();
      }
      const turn = (rotate.get() * Math.PI) / 180;
      const hand = { type: "spring", visualDuration: 0.12, bounce: 0 } as const;
      animate(x, p.x - MAIN - (gx * Math.cos(turn) - gy * Math.sin(turn)), hand);
      animate(y, p.y - H - (gx * Math.sin(turn) + gy * Math.cos(turn)), hand);
      animate(rotate, clamp(9 + p.vx * 0.03, -24, 34), { type: "spring", visualDuration: 0.35, bounce: 0.3 });
    },
    end: p => {
      if (off.current) return drop(p.vx, p.vy);
      if (p.moved && p.vx > 450) return tear();
      if (reduced) rotate.set(rest());
      else relax(rest());
    },
  });

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-pad
        className="relative flex flex-col items-center font-sans text-dl-ink-primary select-none"
        style={{ width: MAIN + STUB, height: 262 }}>
        <motion.div
          className="relative"
          style={{ width: MAIN + STUB, height: H, filter: "drop-shadow(0 10px 18px rgb(0 0 0 / 0.1))" }}
          initial={false}
          animate={{ x: dropped ? STUB / 2 : 0 }}
          transition={{ ...SPRING, delay: dropped ? 0.2 : 0 }}>
          <svg aria-hidden="true" width={MAIN} height={H} className="absolute inset-0">
            <path d={TICKET} fill="var(--dl-bg-canvas)" />
          </svg>
          <div className="absolute top-6 left-6">
            <span className="block text-[25px] leading-8 font-semibold tracking-[-0.7px]">{title}</span>
            <span className="block text-[16px] text-dl-ink-muted">{seat}</span>
          </div>
          <span className="absolute bottom-6 left-6 text-[22px] font-semibold tabular-nums">{time}</span>
          {dropped && (
            <motion.span
              className="absolute bottom-5 left-[150px] text-[22px] font-semibold text-dl-ink-faint"
              initial={{ opacity: 0, scale: 1.6, rotate: -14 }}
              animate={{ opacity: 1, scale: 1, rotate: -8 }}
              transition={{ type: "spring", visualDuration: 0.25, bounce: 0.3, delay: 0.35 }}>
              Used
            </motion.span>
          )}
          <motion.button
            type="button"
            aria-label="Tear off the stub"
            disabled={dropped}
            {...pull}
            onPointerEnter={e => e.pointerType === "mouse" && !off.current && !reduced && relax(rest() + 3)}
            onPointerLeave={e => e.pointerType === "mouse" && !off.current && !reduced && !e.buttons && relax(rest())}
            onClick={e => e.detail === 0 && tear()}
            onKeyDown={e => arrow(e) > 0 && tear()}
            className="dl-focus-ring absolute top-0 cursor-grab touch-none rounded-r-[20px] active:cursor-grabbing"
            style={{
              left: MAIN,
              width: STUB,
              height: H,
              x,
              y,
              rotate,
              opacity,
              transformOrigin: "0% 100%",
              pointerEvents: dropped ? "none" : "auto",
            }}>
            <svg aria-hidden="true" width={STUB} height={H} className="absolute inset-0">
              <path d={SLIP} fill="var(--dl-bg-canvas)" />
              {Array.from({ length: 17 }, (_, i) => (
                <rect key={i} x="34" y={24 + i * 6} width="34" height={1.4 + Math.round(noise(i, 9) * 3)} fill="var(--dl-ink-primary)" />
              ))}
            </svg>
          </motion.button>
        </motion.div>
        <Go className="mt-auto" quiet={used} onClick={used ? again : tear}>
          {used ? "Another ticket" : "Use it"}
        </Go>
        <span role="status" className="sr-only">
          {used ? `${title}, used` : ""}
        </span>
      </div>
    </MotionConfig>
  );
}
