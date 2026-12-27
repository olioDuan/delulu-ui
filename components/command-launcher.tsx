"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronRight, RotateCcw, Search, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type PointerEvent } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { filterGroups } from "./command-launcher/filter";
import { Scroller } from "./command-launcher/scroller";
import { useGlide } from "./command-launcher/use-glide";

export interface CommandItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  meta?: string;
  keywords?: string[];
  /** Longer text that also finds the row, such as a description. It is matched by whole word beginnings. */
  text?: string;
  onSelect?: () => void;
  /** Opens another page inside the panel. */
  children?: CommandGroup[];
  /** Listed beside the row while it is highlighted, on screens with a pointer. */
  submenu?: CommandItem[];
}

export interface CommandGroup {
  heading: string;
  items: CommandItem[];
  /** Stays above the scrolling results while nothing is typed. */
  fixed?: boolean;
}

export interface CommandLauncherLabels {
  results: string;
  navigate: string;
  open: string;
  /** Beside the arrow key that enters a row's submenu. */
  submenu: string;
  back: string;
  close: string;
  clear: string;
  backFrom: (page: string) => string;
  empty: (query: string) => string;
}

const LABELS: CommandLauncherLabels = {
  results: "Results",
  navigate: "Navigate",
  open: "Open",
  submenu: "Components",
  back: "Back",
  close: "Close",
  clear: "Clear search",
  backFrom: (page) => `Back from ${page}`,
  empty: (query) => `No components match "${query}"`,
};

export interface CommandLauncherProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: CommandGroup[];
  placeholder?: string;
  labels?: Partial<CommandLauncherLabels>;
  mode?: "dialog" | "inline";
  initialPage?: CommandItem;
  initialQuery?: string;
  viewportHeight?: number;
  className?: string;
  autoFocus?: boolean;
  onAfterClose?: () => void;
  /** Runs before a press outside closes the dialog. Prevent its default to stay open. */
  onPointerDownOutside?: Dialog.DialogContentProps["onPointerDownOutside"];
}

const cap = "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-[rgb(var(--dl-shadow-ink)/0.045)] px-[5px] font-sans text-[11px] font-medium text-dl-ink-secondary";
const exit = { duration: T_EXIT, ease: EASE_EXIT };
const settleIn = { duration: 0.42, ease: [0.32, 0.72, 0, 1] as const };
const fadeIn = { duration: 0.28, ease: [0.33, 0, 0.4, 1] as const };

export function CommandLauncherTrigger({ className, label = "Search", ...props }: ComponentProps<"button"> & { label?: string }) {
  return (
    <button type="button" aria-label={label} aria-haspopup="dialog" {...props}
      className={cn("dl-focus-ring flex h-[34px] w-60 items-center gap-2 rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.045)] hover:bg-[rgb(var(--dl-shadow-ink)/0.07)] px-3 text-[13px] text-dl-ink-muted transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]", className)}>
      <Search size={16} aria-hidden /> {label}
      <kbd className={cn(cap, "ml-auto bg-dl-canvas")}>⌘K</kbd>
    </button>
  );
}

function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className="flex gap-[3px]">{keys.map(key => <kbd key={key} className={cap}>{key}</kbd>)}</span>
      {label}
    </span>
  );
}

export function CommandLauncher(props: CommandLauncherProps) {
  const reduced = useReducedMotion();
  const fade = reduced ? { duration: T_EXIT, ease: EASE_ENTER } : fadeIn;
  const origin = useRef<HTMLElement | null>(null);
  const inline = props.mode === "inline";
  const panel = (
    <motion.div
      initial={{ opacity: 0, scale: .96, y: -12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ ...settleIn, opacity: fade }}
      exit={{ opacity: 0, scale: .98, y: -6, transition: exit }}
      className={cn("flex motion-reduce:transform-none! origin-top flex-col overflow-hidden rounded-[14px] bg-dl-canvas p-1.5 font-sans text-dl-ink-primary shadow-dl-overlay-float outline-none",
        inline ? "w-full max-w-[560px]" : "fixed inset-x-0 top-[15vh] z-[81] mx-auto max-h-[82dvh] w-[calc(100vw-24px)] max-w-[560px]",
        props.className)}
    >
      {!inline && <Dialog.Title className="sr-only">{props.placeholder ?? "Search components"}</Dialog.Title>}
      <Panel {...props} />
    </motion.div>
  );
  if (inline) return <AnimatePresence onExitComplete={props.onAfterClose}>{props.open && panel}</AnimatePresence>;
  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Portal forceMount>
        <AnimatePresence onExitComplete={props.onAfterClose}>
          {props.open && (
            <Dialog.Overlay forceMount asChild key="scrim">
              <motion.div className="fixed inset-0 z-[80] bg-[rgba(9,9,11,0.18)]"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={fade}
                exit={{ opacity: 0, transition: exit }} />
            </Dialog.Overlay>
          )}
          {props.open && (
            <Dialog.Content forceMount asChild key="panel" aria-describedby={undefined}
              onPointerDownOutside={props.onPointerDownOutside}
              onOpenAutoFocus={event => {
                event.preventDefault();
                origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                (event.target as HTMLElement).querySelector("input")?.focus({ preventScroll: true });
              }}
              onCloseAutoFocus={event => {
                event.preventDefault();
                if (!props.onAfterClose) origin.current?.focus({ preventScroll: true });
              }}>
              {panel}
            </Dialog.Content>
          )}
        </AnimatePresence>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Panel({ groups, initialPage, initialQuery = "", placeholder = "Search components",
  viewportHeight = 300, onOpenChange, mode, autoFocus, labels }: CommandLauncherProps) {
  const words = { ...LABELS, ...labels };
  const [pages, setPages] = useState(initialPage ? [initialPage] : []);
  const [direction, setDirection] = useState(1);
  const [query, setQuery] = useState(initialQuery);
  const [{ active, sub, keyed, dir }, setPlace] = useState<Place>(START);
  const input = useRef<HTMLInputElement>(null);
  const pointer = useRef({ x: -1, y: -1 });
  const aim = useRef<number | undefined>(undefined);
  const id = useId();
  const reduced = useReducedMotion();
  const page = pages.at(-1);
  const rows = filterGroups(page?.children ?? groups, query);
  const submenu = rows[active]?.item.submenu;
  const move = (next: number, nextSub: number | null = null, byKey = false) => {
    window.clearTimeout(aim.current);
    setPlace((was) => ({ active: next, sub: nextSub, keyed: byKey, dir: next === was.active ? was.dir : next > was.active ? 1 : -1 }));
  };
  useEffect(() => () => window.clearTimeout(aim.current), []);
  const reset = (value = "", focus = true) => {
    setQuery(value);
    window.clearTimeout(aim.current);
    setPlace(START);
    if (focus) input.current?.focus({ preventScroll: true });
  };
  function back() {
    setDirection(-1);
    setPages(pages.slice(0, -1));
    reset();
  }
  function select(item?: CommandItem, focus = true) {
    if (!item) return reset("", focus);
    if (item.children) {
      setDirection(1);
      setPages([...pages, item]);
      reset("", focus);
    } else {
      onOpenChange(false);
      item.onSelect?.();
    }
  }

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-2.5 rounded-[10px] px-3 has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-dl-hairline-strong">
        {page ? (
          <motion.button key={page.id} type="button" onClick={back} aria-label={words.backFrom(page.label)}
            initial={{ opacity: 0, x: reduced ? 0 : 10 }} animate={{ opacity: 1, x: 0 }}
            transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}
            className="group/back dl-focus-ring relative -ml-1.5 flex h-8 max-w-[180px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.06)] pr-3 pl-2 text-sm font-medium transition-[background-color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.1)] motion-safe:active:scale-[.97] after:absolute after:inset-x-0 after:-inset-y-1.5">
            <ArrowLeft size={16} aria-hidden className="shrink-0 transition-transform motion-reduce:transition-none duration-dl-enter ease-dl-enter motion-safe:group-hover/back:-translate-x-0.5" />
            <span className="truncate">{page.label}</span>
          </motion.button>
        ) : <Search size={16} aria-hidden className="shrink-0 text-dl-ink-faint" />}
        <input ref={input} role="combobox" aria-label={placeholder} placeholder={placeholder}
          autoFocus={mode === "inline" && autoFocus} autoComplete="off" aria-expanded="true"
          aria-autocomplete="list" aria-controls={id} aria-activedescendant={sub === null ? `${id}-${active}` : `${id}-sub-${sub}`}
          value={query} onChange={event => reset(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-dl-ink-faint"
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            const inside = sub !== null && submenu ? submenu.length : 0;
            const count = inside || rows.length || 1;
            const step = (by: number) => inside
              ? move(active, (sub! + by + count) % count, true)
              : move((active + by + count) % count, null, true);
            switch (event.key) {
              case "ArrowDown": step(1); break;
              case "ArrowUp": step(-1); break;
              case "ArrowRight":
                if (inside || !submenu?.length || event.currentTarget.selectionEnd !== query.length) return;
                move(active, 0, true);
                break;
              case "ArrowLeft":
                if (inside) move(active, null, true);
                else if (page && !query) back();
                else return;
                break;
              case "Enter": select(inside ? submenu![sub!] : rows[active]?.item); break;
              case "Backspace":
                if (!page || query) return;
                back();
                break;
              case "Escape":
                if (mode !== "inline") return;
                onOpenChange(false);
                break;
              default: return;
            }
            event.preventDefault();
          }} />
        <span aria-live="polite" className="text-xs text-dl-ink-faint tabular-nums">{query && rows.length}</span>
      </div>
      <div className="relative min-h-0 overflow-hidden" style={{ height: viewportHeight }}>
        <AnimatePresence initial={false} custom={direction}>
          <Results key={pages.length} {...{ direction, rows, active, sub, keyed, dir, query, id, select, words }}
            hover={(index, subIndex, event) => {
              const last = pointer.current;
              if (last.x === event.clientX && last.y === event.clientY) return;
              const dx = event.clientX - last.x;
              const dy = Math.abs(event.clientY - last.y);
              pointer.current = { x: event.clientX, y: event.clientY };
              if (subIndex !== null || index === active) return move(index, subIndex);
              if (submenu?.length && last.x >= 0 && dx > dy * 0.6) {
                window.clearTimeout(aim.current);
                aim.current = window.setTimeout(() => move(index), 110);
              } else move(index);
            }}
            settle={() => {
              const { x, y } = pointer.current;
              const row = document.elementFromPoint?.(x, y)?.closest<HTMLElement>("[data-row]");
              if (!row) return;
              const at = Number(row.dataset.row);
              if (row.dataset.sub === undefined) move(at);
              else move(active, at);
            }} />
        </AnimatePresence>
      </div>
      <div className="-mx-1.5 -mb-1.5 flex h-10 shrink-0 items-center justify-between border-t border-dl-hairline px-5 text-xs text-dl-ink-muted max-sm:hidden pointer-coarse:hidden">
        <div className="flex gap-5">
          <Hint keys={["↑", "↓"]} label={words.navigate} />
          <Hint keys={["↵"]} label={words.open} />
          {submenu?.length ? <Hint keys={["→"]} label={words.submenu} /> : null}
        </div>
        {page ? <Hint keys={["⌫"]} label={words.back} /> : <Hint keys={["esc"]} label={words.close} />}
      </div>
    </>
  );
}

interface Place {
  active: number;
  sub: number | null;
  keyed: boolean;
  dir: number;
}
const START: Place = { active: 0, sub: null, keyed: false, dir: 1 };

type Row = ReturnType<typeof filterGroups>[number];
type Hover = (index: number, sub: number | null, event: PointerEvent) => void;
type Select = (item?: CommandItem, focus?: boolean) => void;

interface Shared {
  id: string;
  present: boolean;
  hover: Hover;
  select: Select;
}

const NO_HITS = new Set<number>();
const plain = (item: CommandItem, heading?: string): Row => ({ item, hits: NO_HITS, score: 0, heading, fixed: false });
const headingClass = "relative flex h-[26px] items-center px-2.5 text-xs font-medium text-dl-ink-muted";

function Rows({ rows, start = 0, active, sub, id, present, hover, select }: Shared & {
  rows: Row[];
  start?: number;
  active: number | null;
  sub?: number;
}) {
  return (
    <div className="relative">
      {rows.map(({ item, hits, heading }, i) => {
        const index = start + i;
        const on = active === index;
        const Icon = item.icon;
        return (
          <Fragment key={item.id}>
            {heading && <div className={headingClass}>{heading}</div>}
            <div role="option" id={present ? `${id}${sub === undefined ? "" : "-sub"}-${index}` : undefined}
              aria-selected={on} data-on={on || undefined} data-first={i === 0 || undefined}
              data-row={index} data-sub={sub === undefined ? undefined : ""}
              onMouseDown={e => e.preventDefault()}
              onPointerMove={e => { if (e.pointerType !== "touch") hover(sub ?? index, sub === undefined ? null : index, e); }}
              onClick={event => select(item, event.isTrusted)}
              className={cn("relative flex h-9 cursor-pointer items-center gap-2.5 px-2.5 text-sm transition-colors duration-dl-press ease-dl-press pointer-coarse:h-11",
                on ? "text-dl-ink-primary" : "text-dl-ink-secondary")}>
              {Icon && <Icon size={16} className={cn("shrink-0 transition-colors duration-dl-press ease-dl-press", on ? "text-dl-ink-primary" : "text-dl-ink-muted")} aria-hidden />}
              <span className="min-w-0 flex-1 truncate">
                {hits.size ? item.label.split("").map((char, k) => hits.has(k)
                  ? <strong className="font-semibold text-dl-ink-primary" key={k}>{char}</strong> : char) : item.label}
              </span>
              {item.meta && <span className="max-w-[40%] truncate text-xs text-dl-ink-faint">{item.meta}</span>}
              {(item.children || item.submenu?.length) && <ChevronRight size={14} aria-hidden
                className={cn("text-dl-ink-muted transition-[opacity,translate] motion-reduce:transition-none duration-dl-enter ease-dl-enter",
                  !item.children && cn("max-sm:hidden pointer-coarse:hidden", !on && "-translate-x-1.5 opacity-0"))} />}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

function Column({ pinned = [], lead, rows, active, keyed, resetKey, slide, sub, settle, className, ...shared }: Shared & {
  pinned?: Row[];
  lead?: string;
  rows: Row[];
  active: number | null;
  keyed: boolean;
  resetKey: string;
  slide?: number;
  sub?: number;
  settle: () => void;
  className?: string;
}) {
  const reduced = useReducedMotion() ?? false;
  const zoneRef = useRef<HTMLDivElement>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { wake, reveal, release } = useGlide({ zoneRef, blockRef, listRef, reduced });
  const last = useRef(resetKey);
  useLayoutEffect(() => {
    const fresh = last.current !== resetKey;
    last.current = resetKey;
    if (fresh) release();
    else if (keyed) reveal();
    wake(fresh);
  }, [active, keyed, resetKey, rows.length, wake, reveal, release]);

  const list = <Rows {...shared} rows={rows} start={pinned.length} active={active} sub={sub} />;
  return (
    <div ref={zoneRef} className={cn("relative flex min-h-0 min-w-0 flex-col", className)}>
      <div ref={blockRef} aria-hidden data-highlight style={{ opacity: 0 }}
        className="pointer-events-none absolute inset-x-0 top-0 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.055)] transition-opacity duration-dl-press ease-dl-press" />
      {pinned.length > 0 && <Rows {...shared} rows={pinned} active={active} />}
      {lead && <div className={cn(headingClass, "mt-1.5 shrink-0")}>{lead}</div>}
      <Scroller viewportRef={listRef} resetKey={resetKey} onMoved={wake} onHand={release} onWheelScroll={settle} className="flex-1">
        {slide === undefined ? list : (
          <AnimatePresence mode="popLayout" initial={false} custom={slide}>
            <motion.div key={resetKey} custom={slide}
              variants={{
                from: (dir: number) => ({ opacity: 0, y: reduced ? 0 : dir * 22 }),
                here: { opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } },
                gone: (dir: number) => ({ opacity: 0, y: reduced ? 0 : dir * -14, transition: { duration: 0.11, ease: EASE_EXIT } }),
              }}
              initial="from" animate="here" exit="gone">
              {list}
            </motion.div>
          </AnimatePresence>
        )}
      </Scroller>
    </div>
  );
}

function Results({ rows, active, sub, keyed, dir, direction, id, query, words, select, hover, settle }: Place & {
  rows: Row[];
  direction: number;
  id: string;
  query: string;
  words: CommandLauncherLabels;
  select: Select;
  hover: Hover;
  settle: () => void;
}) {
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const distance = reduced ? 0 : 20;
  const pinned = rows.filter(row => row.fixed);
  const lead = pinned.length ? rows[pinned.length]?.heading : undefined;
  const list = rows.slice(pinned.length).map((row, i) => (lead && i === 0 ? { ...row, heading: undefined } : row));
  const split = rows.some(row => row.item.submenu);
  const open = rows[active]?.item;
  const shared = { id, present, hover, select, settle, keyed };

  return (
    <motion.div role="listbox" aria-label={words.results} id={present ? id : undefined} inert={!present}
      initial={{ opacity: 0, x: direction * distance }} animate={{ opacity: 1, x: 0 }}
      transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER,
        opacity: { delay: T_EXIT / 2, duration: (reduced ? T_EXIT : T_ENTER) - T_EXIT / 2 } }}
      variants={{ leave: (way: number) => ({ opacity: 0, x: -way * distance, transition: { ...exit, opacity: { duration: T_EXIT / 2 } } }) }}
      exit="leave" className={cn("absolute inset-0 grid grid-cols-1 gap-3 p-1.5", split && "sm:grid-cols-2 pointer-coarse:grid-cols-1")}>
      {rows.length ? (
        <>
          <Column {...shared} pinned={pinned} lead={lead} rows={list} active={active} resetKey={query} />
          {split && (
            <Column {...shared} rows={(open?.submenu ?? []).map((item, i) => plain(item, i === 0 ? open?.label : undefined))}
              sub={active} active={sub} resetKey={open?.id ?? ""} slide={dir} className="max-sm:hidden pointer-coarse:hidden" />
          )}
        </>
      ) : (
        <div>
          <div className="truncate px-2 py-6 text-center text-sm text-dl-ink-muted" role="status">{words.empty(query)}</div>
          <Rows {...shared} rows={[plain({ id: "clear", label: words.clear, icon: RotateCcw })]} active={0} select={(_, focus) => select(undefined, focus)} />
        </div>
      )}
    </motion.div>
  );
}
