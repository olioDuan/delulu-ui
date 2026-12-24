"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { animate, motion, useMotionValue } from "motion/react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { highlight, type Language } from "./code-snippet-block/highlight";

export interface SnippetDiff {
  /** One-based lines of `code` that are new or changed. */
  added: readonly number[];
  /** Old code that `code` replaced. It sits above line `at` of `code`; `lines + 1` puts it at the end. */
  removed: readonly { at: number; code: string }[];
}

export interface SnippetFile {
  name: string;
  language: Language;
  /** The code as it reads now. Plain and Focus show this only, and Copy copies it. */
  code: string;
  /** One-based lines to spotlight in Focus. */
  focusLines?: readonly number[];
  diff?: SnippetDiff;
}

export interface CodeSnippetBlockProps {
  file: SnippetFile;
}

type View = "focus" | "diff";

const travel = { duration: T_TRAVEL, ease: EASE_TRAVEL };
const enter = { duration: T_ENTER, ease: EASE_ENTER };
const exit = { duration: T_EXIT, ease: EASE_EXIT };
const STAGGER = 12;

const button = "dl-focus-ring relative shrink-0 cursor-pointer rounded-[7px] transition-[color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97] pointer-coarse:min-h-11 pointer-coarse:min-w-11";
const fade = "transition-opacity duration-dl-travel ease-dl-travel motion-reduce:duration-dl-exit";

function CopyButton({ code, reduced }: { code: string; reduced: boolean }) {
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef(0);
  useEffect(() => () => {
    request.current++;
    clearTimeout(timer.current);
  }, []);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const scripted = !event.nativeEvent.isTrusted;
    const id = ++request.current;
    let result = "Copied";
    if (!scripted) {
      try {
        await navigator.clipboard.writeText(code);
      } catch {
        result = "Copy failed";
      }
    }
    if (id !== request.current) return;
    clearTimeout(timer.current);
    setStatus(result);
    timer.current = setTimeout(() => setStatus(""), 1800);
  }

  return (
    <button type="button" aria-label="Copy" onClick={copy}
      className={cn(button, "grid size-[26px] place-items-center text-dl-ink-muted hover:text-dl-ink-secondary")}>
      <span className="relative size-[14px] overflow-hidden" aria-hidden>
        {[Copy, Check].map((Icon, i) => {
          const offset = i - Number(status === "Copied");
          return (
            <motion.span key={i} className="absolute inset-0" initial={false}
              animate={{ y: reduced ? 0 : offset * 16, opacity: offset ? 0 : 1 }}
              transition={reduced ? exit : travel}>
              <Icon size={14} />
            </motion.span>
          );
        })}
      </span>
      <span className="sr-only" aria-live="polite">{status}</span>
    </button>
  );
}

interface Pose { x: number; width: number }

function Toggles({ view, available, onChange, reduced }: {
  view: View | null; available: Record<View, boolean>; onChange: (view: View) => void; reduced: boolean;
}) {
  const group = useRef<HTMLDivElement>(null);
  const buttons = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});
  const [poses, setPoses] = useState<Partial<Record<View, Pose>>>({});
  const [last, setLast] = useState<View | null>(null);
  const x = useMotionValue(0);
  const scaleX = useMotionValue(1);
  const opacity = useMotionValue(0);
  const names = (["focus", "diff"] as const).filter(name => available[name]);
  const key = names.join();

  useLayoutEffect(() => {
    const measure = () => {
      const next: Partial<Record<View, Pose>> = {};
      for (const name of key.split(",") as View[]) {
        const el = buttons.current[name];
        if (el) next[name] = { x: el.offsetLeft, width: el.offsetWidth };
      }
      setPoses(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined" || !group.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(group.current);
    return () => observer.disconnect();
  }, [key]);

  if (view && view !== last) setLast(view);
  const base = (names[0] && poses[names[0]]?.width) || 0;
  const pose = poses[view ?? last ?? names[0] ?? "focus"];
  const tx = pose?.x ?? 0;
  const ts = base && pose ? pose.width / base : 1;

  useEffect(() => {
    const running: { stop: () => void }[] = [];
    if (view) {
      if (opacity.get() < 0.05 || reduced) {
        x.jump(tx);
        scaleX.jump(ts);
      } else {
        running.push(animate(x, tx, travel), animate(scaleX, ts, travel));
      }
      running.push(animate(opacity, 1, reduced ? exit : enter));
    } else {
      running.push(animate(opacity, 0, exit));
    }
    return () => running.forEach(control => control.stop());
  }, [view, tx, ts, reduced, x, scaleX, opacity]);

  if (!names.length) return null;
  return (
    <div ref={group} className="relative flex items-center gap-1">
      <motion.span aria-hidden style={{ x, scaleX, opacity, width: base || undefined }}
        className="pointer-events-none absolute inset-y-0 left-0 origin-left rounded-[7px] bg-[rgb(var(--dl-shadow-ink)/0.06)] pointer-coarse:inset-y-[9px]" />
      {names.map(name => (
        <button key={name} ref={el => { buttons.current[name] = el; }} type="button"
          aria-pressed={view === name} onClick={() => onChange(name)}
          className={cn(button, "h-[26px] px-[9px] text-xs font-medium",
            view === name ? "text-dl-ink-primary" : "text-dl-ink-muted hover:text-dl-ink-secondary")}>
          {name === "focus" ? "Focus" : "Diff"}
        </button>
      ))}
    </div>
  );
}

interface RowProps {
  n?: number;
  tone?: "add" | "del";
  marked: boolean;
  rail?: { i: number; len: number; on: boolean };
  dim?: boolean;
  dist?: number;
  children: ReactNode;
}

function Row({ n, tone, marked, rail, dim, dist = 0, children }: RowProps) {
  const color = tone === "add" ? "bg-dl-success" : "bg-dl-danger";
  const tint = tone && (
    <span aria-hidden className={cn("pointer-events-none absolute inset-0", tone === "add" ? "bg-dl-success/8" : "bg-dl-danger/8", fade, marked ? "opacity-100" : "opacity-0")} />
  );
  const seg = rail && {
    "--din": `${(T_TRAVEL / rail.len) * 1000}ms`,
    "--ldin": `${((T_TRAVEL / rail.len) * rail.i) * 1000}ms`,
    "--dout": `${(T_EXIT / rail.len) * 1000}ms`,
    "--ldout": `${((T_EXIT / rail.len) * (rail.len - 1 - rail.i)) * 1000}ms`,
  } as CSSProperties;
  return (
    <div style={{ "--delay": `${dist * STAGGER}ms` } as CSSProperties}
      className={cn("relative flex min-h-[21px] pr-4 transition-opacity ease-dl-travel motion-reduce:delay-0 motion-reduce:duration-dl-exit",
        dim ? "opacity-[.48] duration-dl-travel delay-(--delay)" : "opacity-100 duration-dl-exit")}>
      {tint}
      <span className="sticky left-0 z-[1] flex shrink-0 select-none bg-dl-canvas font-sans text-[11.5px] tabular-nums">
        {tint}
        <span className="relative w-9 pr-2 text-right text-dl-ink-faint">
          {tone && (
            <span aria-hidden={!marked} className={cn("absolute left-1.5 text-dl-ink-secondary", fade, marked ? "opacity-100" : "opacity-0")}>
              {tone === "add" ? "+" : "\u2212"}
            </span>
          )}
          <span aria-hidden>{n}</span>
        </span>
        <span className="relative w-0.5 self-stretch">
          {tone && <span aria-hidden className={cn("absolute inset-0", color, fade, marked ? "opacity-100" : "opacity-0")} />}
          {rail && (
            <span aria-hidden style={seg}
              className={cn("absolute inset-0 origin-top bg-dl-ink-primary transition-[scale,opacity] motion-reduce:transition-none ease-linear motion-reduce:delay-0 motion-reduce:duration-dl-exit",
                rail.on ? "scale-y-100 opacity-100 duration-(--din) delay-(--ldin)"
                  : "scale-y-0 duration-(--dout) delay-(--ldout) motion-reduce:scale-y-100 motion-reduce:opacity-0")} />
          )}
        </span>
      </span>
      <code className="min-w-0 whitespace-pre pl-3 font-mono">{children}</code>
    </div>
  );
}

function Removed({ rows, open }: { rows: ReactNode[][]; open: boolean }) {
  return (
    <div aria-hidden={!open} inert={!open}
      className={cn("grid transition-[grid-template-rows] motion-reduce:transition-none duration-dl-travel ease-dl-travel motion-reduce:duration-0",
        open ? "grid-rows-[1fr]" : "grid-rows-[0fr] motion-reduce:delay-[170ms]")}>
      <div className={cn("min-h-0 overflow-clip", fade, open ? "opacity-100" : "opacity-0")}>
        {rows.map((row, i) => <Row key={i} tone="del" marked={open}>{row}</Row>)}
      </div>
    </div>
  );
}

export function CodeSnippetBlock({ file }: CodeSnippetBlockProps) {
  const reduced = useReducedMotion();
  const [chosen, setChosen] = useState<View | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => highlight(file.code, file.language), [file.code, file.language]);
  const removed = useMemo(
    () => (file.diff?.removed ?? []).map(({ at, code }) => ({ at, rows: highlight(code, file.language) })),
    [file.diff, file.language],
  );
  const focus = useMemo(() => [...new Set(file.focusLines ?? [])].filter(n => n >= 1 && n <= lines.length), [file.focusLines, lines.length]);
  const added = useMemo(() => new Set(file.diff?.added ?? []), [file.diff]);
  const available = { focus: focus.length > 0, diff: added.size > 0 || removed.length > 0 };
  const view = chosen && available[chosen] ? chosen : null;
  const focusOn = view === "focus";
  const diffOn = view === "diff";

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const update = () => {
      const clipped = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
      el.style.maskImage = clipped ? "linear-gradient(to right, black calc(100% - 28px), transparent)" : "";
    };
    update();
    el.addEventListener("scroll", update);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      observer?.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [lines, removed]);

  const runs = new Map<number, { i: number; len: number }>();
  const sorted = [...focus].sort((a, b) => a - b);
  for (let k = 0; k < sorted.length; ) {
    let end = k;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    for (let j = k; j <= end; j++) runs.set(sorted[j], { i: j - k, len: end - k + 1 });
    k = end + 1;
  }

  const body: ReactNode[] = [];
  for (let n = 1; n <= lines.length + 1; n++) {
    removed.forEach((group, g) => {
      if (Math.min(Math.max(group.at, 1), lines.length + 1) === n) {
        body.push(<Removed key={`removed-${g}`} rows={group.rows} open={diffOn} />);
      }
    });
    if (n > lines.length) break;
    const run = runs.get(n);
    const dist = run || !focus.length ? 0 : Math.min(...focus.map(f => Math.abs(f - n)));
    body.push(
      <Row key={n} n={n} tone={added.has(n) ? "add" : undefined} marked={diffOn}
        rail={run && { ...run, on: focusOn }} dim={focusOn && !run} dist={dist}>
        {lines[n - 1]}
      </Row>,
    );
  }

  return (
    <div className="w-full min-w-0 overflow-clip rounded-[14px] border border-dl-hairline bg-dl-canvas font-sans text-[13px]">
      <div className="flex h-10 items-center justify-between gap-3 border-b border-dl-hairline pr-2 pl-[7px] pointer-coarse:h-[46px]">
        <span className="truncate px-2.5 text-[13px] font-medium text-dl-ink-secondary">{file.name}</span>
        <div className="flex shrink-0 items-center gap-1">
          <Toggles view={view} available={available} reduced={reduced}
            onChange={next => setChosen(view === next ? null : next)} />
          <CopyButton code={file.code} reduced={reduced} />
        </div>
      </div>
      <div ref={viewport} tabIndex={0} role="region" aria-label={file.name}
        className="dl-focus-ring overflow-x-auto py-3 text-[12.5px] leading-[21px] text-dl-ink-secondary -outline-offset-2 focus-visible:shadow-[inset_0_0_0_2px_var(--dl-ink-primary)] [scrollbar-width:none]">
        <div className="w-max min-w-full">{body}</div>
      </div>
    </div>
  );
}
