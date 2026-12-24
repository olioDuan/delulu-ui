"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { Check, ChevronsUpDown, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { T_TRAVEL } from "@/lib/motion-tokens";

export interface Workspace {
  id: string;
  name: string;
}

export interface WorkspaceSwitcherProps {
  workspaces: Workspace[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  /** Called after a valid name is created. The new workspace becomes the current one. */
  onCreate?: (workspace: Workspace) => void;
  /** Past this many workspaces a search box appears above the list. */
  searchAbove?: number;
  className?: string;
}

const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const ENTER = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const PRESS = "cubic-bezier(0.2, 0, 0, 1)";

function Mark({ name, current }: { name: string; current?: boolean }) {
  return (
    <span aria-hidden="true" className={cn(
      "grid size-[26px] shrink-0 place-items-center rounded-[8px] text-[12px] leading-[18px] font-medium transition-colors duration-dl-press",
      current ? "bg-dl-inverse text-dl-ink-inverse" : "bg-dl-subtle text-dl-ink-muted",
    )}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function WorkspaceSwitcher({
  workspaces: initial,
  value: valueProp,
  defaultValue,
  onValueChange,
  onCreate,
  searchAbove = 6,
  className,
}: WorkspaceSwitcherProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const [list, setList] = useState(initial);
  const [inner, setInner] = useState(defaultValue ?? initial[0]?.id);
  const value = valueProp ?? inner;
  const current = list.find(w => w.id === value) ?? list[0];
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const topContent = useRef<HTMLSpanElement>(null);
  const lift = useRef(0);

  const others = list.filter(w => w.id !== current?.id);
  const searchable = list.length > searchAbove;
  const shown = searchable && query.trim()
    ? others.filter(w => w.name.toLowerCase().includes(query.trim().toLowerCase()))
    : others;
  const name = draft.trim();
  const taken = name !== "" && list.some(w => w.name.toLowerCase() === name.toLowerCase());
  const canCreate = name !== "" && !taken;

  const dur = reduced ? "0ms" : `${Math.round(T_TRAVEL * 1000)}ms`;
  const fade = reduced ? "0ms" : "240ms";
  const press = reduced ? "0ms" : "140ms";

  function close(returnFocus = false) {
    setOpen(false);
    setCreating(false);
    setDraft("");
    setQuery("");
    setHot(null);
    if (returnFocus && root.current?.contains(document.activeElement)) trigger.current?.focus();
  }

  function pick(id: string, row?: HTMLElement | null) {
    if (id !== current?.id) {
      lift.current = row && trigger.current ? row.offsetTop - trigger.current.offsetTop : 0;
      if (valueProp === undefined) setInner(id);
      onValueChange?.(id);
    }
    close(true);
  }

  useLayoutEffect(() => {
    const from = lift.current;
    lift.current = 0;
    if (!from || reduced || !topContent.current?.animate) return;
    topContent.current.animate(
      [{ transform: `translateY(${from}px)` }, { transform: "translateY(0)" }],
      { duration: T_TRAVEL * 1000, easing: TRAVEL },
    );
  }, [current?.id, reduced]);

  function submit() {
    if (!canCreate) return;
    const made = { id: `${slug(name) || "workspace"}-${list.length + 1}`, name };
    setList(prev => [...prev, made]);
    if (valueProp === undefined) setInner(made.id);
    onValueChange?.(made.id);
    onCreate?.(made);
    close(true);
  }

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function onRootKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      if (creating) {
        setCreating(false);
        setDraft("");
      } else close(true);
    }
  }

  function onListKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-nav]:not([inert] *)") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (!items.length) return;
    event.preventDefault();
    const next = event.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next].focus();
  }

  if (!current) return null;
  const rowBase = "relative flex h-[42px] w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[14px] leading-5 text-dl-ink-primary outline-none dl-focus-ring";
  const stagger = (i: number): CSSProperties => ({
    opacity: open ? 1 : 0,
    transform: open ? "none" : "translateY(-4px)",
    transition: `opacity ${fade} ${ENTER} ${open ? i * 25 : 0}ms, transform ${fade} ${ENTER} ${open ? i * 25 : 0}ms`,
  });

  return (
    <div ref={root} onKeyDown={onRootKeyDown}
      onBlur={event => { if (open && !creating && !event.currentTarget.contains(event.relatedTarget)) close(); }}
      className={cn("relative h-[50px] w-[240px] max-w-full font-sans", className)}>
      <div
        data-open={open ? "" : undefined}
        className={cn(
          "absolute inset-x-0 top-0 rounded-[14px] bg-dl-canvas p-1 shadow-dl-border-rest",
          "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:opacity-0 after:shadow-dl-overlay-float",
          "after:transition-opacity data-[open]:after:opacity-100",
          open && "z-10",
        )}
        style={{ ["--tw-duration" as string]: dur }}
      >
        <button
          ref={trigger}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${uid}-list`}
          onClick={event => {
            if (open) return close(true);
            setOpen(true);
            if (event.nativeEvent.isTrusted) {
              requestAnimationFrame(() => root.current?.querySelector<HTMLElement>("[data-nav]:not([inert] *)")?.focus());
            }
          }}
          onPointerMove={() => setHot("top")}
          onPointerLeave={() => setHot(null)}
          className={cn(rowBase, "cursor-pointer", hot === "top" && !open && "bg-dl-subtle")}
        >
          <span ref={topContent} className="flex min-w-0 flex-1 items-center gap-2.5">
            <Mark name={current.name} current />
            <span className="min-w-0 flex-1 truncate font-medium">{current.name}</span>
          </span>
          <span aria-hidden="true" className="relative size-[15px] shrink-0 text-dl-ink-muted">
            <ChevronsUpDown className="absolute inset-0 m-auto size-3.5" style={{ opacity: open ? 0 : 1, transition: `opacity ${press} ${PRESS}` }} />
            <Check className="absolute inset-0 size-[15px] text-dl-ink-primary" strokeWidth={2} style={{ opacity: open ? 1 : 0, transition: `opacity ${press} ${PRESS}` }} />
          </span>
        </button>

        <div
          id={`${uid}-list`}
          className="grid"
          style={{ gridTemplateRows: open ? "1fr" : "0fr", transition: `grid-template-rows ${dur} ${TRAVEL}` }}
          inert={!open}
          aria-hidden={!open}
        >
          <div className="min-h-0 overflow-hidden">
            {searchable && (
              <div className="relative mt-1 mb-0.5" style={stagger(0)}>
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-dl-ink-muted" />
                <input
                  data-nav=""
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Search workspaces"
                  aria-label="Search workspaces"
                  className="dl-focus-ring h-8 w-full rounded-[10px] bg-dl-subtle pr-3 pl-8 text-[13px] text-dl-ink-primary outline-none placeholder:text-dl-ink-muted"
                />
              </div>
            )}
            <div
              role="listbox"
              aria-label="Workspaces"
              onKeyDown={onListKeyDown}
              className={cn(searchable && "max-h-[220px] overflow-y-auto")}
              style={searchable ? { maskImage: "linear-gradient(to bottom, transparent, #000 8px, #000 calc(100% - 16px), transparent)" } : undefined}
            >
              {shown.map((workspace, i) => (
                <div key={workspace.id} style={stagger(i + 1)}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    data-nav=""
                    onClick={event => pick(workspace.id, event.currentTarget)}
                    onPointerMove={() => setHot(workspace.id)}
                    onPointerLeave={() => setHot(null)}
                    className={cn(rowBase, "cursor-pointer hover:bg-dl-subtle", hot === workspace.id && "bg-dl-subtle")}
                  >
                    <Mark name={workspace.name} />
                    <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                  </button>
                </div>
              ))}
              {searchable && shown.length === 0 && (
                <p className="px-3 py-2.5 text-[13px] text-dl-ink-muted">No workspace matches</p>
              )}
            </div>

            <div style={stagger(shown.length + 1)}>
              {creating ? (
                <div className="flex h-[42px] items-center gap-2 rounded-[10px] bg-dl-subtle pr-1.5 pl-3">
                  <input
                    data-nav=""
                    value={draft}
                    onChange={event => setDraft(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        submit();
                      }
                    }}
                    placeholder="Workspace name"
                    aria-label="Workspace name"
                    aria-invalid={taken}
                    aria-describedby={taken ? `${uid}-error` : undefined}
                    maxLength={40}
                    className="min-w-0 flex-1 bg-transparent text-[14px] leading-5 font-medium text-dl-ink-primary outline-none placeholder:font-normal placeholder:text-dl-ink-faint"
                  />
                  <button
                    type="button"
                    disabled={!canCreate}
                    onClick={submit}
                    className="dl-focus-ring h-[30px] shrink-0 cursor-pointer rounded-[10px] bg-dl-inverse px-3.5 text-[14px] leading-5 font-medium text-dl-ink-inverse outline-none disabled:cursor-default disabled:bg-transparent disabled:text-dl-ink-faint"
                  >
                    Create
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-nav=""
                  onClick={event => {
                    setCreating(true);
                    if (event.nativeEvent.isTrusted) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('input[aria-label="Workspace name"]')?.focus());
                  }}
                  onPointerMove={() => setHot("create-row")}
                  onPointerLeave={() => setHot(null)}
                  className={cn(rowBase, "cursor-pointer text-dl-ink-muted hover:bg-dl-subtle", hot === "create-row" && "bg-dl-subtle")}
                >
                  <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center"><Plus className="size-4" /></span>
                  <span className="min-w-0 flex-1 truncate">Create workspace</span>
                </button>
              )}
              <div className="grid" inert={!(creating && taken)} aria-hidden={!(creating && taken)} style={{ gridTemplateRows: creating && taken ? "1fr" : "0fr", transition: `grid-template-rows ${dur} ${TRAVEL}` }}>
                <p id={`${uid}-error`} role={creating && taken ? "alert" : undefined} className="min-h-0 overflow-hidden px-3 text-[12.5px] leading-[18px] text-dl-danger">
                  <span className="block py-1.5">That name is taken</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
