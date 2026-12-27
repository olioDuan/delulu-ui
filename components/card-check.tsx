"use client";

import { AnimatePresence, animate, motion, MotionConfig, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { wait } from "@/lib/kit";
import { marble } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type CardSide = "front" | "back" | "face";

export interface CardCheckProps {
  /** Whose card it is. The picture is drawn from the name. */
  name?: string;
  title?: string;
  number?: string;
  /** Read off the front, one under the other. */
  lines?: readonly string[];
  /** The machine-readable lines on the back. */
  code?: readonly string[];
  /** The real check of one side. The card waits for it, and a rejected one ends in "Try again". */
  check?: (side: CardSide) => Promise<unknown>;
  onDone?: () => void;
}

type Phase = "idle" | CardSide | "done" | "failed";
const W = 304;
const H = 190;
const TURN = { type: "spring", visualDuration: 0.6, bounce: 0.18 } as const;
const LABEL: Record<Phase, string> = { idle: "Check my ID", front: "Front", back: "Back", face: "Face", done: "It's you", failed: "Try again" };
const LINES = ["Varga", "Elin", "14 Mar 1991"];
const CODE = ["K55820417<<<<<<<<<<", "9103146F3103142<<<6", "VARGA<<ELIN<<<<<<<<"];
const passes = () => Promise.resolve();

export function CardCheck({
  name = "Elin Varga",
  title = "Resident card",
  number = "K5582 0417",
  lines = LINES,
  code = CODE,
  check = passes,
  onDone,
}: CardCheckProps) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("idle");
  const front = useMotionValue(0);
  const back = useMotionValue(0);
  const turn = useMotionValue(0);
  const shake = useMotionValue(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const facing = (v: number) => Math.cos((v * Math.PI) / 180) >= 0;
  const frontShown = useTransform(turn, v => (facing(v) ? 1 : 0));
  const backShown = useTransform(turn, v => (facing(v) ? 0 : 1));
  const busy = phase === "front" || phase === "back" || phase === "face";

  const flip = (to: number) => (reduced ? turn.set(to) : animate(turn, to, TURN));
  const read = (line: MotionValue<number>, duration: number) => (reduced ? line.set(1) : animate(line, 1, { duration, ease: [0.45, 0, 0.4, 1] }));
  async function run() {
    if (busy) return;
    front.set(0);
    back.set(0);
    turn.set(0);
    const steps: [CardSide, () => Promise<unknown>][] = [
      [
        "front",
        async () => {
          await Promise.all([read(front, 1.15), check("front")]);
        },
      ],
      [
        "back",
        async () => {
          await flip(180);
          await Promise.all([read(back, 0.95), check("back")]);
        },
      ],
      [
        "face",
        async () => {
          await flip(360);
          await Promise.all([wait(reduced ? 0 : 1500), check("face")]);
        },
      ],
    ];
    try {
      for (const [side, step] of steps) {
        setPhase(side);
        await step();
        if (!alive.current) return;
      }
      setPhase("done");
      onDone?.();
    } catch {
      if (!alive.current) return;
      setPhase("failed");
      turn.set(0);
      if (!reduced) animate(shake, [0, -9, 9, -5, 5, 0], { duration: 0.42 });
    }
  }
  const out = phase === "face";

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col items-center font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <motion.div className="relative" style={{ width: W, height: H, perspective: 900, x: shake }}>
          <motion.div
            className="absolute inset-0"
            animate={{ scale: out ? 0.9 : 1, opacity: out ? 0.35 : 1 }}
            transition={TURN}
            style={{ rotateY: turn, transformStyle: "preserve-3d" }}>
            <motion.div className="absolute inset-0 overflow-hidden rounded-[22px] bg-dl-canvas" style={{ opacity: frontShown }}>
              <Read
                by={front}
                before={
                  <>
                    <Bar x={22} y={22} width={86} />
                    <Bar x={210} y={22} width={72} />
                    {lines.map((line, i) => (
                      <Bar key={i} x={128} y={70 + i * 30} width={Math.min(146, line.length * 9.6)} />
                    ))}
                  </>
                }
                after={
                  <>
                    <span className="absolute top-[17px] left-[22px] text-[15px] leading-6 font-semibold">{title}</span>
                    <span className="absolute top-[17px] right-[22px] text-[15px] leading-6 text-dl-ink-muted">{number}</span>
                    {lines.map((line, i) => (
                      <span
                        key={i}
                        className="absolute left-[128px] text-[18px] leading-6 font-medium tracking-[-0.2px]"
                        style={{ top: 64 + i * 30 }}>
                        {line}
                      </span>
                    ))}
                  </>
                }
              />
              <span className="absolute top-[62px] left-[22px] size-[88px] rounded-[20px] bg-dl-filler-strong" />
              <motion.span
                className="absolute top-[62px] left-[22px] size-[88px] rounded-[20px]"
                style={{ backgroundImage: marble(name) }}
                initial={false}
                animate={{ opacity: out ? 0 : 1 }}
                transition={{ duration: 0.12, delay: out ? 0 : 0.18 }}
              />
            </motion.div>
            <motion.div className="absolute inset-0 overflow-hidden rounded-[22px] bg-dl-canvas" style={{ opacity: backShown, rotateY: 180 }}>
              <span className="absolute inset-x-0 top-6 h-9 bg-dl-inverse" />
              <Read
                by={back}
                before={code.map((_, i) => (
                  <Bar key={i} x={22} y={104 + i * 26} width={i === code.length - 1 ? 170 : 258} />
                ))}
                after={code.map((line, i) => (
                  <span
                    key={i}
                    className="absolute left-[22px] text-[16px] leading-6 font-medium tracking-[2.1px] whitespace-nowrap"
                    style={{ top: 98 + i * 26 }}>
                    {line}
                  </span>
                ))}
              />
            </motion.div>
          </motion.div>
          <AnimatePresence>
            {out && (
              <motion.div key="faces" aria-hidden="true" className="absolute inset-0" exit={{ opacity: 0, transition: { duration: 0.16 } }}>
                <motion.span
                  className="absolute size-[104px]"
                  style={{ backgroundImage: marble(name), left: W / 2 - 52, top: H / 2 - 52 }}
                  initial={{ x: -86, y: 11, scale: 0.76, borderRadius: 24 }}
                  animate={{ x: [-86, -62, -62, 0], y: [11, 0, 0, 0], scale: [0.76, 1, 1, 1], borderRadius: 52 }}
                  transition={{ duration: 1.45, times: [0, 0.32, 0.62, 1] }}
                />
                <motion.span
                  className="absolute size-[104px] rounded-full"
                  style={{ backgroundImage: marble(name), left: W / 2 - 52, top: H / 2 - 52, boxShadow: "0 0 0 5px var(--dl-bg-subtle)" }}
                  initial={{ x: 150, opacity: 0, rotate: 40 }}
                  animate={{ x: [150, 62, 62, 0], opacity: [0, 1, 1, 1], rotate: [40, 24, 24, 0], scale: [0.9, 1, 1, 1] }}
                  transition={{ duration: 1.45, times: [0, 0.32, 0.62, 1], ease: ["easeOut", "linear", [0.6, 0, 0.2, 1]] }}
                />
              </motion.div>
            )}
            {phase === "done" && (
              <motion.span
                key="seal"
                aria-hidden="true"
                initial={{ scale: 0, rotate: -50 }}
                animate={{ scale: 1, rotate: 0 }}
                exit={{ scale: 0 }}
                transition={{ type: "spring", visualDuration: 0.36, bounce: 0.5, delay: 0.1 }}
                className="absolute top-[132px] left-[90px] grid size-9 place-items-center rounded-full bg-dl-success text-white"
                style={{ boxShadow: "0 0 0 4px var(--dl-bg-canvas)" }}>
                <Check size={19} strokeWidth={3.2} />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.div>
        <motion.button
          type="button"
          onClick={run}
          whileTap={{ scale: 0.97 }}
          layout
          transition={{ type: "spring", visualDuration: 0.32, bounce: 0.2 }}
          aria-busy={busy}
          className="dl-focus-ring mt-6 h-12 bg-dl-inverse px-6 text-[16px] font-medium text-dl-ink-inverse"
          style={{ borderRadius: 999 }}>
          <motion.span layout="position" key={phase} className="block" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            {LABEL[phase]}
          </motion.span>
        </motion.button>
        <span role="status" className="sr-only">
          {phase === "idle" ? "" : LABEL[phase]}
        </span>
      </div>
    </MotionConfig>
  );
}

function Bar({ x, y, width }: { x: number; y: number; width: number }) {
  return <span className="absolute h-3 rounded-full bg-dl-filler-strong" style={{ left: x, top: y, width }} />;
}

function Read({ by, before, after }: { by: MotionValue<number>; before: ReactNode; after: ReactNode }) {
  const hidden = useTransform(by, v => `inset(${v * 100}% 0 0 0)`);
  const shown = useTransform(by, v => `inset(0 0 ${(1 - v) * 100}% 0)`);
  const y = useTransform(by, v => v * H);
  const opacity = useTransform(by, [0, 0.04, 0.96, 1], [0, 1, 1, 0]);
  return (
    <>
      <motion.span aria-hidden="true" className="absolute inset-0" style={{ clipPath: hidden }}>
        {before}
      </motion.span>
      <motion.span className="absolute inset-0" style={{ clipPath: shown }}>
        {after}
      </motion.span>
      <motion.span aria-hidden="true" className="absolute inset-x-0 z-10 h-[3px] bg-dl-inverse" style={{ y, opacity }} />
    </>
  );
}
