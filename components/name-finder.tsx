"use client";

import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_MICRO,
  T_PRESS,
  T_TRAVEL,
  easeMicro,
  travelEase,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type NameFinderState = "reading" | "scanning" | "found" | "not-found";

export interface NameFinderLine {
  /** Bar widths as percentages of the row (0–100). Matched lines place `name` between the first two bars. */
  bars: readonly number[];
  /** Marks the line that contains `name`. Only the first matched line stops the scan. */
  match?: boolean;
}

export interface NameFinderProps {
  /** Name to locate inside the answer. */
  name?: string;
  /** Ordinal rank revealed when found, or `null` when absent from the answer. */
  rank?: number | null;
  /** The lines of the answer. Defaults to a five-line sample. */
  lines?: readonly NameFinderLine[];
  /** Controlled state. Changes from outside play to the target state without echoing `onStateChange`. */
  state?: NameFinderState;
  defaultState?: NameFinderState;
  onStateChange?: (state: NameFinderState) => void;
  "aria-label"?: string;
  className?: string;
}

const DEFAULT_LINES: readonly NameFinderLine[] = [
  { bars: [93.75] },
  { bars: [81.25] },
  { bars: [37.5, 30], match: true },
  { bars: [97.5] },
  { bars: [65.625] },
];

const UNMATCHED_FALLBACK_LINES: readonly NameFinderLine[] = [
  { bars: [93.75] },
  { bars: [81.25] },
  { bars: [86] },
  { bars: [97.5] },
  { bars: [65.625] },
];

const ROW_PITCH = 38;
const BAR_TOP_OFFSET = 8;
const BAR_HEIGHT = 13;
const BAND_HEIGHT = 34;
const BAND_START_Y = -14;
const BAND_END_Y = 178;
const ROW_CENTER_OFFSET = BAR_TOP_OFFSET + BAR_HEIGHT / 2;
const SCAN_SWEEP_PER_ROW = 0.23;
const MATCH_PAUSE_MS = 120;
const BAR_PUSH_PX = 8;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const seg = (v: number, a: number, b: number) => clamp((v - a) / (b - a));

export function formatRank(rank: number): string {
  const abs = Math.abs(Math.trunc(rank));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${abs}th`;
  switch (abs % 10) {
    case 1:
      return `${abs}st`;
    case 2:
      return `${abs}nd`;
    case 3:
      return `${abs}rd`;
    default:
      return `${abs}th`;
  }
}

function RankReadout({
  text,
  found,
  reduced,
}: {
  text: string;
  found: boolean;
  reduced: boolean;
}) {
  const [prevFound, setPrevFound] = useState(found);
  const [dir, setDir] = useState(1);
  if (found !== prevFound) {
    setDir(found ? 1 : -1);
    setPrevFound(found);
  }

  const lift = reduced ? 0 : 1;
  const chars = Array.from(text);

  return (
    <span
      aria-hidden="true"
      data-name-finder-rank=""
      className={cn(
        "inline-flex h-[44px] max-w-full items-center overflow-hidden text-[38px] leading-[44px] font-semibold tracking-[-1.4px] tabular-nums transition-colors duration-dl-travel ease-dl-travel",
        found ? "text-dl-ink-primary" : "text-dl-hairline-strong",
      )}
    >
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        {chars.map((char, i) => (
          <motion.span
            key={found ? `found-${chars.length - i}` : "dash"}
            layout={reduced ? false : "position"}
            className="relative inline-grid h-[44px]"
            exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
            transition={{ duration: T_PRESS }}
          >
            <AnimatePresence initial={false} mode="popLayout" custom={dir}>
              <motion.span
                key={`${found ? "f" : "d"}-${char}`}
                custom={dir}
                className="col-start-1 row-start-1 block h-[44px] leading-[44px] whitespace-nowrap"
                variants={{
                  enter: (d: number) => ({ y: `${65 * d * lift}%`, opacity: 0 }),
                  idle: { y: "0%", opacity: 1 },
                  leave: (d: number) => ({
                    y: `${-55 * d * lift}%`,
                    opacity: 0,
                    transition: { duration: T_EXIT, ease: EASE_EXIT },
                  }),
                }}
                initial="enter"
                animate="idle"
                exit="leave"
                transition={{
                  duration: reduced ? T_EXIT : T_TRAVEL,
                  ease: reduced ? EASE_EXIT : EASE_TRAVEL,
                }}
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

interface BarProps {
  index: number;
  widthStyle: string;
  scanY: MotionValue<number>;
  bandOpacity: MotionValue<number>;
  clipPath?: MotionValue<string>;
  x?: MotionValue<number>;
  className?: string;
}

function AnswerBar({ index, widthStyle, scanY, bandOpacity, clipPath, x, className }: BarProps) {
  const rowCenter = index * ROW_PITCH + ROW_CENTER_OFFSET;
  const darkenOpacity = useTransform(() => {
    const op = bandOpacity.get();
    if (op <= 0.001) return 0;
    const bandCenter = scanY.get() + BAND_HEIGHT / 2;
    const dist = Math.abs(bandCenter - rowCenter);
    const proximity = Math.max(0, 1 - dist / 26);
    return op * proximity * 0.34;
  });

  return (
    <motion.span
      aria-hidden="true"
      className={cn(
        "relative block h-[13px] overflow-hidden rounded-[7px] bg-dl-hairline-strong",
        className,
      )}
      style={{ width: widthStyle, clipPath, x }}
    >
      <motion.span
        className="absolute inset-0 bg-dl-ink-secondary"
        style={{ opacity: darkenOpacity }}
      />
    </motion.span>
  );
}

export function NameFinder({
  name = "Delulu",
  rank = 2,
  lines,
  state: controlledState,
  defaultState = "reading",
  onStateChange,
  "aria-label": ariaLabel,
  className,
}: NameFinderProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);

  const resolvedLines =
    lines ?? (rank === null ? UNMATCHED_FALLBACK_LINES : DEFAULT_LINES);
  const matchIndex =
    rank === null ? -1 : resolvedLines.findIndex(line => line.match);
  const hasMatch = matchIndex >= 0 && rank !== null;

  const initial = controlledState ?? defaultState;
  const [internalState, setInternalState] = useState<NameFinderState>(initial);
  const currentState = controlledState ?? internalState;
  const stateRef = useRef<NameFinderState>(currentState);

  const scanY = useMotionValue(
    initial === "found" && hasMatch ? matchIndex * ROW_PITCH - 10 : BAND_START_Y,
  );
  const bandOpacity = useMotionValue(initial === "scanning" ? 1 : 0);
  const foundProgress = useMotionValue(initial === "found" && hasMatch ? 1 : 0);

  const scanAnim = useRef<AnimationPlaybackControls | null>(null);
  const bandAnim = useRef<AnimationPlaybackControls | null>(null);
  const foundAnim = useRef<AnimationPlaybackControls | null>(null);
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onChangeRef = useRef(onStateChange);

  useEffect(() => {
    reducedRef.current = reduced;
    onChangeRef.current = onStateChange;
    stateRef.current = currentState;
  });

  const stopAll = useCallback(() => {
    clearTimeout(pauseTimer.current);
    pauseTimer.current = undefined;
    scanAnim.current?.stop();
    bandAnim.current?.stop();
    foundAnim.current?.stop();
  }, []);

  useEffect(() => stopAll, [stopAll]);

  const setStateValue = useCallback(
    (next: NameFinderState, emit: boolean) => {
      stateRef.current = next;
      if (controlledState === undefined) setInternalState(next);
      if (emit) onChangeRef.current?.(next);
    },
    [controlledState],
  );

  const runToState = useCallback(
    (target: NameFinderState, emit: boolean) => {
      stopAll();
      setStateValue(target, emit);
      const calm = reducedRef.current;

      if (target === "reading") {
        bandAnim.current = animate(bandOpacity, 0, {
          duration: T_EXIT,
          ease: EASE_EXIT,
        });
        foundAnim.current = animate(foundProgress, 0, {
          duration: calm ? T_EXIT : T_TRAVEL,
          ease: calm ? EASE_EXIT : EASE_TRAVEL,
        });
        if (!calm) {
          scanAnim.current = animate(scanY, BAND_START_Y, {
            duration: T_EXIT,
            ease: EASE_EXIT,
          });
        }
        return;
      }

      if (target === "found") {
        const settleIndex = hasMatch ? matchIndex : 2;
        if (!calm) scanY.set(settleIndex * ROW_PITCH - 10);
        bandAnim.current = animate(bandOpacity, 0, {
          duration: T_EXIT,
          ease: EASE_EXIT,
        });
        foundAnim.current = animate(foundProgress, 1, {
          duration: calm ? T_EXIT : T_MICRO,
          ease: calm ? EASE_EXIT : "linear",
        });
        return;
      }

      if (target === "not-found") {
        if (!calm) scanY.set(BAND_END_Y);
        bandAnim.current = animate(bandOpacity, 0, {
          duration: T_EXIT,
          ease: EASE_EXIT,
        });
        foundAnim.current = animate(foundProgress, 0, {
          duration: T_EXIT,
          ease: EASE_EXIT,
        });
        return;
      }

      foundAnim.current = animate(foundProgress, 0, {
        duration: T_PRESS,
        ease: EASE_PRESS,
      });

      if (calm) {
        const staticRow = hasMatch ? matchIndex : 2;
        scanY.set(staticRow * ROW_PITCH - 10);
        bandAnim.current = animate(bandOpacity, 1, {
          duration: T_PRESS,
          ease: EASE_ENTER,
        });
        pauseTimer.current = setTimeout(() => {
          bandAnim.current = animate(bandOpacity, 0, {
            duration: T_EXIT,
            ease: EASE_EXIT,
          });
          if (hasMatch) {
            setStateValue("found", true);
            foundAnim.current = animate(foundProgress, 1, {
              duration: T_EXIT,
              ease: EASE_EXIT,
            });
          } else {
            setStateValue("not-found", true);
          }
        }, 200);
        return;
      }

      scanY.set(BAND_START_Y);
      bandAnim.current = animate(bandOpacity, 1, {
        duration: T_ENTER,
        ease: EASE_ENTER,
      });

      const destY = hasMatch ? matchIndex * ROW_PITCH - 10 : BAND_END_Y;
      const sweepDuration = hasMatch
        ? Math.max(0.36, (matchIndex + 1) * SCAN_SWEEP_PER_ROW)
        : Math.max(0.7, resolvedLines.length * SCAN_SWEEP_PER_ROW);

      scanAnim.current = animate(scanY, destY, {
        duration: sweepDuration,
        ease: hasMatch ? [0.32, 0, 0.24, 1] : [0.3, 0.04, 0.4, 1],
        onComplete: () => {
          if (stateRef.current !== "scanning") return;
          if (hasMatch) {
            pauseTimer.current = setTimeout(() => {
              if (stateRef.current !== "scanning") return;
              bandAnim.current = animate(bandOpacity, 0, {
                duration: T_EXIT,
                ease: EASE_EXIT,
              });
              setStateValue("found", true);
              foundAnim.current = animate(foundProgress, 1, {
                duration: T_MICRO,
                ease: "linear",
              });
            }, MATCH_PAUSE_MS);
          } else {
            bandAnim.current = animate(bandOpacity, 0, {
              duration: T_EXIT,
              ease: EASE_EXIT,
            });
            pauseTimer.current = setTimeout(() => {
              if (stateRef.current !== "scanning") return;
              setStateValue("not-found", true);
            }, T_EXIT * 1000);
          }
        },
      });
    },
    [
      bandOpacity,
      foundProgress,
      hasMatch,
      matchIndex,
      resolvedLines.length,
      scanY,
      setStateValue,
      stopAll,
    ],
  );

  const prevControlled = useRef(controlledState);
  useEffect(() => {
    if (controlledState === undefined || controlledState === prevControlled.current) {
      return;
    }
    prevControlled.current = controlledState;
    runToState(controlledState, false);
  }, [controlledState, runToState]);

  const handleActivate = () => {
    const cur = stateRef.current;
    if (cur === "reading") {
      runToState("scanning", true);
    } else {
      runToState("reading", true);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && stateRef.current !== "reading") {
      event.stopPropagation();
      runToState("reading", true);
    }
  };

  const pillOpacity = useTransform(() => {
    const v = foundProgress.get();
    return reducedRef.current ? v : seg(v, 0, 0.36);
  });
  const pillScale = useTransform(() => {
    if (reducedRef.current) return 1;
    const v = foundProgress.get();
    return 0.7 + 0.3 * easeMicro(v);
  });
  const faintTextOpacity = useTransform(() => {
    const v = foundProgress.get();
    return 1 - seg(v, 0, 0.18);
  });
  const inverseTextOpacity = useTransform(() => {
    const v = foundProgress.get();
    return seg(v, 0.04, 0.28);
  });
  const leftClip = useTransform(() => {
    if (reducedRef.current) return "inset(0px 0px 0px 0px round 7px)";
    const push = travelEase(foundProgress.get()) * BAR_PUSH_PX;
    return `inset(0px ${push.toFixed(2)}px 0px 0px round 7px)`;
  });
  const rightPush = useTransform(() =>
    reducedRef.current ? 0 : travelEase(foundProgress.get()) * BAR_PUSH_PX,
  );
  const rightClip = useTransform(() => {
    if (reducedRef.current) return "inset(0px 0px 0px 0px round 7px)";
    const push = travelEase(foundProgress.get()) * BAR_PUSH_PX;
    return `inset(0px ${push.toFixed(2)}px 0px 0px round 7px)`;
  });
  const nonMatchOpacity = useTransform(() => 1 - 0.52 * foundProgress.get());

  const nameScanOpacity = useTransform(() => {
    if (!hasMatch) return 0;
    const op = bandOpacity.get();
    if (op <= 0.001) return 0;
    const center = matchIndex * ROW_PITCH + ROW_CENTER_OFFSET;
    const dist = Math.abs(scanY.get() + BAND_HEIGHT / 2 - center);
    const boost = op * Math.max(0, 1 - dist / 28);
    return boost * faintTextOpacity.get();
  });

  const isFound = currentState === "found" && hasMatch;
  const rankText = isFound && rank !== null ? formatRank(rank) : "\u2014";

  const computedAriaLabel =
    ariaLabel ??
    (currentState === "reading"
      ? `Find ${name} in answer`
      : currentState === "scanning"
        ? `Scanning answer for ${name}`
        : isFound
          ? `${name} ranked ${rankText}, reset`
          : `${name} not found, reset`);

  const liveAnnouncement =
    currentState === "scanning"
      ? `Scanning for ${name}`
      : isFound
        ? `${name} ranked ${rankText}`
        : currentState === "not-found"
          ? `${name} not found`
          : "";

  return (
    <div
      data-name-finder=""
      data-state={currentState}
      onReset={() => runToState("reading", false)}
      className={cn("relative w-[320px] max-w-full select-none", className)}
    >
      <button
        type="button"
        aria-label={computedAriaLabel}
        aria-pressed={currentState !== "reading"}
        onClick={handleActivate}
        onKeyDown={handleKeyDown}
        className={cn(
          "dl-focus-ring block w-full cursor-pointer rounded-[16px] px-2 py-0.5 text-left outline-none",
          "transition-transform motion-reduce:transition-none duration-[140ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.985] motion-reduce:active:scale-100",
        )}
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        <span className="flex h-[46px] w-full items-center">
          <RankReadout text={rankText} found={isFound} reduced={reduced} />
        </span>

        <span className="relative mt-[24px] block h-[182px] w-full">
          {resolvedLines.map((line, i) => {
            const top = i * ROW_PITCH;
            const isMatchedRow = hasMatch && i === matchIndex;

            if (isMatchedRow) {
              const leftPct = line.bars[0] ?? 37.5;
              const rightPct = line.bars[1] ?? 30;
              return (
                <span
                  key={i}
                  data-name-finder-row={i}
                  data-match="true"
                  className="absolute inset-x-0 flex h-[29px] items-center"
                  style={{ top }}
                >
                  <span className="flex w-[97.5%] max-w-full min-w-0 items-center">
                    <span className="min-w-[16px]" style={{ flex: `${leftPct} 1 0%` }}>
                      <AnswerBar
                        index={i}
                        widthStyle="100%"
                        scanY={scanY}
                        bandOpacity={bandOpacity}
                        clipPath={leftClip}
                      />
                    </span>

                    <span
                      data-name-finder-pill=""
                      className="relative mx-0 inline-flex shrink-0 max-w-[66%] min-w-0 items-center justify-center px-[14px]"
                    >
                      <motion.span
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-x-[4px] -inset-y-[7px] rounded-[20px] bg-dl-inverse"
                        style={{ opacity: pillOpacity, scale: pillScale }}
                      />
                      <span className="invisible block truncate text-[18px] leading-[26px] font-semibold tracking-[-0.2px]">
                        {name}
                      </span>
                      <motion.span
                        aria-hidden="true"
                        className="absolute inset-x-[14px] flex items-center justify-center truncate text-[18px] leading-[26px] font-semibold tracking-[-0.2px] text-dl-ink-faint"
                        style={{ opacity: faintTextOpacity }}
                      >
                        <span className="truncate">{name}</span>
                      </motion.span>
                      <motion.span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-[14px] flex items-center justify-center truncate text-[18px] leading-[26px] font-semibold tracking-[-0.2px] text-dl-ink-secondary"
                        style={{ opacity: nameScanOpacity }}
                      >
                        <span className="truncate">{name}</span>
                      </motion.span>
                      <motion.span
                        className="absolute inset-x-[14px] flex items-center justify-center truncate text-[18px] leading-[26px] font-semibold tracking-[-0.2px] text-dl-ink-inverse"
                        style={{ opacity: inverseTextOpacity }}
                      >
                        <span className="truncate">{name}</span>
                      </motion.span>
                    </span>

                    <span className="min-w-[16px]" style={{ flex: `${rightPct} 1 0%` }}>
                      <AnswerBar
                        index={i}
                        widthStyle="100%"
                        scanY={scanY}
                        bandOpacity={bandOpacity}
                        x={rightPush}
                        clipPath={rightClip}
                      />
                    </span>
                  </span>
                </span>
              );
            }

            const widthPct = line.bars[0] ?? 80;
            return (
              <motion.span
                key={i}
                data-name-finder-row={i}
                className="absolute inset-x-0 flex h-[29px] items-center"
                style={{ top, opacity: nonMatchOpacity }}
              >
                <AnswerBar
                  index={i}
                  widthStyle={`${widthPct}%`}
                  scanY={scanY}
                  bandOpacity={bandOpacity}
                />
              </motion.span>
            );
          })}

          <motion.span
            aria-hidden="true"
            data-name-finder-band=""
            className="pointer-events-none absolute -inset-x-2 top-0 block h-[34px]"
            style={{ y: scanY, opacity: bandOpacity }}
          >
            <span className="block size-full rounded-[12px] bg-dl-inverse opacity-10" />
            <span className="absolute inset-x-0 bottom-0 block h-[2.5px] rounded-[2px] bg-dl-inverse" />
          </motion.span>
        </span>
      </button>

      <span role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </span>
    </div>
  );
}
