"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, Ellipsis } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";

export interface SmartMenuQuickAction {
  id: string;
  label: string;
  icon: ReactNode;
  /** A toggle stays pressed after it runs, such as Pin. It then shows `activeIcon` and sets aria-checked. */
  toggle?: boolean;
  /** The icon while a toggle is on, such as a filled pin. Defaults to `icon`. */
  activeIcon?: ReactNode;
}

export interface SmartMenuItem {
  id: string;
  label: string;
  /** A row with a submenu opens it instead of selecting. */
  submenu?: { id: string; label: string }[];
  /** The first press asks again in the same row. The second press selects. */
  destructive?: boolean;
  /** Text of the asking row. */
  confirmLabel?: string;
}

export interface SmartActionMenuProps {
  quickActions: SmartMenuQuickAction[];
  items: SmartMenuItem[];
  /**
   * Called with a quick action id, a row id or a submenu id. A row or submenu entry then closes the
   * menu. A quick action keeps it open and flashes a check on its icon for a moment.
   */
  onSelect?: (id: string) => void;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Accessible name of the trigger. */
  label?: string;
  /** Trigger icon. */
  icon?: ReactNode;
  /** How long a destructive row waits for the second press. */
  confirmMs?: number;
  /** Narrower panel and submenu, for tight containers. */
  compact?: boolean;
  className?: string;
}

const FLASH_MS = 1000;

function DrawCheck({ on, reduced }: { on: boolean; reduced: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path
        d="M20 6 9 17l-5-5"
        pathLength={1}
        style={{
          strokeDasharray: 1,
          strokeDashoffset: on ? 0 : 1,
          transition: reduced || !on ? "none" : "stroke-dashoffset var(--dl-motion-travel) 60ms",
        }}
      />
    </svg>
  );
}

const row = "dl-focus-ring relative z-[1] flex h-9 w-full cursor-pointer items-center rounded-[10px] px-2.5 text-left text-[14px] leading-5 outline-none";

export function SmartActionMenu({
  quickActions,
  items,
  onSelect,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  label = "Actions",
  icon,
  confirmMs = 3000,
  compact = false,
  className,
}: SmartActionMenuProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [innerOpen, setInnerOpen] = useState(defaultOpen);
  const open = openProp ?? innerOpen;
  const [active, setActive] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ top: number; slide: boolean } | null>(null);
  const [sub, setSubState] = useState<string | null>(null);
  const [subTop, setSubTop] = useState(0);
  const [subActive, setSubActive] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [pressed, setPressed] = useState<string[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const typed = useRef({ text: "", at: 0 });

  function setSub(id: string | null) {
    setSubState(id);
    const el = id ? rows.current.get(id) : undefined;
    if (el) setSubTop(el.offsetTop - 4);
  }

  function setOpen(next: boolean, returnFocus = false) {
    if (openProp === undefined) setInnerOpen(next);
    if (next !== open) onOpenChange?.(next);
    if (!next) {
      setActive(null);
      setHighlight(null);
      setSub(null);
      setSubActive(null);
      setConfirming(null);
      setNote("");
      if (returnFocus) trigger.current?.focus();
    }
  }

  function point(id: string | null) {
    setActive(id);
    const el = id ? rows.current.get(id) : undefined;
    setHighlight(prev => (el ? { top: el.offsetTop, slide: prev !== null } : null));
  }

  function hover(item: SmartMenuItem) {
    point(item.id);
    setSub(item.submenu ? item.id : null);
  }

  function choose(id: string) {
    onSelect?.(id);
    const at = document.activeElement;
    setOpen(false, !!at && at !== document.body && !!panel.current?.contains(at));
  }

  function quick(action: SmartMenuQuickAction) {
    onSelect?.(action.id);
    const on = action.toggle ? !pressed.includes(action.id) : true;
    if (action.toggle) setPressed(prev => (on ? [...prev, action.id] : prev.filter(id => id !== action.id)));
    setNote(action.toggle ? `${action.label} ${on ? "on" : "off"}` : `${action.label} done`);
    window.clearTimeout(flashTimer.current);
    if (!on) return setFlash(null);
    setFlash(action.id);
    flashTimer.current = window.setTimeout(() => setFlash(null), FLASH_MS);
  }

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  function press(item: SmartMenuItem) {
    if (item.submenu) {
      setSub(item.id);
      return;
    }
    if (item.destructive && confirming !== item.id) {
      setConfirming(item.id);
      setNote(item.confirmLabel ?? "Click again to confirm");
      return;
    }
    choose(item.id);
  }

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => {
      setConfirming(null);
      setNote("");
    }, confirmMs);
    return () => window.clearTimeout(timer);
  }, [confirming, confirmMs]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, openProp, onOpenChange]);

  const navItems = () => Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-menu-nav]") ?? [])
    .filter(el => !el.closest("[data-submenu]"));
  const subItems = () => Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-submenu] [data-menu-nav]") ?? []);

  function onKeyDown(event: KeyboardEvent) {
    const key = event.key;
    const inSub = !!(event.target as HTMLElement).closest("[data-submenu]");
    const list = inSub ? subItems() : navItems();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { event.preventDefault(); list[(i + list.length) % list.length]?.focus(); };
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (inSub) {
        setSub(null);
        navItems().find(el => el.dataset.menuNav === sub)?.focus();
      } else setOpen(false, true);
    } else if (key === "Tab") setOpen(false);
    else if (key === "ArrowDown") go(at + 1);
    else if (key === "ArrowUp") go(at < 0 ? -1 : at - 1);
    else if (key === "Home") go(0);
    else if (key === "End") go(-1);
    else if (key === "ArrowRight" && !inSub) {
      const id = (document.activeElement as HTMLElement | null)?.dataset.menuNav;
      const item = items.find(it => it.id === id);
      if (item?.submenu) {
        event.preventDefault();
        setSub(item.id);
        requestAnimationFrame(() => subItems()[0]?.focus());
      } else if (id && quickActions.some(q => q.id === id)) go(at + 1);
    } else if (key === "ArrowLeft") {
      if (inSub) {
        event.preventDefault();
        setSub(null);
        navItems().find(el => el.dataset.menuNav === sub)?.focus();
      } else if (quickActions.some(q => q.id === (document.activeElement as HTMLElement | null)?.dataset.menuNav)) go(at - 1);
    } else if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && key !== " ") {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at > 600 ? "" : typed.current.text) + key.toLowerCase(), at: now };
      const from = typed.current.text.length > 1 ? at : at + 1;
      for (let i = 0; i < list.length; i++) {
        const el = list[(from + i + list.length) % list.length];
        if ((el.getAttribute("aria-label") ?? el.textContent ?? "").trim().toLowerCase().startsWith(typed.current.text)) {
          el.focus();
          break;
        }
      }
    }
  }

  const enter = reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER };
  const exit = reduced ? { duration: 0 } : { duration: T_EXIT, ease: EASE_EXIT };
  const subRow = sub ? items.find(it => it.id === sub) : undefined;

  return (
    <div ref={root} className={cn("relative inline-block font-sans", className)}>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${uid}-menu` : undefined}
        onClick={event => {
          if (open) return setOpen(false);
          setOpen(true);
          if (event.nativeEvent.isTrusted) requestAnimationFrame(() => panel.current?.focus());
        }}
        className={cn(
          "dl-focus-ring grid size-9 cursor-pointer place-items-center rounded-[10px] text-dl-ink-primary outline-none transition-colors duration-dl-press",
          open ? "bg-dl-subtle shadow-[inset_0_0_0_1px_var(--dl-border-strong)]" : "bg-dl-canvas shadow-dl-border-rest hover:shadow-dl-border-hover",
        )}
      >
        {icon ?? <Ellipsis className="size-4" strokeWidth={2} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panel}
            id={`${uid}-menu`}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            onPointerLeave={() => point(null)}
            initial={reduced ? false : { opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: enter }}
            exit={{ opacity: 0, y: -2, scale: 0.99, transition: exit }}
            style={{ transformOrigin: "top left", borderRadius: 12 }}
            className={cn(
              "absolute top-[42px] left-0 z-20 bg-dl-canvas p-[5px] text-dl-ink-primary shadow-dl-overlay-float outline-none",
              compact ? "w-[200px]" : "w-[216px]",
            )}
          >
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-9 rounded-[10px] bg-dl-subtle"
                style={{
                  opacity: highlight && active && !quickActions.some(q => q.id === active) ? 1 : 0,
                  transform: `translateY(${highlight?.top ?? 0}px)`,
                  transition: reduced ? "none" : `${highlight?.slide ? "transform 140ms cubic-bezier(0.2, 0, 0, 1), " : ""}opacity 140ms cubic-bezier(0.2, 0, 0, 1)`,
                }}
              />
              <div className="mb-[5px] grid grid-cols-3 gap-1" role="presentation">
                {quickActions.map(action => {
                  const on = !!action.toggle && pressed.includes(action.id);
                  const flashing = flash === action.id;
                  const swap = reduced ? "opacity var(--dl-motion-press)" : "opacity var(--dl-motion-press), transform var(--dl-motion-micro)";
                  const layer = (shown: boolean) => ({
                    opacity: shown ? 1 : 0,
                    transform: shown || reduced ? "none" : "scale(0.6)",
                    transition: swap,
                  });
                  return (
                    <button
                      key={action.id}
                      type="button"
                      role={action.toggle ? "menuitemcheckbox" : "menuitem"}
                      aria-checked={action.toggle ? on : undefined}
                      tabIndex={-1}
                      aria-label={action.label}
                      data-menu-nav={action.id}
                      onClick={() => quick(action)}
                      onPointerMove={() => { point(action.id); setSub(null); }}
                      ref={node => { if (node) rows.current.set(action.id, node); else rows.current.delete(action.id); }}
                      className={cn(
                        "dl-focus-ring grid h-9 cursor-pointer place-items-center rounded-[10px] outline-none transition-[background-color,color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.94] [&_svg]:size-4",
                        on
                          ? "bg-[rgb(var(--dl-shadow-ink)/0.12)] text-dl-ink-primary hover:bg-[rgb(var(--dl-shadow-ink)/0.16)] data-[hot]:bg-[rgb(var(--dl-shadow-ink)/0.16)]"
                          : "bg-dl-subtle text-dl-ink-secondary hover:bg-dl-hover hover:text-dl-ink-primary data-[hot]:bg-dl-hover data-[hot]:text-dl-ink-primary",
                      )}
                      data-hot={active === action.id ? "" : undefined}
                    >
                      <span className="grid place-items-center [grid-area:1/1]" style={layer(!flashing && !on)}>{action.icon}</span>
                      {action.toggle && (
                        <span className="grid place-items-center [grid-area:1/1]" style={layer(!flashing && on)}>{action.activeIcon ?? action.icon}</span>
                      )}
                      <span className="grid place-items-center [grid-area:1/1]" style={layer(flashing)}><DrawCheck on={flashing} reduced={reduced} /></span>
                    </button>
                  );
                })}
              </div>
              {items.map(item => {
                const asking = confirming === item.id;
                return (
                  <button
                    key={item.id}
                    ref={node => { if (node) rows.current.set(item.id, node); else rows.current.delete(item.id); }}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    data-menu-nav={item.id}
                    aria-haspopup={item.submenu ? "menu" : undefined}
                    aria-expanded={item.submenu ? sub === item.id : undefined}
                    onClick={() => press(item)}
                    onPointerMove={() => hover(item)}
                    onFocus={() => { point(item.id); if (sub !== item.id) setSub(null); }}
                    className={cn(
                      row,
                      "transition-colors duration-dl-press ease-dl-press",
                      asking ? "bg-dl-danger text-white" : item.destructive ? "text-dl-danger" : "text-dl-ink-primary",
                    )}
                  >
                    <span className="relative grid h-5 min-w-0 flex-1 overflow-hidden">
                      <span
                        className="col-start-1 row-start-1 truncate"
                        style={{
                          opacity: asking ? 0 : 1,
                          transform: asking ? "translateY(-60%)" : "none",
                          transition: reduced ? "none" : "opacity 300ms cubic-bezier(0.45, 0, 0.1, 1), transform 300ms cubic-bezier(0.45, 0, 0.1, 1)",
                        }}
                      >
                        {item.label}
                      </span>
                      {item.destructive && (
                        <span
                          aria-hidden="true"
                          className="col-start-1 row-start-1 truncate"
                          style={{
                            opacity: asking ? 1 : 0,
                            transform: asking ? "none" : "translateY(60%)",
                            transition: reduced ? "none" : "opacity 300ms cubic-bezier(0.45, 0, 0.1, 1), transform 300ms cubic-bezier(0.45, 0, 0.1, 1)",
                          }}
                        >
                          {item.confirmLabel ?? "Click again to confirm"}
                        </span>
                      )}
                    </span>
                    {item.submenu && <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-dl-ink-muted" />}
                  </button>
                );
              })}
              <span role="status" className="sr-only">{note}</span>
              {subRow?.submenu && (
                <motion.div
                  data-submenu=""
                  initial={reduced ? false : { opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0, transition: enter }}
                  role="menu"
                  aria-label={subRow.label}
                  className={cn(
                    "absolute left-[calc(100%+2px)] z-30 bg-dl-canvas p-1 shadow-dl-overlay-float",
                    compact ? "w-[104px]" : "w-[128px]",
                  )}
                  style={{ top: subTop, borderRadius: 12 }}
                >
                  {subRow.submenu.map(entry => (
                    <button
                      key={entry.id}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      data-menu-nav={entry.id}
                      data-hot={subActive === entry.id ? "" : undefined}
                      onClick={() => choose(entry.id)}
                      onPointerMove={() => setSubActive(entry.id)}
                      onFocus={() => setSubActive(entry.id)}
                      className="dl-focus-ring flex h-[34px] w-full cursor-pointer items-center rounded-[10px] px-2.5 text-left text-[14px] leading-5 outline-none transition-colors duration-dl-press hover:bg-dl-subtle data-[hot]:bg-dl-subtle"
                    >
                      {entry.label}
                    </button>
                  ))}
                </motion.div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
