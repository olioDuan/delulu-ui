"use client";

import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls, type AnimationPlaybackControlsWithThen } from "motion/react";
import {
  useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode,
  type RefObject,
} from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_PRESS, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TakeBackItem {
  id: string;
  label: string;
  /** What sits at the right end of a row that cannot be deleted (an avatar, a switch). */
  trailing?: ReactNode;
  /** Gives the row a trash button, and the row can be taken back after it falls. */
  removable?: boolean;
}

export interface TakeBackProps {
  items: TakeBackItem[];
  /** Fires once the Undo window has closed and the empty place has folded away. */
  onRemove?: (id: string) => void;
  /** How long Undo stays when nobody points at it or focuses it. */
  undoMs?: number;
}

type Phase = "rest" | "loose" | "fallen" | "gone";

const LOOSE_DEG = 3;
const FALL_DEG = 11;
const FALL_PX = 84;
const FALL_S = T_TRAVEL + T_PRESS;
const RISE_PX = 56;
const RISE_DEG = 7;
const RISE_S = T_MICRO + T_PRESS;

const wobble = (from: number, p: number) => from * Math.exp(-4.2 * p) * Math.cos(p * Math.PI * 1.75) * (1 - p);

function TrashGlyph({ size }: { size: 16 | 17 }) {
  return (
    <span aria-hidden className="block shrink-0 bg-current [mask-image:url(/take-back/trash.svg)] [mask-size:100%_100%]"
      style={{ width: size, height: size }} />
  );
}

function Row({ item, first, listMounted, reduced, undoMs, onRemove, announce }: {
  item: TakeBackItem;
  first: boolean;
  listMounted: RefObject<boolean>;
  reduced: boolean;
  undoMs: number;
  onRemove?: (id: string) => void;
  announce: (text: string) => void;
}) {
  const [appear] = useState(() => listMounted.current);
  const [phase, setPhase] = useState<Phase>("rest");
  const [undo, setUndo] = useState(false);
  const [open, setOpen] = useState(!appear);
  const rotate = useMotionValue(0);
  const y = useMotionValue(0);
  const opacity = useMotionValue(appear ? 0 : 1);
  const grow = useMotionValue(0);
  const running = useRef<AnimationPlaybackControls[]>([]);
  const undoRun = useRef<AnimationPlaybackControlsWithThen | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const removal = useRef<number | undefined>(undefined);
  const pressing = useRef(false);
  const byHand = useRef(false);
  const swallowClick = useRef(false);
  const hovered = useRef(false);
  const trash = useRef<HTMLButtonElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const focusUndo = useRef(false);
  const focusTrash = useRef(false);

  const clip = useTransform(grow, g => g >= .98 ? "none" : `inset(0 ${50 * (1 - Math.max(0, g))}px round 24px)`);
  const scale = useTransform(grow, g => .6 + .4 * Math.max(0, g));
  const content = useTransform(grow, [.5, 1], [0, 1]);

  function halt() {
    for (const playback of running.current) playback.stop();
    running.current = [];
    rotate.stop(); y.stop(); opacity.stop();
  }

  function haltUndo() {
    undoRun.current?.stop();
    grow.stop();
  }

  function loosen() {
    halt();
    setPhase("loose");
    if (reduced) return;
    running.current = [
      animate(rotate, LOOSE_DEG, { duration: T_MICRO, ease: easeMicro }),
      animate(y, 1, { duration: T_MICRO, ease: easeMicro }),
    ];
  }

  function settle() {
    pressing.current = false;
    halt();
    setPhase("rest");
    running.current = [
      animate(rotate, 0, { duration: T_MICRO, ease: easeMicro }),
      animate(y, 0, { duration: T_MICRO, ease: easeMicro }),
      animate(opacity, 1, { duration: T_ENTER, ease: EASE_ENTER }),
    ];
  }

  function fall() {
    pressing.current = false;
    halt();
    const angle = rotate.get();
    const drop = y.get();
    setPhase("fallen");
    setUndo(true);
    announce(`${item.label} deleted`);
    running.current = reduced
      ? [animate(opacity, 0, { duration: T_EXIT, ease: EASE_EXIT })]
      : [
        animate(rotate, Math.max(angle, LOOSE_DEG) + FALL_DEG, { duration: FALL_S, ease: EASE_EXIT }),
        animate(y, drop + FALL_PX, { duration: FALL_S, ease: EASE_EXIT }),
        animate(opacity, [opacity.get(), opacity.get(), 0], { duration: FALL_S * .9, times: [0, .3, 1], ease: "easeIn" }),
      ];
    haltUndo();
    undoRun.current = reduced
      ? animate(grow, 1, { duration: T_ENTER, delay: T_EXIT * .5, ease: EASE_ENTER })
      : animate(grow, 1, { duration: T_MICRO, delay: FALL_S * .32, ease: easeMicro });
  }

  function restore() {
    window.clearTimeout(timer.current);
    halt();
    haltUndo();
    focusTrash.current = undoButton.current === document.activeElement;
    setPhase("rest");
    announce(`${item.label} restored`);
    const shrink = undoRun.current = animate(grow, 0, { duration: T_EXIT, ease: EASE_EXIT });
    shrink.then(() => { if (undoRun.current === shrink) setUndo(false); });
    if (reduced) {
      rotate.set(0); y.set(0);
      running.current = [animate(opacity, 1, { duration: T_ENTER, ease: EASE_ENTER })];
      return;
    }
    if (opacity.get() < .05) { y.set(RISE_PX); rotate.set(RISE_DEG); }
    const from = rotate.get();
    running.current = [
      animate(y, 0, { duration: T_MICRO, ease: easeMicro }),
      animate(0, 1, { duration: RISE_S, ease: "linear", onUpdate: p => rotate.set(wobble(from, p)) }),
      animate(opacity, 1, { duration: T_ENTER, ease: EASE_ENTER }),
    ];
  }

  function expire() {
    haltUndo();
    const shrink = undoRun.current = animate(grow, 0, { duration: T_EXIT, ease: EASE_EXIT });
    shrink.then(() => {
      if (undoRun.current !== shrink) return;
      setUndo(false);
      setPhase("gone");
      setOpen(false);
      removal.current = window.setTimeout(() => onRemove?.(item.id), reduced ? 0 : T_TRAVEL * 1000);
    });
  }

  function arm() {
    window.clearTimeout(timer.current);
    const focused = undoButton.current?.matches(":focus-visible");
    if (phase === "fallen" && !hovered.current && !focused) timer.current = window.setTimeout(expire, undoMs);
  }

  useEffect(() => {
    if (phase !== "rest" || !focusTrash.current) return;
    focusTrash.current = false;
    trash.current?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => {
    if (phase !== "fallen") return;
    if (focusUndo.current) {
      focusUndo.current = false;
      undoButton.current?.focus({ preventScroll: true });
    }
    arm();
    return () => window.clearTimeout(timer.current);
  }, [phase]);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    window.clearTimeout(removal.current);
    for (const playback of running.current) playback.stop();
    undoRun.current?.stop();
  }, []);

  useLayoutEffect(() => {
    if (!appear) return;
    const frame = requestAnimationFrame(() => {
      setOpen(true);
      running.current = [animate(opacity, 1, { duration: T_ENTER, delay: reduced ? 0 : T_PRESS, ease: EASE_ENTER })];
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (phase !== "loose") return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !pressing.current || !byHand.current) return;
      event.preventDefault();
      swallowClick.current = true;
      settle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || phase === "fallen") return;
    swallowClick.current = byHand.current = event.isTrusted;
    pressing.current = true;
    if (event.isTrusted) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
    }
    loosen();
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    if (!pressing.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right &&
      event.clientY >= box.top && event.clientY <= box.bottom;
    if (inside) fall();
    else settle();
  }

  function onPointerCancel() {
    if (pressing.current) settle();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    swallowClick.current = false;
    if ((event.key === " " || event.key === "Enter") && !event.repeat && phase === "rest") {
      pressing.current = byHand.current = true;
      loosen();
    }
  }

  function onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === " " && !pressing.current && phase === "loose") settle();
  }

  function onTrashClick(event: MouseEvent<HTMLButtonElement>) {
    if (swallowClick.current) { swallowClick.current = false; return; }
    if (phase === "fallen") return;
    if (event.isTrusted && event.currentTarget === document.activeElement) focusUndo.current = true;
    fall();
  }

  const fallen = phase === "fallen";
  const loose = phase === "loose" || fallen;

  return (
    <div className="grid motion-safe:transition-[grid-template-rows] motion-safe:duration-dl-travel motion-safe:ease-dl-travel"
      style={{ gridTemplateRows: open ? "1fr" : "0fr" }}>
      <div className={open && phase !== "gone" ? "min-h-0" : "min-h-0 overflow-hidden"}>
        <div className={`relative ${first ? "" : "pt-1"}`}>
          <motion.div inert={fallen || phase === "gone" || undefined}
            className={`flex h-14 items-center justify-between ${fallen ? "pointer-events-none" : ""}`}
            style={reduced ? { opacity } : { rotate, y, opacity, transformOrigin: "0% 50%" }}>
            <span className={`text-[18px] font-medium whitespace-nowrap transition-colors duration-dl-press ease-dl-press ${loose ? "text-dl-ink-faint" : "text-dl-ink-primary"}`}>
              {item.label}
            </span>
            {item.removable ? (
              <button ref={trash} type="button" aria-label={`Delete ${item.label}`}
                onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
                onLostPointerCapture={() => { if (pressing.current) settle(); }}
                onKeyDown={onKeyDown} onKeyUp={onKeyUp} onClick={onTrashClick}
                className={`dl-focus-ring grid size-[38px] shrink-0 cursor-pointer touch-none place-items-center rounded-full transition-[background-color,color,box-shadow] duration-dl-press ease-dl-press select-none ${loose
                  ? "bg-dl-danger text-white shadow-[0_0_0_1px_transparent]"
                  : "bg-dl-canvas text-dl-ink-primary shadow-[0_8px_11px_#00000014,inset_0_0_0_1px_rgb(9_9_11/0.05)]"}`}>
                <TrashGlyph size={17} />
              </button>
            ) : item.trailing}
          </motion.div>
          {undo && (
            <motion.button ref={undoButton} type="button" aria-label={`Undo delete ${item.label}`}
              onClick={() => { if (fallen) restore(); }}
              onPointerEnter={event => { if (event.isTrusted) { hovered.current = true; arm(); } }}
              onPointerLeave={event => { if (event.isTrusted) { hovered.current = false; arm(); } }}
              onFocus={arm} onBlur={() => requestAnimationFrame(arm)}
              className={`dl-focus-ring-offset absolute left-1/2 z-10 -ml-[74px] flex h-12 w-[148px] cursor-pointer items-center justify-center gap-[9px] rounded-full bg-dl-inverse text-[16px] font-semibold text-dl-ink-inverse select-none ${first ? "top-3" : "top-4"} ${fallen ? "" : "pointer-events-none"}`}
              style={reduced ? { opacity: grow } : { clipPath: clip, scale }}
              whileTap={reduced ? undefined : { scale: .97, transition: { duration: T_PRESS, ease: EASE_PRESS } }}>
              <motion.span className="flex items-center gap-[9px]" style={{ opacity: reduced ? 1 : content }}>
                <span className="text-dl-ink-faint"><TrashGlyph size={16} /></span>
                Undo
              </motion.span>
            </motion.button>
          )}
        </div>
      </div>
    </div>
  );
}

export function TakeBack({ items, onRemove, undoMs = 4000 }: TakeBackProps) {
  const reduced = useReducedMotion();
  const [message, setMessage] = useState("");
  const listMounted = useRef(false);
  useEffect(() => { listMounted.current = true; }, []);
  return (
    <div role="list" className="w-[320px]">
      <span className="sr-only" aria-live="polite">{message}</span>
      {items.map((item, index) => (
        <div key={item.id} role="listitem">
          <Row item={item} first={index === 0} listMounted={listMounted} reduced={reduced}
            undoMs={undoMs} onRemove={onRemove} announce={setMessage} />
        </div>
      ))}
    </div>
  );
}
