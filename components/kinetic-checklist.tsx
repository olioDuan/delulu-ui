"use client";

import { Check, ChevronDown } from "lucide-react";
import { AnimatePresence, Reorder, motion, useDragControls } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface KineticChecklistProps {
  title: string;
  items?: ChecklistItem[];
  defaultItems?: ChecklistItem[];
  onItemsChange?: (items: ChecklistItem[]) => void;
  /** Hide finished rows behind a `N done` row. */
  folded?: boolean;
  defaultFolded?: boolean;
  onFoldedChange?: (folded: boolean) => void;
  /** Force the lifted look on one row, to stage a drag without a pointer. A real drag lifts its own row. */
  lifted?: string | null;
  className?: string;
}

const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const ENTER = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function Roll({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [seen, setSeen] = useState(value);
  const [dir, setDir] = useState(1);
  if (seen !== value) {
    setDir(value > seen ? 1 : -1);
    setSeen(value);
  }
  return (
    <span className="relative inline-flex h-4 overflow-hidden align-bottom tabular-nums">
      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.span
          key={value}
          custom={dir}
          variants={{
            enter: (d: number) => ({ y: reduced ? 0 : 9 * d, opacity: 0 }),
            center: { y: 0, opacity: 1 },
            exit: (d: number) => ({ y: reduced ? 0 : -9 * d, opacity: 0 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Grip() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
      {[3, 8, 13].map(y => (
        <g key={y}>
          <circle cx="2" cy={y} r="1.25" />
          <circle cx="8" cy={y} r="1.25" />
        </g>
      ))}
    </svg>
  );
}

interface RowProps {
  item: ChecklistItem;
  hidden: boolean;
  forcedLift: boolean;
  reduced: boolean;
  onToggle: () => void;
  onMove: (delta: number) => void;
  inputRef: (el: HTMLInputElement | null) => void;
}

function Row({ item, hidden, forcedLift, reduced, onToggle, onMove, inputRef }: RowProps) {
  const controls = useDragControls();
  const [pressed, setPressed] = useState(false);
  const lifted = forcedLift || pressed;
  const dur = reduced ? "0s" : `${T_ENTER}s`;
  const stagger = (n: number) => (reduced || !item.done ? "0s" : `${n * 0.05}s`);

  useEffect(() => {
    if (!pressed) return;
    const end = () => setPressed(false);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [pressed]);

  function onGripDown(event: PointerEvent<HTMLSpanElement>) {
    setPressed(true);
    if (event.nativeEvent.isTrusted) controls.start(event, { snapToCursor: false });
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    onMove(event.key === "ArrowUp" ? -1 : 1);
  }

  return (
    <Reorder.Item
      as="li"
      value={item.id}
      dragListener={false}
      dragControls={controls}
      layout="position"
      tabIndex={-1}
      data-row={item.id}
      data-done={item.done || undefined}
      data-lifted={lifted || undefined}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      animate={{ scale: lifted && !reduced ? 1.035 : 1, rotate: lifted && !reduced ? -0.9 : 0 }}
      transition={{ duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER }}
      className={cn(
        "relative list-none rounded-[10px] transition-[box-shadow,background-color] duration-dl-enter ease-dl-enter",
        lifted && "z-10",
        lifted ? "bg-dl-canvas shadow-dl-overlay-float" : "hover:bg-[rgb(var(--dl-shadow-ink)/0.05)]",
      )}
    >
      <div
        className="grid"
        style={{
          gridTemplateRows: hidden ? "0fr" : "1fr",
          opacity: hidden ? 0 : 1,
          transition: `grid-template-rows ${reduced ? "0s" : `${T_TRAVEL}s`} ${TRAVEL} ${hidden && !reduced ? "0.38s" : "0s"}, opacity ${reduced ? "0s" : `${T_EXIT}s`} ${ENTER} ${hidden && !reduced ? "0.38s" : "0s"}`,
        }}
      >
        <div className="min-h-0 overflow-hidden rounded-[10px]">
          <div className="flex h-10 items-center gap-3 px-2.5">
            <label
              className="group/check flex min-w-0 flex-1 cursor-pointer items-center gap-3"
              onClick={event => {
                if (event.nativeEvent.isTrusted || event.target instanceof HTMLInputElement) return;
                event.preventDefault();
                onToggle();
              }}
            >
              <input
                ref={inputRef}
                type="checkbox"
                checked={item.done}
                onChange={onToggle}
                onKeyDown={onKeyDown}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                aria-label={item.label}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "relative flex size-5 shrink-0 items-center justify-center rounded-[8px]",
                  "peer-focus-visible:shadow-[0_0_0_2px_var(--dl-bg-canvas),0_0_0_3.5px_var(--dl-ink-primary)]",
                )}
                style={{
                  background: item.done ? "var(--dl-ink-primary)" : "transparent",
                  boxShadow: item.done ? undefined : "inset 0 0 0 1.5px rgb(var(--dl-shadow-ink) / 0.22)",
                  transition: `background-color ${dur} ${ENTER}, box-shadow ${dur} ${ENTER}`,
                }}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ color: "var(--dl-ink-inverse)" }}>
                  <motion.path
                    d="M2.5 6.4 5 8.9 9.6 3.4"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={false}
                    animate={{ pathLength: item.done ? 1 : 0, opacity: item.done ? 1 : 0 }}
                    transition={reduced
                      ? { duration: 0 }
                      : { duration: item.done ? T_MICRO : T_EXIT, ease: item.done ? easeMicro : EASE_EXIT, delay: item.done ? 0.05 : 0 }}
                  />
                </svg>
              </span>
              <span
                className="relative min-w-0 truncate text-[14px] leading-5"
                style={{
                  color: item.done ? "var(--dl-ink-faint)" : "var(--dl-ink-primary)",
                  transition: `color ${dur} ${ENTER} ${stagger(2)}`,
                }}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 right-0 left-0 h-px origin-left bg-current"
                  style={{
                    transform: item.done ? "scaleX(1)" : "scaleX(0)",
                    transformOrigin: item.done ? "left" : "right",
                    transition: `transform ${dur} ${TRAVEL} ${stagger(2)}`,
                  }}
                />
              </span>
            </label>
            <span
              data-grip=""
              aria-hidden="true"
              onPointerDown={onGripDown}
              className={cn(
                "flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-[8px] text-dl-ink-faint",
                "transition-colors duration-dl-press ease-dl-press hover:text-dl-ink-secondary active:cursor-grabbing",
                lifted && "cursor-grabbing text-dl-ink-secondary",
              )}
            >
              <Grip />
            </span>
          </div>
        </div>
      </div>
    </Reorder.Item>
  );
}

export function KineticChecklist({
  title,
  items: itemsProp,
  defaultItems = [],
  onItemsChange,
  folded: foldedProp,
  defaultFolded = false,
  onFoldedChange,
  lifted = null,
  className,
}: KineticChecklistProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [innerItems, setInnerItems] = useState(defaultItems);
  const items = itemsProp ?? innerItems;
  const [innerFolded, setInnerFolded] = useState(defaultFolded);
  const folded = foldedProp ?? innerFolded;
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const refocus = useRef<string | null>(null);

  const setItems = useCallback((next: ChecklistItem[]) => {
    if (itemsProp === undefined) setInnerItems(next);
    onItemsChange?.(next);
  }, [itemsProp, onItemsChange]);

  const done = items.filter(item => item.done).length;
  const total = items.length;
  const complete = total > 0 && done === total;
  const hideDone = folded && !complete;
  const showFold = done > 0 && !complete;

  function toggle(id: string) {
    setItems(items.map(item => (item.id === id ? { ...item, done: !item.done } : item)));
  }
  function move(id: string, delta: number) {
    const from = items.findIndex(item => item.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= items.length) return;
    const next = items.slice();
    next.splice(to, 0, next.splice(from, 1)[0]);
    refocus.current = id;
    setItems(next);
  }
  function onReorder(ids: string[]) {
    const byId = new Map(items.map(item => [item.id, item]));
    setItems(ids.map(id => byId.get(id)!));
  }
  function setFolded(next: boolean) {
    if (foldedProp === undefined) setInnerFolded(next);
    onFoldedChange?.(next);
  }

  useIsoLayoutEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    inputs.current.get(id)?.focus({ preventScroll: true });
  });

  const titleId = `${uid}-title`;
  const listId = `${uid}-list`;

  return (
    <section aria-labelledby={titleId} className={cn("w-[320px] max-w-full rounded-[16px] bg-dl-canvas p-2 font-sans shadow-dl-border-rest", className)}>
      <div className="flex h-10 items-center justify-between px-2.5">
        <h2 id={titleId} className="text-[14px] leading-5 font-medium text-dl-ink-primary">{title}</h2>
        <div className="relative flex h-6 items-center justify-end">
          <AnimatePresence initial={false} mode="popLayout">
            {complete ? (
              <motion.span
                key="complete"
                aria-hidden="true"
                data-complete=""
                className="flex size-5 items-center justify-center rounded-full bg-dl-success text-white"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
                animate={{ opacity: 1, scale: 1, transition: reduced ? { duration: 0 } : { duration: T_MICRO, ease: easeMicro, delay: 0.1 } }}
                exit={{ opacity: 0, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
              >
                <Check size={12} strokeWidth={3} />
              </motion.span>
            ) : (
              <motion.span
                key="count"
                aria-hidden="true"
                data-count=""
                className="flex gap-[0.3em] text-[13px] leading-4 whitespace-pre text-dl-ink-muted tabular-nums"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER } }}
                exit={{ opacity: 0, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
              >
                <Roll value={done} />
                <span>of {total}</span>
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <span role="status" className="sr-only">{`${done} of ${total} done`}</span>
      </div>

      <Reorder.Group as="ul" id={listId} axis="y" values={items.map(item => item.id)} onReorder={onReorder} className="m-0 flex list-none flex-col p-0">
        {items.map(item => (
          <Row
            key={item.id}
            item={item}
            hidden={hideDone && item.done}
            forcedLift={lifted === item.id}
            reduced={reduced}
            onToggle={() => toggle(item.id)}
            onMove={delta => move(item.id, delta)}
            inputRef={el => {
              if (el) inputs.current.set(item.id, el);
              else inputs.current.delete(item.id);
            }}
          />
        ))}
      </Reorder.Group>

      <div
        className="grid"
        style={{
          gridTemplateRows: showFold ? "1fr" : "0fr",
          opacity: showFold ? 1 : 0,
          transition: `grid-template-rows ${reduced ? "0s" : `${T_TRAVEL}s`} ${TRAVEL}, opacity ${reduced ? "0s" : `${T_ENTER}s`} ${ENTER}`,
        }}
      >
        <div className="min-h-0 overflow-hidden">
          <button
            type="button"
            tabIndex={showFold ? 0 : -1}
            aria-expanded={!folded}
            aria-controls={listId}
            onClick={() => setFolded(!folded)}
            className="dl-focus-ring flex h-10 w-full items-center gap-2 rounded-[10px] px-2.5 text-left text-[13px] leading-4 text-dl-ink-muted outline-none transition-colors duration-dl-press ease-dl-press hover:text-dl-ink-primary"
          >
            <ChevronDown
              size={14}
              strokeWidth={2}
              style={{
                transform: folded ? "none" : "rotate(180deg)",
                transition: `transform ${reduced ? "0s" : `${T_PRESS * 1.5}s`} ${ENTER}`,
              }}
            />
            <span className="tabular-nums">{done} done</span>
          </button>
        </div>
      </div>
    </section>
  );
}
