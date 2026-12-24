"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type Face = { id: string; name: string; initials: string; color: string };
export type FaceStackProps = {
  people: readonly Face[];
  value?: readonly string[];
  defaultValue?: readonly string[];
  onValueChange?: (ids: string[]) => void;
  /** Rows the list shows before it scrolls. */
  maxRows?: number;
};

function Glyph({ name }: { name: "plus" | "close" | "add" | "check" }) {
  return (
    <span
      className="absolute inset-0 bg-current"
      style={{ mask: `url(/face-stack/${name}.svg) center no-repeat` }}
    />
  );
}

const exit = { duration: T_EXIT, ease: EASE_EXIT };

export function FaceStack({ people, value, defaultValue = [], onValueChange, maxRows = 4 }: FaceStackProps) {
  const [local, setLocal] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [scroll, setScroll] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const reduced = useReducedMotion();
  const travel = { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL };
  const enter = { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER };
  const selected = (value ?? local).flatMap((key) => people.find((p) => p.id === key) ?? []);
  const overflow = selected.length > 4;
  const faces = overflow ? selected.slice(0, 3) : selected;
  const empty = !selected.length;
  const light = !open && !empty;
  const width = empty ? 142 : 72 + Math.min(4, selected.length) * 34;
  const height = 18 + Math.min(maxRows, people.length) * 44;

  useEffect(() => {
    if (!open) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !root.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    function outside(event: PointerEvent) {
      if (event.isTrusted && !root.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [open]);

  function toggle(person: Face) {
    setScroll(list.current?.scrollTop ?? 0);
    const ids = selected.map((p) => p.id);
    const next = ids.includes(person.id) ? ids.filter((key) => key !== person.id) : [...ids, person.id];
    if (value === undefined) setLocal(next);
    onValueChange?.(next);
  }

  return (
    <div
      ref={root}
      className="pointer-events-none relative w-60 font-sans text-dl-ink-primary tabular-nums"
      style={{ height: 68 + height }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const rows = Array.from(list.current!.querySelectorAll("button"));
          const index = rows.indexOf(e.target as HTMLButtonElement);
          const next = e.key === "ArrowDown" ? index + 1 : index <= 0 ? rows.length - 1 : index - 1;
          rows[next % rows.length]?.focus();
        }
      }}
    >
      <motion.div
        initial={false}
        animate={{ x: open ? 0 : (240 - width) / 2, y: open ? 0 : (height + 12) / 2 }}
        transition={travel}
        className="absolute z-10 h-14"
      >
        <button
          type="button"
          ref={trigger}
          aria-label="Assign"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          style={{ width }}
          className="dl-focus-ring pointer-events-auto relative block h-14 cursor-pointer rounded-full transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 drop-shadow-[0_8px_11px_#00000014]"
          >
            <motion.span
              initial={false}
              animate={{ clipPath: `inset(0px ${208 - width}px 0px 0px round 28px)` }}
              transition={travel}
              className="absolute top-0 left-0 h-14 w-52 bg-dl-canvas"
            />
          </span>
          <motion.span
            aria-hidden
            initial={false}
            animate={{ opacity: empty ? 1 : 0 }}
            transition={empty ? enter : exit}
            className="absolute top-0 left-6 flex h-full items-center text-[17px] font-medium"
          >
            Assign
          </motion.span>
          <motion.span
            aria-hidden
            initial={false}
            animate={{ x: width - 48 }}
            transition={travel}
            className="absolute top-2 left-0 size-10 rounded-full bg-dl-subtle"
          >
            <motion.span
              initial={false}
              animate={{ opacity: light ? 0 : 1 }}
              transition={exit}
              className="absolute inset-0 rounded-full bg-dl-inverse"
            />
            <motion.span
              initial={false}
              animate={{ rotate: open ? 45 : 0 }}
              transition={travel}
              className="absolute inset-0"
            >
              {(["plus", "close", "add"] as const).map((name) => (
                <motion.span
                  key={name}
                  initial={false}
                  animate={{ opacity: name === (open ? "close" : light ? "add" : "plus") ? 1 : 0 }}
                  transition={exit}
                  className={`absolute inset-0 ${name === "add" ? "text-dl-ink-primary" : "text-dl-ink-inverse"} ${name === "close" ? "-rotate-45" : ""}`}
                >
                  <Glyph name={name} />
                </motion.span>
              ))}
            </motion.span>
          </motion.span>
        </button>
        <AnimatePresence initial={false}>
          {faces.map((person, index) => (
            <motion.span
              key={"face-" + person.id}
              aria-hidden
              className="absolute top-2 left-2 grid size-10 place-items-center rounded-full text-sm font-semibold text-[#09090b] ring-[3px] ring-dl-canvas"
              style={{ background: person.color, zIndex: index + 1 }}
              initial={
                reduced || !open
                  ? { opacity: 0 }
                  : {
                      x: 3,
                      y: 71 + people.indexOf(person) * 44 - scroll,
                      scale: 0.75,
                    }
              }
              animate={{ x: index * 34, y: 0, scale: 1, opacity: 1 }}
              transition={{ ...travel, x: { ...travel, ease: EASE_ENTER }, opacity: enter }}
              exit={{ opacity: 0, y: reduced ? 0 : -12, scale: reduced ? 1 : 0.6, transition: exit }}
            >
              {person.initials}
            </motion.span>
          ))}
          {overflow && (
            <motion.span
              key="overflow"
              aria-hidden
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={exit}
              className="absolute top-2 left-[110px] z-10 grid size-10 place-items-center rounded-full bg-dl-subtle text-sm font-semibold ring-[3px] ring-dl-canvas"
            >
              <span className="flex">
                +
                {String(selected.length - 3)
                  .split("")
                  .map((digit, place, digits) => (
                    <span key={digits.length - place} className="grid overflow-hidden">
                      <AnimatePresence initial={false}>
                        <motion.span
                          key={digit}
                          className="col-start-1 row-start-1"
                          initial={{ opacity: 0, y: reduced ? 0 : "100%" }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={enter}
                          exit={{ opacity: 0, y: reduced ? 0 : "-100%", transition: exit }}
                        >
                          {digit}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  ))}
              </span>
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
      <div className="absolute inset-0 drop-shadow-[0_18px_17px_#0000002e]">
        <motion.div
          ref={list}
          id={id}
          inert={!open}
          role="group"
          aria-label="Assignees"
          initial={false}
          animate={{
            opacity: open ? 1 : 0,
            y: open || reduced ? 0 : -32,
            clipPath: `inset(0px 0px ${open || reduced ? 0 : height}px 0px round 26px)`,
          }}
          transition={open ? enter : exit}
          style={{ height, pointerEvents: open ? "auto" : "none" }}
          className="absolute top-[68px] w-full overflow-y-auto overscroll-contain rounded-[26px] bg-dl-canvas px-2 py-[9px] [scrollbar-width:none]"
        >
          {people.map((person) => {
            const checked = selected.includes(person);
            return (
              <button
                type="button"
                key={person.id}
                aria-pressed={checked}
                aria-label={person.name}
                onClick={() => toggle(person)}
                className="dl-focus-ring flex h-11 w-full cursor-pointer items-center gap-[11px] rounded-[18px] pr-[14px] pl-2 text-base font-medium transition-transform motion-reduce:transition-none duration-dl-press hover:bg-dl-subtle motion-safe:active:scale-[.97]"
              >
                <span
                  aria-hidden
                  className="grid size-[30px] shrink-0 place-items-center rounded-full text-[11px] font-semibold text-[#09090b]"
                  style={{ background: person.color }}
                >
                  {person.initials}
                </span>
                <span className="truncate">{person.name}</span>
                <span
                  aria-hidden
                  className={`relative ml-auto size-[17px] shrink-0 transition-[opacity,transform] motion-reduce:transition-none ${checked ? "opacity-100 duration-dl-enter ease-dl-micro" : "opacity-0 duration-dl-exit motion-safe:scale-75"}`}
                >
                  <Glyph name="check" />
                </span>
              </button>
            );
          })}
        </motion.div>
      </div>
      <span role="status" className="sr-only">
        {selected.map((p) => p.name).join(", ")}
      </span>
    </div>
  );
}
