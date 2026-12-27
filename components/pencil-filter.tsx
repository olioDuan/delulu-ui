"use client";

import { motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { Go } from "@/lib/kit";
import { Roll } from "@/lib/roll";

export interface FilterGroup {
  name: string;
  /** Every option needs a name of its own, across all groups. */
  options: readonly string[];
}

export interface PencilFilterProps {
  groups?: readonly FilterGroup[];
  /** What is applied to begin with. */
  start?: readonly string[];
  /** How many results a set of options leaves. Without it there is no number. */
  count?: (options: readonly string[]) => number;
  /** What is being counted. */
  noun?: string;
  onApply?: (options: string[]) => void;
}

export const DEFAULT_GROUPS: readonly FilterGroup[] = [
  { name: "Size", options: ["S", "M", "L", "XL"] },
  { name: "Cloth", options: ["Wool", "Linen", "Cord"] },
  { name: "Cut", options: ["Loose", "Slim"] },
];
const START = ["M"];

export function PencilFilter({ groups = DEFAULT_GROUPS, start = START, count, noun = "", onApply }: PencilFilterProps) {
  const [inked, setInked] = useState<readonly string[]>(start);
  const [draft, setDraft] = useState<readonly string[]>(start);
  const changed = draft.length !== inked.length || draft.some(option => !inked.includes(option));
  const order = groups.flatMap(group => group.options);
  function apply() {
    setInked(draft);
    onApply?.(order.filter(option => draft.includes(option)));
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="font-sans text-dl-ink-primary select-none"
        style={{ width: 332 }}
        onKeyDown={e => {
          if (e.key === "Escape" && changed) {
            e.preventDefault();
            setDraft(inked);
          }
        }}>
        {groups.map(group => (
          <div key={group.name} role="group" aria-label={group.name} className="mb-5">
            <span aria-hidden="true" className="mb-2 block text-[15px] text-dl-ink-muted">
              {group.name}
            </span>
            <div className="flex flex-wrap gap-2">
              {group.options.map(option => (
                <Option
                  key={option}
                  name={option}
                  on={draft.includes(option)}
                  inked={inked.includes(option)}
                  delay={changed ? 0 : order.indexOf(option) * 0.03}
                  onPress={() => setDraft(all => (all.includes(option) ? all.filter(other => other !== option) : [...all, option]))}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="mt-7 flex h-11 items-center justify-between">
          <span className="flex items-baseline gap-1.5 text-[16px] text-dl-ink-muted">
            {count && (
              <>
                <Roll
                  text={String(count(draft))}
                  className={`text-[26px] font-semibold tracking-[-0.6px] transition-colors ${changed ? "text-dl-ink-muted" : "text-dl-ink-primary"}`}
                />{" "}
                {noun}
              </>
            )}
          </span>
          <span className="flex gap-2">
            <motion.span initial={false} animate={{ opacity: changed ? 1 : 0, x: changed ? 0 : 10 }}>
              <Go quiet disabled={!changed} onClick={() => setDraft(inked)}>
                Rub out
              </Go>
            </motion.span>
            <Go disabled={!changed} onClick={apply}>
              Apply
            </Go>
          </span>
        </div>
      </div>
    </MotionConfig>
  );
}

function Option({ name, on, inked, delay, onPress }: { name: string; on: boolean; inked: boolean; delay: number; onPress: () => void }) {
  const solid = inked && on;
  const drawn = on !== inked;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPress}
      className="dl-focus-ring relative h-11 min-w-[52px] rounded-full bg-dl-canvas px-[17px] text-[16px] font-medium">
      <motion.span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-dl-inverse"
        initial={false}
        animate={{ opacity: solid ? 1 : 0, scale: solid ? 1 : 0.86 }}
        transition={{ duration: 0.22, delay: solid ? delay : 0 }}
      />
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        <motion.rect
          x="1"
          y="1"
          rx="21"
          fill="none"
          stroke="var(--dl-ink-muted)"
          strokeWidth="2"
          strokeLinecap="round"
          style={{ width: "calc(100% - 2px)", height: "calc(100% - 2px)" }}
          initial={false}
          animate={{ pathLength: drawn ? 1 : 0, opacity: drawn ? 1 : 0 }}
          transition={{ pathLength: { duration: 0.34, ease: "easeOut" }, opacity: { duration: 0.1 } }}
        />
      </svg>
      <span
        className="relative transition-colors duration-200"
        style={{
          color: solid ? "var(--dl-ink-inverse)" : inked ? "var(--dl-ink-faint)" : undefined,
          textDecoration: inked && !on ? "line-through" : undefined,
        }}>
        {name}
      </span>
    </button>
  );
}
