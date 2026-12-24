"use client";

import { ArrowUpFromLine, Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent,
} from "react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";

export type UploadStatus = "uploading" | "done" | "error";

export interface UploadItem {
  id: string;
  name: string;
  /** Total bytes. */
  size: number;
  /** Bytes sent so far. */
  loaded: number;
  status: UploadStatus;
  /** Shown under the name of a failed row. */
  error?: string;
  /** A failed row shows Retry unless this is false. */
  retryable?: boolean;
}

export interface RejectedFile {
  file: File;
  reason: "type" | "size";
}

export interface UploadDropQueueProps {
  items: UploadItem[];
  /** Files that passed the type and size checks, from a drop or the file dialog. */
  onFiles?: (files: File[]) => void;
  onReject?: (rejected: RejectedFile[]) => void;
  onRetry?: (id: string) => void;
  /** Called once a removal is final, after the undo window closes. */
  onRemove?: (id: string) => void;
  /** Allowed extensions for the file dialog and the drop check, such as `.pdf,.csv`. Empty allows all. */
  accept?: string;
  /** Largest file in bytes. */
  maxSize?: number;
  /** Line under the title of the empty well. */
  hint?: string;
  /** How long Undo stays on a removed row. */
  undoMs?: number;
  /** Force the drag-over look, to stage a drag without a pointer. A real drag shows it on its own. */
  dragOver?: boolean;
  /** Runs before the file dialog opens. Call `preventDefault()` to skip it. */
  onBrowse?: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
}

const TRAVEL = `cubic-bezier(${EASE_TRAVEL.join(", ")})`;
const ENTER = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const CIRCUMFERENCE = 2 * Math.PI * 8;

export function formatBytes(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);

function Ring({ progress, reduced }: { progress: number; reduced: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
      <circle cx="10" cy="10" r="8" stroke="rgb(var(--dl-shadow-ink) / 0.12)" strokeWidth="2" />
      <circle
        cx="10" cy="10" r="8" stroke="var(--dl-ink-primary)" strokeWidth="2" strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        style={{
          strokeDashoffset: CIRCUMFERENCE * (1 - Math.max(0.06, Math.min(1, progress))),
          transition: reduced ? "none" : "stroke-dashoffset 160ms linear",
        }}
      />
    </svg>
  );
}

interface RowProps {
  item: UploadItem;
  removed: boolean;
  reduced: boolean;
  onRetry: () => void;
  onRemove: () => void;
  onUndo: () => void;
}

function Row({ item, removed, reduced, onRetry, onRemove, onUndo }: RowProps) {
  const done = item.status === "done";
  const failed = item.status === "error";
  const progress = item.size > 0 ? item.loaded / item.size : 0;
  const fade = reduced ? "0s" : `${T_ENTER}s`;
  const base = cn("flex h-12 items-center gap-3 px-2.5", removed && "pointer-events-none");

  return (
    <motion.li
      layout="position"
      data-row={item.id}
      data-status={item.status}
      data-removed={removed || undefined}
      className="grid list-none"
      initial={reduced ? { opacity: 0 } : { gridTemplateRows: "0fr", opacity: 0 }}
      animate={reduced ? { opacity: 1 } : { gridTemplateRows: "1fr", opacity: 1 }}
      exit={reduced ? { opacity: 0 } : { gridTemplateRows: "0fr", opacity: 0 }}
      transition={{ duration: reduced ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL, opacity: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
    >
      <div className="relative min-h-0 overflow-hidden">
        <div className={base} aria-hidden={removed || undefined} inert={removed || undefined}
          style={{ opacity: removed ? 0 : 1, transition: `opacity ${reduced ? "0s" : `${T_EXIT}s`} ${ENTER}` }}>
          <span className="relative size-5 shrink-0">
            <span
              role="progressbar"
              aria-label={`Uploading ${item.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              aria-hidden={item.status !== "uploading" || undefined}
              className="absolute inset-0"
              style={{ opacity: item.status === "uploading" ? 1 : 0, transition: `opacity ${reduced ? "0s" : `${T_PRESS}s`} ${ENTER}` }}
            >
              <Ring progress={progress} reduced={reduced} />
            </span>
            <span
              aria-hidden="true"
              data-done-mark=""
              className="absolute inset-0 flex items-center justify-center rounded-full bg-dl-success text-white"
              style={{
                opacity: done ? 1 : 0,
                transform: done || reduced ? "scale(1)" : "scale(0.5)",
                transition: `opacity ${reduced ? "0s" : `${T_PRESS}s`} ${ENTER}, transform ${reduced ? "0s" : `${T_MICRO}s`} ${reduced ? ENTER : "var(--dl-motion-micro-ease)"}`,
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <motion.path
                  d="M2.6 6.3 5 8.7 9.5 3.6"
                  stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
                  initial={false}
                  animate={{ pathLength: done ? 1 : 0 }}
                  transition={reduced ? { duration: 0 } : { duration: T_MICRO, ease: easeMicro, delay: done ? 0.08 : 0 }}
                />
              </svg>
            </span>
            <span
              aria-hidden="true"
              className="absolute inset-0 flex items-center justify-center rounded-full bg-dl-danger text-white"
              style={{ opacity: failed ? 1 : 0, transform: failed || reduced ? "scale(1)" : "scale(0.5)", transition: `opacity ${fade} ${ENTER}, transform ${reduced ? "0s" : `${T_MICRO}s`} ${reduced ? ENTER : "var(--dl-motion-micro-ease)"}` }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M6 2.8v3.6" />
                <path d="M6 8.9v.1" />
              </svg>
            </span>
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] leading-5 text-dl-ink-primary">{item.name}</span>
            <span
              data-error=""
              className="grid"
              style={{
                gridTemplateRows: failed && item.error ? "1fr" : "0fr",
                opacity: failed ? 1 : 0,
                transition: `grid-template-rows ${reduced ? "0s" : `${T_ENTER}s`} ${TRAVEL}, opacity ${fade} ${ENTER}`,
              }}
            >
              <span className="min-h-0 overflow-hidden truncate text-[12px] leading-4 text-dl-danger">{item.error}</span>
            </span>
          </span>

          {failed ? (
            item.retryable !== false && (
              <button
                type="button"
                onClick={onRetry}
                className="dl-focus-ring h-7 shrink-0 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.06)] px-3 text-[13px] font-medium text-dl-ink-primary outline-none transition-[background-color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.1)] active:scale-[0.97]"
              >
                Retry
              </button>
            )
          ) : (
            <span className="shrink-0 text-[13px] leading-5 text-dl-ink-muted tabular-nums">
              {done ? formatBytes(item.size) : `${megabytes(item.loaded)} of ${megabytes(item.size)} MB`}
            </span>
          )}
          <button
            type="button"
            aria-label={`Remove ${item.name}`}
            onClick={onRemove}
            className="dl-focus-ring -mr-1 flex size-6 shrink-0 items-center justify-center rounded-[8px] text-dl-ink-faint outline-none transition-[color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:text-dl-ink-primary active:scale-[0.92]"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        <AnimatePresence initial={false}>
          {removed && (
            <motion.div
              key="removed"
              data-tombstone=""
              className="absolute inset-0 flex items-center gap-3 px-2.5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: reduced ? 0 : T_ENTER, ease: EASE_ENTER, delay: reduced ? 0 : 0.08 } }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : T_EXIT, ease: EASE_EXIT } }}
            >
              <span className="min-w-0 flex-1 truncate text-[14px] leading-5 text-dl-ink-muted">{item.name} removed</span>
              <button
                type="button"
                onClick={onUndo}
                className="dl-focus-ring h-7 shrink-0 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.06)] px-3 text-[13px] font-medium text-dl-ink-primary outline-none transition-[background-color,scale] motion-reduce:transition-none duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.1)] active:scale-[0.97]"
              >
                Undo
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

export function UploadDropQueue({
  items,
  onFiles,
  onReject,
  onRetry,
  onRemove,
  accept = ".pdf,.csv",
  maxSize = 10e6,
  hint = "PDF or CSV, up to 10 MB",
  undoMs = 4000,
  dragOver,
  onBrowse,
  className,
}: UploadDropQueueProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const hintId = `${uid}-hint`;
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const over = dragOver ?? dragging;
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Map<string, number>());
  const removeRef = useRef(onRemove);
  useEffect(() => {
    removeRef.current = onRemove;
  });
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(timer => window.clearTimeout(timer));
  }, []);

  const queued = items.length > 0;
  const allowed = accept.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);

  function take(list: FileList | File[] | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const ok: File[] = [];
    const bad: RejectedFile[] = [];
    for (const file of files) {
      const name = file.name.toLowerCase();
      if (allowed.length && !allowed.some(ext => name.endsWith(ext))) bad.push({ file, reason: "type" });
      else if (file.size > maxSize) bad.push({ file, reason: "size" });
      else ok.push(file);
    }
    if (ok.length) onFiles?.(ok);
    if (bad.length) onReject?.(bad);
  }

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
  function onDragEnter(event: DragEvent) {
    if (!hasFiles(event)) return;
    depth.current += 1;
    setDragging(true);
  }
  function onDragOver(event: DragEvent) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
  function onDragLeave(event: DragEvent) {
    if (!hasFiles(event)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  }
  function onDrop(event: DragEvent) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    take(event.dataTransfer.files);
  }
  function onPick(event: ChangeEvent<HTMLInputElement>) {
    take(event.target.files);
    event.target.value = "";
  }

  function remove(id: string) {
    setRemoved(prev => new Set(prev).add(id));
    window.clearTimeout(timers.current.get(id));
    timers.current.set(id, window.setTimeout(() => {
      timers.current.delete(id);
      setRemoved(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      removeRef.current?.(id);
    }, undoMs));
  }
  function undo(id: string) {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setRemoved(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  const [seen, setSeen] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState("");
  const snapshot = Object.fromEntries(items.map(item => [item.id, item.status + (removed.has(item.id) ? ":removed" : "")]));
  if (JSON.stringify(snapshot) !== JSON.stringify(seen)) {
    setSeen(snapshot);
    const changed = items.filter(item => seen[item.id] !== undefined && snapshot[item.id] !== seen[item.id]);
    const last = changed[changed.length - 1];
    if (last) {
      setAnnounce(removed.has(last.id) ? `${last.name} removed` : last.status === "done" ? `${last.name} uploaded` : last.status === "error" ? `${last.name} failed. ${last.error ?? ""}` : "");
    }
  }

  const dur = reduced ? "0s" : `${T_TRAVEL}s`;
  const quick = reduced ? "0s" : `${T_EXIT}s`;

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn("relative w-[340px] max-w-full p-1.5 font-sans", className)}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-[22px] bg-dl-canvas shadow-dl-border-rest"
        style={{ opacity: queued ? 1 : 0, transition: `opacity ${dur} ${TRAVEL}` }}
      />
      <input ref={input} type="file" multiple hidden accept={accept} onChange={onPick} tabIndex={-1} />

      <button
        type="button"
        aria-describedby={hintId}
        onClick={event => {
          onBrowse?.(event);
          if (!event.defaultPrevented) input.current?.click();
        }}
        className="group dl-focus-ring relative block w-full rounded-[16px] text-center outline-none"
      >
        <span className="relative block">
          <span aria-hidden="true" className="block h-10" />
          <span
            aria-hidden="true"
            className="grid"
            style={{ gridTemplateRows: queued ? "0fr" : "1fr", transition: `grid-template-rows ${dur} ${TRAVEL}` }}
          >
            <span className="min-h-0 overflow-hidden"><span className="block h-[120px]" /></span>
          </span>
          <span aria-hidden="true" className="absolute inset-0 rounded-[16px] bg-[rgb(var(--dl-shadow-ink)/0.05)] transition-opacity duration-dl-press ease-dl-press"
            style={{ opacity: queued && !over ? 1 : 0 }} />
          <span aria-hidden="true" data-drag-over={over || undefined}
            className="absolute inset-0 rounded-[16px] bg-dl-canvas shadow-[inset_0_0_0_1.5px_var(--dl-ink-primary)]"
            style={{ opacity: over ? 1 : 0, transition: `opacity ${reduced ? "0s" : `${T_PRESS}s`} ${ENTER}` }} />
          <span aria-hidden="true" className="absolute inset-0 rounded-[16px] border-[1.5px] border-dashed border-[rgb(var(--dl-shadow-ink)/0.2)]"
            style={{ opacity: queued || over ? 0 : 1, transition: `opacity ${quick} ${ENTER}` }} />

          <span
            className="absolute inset-x-0 top-0 flex h-10 items-center justify-center gap-2 text-[14px] text-dl-ink-secondary"
            style={{ opacity: queued ? 1 : 0, transition: `opacity ${reduced ? "0s" : `${T_ENTER}s`} ${ENTER} ${queued && !reduced ? "0.1s" : "0s"}` }}
          >
            <span className="relative flex h-5 items-center justify-center">
              <span className="flex items-center gap-2" style={{ opacity: over ? 0 : 1, transition: `opacity ${quick} ${ENTER}` }}>
                <Plus size={16} strokeWidth={2} />
                <span>Drop more or browse</span>
              </span>
              <span className="absolute inset-0 flex items-center justify-center whitespace-nowrap text-dl-ink-primary" style={{ opacity: over ? 1 : 0, transition: `opacity ${quick} ${ENTER}` }}>
                Release to upload
              </span>
            </span>
          </span>

          <span
            className="absolute inset-0 flex flex-col items-center justify-center"
            style={{
              opacity: queued ? 0 : 1,
              transform: queued && !reduced ? "translateY(-6px)" : "none",
              transition: `opacity ${quick} ${ENTER}, transform ${dur} ${TRAVEL}`,
            }}
          >
            <span className="relative flex h-[60px] w-full flex-col items-center justify-center">
              <span className="flex flex-col items-center" style={{ opacity: over ? 0 : 1, transition: `opacity ${quick} ${ENTER}` }}>
                <ArrowUpFromLine size={20} strokeWidth={1.75} className="mb-3 text-dl-ink-secondary" />
                <span className="text-[14px] leading-5 font-medium text-dl-ink-primary">Drop files or browse</span>
                <span id={queued ? undefined : hintId} className="mt-0.5 text-[13px] leading-5 text-dl-ink-muted">{hint}</span>
              </span>
              <span className="absolute inset-0 flex flex-col items-center justify-center" style={{ opacity: over ? 1 : 0, transition: `opacity ${quick} ${ENTER}` }}>
                <ArrowUpFromLine size={20} strokeWidth={1.75} className="mb-3 text-dl-ink-primary" />
                <span className="text-[14px] leading-5 text-dl-ink-primary">Release to upload</span>
              </span>
            </span>
          </span>
        </span>
      </button>
      {queued && <span id={hintId} className="sr-only">{hint}</span>}

      <div
        className="grid"
        style={{ gridTemplateRows: queued ? "1fr" : "0fr", transition: `grid-template-rows ${dur} ${TRAVEL}` }}
      >
        <div className="min-h-0 overflow-hidden">
          <ul className="m-0 flex list-none flex-col p-0 pt-1">
            <AnimatePresence initial={false}>
              {items.map(item => (
                <Row
                  key={item.id}
                  item={item}
                  removed={removed.has(item.id)}
                  reduced={reduced}
                  onRetry={() => onRetry?.(item.id)}
                  onRemove={() => remove(item.id)}
                  onUndo={() => undo(item.id)}
                />
              ))}
            </AnimatePresence>
          </ul>
        </div>
      </div>
      <span role="status" className="sr-only">{announce}</span>
    </div>
  );
}
