"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { ChevronRight, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HUES } from "@/lib/hues";

export type MergeWay = "Merge" | "Squash" | "Rebase";
type Kind = MergeWay;

export interface MergeKindProps {
  branch?: string;
  /** The color of the branch, the same as wherever else it shows up. */
  hue?: string;
  /** The way that is on the button to begin with. */
  start?: MergeWay;
  onMerge?: (way: MergeWay) => void;
  onUndo?: () => void;
}

const KINDS: readonly Kind[] = ["Merge", "Squash", "Rebase"];
const DONE: Record<Kind, string> = { Merge: "Merged", Squash: "Squashed", Rebase: "Rebased" };
const W = 344;
const MAIN = 104;
const SIDE = 44;
const BEADS = [142, 188, 234];
const GO = { type: "spring", visualDuration: 0.5, bounce: 0.26 } as const;
const spot = (kind: Kind, i: number) =>
  kind === "Merge" ? { x: BEADS[i], y: SIDE } : kind === "Squash" ? { x: 292, y: MAIN } : { x: BEADS[i], y: MAIN };

export function MergeKind({ branch = "night-mode", hue = HUES[3], start = "Squash", onMerge, onUndo }: MergeKindProps) {
  const [kind, setKind] = useState<Kind>(start);
  const [peek, setPeek] = useState<Kind | null>(null);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const shown = peek ?? kind;
  const gone = done && kind !== "Merge";
  const main = useRef<HTMLButtonElement>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  const byHand = useRef(false);
  useEffect(() => {
    if (byHand.current) (open ? chosen : main).current?.focus({ preventScroll: true });
    byHand.current = false;
  }, [open]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex flex-col items-center font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <svg aria-hidden="true" width={W} height="140" viewBox={`0 0 ${W} 140`} className="overflow-visible" fill="none" strokeLinecap="round">
          <motion.path
            d={`M8 ${MAIN}H${W - 8}`}
            stroke="var(--dl-ink-primary)"
            strokeWidth="3"
            initial={false}
            animate={{ pathLength: done ? 1 : 0.4 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
          />
          <motion.path
            d={`M8 ${MAIN}H${W - 8}`}
            stroke="var(--dl-border-strong)"
            strokeWidth="3"
            strokeDasharray="0.1 9"
            initial={false}
            animate={{ opacity: done ? 0 : 1 }}
            style={{ clipPath: "inset(-10px 0 -10px 42%)" }}
          />
          <motion.path
            d={`M84 ${MAIN}C104 ${MAIN} 100 ${SIDE} 124 ${SIDE}H234`}
            stroke={hue}
            strokeWidth="3"
            initial={false}
            animate={{ pathLength: gone ? 0 : 1, opacity: gone ? 0 : 1 }}
            transition={{ duration: 0.4, ease: "easeInOut" }}
          />
          <motion.path
            d={`M234 ${SIDE}C262 ${SIDE} 262 ${MAIN} 292 ${MAIN}`}
            stroke={hue}
            strokeWidth="3"
            initial={false}
            animate={{ pathLength: shown === "Merge" ? 1 : 0, opacity: shown === "Merge" ? (done ? 1 : 0.32) : 0 }}
            transition={{ duration: 0.34, ease: "easeInOut" }}
          />
          {[34, 84].map(x => (
            <Bead key={x} x={x} y={MAIN} fill="var(--dl-ink-primary)" />
          ))}
          {!done &&
            BEADS.map((_, i) => (
              <Bead
                key={`ghost${i}`}
                {...(shown === "Merge" ? { x: 292, y: MAIN } : spot(shown, i))}
                fill="var(--dl-bg-subtle)"
                stroke={shown === "Merge" ? "var(--dl-ink-faint)" : hue}
                opacity={shown === "Merge" ? 1 : 0.6}
              />
            ))}
          {BEADS.map((x, i) => (
            <Bead
              key={i}
              {...(done ? spot(kind, i) : { x, y: SIDE })}
              fill={hue}
              delay={done ? i * 0.07 : 0}
              size={done && kind === "Squash" ? 9.5 : 7.5}
            />
          ))}
          <Bead x={292} y={MAIN} fill="var(--dl-ink-primary)" size={done && kind === "Merge" ? 7.5 : 0} delay={done ? 0.3 : 0} />
        </svg>
        <span
          className="absolute top-0 left-[118px] text-[14px] leading-5 font-medium"
          style={{ color: `color-mix(in srgb, ${hue} 84%, var(--dl-ink-primary))`, opacity: gone ? 0 : 1, transition: "opacity 240ms" }}>
          {branch}
        </span>
        <span className="absolute top-[116px] left-[14px] text-[14px] leading-5 font-medium text-dl-ink-muted">main</span>
        <motion.div
          layout
          transition={GO}
          className="mt-4 flex h-12 items-center overflow-hidden bg-dl-inverse text-[16px] font-medium text-dl-ink-inverse"
          style={{ borderRadius: 999 }}
          onPointerLeave={() => setPeek(null)}>
          <AnimatePresence initial={false} mode="popLayout">
            {open ? (
              KINDS.map((name, i) => (
                <motion.button
                  key={name}
                  ref={kind === name ? chosen : undefined}
                  layout="position"
                  type="button"
                  aria-pressed={kind === name}
                  onPointerEnter={() => setPeek(name)}
                  onFocus={() => setPeek(name)}
                  onBlur={() => setPeek(null)}
                  onClick={e => {
                    byHand.current = e.isTrusted;
                    setKind(name);
                    setOpen(false);
                    setPeek(null);
                  }}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: shown === name ? 1 : 0.5, x: 0 }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                  transition={{ delay: i * 0.03 }}
                  className="dl-focus-ring h-full px-5 first:pl-6 last:pr-6">
                  {name}
                </motion.button>
              ))
            ) : (
              <motion.span
                key="one"
                layout="position"
                className="flex h-full items-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}>
                <button
                  ref={main}
                  type="button"
                  onClick={() => {
                    setDone(!done);
                    if (done) onUndo?.();
                    else onMerge?.(kind);
                  }}
                  className="dl-focus-ring flex h-full items-center gap-2 pr-3 pl-6">
                  {done && <Undo2 size={16} strokeWidth={2.3} />}
                  {done ? DONE[kind] : kind}
                </button>
                {done ? (
                  <span className="w-3" />
                ) : (
                  <button
                    type="button"
                    aria-label="Other ways to merge"
                    onClick={e => {
                      byHand.current = e.isTrusted;
                      setOpen(true);
                    }}
                    className="dl-focus-ring grid h-full w-11 place-items-center pr-2 opacity-60 transition-opacity hover:opacity-100">
                    <ChevronRight size={18} strokeWidth={2.4} />
                  </button>
                )}
              </motion.span>
            )}
          </AnimatePresence>
        </motion.div>
        <span role="status" className="sr-only">
          {done ? DONE[kind] : ""}
        </span>
      </div>
    </MotionConfig>
  );
}

function Bead({
  x,
  y,
  fill,
  stroke,
  size = 7.5,
  opacity = 1,
  delay = 0,
}: {
  x: number;
  y: number;
  fill: string;
  stroke?: string;
  size?: number;
  opacity?: number;
  delay?: number;
}) {
  return (
    <motion.rect
      initial={false}
      animate={{ x: x - size, y: y - size, width: size * 2, height: size * 2, opacity }}
      transition={{ ...GO, delay }}
      rx="5"
      fill={fill}
      stroke={stroke}
      strokeWidth={stroke ? 2 : 0}
    />
  );
}
