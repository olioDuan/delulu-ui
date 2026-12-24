"use client";

import { Calendar, FileText, Image as ImageIcon, Link as LinkIcon, Mic, Plus, SquareCheckBig } from "lucide-react";
import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { EASE_ENTER, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

type IconComponent = ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;

export interface BloomOption {
  id: string;
  /** The word under the icon, and the item's accessible name. */
  label: string;
  icon: IconComponent;
}

export const DEFAULT_BLOOM_OPTIONS: BloomOption[] = [
  { id: "page", label: "Page", icon: FileText },
  { id: "task", label: "Task", icon: SquareCheckBig },
  { id: "photo", label: "Photo", icon: ImageIcon },
  { id: "voice", label: "Voice", icon: Mic },
  { id: "link", label: "Link", icon: LinkIcon },
  { id: "event", label: "Event", icon: Calendar },
];

const COLS = 3;
const PAD = 12;
const CELL_W = 92;
const CELL_H = 96;
const CELL_R = 18;
const BUTTON = 64;
const ICON = 23;
const PICKED_SCALE = 26 / ICON;
const PANEL_R = 28;
const HOLD = 850;
const SPREAD = 0.5;
const INK_IN = [0.3, 0, 0.7, 0.55] as const;
const SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 } as const;

type View = "rest" | "open" | "picked";
type Tone = "dark" | "light" | "invert";

interface Layout {
  width: number;
  height: number;
  cell: (i: number) => { x: number; y: number; col: number; row: number };
}

function layoutFor(count: number): Layout {
  const rows = Math.max(1, Math.ceil(count / COLS));
  return {
    width: PAD * 2 + COLS * CELL_W,
    height: PAD * 2 + rows * CELL_H,
    cell: i => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      return { x: PAD + col * CELL_W, y: PAD + row * CELL_H, col, row };
    },
  };
}

const shadow = {
  open: "[filter:drop-shadow(0_24px_24px_#00000024)]",
  rest: "[filter:drop-shadow(0_12px_12px_#00000030)]",
};

const hovered = (el: Element) => {
  try {
    return el.matches(":hover");
  } catch {
    return false;
  }
};

function Surface({ ring, fill, ink, transition, className }: {
  ring: string;
  fill: string;
  ink: MotionValue<number>;
  transition: object;
  className: string;
}) {
  return (
    <div aria-hidden className={"pointer-events-none absolute inset-0 " + className}>
      <motion.div initial={false} className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.06)]" animate={{ clipPath: ring }} transition={transition} />
      <motion.div initial={false} className="absolute inset-0 bg-dl-canvas" animate={{ clipPath: fill }} transition={transition} />
      <motion.div initial={false} className="absolute inset-0 bg-dl-inverse" style={{ opacity: ink }} animate={{ clipPath: ring }} transition={transition} />
    </div>
  );
}

interface CellsProps {
  tone: Tone;
  options: BloomOption[];
  layout: Layout;
  view: View;
  exit: "dismiss" | "pick";
  pickIndex: number | null;
  reduced: boolean;
  opacity?: MotionValue<number>;
}

function Cells({ tone, options, layout, view, exit, pickIndex, reduced, opacity }: CellsProps) {
  const centerX = layout.width / 2;
  const centerY = layout.height / 2;
  const color = tone === "dark" ? "text-dl-ink-secondary" : "text-dl-ink-inverse";
  return (
    <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={opacity ? { opacity } : undefined}>
      {options.map((option, i) => {
        const { x, y, col } = layout.cell(i);
        const Icon = option.icon;
        const spreadX = (centerX - (x + CELL_W / 2)) * SPREAD;
        const spreadY = (centerY - (y + CELL_H / 2)) * SPREAD;
        const isPick = pickIndex === i;
        const rank = Math.abs(col - (COLS - 1) / 2);
        const open = view === "open";
        const still = { x: { duration: 0 }, y: { duration: 0 }, scale: { duration: 0 } };

        let target: Record<string, number>;
        let transition: object;
        if (open) {
          target = { opacity: 1, x: 0, y: 0, scale: 1 };
          const delay = reduced ? 0 : 0.1 + rank * 0.07;
          transition = {
            opacity: { duration: T_ENTER, ease: EASE_ENTER, delay },
            x: { duration: T_TRAVEL, ease: EASE_ENTER, delay },
            y: { duration: T_TRAVEL, ease: EASE_ENTER, delay },
            scale: { duration: T_TRAVEL, ease: EASE_ENTER, delay },
            ...(reduced ? still : {}),
          };
        } else if (exit === "dismiss") {
          target = { opacity: 0, x: reduced ? 0 : spreadX, y: reduced ? 0 : spreadY, scale: reduced ? 1 : 0.8 };
          transition = {
            opacity: { duration: T_EXIT * 0.8, ease: EASE_TRAVEL },
            x: { duration: T_TRAVEL * 0.72, ease: EASE_TRAVEL },
            y: { duration: T_TRAVEL * 0.72, ease: EASE_TRAVEL },
            scale: { duration: T_TRAVEL * 0.72, ease: EASE_TRAVEL },
            ...(reduced ? still : {}),
          };
        } else if (isPick && tone === "invert") {
          const shown = view === "picked";
          target = {
            opacity: shown ? 1 : 0,
            x: centerX - (x + CELL_W / 2),
            y: centerY - (y + (CELL_H - 50) / 2 + ICON / 2),
            scale: reduced ? 1 : PICKED_SCALE,
          };
          transition = {
            opacity: { duration: shown ? T_PRESS : T_EXIT, ease: EASE_TRAVEL },
            x: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL },
            y: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL },
            scale: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL },
          };
        } else {
          target = { opacity: 0 };
          transition = { opacity: { duration: T_EXIT * 0.7, ease: EASE_TRAVEL } };
        }

        return (
          <motion.div key={option.id} initial={false} animate={target} transition={transition}
            className={"absolute flex flex-col items-center justify-center gap-2.5 " + color}
            style={{ left: x, top: y, width: CELL_W, height: CELL_H }}>
            <span className="relative flex shrink-0" style={{ width: ICON, height: ICON }}>
              <Icon size={ICON} strokeWidth={1.6} aria-hidden />
            </span>
            <motion.span initial={false} className="text-[14px] leading-[17px] font-medium whitespace-nowrap"
              animate={{ opacity: open ? 1 : 0 }}
              transition={{ duration: open ? T_ENTER : T_PRESS, ease: EASE_TRAVEL, delay: open && !reduced ? 0.14 + rank * 0.07 : 0 }}>
              {option.label}
            </motion.span>
          </motion.div>
        );
      })}
    </motion.div>
  );
}

export interface BloomCreateProps {
  /** The choices, three to a row. The six defaults are Page, Task, Photo, Voice, Link and Event. */
  options?: BloomOption[];
  /** Called with the picked option's id, when the panel starts folding back. */
  onSelect?: (id: string) => void;
}

export function BloomCreate({ options = DEFAULT_BLOOM_OPTIONS, onSelect }: BloomCreateProps) {
  const reduced = useReducedMotion();
  const layout = layoutFor(options.length);
  const { width: W, height: H } = layout;
  const [view, setView] = useState<View>("rest");
  const [exit, setExit] = useState<"dismiss" | "pick">("dismiss");
  const [pickIndex, setPickIndex] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [focused, setFocused] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const hold = useRef<number | undefined>(undefined);
  const focusFirst = useRef(false);
  const viaKey = useRef(false);
  const byPerson = useRef(false);

  const open = view === "open";
  const ink = useMotionValue(1);
  const hx = useMotionValue(0);
  const hy = useMotionValue(0);
  const hw = useMotionValue(CELL_W);
  const hh = useMotionValue(CELL_H);
  const hr = useMotionValue(CELL_R);
  const ho = useMotionValue(0);
  const highlightClip = useTransform([hx, hy, hw, hh, hr], ([x, y, w, h, r]: number[]) =>
    `inset(${y}px ${W - x - w}px ${H - y - h}px ${x}px round ${r}px)`);
  const inkLight = useTransform(ink, v => Math.min(1, Math.max(0, (v - 0.4) / 0.2)));
  const inkDark = useTransform(inkLight, v => 1 - v);

  const circle = `inset(${(H - BUTTON) / 2}px ${(W - BUTTON) / 2}px ${(H - BUTTON) / 2}px ${(W - BUTTON) / 2}px round ${BUTTON / 2}px)`;
  const circleFill = `inset(${(H - BUTTON) / 2 + 1}px ${(W - BUTTON) / 2 + 1}px ${(H - BUTTON) / 2 + 1}px ${(W - BUTTON) / 2 + 1}px round ${BUTTON / 2 - 1}px)`;
  const panel = `inset(0px 0px 0px 0px round ${PANEL_R}px)`;
  const panelFill = `inset(1px 1px 1px 1px round ${PANEL_R - 1}px)`;

  useEffect(() => {
    const dismiss = view === "rest" && exit === "dismiss";
    const duration = reduced ? T_ENTER : open ? T_TRAVEL : dismiss ? T_TRAVEL * 0.72 : T_TRAVEL;
    const run = animate(ink, open ? 0 : 1, { duration: open && !reduced ? T_TRAVEL * 1.05 : duration, ease: open && !reduced ? INK_IN : EASE_TRAVEL });
    return () => run.stop();
  }, [open, view, exit, reduced, ink]);

  useEffect(() => {
    if (view === "rest") {
      const run = animate(ho, 0, { duration: T_EXIT, delay: exit === "dismiss" && !reduced ? T_TRAVEL * 0.6 : 0 });
      return () => run.stop();
    }
    if (view !== "open") return;
    if (active === null || !ready) {
      const run = animate(ho, 0, { duration: T_EXIT });
      return () => run.stop();
    }
    const { x, y } = layout.cell(active);
    const stops: { stop: () => void }[] = [];
    if (ho.get() < 0.05) {
      hx.jump(x); hy.jump(y); hw.jump(CELL_W); hh.jump(CELL_H); hr.jump(CELL_R);
    } else {
      const move = reduced ? { duration: 0 } : SPRING;
      stops.push(animate(hx, x, move), animate(hy, y, move));
      stops.push(animate(hw, CELL_W, move), animate(hh, CELL_H, move), animate(hr, CELL_R, move));
    }
    stops.push(animate(ho, 1, { duration: T_PRESS }));
    return () => stops.forEach(s => s.stop());
  }, [view, exit, active, ready, layout.width, layout.height, options.length, reduced, hx, hy, hw, hh, hr, ho]);

  function foldBlock(seconds: number) {
    const travel = { duration: reduced ? 0 : seconds, ease: EASE_TRAVEL };
    animate(hx, (W - BUTTON) / 2, travel);
    animate(hy, (H - BUTTON) / 2, travel);
    animate(hw, BUTTON, travel);
    animate(hh, BUTTON, travel);
    animate(hr, BUTTON / 2, travel);
  }

  function close(restoreFocus: boolean) {
    window.clearTimeout(hold.current);
    if (ho.get() > 0.05) foldBlock(T_TRAVEL * 0.72);
    setExit("dismiss");
    setView("rest");
    setActive(null);
    setKeyboard(false);
    if (restoreFocus || menu.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => () => window.clearTimeout(hold.current), []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setReady(true), reduced ? 0 : T_TRAVEL * 900);
    return () => { window.clearTimeout(timer); setReady(false); };
  }, [open, reduced]);

  useEffect(() => {
    if (!open) return;
    if (focusFirst.current) {
      focusFirst.current = false;
      menu.current?.querySelectorAll<HTMLElement>("button")[focused]?.focus({ preventScroll: true });
    }
    const away = (e: PointerEvent) => {
      if (e.isTrusted && !root.current?.contains(e.target as Node)) close(false);
    };
    const escape = (e: globalThis.KeyboardEvent) => {
      const el = root.current;
      if (e.key !== "Escape" || !el) return;
      const inside = el.contains(document.activeElement);
      if (!byPerson.current && !inside && !hovered(el)) return;
      const dialog = e.target instanceof Element ? e.target.closest("[role=dialog]") : null;
      if (dialog && !dialog.contains(el)) return;
      e.preventDefault();
      e.stopPropagation();
      close(inside);
    };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  function toggle(viaKeyboard: boolean, trusted: boolean) {
    if (open) return close(false);
    byPerson.current = trusted;
    window.clearTimeout(hold.current);
    focusFirst.current = viaKeyboard;
    setKeyboard(viaKeyboard);
    setActive(viaKeyboard ? 0 : null);
    setFocused(0);
    setView("open");
  }

  function pick(index: number, trusted: boolean) {
    const option = options[index];
    const { x, y } = layout.cell(index);
    if (ho.get() < 0.05) {
      hx.jump(x); hy.jump(y); hw.jump(CELL_W); hh.jump(CELL_H); hr.jump(CELL_R);
      ho.jump(1);
    }
    foldBlock(T_TRAVEL);
    setExit("pick");
    setPickIndex(index);
    setView("picked");
    setActive(null);
    setKeyboard(false);
    setNotice(option.label + " selected");
    onSelect?.(option.id);
    if (trusted) trigger.current?.focus({ preventScroll: true });
    window.clearTimeout(hold.current);
    hold.current = window.setTimeout(() => setView("rest"), reduced ? HOLD * 0.8 : HOLD);
  }

  function resetAll() {
    window.clearTimeout(hold.current);
    ho.jump(0);
    setView("rest");
    setExit("dismiss");
    setPickIndex(null);
    setActive(null);
    setKeyboard(false);
    setNotice("");
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const n = options.length;
    let next = focused;
    if (e.key === "ArrowRight") next = focused + 1;
    else if (e.key === "ArrowLeft") next = focused - 1;
    else if (e.key === "ArrowDown") next = focused + COLS < n ? focused + COLS : focused;
    else if (e.key === "ArrowUp") next = focused - COLS >= 0 ? focused - COLS : focused;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    next = Math.max(0, Math.min(n - 1, next));
    viaKey.current = true;
    setKeyboard(true);
    setFocused(next);
    setActive(next);
    menu.current?.querySelectorAll<HTMLElement>("button")[next]?.focus({ preventScroll: true });
    viaKey.current = false;
  }

  const shape = {
    duration: reduced ? 0 : open ? T_TRAVEL : exit === "pick" ? T_TRAVEL : T_TRAVEL * 0.72,
    ease: EASE_TRAVEL,
  };
  const clip = open
    ? { ring: panel, fill: panelFill }
    : { ring: circle, fill: circleFill };
  const plusShown = view === "rest";
  const cells = { options, layout, view, exit, pickIndex, reduced };

  return (
    <div ref={root} data-bloom-create={view} onReset={resetAll}
      className="relative font-sans select-none"
      style={{ width: W, height: H }}>
      <span role="status" className="sr-only">{notice}</span>
      <Surface {...clip} ink={ink} transition={shape} className={shadow.open} />
      <motion.div initial={false} className="absolute inset-0" animate={{ opacity: Number(!open) }}
        transition={{ duration: open ? T_EXIT : T_ENTER }}>
        <Surface {...clip} ink={ink} transition={shape} className={shadow.rest} />
      </motion.div>

      <Cells tone="dark" {...cells} opacity={inkDark} />
      <Cells tone="light" {...cells} opacity={inkLight} />

      <motion.span aria-hidden initial={false} className="pointer-events-none absolute grid place-items-center text-dl-ink-inverse"
        style={{ left: (W - BUTTON) / 2, top: (H - BUTTON) / 2, width: BUTTON, height: BUTTON }}
        animate={{
          opacity: Number(plusShown),
          rotate: reduced ? 0 : open ? 90 : view === "picked" ? -90 : 0,
          scale: reduced ? 1 : plusShown ? 1 : 0.7,
        }}
        transition={{
          opacity: { duration: plusShown ? T_ENTER : T_PRESS, ease: EASE_TRAVEL, delay: plusShown && !reduced ? 0.05 : 0 },
          rotate: { duration: reduced ? 0 : open ? T_TRAVEL : T_ENTER, ease: EASE_TRAVEL },
          scale: { duration: reduced ? 0 : T_ENTER, ease: EASE_TRAVEL },
        }}>
        <Plus size={26} strokeWidth={1.5} />
      </motion.span>

      <motion.div aria-hidden initial={false} className="pointer-events-none absolute inset-0"
        style={{ opacity: ho, clipPath: highlightClip }}>
        <div className="absolute inset-0 bg-dl-inverse" />
        <Cells tone="invert" {...cells} />
      </motion.div>

      <button ref={trigger} type="button" aria-label="Create" aria-haspopup="menu" aria-expanded={open}
        tabIndex={open ? -1 : 0}
        className="dl-focus-ring absolute cursor-pointer rounded-full touch-manipulation"
        style={{ left: (W - BUTTON) / 2, top: (H - BUTTON) / 2, width: BUTTON, height: BUTTON, pointerEvents: open ? "none" : "auto" }}
        onClick={e => toggle(e.isTrusted && e.detail === 0, e.isTrusted)} />

      <div ref={menu} role="menu" aria-label="Create" inert={!open} className="absolute inset-0"
        data-active={open && active !== null ? options[active]?.id : undefined}
        onPointerLeave={() => { if (!keyboard) setActive(null); }} onKeyDown={onMenuKey}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyboard(false); }}>
        {options.map((option, i) => {
          const { x, y } = layout.cell(i);
          return (
            <button key={option.id} type="button" role="menuitem" aria-label={option.label}
              tabIndex={i === focused ? 0 : -1}
              className="absolute cursor-pointer touch-manipulation rounded-[18px] outline-none focus-visible:shadow-[var(--dl-focus-ring)]"
              style={{ left: x, top: y, width: CELL_W, height: CELL_H }}
              onPointerEnter={e => { if (e.pointerType !== "touch") { setKeyboard(false); setActive(i); } }}
              onFocus={e => {
                setFocused(i);
                const visible = (() => { try { return e.currentTarget.matches(":focus-visible"); } catch { return true; } })();
                if (viaKey.current || visible) { setKeyboard(true); setActive(i); }
              }}
              onClick={e => pick(i, e.isTrusted)} />
          );
        })}
      </div>
    </div>
  );
}
