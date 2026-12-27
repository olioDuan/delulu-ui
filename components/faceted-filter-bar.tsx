"use client";

import { ChevronRight, Plus, Undo2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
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

export type FacetOperator = "is" | "is not";
export type FacetTone = "success" | "warning" | "danger";

export interface FacetValue {
  value: string;
  label: string;
  /** A solid 6px status dot before the label. */
  tone?: FacetTone;
}

export interface FacetField {
  key: string;
  label: string;
  values: FacetValue[];
}

export interface FacetFilter {
  field: string;
  operator: FacetOperator;
  value: string;
}

export interface FacetedFilterBarProps {
  fields: FacetField[];
  filters?: FacetFilter[];
  defaultFilters?: FacetFilter[];
  onFiltersChange?: (filters: FacetFilter[]) => void;
  /** Result count for a set of filters. Also drives the per-value counts in the menus. */
  count?: (filters: FacetFilter[]) => number;
  /** Count label, such as `14 runs`. */
  formatCount?: (count: number) => string;
  /** How long Undo stays after a chip is removed. */
  undoMs?: number;
  className?: string;
  "aria-label"?: string;
}

type Menu =
  | { kind: "add"; field?: string }
  | { kind: "edit"; field: string };

const ROW = 34;
const MENU_W = 212;
const TONE: Record<FacetTone, string> = { success: "bg-dl-success", warning: "bg-dl-warning", danger: "bg-dl-danger" };
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function Dot({ tone }: { tone?: FacetTone }) {
  if (!tone) return null;
  return <span aria-hidden="true" data-tone={tone} className={cn("size-1.5 shrink-0 rounded-full", TONE[tone])} />;
}

function RollingCount({ text, reduced }: { text: string; reduced: boolean }) {
  return (
    <span aria-hidden="true" className="relative inline-grid h-[18px] overflow-hidden text-dl-ui-small whitespace-nowrap text-dl-ink-muted tabular-nums">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={text} className="[grid-area:1/1]"
          initial={{ y: reduced ? 0 : 14, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: reduced ? 0 : -14, opacity: 0 }}
          transition={{ duration: reduced ? T_PRESS : T_TRAVEL, ease: EASE_TRAVEL }}>
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function FacetedFilterBar({
  fields,
  filters: filtersProp,
  defaultFilters = [],
  onFiltersChange,
  count,
  formatCount = n => `${n} results`,
  undoMs = 4000,
  className,
  "aria-label": ariaLabel = "Filters",
}: FacetedFilterBarProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [inner, setInner] = useState(defaultFilters);
  const filters = filtersProp ?? inner;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [active, setActive] = useState(-1);
  const [undo, setUndo] = useState<{ filter: FacetFilter; index: number } | null>(null);
  const [menuAt, setMenuAt] = useState({ left: 0, top: 42 });
  const root = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const anchors = useRef(new Map<string, HTMLElement | null>());
  const undoTimer = useRef<number | undefined>(undefined);
  const undoLive = useRef(false);
  useEffect(() => {
    undoLive.current = undo !== null;
  }, [undo]);
  const focusOnOpen = useRef(false);
  const focusAt = useRef(0);
  const keyed = useRef(false);
  const viaKeyboard = () => {
    const was = keyed.current;
    keyed.current = false;
    return was;
  };

  const fieldOf = (key: string) => fields.find(f => f.key === key);

  const update = useCallback((next: FacetFilter[]) => {
    if (filtersProp === undefined) setInner(next);
    onFiltersChange?.(next);
  }, [filtersProp, onFiltersChange]);

  const clearUndo = useCallback(() => {
    window.clearTimeout(undoTimer.current);
    setUndo(null);
  }, []);
  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  const spent = fields.every(f => filters.some(x => x.field === f.key));
  const anchorKey = menu ? (menu.kind === "add" ? "add" : `${menu.field}-value`) : null;

  useIsoLayoutEffect(() => {
    if (!anchorKey) return;
    const anchor = anchors.current.get(anchorKey);
    const box = root.current;
    if (!anchor || !box) return;
    const place = () => {
      const r = box.getBoundingClientRect();
      const chip = anchor.closest<HTMLElement>("[data-chip]") ?? anchor;
      const a = chip.getBoundingClientRect();
      const k = (box.offsetWidth ? r.width / box.offsetWidth : 1) || 1;
      const left = Math.max(0, Math.min((a.left - r.left) / k, box.offsetWidth - MENU_W));
      const next = { left, top: (a.bottom - r.top) / k + 6 };
      setMenuAt(prev => (prev.left === next.left && prev.top === next.top ? prev : next));
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(box);
    return () => observer.disconnect();
  }, [anchorKey, filters.length]);

  const rows: { id: string; kind: "field" | "value"; field: FacetField; value?: FacetValue }[] = [];
  if (menu) {
    const fieldKey = menu.field;
    if (fieldKey) {
      const field = fieldOf(fieldKey);
      field?.values.forEach(value => rows.push({ id: `value-${value.value}`, kind: "value", field, value }));
    } else {
      fields.filter(f => !filters.some(x => x.field === f.key))
        .forEach(field => rows.push({ id: `field-${field.key}`, kind: "field", field }));
    }
  }
  const level = menu?.field ? `${menu.kind}-${menu.field}` : "fields";
  const shown = rows.length ? menu : null;

  const openMenu = (next: Menu, person: boolean) => {
    focusOnOpen.current = person;
    setMenu(next);
    const current = next.kind === "edit" && next.field
      ? (fieldOf(next.field)?.values.findIndex(v => filters.some(f => f.field === next.field && f.value === v.value)) ?? -1)
      : -1;
    const first = current >= 0 ? current : person ? 0 : -1;
    focusAt.current = Math.max(first, 0);
    setActive(first);
  };

  const closeMenu = useCallback((returnFocus = false) => {
    const key = anchorKey;
    setMenu(null);
    setActive(-1);
    if (returnFocus && key) anchors.current.get(key)?.focus({ preventScroll: true });
  }, [anchorKey]);

  useEffect(() => {
    if (!menu) return;
    const outside = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      if (!root.current?.contains(event.target as Node)) closeMenu();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu, closeMenu]);

  useEffect(() => {
    if (!menu || !focusOnOpen.current) return;
    const items = menuRef.current?.querySelectorAll<HTMLElement>("[role^=menuitem]");
    items?.[focusAt.current]?.focus({ preventScroll: true });
  }, [menu, level]);

  function choose(index: number, person: boolean) {
    const row = rows[index];
    if (!row || !menu) return;
    if (row.kind === "field") {
      openMenu({ kind: "add", field: row.field.key }, person);
      return;
    }
    const value = row.value!.value;
    const at = filters.findIndex(f => f.field === row.field.key);
    const adding = at < 0;
    if (!adding) {
      if (filters[at].value !== value) update(filters.map((f, i) => (i === at ? { ...f, value } : f)));
    } else {
      update([...filters, { field: row.field.key, operator: "is", value }]);
    }
    clearUndo();
    const last = adding && fields.every(f => f.key === row.field.key || filters.some(x => x.field === f.key));
    closeMenu(person && !last);
    if (person && last) requestAnimationFrame(() => anchors.current.get(`${row.field.key}-value`)?.focus({ preventScroll: true }));
  }

  function remove(index: number) {
    const filter = filters[index];
    update(filters.filter((_, i) => i !== index));
    if (menu) closeMenu();
    window.clearTimeout(undoTimer.current);
    setUndo({ filter, index });
    undoTimer.current = window.setTimeout(() => setUndo(null), undoMs);
  }

  function restore() {
    if (!undo || !undoLive.current) return;
    const next = [...filters];
    next.splice(Math.min(undo.index, next.length), 0, undo.filter);
    update(next.filter((f, i, all) => all.findIndex(x => x.field === f.field) === i));
    clearUndo();
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      event.preventDefault();
      const n = (i + items.length) % items.length;
      setActive(n);
      items[n]?.focus({ preventScroll: true });
    };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "ArrowRight" && rows[at]?.kind === "field") {
      event.preventDefault();
      choose(at, true);
    } else if ((event.key === "ArrowLeft" || event.key === "Escape") && menu?.kind === "add" && menu.field) {
      event.preventDefault();
      event.stopPropagation();
      openMenu({ kind: "add" }, true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === "Tab") closeMenu();
  }

  const facetCount = (field: string, value: string) =>
    count?.([...filters.filter(f => f.field !== field), { field, operator: "is", value }]);

  const pop = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.96 },
    animate: { opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } },
    exit: { opacity: 0, scale: reduced ? 1 : 0.96, transition: { duration: T_EXIT, ease: EASE_EXIT } },
  };
  const layoutMove = { layout: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL } };
  const chipIn = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.96 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: reduced ? 1 : 0.96, transition: { duration: T_EXIT, ease: EASE_EXIT } },
    transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER, ...layoutMove },
  };
  const surface = "rounded-[10px] bg-dl-canvas shadow-dl-border-rest";
  const segment = "dl-focus-ring relative flex h-[26px] items-center rounded-[6px] px-[5px] outline-none transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]";
  const total = count?.(filters);
  const addOpen = shown?.kind === "add";
  const addIn = {
    initial: { opacity: 0, scale: reduced ? 1 : 0.8 },
    animate: { opacity: 1, scale: 1 },
    exit: { opacity: 0, scale: reduced ? 1 : 0.8, transition: { duration: T_EXIT, ease: EASE_EXIT } },
    transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER, ...layoutMove },
  };

  return (
    <div ref={root} role="group" aria-label={ariaLabel}
      onKeyDownCapture={event => {
        keyed.current = event.key === "Enter" || event.key === " ";
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && shown) {
          event.preventDefault();
          closeMenu(true);
        }
      }}
      className={cn("relative flex w-full flex-wrap items-center gap-2 font-sans text-[14px] leading-5 tracking-[-0.08px]", className)}>
      <AnimatePresence initial={false} mode="popLayout">
        {filters.map((filter, index) => {
          const field = fieldOf(filter.field);
          const value = field?.values.find(v => v.value === filter.value);
          const editing = shown?.kind === "edit" && shown.field === filter.field;
          return (
            <motion.div key={filter.field} data-chip={filter.field} layout="position" {...chipIn}
              className={cn(surface, "flex h-9 shrink-0 items-center pr-1.5 pl-[7px]")}>
              <span className="px-[5px] whitespace-nowrap text-dl-ink-muted">{field?.label ?? filter.field}</span>
              <button type="button"
                aria-label={`${field?.label ?? filter.field} ${filter.operator}, switch operator`}
                onClick={() => update(filters.map((f, i) => (i === index ? { ...f, operator: f.operator === "is" ? "is not" : "is" } : f)))}
                className={cn(segment, "whitespace-nowrap hover:bg-dl-subtle",
                  filter.operator === "is not" ? "bg-dl-subtle font-medium text-dl-ink-primary" : "text-dl-ink-muted")}>
                {filter.operator}
              </button>
              <button type="button"
                ref={el => { anchors.current.set(`${filter.field}-value`, el); }}
                aria-haspopup="menu" aria-expanded={editing}
                aria-controls={editing ? `${uid}-menu` : undefined}
                aria-label={`${field?.label ?? filter.field}: ${value?.label ?? filter.value}, change value`}
                onClick={() => (editing ? closeMenu() : openMenu({ kind: "edit", field: filter.field }, viaKeyboard()))}
                className={cn(segment, "gap-[7px] px-[7px] font-medium whitespace-nowrap text-dl-ink-primary hover:bg-dl-subtle", editing && "bg-dl-subtle")}>
                <Dot tone={value?.tone} />
                {value?.label ?? filter.value}
              </button>
              <button type="button"
                aria-label={`Remove ${field?.label ?? filter.field} filter`}
                onClick={() => remove(index)}
                className={cn(segment, "w-[22px] justify-center px-0 text-dl-ink-muted hover:text-dl-ink-primary")}>
                <X size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}

        {!spent && <motion.button key="add" layout="position" {...addIn} type="button"
          ref={el => { anchors.current.set("add", el); }}
          aria-haspopup="menu" aria-expanded={addOpen}
          aria-controls={addOpen ? `${uid}-menu` : undefined}
          aria-label={filters.length ? "Add filter" : undefined}
          onClick={() => (addOpen ? closeMenu() : openMenu({ kind: "add" }, viaKeyboard()))}
          className={cn("dl-focus-ring flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-dl-canvas font-medium text-dl-ink-primary outline-none",
            "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]",
            addOpen ? "shadow-[var(--dl-focus-ring)]" : "shadow-dl-border-rest",
            filters.length ? "w-9" : "pr-3.5 pl-[11px]")}>
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          {!filters.length && <span>Filter</span>}
        </motion.button>}

        {undo && (
          <motion.button key="undo" layout="position" {...chipIn} type="button"
            aria-label={`Undo removing ${fieldOf(undo.filter.field)?.label ?? undo.filter.field} filter`}
            onClick={restore}
            className="dl-focus-ring flex h-9 shrink-0 items-center gap-[7px] rounded-[10px] bg-dl-inverse pr-3.5 pl-3 font-medium text-dl-ink-inverse outline-none motion-safe:active:scale-[.97]">
            <Undo2 size={15} strokeWidth={1.75} aria-hidden="true" />
            Undo
          </motion.button>
        )}

        {total !== undefined && (
          <motion.div key="count" layout="position" transition={layoutMove}
            className="ml-auto flex h-9 items-center">
            <span role="status" aria-live="polite" className="sr-only">{formatCount(total)}</span>
            <RollingCount text={formatCount(total)} reduced={reduced} />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {shown && (
          <motion.div key="menu" ref={menuRef} id={`${uid}-menu`} role="menu"
            aria-label={shown.field ? fieldOf(shown.field)?.label : "Add filter"}
            {...pop}
            onKeyDown={onMenuKeyDown}
            onMouseDown={event => event.preventDefault()}
            className="absolute z-30 origin-top-left rounded-[12px] bg-dl-canvas p-1 shadow-dl-overlay-float"
            style={{ left: menuAt.left, top: menuAt.top, width: MENU_W }}>
            <motion.div key={level} className="relative"
              initial={{ opacity: 0, x: reduced ? 0 : 8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
              <motion.div aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 rounded-[8px] bg-dl-subtle"
                style={{ height: ROW }}
                initial={false}
                animate={{ y: Math.max(active, 0) * ROW, opacity: active >= 0 ? 1 : 0 }}
                transition={{ duration: T_PRESS, ease: EASE_PRESS }} />
              {rows.map((row, i) => {
                const chosen = row.kind === "value" && filters.some(f => f.field === row.field.key && f.value === row.value!.value);
                const n = row.kind === "value" ? facetCount(row.field.key, row.value!.value) : undefined;
                return (
                  <button key={row.id} type="button" tabIndex={-1}
                    role={row.kind === "value" ? "menuitemradio" : "menuitem"}
                    aria-checked={row.kind === "value" ? chosen : undefined}
                    aria-haspopup={row.kind === "field" ? "menu" : undefined}
                    onPointerMove={() => { if (active !== i) setActive(i); }}
                    onFocus={() => setActive(i)}
                    onClick={() => choose(i, viaKeyboard())}
                    className="relative flex w-full items-center gap-[9px] rounded-[8px] pr-2 pl-2.5 text-left text-dl-ink-primary outline-none select-none"
                    style={{ height: ROW }}>
                    {row.kind === "value" && <Dot tone={row.value!.tone} />}
                    <span className="min-w-0 flex-1 truncate">{row.kind === "value" ? row.value!.label : row.field.label}</span>
                    {n !== undefined && <span className="text-dl-ui-small text-dl-ink-muted tabular-nums">{n}</span>}
                    {row.kind === "value" ? (
                      <span className="flex size-4 shrink-0 items-center justify-center text-dl-success">
                        {chosen && (
                          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                            <motion.path d="M3.5 8.5 6.75 11.5 12.5 4.75" stroke="currentColor" strokeWidth="1.75"
                              strokeLinecap="round" strokeLinejoin="round"
                              initial={{ pathLength: reduced ? 1 : 0 }} animate={{ pathLength: 1 }}
                              transition={{ duration: reduced ? 0 : T_MICRO, ease: easeMicro, delay: 0.08 }} />
                          </svg>
                        )}
                      </span>
                    ) : (
                      <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" className="text-dl-ink-muted" />
                    )}
                  </button>
                );
              })}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
