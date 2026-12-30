"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { HUES, deep } from "@/lib/hues";
import { BOUNCY, Face, Go, SPRING } from "@/lib/kit";

export interface Shop {
  name: string;
  team: string[];
  color: string;
}

export interface ShopFrontProps {
  /** Who can be asked along. */
  people?: readonly string[];
  colors?: readonly { name: string; hue: string }[];
  /** When it opens. */
  onDone?: (shop: Shop) => void;
}

const PEOPLE: readonly string[] = ["Mina", "Omar", "Elin", "Jun"];
const COLORS = [
  { name: "Red", hue: `color-mix(in srgb, ${HUES[2]} 62%, #b3123c)` },
  { name: "Blue", hue: deep(HUES[0], 80) },
  { name: "Green", hue: deep(HUES[1], 66) },
  { name: "Violet", hue: deep(HUES[3], 78) },
] as const;
const STEPS = ["Name", "People", "Color", "Open"];
const GRAY = "var(--dl-border-strong)";
const DARK = "var(--dl-filler-bar-strong)";
const WALL = "var(--dl-bg-canvas)";
const STRIPES = 9;
const WIDE = 252 / STRIPES;

export function ShopFront({ people = PEOPLE, colors = COLORS, onDone }: ShopFrontProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [team, setTeam] = useState<string[]>([]);
  const [paint, setPaint] = useState<string | null>(null);
  const ready = [name.trim() !== "", team.length > 0, paint !== null][step];
  const open = step === 3;
  const color = paint ?? GRAY;
  const glass = open ? `color-mix(in srgb, ${color} 11%, white)` : DARK;

  function next() {
    if (step === 2 && paint) onDone?.({ name: name.trim(), team, color: paint });
    setStep(step + 1);
  }
  function again() {
    setStep(0);
    setName("");
    setTeam([]);
    setPaint(null);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex w-[330px] flex-col items-center font-sans text-dl-ink-primary select-none">
        <div className="relative h-[216px] w-[264px]">
          <svg aria-hidden="true" width="264" height="216" className="absolute inset-0 overflow-visible">
            <path d="M22 208V22Q22 8 36 8H228Q242 8 242 22V208Z" fill={WALL} />
            <rect x="164" y="112" width="60" height="96" rx="6" fill={color} className="transition-[fill] duration-300" />
            <rect x="173" y="121" width="42" height="50" rx="4" fill={glass} className="transition-[fill] duration-500" />
            <circle cx="172" cy="184" r="3" fill={WALL} />
            <path d="M8 208.5H256" stroke="var(--dl-ink-primary)" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <div
            className="absolute top-[112px] left-10 h-[74px] w-28 overflow-hidden rounded-[6px] transition-colors duration-500"
            style={{ background: glass }}>
            {[30, 82].map(x => (
              <span key={x} className="absolute top-0 h-[17px] w-[2px] bg-dl-ink-primary" style={{ left: x - 1 }}>
                <span className="absolute top-3 left-1/2 h-[9px] w-[18px] -translate-x-1/2 rounded-t-full bg-dl-inverse" />
                <motion.span
                  className="absolute top-[21px] left-1/2 h-[4px] w-2 -translate-x-1/2 rounded-b-full"
                  style={{ background: HUES[4] }}
                  initial={false}
                  animate={{ opacity: open ? 1 : 0 }}
                />
              </span>
            ))}
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-[3px]">
              <AnimatePresence mode="popLayout">
                {team.map(who => (
                  <motion.span key={who} layout initial={{ y: 44 }} animate={{ y: 0 }} exit={{ y: 44 }} transition={BOUNCY}>
                    <Person name={who} size={24} shirt={paint ?? "var(--dl-ink-primary)"} />
                  </motion.span>
                ))}
              </AnimatePresence>
            </div>
          </div>
          <motion.span
            aria-hidden="true"
            className="absolute top-[136px] left-[178px] grid h-[18px] w-8 place-items-center rounded-[4px] bg-dl-inverse text-[10px] font-semibold text-dl-ink-inverse"
            initial={false}
            animate={{ rotateY: open ? 0 : -90, opacity: open ? 1 : 0 }}
            transition={{ ...BOUNCY, delay: open ? 0.35 : 0 }}>
            Open
          </motion.span>
          <svg aria-hidden="true" width="264" height="216" className="absolute inset-0 overflow-visible">
            {Array.from({ length: STRIPES }, (_, i) => {
              const top = 22 + (i * 220) / STRIPES;
              const left = 6 + i * WIDE;
              return (
                <motion.path
                  key={i}
                  d={`M${top} 62H${top + 220 / STRIPES}L${left + WIDE} 92a${WIDE / 2} 11 0 0 1 ${-WIDE} 0Z`}
                  initial={false}
                  animate={{ fill: i % 2 ? `color-mix(in srgb, ${color} 16%, white)` : color }}
                  transition={{ duration: 0.25, delay: paint ? i * 0.035 : 0 }}
                />
              );
            })}
          </svg>
          <span className="absolute inset-x-8 top-[16px] h-9 truncate text-center text-[24px] leading-9 font-semibold tracking-[-0.6px]">
            {name || <span className="mx-auto mt-3 block h-3 w-24 rounded-full bg-dl-filler-strong" />}
          </span>
        </div>
        <div className="mt-5 flex h-[62px] w-full items-center justify-center gap-3">
          <AnimatePresence mode="popLayout" initial={false}>
            {!open && (
              <motion.div
                key={step}
                className="flex flex-1 items-center gap-1.5"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={SPRING}>
                {step === 0 && (
                  <input
                    aria-label="Name of the workspace"
                    autoComplete="off"
                    placeholder="Name it"
                    maxLength={16}
                    value={name}
                    onChange={e => setName(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && ready && next()}
                    className="dl-focus-ring h-11 w-full rounded-full bg-dl-canvas px-5 text-[16px] placeholder:text-dl-ink-faint"
                  />
                )}
                {step === 1 &&
                  people.map(who => {
                    const along = team.includes(who);
                    return (
                      <motion.button
                        key={who}
                        type="button"
                        aria-pressed={along}
                        onClick={() => setTeam(all => (along ? all.filter(other => other !== who) : [...all, who]))}
                        whileTap={{ scale: 0.92 }}
                        className="dl-focus-ring flex w-[52px] flex-col items-center gap-1 rounded-[12px] pt-1 pb-0.5 text-[13px] leading-4 font-medium">
                        <motion.span initial={false} animate={{ y: along ? -10 : 0, opacity: along ? 0 : 1 }} transition={SPRING}>
                          <Person name={who} size={28} shirt="var(--dl-ink-primary)" />
                        </motion.span>
                        <span className={along ? "text-dl-ink-faint" : undefined}>{who}</span>
                      </motion.button>
                    );
                  })}
                {step === 2 &&
                  colors.map(({ name: label, hue }) => {
                    const size = paint === hue ? 38 : 28;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-label={label}
                        aria-pressed={paint === hue}
                        onClick={() => setPaint(hue)}
                        className="dl-focus-ring-offset grid size-11 place-items-center rounded-full">
                        <motion.span
                          className="block rounded-full"
                          initial={false}
                          animate={{ width: size, height: size }}
                          transition={BOUNCY}
                          style={{ background: hue }}
                        />
                      </button>
                    );
                  })}
              </motion.div>
            )}
          </AnimatePresence>
          <Go quiet={open} disabled={!open && !ready} onClick={open ? again : next}>
            {open ? "Start again" : step === 2 ? "Open" : "Next"}
          </Go>
        </div>
        <span role="status" className="sr-only">
          {open ? `${name} is open` : `Step ${step + 1} of 3, ${STEPS[step]}`}
        </span>
      </div>
    </MotionConfig>
  );
}

function Person({ name, size, shirt }: { name: string; size: number; shirt: string }) {
  return (
    <span aria-hidden="true" className="flex flex-col items-center" style={{ width: size, gap: size * 0.07 }}>
      <Face name={name} size={size * 0.68} />
      <span className="rounded-t-full transition-colors duration-300" style={{ width: size, height: size * 0.42, background: shirt }} />
    </span>
  );
}
