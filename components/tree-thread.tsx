"use client";

import {
  useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_TRAVEL,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface TreeThreadItem {
  name: string;
  children?: readonly TreeThreadItem[];
  open?: boolean;
}

export interface TreeThreadProps {
  items?: readonly TreeThreadItem[];
  /** Called with the slash-joined path when a new file is named and settled. */
  onCreate?: (path: string) => void;
  "aria-label"?: string;
}

export const DEFAULT_TREE_ITEMS: readonly TreeThreadItem[] = [
  {
    name: "src", open: true,
    children: [{ name: "app", children: [{ name: "page.tsx" }] }, { name: "index.ts" }],
  },
  { name: "readme.md" },
];

const ROW = 36;
const BOX = 34;
const INDENT = 26;
const PAD_X = 12;
const WIDTH = 220;
const MIN_HEIGHT = 242;
const LINE_BASE = 100;
const NAME_MAX = 12;
const GAP_BELOW = 14;
const PLUS_BELOW = 22;
const LINE_TOP = 30;
const PLUS_ICON_X = INDENT + 2 + 9 - 11.75;

interface N {
  id: string; name: string; folder: boolean; open: boolean;
  draft: boolean;
  gone: boolean;
  fresh: boolean;
  kids: N[];
}
interface Row { n: N; depth: number; y: number; visible: boolean; parent: string | null; ancestors: string[] }
interface Wave {
  enter: Record<string, number>; exit: Record<string, number>; nIn: number; nOut: number;
  lag: number;
}

const NO_WAVE: Wave = { enter: {}, exit: {}, nIn: 0, nOut: 0, lag: 0 };

export function buildTree(items: readonly TreeThreadItem[], parent = ""): N[] {
  return items.map(item => {
    const id = parent ? `${parent}/${item.name}` : item.name;
    return {
      id, name: item.name, folder: !!item.children, open: !!item.children && !!item.open,
      draft: false, gone: false, fresh: false, kids: item.children ? buildTree(item.children, id) : [],
    };
  });
}

export function layoutTree(tree: readonly N[]) {
  const rows: Row[] = [];
  const tips: Record<string, number> = {};
  let y = 0;
  const walk = (list: readonly N[], depth: number, parent: string | null, ancestors: string[], show: boolean) => {
    for (const n of list) {
      const visible = show && !n.gone;
      rows.push({ n, depth, y, visible, parent, ancestors });
      if (!n.gone) y += ROW;
      if (n.folder) {
        const start = y;
        const open = visible && n.open;
        walk(n.kids, depth + 1, n.id, [...ancestors, n.id], open);
        if (!open) y = start;
        else {
          tips[n.id] = y - ROW + BOX / 2 + PLUS_BELOW;
          y += GAP_BELOW;
        }
      }
    }
  };
  walk(tree, 0, null, [], true);
  const drafts: Record<string, number> = {};
  let count = 0;
  for (const row of rows) {
    if (!row.visible) continue;
    count++;
    if (row.n.draft && row.parent) drafts[row.parent] = row.y + BOX / 2;
  }
  const open = (row: Row) => row.visible && row.n.folder && row.n.open && tips[row.n.id] !== undefined;
  const lineLen = (row: Row) => (open(row) ? (drafts[row.n.id] ?? tips[row.n.id]) - (row.y + LINE_TOP) : 0);
  const plus = (row: Row) => ({
    y: lineLen(row),
    rest: open(row) && drafts[row.n.id] !== undefined ? drafts[row.n.id] - ROW + PLUS_BELOW - (row.y + LINE_TOP) : lineLen(row),
    drafting: open(row) && drafts[row.n.id] !== undefined,
  });
  return { rows, count, lineLen, plus, height: Math.max(0, y - (ROW - BOX)) };
}

function diff(prev: readonly Row[], next: readonly Row[]): Wave {
  const was = new Set(prev.filter(r => r.visible).map(r => r.n.id));
  const now = new Set(next.filter(r => r.visible).map(r => r.n.id));
  const enter: Record<string, number> = {};
  let nIn = 0;
  for (const r of next) if (r.visible && !was.has(r.n.id)) enter[r.n.id] = nIn++;
  const leaving = prev.filter(r => r.visible && !now.has(r.n.id));
  const exit: Record<string, number> = {};
  leaving.forEach((r, i) => { exit[r.n.id] = leaving.length - 1 - i; });
  return { enter, exit, nIn, nOut: leaving.length, lag: 0 };
}

const mapTree = (tree: N[], id: string, fn: (n: N) => N): N[] =>
  tree.map(n => (n.id === id ? fn(n) : n.folder ? { ...n, kids: mapTree(n.kids, id, fn) } : n));
const find = (tree: readonly N[], id: string): N | undefined => {
  for (const n of tree) {
    if (n.id === id) return n;
    const hit = find(n.kids, id);
    if (hit) return hit;
  }
};
const hasDraft = (tree: readonly N[]): boolean => tree.some(n => (n.draft && !n.gone) || hasDraft(n.kids));
const purge = (tree: N[]): N[] => tree.filter(n => !n.gone).map(n => (n.folder ? { ...n, kids: purge(n.kids) } : n));
const anyGone = (tree: readonly N[]): boolean => tree.some(n => n.gone || anyGone(n.kids));

interface State {
  tree: N[]; wave: Wave; selected: string | null; active: string | null;
  jump: boolean;
  phase: { kind: "add" | "settle"; folder: string; early?: boolean } | null;
  clash: { id: string; tick: number } | null;
  say: string; seq: number;
}
type Action =
  | { type: "toggle"; id: string; open?: boolean }
  | { type: "add"; id: string }
  | { type: "type"; id: string; name: string }
  | { type: "commit"; id: string; early?: boolean }
  | { type: "cancel"; id: string; early?: boolean }
  | { type: "clash"; id: string }
  | { type: "select"; id: string }
  | { type: "activate"; id: string }
  | { type: "purge" }
  | { type: "reset"; initial: Map<string, boolean> };

const clean = (name: string) => name.replace(/[\\/]/g, "").replace(/^\s+/, "").slice(0, NAME_MAX);

function withTree(state: State, tree: N[], patch: Partial<State> = {}): State {
  return { ...state, ...patch, tree, wave: diff(layoutTree(state.tree).rows, layoutTree(tree).rows) };
}

function treeReducer(state: State, action: Action): State {
  switch (action.type) {
    case "toggle": {
      const n = find(state.tree, action.id);
      if (!n?.folder) return state;
      const open = action.open ?? !n.open;
      if (open === n.open) return state;
      const tree = mapTree(state.tree, n.id, f => ({ ...f, open }));
      const hidden = state.active?.startsWith(`${n.id}/`) && !open;
      const next = withTree(state, tree, {
        say: `${n.name} ${open ? "expanded" : "collapsed"}`, active: hidden ? n.id : state.active, phase: null,
      });
      return !open && !hasDraft(state.tree) ? { ...next, wave: { ...next.wave, lag: PLUS_OUT } } : next;
    }
    case "add": {
      const folder = find(state.tree, action.id);
      if (!folder?.folder || hasDraft(state.tree)) return state;
      const id = `new-${state.seq}`;
      const draft: N = { id, name: "", folder: false, open: false, draft: true, gone: false, fresh: true, kids: [] };
      const tree = mapTree(state.tree, folder.id, f => ({ ...f, open: true, kids: [...f.kids, draft] }));
      return withTree(state, tree, {
        seq: state.seq + 1, active: id, say: `New file in ${folder.name}`, phase: { kind: "add", folder: folder.id }, clash: null,
      });
    }
    case "type":
      return { ...state, tree: mapTree(state.tree, action.id, n => (n.draft ? { ...n, name: clean(action.name) } : n)) };
    case "commit": {
      const n = find(state.tree, action.id);
      const name = n?.name.trim();
      if (!n?.draft || !name) return state;
      const parent = layoutTree(state.tree).rows.find(r => r.n.id === n.id)?.parent ?? null;
      const tree = mapTree(state.tree, n.id, f => ({ ...f, name, draft: false }));
      return {
        ...state, tree, wave: NO_WAVE, selected: n.id, active: n.id, jump: state.selected === null,
        phase: parent ? { kind: "settle", folder: parent, early: action.early } : null, clash: null, say: `Created ${name}`,
      };
    }
    case "cancel": {
      const n = find(state.tree, action.id);
      if (!n || n.gone) return state;
      const row = layoutTree(state.tree).rows.find(r => r.n.id === n.id);
      const tree = mapTree(state.tree, n.id, f => ({ ...f, gone: true, draft: false }));
      return withTree(state, tree, {
        active: state.active === n.id ? row?.parent ?? null : state.active, say: "Cancelled",
        phase: row?.parent ? { kind: "settle", folder: row.parent, early: action.early } : null, clash: null,
      });
    }
    case "clash": {
      const say = state.say === "Name already exists" ? "Name already exists\u200b" : "Name already exists";
      return { ...state, clash: { id: action.id, tick: (state.clash?.tick ?? 0) + 1 }, say };
    }
    case "select":
      return state.selected === action.id ? { ...state, active: action.id }
        : { ...state, selected: action.id, active: action.id, jump: state.selected === null };
    case "activate":
      return state.active === action.id ? state : { ...state, active: action.id };
    case "purge":
      return anyGone(state.tree) ? { ...state, tree: purge(state.tree), wave: NO_WAVE } : state;
    case "reset": {
      const restore = (list: N[]): N[] => list.map(n => n.fresh
        ? { ...n, gone: true, draft: false }
        : { ...n, open: action.initial.get(n.id) ?? n.open, kids: restore(n.kids) });
      const tree = restore(state.tree);
      return withTree(state, tree, { selected: null, active: null, say: "", phase: null, clash: null });
    }
  }
}

function init(items: readonly TreeThreadItem[]): State {
  return {
    tree: buildTree(items), wave: NO_WAVE, selected: null, active: null, jump: false, phase: null, clash: null, say: "", seq: 0,
  };
}
function openMap(items: readonly TreeThreadItem[], parent = "", into = new Map<string, boolean>()) {
  for (const item of items) {
    const id = parent ? `${parent}/${item.name}` : item.name;
    if (item.children) { into.set(id, !!item.open); openMap(item.children, id, into); }
  }
  return into;
}

const FOLDER = "M15 15a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 15 4.5H9.075a1.5 1.5 0 0 1-1.268-.675L7.2 2.925a1.5 1.5 0 0 0-1.253-.675H3A1.5 1.5 0 0 0 1.5 3.75v9.75A1.5 1.5 0 0 0 3 15h12Z";
const FILE = "M11.25 1.5H4.5A1.5 1.5 0 0 0 3 3v12a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 15 15V5.25L11.25 1.5Z";

function Glyph({ children, className, style }: { children: React.ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth="1.425" strokeLinecap="round" strokeLinejoin="round"
      className={`absolute inset-0 ${className ?? ""}`} style={style}>{children}</svg>
  );
}

const EXT_COLORS: Record<string, string> = {
  css: "#7c5cd6", scss: "#7c5cd6", ts: "#3a78c8", tsx: "#3a78c8", js: "#c99412", jsx: "#c99412",
  json: "#2e9c6b", html: "#db5b2b", svg: "#e0791f",
};
export const extensionColor = (name: string) => EXT_COLORS[name.slice(name.lastIndexOf(".") + 1).toLowerCase()];

const ms = (s: number) => `${Math.round(s * 1000)}ms`;
const bezier = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;
const ENTER = bezier(EASE_ENTER);
const EXIT = bezier(EASE_EXIT);
const TRAVEL = bezier(EASE_TRAVEL);
const ENTER_LAG = 90;
const STEP_IN = 55;
const STEP_OUT = 32;
const SLIDE = 14;
const MICRO = "var(--dl-motion-micro-ease)";
const PLUS_OUT = Math.round(T_EXIT * 1000);
const DRAFT_DOWN = T_TRAVEL * 0.4;
const DRAFT_SIDE = T_TRAVEL - DRAFT_DOWN;
const SHAKE_MS = 300;
const clock = () => performance.now();

interface RowProps {
  row: Row; wave: Wave; reduce: boolean; selected: boolean; tabbable: boolean;
  taken: boolean; autoFocus: boolean; clashTick: number;
  setRef: (id: string, el: HTMLElement | null) => void;
  onToggle: () => void; onSelect: () => void;
  onType: (name: string) => void; onCommit: () => void; onClash: () => void; onCancel: (focus: boolean) => void;
  onFocus: () => void;
}

function TreeRow({
  row, wave, reduce, selected, tabbable, taken, autoFocus, clashTick, setRef,
  onToggle, onSelect, onType, onCommit, onClash, onCancel, onFocus,
}: RowProps) {
  const { n, depth } = row;
  const slider = useRef<HTMLDivElement>(null);
  const first = useRef({ fresh: n.fresh });
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<HTMLSpanElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const caretBox = useRef<HTMLSpanElement>(null);
  const flash = useRef<SVGSVGElement>(null);
  const [caretAt, setCaretAt] = useState(0);
  const followCaret = useCallback(() => {
    const el = input.current;
    if (el) setCaretAt((el.selectionDirection === "backward" ? el.selectionStart : el.selectionEnd) ?? el.value.length);
  }, []);
  useLayoutEffect(() => { followCaret(); }, [n, followCaret]);
  useLayoutEffect(() => {
    const [mark, bar] = [icon.current, caretBox.current];
    if (!first.current.fresh || !mark || !bar || typeof mark.animate !== "function") return;
    const shown = mark.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: DRAFT_SIDE * 1000, delay: DRAFT_DOWN * 1000, easing: ENTER, fill: "backwards" });
    const typing = bar.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: T_ENTER * 1000, delay: T_TRAVEL * 1000, easing: ENTER, fill: "backwards" });
    return () => { shown.cancel(); typing.cancel(); };
  }, []);
  useEffect(() => {
    const [el, mark] = [slider.current, flash.current];
    if (!clashTick || !el || typeof el.animate !== "function") return;
    const runs = [
      mark?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }],
        { duration: SHAKE_MS, easing: "ease-in-out" }),
      reduce ? undefined : el.animate(
        [0, 4, -4, 4, -4, 0].map(x => ({ transform: `translateX(${x}px)` })),
        { duration: SHAKE_MS, easing: "ease-in-out" },
      ),
    ];
    return () => runs.forEach(run => run?.cancel());
  }, [clashTick, reduce]);
  useEffect(() => {
    if (autoFocus && n.draft) input.current?.focus({ preventScroll: true });
  }, [autoFocus, n.draft]);
  useEffect(() => {
    const el = caret.current;
    if (!n.draft || reduce || !el || typeof el.animate !== "function") return;
    const blink = el.animate(
      [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0, offset: 0.56 }, { opacity: 0 }],
      { duration: 1100, iterations: Infinity },
    );
    return () => blink.cancel();
  }, [n.draft, reduce, caretAt]);

  const visible = row.visible;
  const k = wave.enter[n.id] ?? 0;
  const x = wave.exit[n.id] ?? 0;
  const lag = wave.lag;
  const slide = reduce ? 0 : SLIDE;
  const both = (timing: string) => (reduce ? `opacity ${timing}` : `opacity ${timing}, transform ${timing}`);
  const slideStyle: CSSProperties = visible
    ? {
      opacity: 1, transform: "translateX(0)",
      transition: both(`${ms(T_ENTER)} ${ENTER} ${ENTER_LAG + k * STEP_IN}ms`),
    }
    : {
      opacity: 0, transform: `translateX(${-slide}px)`,
      transition: both(`${ms(T_EXIT)} ${EXIT} ${lag + 20 + x * STEP_OUT}ms`),
    };
  const fade = (on: boolean, delay = 0): CSSProperties => ({
    opacity: on ? 1 : 0, transition: `opacity ${ms(on ? T_ENTER : T_EXIT)} ${on ? ENTER : EXIT} ${on ? delay : 0}ms`,
  });

  const left = INDENT * depth;
  const emph = selected || n.draft;
  const color = extensionColor(n.name);
  const settled = !n.draft;

  return (
    <div className="absolute top-0 left-0 pointer-events-none" style={{
      width: WIDTH, height: BOX, transform: `translateY(${row.y}px)`,
      transition: `transform ${ms(T_TRAVEL)} ${TRAVEL} ${lag}ms`,
    }}>
      <div ref={el => setRef(n.id, el)} role="treeitem" data-tt-id={n.id}
        aria-level={depth + 1} aria-expanded={n.folder ? n.open : undefined} aria-selected={selected}
        aria-hidden={!visible || undefined} inert={!visible} tabIndex={tabbable && visible ? 0 : -1}
        className={`group absolute inset-0 outline-none select-none ${visible ? "pointer-events-auto cursor-pointer" : ""}`}
        onClick={() => {
          if (n.draft) { input.current?.focus({ preventScroll: true }); return; }
          if (n.folder) onToggle(); else onSelect();
        }}
        onFocus={event => { if (event.target === event.currentTarget) onFocus(); }}>
        <div ref={slider} className="absolute inset-0" style={slideStyle}>
          <span aria-hidden="true" className="pointer-events-none absolute top-0 h-[34px] w-[150px] rounded-[14px] opacity-0 shadow-[var(--dl-focus-ring)] group-focus-visible:opacity-100"
            style={{ left: left - 8 }} />
          <span ref={icon} aria-hidden="true" className="absolute top-2 size-[18px]" style={{ left: left + 2 }}>
            {n.folder ? (
              <>
                <Glyph className="text-dl-ink-primary" style={fade(!n.open)}><path d={FOLDER} /></Glyph>
                <Glyph className="text-dl-ink-primary" style={fade(n.open)}><path d={FOLDER} fill="currentColor" /></Glyph>
              </>
            ) : (
              <>
                <Glyph className="text-dl-ink-faint"><path d={FILE} /><path d="M10.5 1.5v3.75H15" /></Glyph>
                <Glyph className="text-dl-ink-muted" style={fade(settled)}><path d={FILE} /><path d="M10.5 1.5v3.75H15" /></Glyph>
                {color && (
                  <Glyph style={{ color, ...fade(settled && n.fresh, 90) }}><path d={FILE} /><path d="M10.5 1.5v3.75H15" /></Glyph>
                )}
                <svg ref={flash} data-clash-flash="" aria-hidden="true" viewBox="0 0 18 18" width="18" height="18" fill="none"
                  stroke="currentColor" strokeWidth="1.425" strokeLinecap="round" strokeLinejoin="round"
                  className="absolute inset-0 text-dl-ink-primary opacity-0"><path d={FILE} /><path d="M10.5 1.5v3.75H15" /></svg>
              </>
            )}
          </span>
          <span className="absolute top-[5px] whitespace-nowrap" style={{ left: left + 30 }}>
            <span className="relative block">
              <span className={`block whitespace-pre ${n.folder ? "text-dl-ink-primary" : "text-dl-ink-secondary"}`}>{n.name || "\u200b"}</span>
              <span aria-hidden="true" className={`absolute inset-0 whitespace-pre text-dl-ink-primary ${n.folder ? "font-semibold" : ""}`}
                style={fade(n.folder ? n.open : emph)}>{n.name}</span>
              {n.fresh && (
                <span ref={caretBox} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 whitespace-pre" style={fade(n.draft)}>
                  <span data-caret-before="" className="invisible">{n.name.slice(0, caretAt)}</span>
                  <span className="absolute top-0.5 left-full -ml-px h-5 w-0.5">
                    <span ref={caret} className="block size-full rounded-[1px] bg-dl-inverse" />
                  </span>
                </span>
              )}
              {n.draft && (
                <input ref={input} aria-label="New file name" aria-invalid={taken || undefined}
                  value={n.name} maxLength={NAME_MAX} spellCheck={false} autoComplete="off" autoCapitalize="off"
                  className="absolute inset-0 size-full min-w-0 bg-transparent text-transparent caret-transparent outline-none"
                  onChange={event => onType(event.target.value)}
                  onSelect={followCaret}
                  onBlur={() => { if (!n.name.trim()) onCancel(false); }}
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                      if (taken) onClash();
                      else if (n.name.trim()) onCommit();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      onCancel(document.activeElement === event.currentTarget);
                    } else event.stopPropagation();
                  }} />
              )}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

export function TreeThread({ items = DEFAULT_TREE_ITEMS, onCreate, "aria-label": label = "Files" }: TreeThreadProps) {
  const reduce = useReducedMotion();
  const [state, dispatch] = useReducer(treeReducer, items, init);
  const [focusDraft, setFocusDraft] = useState(false);
  const refs = useRef(new Map<string, HTMLElement>());
  const initial = useRef(openMap(items));
  const viaKey = useRef(false);
  const addedAt = useRef(-Infinity);
  const latest = useRef(state);
  useEffect(() => { latest.current = state; });

  const { rows, lineLen, plus, height: content } = layoutTree(state.tree);
  const visibleRows = rows.filter(r => r.visible);
  const height = Math.max(MIN_HEIGHT, content);
  const offset = (height - content) / 2;
  const tabId = visibleRows.some(r => r.n.id === state.active) ? state.active : visibleRows[0]?.n.id;
  const draftOpen = hasDraft(state.tree);
  const selectedRow = rows.find(r => r.n.id === state.selected);
  const { wave, phase } = state;
  const grow = wave.nIn >= wave.nOut;
  const lag = wave.lag;

  useEffect(() => {
    if (!anyGone(state.tree)) return;
    const timer = setTimeout(() => dispatch({ type: "purge" }), 900);
    return () => clearTimeout(timer);
  }, [state.tree]);

  const threadTiming = (row: Row) => {
    if (phase?.folder === row.n.id && phase.kind === "add") return `${ms(DRAFT_DOWN)} ${TRAVEL}`;
    if (phase?.folder === row.n.id && phase.kind === "settle") return `${ms(T_MICRO)} ${MICRO}`;
    return grow
      ? `${ms((ENTER_LAG + 120 + wave.nIn * STEP_IN) / 1000)} ${ENTER} ${lag}ms`
      : `${ms(T_EXIT + wave.nOut * STEP_OUT / 1000)} ${EXIT} ${lag}ms`;
  };
  const plusDelay = grow && wave.nIn > 0 && phase === null ? ENTER_LAG + 120 + wave.nIn * STEP_IN : 0;

  const setRef = (id: string, el: HTMLElement | null) => {
    if (el) refs.current.set(id, el); else refs.current.delete(id);
  };
  const focusRow = (id: string | null | undefined) => { if (id) refs.current.get(id)?.focus({ preventScroll: true }); };
  const pathOf = (row: Row) => [...row.ancestors.map(id => find(state.tree, id)!.name), row.n.name].join("/");

  function add(id: string, focus: boolean, key = false) {
    if (hasDraft(latest.current.tree)) return;
    viaKey.current = key;
    addedAt.current = clock();
    setFocusDraft(focus);
    dispatch({ type: "add", id });
  }
  const early = () => clock() - addedAt.current < T_TRAVEL * 1000;
  function commit(row: Row) {
    const n = find(latest.current.tree, row.n.id);
    if (!n?.draft || !n.name.trim()) return;
    dispatch({ type: "commit", id: n.id, early: early() });
    onCreate?.(pathOf({ ...row, n: { ...n, name: n.name.trim() } }));
    if (viaKey.current) queueMicrotask(() => focusRow(n.id));
  }
  function cancel(row: Row, focus: boolean) {
    dispatch({ type: "cancel", id: row.n.id, early: early() });
    if (focus && viaKey.current) focusRow(row.parent);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const id = (event.target as HTMLElement).closest<HTMLElement>("[data-tt-id]")?.dataset.ttId;
    const at = visibleRows.findIndex(r => r.n.id === id);
    if (at < 0) return;
    const row = visibleRows[at];
    const go = (next: Row | undefined) => {
      event.preventDefault();
      if (!next) return;
      dispatch({ type: "select", id: next.n.id });
      focusRow(next.n.id);
    };
    switch (event.key) {
      case "ArrowDown": return go(visibleRows[at + 1]);
      case "ArrowUp": return go(visibleRows[at - 1]);
      case "Home": return go(visibleRows[0]);
      case "End": return go(visibleRows[visibleRows.length - 1]);
      case "ArrowRight":
        if (row.n.folder && !row.n.open) { event.preventDefault(); dispatch({ type: "toggle", id: row.n.id, open: true }); }
        else if (row.n.folder) go(visibleRows[at + 1]?.parent === row.n.id ? visibleRows[at + 1] : undefined);
        else event.preventDefault();
        return;
      case "ArrowLeft":
        if (row.n.folder && row.n.open) { event.preventDefault(); dispatch({ type: "toggle", id: row.n.id, open: false }); }
        else go(visibleRows.find(r => r.n.id === row.parent));
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (row.n.draft) return;
        if (row.n.folder) dispatch({ type: "toggle", id: row.n.id }); else dispatch({ type: "select", id: row.n.id });
        return;
      case "n":
      case "N": {
        const folder = row.n.folder ? row : visibleRows.find(r => r.n.id === row.parent);
        if (!folder) return;
        event.preventDefault();
        add(folder.n.id, true, true);
      }
    }
  }

  const clashWith = (row: Row) => visibleRows.find(r =>
    r.parent === row.parent && r.n.id !== row.n.id && r.n.name === row.n.name.trim());
  const pill = selectedRow ?? rows[0];
  const pillShown = !!selectedRow && selectedRow.visible;

  return (
    <div data-tree-thread="" onReset={() => dispatch({ type: "reset", initial: initial.current })}
      className="relative font-sans text-base leading-6 font-medium text-dl-ink-primary" style={{ width: WIDTH + PAD_X * 2, height }}>
      <div role="tree" aria-label={label} onKeyDown={onKeyDown} className="absolute inset-0">
        <div className="absolute top-0 bottom-0" style={{
          left: PAD_X, width: WIDTH, transform: `translateY(${offset}px)`, transition: `transform ${ms(T_TRAVEL)} ${TRAVEL}`,
        }}>
          {rows.filter(r => r.n.folder).map(row => {
            const len = lineLen(row);
            return (
              <div key={row.n.id} aria-hidden="true" className="pointer-events-none absolute top-0 left-0" style={{
                transform: `translate(${INDENT * row.depth + 11}px, ${row.y + LINE_TOP}px)`,
                transition: `transform ${ms(T_TRAVEL)} ${TRAVEL} ${lag}ms`,
              }}>
                <div className="h-[100px] w-[1.5px] origin-top rounded-[1px] bg-dl-hairline-strong" style={{
                  transform: `scaleY(${len / LINE_BASE})`, opacity: len > 0 ? 1 : 0,
                  transition: reduce ? `opacity ${ms(T_ENTER)} ${ENTER}` : `transform ${threadTiming(row)}`,
                }} />
              </div>
            );
          })}
          <div aria-hidden="true" className="pointer-events-none absolute top-0 left-0" style={{
            transform: `translate(${INDENT * pill.depth - 8}px, ${pill.y}px)`,
            transition: state.jump ? "none" : `transform ${ms(T_TRAVEL)} ${TRAVEL} ${lag}ms`,
          }}>
            <div className="h-[34px] w-[150px] rounded-[14px] bg-dl-canvas shadow-[0_8px_22px_rgb(0_0_0/0.08),inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]" style={{
              opacity: pillShown ? 1 : 0, transform: `scale(${pillShown || reduce ? 1 : 0.96})`,
              transition: pillShown
                ? `opacity ${ms(T_ENTER)} ${ENTER} 90ms, transform ${ms(T_ENTER)} ${ENTER} 90ms`
                : `opacity ${ms(T_EXIT)} ${EXIT}, transform ${ms(T_EXIT)} ${EXIT}`,
            }} />
          </div>
          {rows.map(row => (
            <TreeRow key={row.n.id} row={row} wave={wave} reduce={reduce}
              selected={state.selected === row.n.id} tabbable={tabId === row.n.id} autoFocus={focusDraft}
              taken={row.n.draft && !!row.n.name.trim() && !!clashWith(row)}
              clashTick={state.clash?.id === row.n.id ? state.clash.tick : 0}
              setRef={setRef}
              onToggle={() => dispatch({ type: "toggle", id: row.n.id })}
              onSelect={() => dispatch({ type: "select", id: row.n.id })}
              onType={name => dispatch({ type: "type", id: row.n.id, name })}
              onCommit={() => commit(row)} onCancel={focus => cancel(row, focus)}
              onClash={() => { const hit = clashWith(row); if (hit) dispatch({ type: "clash", id: hit.n.id }); }}
              onFocus={() => dispatch({ type: "activate", id: row.n.id })} />
          ))}
          {rows.filter(r => r.n.folder).map(row => {
            const { y, rest, drafting } = plus(row);
            const shown = row.visible && row.n.open && lineLen(row) > 0 && !draftOpen;
            const back = shown && phase?.kind === "settle" && phase.folder === row.n.id && !!phase.early && !reduce;
            const scale = reduce || shown ? 1 : 0;
            return (
              <div key={row.n.id} className="pointer-events-none absolute top-0 left-0" style={{
                transform: `translate(${INDENT * row.depth + 11}px, ${row.y + LINE_TOP}px)`,
                transition: `transform ${ms(T_TRAVEL)} ${TRAVEL} ${lag}ms`,
              }}>
                <div style={{
                  transform: `translateY(${reduce && drafting ? rest : y}px)`,
                  transition: !shown && !drafting ? `transform 0s linear ${PLUS_OUT}ms`
                    : reduce ? "none" : `transform ${threadTiming(row)}`,
                }}>
                  <div style={{
                    transform: `translateX(${drafting && !reduce ? PLUS_ICON_X : 0}px)`,
                    transition: drafting && !reduce ? `transform ${ms(DRAFT_SIDE)} ${TRAVEL} ${ms(DRAFT_DOWN)}`
                      : back ? `transform ${ms(DRAFT_SIDE)} ${TRAVEL}` : "none",
                  }}>
                    <button type="button" tabIndex={-1} data-plus={row.n.id}
                      aria-label={`New file in ${row.n.name}`} aria-hidden={!shown || undefined} inert={!shown}
                      className={`group absolute top-[-14px] left-[-15.25px] h-7 w-8 pointer-coarse:left-[-21.25px] pointer-coarse:w-11 ${shown ? "pointer-events-auto cursor-pointer" : "pointer-events-none"}`}
                      onClick={event => { event.stopPropagation(); add(row.n.id, event.isTrusted); }}>
                      <span aria-hidden="true" className="absolute top-1/2 left-1/2 -mt-2.5 -ml-2.5 size-5" style={{
                        transform: `scale(${scale})`,
                        opacity: shown ? 1 : 0,
                        transition: shown
                          ? `transform ${ms(T_MICRO)} ${MICRO} ${plusDelay}ms, opacity ${ms(T_ENTER)} ${ENTER} ${plusDelay}ms`
                          : drafting
                            ? `opacity ${ms(DRAFT_SIDE)} ${EXIT} ${ms(DRAFT_DOWN)}, transform 0s linear ${ms(T_TRAVEL)}`
                            : `transform ${ms(T_EXIT)} ${EXIT}, opacity ${ms(T_EXIT)} ${EXIT}`,
                      }}>
                        <span className="absolute inset-0.5 rounded-full border-[1.5px] border-dl-hairline-strong bg-dl-subtle" />
                        <span className="absolute inset-0 scale-80 rounded-full bg-dl-ink-primary opacity-0 transition-[opacity,scale] motion-reduce:transition-none duration-dl-press ease-dl-press group-hover:scale-100 group-hover:opacity-100" />
                        <svg viewBox="0 0 8 8" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
                          className="absolute top-1.5 left-1.5 text-dl-ink-muted transition-colors duration-dl-press ease-dl-press group-hover:text-dl-ink-inverse">
                          <path d="M4 0.75v6.5M0.75 4h6.5" />
                        </svg>
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <span role="status" className="sr-only">{state.say}</span>
    </div>
  );
}
