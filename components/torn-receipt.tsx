"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type ReceiptItem = { id: string; name: string; cents: number; quantity: number };
export interface TornReceiptProps {
  items: readonly ReceiptItem[];
  onChange: (items: ReceiptItem[]) => void;
  coupon?: { code: string; percent: number };
  applied?: boolean;
  onAppliedChange?: (applied: boolean) => void;
}

const money = (cents: number) => (cents / 100).toFixed(2);

function Figures({ value, reduced }: { value: string; reduced: boolean }) {
  return (
    <span aria-hidden className="inline-flex overflow-hidden">
      {Array.from(value, (char, i) => (
        <span key={value.length - i} className="relative grid">
          <AnimatePresence initial={false}>
            <motion.span key={char}
              initial={{ y: reduced ? 0 : "90%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: reduced ? 0 : "-90%", opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}
              className="col-start-1 row-start-1"
            >{char}</motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

const FEED = "480ms linear(0, 0.25 14%, 0.25 28%, 0.5 42%, 0.5 56%, 0.75 70%, 0.75 84%, 1)";

function track(open: boolean, reduced: boolean) {
  return {
    gridTemplateRows: open ? "1fr" : "0fr",
    transition: reduced ? "none" : `grid-template-rows ${open ? FEED : "var(--dl-motion-exit)"}`,
  };
}

const TICKET = "\0ticket";
const LINE = "\0line";
const FIRST_MS = 500;
const BEHIND = { x: 110, y: 0, opacity: 0, rotate: 0 };
const RISE = -30;
const TOTAL_ROOM = 130;
const totalWidth = (text: string) => Array.from(text).reduce((sum, char) => sum + (char === "." ? 8.1 : char === "$" ? 20.4 : 19.2), 0);

const NOTCH = ["0%", "100%"].map((x, i) =>
  `radial-gradient(circle at ${x} 50%, transparent 4px, black 4.5px) ${i ? "right" : "left"} / 51% 100% no-repeat`).join(", ");

type Goal = "behind" | "ticket" | "row";
type Phase = Goal | "strike" | "fold";

function useCouponPhase(goal: Goal) {
  const root = useRef<HTMLElement>(null);
  const [state, setState] = useState<{ goal: Goal; phase: Phase; run: number; intro: "waiting" | "on" | "over" }>(
    () => ({ goal, phase: goal === "row" ? "row" : "behind", run: 0, intro: goal === "row" ? "over" : "waiting" }));
  if (state.goal !== goal) {
    const from = state.phase;
    const phase = goal === "row" ? "row" : from === "row" ? "strike" : from === "ticket" ? "behind" : from;
    setState({ ...state, goal, phase, intro: goal === "row" || from !== "behind" ? "over" : state.intro });
  }
  const { phase, intro } = state;
  useEffect(() => {
    let timer: number | undefined;
    if (phase === "strike" || phase === "fold") {
      timer = window.setTimeout(() => setState(s => phase === "strike" ? { ...s, phase: "fold" }
        : { ...s, phase: s.goal === "ticket" ? "ticket" : "behind", run: s.run + 1 }), T_EXIT * 1000);
      return () => window.clearTimeout(timer);
    }
    if (phase !== "behind" || goal !== "ticket") return;
    const show = (delay: number) => {
      timer = window.setTimeout(() => setState(s => ({ ...s, phase: "ticket", intro: s.intro === "waiting" ? "on" : "over" })), delay);
    };
    let observer: IntersectionObserver | undefined;
    if (intro !== "waiting") show(0);
    else if (typeof IntersectionObserver === "undefined" || !root.current) show(FIRST_MS);
    else {
      observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer?.disconnect();
        show(FIRST_MS);
      }, { threshold: 0.5 });
      observer.observe(root.current);
    }
    return () => {
      observer?.disconnect();
      window.clearTimeout(timer);
    };
  }, [phase, goal, intro]);
  return { ...state, root };
}

export function TornReceipt({ items, onChange, coupon, applied, onAppliedChange }: TornReceiptProps) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState<string>();
  const subtotal = items.reduce((sum, item) => sum + item.cents * item.quantity, 0);
  const discounted = Boolean(coupon && applied && subtotal);
  const saving = coupon ? Math.round(subtotal * coupon.percent / 100) : 0;
  const total = "$" + money(subtotal - (discounted ? saving : 0));
  const [printed, setPrinted] = useState(saving);
  if (saving && printed !== saving) setPrinted(saving);

  const { root, phase, run, intro } = useCouponPhase(!subtotal || (!discounted && !onAppliedChange) ? "behind" : discounted ? "row" : "ticket");
  const lined = phase === "row" || phase === "strike";
  const struck = phase === "strike" || phase === "fold";
  const printing = lined || struck;
  const lineOpen = active === LINE && phase === "row";
  const ticketRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const follow = useRef(false);
  useLayoutEffect(() => {
    if (!follow.current || (phase !== "row" && phase !== "ticket")) return;
    follow.current = false;
    const held = document.activeElement;
    if (held && held !== document.body && held !== root.current && held !== ticketRef.current) return;
    (phase === "row" ? removeRef : ticketRef).current?.focus({ preventScroll: true });
  }, [phase, root]);
  const point = (key: string) => ({
    onPointerEnter: (e: ReactPointerEvent) => { if (e.pointerType !== "touch") setActive(key); },
    onPointerMove: (e: ReactPointerEvent) => { if (e.pointerType === "mouse") setActive(key); },
    onPointerLeave: (e: ReactPointerEvent) => {
      if (e.pointerType !== "touch" && !e.currentTarget.querySelector(":focus-visible")) setActive(undefined);
    },
  });

  return (
    <section ref={root} tabIndex={-1} aria-label="Receipt" className="dl-focus-ring-offset relative isolate w-64 pt-[17px] pb-9 font-sans text-[15px] leading-[22px] text-dl-ink-primary tabular-nums"
      onPointerLeave={e => { if (e.pointerType !== "touch" && !e.currentTarget.querySelector(":focus-visible")) setActive(undefined); }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setActive(undefined); }}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        setActive(undefined);
        if (event.isTrusted) event.currentTarget.focus({ preventScroll: true });
      }}>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 drop-shadow-[0_12px_13px_#00000017]">
        <div className="absolute inset-0 bottom-3 rounded-t-[14px] bg-dl-canvas" />
        <div className="absolute inset-x-0 bottom-0 h-4 bg-dl-canvas" style={{ mask: "url(/torn-receipt/paper.svg) center bottom no-repeat" }} />
      </div>
      <AnimatePresence initial={false}>
        {items.map(({ id, name, cents, quantity }) => {
          const present = quantity > 0;
          const open = active === id && present;
          const change = (delta: number, target: HTMLElement) => {
            const next = Math.max(0, Math.min(99, quantity + delta));
            if (!next) {
              setActive(undefined);
              if (target.matches(":focus-visible")) target.closest("section")?.focus({ preventScroll: true });
            }
            onChange(items.map(item => item.id === id ? { ...item, quantity: next } : item));
          };
          const amount = money(cents * (quantity || 1));
          return (
            <motion.div key={id} className="grid" inert={!present}
              initial={{ gridTemplateRows: reduced ? "1fr" : "0fr" }}
              animate={{ gridTemplateRows: present ? "1fr" : "0fr" }}
              exit={{ gridTemplateRows: "0fr", transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
              transition={reduced ? { duration: 0 } : present
                ? { duration: T_TRAVEL, ease: EASE_TRAVEL }
                : { delay: T_EXIT, duration: T_EXIT, ease: EASE_EXIT }}>
              <div className="min-h-0 overflow-hidden">
                <div role="group" aria-label={name + ", " + quantity + ", $" + amount} onPointerEnter={e => { if (e.pointerType !== "touch") setActive(id); }}
                  onPointerMove={e => { if (e.pointerType === "mouse") setActive(id); }}
                  onPointerLeave={e => { if (e.pointerType !== "touch" && !e.currentTarget.querySelector(":focus-visible")) setActive(undefined); }}
                  onFocus={() => setActive(id)}
                  onClick={() => { if (present) setActive(id); }}
                  onKeyDown={e => {
                    if (["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(e.key)) {
                      e.preventDefault();
                      setActive(id);
                      change(["ArrowRight", "ArrowUp"].includes(e.key) ? 1 : -1, e.target as HTMLElement);
                    }
                  }}
                  className="relative flex h-9 cursor-pointer items-center justify-between px-[22px] pointer-coarse:h-11">
                  <span className="max-w-[84px] truncate font-medium">{name}</span>
                  <span aria-hidden className={amount.length > 5 ? "flex text-[13px] text-dl-ink-secondary" : "flex text-dl-ink-secondary"}><Figures value={amount} reduced={reduced} /></span>
                  <div className="absolute left-[106px] flex h-[30px] w-[76px] items-center justify-between">
                    <span className="absolute inset-0 rounded-full bg-dl-ink-primary transition-[clip-path,opacity] duration-dl-enter ease-dl-enter motion-reduce:transition-opacity"
                      style={{ clipPath: open || reduced ? "inset(0 round 15px)" : "inset(0 8px 0 54px round 15px)", opacity: +open }} />
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center transition-transform duration-dl-enter ease-dl-enter motion-reduce:transition-none"
                      style={{ transform: open ? "none" : "translateX(16px)", color: open ? "var(--dl-bg-canvas)" : "var(--dl-ink-faint)" }}>
                      <Figures value={String(quantity || 1)} reduced={reduced} />
                    </span>
                    {([-1, 1] as const).map(delta => {
                      const icon = delta === 1 ? "plus" : "minus";
                      return (
                        <button key={delta} type="button" aria-label={(delta === 1 ? "Increase " : "Decrease ") + name} disabled={delta === 1 && quantity >= 99}
                          onClick={e => { e.stopPropagation(); change(delta, e.currentTarget); }}
                          className="group relative grid size-[30px] cursor-pointer place-items-center rounded-full transition-opacity duration-dl-press focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-dl-canvas pointer-coarse:before:absolute pointer-coarse:before:size-11"
                          style={{ opacity: open ? 1 : 0, pointerEvents: open ? "auto" : "none" }}>
                          <span className="size-[13px] bg-dl-canvas transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:group-active:scale-95"
                            style={{ mask: "url(/torn-receipt/" + icon + ".svg) center no-repeat" }} />
                        </button>
                      );
                    })}
                  </div>
                  <span aria-hidden className="pointer-events-none absolute inset-x-[22px] h-px origin-right bg-dl-ink-primary transition-transform duration-dl-exit ease-dl-exit motion-reduce:transition-none"
                    style={{ transform: present ? "scaleX(0)" : "scaleX(1)" }} />
                </div>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
      <div className="relative">
        {coupon && (
          <>
            <div aria-hidden className="grid" data-line={phase} style={track(lined, reduced)}>
              <div className="min-h-0 overflow-hidden"><div className="h-[34px]" /></div>
            </div>
            <div role="group" aria-label={coupon.code + ", −$" + money(printed)}
              inert={phase !== "row"} {...point(LINE)} onFocus={() => setActive(LINE)} onClick={() => setActive(LINE)}
              className="absolute inset-x-0 top-0 h-[34px] cursor-pointer">
              {onAppliedChange && (
                <button ref={removeRef} type="button" aria-label={"Remove " + coupon.code}
                  onClick={e => {
                    e.stopPropagation();
                    follow.current = e.currentTarget.matches(":focus-visible");
                    setActive(undefined);
                    if (follow.current) root.current?.focus({ preventScroll: true });
                    onAppliedChange(false);
                  }}
                  className="group absolute top-0.5 left-[106px] grid size-[30px] cursor-pointer place-items-center rounded-full bg-dl-ink-primary transition-[scale,opacity] duration-dl-enter ease-dl-enter focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary motion-reduce:transition-opacity pointer-coarse:before:absolute pointer-coarse:before:size-11"
                  style={{ scale: lineOpen || reduced ? "1" : "0.7", opacity: +lineOpen, pointerEvents: lineOpen ? "auto" : "none" }}>
                  <span className="size-[13px] bg-dl-canvas transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:group-active:scale-95"
                    style={{ mask: "url(/torn-receipt/minus.svg) center no-repeat" }} />
                </button>
              )}
              <span aria-hidden className="absolute inset-y-0 right-[22px] flex items-center text-dl-ink-muted"
                style={{
                  clipPath: printing ? "inset(0)" : "inset(0 100% 0 0)",
                  opacity: +(phase !== "fold"),
                  transition: reduced ? "none" : phase === "row" ? "clip-path var(--dl-motion-travel-duration) linear 160ms" : phase === "fold" ? "opacity 100ms" : "none",
                }}>
                −<Figures value={money(printed)} reduced={reduced} />
              </span>
              <span aria-hidden className="pointer-events-none absolute inset-x-[22px] top-1/2 h-px origin-right bg-dl-ink-primary motion-reduce:transition-none"
                style={{
                  transform: struck ? "scaleX(1)" : "scaleX(0)", opacity: +(phase !== "fold"),
                  transition: struck && !reduced ? "transform var(--dl-motion-exit), opacity 100ms" : "none",
                }} />
            </div>
            <motion.button key={run} ref={ticketRef} type="button" data-ticket={phase}
              aria-label={coupon.code + ", " + coupon.percent + "% off"} inert={phase !== "ticket"}
              {...point(TICKET)} onFocus={() => setActive(undefined)}
              onClick={e => {
                follow.current = e.currentTarget.matches(":focus-visible");
                onAppliedChange?.(true);
              }}
              className="group dl-focus-ring-offset absolute top-[33px] left-[22px] h-7 min-w-[72px] cursor-pointer rounded-[7px] px-[13px] text-[13px] leading-7 font-medium whitespace-nowrap pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:inset-x-0"
              initial={lined ? false : BEHIND}
              animate={phase === "behind" ? BEHIND
                : phase === "ticket" ? { x: 0, y: 0, opacity: 1, rotate: intro === "on" && !reduced ? [0, -4, 2.5, 0] : 0 }
                  : { x: 0, y: RISE, opacity: phase === "fold" ? 0 : 1, rotate: 0 }}
              transition={{
                duration: reduced ? 0 : phase === "behind" ? T_EXIT : T_TRAVEL,
                ease: phase === "behind" ? EASE_EXIT : EASE_ENTER,
                opacity: { duration: phase === "fold" ? 0.1 : phase === "behind" || !reduced ? T_EXIT : T_ENTER },
                rotate: reduced ? { duration: 0 } : { delay: intro === "on" ? T_TRAVEL * 0.7 : 0, duration: intro === "on" ? T_MICRO : T_EXIT, ease: "easeInOut" },
              }}>
              <span data-lift={(active === TICKET && phase === "ticket") || undefined}
                className="relative block transition-[translate,rotate,scale] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:data-lift:-translate-y-0.5 motion-safe:data-lift:-rotate-2 motion-safe:group-active:translate-y-0! motion-safe:group-active:rotate-0! motion-safe:group-active:scale-[0.97]">
                <span className="absolute inset-0 -mx-[13px] rounded-[7px]"
                  style={{
                    background: "color-mix(in srgb, var(--dl-ink-primary) 9%, var(--dl-bg-canvas))", mask: NOTCH,
                    opacity: +!printing, transition: reduced ? "none" : "opacity var(--dl-motion-exit-duration) linear 90ms",
                  }} />
                <span className="relative block"
                  style={{
                    transform: printing ? "translateX(-13px)" : "none", opacity: +!printing,
                    transition: reduced ? "none" : "transform var(--dl-motion-enter), opacity var(--dl-motion-press-duration) linear",
                  }}>{coupon.percent}% off</span>
              </span>
              <span aria-hidden className="absolute inset-y-0 left-0 max-w-[84px] truncate text-[15px]"
                style={{
                  transform: printing ? "none" : "translateX(13px)", opacity: +printing,
                  transition: reduced ? "none" : "transform var(--dl-motion-enter), opacity var(--dl-motion-press-duration) linear 50ms",
                }}>{coupon.code}</span>
            </motion.button>
          </>
        )}
        <div className="flex justify-end px-[22px] pt-[27px]" onPointerEnter={() => setActive(undefined)}>
          <span aria-hidden data-total="" className="pointer-events-none relative flex h-10 origin-right items-center text-[34px] leading-10 font-semibold tracking-[-1.3px] transition-transform duration-dl-enter ease-dl-enter motion-reduce:transition-none"
            style={{ transform: coupon && totalWidth(total) > TOTAL_ROOM ? `scale(${(TOTAL_ROOM / totalWidth(total)).toFixed(3)})` : "none" }}>
            <Figures value={total} reduced={reduced} />
          </span>
          <span className="sr-only" role="status">{discounted && coupon ? coupon.code + " −" + money(saving) + ", " : ""}{total}</span>
        </div>
      </div>
    </section>
  );
}
