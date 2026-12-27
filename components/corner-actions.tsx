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
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { CheckIcon, CopyIcon, MailIcon, PlayIcon, TrashIcon } from "./corner-actions/marks";

export interface CornerActionItem {
  id: string;
  /** Accessible name. It is never drawn. */
  label: string;
  icon: ReactNode;
}

export const DEFAULT_ACTIONS: readonly CornerActionItem[] = [
  { id: "run", label: "Run now", icon: <PlayIcon /> },
  { id: "duplicate", label: "Duplicate", icon: <CopyIcon /> },
  { id: "delete", label: "Delete", icon: <TrashIcon /> },
];

export interface CornerActionsProps {
  title?: string;
  description?: string;
  /** The icon at the top left of the card, drawn straight on the card with no badge behind it. */
  leading?: ReactNode;
  /** Exactly three actions: the three dots turn into them, last one first. */
  actions?: readonly CornerActionItem[];
  /**
   * Called with the action id. `run` and `duplicate` fire at once; `delete` fires only after
   * the second press, once the capsule has asked "Confirm delete".
   */
  onAction?: (id: string) => void;
  /** Controlled open state. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The card has been deleted: it is shrunk and faded out. Controlled when given. */
  removed?: boolean;
  /** Uncontrolled: confirming the delete removes the card by itself and it stays removed. */
  defaultRemoved?: boolean;
  /** Milliseconds the capsule waits after the pointer leaves it (and its 8px margin) before it folds back. */
  closeDelay?: number;
  className?: string;
  "aria-label"?: string;
}

const CARD_W = 300;
const CARD_H = 140;
const BOX_W = 140;
const BOX_H = 44;
const CONFIRM_W = 168;
const BOX_MAX = 184;
const BOX_RIGHT = 20;
const BOX_TOP = 14;
const CELL_W = 44;
const CELL_H = 36;
const CELL_PAD = 4;
const DOT = 32;
const DOT_LEFT = BOX_W - DOT;
const DOT_TOP = (BOX_H - DOT) / 2;
const REST_CX = DOT_LEFT + DOT / 2;
const REST_CY = BOX_H / 2;
const DOT_GAP = 5;
const COUNT = 3;
const ZONE = 8;
const MAIL = 22;
const MAIL_LEFT = 23;
const MAIL_TOP = BOX_TOP + (BOX_H - MAIL) / 2;
const TITLE_TOP = 68;
const TRASH_CX = BOX_W - CONFIRM_W + 16 + 8.5;
const CONFIRM_TEXT_RIGHT = 18;
const GHOST_X = 8;
const GHOST_Y = 12;

const OPEN_S = 0.6;
const CLOSE_S = 0.4;
const ARM_MS = 560;
const CONFIRM_GUARD_MS = 320;
const SHAPE_END = 0.78;
const CHECK_MS = 1000;
const GHOST_OUT_S = 0.34;
const GHOST_HOLD_MS = 620;
const GHOST_BACK_S = 0.3;
const SLIDE = { type: "spring", stiffness: 520, damping: 40, mass: 1 } as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const win = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const cellLeft = (i: number) => CELL_PAD + CELL_W * i;
const cellCx = (i: number) => cellLeft(i) + CELL_W / 2;
const order = (i: number) => COUNT - 1 - i;

function keyboardFocusIn(root: HTMLElement | null) {
  const el = document.activeElement;
  if (!root || !el || !root.contains(el)) return false;
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

export function CornerActions({
  title = "Send the invoice",
  description = "Every Friday at 9",
  leading = <MailIcon size={MAIL} />,
  actions = DEFAULT_ACTIONS,
  onAction,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  removed: removedProp,
  defaultRemoved = false,
  closeDelay = 200,
  className,
  "aria-label": ariaLabel = "Scheduled task",
}: CornerActionsProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const items = actions.slice(0, COUNT);
  const deleteIndex = items.findIndex(item => item.id === "delete");

  const [innerOpen, setInnerOpen] = useState(defaultOpen);
  const open = openProp ?? innerOpen;
  const openRef = useRef(open);
  const [innerRemoved, setInnerRemoved] = useState(defaultRemoved);
  const removed = removedProp ?? innerRemoved;
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  const [checked, setChecked] = useState<readonly string[]>([]);
  const [mailKey, setMailKey] = useState(0);
  useEffect(() => {
    reducedRef.current = reduced;
    openRef.current = open;
    confirmingRef.current = confirming;
  });
  const [armed, setArmed] = useState(false);
  const [pointerIdx, setPointerIdx] = useState<number | null>(null);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const closeTimer = useRef<number | null>(null);
  const focusAfterOpen = useRef(false);
  const focusTrigger = useRef(false);
  const confirmAt = useRef(0);
  const mouseOn = useRef(false);
  const pressAt = useRef(Number.NEGATIVE_INFINITY);
  const checkTimers = useRef<Record<string, number>>({});
  const mailAt = useRef(0);
  const ghostTimer = useRef<number | null>(null);

  const p = useMotionValue(defaultOpen || openProp ? 1 : 0);
  const pAnim = useRef<AnimationPlaybackControls | null>(null);
  const cf = useMotionValue(0);
  const cfAnim = useRef<AnimationPlaybackControls | null>(null);
  const ghost = useMotionValue(0);
  const ghostAnim = useRef<AnimationPlaybackControls | null>(null);
  const cardScale = useMotionValue(defaultRemoved || removedProp ? 0.9 : 1);
  const cardOpacity = useMotionValue(defaultRemoved || removedProp ? 0 : 1);
  const cardAnim = useRef<AnimationPlaybackControls[]>([]);
  const hx = useMotionValue(CELL_PAD);
  const hv = useMotionValue(0);
  const press = useMotionValue(0);
  const hAnim = useRef<{ x?: AnimationPlaybackControls; v?: AnimationPlaybackControls; press?: AnimationPlaybackControls }>({});

  const setOpen = useCallback(
    (next: boolean) => {
      if (next === openRef.current) return;
      openRef.current = next;
      if (openProp === undefined) setInnerOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange, openProp],
  );

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const cancelConfirm = useCallback(() => {
    if (!confirmingRef.current) return;
    confirmingRef.current = false;
    setConfirming(false);
  }, []);

  const scheduleClose = useCallback(
    (delay: number) => {
      cancelClose();
      closeTimer.current = window.setTimeout(() => {
        closeTimer.current = null;
        if (keyboardFocusIn(rootRef.current)) return;
        if (confirmingRef.current) {
          cancelConfirm();
          closeTimer.current = window.setTimeout(() => {
            closeTimer.current = null;
            if (!keyboardFocusIn(rootRef.current)) setOpen(false);
          }, 450);
          return;
        }
        setOpen(false);
      }, delay);
    },
    [cancelClose, cancelConfirm, setOpen],
  );

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      if (ghostTimer.current !== null) window.clearTimeout(ghostTimer.current);
      for (const timer of Object.values(checkTimers.current)) window.clearTimeout(timer);
      pAnim.current?.stop();
      cfAnim.current?.stop();
      ghostAnim.current?.stop();
      for (const a of cardAnim.current) a.stop();
      hAnim.current.x?.stop();
      hAnim.current.v?.stop();
      hAnim.current.press?.stop();
    },
    [],
  );

  useEffect(() => {
    const to = open ? 1 : 0;
    pAnim.current?.stop();
    const dist = Math.abs(to - p.get());
    if (dist > 0) {
      const base = reduced ? (open ? T_ENTER : T_EXIT) : open ? OPEN_S : CLOSE_S;
      pAnim.current = animate(p, to, { duration: Math.max(0.12, base * dist), ease: "linear" });
    }
    if (!open) return;
    const timer = window.setTimeout(() => setArmed(true), reduced ? 120 : ARM_MS);
    return () => {
      window.clearTimeout(timer);
      setArmed(false);
      setPointerIdx(null);
      setFocusIdx(null);
      confirmingRef.current = false;
      setConfirming(false);
    };
  }, [open, p, reduced]);

  useEffect(() => {
    const to = confirming ? 1 : 0;
    cfAnim.current?.stop();
    const dist = Math.abs(to - cf.get());
    if (dist > 0) {
      const base = reduced ? T_ENTER : confirming ? 0.38 : 0.3;
      cfAnim.current = animate(cf, to, { duration: Math.max(0.1, base * dist), ease: "linear" });
    }
  }, [confirming, cf, reduced]);

  const setOpenRef = useRef(setOpen);
  const prevRemoved = useRef(removed);
  useEffect(() => {
    setOpenRef.current = setOpen;
  });
  useEffect(() => {
    const was = prevRemoved.current;
    prevRemoved.current = removed;
    for (const a of cardAnim.current) a.stop();
    cardAnim.current = [];
    if (removed) {
      cardAnim.current = [
        animate(cardScale, reduced ? 1 : 0.9, { duration: T_ENTER, ease: EASE_EXIT }),
        animate(cardOpacity, 0, { duration: T_ENTER, ease: EASE_EXIT }),
      ];
      return;
    }
    if (was) {
      pAnim.current?.stop();
      cfAnim.current?.stop();
      p.set(0);
      cf.set(0);
      confirmingRef.current = false;
      setConfirming(false);
      setChecked([]);
      setOpenRef.current(false);
    }
    if (cardScale.get() !== 1 || cardOpacity.get() !== 1) {
      cardAnim.current = [
        animate(cardScale, 1, { duration: 0.34, ease: easeMicro }),
        animate(cardOpacity, 1, { duration: T_ENTER, ease: "linear" }),
      ];
    }
  }, [removed, reduced, cardScale, cardOpacity, p, cf]);

  useEffect(() => {
    if (open && focusAfterOpen.current) {
      focusAfterOpen.current = false;
      cellRefs.current[0]?.focus();
    }
    if (!open && focusTrigger.current) {
      focusTrigger.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target)) setOpen(false);
      else if (!boxRef.current?.contains(target)) cancelConfirm();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, setOpen, cancelConfirm]);

  useEffect(() => {
    if (!open) {
      mouseOn.current = false;
      return;
    }
    const onMove = (event: PointerEvent) => {
      if (!event.isTrusted || event.pointerType === "touch") return;
      if (boxRef.current?.contains(event.target as Node)) {
        mouseOn.current = true;
        cancelClose();
      } else if (mouseOn.current) {
        mouseOn.current = false;
        scheduleClose(closeDelay);
      }
    };
    document.addEventListener("pointermove", onMove);
    return () => document.removeEventListener("pointermove", onMove);
  }, [open, cancelClose, scheduleClose, closeDelay]);

  useEffect(() => {
    if (!confirming) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      cancelConfirm();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirming, cancelConfirm]);

  const target = pointerIdx ?? focusIdx;
  useEffect(() => {
    const a = hAnim.current;
    if (target === null || !open || confirming) {
      a.v?.stop();
      a.v = animate(hv, 0, { duration: T_EXIT, ease: EASE_EXIT });
      return;
    }
    const x = cellLeft(target);
    if (hv.get() < 0.05 || reduced) {
      a.x?.stop();
      hx.set(x);
      a.v?.stop();
      a.v = reduced
        ? animate(hv, 1, { duration: T_ENTER, ease: "linear" })
        : animate(hv, 1, { duration: 0.34, ease: easeMicro });
    } else {
      a.x?.stop();
      a.x = animate(hx, x, SLIDE);
      a.v?.stop();
      a.v = animate(hv, 1, { duration: T_PRESS, ease: EASE_PRESS });
    }
  }, [target, open, confirming, reduced, hx, hv]);

  const pulse = useCallback(() => {
    if (reducedRef.current) return;
    hAnim.current.press?.stop();
    hAnim.current.press = animate(press, [press.get(), 1, 0], { duration: 0.28, times: [0, 0.35, 1], ease: "easeOut" });
  }, [press]);

  const showCheck = useCallback((id: string) => {
    setChecked(list => (list.includes(id) ? list : [...list, id]));
    window.clearTimeout(checkTimers.current[id]);
    checkTimers.current[id] = window.setTimeout(() => {
      setChecked(list => list.filter(x => x !== id));
    }, CHECK_MS);
  }, []);

  const slideCopy = useCallback(() => {
    if (ghostTimer.current !== null) window.clearTimeout(ghostTimer.current);
    ghostAnim.current?.stop();
    ghostAnim.current = animate(ghost, 1, { duration: reducedRef.current ? T_ENTER : GHOST_OUT_S, ease: EASE_ENTER });
    ghostTimer.current = window.setTimeout(() => {
      ghostTimer.current = null;
      ghostAnim.current?.stop();
      ghostAnim.current = animate(ghost, 0, { duration: reducedRef.current ? T_EXIT : GHOST_BACK_S, ease: [0.45, 0, 0.1, 1] });
    }, GHOST_HOLD_MS + GHOST_OUT_S * 1000);
  }, [ghost]);

  const activate = useCallback(
    (index: number, event?: { detail?: number }) => {
      if (!openRef.current) return;
      const real = (event?.detail ?? 0) > 0;
      if (!armed && real) return;
      const item = items[index];
      if (!item) return;
      pulse();
      if (item.id === "delete") {
        if (!confirmingRef.current) {
          confirmingRef.current = true;
          confirmAt.current = performance.now();
          setConfirming(true);
          setAnnounce("Confirm delete");
          return;
        }
        if (real && performance.now() - confirmAt.current < CONFIRM_GUARD_MS) return;
        setAnnounce(item.label);
        onAction?.(item.id);
        if (removedProp === undefined) setInnerRemoved(true);
        return;
      }
      setAnnounce(item.label);
      onAction?.(item.id);
      if (item.id === "run") {
        showCheck(item.id);
        const now = performance.now();
        if (now - mailAt.current > 450) {
          mailAt.current = now;
          setMailKey(k => k + 1);
        }
      } else if (item.id === "duplicate") {
        showCheck(item.id);
        slideCopy();
      }
    },
    [armed, items, onAction, pulse, removedProp, showCheck, slideCopy],
  );

  const openFromKeyboard = useCallback(() => {
    focusAfterOpen.current = true;
    if (openRef.current) {
      focusAfterOpen.current = false;
      cellRefs.current[0]?.focus();
    } else setOpen(true);
  }, [setOpen]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      openFromKeyboard();
    }
  };

  const onToolbarKeyDown = (event: ReactKeyboardEvent) => {
    const at = cellRefs.current.findIndex(el => el === document.activeElement);
    const go = (i: number) => {
      event.preventDefault();
      cancelConfirm();
      cellRefs.current[(i + items.length) % items.length]?.focus();
    };
    if (event.key === "ArrowRight") go(at + 1);
    else if (event.key === "ArrowLeft") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (confirmingRef.current) {
        cancelConfirm();
        return;
      }
      focusTrigger.current = true;
      setOpen(false);
    }
  };

  const touch = (event: ReactPointerEvent) => event.pointerType === "touch";
  const capsuleEnter = (event: ReactPointerEvent) => {
    if (touch(event)) return;
    if (event.isTrusted) mouseOn.current = true;
    cancelClose();
  };
  const capsuleLeave = (event: ReactPointerEvent) => {
    if (!touch(event) && openRef.current) scheduleClose(closeDelay);
  };

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={ariaLabel}
      data-state={open ? "open" : "closed"}
      data-armed={armed ? "" : undefined}
      data-confirming={confirming ? "" : undefined}
      data-removed={removed ? "" : undefined}
      onPointerDownCapture={() => {
        pressAt.current = performance.now();
      }}
      onBlur={event => {
        const next = event.relatedTarget as Node | null;
        if (performance.now() - pressAt.current < 150) return;
        if (openRef.current && next && !rootRef.current?.contains(next)) {
          cancelClose();
          setOpen(false);
        }
      }}
      className={cn("relative shrink-0 font-sans select-none", className)}
      style={{ width: CARD_W, height: CARD_H }}
    >
      <ConfirmStage
        scale={cardScale}
        opacity={cardOpacity}
        removed={removed}
      >
        <CopySlot ghost={ghost} reducedRef={reducedRef} />
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-[26px] bg-dl-canvas"
          style={{ boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.05), 0 8px 22px rgb(0 0 0 / 0.08)" }}
        />
        <div className="pointer-events-none absolute" style={{ left: MAIL_LEFT, top: MAIL_TOP, width: MAIL, height: MAIL }}>
          <AnimatePresence initial={false}>
            <motion.span
              key={mailKey}
              data-leading=""
              className="absolute inset-0 flex items-center justify-center text-dl-ink-primary"
              initial={reduced ? { opacity: 0 } : { x: -16, y: 16, opacity: 0 }}
              animate={{ x: 0, y: 0, opacity: 1, transition: { duration: reduced ? T_ENTER : 0.38, ease: reduced ? "linear" : easeMicro } }}
              exit={
                reduced
                  ? { opacity: 0, transition: { duration: T_EXIT, ease: "linear" } }
                  : { x: 20, y: -20, opacity: 0, transition: { duration: T_EXIT + 0.1, ease: EASE_EXIT } }
              }
            >
              {leading}
            </motion.span>
          </AnimatePresence>
        </div>
        <div className="absolute left-6 flex flex-col whitespace-nowrap" style={{ top: TITLE_TOP }}>
          <p className="m-0 text-[19px] leading-[26px] font-semibold tracking-[-0.3px] text-dl-ink-primary">{title}</p>
          <p className="m-0 text-[15px] leading-[22px] text-dl-ink-muted">{description}</p>
        </div>

        <div
          ref={boxRef}
          className="pointer-events-none absolute"
          style={{ right: BOX_RIGHT, top: BOX_TOP, width: BOX_MAX, height: BOX_H }}
        >
          <Corner
            p={p}
            cf={cf}
            hx={hx}
            hv={hv}
            press={press}
            reducedRef={reducedRef}
            reduced={reduced}
            items={items}
            checked={checked}
            deleteIndex={deleteIndex}
            confirming={confirming}
          />

          <div
            aria-hidden="true"
            data-corner-zone=""
            onPointerEnter={capsuleEnter}
            onPointerLeave={capsuleLeave}
            className="absolute"
            style={{
              left: (confirming ? 0 : BOX_MAX - BOX_W) - ZONE,
              right: -ZONE,
              top: -ZONE,
              bottom: -ZONE,
              pointerEvents: open ? "auto" : "none",
            }}
          />

          <div className="absolute top-0 right-0" style={{ width: BOX_W, height: BOX_H }}>
            <button
              ref={triggerRef}
              type="button"
              aria-label="Actions"
              aria-haspopup="true"
              aria-expanded={open}
              tabIndex={open ? -1 : 0}
              onPointerEnter={event => {
                if (touch(event)) return;
                if (event.isTrusted) mouseOn.current = true;
                cancelClose();
                setOpen(true);
              }}
              onClick={event => {
                if (event.detail === 0) openFromKeyboard();
                else setOpen(!openRef.current);
              }}
              onKeyDown={onTriggerKeyDown}
              className="group absolute cursor-pointer outline-none"
              style={{ left: DOT_LEFT - 8, top: DOT_TOP - 8, width: DOT + 16, height: DOT + 24, pointerEvents: open || removed ? "none" : "auto" }}
            >
              <span
                aria-hidden="true"
                className="absolute rounded-full outline-dl-ink-primary group-focus-visible:outline-2 group-focus-visible:outline-offset-2"
                style={{ left: 8, top: 8, width: DOT, height: DOT }}
              />
            </button>

            <div
              role="toolbar"
              aria-label="Actions"
              aria-orientation="horizontal"
              inert={!open}
              onKeyDown={onToolbarKeyDown}
              onPointerEnter={capsuleEnter}
              onPointerLeave={event => {
                setPointerIdx(null);
                capsuleLeave(event);
              }}
              className="absolute inset-0"
              style={{ pointerEvents: open && armed ? "auto" : "none" }}
            >
              {items.map((item, i) => {
                const asking = confirming && i === deleteIndex;
                return (
                  <button
                    key={item.id}
                    ref={el => {
                      cellRefs.current[i] = el;
                    }}
                    type="button"
                    aria-label={asking ? "Confirm delete" : item.label}
                    data-action={item.id}
                    onClick={event => activate(i, event)}
                    onPointerEnter={event => {
                      if (!touch(event)) setPointerIdx(i);
                    }}
                    onPointerDown={event => {
                      if (event.isTrusted && !reducedRef.current) {
                        hAnim.current.press?.stop();
                        hAnim.current.press = animate(press, 1, { duration: T_PRESS, ease: EASE_PRESS });
                      }
                    }}
                    onPointerUp={() => {
                      hAnim.current.press?.stop();
                      hAnim.current.press = animate(press, 0, { duration: T_EXIT, ease: EASE_EXIT });
                    }}
                    onFocus={event => {
                      let visible = true;
                      try {
                        visible = event.currentTarget.matches(":focus-visible");
                      } catch {
                      }
                      if (visible) setFocusIdx(i);
                    }}
                    onBlur={() => setFocusIdx(null)}
                    className={cn(
                      "absolute cursor-pointer rounded-full",
                      asking
                        ? "outline-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-4 focus-visible:outline-white"
                        : "outline-none",
                    )}
                    style={
                      asking
                        ? { left: BOX_W - CONFIRM_W, top: 0, width: CONFIRM_W, height: BOX_H }
                        : { left: cellLeft(i), top: CELL_PAD, width: CELL_W, height: CELL_H }
                    }
                  >
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ConfirmStage>

      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}

function ConfirmStage({
  scale,
  opacity,
  removed,
  children,
}: {
  scale: MotionValue<number>;
  opacity: MotionValue<number>;
  removed: boolean;
  children: ReactNode;
}) {
  return (
    <motion.div
      data-card-stage=""
      inert={removed}
      aria-hidden={removed || undefined}
      className="absolute inset-0"
      style={{ scale, opacity, pointerEvents: removed ? "none" : undefined }}
    >
      {children}
    </motion.div>
  );
}

function CopySlot({ ghost, reducedRef }: { ghost: MotionValue<number>; reducedRef: { current: boolean } }) {
  const x = useTransform(ghost, g => (reducedRef.current ? GHOST_X : GHOST_X * g));
  const y = useTransform(ghost, g => (reducedRef.current ? GHOST_Y : GHOST_Y * g));
  const opacity = useTransform(ghost, g => (reducedRef.current ? g : 1));
  return (
    <motion.div
      aria-hidden="true"
      data-card-copy=""
      className="absolute inset-0 rounded-[26px] bg-dl-canvas"
      style={{
        x,
        y,
        opacity,
        boxShadow: "inset 0 0 0 1px rgb(var(--dl-shadow-ink) / 0.05), 0 8px 22px rgb(0 0 0 / 0.08)",
      }}
    />
  );
}

function Corner({
  p,
  cf,
  hx,
  hv,
  press,
  reducedRef,
  reduced,
  items,
  checked,
  deleteIndex,
  confirming,
}: {
  p: MotionValue<number>;
  cf: MotionValue<number>;
  hx: MotionValue<number>;
  hv: MotionValue<number>;
  press: MotionValue<number>;
  reducedRef: { current: boolean };
  reduced: boolean;
  items: readonly CornerActionItem[];
  checked: readonly string[];
  deleteIndex: number;
  confirming: boolean;
}) {
  const shape = useTransform(p, v => travelEase(win(v, 0, SHAPE_END)));
  const cfe = useTransform(cf, travelEase);
  const clipPath = useTransform([shape, cfe], ([s, c]: number[]) => {
    const width = lerp(DOT, lerp(BOX_W, CONFIRM_W, c), s);
    const left = BOX_MAX - width;
    const vert = lerp((BOX_H - DOT) / 2, 0, s);
    return `inset(${vert.toFixed(2)}px 0px ${vert.toFixed(2)}px ${left.toFixed(2)}px round ${lerp(DOT / 2, BOX_H / 2, s).toFixed(2)}px)`;
  });
  const inverseOpacity = useTransform(p, v => win(v, 0, 0.55));
  const dangerOpacity = useTransform(cf, c => (reducedRef.current ? win(c, 0.2, 0.8) : c));
  const shadowOpacity = useTransform(shape, s => 0.9 * s);
  const textOpacity = useTransform(cf, c => win(c, 0.5, 1));
  const textX = useTransform(cfe, c => (reducedRef.current ? 0 : 10 * (1 - c)));

  const scale = useTransform([hv, press], ([v, d]: number[]) => (reducedRef.current ? 1 : v * (1 - 0.08 * d)));
  const darkClip = useTransform([hx, hv, press], ([x, v, d]: number[]) => {
    const k = reducedRef.current ? (v > 0.5 ? 1 : 0) : v * (1 - 0.08 * d);
    const w = CELL_W * k;
    const h = CELL_H * k;
    const left = x + (CELL_W - w) / 2;
    const top = CELL_PAD + (CELL_H - h) / 2;
    return `inset(${top.toFixed(2)}px ${(BOX_W - left - w).toFixed(2)}px ${(BOX_H - top - h).toFixed(2)}px ${left.toFixed(2)}px round ${(h / 2).toFixed(2)}px)`;
  });

  return (
    <>
      <div aria-hidden="true" className="absolute inset-0" style={{ filter: "drop-shadow(0 10px 11px rgb(0 0 0 / 0.2))" }}>
        <motion.div className="absolute inset-0 bg-black" style={{ clipPath, opacity: shadowOpacity }} />
      </div>
      <motion.div aria-hidden="true" data-corner-shape="" className="absolute inset-0 overflow-hidden" style={{ clipPath }}>
        <div className="absolute inset-0 bg-dl-subtle" />
        <motion.div className="absolute inset-0 bg-dl-inverse" style={{ opacity: inverseOpacity }} />
        <motion.div data-corner-danger="" className="absolute inset-0 bg-dl-danger" style={{ opacity: dangerOpacity }} />
        <div className="absolute top-0 right-0" style={{ width: BOX_W, height: BOX_H }}>
          <motion.div
            data-corner-pill=""
            className="absolute rounded-full bg-dl-canvas"
            style={{ left: 0, top: CELL_PAD, width: CELL_W, height: CELL_H, x: hx, scale, opacity: hv }}
          />
          <GlyphRow p={p} cf={cf} cfe={cfe} reducedRef={reducedRef} reduced={reduced} items={items} checked={checked} deleteIndex={deleteIndex} confirming={confirming} className="text-dl-ink-inverse" />
          <motion.div className="absolute inset-0" style={{ clipPath: darkClip }}>
            <GlyphRow p={p} cf={cf} cfe={cfe} reducedRef={reducedRef} reduced={reduced} items={items} checked={checked} deleteIndex={deleteIndex} confirming={false} className="text-dl-ink-primary" />
          </motion.div>
          {items.map((_, i) => (
            <RestDot key={i} index={i} p={p} reducedRef={reducedRef} />
          ))}
          {deleteIndex >= 0 && (
            <motion.span
              data-corner-confirm=""
              className="absolute flex items-center text-[14px] leading-5 font-semibold tracking-[-0.1px] whitespace-nowrap text-white"
              style={{ right: CONFIRM_TEXT_RIGHT, top: 0, height: BOX_H, opacity: textOpacity, x: textX }}
            >
              Confirm delete
            </motion.span>
          )}
        </div>
      </motion.div>
    </>
  );
}

function GlyphRow({
  p,
  cf,
  cfe,
  reducedRef,
  reduced,
  items,
  checked,
  deleteIndex,
  confirming,
  className,
}: {
  p: MotionValue<number>;
  cf: MotionValue<number>;
  cfe: MotionValue<number>;
  reducedRef: { current: boolean };
  reduced: boolean;
  items: readonly CornerActionItem[];
  checked: readonly string[];
  deleteIndex: number;
  confirming: boolean;
  className: string;
}) {
  return (
    <div className={cn("absolute inset-0", className)}>
      {items.map((item, i) => (
        <Glyph
          key={item.id}
          index={i}
          p={p}
          cf={cf}
          cfe={cfe}
          isDelete={i === deleteIndex}
          reducedRef={reducedRef}
          reduced={reduced}
          checked={checked.includes(item.id)}
          white={confirming && i === deleteIndex}
        >
          {item.icon}
        </Glyph>
      ))}
    </div>
  );
}

function Glyph({
  index,
  p,
  cf,
  cfe,
  isDelete,
  reducedRef,
  reduced,
  checked,
  white,
  children,
}: {
  index: number;
  p: MotionValue<number>;
  cf: MotionValue<number>;
  cfe: MotionValue<number>;
  isDelete: boolean;
  reducedRef: { current: boolean };
  reduced: boolean;
  checked: boolean;
  white: boolean;
  children: ReactNode;
}) {
  const start = 0.24 + 0.12 * order(index);
  const reveal = useTransform(p, v => win(v, start, start + 0.3));
  const scale = useTransform(reveal, w => (reducedRef.current ? 1 : 0.5 + 0.5 * easeMicro(w)));
  const opacity = useTransform([reveal, cf], ([r, c]: number[]) => {
    if (!isDelete) return r * (1 - win(c, 0, 0.4));
    return reducedRef.current ? r * Math.abs(2 * c - 1) : r;
  });
  const x = useTransform(cfe, c => {
    if (!isDelete) return 0;
    const shift = TRASH_CX - cellCx(index);
    return reducedRef.current ? (c > 0.5 ? shift : 0) : shift * c;
  });
  const swap = (on: boolean) => ({
    opacity: on ? 1 : 0,
    transform: reduced ? "none" : `scale(${on ? 1 : 0.5})`,
    transition: reduced
      ? "opacity 120ms linear"
      : on
        ? "opacity 120ms linear, transform 300ms var(--dl-motion-micro-ease)"
        : "opacity 120ms linear, transform 200ms var(--dl-motion-exit-ease)",
  });
  return (
    <motion.span
      data-glyph={index}
      className={cn("absolute grid place-items-center transition-colors duration-200", white && "text-white")}
      style={{ left: cellLeft(index), top: CELL_PAD, width: CELL_W, height: CELL_H, opacity, scale, x }}
    >
      <span className="col-start-1 row-start-1 flex items-center justify-center" style={swap(!checked)}>
        {children}
      </span>
      <span data-glyph-check={checked ? "" : undefined} className="col-start-1 row-start-1 flex items-center justify-center" style={swap(checked)}>
        <CheckIcon shown={checked} />
      </span>
    </motion.span>
  );
}

function RestDot({ index, p, reducedRef }: { index: number; p: MotionValue<number>; reducedRef: { current: boolean } }) {
  const r = order(index);
  const from = REST_CX + (index - 1) * DOT_GAP;
  const x = useTransform(p, v => (reducedRef.current ? 0 : (cellCx(index) - from) * travelEase(win(v, 0.02 + 0.1 * r, 0.5 + 0.1 * r))));
  const opacity = useTransform(p, v => 1 - win(v, 0.02 + 0.1 * r, 0.3 + 0.1 * r));
  return (
    <motion.span
      data-rest-dot={index}
      className="absolute block rounded-full bg-dl-ink-secondary"
      style={{ left: from - 1.75, top: REST_CY - 1.75, width: 3.5, height: 3.5, x, opacity }}
    />
  );
}
