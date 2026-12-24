"use client";

import { ArrowBigUp, Check, Command, Option } from "lucide-react";
import { AnimatePresence, motion, useIsPresent } from "motion/react";
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface MenubarItem {
  id: string;
  label: string;
  /** Shortcut glyphs such as "⇧⌘Z". ⌘, ⇧ and ⌥ render as icons. */
  shortcut?: string;
  /** A checkbox row toggles in place and keeps the menu open. */
  checked?: boolean;
  disabled?: boolean;
}

export interface MenubarMenu {
  id: string;
  label: string;
  items: MenubarItem[];
}

export interface AdaptiveMenubarProps {
  menus: MenubarMenu[];
  /** The open menu id, or null when closed. Controlled when provided. */
  open?: string | null;
  defaultOpen?: string | null;
  onOpenChange?: (open: string | null) => void;
  /** Called for every row. Checkbox rows (with `checked` set) leave the menu open. */
  onItemSelect?: (item: MenubarItem, menu: MenubarMenu) => void;
  "aria-label"?: string;
  className?: string;
}

const ROW = 34;
const PAD = 4;
const GAP = 6;
const ink = "bg-[rgb(var(--dl-shadow-ink)/0.05)]";
const glyphs: Record<string, typeof Command> = { "⌘": Command, "⇧": ArrowBigUp, "⌥": Option };

function Shortcut({ keys }: { keys: string }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-[3px] text-[13px] leading-[18px] text-dl-ink-faint">
      {[...keys].map((key, i) => {
        const Glyph = glyphs[key];
        return Glyph ? <Glyph key={i} size={key === "⇧" ? 13 : 12} strokeWidth={1.75} /> : <span key={i}>{key}</span>;
      })}
    </span>
  );
}

export function AdaptiveMenubar({
  menus, open: openProp, defaultOpen = null, onOpenChange, onItemSelect,
  "aria-label": label = "Menu", className,
}: AdaptiveMenubarProps) {
  const [own, setOwn] = useState<string | null>(defaultOpen);
  const open = openProp === undefined ? own : openProp;
  const index = menus.findIndex(menu => menu.id === open);
  const menu = menus[index];
  const reduced = useReducedMotion();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const triggers = useRef<(HTMLButtonElement | null)[]>([]);
  const previous = useRef(index);
  const pointer = useRef({ x: 0, y: 0 });
  const pending = useRef<number | undefined>(undefined);
  const [direction, setDirection] = useState(1);
  const [active, setActive] = useState(-1);
  const [focusIndex, setFocusIndex] = useState(0);
  const [geometry, setGeometry] = useState<{ x: number | null; clip: string; glide: boolean } | null>(null);

  function setOpen(next: string | null) {
    window.clearTimeout(pending.current);
    if (next === open) return;
    const to = menus.findIndex(m => m.id === next);
    if (to >= 0 && previous.current >= 0) setDirection(to > previous.current ? 1 : -1);
    previous.current = to;
    setActive(-1);
    if (openProp === undefined) setOwn(next);
    onOpenChange?.(next);
  }

  useLayoutEffect(() => {
    const trigger = triggers.current[index];
    const box = bar.current;
    if (!trigger || !box) return setGeometry(g => g && { ...g, x: null });
    const left = trigger.offsetLeft;
    const right = box.clientWidth - left - trigger.offsetWidth;
    const clip = `inset(0px ${right}px 0px ${left}px round 8px)`;
    setGeometry(g => ({ x: left - 3, clip, glide: g?.x != null }));
  }, [index, menus]);

  useEffect(() => {
    if (!menu) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });

  useEffect(() => () => window.clearTimeout(pending.current), []);

  function focusTrigger(i: number) {
    setFocusIndex(i);
    triggers.current[i]?.focus({ preventScroll: true });
  }

  function select(item: MenubarItem | undefined, focus: boolean) {
    if (!item || item.disabled || !menu) return;
    onItemSelect?.(item, menu);
    if (item.checked !== undefined) return;
    setOpen(null);
    if (focus) focusTrigger(index);
  }

  function hoverTrigger(i: number, event: ReactPointerEvent) {
    if (!menu || i === index || event.pointerType === "touch") return;
    window.clearTimeout(pending.current);
    const heading = event.clientY - pointer.current.y > 0.5;
    const next = menus[i].id;
    if (heading) pending.current = window.setTimeout(() => setOpen(next), 140);
    else setOpen(next);
  }

  function move(step: number) {
    const count = menu?.items.length ?? 0;
    if (!count) return;
    let next = active;
    for (let n = 0; n < count; n++) {
      next = (next + step + count) % count;
      if (!menu!.items[next].disabled) break;
    }
    setActive(next);
  }

  function openWithKeys(i: number, first: "first" | "last") {
    const target = menus[i];
    setOpen(target.id);
    setFocusIndex(i);
    const count = target.items.length;
    requestAnimationFrame(() => {
      setActive(first === "first" ? 0 : count - 1);
      list.current?.focus({ preventScroll: true });
    });
  }

  function onKeyDown(event: ReactKeyboardEvent) {
    const inMenu = event.target === list.current;
    const count = menus.length;
    const from = inMenu ? index : focusIndex;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowLeft": {
        const next = (from + (event.key === "ArrowRight" ? 1 : -1) + count) % count;
        if (inMenu) openWithKeys(next, "first");
        else {
          focusTrigger(next);
          if (menu) setOpen(menus[next].id);
        }
        break;
      }
      case "ArrowDown":
      case "ArrowUp":
        if (inMenu) move(event.key === "ArrowDown" ? 1 : -1);
        else openWithKeys(from, event.key === "ArrowDown" ? "first" : "last");
        break;
      case "Home":
      case "End":
        if (!inMenu) return;
        setActive(event.key === "Home" ? 0 : (menu?.items.length ?? 1) - 1);
        break;
      case "Enter":
      case " ":
        if (inMenu) select(menu?.items[active], true);
        else openWithKeys(from, "first");
        break;
      case "Escape":
        if (!menu) return;
        setOpen(null);
        focusTrigger(index);
        break;
      case "Tab":
        if (menu) setOpen(null);
        return;
      default:
        return;
    }
    event.preventDefault();
  }

  const travel = reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };
  const height = menu ? menu.items.length * ROW : 0;
  return (
    <div ref={root} onKeyDown={onKeyDown}
      onPointerMove={event => { pointer.current = { x: event.clientX, y: event.clientY }; }}
      onBlur={event => { if (menu && !root.current?.contains(event.relatedTarget as Node | null) && event.relatedTarget) setOpen(null); }}
      className={cn("relative inline-flex flex-col items-start font-sans", className)}>
      <div ref={bar} role="menubar" aria-label={label}
        className="relative flex h-10 items-center gap-0.5 rounded-[12px] bg-dl-canvas px-1 shadow-dl-border-rest">
        <motion.span aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-1 h-8", ink)}
          initial={false}
          animate={{ opacity: menu && geometry ? 1 : 0, clipPath: geometry?.clip ?? "inset(0px 0px 0px 0px round 8px)" }}
          transition={{ opacity: { duration: menu ? T_PRESS : T_EXIT, ease: EASE_PRESS }, clipPath: menu && geometry?.glide ? travel : { duration: 0 } }} />
        {menus.map((item, i) => (
          <button key={item.id} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={open === item.id}
            aria-controls={open === item.id ? `${id}-menu` : undefined}
            ref={node => { triggers.current[i] = node; }} tabIndex={i === focusIndex ? 0 : -1}
            data-open={open === item.id ? "" : undefined}
            onFocus={() => setFocusIndex(i)}
            onClick={() => setOpen(open === item.id ? null : item.id)}
            onPointerMove={event => hoverTrigger(i, event)}
            onPointerLeave={() => window.clearTimeout(pending.current)}
            className="dl-focus-ring relative h-8 rounded-[8px] px-3 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-muted outline-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press hover:text-dl-ink-primary data-open:text-dl-ink-primary motion-safe:active:scale-[.97]">
            {item.label}
          </button>
        ))}
      </div>
      <AnimatePresence>
        {menu && geometry?.x != null && (
          <motion.div key="panel"
            className="absolute left-0 z-10 w-[200px] origin-top-left rounded-[12px] bg-dl-canvas p-1 shadow-dl-overlay-float"
            style={{ top: 40 + GAP }}
            initial={{ opacity: 0, scale: reduced ? 1 : 0.98, y: reduced ? 0 : -4, x: geometry.x }}
            animate={{ opacity: 1, scale: 1, y: 0, x: geometry.x }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.98, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
            transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER, x: travel }}>
            <div className="grid overflow-hidden" style={{
              gridTemplateRows: `${height}px`,
              transition: reduced ? undefined : `grid-template-rows ${T_TRAVEL}s cubic-bezier(${EASE_TRAVEL.join(",")})`,
            }}>
              <AnimatePresence initial={false} custom={direction}>
                <MenuRows key={menu.id} {...{ menu, direction, active, reduced }}
                  id={`${id}-menu`} label={menu.label} listRef={list}
                  activeId={active >= 0 ? `${id}-${menu.id}-${active}` : undefined}
                  rowId={i => `${id}-${menu.id}-${i}`}
                  onHover={setActive} onSelect={(item, focus) => select(item, focus)} />
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MenuRows({ menu, direction, active, reduced, id, label, listRef, activeId, rowId, onHover, onSelect }: {
  menu: MenubarMenu;
  direction: number;
  active: number;
  reduced: boolean;
  id: string;
  label: string;
  listRef: React.RefObject<HTMLDivElement | null>;
  activeId?: string;
  rowId: (i: number) => string;
  onHover: (i: number) => void;
  onSelect: (item: MenubarItem, focus: boolean) => void;
}) {
  const shift = reduced ? 0 : 10;
  const present = useIsPresent();
  return (
    <motion.div ref={present ? listRef : undefined} id={present ? id : undefined} role="menu" aria-label={label}
      tabIndex={-1} aria-activedescendant={present ? activeId : undefined} inert={!present}
      custom={direction}
      initial={{ opacity: 0, x: direction * shift }}
      animate={{ opacity: 1, x: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
      variants={{ leave: (dir: number) => ({ opacity: 0, x: -dir * shift, transition: { duration: T_EXIT, ease: EASE_EXIT } }) }}
      exit="leave"
      onPointerLeave={() => onHover(-1)}
      className="relative outline-none [grid-area:1/1]">
      <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0 h-[34px] rounded-[8px] transition-[transform,opacity] motion-reduce:transition-none duration-dl-press ease-dl-press", ink)}
        style={{ transform: `translateY(${Math.max(active, 0) * ROW}px)`, opacity: active >= 0 ? 1 : 0 }} />
      {menu.items.map((item, i) => {
        const checkbox = item.checked !== undefined;
        return (
          <div key={item.id} id={present ? rowId(i) : undefined} aria-keyshortcuts={keyshortcuts(item.shortcut)} role={checkbox ? "menuitemcheckbox" : "menuitem"}
            aria-checked={checkbox ? item.checked : undefined} aria-disabled={item.disabled || undefined}
            onPointerMove={event => { if (event.pointerType !== "touch" && !item.disabled) onHover(i); }}
            onPointerDown={event => event.preventDefault()}
            onClick={event => onSelect(item, event.isTrusted && event.detail === 0)}
            className={cn("relative flex h-[34px] cursor-default items-center gap-2 px-2.5 text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-primary select-none",
              item.disabled && "text-dl-ink-faint")}>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {checkbox && (
              <Check size={15} strokeWidth={2} aria-hidden
                className={cn("shrink-0 transition-[opacity,transform] motion-reduce:transition-none duration-dl-press ease-dl-press", item.checked ? "opacity-100" : "scale-75 opacity-0")} />
            )}
            {item.shortcut && <Shortcut keys={item.shortcut} />}
          </div>
        );
      })}
    </motion.div>
  );
}

const names: Record<string, string> = { "⌘": "Meta", "⇧": "Shift", "⌥": "Alt" };
function keyshortcuts(keys?: string) {
  return keys ? [...keys].map(key => names[key] ?? key).join("+") : undefined;
}

export const menubarPanelHeight = (rows: number) => 40 + GAP + rows * ROW + PAD * 2;
