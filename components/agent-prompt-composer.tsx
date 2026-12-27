"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Check, ChevronDown, FileText, Plus, X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { fileHue } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface PromptAttachment {
  id: string;
  name: string;
}

export interface AgentPromptComposerProps {
  value: string;
  onValueChange: (value: string) => void;
  /** Text that would finish the draft. It shows in gray after the caret, and Tab accepts it. */
  suggestion?: string;
  attachments?: PromptAttachment[];
  onRemoveAttachment?: (id: string) => void;
  /** The plus button, when there is no `attachOptions` list. The composer never opens a file dialog itself. */
  onAttach?: () => void;
  /** Files the plus button offers in a small menu. Picking an attached one removes it. */
  attachOptions?: PromptAttachment[];
  onAddAttachment?: (attachment: PromptAttachment) => void;
  model?: string;
  /** Modes the model pill offers in a menu, such as Auto, Fast and Deep. */
  models?: string[];
  onModelChange?: (model: string) => void;
  /** While `working` the send button is a stop button, and the draft is kept as it is. */
  status?: "idle" | "working";
  onSubmit?: (value: string) => void;
  onStop?: () => void;
  placeholder?: string;
  className?: string;
}

const iconButton =
  "dl-focus-ring grid shrink-0 cursor-pointer place-items-center transition-[transform,opacity] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.94]";

function Spinner({ reduced }: { reduced: boolean }) {
  return (
    <motion.svg
      width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true"
      className="pointer-events-none absolute inset-[3px] text-dl-ink-inverse"
      animate={reduced ? { opacity: [1, 0.4, 1] } : { rotate: 360 }}
      transition={{ repeat: Infinity, duration: reduced ? 1.6 : 1, ease: reduced ? "easeInOut" : "linear" }}
    >
      <circle cx="15" cy="15" r="13" stroke="currentColor" strokeWidth="2" opacity="0.2" />
      <path d="M15 2a13 13 0 0 1 13 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </motion.svg>
  );
}

function RollingLabel({ text, reduced }: { text: string; reduced: boolean }) {
  return (
    <span className="relative inline-grid h-[18px] overflow-hidden">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={text} className="[grid-area:1/1]"
          initial={{ y: reduced ? 0 : "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: reduced ? 0 : "-100%", opacity: 0 }}
          transition={{ duration: reduced ? T_EXIT : T_TRAVEL, ease: EASE_TRAVEL }}>
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function PopMenu({ id, open, label, width, reduced, focusFirst, onClose, children }: {
  id: string;
  open: boolean;
  label: string;
  width: number;
  reduced: boolean;
  focusFirst: boolean;
  onClose: (returnFocus: boolean) => void;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !focusFirst) return;
    menu.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus({ preventScroll: true });
  }, [open, focusFirst]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.isTrusted && !menu.current?.parentElement?.contains(event.target as Node)) onClose(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, onClose]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      event.preventDefault();
      items[(i + items.length) % items.length]?.focus({ preventScroll: true });
    };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "Tab") onClose(false);
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div ref={menu} id={id} role="menu" aria-label={label} onKeyDown={onKeyDown}
          onMouseDown={event => event.preventDefault()}
          className="absolute bottom-[calc(100%+6px)] left-0 z-10 origin-bottom-left rounded-[12px] bg-dl-canvas p-1 shadow-dl-overlay-float dark:bg-dl-surface"
          style={{ width }}
          initial={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
          exit={{ opacity: 0, scale: reduced ? 1 : 0.96, transition: { duration: T_EXIT, ease: EASE_EXIT } }}>
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function MenuRow({ role, checked, onSelect, children }: {
  role: "menuitemradio" | "menuitemcheckbox";
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" role={role} aria-checked={checked} tabIndex={-1} onClick={onSelect}
      className="flex h-8 w-full items-center gap-2 rounded-[8px] pr-2 pl-2.5 text-left text-[13px] leading-[18px] text-dl-ink-primary outline-none select-none hover:bg-dl-subtle focus-visible:bg-dl-subtle">
      {children}
      <span className="flex-1" />
      <Check aria-hidden="true" strokeWidth={2.25}
        className={cn("size-3.5 shrink-0 text-dl-ink-primary transition-[opacity,transform] motion-reduce:transition-none duration-dl-press ease-dl-press",
          checked ? "opacity-100" : "scale-75 opacity-0")} />
    </button>
  );
}

export function AgentPromptComposer({
  value,
  onValueChange,
  suggestion = "",
  attachments = [],
  onRemoveAttachment,
  onAttach,
  attachOptions,
  onAddAttachment,
  model = "Auto",
  models,
  onModelChange,
  status = "idle",
  onSubmit,
  onStop,
  placeholder = "Ask about your data",
  className,
}: AgentPromptComposerProps) {
  const reduced = useReducedMotion();
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const caretToEnd = useRef(false);
  const [composing, setComposing] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const working = status === "working";
  const ghost = !!suggestion && !!value && !composing && !working && dismissed !== value;
  const empty = value.trim() === "";
  const [menu, setMenu] = useState<{ kind: "files" | "model"; keyboard: boolean } | null>(null);
  const attachButton = useRef<HTMLButtonElement>(null);
  const modelButton = useRef<HTMLButtonElement>(null);
  const filesId = useId();
  const modelsId = useId();
  const closeMenu = (returnFocus: boolean) => {
    if (returnFocus) (menu?.kind === "files" ? attachButton : modelButton).current?.focus({ preventScroll: true });
    setMenu(null);
  };
  const toggle = (kind: "files" | "model") => (event: MouseEvent) =>
    setMenu(open => (open?.kind === kind ? null : { kind, keyboard: event.isTrusted && event.detail === 0 }));

  useLayoutEffect(() => {
    if (!caretToEnd.current) return;
    caretToEnd.current = false;
    const el = field.current;
    if (el && document.activeElement === el) el.setSelectionRange(value.length, value.length);
  }, [value]);

  function accept() {
    if (!ghost) return;
    caretToEnd.current = true;
    onValueChange(value + suggestion);
  }

  function submit() {
    if (working || empty) return;
    onSubmit?.(value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || composing) return;
    if (event.key === "Tab" && !event.shiftKey && ghost) {
      event.preventDefault();
      accept();
    } else if (event.key === "Escape") {
      if (working) onStop?.();
      else if (ghost) setDismissed(value);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  const hasTray = attachments.length > 0;

  return (
    <div
      data-agent-prompt-composer=""
      data-status={status}
      className={cn(
        "flex w-full flex-col rounded-[20px] bg-dl-canvas p-3.5 text-dl-ink-primary shadow-dl-border-rest transition-shadow duration-dl-press ease-dl-press",
        "has-[textarea:focus-visible]:shadow-[var(--dl-focus-ring)]",
        className,
      )}
    >
      <div
        className="grid transition-[grid-template-rows] duration-dl-travel ease-dl-travel motion-reduce:transition-none"
        style={{ gridTemplateRows: hasTray ? "1fr" : "0fr" }}
      >
        <div className="-mx-1 min-h-0 overflow-hidden px-1">
          <ul aria-label="Attachments" className="flex flex-wrap gap-2 pt-1 pb-3">
            <AnimatePresence initial={false} mode="popLayout">
              {attachments.map(item => (
                <motion.li
                  key={item.id}
                  layout={reduced ? false : "position"}
                  className="flex h-[30px] items-center gap-1.5 rounded-[10px] bg-[rgb(var(--dl-shadow-ink)/0.06)] pr-1.5 pl-2 text-[13px] leading-[18px] text-dl-ink-primary"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
                  transition={{ duration: T_ENTER, ease: EASE_ENTER, layout: { duration: T_TRAVEL, ease: EASE_TRAVEL } }}
                >
                  <FileText aria-hidden="true" className="size-3.5 shrink-0 text-dl-ink-muted" style={{ color: fileHue(item.name) }} />
                  <span className="max-w-[200px] truncate">{item.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => onRemoveAttachment?.(item.id)}
                    className={cn(iconButton, "size-[18px] rounded-[8px] text-dl-ink-muted hover:text-dl-ink-primary")}
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      </div>

      <div className="relative">
        <div
          ref={mirror}
          aria-hidden="true"
          className="pointer-events-none max-h-[168px] min-h-[30px] overflow-y-auto px-0.5 pb-2 text-[14px] leading-[22px] tracking-[-0.08px] break-words whitespace-pre-wrap scrollbar-none"
        >
          <span className="invisible">{value}</span>
          {ghost && (
            <>
              <span className="text-dl-ink-faint">{suggestion.replace(/\S+\s*$/, "")}</span>
              <span className="whitespace-nowrap">
              <span className="text-dl-ink-faint">{suggestion.match(/\S+\s*$/)?.[0]}</span>
              {"\u00a0"}
              <button
                type="button"
                tabIndex={-1}
                aria-label="Accept suggestion"
                onClick={accept}
                className={cn(
                  iconButton,
                  "pointer-events-auto relative z-[2] inline-grid h-5 translate-y-[-1px] rounded-[8px] bg-[rgb(var(--dl-shadow-ink)/0.06)] px-1.5 align-middle text-[11px] leading-none font-medium text-dl-ink-muted",
                )}
              >
                Tab
              </button>
              </span>
            </>
          )}
          {"\u200b"}
        </div>
        <textarea
          ref={field}
          value={value}
          rows={1}
          readOnly={working}
          placeholder={placeholder}
          aria-label="Prompt"
          aria-describedby={ghost ? hintId : undefined}
          spellCheck={false}
          onChange={event => {
            setDismissed(null);
            onValueChange(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onScroll={event => {
            if (mirror.current) mirror.current.scrollTop = event.currentTarget.scrollTop;
          }}
          className="absolute inset-0 z-[1] size-full resize-none overflow-y-auto bg-transparent px-0.5 pb-2 text-[14px] leading-[22px] tracking-[-0.08px] break-words whitespace-pre-wrap text-dl-ink-primary caret-dl-ink-primary outline-none placeholder:text-dl-ink-faint selection:bg-[rgb(var(--dl-shadow-ink)/0.14)] scrollbar-none"
        />
        {ghost && (
          <span id={hintId} className="sr-only">
            Suggestion: {suggestion}. Press Tab to accept.
          </span>
        )}
      </div>

      <div className="flex h-9 items-center gap-3">
        <span className="relative grid">
          <button
            ref={attachButton}
            type="button"
            aria-label="Attach a file"
            aria-haspopup={attachOptions ? "menu" : undefined}
            aria-expanded={attachOptions ? menu?.kind === "files" : undefined}
            aria-controls={menu?.kind === "files" ? filesId : undefined}
            onClick={attachOptions ? toggle("files") : onAttach}
            className={cn(iconButton, "size-[22px] rounded-full text-dl-ink-muted hover:text-dl-ink-primary", menu?.kind === "files" && "text-dl-ink-primary")}
          >
            <Plus aria-hidden="true" className={cn("size-[18px] transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press", menu?.kind === "files" && !reduced && "rotate-45")} />
          </button>
          {attachOptions && (
            <PopMenu id={filesId} open={menu?.kind === "files"} label="Attach a file" width={184} reduced={reduced}
              focusFirst={!!menu?.keyboard} onClose={closeMenu}>
                {attachOptions.map(file => {
                  const attached = attachments.some(item => item.id === file.id);
                  return (
                    <MenuRow key={file.id} role="menuitemcheckbox" checked={attached}
                      onSelect={() => {
                        if (attached) onRemoveAttachment?.(file.id);
                        else onAddAttachment?.(file);
                        closeMenu(!!menu?.keyboard);
                      }}>
                      <FileText aria-hidden="true" className="size-3.5 shrink-0 text-dl-ink-muted" style={{ color: fileHue(file.name) }} />
                      <span className="min-w-0 truncate">{file.name}</span>
                    </MenuRow>
                  );
                })}
            </PopMenu>
          )}
        </span>
        <span className="relative grid">
          <button
            ref={modelButton}
            type="button"
            aria-label={`Model: ${model}`}
            aria-haspopup={models ? "menu" : undefined}
            aria-expanded={models ? menu?.kind === "model" : undefined}
            aria-controls={menu?.kind === "model" ? modelsId : undefined}
            onClick={models ? toggle("model") : undefined}
            className={cn(iconButton, "h-7 gap-1 rounded-[10px] px-1 text-[13px] leading-[18px] text-dl-ink-muted hover:text-dl-ink-primary", menu?.kind === "model" && "text-dl-ink-primary")}
            style={{ gridAutoFlow: "column" }}
          >
            <RollingLabel text={model} reduced={reduced} />
            <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press", menu?.kind === "model" && !reduced && "rotate-180")} />
          </button>
          {models && (
            <PopMenu id={modelsId} open={menu?.kind === "model"} label="Model" width={148} reduced={reduced}
              focusFirst={!!menu?.keyboard} onClose={closeMenu}>
                {models.map(option => (
                  <MenuRow key={option} role="menuitemradio" checked={option === model}
                    onSelect={() => {
                      if (option !== model) onModelChange?.(option);
                      closeMenu(!!menu?.keyboard);
                    }}>
                    {option}
                  </MenuRow>
                ))}
            </PopMenu>
          )}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={working ? "Stop" : "Send"}
          disabled={!working && empty}
          onClick={() => (working ? onStop?.() : submit())}
          className={cn(
            iconButton,
            "relative size-9 rounded-full disabled:cursor-default",
            working || !empty ? "bg-dl-inverse text-dl-ink-inverse" : "bg-[rgb(var(--dl-shadow-ink)/0.08)] text-dl-ink-faint",
          )}
        >
          <span className="relative grid size-full place-items-center">
            <motion.span
              aria-hidden="true"
              className="absolute grid place-items-center"
              initial={false}
              animate={{ opacity: working ? 0 : 1, scale: working && !reduced ? 0.6 : 1 }}
              transition={{ duration: T_EXIT, ease: "easeOut" }}
            >
              <ArrowUp className="size-[17px]" strokeWidth={2.25} />
            </motion.span>
            <motion.span
              aria-hidden="true"
              className="absolute size-[11px] rounded-[3px] bg-current"
              initial={false}
              animate={{ opacity: working ? 1 : 0, scale: working || reduced ? 1 : 0.6 }}
              transition={{ duration: T_ENTER, ease: "easeOut" }}
            />
            {working && <Spinner reduced={reduced} />}
          </span>
        </button>
      </div>
    </div>
  );
}
