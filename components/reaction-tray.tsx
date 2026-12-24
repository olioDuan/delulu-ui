"use client";

import { Eye, Flame, Heart, Laugh, SmilePlus, ThumbsUp, X } from "lucide-react";
import { animate, AnimatePresence, motion, useMotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ReactionOption {
  id: string;
  /** The name that appears above the emoji, and its accessible name. */
  label: string;
  /** Drawn at the size of its box, in the text color unless it brings its own. */
  icon: ReactNode;
}

export interface ReactionCount {
  id: string;
  count: number;
  /** Whether the viewer is one of the people counted. */
  mine?: boolean;
}

const GLYPH = { className: "size-full", strokeWidth: 1.75, "aria-hidden": true } as const;

export const DEFAULT_REACTION_OPTIONS: ReactionOption[] = [
  { id: "thumbs-up", label: "Like", icon: <ThumbsUp {...GLYPH} /> },
  { id: "heart", label: "Love", icon: <Heart {...GLYPH} className="size-full fill-current text-dl-danger" /> },
  { id: "laugh", label: "Haha", icon: <Laugh {...GLYPH} /> },
  { id: "fire", label: "Fire", icon: <Flame {...GLYPH} className="size-full fill-current text-[#ea580c]" /> },
  { id: "eyes", label: "Eyes", icon: <Eye {...GLYPH} /> },
];
export const DEFAULT_MESSAGE = "The new onboarding is live. Have a look when you get a minute.";
export const DEFAULT_REACTIONS: ReactionCount[] = [
  { id: "thumbs-up", count: 4 },
  { id: "fire", count: 2 },
];

const WIDTH = 312;
const PILL = 58;
const INSET = 6;
const SMALL = 50 * 0.6;
const BIG = 50;
const LIFT = 18;
const TAG_EMOJI = 17;
const SQUASH = { scaleX: [1, 1.3, 0.94, 1], scaleY: [1, 0.6, 1.1, 1] };

function offsetIn(el: HTMLElement, root: HTMLElement) {
  let x = 0;
  let y = 0;
  for (let node: HTMLElement | null = el; node && node !== root; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y };
}

function Digits({ value, dir, quiet, reduced }: { value: number; dir: number; quiet: boolean; reduced: boolean }) {
  const chars = String(Math.max(0, value)).split("");
  type Roll = { dir: number; quiet: boolean };
  const roll = {
    enter: ({ dir: d }: Roll) => ({ opacity: 0, y: reduced ? "0%" : d * 100 + "%" }),
    center: { opacity: 1, y: "0%", transition: { duration: T_ENTER, ease: EASE_TRAVEL } },
    exit: ({ dir: d, quiet: q }: Roll) => ({
      opacity: 0, y: reduced || q ? "0%" : -d * 100 + "%",
      transition: { duration: q ? 0 : T_EXIT, ease: EASE_TRAVEL },
    }),
  };
  const custom = { dir, quiet };
  return (
    <span aria-hidden className="flex h-[17px] overflow-hidden text-[14px] leading-[17px] font-semibold tabular-nums">
      {chars.map((char, index) => (
        <span className="relative grid" key={chars.length - index}>
          <AnimatePresence initial={false} custom={custom}>
            <motion.span key={char} custom={custom} variants={roll} initial="enter" animate="center" exit="exit"
              className="col-start-1 row-start-1">
              {char}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

interface TagProps {
  ref?: Ref<HTMLButtonElement>;
  option: ReactionOption;
  count: number;
  shown: number;
  mine: boolean;
  flying: boolean;
  reduced: boolean;
  onToggle: () => void;
}

function Tag({ ref, option, count, shown, mine, flying, reduced, onToggle }: TagProps) {
  const waiting = flying && shown === 0;
  const [dir, setDir] = useState(1);
  const [quiet, setQuiet] = useState(false);
  const [last, setLast] = useState(shown);
  const [wasWaiting, setWasWaiting] = useState(waiting);
  if (shown !== last || waiting !== wasWaiting) {
    if (shown !== last) setDir(shown > last ? 1 : -1);
    setQuiet(wasWaiting && !waiting);
    setLast(shown);
    setWasWaiting(waiting);
  }
  const black = mine && !flying;
  const emoji = useRef<HTMLSpanElement>(null);
  const wasBlack = useRef(black);
  useEffect(() => {
    if (black && !wasBlack.current && !reduced && emoji.current) {
      animate(emoji.current, SQUASH, { duration: T_MICRO, ease: "easeInOut" });
    }
    wasBlack.current = black;
  }, [black, reduced]);
  const fade = (show: boolean) => ({
    initial: false as const, animate: { opacity: Number(show) },
    transition: { duration: show ? 0 : T_EXIT },
  });
  const open = "inset(0px 0px 0px 0px round 16px)";
  return (
    <motion.button ref={ref} type="button" layout="position"
      data-reaction-tag={option.id} aria-pressed={mine} aria-label={option.label + ", " + count}
      className="dl-focus-ring relative flex h-8 shrink-0 cursor-pointer items-center gap-1.5 pr-3 pl-[9px] text-dl-ink-primary"
      initial={reduced ? { opacity: 0 } : { clipPath: "inset(0px 100% 0px 0px round 16px)" }}
      animate={reduced ? { opacity: 1 } : { clipPath: open }}
      exit={{ opacity: 0, scale: reduced ? 1 : 0.55, transition: { duration: T_EXIT, ease: EASE_TRAVEL } }}
      transition={{ layout: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL }, duration: reduced ? T_ENTER : T_TRAVEL, ease: EASE_TRAVEL }}
      onClick={onToggle}>
      <span aria-hidden className="absolute inset-0 rounded-[16px] bg-dl-canvas shadow-[inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.07)]" />
      <motion.span aria-hidden initial={false} className="absolute inset-0 rounded-[16px] bg-dl-inverse"
        animate={{ opacity: Number(black) }} transition={{ duration: black ? T_PRESS : T_EXIT }} />
      <motion.span {...fade(!waiting)} data-reaction-slot={option.id} className="relative size-[17px] shrink-0">
        <span ref={emoji} aria-hidden className={cn("block size-full origin-[50%_85%] transition-colors duration-dl-press", black && "text-dl-ink-inverse")}>{option.icon}</span>
      </motion.span>
      <motion.span {...fade(!waiting)} className="relative grid">
        <motion.span initial={false} className="col-start-1 row-start-1" animate={{ opacity: Number(!black) }}
          transition={{ duration: T_PRESS }}>
          <Digits value={shown} dir={dir} quiet={quiet} reduced={reduced} />
        </motion.span>
        <motion.span initial={false} className="col-start-1 row-start-1 text-dl-ink-inverse" animate={{ opacity: Number(black) }}
          transition={{ duration: T_PRESS }}>
          <Digits value={shown} dir={dir} quiet={quiet} reduced={reduced} />
        </motion.span>
      </motion.span>
    </motion.button>
  );
}

interface Flight {
  key: number;
  id: string;
  icon: ReactNode;
  from: { x: number; y: number; size: number };
}

function Flier({ flight, root, onLand }: { flight: Flight; root: React.RefObject<HTMLDivElement | null>; onLand: (key: number) => void }) {
  const el = useRef<HTMLSpanElement>(null);
  const land = useRef(onLand);
  useEffect(() => { land.current = onLand; });
  useLayoutEffect(() => {
    const node = el.current;
    const stack = root.current;
    if (!node || !stack) return;
    const slot = Array.from(stack.querySelectorAll<HTMLElement>("[data-reaction-slot]")).find(s => s.dataset.reactionSlot === flight.id);
    if (!slot) {
      land.current(flight.key);
      return;
    }
    const at = offsetIn(slot, stack);
    const { from } = flight;
    const x1 = at.x + TAG_EMOJI / 2;
    const y1 = at.y + slot.offsetHeight / 2;
    const dx = x1 - from.x;
    const dy = y1 - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const side = dx >= 0 ? 1 : -1;
    const bulge = Math.min(34, length * 0.4);
    const cx = (from.x + x1) / 2 + side * (dy / length) * bulge;
    const cy = (from.y + y1) / 2 - side * (dx / length) * bulge - bulge * 0.35;
    const place = (t: number) => {
      const u = 1 - t;
      const x = u * u * from.x + 2 * u * t * cx + t * t * x1;
      const y = u * u * from.y + 2 * u * t * cy + t * t * y1;
      const size = from.size + (TAG_EMOJI - from.size) * t;
      node.style.transform = `translate3d(${x - BIG / 2}px, ${y - BIG / 2}px, 0) scale(${size / BIG})`;
    };
    place(0);
    node.style.opacity = "1";
    const run = animate(0, 1, {
      duration: 0.46, ease: travelEase, onUpdate: place, onComplete: () => land.current(flight.key),
    });
    return () => run.stop();
  }, [flight, root]);
  return (
    <span ref={el} aria-hidden className="pointer-events-none absolute top-0 left-0 z-30 size-[50px] opacity-0">
      <span className="block size-full p-[5px] text-dl-ink-primary">{flight.icon}</span>
    </span>
  );
}

const shadow = {
  rest: "[filter:drop-shadow(0_10px_13px_#00000014)]",
  lift: "[filter:drop-shadow(0_12px_14px_#0000001a)]",
};

function Surface({ ring, fill, transition, className }: { ring: string; fill: string; transition: object; className: string }) {
  return (
    <div aria-hidden className={"pointer-events-none absolute inset-0 " + className}>
      <motion.div initial={false} className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.07)]" animate={{ clipPath: ring }} transition={transition} />
      <motion.div initial={false} className="absolute inset-0 bg-dl-canvas" animate={{ clipPath: fill }} transition={transition} />
    </div>
  );
}

const focusVisible = (el: HTMLElement) => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
};

export interface ReactionTrayProps {
  message?: string;
  options?: ReactionOption[];
  defaultReactions?: ReactionCount[];
  onReactionsChange?: (reactions: ReactionCount[]) => void;
}

export function ReactionTray({
  message = DEFAULT_MESSAGE,
  options = DEFAULT_REACTION_OPTIONS,
  defaultReactions = DEFAULT_REACTIONS,
  onReactionsChange,
}: ReactionTrayProps) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [reactions, setReactions] = useState<ReactionCount[]>(() => defaultReactions.filter(r => r.count > 0));
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [launched, setLaunched] = useState<number | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [height, setHeight] = useState(82);
  const [notice, setNotice] = useState("");
  const [widths, setWidths] = useState<number[]>([]);
  const [shownLabel, setShownLabel] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const names = useRef<(HTMLSpanElement | null)[]>([]);
  const current = useRef(reactions);
  const focusFirst = useRef(false);
  const viaKey = useRef(false);
  const keys = useRef(0);
  const labelX = useMotionValue(0);
  const labelWas = useRef<number | null>(null);

  const n = options.length;
  const slotWidth = (WIDTH - INSET * 2) / n;
  const centerX = (i: number) => INSET + slotWidth * (i + 0.5);
  const pillTop = (height - PILL) / 2;
  const active = hovered ?? (keyboard && open ? focused : null);
  const find = (id: string) => options.find(o => o.id === id);

  function commit(next: ReactionCount[]) {
    current.current = next;
    setReactions(next);
    onReactionsChange?.(next.filter(r => r.count > 0));
  }

  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight || 82);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [message]);

  useLayoutEffect(() => {
    setWidths(options.map((o, i) => (names.current[i]?.offsetWidth || o.label.length * 7.4) + 22));
  }, [options]);

  if (active !== null && active !== shownLabel) setShownLabel(active);
  useEffect(() => {
    if (active === null) return;
    const x = centerX(active);
    if (labelWas.current === null || reduced) labelX.jump(x);
    else animate(labelX, x, { type: "spring", stiffness: 560, damping: 40, mass: 0.8 });
  }, [active, reduced]);
  useEffect(() => { labelWas.current = active; });

  useEffect(() => {
    if (!reactions.some(r => r.count <= 0)) return;
    const timer = window.setTimeout(() => commit(current.current.filter(r => r.count > 0)), reduced ? 0 : 280);
    return () => window.clearTimeout(timer);
  }, [reactions, reduced]);

  useEffect(() => {
    if (!open) return;
    if (focusFirst.current) {
      focusFirst.current = false;
      group.current?.querySelectorAll<HTMLElement>("button")[focused]?.focus({ preventScroll: true });
    }
    const away = (e: PointerEvent) => {
      if (e.isTrusted && !root.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);

  function close(restoreFocus: boolean) {
    setOpen(false);
    setHovered(null);
    setKeyboard(false);
    if (restoreFocus || group.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
  }

  function toggleTray(viaKeyboard: boolean) {
    if (open) return close(false);
    focusFirst.current = viaKeyboard;
    setKeyboard(viaKeyboard);
    setLaunched(null);
    setFocused(0);
    setOpen(true);
  }

  function join(id: string) {
    const label = find(id)?.label ?? id;
    const base = current.current;
    commit(base.some(r => r.id === id)
      ? base.map(r => (r.id === id ? { ...r, count: r.count + 1, mine: true } : r))
      : [...base, { id, count: 1, mine: true }]);
    setNotice("You reacted with " + label);
  }

  function leave(id: string) {
    const label = find(id)?.label ?? id;
    commit(current.current.map(r => (r.id === id ? { ...r, count: r.count - 1, mine: false } : r)));
    setFlights(fs => fs.filter(f => f.id !== id));
    setNotice("You took back " + label);
  }

  function pick(index: number) {
    const option = options[index];
    const mine = current.current.find(r => r.id === option.id)?.mine;
    const lifted = active === index && !reduced;
    setLaunched(index);
    close(false);
    if (mine) return leave(option.id);
    join(option.id);
    if (reduced) return;
    const flight: Flight = {
      key: ++keys.current, id: option.id, icon: option.icon,
      from: { x: centerX(index), y: height / 2 + (lifted ? -LIFT : 0), size: lifted ? BIG : SMALL },
    };
    setFlights(fs => [...fs, flight]);
  }

  function toggleTag(id: string) {
    if (current.current.find(r => r.id === id)?.mine) leave(id);
    else join(id);
  }

  function resetAll() {
    setOpen(false);
    setHovered(null);
    setKeyboard(false);
    setFlights([]);
    setLaunched(null);
    setNotice("");
    commit(defaultReactions.filter(r => r.count > 0));
  }

  function onGroupKey(e: KeyboardEvent<HTMLDivElement>) {
    const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? -n : e.key === "End" ? n : 0;
    if (!move) return;
    e.preventDefault();
    viaKey.current = true;
    setKeyboard(true);
    const next = Math.max(0, Math.min(n - 1, Math.abs(move) === n ? (move < 0 ? 0 : n - 1) : focused + move));
    setFocused(next);
    group.current?.querySelectorAll<HTMLElement>("button")[next]?.focus({ preventScroll: true });
    viaKey.current = false;
  }

  const travel = { duration: reduced ? 0 : open ? T_TRAVEL : T_TRAVEL * 0.85, ease: EASE_TRAVEL };
  const clipRest = { ring: "inset(0px 0px 0px 0px round 24px)", fill: "inset(1px 1px 1px 1px round 23px)" };
  const clipTray = {
    ring: `inset(${pillTop}px 0px ${pillTop}px 0px round 29px)`,
    fill: `inset(${pillTop + 1}px 1px ${pillTop + 1}px 1px round 28px)`,
  };
  const clip = open ? clipTray : clipRest;
  const maxWidth = Math.max(0, ...widths);
  const labelWidth = widths[shownLabel] ?? maxWidth;
  const labelShown = open && active !== null;
  const spring = { duration: reduced ? 0 : T_MICRO * 0.8, ease: easeMicro };

  return (
    <div ref={root} data-reaction-tray={open ? "open" : "closed"} onReset={resetAll}
      className="relative w-[312px] font-sans select-none"
      onKeyDown={e => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        close(true);
      }}>
      <span role="status" className="sr-only">{notice}</span>
      <div ref={row} className="relative">
        <Surface {...clip} transition={travel} className={shadow.rest} />
        <motion.div initial={false} className="absolute inset-0" animate={{ opacity: Number(open) }}
          transition={{ duration: open ? T_ENTER : T_EXIT }}>
          <Surface {...clip} transition={travel} className={shadow.lift} />
        </motion.div>
        <motion.p initial={false} className="relative px-5 py-4 text-[17px] leading-[25px] text-dl-ink-primary"
          animate={{ opacity: Number(!open) }}
          transition={open ? { duration: T_EXIT } : { duration: reduced ? T_ENTER : T_ENTER, delay: reduced ? 0 : 0.1 }}>
          {message}
        </motion.p>

        <div ref={group} role="group" aria-label="Choose a reaction" inert={!open} className="absolute inset-0"
          data-active={active === null ? undefined : options[active]?.id}
          onPointerLeave={() => setHovered(null)} onKeyDown={onGroupKey}
          onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyboard(false); }}>
          {options.map((option, i) => {
            const on = active === i;
            return (
              <button key={option.id} type="button" aria-label={option.label}
                tabIndex={i === focused ? 0 : -1}
                className="group absolute cursor-pointer touch-manipulation outline-none"
                style={{ left: INSET + slotWidth * i, width: slotWidth, top: pillTop - 24, height: PILL + 24, zIndex: on ? 10 : 0 }}
                onPointerEnter={e => { if (e.pointerType !== "touch") setHovered(i); }}
                onFocus={e => { setFocused(i); setKeyboard(viaKey.current || focusVisible(e.currentTarget)); viaKey.current = false; }}
                onClick={() => pick(i)}>
                <motion.span aria-hidden initial={false} className="absolute top-[53px] left-1/2 -ml-[25px] -mt-[25px] size-[50px]"
                  animate={launched === i && !open ? { opacity: 0, y: 0, scale: 1 } : open ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.6 }}
                  transition={launched === i && !open ? { duration: 0 } : open
                    ? { duration: reduced ? T_ENTER : T_MICRO, ease: easeMicro, delay: reduced ? 0 : 0.1 + i * 0.05 }
                    : { duration: T_EXIT }}>
                  <motion.span className="absolute inset-0 grid place-items-center" initial={false}
                    animate={{ scale: on && !reduced ? 1 : 0.6 + (on ? 0.1 : 0), y: on && !reduced ? -LIFT : 0 }}
                    transition={spring}>
                    <span className="absolute inset-[3px] rounded-full opacity-0 shadow-[var(--dl-focus-ring)] group-focus-visible:opacity-100" />
                    <span className="relative block size-full p-[5px] text-dl-ink-primary">{option.icon}</span>
                  </motion.span>
                </motion.span>
              </button>
            );
          })}
        </div>

        <motion.div aria-hidden initial={false} className="pointer-events-none absolute left-0 z-20"
          style={{ top: pillTop - 50, x: labelX }}
          animate={{ opacity: Number(labelShown), y: labelShown || reduced ? 0 : 6, scale: labelShown || reduced ? 1 : 0.92 }}
          transition={{ duration: labelShown ? T_PRESS : T_EXIT, ease: EASE_TRAVEL }}>
          <div className="relative h-[26px]" style={{ width: maxWidth, marginLeft: -maxWidth / 2 }}>
            <motion.span initial={false} className="absolute inset-0 bg-dl-inverse"
              animate={{ clipPath: `inset(0px ${(maxWidth - labelWidth) / 2}px 0px ${(maxWidth - labelWidth) / 2}px round 13px)` }}
              transition={spring} />
            {options.map((option, i) => (
              <motion.span key={option.id} initial={false}
                className="absolute inset-0 grid place-items-center text-[13px] leading-none font-medium whitespace-nowrap text-dl-ink-inverse"
                animate={{ opacity: Number(shownLabel === i) }}
                transition={shownLabel === i ? { duration: T_PRESS, delay: reduced ? 0 : 0.05 } : { duration: 0.08 }}>
                <span ref={el => { names.current[i] = el; }}>{option.label}</span>
              </motion.span>
            ))}
          </div>
        </motion.div>
      </div>

      <div className="relative mt-2.5 flex h-8 items-start gap-1.5 pl-1">
        <AnimatePresence initial={false} mode="popLayout">
          {reactions.map(r => {
            const option = find(r.id);
            if (!option) return null;
            const flying = flights.some(f => f.id === r.id);
            const mine = !!r.mine;
            return (
              <Tag key={r.id} option={option} count={r.count} mine={mine} flying={flying}
                shown={Math.max(0, r.count - (flying && mine ? 1 : 0))} reduced={reduced}
                onToggle={() => toggleTag(r.id)} />
            );
          })}
        </AnimatePresence>
        <motion.button ref={trigger} layout="position" type="button"
          aria-label={open ? "Close reactions" : "Add reaction"} aria-expanded={open}
          className="dl-focus-ring relative size-8 shrink-0 cursor-pointer rounded-[16px] text-dl-ink-primary"
          transition={{ layout: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL } }}
          onClick={e => toggleTray(e.isTrusted && e.detail === 0)}>
          <span aria-hidden className="absolute inset-0 rounded-[16px] bg-dl-hover" />
          <motion.span aria-hidden initial={false} className="absolute inset-0 rounded-[16px] bg-dl-inverse"
            animate={{ opacity: Number(open) }} transition={{ duration: open ? T_PRESS : T_EXIT }} />
          <motion.span aria-hidden initial={false} className="absolute inset-0 grid place-items-center"
            animate={{ opacity: Number(!open), rotate: open && !reduced ? 90 : 0, scale: open && !reduced ? 0.5 : 1 }}
            transition={{ duration: open ? T_PRESS : T_ENTER, ease: EASE_TRAVEL }}>
            <SmilePlus size={16} strokeWidth={1.75} />
          </motion.span>
          <motion.span aria-hidden initial={false} className="absolute inset-0 grid place-items-center text-dl-ink-inverse"
            animate={{ opacity: Number(open), rotate: open || reduced ? 0 : -90, scale: open || reduced ? 1 : 0.5 }}
            transition={{ duration: open ? T_ENTER : T_PRESS, ease: EASE_TRAVEL }}>
            <X size={16} strokeWidth={2} />
          </motion.span>
        </motion.button>
      </div>

      {flights.map(flight => (
        <Flier key={flight.key} flight={flight} root={root}
          onLand={key => setFlights(fs => fs.filter(f => f.key !== key))} />
      ))}
    </div>
  );
}
