"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import menuStyles from "./copy-command-bar/menu.module.css";

export type Runner = "pnpm" | "npm" | "bun";
export type CopyCommandBarLayout = "auto" | "full" | "compact";

export const DEFAULT_RUNNERS: readonly Runner[] = ["pnpm", "npm", "bun"];

export const RUNNER_PREFIX: Record<Runner, string> = {
  pnpm: "pnpm dlx",
  npm: "npx",
  bun: "bunx",
};

const STORAGE_KEY = "delulu:runner";
const COMPACT_BREAKPOINT = 400;
const HOLD_MS = 1800;

const listeners = new Set<() => void>();
let fallbackRunner: Runner = "pnpm";

function isRunner(value: unknown): value is Runner {
  return value === "pnpm" || value === "npm" || value === "bun";
}

function readStoredRunner(): Runner {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (isRunner(raw)) return raw;
  } catch {
  }
  return fallbackRunner;
}

function subscribeRunner(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      if (isRunner(event.newValue)) fallbackRunner = event.newValue;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getRunnerSnapshot(): Runner {
  return readStoredRunner();
}

function getRunnerServerSnapshot(): null {
  return null;
}

export function setSharedRunner(next: Runner): void {
  fallbackRunner = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
  }
  for (const listener of listeners) {
    listener();
  }
}

export function useSharedRunner(): [Runner | null, (next: Runner) => void] {
  const runner = useSyncExternalStore(subscribeRunner, getRunnerSnapshot, getRunnerServerSnapshot);
  return [runner, setSharedRunner];
}

function splitRawCommand(raw: string): [executable: string, rest: string] {
  const trimmed = raw.trim();
  const knownPrefix = /^(pnpm\s+dlx|npx|bunx)(?=\s|$)(.*)$/.exec(trimmed);
  if (knownPrefix) return [knownPrefix[1], knownPrefix[2]];
  const firstSpace = trimmed.indexOf(" ");
  if (firstSpace === -1) return [trimmed, ""];
  return [trimmed.slice(0, firstSpace), trimmed.slice(firstSpace)];
}

function detectShortcutLabel(): string {
  if (typeof navigator === "undefined") return "⌘C";
  const platform = navigator.platform || navigator.userAgent || "";
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "⌘C" : "Ctrl C";
}

type CopyState = "idle" | "copied" | "fallback";

const rollVariants = {
  enter: ({ dir, reduced }: { dir: number; reduced: boolean }) =>
    reduced ? { opacity: 0 } : { y: dir > 0 ? "100%" : "-100%", opacity: 0 },
  center: { y: "0%", opacity: 1 },
  exit: ({ dir, reduced }: { dir: number; reduced: boolean }) =>
    reduced ? { opacity: 0 } : { y: dir > 0 ? "-100%" : "100%", opacity: 0 },
};

export interface CopyCommandBarProps {
  /** Arguments appended after the active runner prefix (e.g. "delulu-ui add copy-command-bar"). */
  args?: string;
  /** Raw command string for single-command mode (`showRunner={false}` or when `args` is omitted). */
  command?: string;
  /** Package runners shown in the switcher. Defaults to `["pnpm", "npm", "bun"]`. */
  runners?: readonly Runner[];
  /** Show the runner switcher. Defaults to `true` when `args` is given, `false` otherwise. */
  showRunner?: boolean;
  /** Responsive layout mode. `"auto"` switches to `"compact"` below 400px. */
  layout?: CopyCommandBarLayout;
  /** Optional controlled runner value; omit to use the shared persistent store. */
  runner?: Runner;
  /** Simulate untrusted preview clicks without opening a menu or writing to the clipboard. */
  preview?: boolean;
  /** Called when the user selects a runner. */
  onRunnerChange?: (runner: Runner) => void;
  /** Called after the command is written to the clipboard. */
  onCopied?: (text: string) => void;
  /** Accessible label for the bar container. */
  "aria-label"?: string;
  className?: string;
}

export function CopyCommandBar({
  args,
  command,
  runners = DEFAULT_RUNNERS,
  showRunner,
  layout = "auto",
  runner: controlledRunner,
  preview = false,
  onRunnerChange,
  onCopied,
  "aria-label": ariaLabel = "Install command",
  className,
}: CopyCommandBarProps) {
  const uid = useId();
  const reduced = useReducedMotion() ?? false;
  const [sharedRunner, updateSharedRunner] = useSharedRunner();

  const runnerList = runners.length > 0 ? runners : DEFAULT_RUNNERS;
  const candidateRunner = controlledRunner ?? sharedRunner ?? "pnpm";
  const activeRunner = runnerList.includes(candidateRunner) ? candidateRunner : runnerList[0];
  const previewRunner = activeRunner === "bun" ? "pnpm" : "bun";
  const runnerVisible = showRunner ?? args !== undefined;

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const commandTextRef = useRef<HTMLSpanElement>(null);
  const enteringMenu = useRef(false);
  const checkedItem = useRef<HTMLDivElement>(null);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const [autoCompact, setAutoCompact] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [rollDir, setRollDir] = useState(1);
  const [washCount, setWashCount] = useState(0);
  const [shortcutLabel, setShortcutLabel] = useState("⌘C");
  const [announcement, setAnnouncement] = useState("");

  const isCompact = layout === "compact" || (layout === "auto" && autoCompact);

  useLayoutEffect(() => {
    const measure = () => {
      if (layout === "auto" && rootRef.current) {
        const w = rootRef.current.offsetWidth || rootRef.current.getBoundingClientRect().width;
        if (w > 0) setAutoCompact(w < COMPACT_BREAKPOINT);
      }
      if (scrollRef.current) {
        setIsOverflowing(scrollRef.current.scrollWidth > scrollRef.current.clientWidth + 1);
      }
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    if (rootRef.current) observer.observe(rootRef.current);
    if (scrollRef.current) observer.observe(scrollRef.current);
    if (commandTextRef.current) observer.observe(commandTextRef.current);
    return () => observer.disconnect();
  }, [layout, activeRunner, args, command, runnerVisible, isCompact]);

  useEffect(() => () => clearTimeout(holdTimerRef.current), []);

  const prefix = RUNNER_PREFIX[activeRunner];
  const resolvedCommand =
    runnerVisible || command === undefined
      ? [prefix, args?.trim()].filter(Boolean).join(" ")
      : command;

  const [rawExec, rawRest] = splitRawCommand(resolvedCommand);

  const selectRunner = useCallback(
    (next: Runner) => {
      if (controlledRunner === undefined) {
        updateSharedRunner(next);
      }
      onRunnerChange?.(next);
    },
    [controlledRunner, updateSharedRunner, onRunnerChange],
  );

  const handleRadioKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = runnerList.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextRunner = runnerList[nextIndex];
    selectRunner(nextRunner);
    radioRefs.current[nextIndex]?.focus();
  };

  const scheduleReset = useCallback(() => {
    clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      setRollDir(-1);
      setCopyState("idle");
      setAnnouncement("");
    }, HOLD_MS);
  }, []);

  useLayoutEffect(() => {
    if (copyState !== "fallback") return;
    const el = commandTextRef.current;
    if (!el || typeof window === "undefined") return;
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [copyState, resolvedCommand, announcement]);

  const handleCopy = useCallback(async (simulate = false) => {
    const textToCopy = resolvedCommand;
    try {
      if (!simulate) {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
        await navigator.clipboard.writeText(textToCopy);
      }
      setWashCount((c) => c + 1);
      setAnnouncement("Copied");
      if (copyState !== "copied") {
        setRollDir(1);
        setCopyState("copied");
      }
      scheduleReset();
      if (!simulate) onCopied?.(textToCopy);
    } catch {
      const shortcut = detectShortcutLabel();
      setShortcutLabel(shortcut);
      setAnnouncement(`Press ${shortcut} to copy`);
      if (copyState !== "fallback") {
        setRollDir(1);
        setCopyState("fallback");
      }
      scheduleReset();
    }
  }, [resolvedCommand, copyState, scheduleReset, onCopied]);

  const handleFieldClick = () => {
    const selected = typeof window !== "undefined" ? window.getSelection()?.toString() : "";
    if (selected) return;
    void handleCopy();
  };

  const rollTransition = reduced
    ? { duration: T_EXIT, ease: EASE_EXIT }
    : { duration: T_TRAVEL, ease: EASE_TRAVEL };

  const copyButtonLabel =
    copyState === "copied"
      ? "Copied"
      : copyState === "fallback"
        ? `Press ${shortcutLabel} to copy`
        : "Copy command";

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={ariaLabel}
      data-layout={isCompact ? "compact" : "full"}
      className={cn(
        "flex h-12 w-full items-center gap-1 rounded-[12px] bg-dl-canvas p-1 shadow-dl-border-rest",
        className,
      )}
    >
      {runnerVisible ? (
        isCompact ? (
          <DropdownMenu.Root open={menuOpen} onOpenChange={(open) => {
            enteringMenu.current = open;
            setMenuOpen(open);
          }}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                onClick={event => {
                  if (preview && !event.isTrusted) selectRunner(previewRunner);
                }}
                aria-label={`Package manager: ${activeRunner}`}
                className={cn(
                  "dl-focus-ring group relative inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 font-sans text-[14px] leading-5 font-medium text-dl-ink-primary transition-[background-color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press select-none hover:bg-[rgb(var(--dl-shadow-ink)/0.07)] data-[state=open]:bg-[rgb(var(--dl-shadow-ink)/0.07)]",
                  "motion-safe:active:scale-[0.97]",
                  "after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
                )}
              >
                <span>{activeRunner}</span>
                <ChevronDown
                  aria-hidden="true"
                  size={14}
                  strokeWidth={2}
                  className={cn(
                    "text-dl-ink-muted",
                    "motion-safe:transition-transform duration-dl-travel ease-dl-travel",
                    "group-data-[state=open]:rotate-180",
                  )}
                />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                onPointerMoveCapture={() => { enteringMenu.current = false; }}
                onFocusCapture={(event) => {
                  if (!enteringMenu.current || event.target === event.currentTarget) return;
                  enteringMenu.current = false;
                  queueMicrotask(() => checkedItem.current?.focus());
                }}
                align="start"
                sideOffset={8}
                collisionPadding={12}
                data-reduced={reduced ? "true" : undefined}
                className={cn(
                  menuStyles.content,
                  "z-50 min-w-[120px] rounded-[10px] bg-dl-canvas p-1 shadow-dl-overlay-float",
                )}
              >
                <DropdownMenu.RadioGroup
                  value={activeRunner}
                  onValueChange={(value) => selectRunner(value as Runner)}
                >
                  {runnerList.map((r) => (
                    <DropdownMenu.RadioItem
                      key={r}
                      ref={r === activeRunner ? checkedItem : undefined}
                      value={r}
                      className="dl-focus-ring flex h-8 cursor-pointer items-center justify-between gap-3 rounded-[6px] px-2.5 font-sans text-[14px] leading-5 font-medium text-dl-ink-secondary outline-none select-none data-[highlighted]:bg-[rgb(var(--dl-shadow-ink)/0.07)] data-[highlighted]:text-dl-ink-primary data-[state=checked]:text-dl-ink-primary [@media(pointer:coarse)]:h-11"
                    >
                      <span>{r}</span>
                      <DropdownMenu.ItemIndicator>
                        <Check aria-hidden="true" size={16} strokeWidth={2} className="text-dl-ink-primary" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ) : (
          <LayoutGroup id={`copy-bar-${uid}-${sharedRunner === null ? "ssr" : "live"}`}>
            <div
              role="radiogroup"
              aria-label="Package manager"
              className="relative inline-grid shrink-0 auto-cols-fr grid-flow-col items-center"
            >
              {runnerList.map((r, index) => {
                const selected = r === activeRunner;
                return (
                  <button
                    key={r}
                    ref={(el) => {
                      radioRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectRunner(r)}
                    onKeyDown={(e) => handleRadioKeyDown(e, index)}
                    className={cn(
                      "dl-focus-ring relative flex h-8 cursor-pointer items-center justify-center rounded-[8px] px-2 font-sans text-[14px] leading-5 font-medium whitespace-nowrap transition-colors duration-dl-press ease-dl-press select-none",
                      selected ? "text-dl-ink-primary" : "text-dl-ink-muted hover:text-dl-ink-secondary",
                      "after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']",
                    )}
                  >
                    {selected ? (
                      <motion.span
                        aria-hidden="true"
                        layoutId="runner-pill"
                        transition={{ layout: { duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL } }}
                        className="absolute inset-0 rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.045)]"
                      />
                    ) : null}
                    <span className="relative z-10">{r}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )
      ) : null}

      <div
        data-command-field=""
        onClick={handleFieldClick}
        className="relative flex h-10 min-w-0 flex-1 cursor-pointer items-center overflow-hidden rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.045)]"
      >
        {washCount > 0 ? (
          <motion.span
            key={washCount}
            aria-hidden="true"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{
              duration: reduced ? T_EXIT : T_PRESS + 0.2,
              ease: reduced ? EASE_EXIT : EASE_ENTER,
            }}
            className="pointer-events-none absolute inset-0 z-20 rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.07)]"
          />
        ) : null}
        <div
          ref={scrollRef}
          className={cn(
            "relative z-10 flex h-full w-full items-center overflow-hidden px-3 font-sans text-[14px] leading-5 whitespace-nowrap tabular-nums",
            isOverflowing && "dl-fade-right-24",
          )}
        >
          <span ref={commandTextRef} className="inline-flex items-baseline whitespace-nowrap">
            {copyState === "fallback" ? (
              <span className="whitespace-pre text-dl-ink-secondary">{resolvedCommand}</span>
            ) : runnerVisible ? (
              <span key={sharedRunner === null ? "ssr" : "live"} className="inline-flex items-baseline">
                <span className="relative inline-flex shrink-0 overflow-hidden align-baseline">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={activeRunner}
                      initial={reduced ? { opacity: 0 } : { y: "100%", opacity: 0 }}
                      animate={{ y: "0%", opacity: 1 }}
                      exit={reduced ? { opacity: 0, transition: { duration: T_EXIT / 2 } } : { y: "-100%", opacity: 0 }}
                      transition={reduced
                        ? { duration: T_EXIT / 2, delay: T_EXIT / 2 }
                        : rollTransition}
                      className="inline-block font-medium whitespace-pre text-dl-ink-primary"
                    >
                      {prefix}
                    </motion.span>
                  </AnimatePresence>
                </span>
                {args?.trim() ? (
                  <motion.span
                    layout={reduced ? false : "position"}
                    layoutDependency={activeRunner}
                    transition={{ layout: { duration: T_TRAVEL, ease: EASE_TRAVEL } }}
                    className="relative inline-block bg-dl-canvas whitespace-pre text-dl-ink-secondary before:absolute before:inset-0 before:bg-[rgb(var(--dl-shadow-ink)/0.045)]"
                  >
                    {` ${args.trim()}`}
                  </motion.span>
                ) : null}
              </span>
            ) : (
              <>
                <span className="font-medium whitespace-pre text-dl-ink-primary">{rawExec}</span>
                {rawRest ? <span className="whitespace-pre text-dl-ink-secondary">{rawRest}</span> : null}
              </>
            )}
          </span>
        </div>
      </div>

      <button
        type="button"
        aria-label={copyButtonLabel}
        onClick={event => void handleCopy(preview && !event.isTrusted)}
        className={cn(
          "dl-focus-ring relative flex h-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-[8px] bg-transparent font-sans text-[14px] leading-5 font-medium text-dl-ink-primary transition-[background-color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press select-none hover:bg-[rgb(var(--dl-shadow-ink)/0.07)]",
          isCompact ? "w-10 after:absolute after:-inset-0.5 after:content-['']" : "w-[72px]",
          "motion-safe:active:scale-[0.97]",
        )}
      >
        <span className="relative flex h-5 w-full items-center justify-center overflow-hidden">
          <AnimatePresence mode="popLayout" initial={false} custom={{ dir: rollDir, reduced }}>
            {copyState === "copied" ? (
              <motion.span
                key="copied"
                custom={{ dir: rollDir, reduced }}
                variants={rollVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={rollTransition}
                className="flex items-center justify-center text-dl-ink-primary"
              >
                <Check aria-hidden="true" size={16} strokeWidth={2} />
              </motion.span>
            ) : copyState === "fallback" ? (
              <motion.span
                key="fallback"
                custom={{ dir: rollDir, reduced }}
                variants={rollVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={rollTransition}
                className={cn(
                  "flex items-center justify-center whitespace-nowrap text-dl-ink-primary",
                  isCompact && "text-[12px] tracking-tight",
                )}
              >
                {shortcutLabel}
              </motion.span>
            ) : (
              <motion.span
                key="idle"
                custom={{ dir: rollDir, reduced }}
                variants={rollVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={rollTransition}
                className="flex items-center justify-center text-dl-ink-primary"
              >
                {isCompact ? <Copy aria-hidden="true" size={16} strokeWidth={1.75} /> : "Copy"}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </button>

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
