"use client";

import {
  AnimatePresence,
  LayoutGroup,
  animate,
  motion,
  useMotionValue,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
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
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type HandleClaimStatus = "typing" | "checking" | "available" | "taken" | "claimed";

export interface HandleClaimProps {
  /** Fixed domain prefix shown in faint ink before the handle. */
  prefix?: string;
  /** Controlled handle value (without prefix or ending). */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Available endings offered in the wheel when the handle is taken. */
  endings?: readonly string[];
  /** Controlled active ending (e.g. ".studio"). */
  ending?: string;
  defaultEnding?: string;
  onEndingChange?: (ending: string) => void;
  /** Returns true when the bare handle is already taken. Defaults to a built-in sample lookup. */
  isTaken?: (handle: string) => boolean | Promise<boolean>;
  /** Pause after the last keystroke before checking availability (ms). */
  debounceMs?: number;
  /** Controlled claimed full handle (e.g. "vera.studio"). Pass null when unclaimed. */
  claimed?: string | null;
  defaultClaimed?: string | null;
  onClaim?: (fullHandle: string) => void;
  onUnclaim?: () => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
}

export const DEFAULT_ENDINGS: readonly string[] = [".craft", ".studio", ".club"];
const DEFAULT_TAKEN = new Set(["vera", "admin", "delulu"]);
const ITEM_H = 44;
const WHEEL_ROWS = 3;
const CLAIM_UNCLAIM_GUARD_MS = 320;
const WHEEL_STEP_THRESHOLD = 36;
const CAPSULE_EXTRA_W = 94;
const FIT_SLACK_W = 12;
const CHECK_GAP = 10;
const CHECK_SIZE = 22;
const CHECK_HIT = 44;
const MIN_SCALE = 0.3;
const RULER_TEXT = "after:content-[attr(data-text)]";

export function fitScale(available: number, natural: number): number {
  if (!(available > 0) || !(natural > 0)) return 1;
  const raw = (available - FIT_SLACK_W) / natural;
  return Math.round(Math.max(MIN_SCALE, Math.min(1, raw)) * 1000) / 1000;
}

export async function sampleHandleIsTaken(handle: string): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, 420));
  return DEFAULT_TAKEN.has(handle);
}

function sanitizeHandle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9_.-]/g, "")
    .slice(0, 24);
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(length - 1, index));
}

interface WheelItemProps {
  ending: string;
  index: number;
  selectedIndex: number;
  wheelY: MotionValue<number>;
  itemH: MotionValue<number>;
  scale: number;
  reduced: boolean;
  isClaimed: boolean;
  uid: string;
  optionId: string;
  shouldIgnoreClick: () => boolean;
  onSelectOrClaim: (index: number) => void;
}

function WheelItem({
  ending,
  index,
  selectedIndex,
  wheelY,
  itemH,
  scale,
  reduced,
  isClaimed,
  uid,
  optionId,
  shouldIgnoreClick,
  onSelectOrClaim,
}: WheelItemProps) {
  const opacity = useTransform([wheelY, itemH], ([y, h]: number[]) => {
    const dist = Math.abs(y + index * h);
    if (dist >= h * 1.65) return 0;
    if (dist <= h) return 1 - (dist / h) * 0.84;
    return 0.16 * (1 - (dist - h) / (h * 0.65));
  });
  const isCentered = index === selectedIndex;

  return (
    <motion.div
      id={optionId}
      role="option"
      aria-selected={isCentered}
      data-ending-index={index}
      style={{
        height: ITEM_H * scale,
        fontSize: 36 * scale,
        lineHeight: `${44 * scale}px`,
        letterSpacing: "-0.0333em",
        opacity:
          isCentered && isClaimed
            ? 0
            : reduced
              ? isCentered
                ? 1
                : Math.abs(index - selectedIndex) === 1
                  ? 0.16
                  : 0
              : opacity,
      }}
      onClick={(event) => {
        if (shouldIgnoreClick()) return;
        event.stopPropagation();
        onSelectOrClaim(index);
      }}
      className={cn(
        "flex items-center whitespace-nowrap font-sans font-semibold text-dl-ink-primary select-none",
        isCentered ? "cursor-pointer" : "cursor-ns-resize",
      )}
    >
      {isCentered && !isClaimed ? (
        <motion.span
          layout={reduced ? false : "position"}
          layoutId={reduced ? undefined : `suffix-${uid}`}
          transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
          className="inline-block"
        >
          {ending}
        </motion.span>
      ) : (
        <span>{ending}</span>
      )}
    </motion.div>
  );
}

export function HandleClaim({
  prefix = "delulu-ui.com/",
  value: valueProp,
  defaultValue = "",
  onValueChange,
  endings = DEFAULT_ENDINGS,
  ending: endingProp,
  defaultEnding,
  onEndingChange,
  isTaken = sampleHandleIsTaken,
  debounceMs = 350,
  claimed: claimedProp,
  defaultClaimed = null,
  onClaim,
  onUnclaim,
  disabled = false,
  className,
  id,
  ...aria
}: HandleClaimProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const listId = `${uid}-endings`;
  const inputId = id ?? `${uid}-input`;

  const middleIndex = Math.floor(endings.length / 2);
  const initialEnding =
    defaultEnding && endings.includes(defaultEnding) ? defaultEnding : endings[middleIndex] ?? "";

  const [valueInner, setValueInner] = useState(() => sanitizeHandle(defaultValue));
  const value = valueProp !== undefined ? sanitizeHandle(valueProp) : valueInner;

  const [endingInner, setEndingInner] = useState(initialEnding);
  const activeEnding = endingProp !== undefined ? endingProp : endingInner;
  const selectedIndex = useMemo(() => {
    const idx = endings.indexOf(activeEnding);
    return idx >= 0 ? idx : clampIndex(middleIndex, endings.length);
  }, [endings, activeEnding, middleIndex]);

  const [claimedInner, setClaimedInner] = useState<string | null>(defaultClaimed);
  const claimedFull = claimedProp !== undefined ? claimedProp : claimedInner;
  const isClaimed = claimedFull !== null && claimedFull.length > 0;

  const [checked, setChecked] = useState<{ value: string; taken: boolean } | null>(null);
  const [checkingValue, setCheckingValue] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [caretIndex, setCaretIndex] = useState(value.length);
  const [dragVisualIndex, setDragVisualIndex] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const claimRef = useRef<HTMLButtonElement>(null);
  const claimedAtRef = useRef<number>(0);
  const handledPointerUpRef = useRef(false);
  const focusOnUnclaimRef = useRef(false);

  const [claimedBase, claimedSuffix] = useMemo(() => {
    if (!claimedFull) return ["", ""] as const;
    if (value && claimedFull.startsWith(value)) {
      return [value, claimedFull.slice(value.length)] as const;
    }
    const matched = endings.find((e) => claimedFull.endsWith(e));
    if (matched) return [claimedFull.slice(0, -matched.length), matched] as const;
    return [claimedFull, ""] as const;
  }, [claimedFull, endings, value]);

  const canCheck = value.length >= 2 && !isClaimed && !disabled;

  let status: HandleClaimStatus = "typing";
  if (isClaimed) {
    status = "claimed";
  } else if (canCheck) {
    if (checked?.value === value) {
      status = checked.taken ? "taken" : "available";
    } else if (checkingValue === value) {
      status = "checking";
    }
  }

  const isTakenState = status === "taken";
  const offersClaim = status === "available" && !disabled;
  const [cameBack, setCameBack] = useState(false);
  if (isClaimed && !cameBack) setCameBack(true);

  const setValue = useCallback(
    (next: string) => {
      const clean = sanitizeHandle(next);
      if (valueProp === undefined) setValueInner(clean);
      onValueChange?.(clean);
      setCaretIndex(clean.length);
    },
    [valueProp, onValueChange],
  );

  const setEndingIndex = useCallback(
    (idx: number) => {
      const clamped = clampIndex(idx, endings.length);
      const next = endings[clamped];
      if (!next) return;
      if (endingProp === undefined) setEndingInner(next);
      if (next !== activeEnding) onEndingChange?.(next);
    },
    [endings, endingProp, activeEnding, onEndingChange],
  );

  const requestSeq = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const runLookup = useCallback(
    (target: string): Promise<boolean> => {
      const seq = ++requestSeq.current;
      setCheckingValue(target);
      return Promise.resolve(isTaken(target)).then(
        (taken) => {
          if (!alive.current || seq !== requestSeq.current) return taken;
          setCheckingValue((curr) => (curr === target ? null : curr));
          setChecked({ value: target, taken });
          return taken;
        },
        () => {
          if (!alive.current || seq !== requestSeq.current) return false;
          setCheckingValue((curr) => (curr === target ? null : curr));
          setChecked({ value: target, taken: false });
          return false;
        },
      );
    },
    [isTaken],
  );

  useEffect(() => {
    if (!canCheck || checked?.value === value) return;
    const timer = window.setTimeout(() => {
      void runLookup(value);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [canCheck, value, checked, debounceMs, runLookup]);

  const claimHandle = useCallback(
    (full: string) => {
      if (disabled || !full) return;
      claimedAtRef.current = Date.now();
      if (claimedProp === undefined) setClaimedInner(full);
      onClaim?.(full);
    },
    [disabled, claimedProp, onClaim],
  );

  const unclaimHandle = useCallback(
    (focusInput: boolean) => {
      if (disabled) return;
      focusOnUnclaimRef.current = focusInput;
      if (claimedProp === undefined) setClaimedInner(null);
      onUnclaim?.();
    },
    [disabled, claimedProp, onUnclaim],
  );

  useLayoutEffect(() => {
    if (!isClaimed && focusOnUnclaimRef.current) {
      focusOnUnclaimRef.current = false;
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [isClaimed]);

  const measureRef = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  const itemH = ITEM_H * scale;
  const itemHValue = useMotionValue(itemH);
  useLayoutEffect(() => {
    itemHValue.set(itemH);
  }, [itemH, itemHValue]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const meter = measureRef.current;
    if (!root || !meter) return;
    const widthOf = (name: string) =>
      Array.from(meter.querySelectorAll<HTMLElement>(`[data-measure="${name}"]`)).map((el) => el.offsetWidth);
    const measure = () => {
      const [prefixW = 0] = widthOf("prefix");
      const [valueW = 0] = widthOf("value");
      const endingW = Math.max(0, ...widthOf("ending"));
      const [claimedW = 0] = widthOf("claimed");
      const natural = Math.max(
        prefixW + valueW + Math.max(endingW, CHECK_GAP + CHECK_SIZE),
        isClaimed ? CAPSULE_EXTRA_W + claimedW : 0,
      );
      const next = fitScale(root.clientWidth, natural);
      setScale((curr) => (curr === next ? curr : next));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(root);
    void document.fonts?.ready.then(measure);
    return () => observer?.disconnect();
  }, [prefix, value, endings, isClaimed, claimedFull]);

  const u = (n: number) => n * scale;
  const typeStyle = {
    fontSize: u(36),
    lineHeight: `${u(44)}px`,
    letterSpacing: "-0.0333em",
  };

  const wheelY = useMotionValue(-selectedIndex * itemH);
  const wheelAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientY: number;
    startWheelY: number;
    preDragIndex: number;
    moved: boolean;
    samples: Array<{ y: number; t: number }>;
  } | null>(null);
  const wheelAccumRef = useRef(0);

  const snapWheelTo = useCallback(
    (index: number, velocity = 0) => {
      const clamped = clampIndex(index, endings.length);
      const targetY = -clamped * itemH;
      setDragVisualIndex(null);
      setEndingIndex(clamped);
      wheelAnimRef.current?.stop();
      if (reduced) {
        wheelY.set(targetY);
        return;
      }
      wheelAnimRef.current = animate(wheelY, targetY, {
        type: "spring",
        stiffness: 460,
        damping: 28,
        mass: 0.9,
        velocity,
      });
    },
    [endings.length, itemH, reduced, setEndingIndex, wheelY],
  );

  useLayoutEffect(() => {
    if (!isTakenState) {
      wheelAnimRef.current?.stop();
      const resetIdx = clampIndex(
        endingProp !== undefined ? selectedIndex : endings.indexOf(initialEnding),
        endings.length,
      );
      wheelY.set(-resetIdx * itemH);
      return;
    }
    if (!dragRef.current?.active) {
      wheelAnimRef.current?.stop();
      const targetY = -selectedIndex * itemH;
      if (reduced) {
        wheelY.set(targetY);
      } else {
        wheelAnimRef.current = animate(wheelY, targetY, {
          type: "spring",
          stiffness: 460,
          damping: 28,
          mass: 0.9,
        });
      }
    }
  }, [isTakenState, selectedIndex, endingProp, endings, initialEnding, itemH, reduced, wheelY]);

  useEffect(() => {
    return () => wheelAnimRef.current?.stop();
  }, []);

  useEffect(() => {
    const el = wheelRef.current;
    if (!el || !isTakenState || disabled) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;
      event.preventDefault();
      wheelAccumRef.current += event.deltaY;
      if (Math.abs(wheelAccumRef.current) < WHEEL_STEP_THRESHOLD) return;
      const step = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      const next = clampIndex(selectedIndex + step, endings.length);
      if (next !== selectedIndex) snapWheelTo(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isTakenState, disabled, selectedIndex, endings.length, snapWheelTo]);

  function onWheelPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) return;
    handledPointerUpRef.current = false;
    wheelAnimRef.current?.stop();
    try {
      if (event.isTrusted) event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
    }
    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startClientY: event.clientY,
      startWheelY: wheelY.get(),
      preDragIndex: selectedIndex,
      moved: false,
      samples: [{ y: event.clientY, t: performance.now() }],
    };
  }

  function onWheelPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== event.pointerId) return;
    const dy = event.clientY - drag.startClientY;
    if (Math.abs(dy) > 4) drag.moved = true;
    const minY = -(endings.length - 1) * itemH;
    let nextY = drag.startWheelY + dy;
    if (nextY > 0) nextY *= 0.28;
    else if (nextY < minY) nextY = minY + (nextY - minY) * 0.28;
    wheelY.set(nextY);
    const nearest = clampIndex(Math.round(-nextY / itemH), endings.length);
    if (nearest !== dragVisualIndex) setDragVisualIndex(nearest);
    const now = performance.now();
    drag.samples.push({ y: event.clientY, t: now });
    if (drag.samples.length > 5) drag.samples.shift();
  }

  function finishWheelDrag(event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    handledPointerUpRef.current = true;
    window.setTimeout(() => {
      handledPointerUpRef.current = false;
    }, 0);
    try {
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
    }
    if (cancelled) {
      snapWheelTo(drag.preDragIndex);
      return;
    }
    if (!drag.moved) {
      setDragVisualIndex(null);
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-ending-index]");
      let clickedIdx = target ? Number(target.dataset.endingIndex) : NaN;
      if (Number.isNaN(clickedIdx)) {
        const rect = event.currentTarget.getBoundingClientRect();
        const relRow = Math.floor((event.clientY - rect.top) / itemH);
        clickedIdx = clampIndex(selectedIndex + (relRow - 1), endings.length);
      }
      if (clickedIdx === selectedIndex) {
        const chosen = endings[selectedIndex];
        if (chosen) claimHandle(`${value}${chosen}`);
      } else {
        snapWheelTo(clickedIdx);
      }
      return;
    }
    let velocity = 0;
    if (drag.samples.length >= 2) {
      const first = drag.samples[0];
      const last = drag.samples[drag.samples.length - 1];
      const dt = (last.t - first.t) / 1000;
      if (dt > 0.005) velocity = (last.y - first.y) / dt;
    }
    const projected = wheelY.get() + velocity * 0.09;
    const targetIdx = clampIndex(Math.round(-projected / itemH), endings.length);
    snapWheelTo(targetIdx, velocity);
  }

  function handleSelectOrClaim(idx: number) {
    const clamped = clampIndex(idx, endings.length);
    if (clamped === selectedIndex) {
      const chosen = endings[clamped];
      if (chosen) claimHandle(`${value}${chosen}`);
    } else {
      snapWheelTo(clamped);
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    setCameBack(false);
    const next = sanitizeHandle(event.target.value);
    const pos = event.target.selectionStart ?? next.length;
    requestSeq.current += 1;
    setCheckingValue(null);
    if (checked?.value !== next) setChecked(null);
    if (valueProp === undefined) setValueInner(next);
    onValueChange?.(next);
    setCaretIndex(Math.min(pos, next.length));
  }

  function syncCaret() {
    const el = inputRef.current;
    if (!el) return;
    setCaretIndex(el.selectionStart ?? value.length);
  }

  async function submitFromInput() {
    if (!value || disabled) return;
    if (status === "taken") {
      const chosen = endings[selectedIndex];
      if (chosen) claimHandle(`${value}${chosen}`);
      return;
    }
    if (status === "available") {
      claimHandle(value);
      return;
    }
    if (canCheck) {
      const taken = await runLookup(value);
      if (!taken) claimHandle(value);
    }
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    if (isTakenState && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      snapWheelTo(selectedIndex + delta);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      void submitFromInput();
      return;
    }
    if (event.key === "Escape") {
      if (dragRef.current?.active) {
        dragRef.current.active = false;
        snapWheelTo(dragRef.current.preDragIndex);
      } else if (value) {
        event.preventDefault();
        requestSeq.current += 1;
        setCheckingValue(null);
        setChecked(null);
        setValue("");
      }
    }
  }

  function onWheelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    switch (event.key) {
      case "ArrowUp":
        event.preventDefault();
        snapWheelTo(selectedIndex - 1);
        break;
      case "ArrowDown":
        event.preventDefault();
        snapWheelTo(selectedIndex + 1);
        break;
      case "Home":
        event.preventDefault();
        snapWheelTo(0);
        break;
      case "End":
        event.preventDefault();
        snapWheelTo(endings.length - 1);
        break;
      case "Enter":
      case " ": {
        event.preventDefault();
        const chosen = endings[selectedIndex];
        if (chosen) claimHandle(`${value}${chosen}`);
        break;
      }
      case "Escape":
        event.preventDefault();
        if (dragRef.current?.active) {
          const pre = dragRef.current.preDragIndex;
          dragRef.current = null;
          snapWheelTo(pre);
        } else {
          inputRef.current?.focus({ preventScroll: true });
        }
        break;
    }
  }

  const visualIndex = dragVisualIndex ?? selectedIndex;
  const activeVisualEnding = endings[visualIndex] ?? endings[selectedIndex] ?? "";
  const caretText = value.slice(0, Math.min(caretIndex, value.length));
  const showCaret = !isClaimed && !isTakenState && !disabled;
  const checkDelay = cameBack ? T_TRAVEL : 0;
  const hitLeft = Math.max(-u(CHECK_GAP), u(CHECK_SIZE) / 2 - CHECK_HIT / 2);
  const hitTop = u(CHECK_SIZE) / 2 - CHECK_HIT / 2;

  const liveAnnouncement =
    status === "claimed"
      ? `${claimedFull} claimed`
      : status === "taken"
        ? `${value} is taken. ${activeVisualEnding} selected.`
        : status === "available"
          ? `${value} is available`
          : status === "checking"
            ? `Checking ${value}`
            : "";

  return (
    <LayoutGroup id={uid}>
      <div
        ref={rootRef}
        data-status={status}
        onClick={(event) => {
          if (!isClaimed && !disabled && event.isTrusted) {
            const target = event.target as HTMLElement;
            if (!target.closest("[data-wheel]")) {
              inputRef.current?.focus({ preventScroll: true });
            }
          }
        }}
        className={cn(
          "relative flex min-h-[192px] w-full min-w-0 items-center pb-[14px] font-sans",
          isClaimed ? "justify-center" : "justify-start",
          disabled && "opacity-60",
          className,
        )}
      >
        <span className="sr-only" aria-live="polite">
          {liveAnnouncement}
        </span>

        <span
          ref={measureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 h-0 w-0 overflow-hidden whitespace-pre font-sans font-semibold"
          style={{ fontSize: 36, letterSpacing: "-0.0333em" }}
        >
          <span data-measure="prefix" data-text={prefix} className={RULER_TEXT} />
          <span data-measure="value" data-text={value} className={RULER_TEXT} />
          {endings.map((item) => (
            <span key={item} data-measure="ending" data-text={item} className={RULER_TEXT} />
          ))}
          {isClaimed && <span data-measure="claimed" data-text={claimedFull ?? ""} className={RULER_TEXT} />}
        </span>

        <div className="relative flex min-w-0 items-center">
          <AnimatePresence mode="popLayout">
            {!isClaimed && (
              <motion.span
                key="prefix"
                aria-hidden="true"
                initial={reduced ? { opacity: 0 } : { opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
                exit={
                  reduced
                    ? { opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }
                    : { opacity: 0, x: -18, transition: { duration: T_EXIT, ease: EASE_EXIT } }
                }
                className="shrink-0 select-none font-semibold text-dl-ink-faint whitespace-nowrap"
                style={typeStyle}
              >
                {prefix}
              </motion.span>
            )}
          </AnimatePresence>

          {isClaimed ? (
            <motion.button
              ref={claimRef}
              type="button"
              disabled={disabled}
              aria-label={`Claimed ${claimedFull}`}
              onClick={(event) => {
                if (Date.now() - claimedAtRef.current < CLAIM_UNCLAIM_GUARD_MS) return;
                unclaimHandle(event.isTrusted);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" || event.key === "Backspace") {
                  event.preventDefault();
                  unclaimHandle(true);
                }
              }}
              whileTap={reduced ? undefined : { scale: 0.98, transition: { duration: T_PRESS, ease: EASE_PRESS } }}
              style={{ height: u(72), gap: u(14), borderRadius: u(36), paddingLeft: u(28), paddingRight: u(20) }}
              className="dl-focus-ring relative flex cursor-pointer items-center outline-none"
            >
              <motion.span
                aria-hidden="true"
                layoutId={reduced ? undefined : `capsule-${uid}`}
                initial={reduced ? { opacity: 0 } : undefined}
                animate={{ opacity: 1 }}
                transition={
                  reduced ? { duration: T_EXIT, ease: EASE_EXIT } : { duration: T_TRAVEL, ease: EASE_TRAVEL }
                }
                style={{ borderRadius: u(36) }}
                className="absolute inset-0 bg-dl-inverse"
              />
              <span
                style={typeStyle}
                className="relative z-10 flex items-center font-semibold text-dl-ink-inverse whitespace-nowrap"
              >
                <motion.span
                  layout={reduced ? false : "position"}
                  layoutId={reduced ? undefined : `base-${uid}`}
                  transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
                  className="inline-block"
                >
                  {claimedBase}
                </motion.span>
                {claimedSuffix && (
                  <motion.span
                    layout={reduced ? false : "position"}
                    layoutId={reduced ? undefined : `suffix-${uid}`}
                    transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
                    className="inline-block"
                  >
                    {claimedSuffix}
                  </motion.span>
                )}
              </span>
              <motion.span
                aria-hidden="true"
                initial={{ opacity: 0, scale: reduced ? 1 : 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={
                  reduced
                    ? { duration: T_EXIT, ease: EASE_EXIT }
                    : { type: "spring", stiffness: 460, damping: 24, delay: 0.14 }
                }
                style={{ width: u(32), height: u(32) }}
                className="relative z-10 flex shrink-0 items-center justify-center rounded-full bg-dl-success text-white"
              >
                <svg width={u(18)} height={u(18)} viewBox="0 0 18 18" fill="none">
                  <motion.path
                    d="M3 9L6.75 12.75L15 4.5"
                    stroke="currentColor"
                    strokeWidth="2.0625"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: reduced ? 1 : 0 }}
                    animate={{ pathLength: 1 }}
                    transition={reduced ? { duration: 0 } : { duration: T_MICRO, ease: easeMicro, delay: 0.18 }}
                  />
                </svg>
              </motion.span>
            </motion.button>
          ) : (
            <div className="relative flex items-center" style={{ height: u(44) }}>
              <motion.div
                layout={reduced ? false : "position"}
                layoutId={reduced ? undefined : `base-${uid}`}
                transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }}
                style={{ height: u(44) }}
                className="relative inline-flex items-center"
              >
                <span
                  aria-hidden="true"
                  style={{ ...typeStyle, minWidth: u(3) }}
                  className="invisible inline-block whitespace-pre font-semibold"
                >
                  {value || "\u200b"}
                </span>
                <input
                  ref={inputRef}
                  id={inputId}
                  type="text"
                  size={1}
                  value={value}
                  disabled={disabled}
                  onChange={onInputChange}
                  onFocus={() => {
                    setFocused(true);
                    syncCaret();
                  }}
                  onBlur={() => setFocused(false)}
                  onSelect={syncCaret}
                  onClick={syncCaret}
                  onKeyUp={syncCaret}
                  onKeyDown={onInputKeyDown}
                  aria-label={aria["aria-label"] ?? "Handle"}
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  style={{ ...typeStyle, height: u(44) }}
                  className="absolute inset-0 w-full min-w-0 bg-transparent p-0 font-semibold text-dl-ink-primary caret-transparent outline-none"
                />
                {showCaret && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 flex items-center"
                  >
                    <span className="invisible whitespace-pre font-semibold" style={typeStyle}>
                      {caretText}
                    </span>
                    <span
                      style={{ height: u(36), width: u(2.5) }}
                      className={cn(
                        "shrink-0 rounded-[2px] bg-dl-inverse transition-opacity duration-dl-press",
                        focused || value.length > 0 ? "opacity-100" : "opacity-55",
                      )}
                    />
                  </span>
                )}
              </motion.div>

              <AnimatePresence>
                {status === "checking" && (
                  <motion.div
                    key="checking-sweep"
                    data-checking=""
                    aria-hidden="true"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
                    exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
                    style={{ top: u(44) + 2, height: u(2.5) }}
                    className="pointer-events-none absolute right-0 left-0 overflow-hidden rounded-full"
                  >
                    {reduced ? (
                      <div className="h-full w-full bg-dl-ink-primary/40" />
                    ) : (
                      <motion.div
                        initial={{ x: "-100%" }}
                        animate={{ x: "200%" }}
                        transition={{
                          repeat: Infinity,
                          duration: 0.9,
                          ease: EASE_TRAVEL,
                        }}
                        className="h-full w-2/3 rounded-full bg-gradient-to-r from-transparent via-dl-ink-primary/80 to-transparent"
                      />
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <AnimatePresence mode="popLayout">
            {isTakenState && !isClaimed && (
              <motion.div
                key="wheel-wrap"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER },
                }}
                exit={
                  reduced
                    ? { opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }
                    : { opacity: 0, scale: 0.94, transition: { duration: T_EXIT, ease: EASE_EXIT } }
                }
                style={{ height: u(44) }}
                className="relative -ml-[1px]"
              >
                <div
                  ref={wheelRef}
                  data-wheel=""
                  role="listbox"
                  tabIndex={disabled ? -1 : 0}
                  id={listId}
                  aria-label="Available endings"
                  aria-activedescendant={`${uid}-ending-${selectedIndex}`}
                  onKeyDown={onWheelKeyDown}
                  onPointerDown={onWheelPointerDown}
                  onPointerMove={onWheelPointerMove}
                  onPointerUp={(e) => finishWheelDrag(e, false)}
                  onPointerCancel={(e) => finishWheelDrag(e, true)}
                  className="dl-focus-ring relative touch-none select-none rounded-[12px] outline-none"
                  style={{ height: itemH * WHEEL_ROWS, top: -itemH }}
                >
                  <motion.div
                    aria-hidden="true"
                    layout
                    layoutId={reduced || isClaimed ? undefined : `capsule-${uid}`}
                    transition={{ duration: T_PRESS, ease: EASE_PRESS }}
                    className="pointer-events-none absolute left-[-3px] flex items-center rounded-[12px] bg-dl-canvas pl-[3px] pr-[8px]"
                    style={{
                      top: itemH,
                      height: itemH,
                      boxShadow:
                        "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.1), 0 6px 9px 0 rgb(0 0 0 / 0.12)",
                    }}
                  >
                    <span className="invisible whitespace-nowrap font-semibold" style={typeStyle}>
                      {activeVisualEnding}
                    </span>
                  </motion.div>

                  <div className="relative z-10 overflow-hidden" style={{ height: itemH * WHEEL_ROWS }}>
                    <motion.div style={{ y: wheelY, paddingTop: itemH }}>
                      {endings.map((item, idx) => (
                        <WheelItem
                          key={item}
                          ending={item}
                          index={idx}
                          selectedIndex={selectedIndex}
                          wheelY={wheelY}
                          itemH={itemHValue}
                          scale={scale}
                          reduced={reduced}
                          isClaimed={isClaimed}
                          uid={uid}
                          optionId={`${uid}-ending-${idx}`}
                          shouldIgnoreClick={() => {
                            if (handledPointerUpRef.current) {
                              handledPointerUpRef.current = false;
                              return true;
                            }
                            return false;
                          }}
                          onSelectOrClaim={handleSelectOrClaim}
                        />
                      ))}
                    </motion.div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {isTakenState && !isClaimed && (
              <motion.p
                key="taken-msg"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER },
                }}
                exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
                style={{ top: itemH * 2 + 10 }}
                className="pointer-events-none absolute left-0 text-[15px] font-normal leading-normal text-dl-ink-muted whitespace-nowrap"
              >
                {value} is taken
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <div data-check="" className="pointer-events-none absolute inset-y-0 left-0 flex items-center pb-[14px]">
          <span className="block font-semibold whitespace-nowrap" style={{ ...typeStyle, height: u(44) }}>
            <span aria-hidden="true" data-text={prefix} className={cn("invisible inline-block", RULER_TEXT)} />
            <span aria-hidden="true" data-text={value} className={cn("invisible inline-block", RULER_TEXT)} />
            <span
              className="relative inline-block align-middle"
              style={{ width: u(CHECK_SIZE), height: u(CHECK_SIZE), marginLeft: u(CHECK_GAP) }}
            >
              <motion.button
                type="button"
                aria-label={`Claim ${value}`}
                aria-hidden={!offersClaim}
                inert={!offersClaim}
                onClick={(event) => {
                  event.stopPropagation();
                  void submitFromInput();
                }}
                initial={false}
                animate={{ opacity: offersClaim ? 1 : 0 }}
                transition={
                  offersClaim
                    ? { duration: reduced ? T_EXIT : T_PRESS, delay: checkDelay }
                    : { duration: isClaimed ? T_PRESS : T_EXIT, ease: EASE_EXIT }
                }
                style={{ left: hitLeft, top: hitTop }}
                className={cn(
                  "dl-focus-ring group absolute block size-11 rounded-full outline-none",
                  "text-dl-ink-faint transition-colors duration-dl-press hover:text-dl-ink-primary focus-visible:text-dl-ink-primary",
                  offersClaim ? "pointer-events-auto cursor-pointer" : "pointer-events-none",
                )}
              >
                <svg
                  aria-hidden="true"
                  width={u(CHECK_SIZE)}
                  height={u(CHECK_SIZE)}
                  viewBox="0 0 22 22"
                  fill="none"
                  style={{ left: -hitLeft, top: -hitTop }}
                  className="absolute transition-[scale] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:group-active:scale-[0.92]"
                >
                  <motion.path
                    d="M3.5 11.5L8.75 16.75L18.5 6"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={false}
                    animate={{ pathLength: offersClaim || reduced ? 1 : 0 }}
                    transition={
                      offersClaim
                        ? { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER, delay: checkDelay }
                        : { duration: 0, delay: isClaimed ? T_PRESS : T_EXIT }
                    }
                  />
                </svg>
              </motion.button>
            </span>
          </span>
        </div>
      </div>
    </LayoutGroup>
  );
}
