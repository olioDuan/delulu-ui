"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";

export interface ChipTagFieldProps {
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
  /** Chips shown while collapsed. The rest fold into a `+N` chip. */
  collapsedCount?: number;
  placeholder?: string;
  /** Return false to reject a token. Defaults to a domain-name check. */
  validate?: (token: string) => boolean;
  errorMessage?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const isDomain = (token: string) => DOMAIN.test(token);

const MICRO = { type: "spring", stiffness: 460, damping: 24 } as const;
const SLIDE_DELAY_MS = 60;
const CSS_TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const RELOCATE_DELAY_MS = 90;
const RELOCATE_AFTER_SLIDE_MS = 280;
const REVEAL_LEAD = 0.08;
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const TOGGLE = "\u0000toggle";
const FILL = "rgb(var(--dl-shadow-ink) / 0.06)";
const FILL_PULSE = "rgb(var(--dl-shadow-ink) / 0.14)";

const animates = (el: HTMLElement | null): el is HTMLElement => !!el && typeof el.animate === "function";

function pulse(el: HTMLElement | null, still: boolean, solid: boolean) {
  if (!animates(el)) return;
  const fills = [FILL, FILL_PULSE, FILL, FILL_PULSE, FILL];
  const fades = [1, 0.72, 1, 0.72, 1];
  const shifts = ["0 0", "2px 0", "0 0", "-2px 0", "0 0"];
  el.animate(
    shifts.map((shift, i) => ({
      ...(solid ? { opacity: fades[i] } : { backgroundColor: fills[i] }),
      translate: still ? "0 0" : shift,
    })),
    { duration: 360, easing: "ease-in-out" },
  );
}

function shake(el: HTMLElement | null) {
  if (!animates(el)) return;
  el.animate(
    ["0 0", "-3px 0", "3px 0", "-3px 0", "3px 0", "0 0"].map(translate => ({ translate })),
    { duration: 300, easing: "ease-in-out" },
  );
}

function useRelocate(node: RefObject<HTMLElement | null>, still: boolean, wait: RefObject<number>, slide: boolean, enabled = true) {
  const last = useRef<{ x: number; y: number } | null>(null);
  const sliding = useRef<Animation | null>(null);
  useIsoLayoutEffect(() => {
    const el = node.current;
    if (!el || !enabled) return;
    const prev = last.current;
    const here = { x: el.offsetLeft, y: el.offsetTop };
    last.current = here;
    if (!prev || !animates(el)) return;
    const dx = prev.x - here.x;
    const dy = prev.y - here.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const inFlight = sliding.current ? parseFloat(getComputedStyle(el).translate) || 0 : 0;
    sliding.current?.cancel();
    sliding.current = null;
    if (slide && Math.abs(dy) < 1) {
      if (still) return;
      const animation = el.animate(
        { translate: [`${dx + inFlight}px 0`, "0 0"] },
        { duration: T_TRAVEL * 1000, delay: SLIDE_DELAY_MS, easing: CSS_TRAVEL, fill: "backwards" },
      );
      sliding.current = animation;
      animation.onfinish = animation.oncancel = () => {
        if (sliding.current === animation) sliding.current = null;
      };
      return;
    }
    if (slide && still) return;
    el.animate({ opacity: [0, 1] }, {
      duration: T_EXIT * 1000,
      delay: still ? 0 : wait.current,
      easing: "ease-out",
      fill: "backwards",
    });
  });
}

interface ChipShellProps {
  pulseKey: number;
  still: boolean;
  delay: number;
  glide: boolean;
  tone?: "soft" | "solid";
  wait: RefObject<number>;
  children: ReactNode;
  ref?: Ref<HTMLSpanElement>;
}

function ChipShell({ pulseKey, still, delay, glide, tone = "soft", wait, children, ref }: ChipShellProps) {
  const face = useRef<HTMLSpanElement>(null);
  const shell = useRef<HTMLSpanElement | null>(null);
  const setShell = useCallback((node: HTMLSpanElement | null) => {
    shell.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  useRelocate(shell, still, wait, glide);
  useEffect(() => {
    if (pulseKey) pulse(face.current, still, tone === "solid");
  }, [pulseKey, still, tone]);
  return (
    <motion.span
      ref={setShell}
      initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: still ? 1 : 0.9, transition: { duration: still ? 0 : 0.1, ease: "linear" } }}
      transition={{
        scale: { ...MICRO, delay },
        opacity: { duration: still ? T_EXIT : T_ENTER, ease: EASE_ENTER, delay },
      }}
      style={{ originX: 0.5, originY: 0.5 }}
      className="inline-flex shrink-0"
    >
      <span
        ref={face}
        data-tone={tone}
        className={cn(
          "inline-flex h-7 max-w-full items-center rounded-[7px] text-[13px] leading-none",
          tone === "solid" ? "bg-dl-inverse text-dl-ink-inverse" : "text-dl-ink-primary",
        )}
        style={tone === "solid" ? undefined : { backgroundColor: FILL }}
      >
        {children}
      </span>
    </motion.span>
  );
}

export function ChipTagField({
  value: valueProp,
  defaultValue = [],
  onValueChange,
  collapsedCount = 2,
  placeholder = "Add a domain\u2026",
  validate = isDomain,
  errorMessage = "Enter a valid domain",
  disabled,
  className,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: ChipTagFieldProps) {
  const reduced = useReducedMotion();
  const [own, setOwn] = useState(defaultValue);
  const value = valueProp ?? own;
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState<string[]>([]);
  const [flash, setFlash] = useState({ token: "", n: 0 });
  const input = useRef<HTMLInputElement>(null);
  const [revealed, setRevealed] = useState<string[]>([]);
  const messageId = useId();
  const relocateWait = useRef(RELOCATE_DELAY_MS);

  const commitValue = useCallback(
    (next: string[]) => {
      if (valueProp === undefined) setOwn(next);
      onValueChange?.(next);
    },
    [valueProp, onValueChange],
  );

  const livePinned = pinned.filter(token => value.includes(token));
  const visible = (token: string, index: number) =>
    expanded || index < collapsedCount || livePinned.includes(token);
  const hidden = value.filter((token, i) => !visible(token, i));
  const folding = hidden.length >= 2;
  const showToggle = folding || (expanded && value.length > collapsedCount + 1);
  const shown = folding ? value.filter((token, i) => visible(token, i)) : value;

  const edit = (next: string) => {
    setDraft(next);
    setInvalid(false);
  };

  const reject = () => {
    setInvalid(true);
    if (!reduced) shake(input.current);
  };

  const add = (raw: string) => {
    const token = raw.trim().replace(/,+$/, "").toLowerCase();
    if (!token) return;
    if (value.includes(token)) {
      const index = value.indexOf(token);
      setInvalid(false);
      setFlash(f => ({ token: visible(token, index) || !folding ? token : TOGGLE, n: f.n + 1 }));
      return;
    }
    if (!validate(token)) return reject();
    relocateWait.current = RELOCATE_DELAY_MS;
    if (!expanded && folding) setPinned([...livePinned, token]);
    setRevealed([]);
    commitValue([...value, token]);
    edit("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && !draft && value.length) {
      event.preventDefault();
      remove(value[value.length - 1]);
    }
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    if (!next.endsWith(",")) edit(next);
    else if (next.slice(0, -1).trim()) add(next);
    else edit("");
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const parts = event.clipboardData.getData("text").split(/[\s,;]+/).filter(Boolean);
    if (parts.length < 2) return;
    event.preventDefault();
    const accepted = [...new Set(parts.map(part => part.toLowerCase()))]
      .filter(token => !value.includes(token) && validate(token));
    const rest = parts.filter(part => !validate(part.toLowerCase())).join(", ");
    if (accepted.length) commitValue([...value, ...accepted]);
    setDraft(rest);
    if (rest) reject();
    else setInvalid(false);
  };

  function remove(token: string) {
    relocateWait.current = RELOCATE_AFTER_SLIDE_MS;
    setRevealed([]);
    commitValue(value.filter(t => t !== token));
  }

  const toggle = () => {
    relocateWait.current = RELOCATE_DELAY_MS;
    if (!expanded) setRevealed(hidden);
    else setPinned([]);
    setExpanded(!expanded);
  };

  const focusInput = (event: MouseEvent<HTMLDivElement>) => {
    if (event.isTrusted && event.target === event.currentTarget) input.current?.focus();
  };

  const delayFor = (token: string) =>
    reduced || !revealed.includes(token) ? 0 : REVEAL_LEAD + revealed.indexOf(token) * 0.035;
  const toggleDelay = reduced ? 0 : expanded ? REVEAL_LEAD + revealed.length * 0.035 : 0.12;

  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const inputSlot = useRef<HTMLDivElement>(null);
  useRelocate(inputSlot, reduced, relocateWait, false);

  const stillRef = useRef(reduced);
  useEffect(() => {
    stillRef.current = reduced;
  });
  useIsoLayoutEffect(() => {
    const el = box.current;
    const inner = body.current;
    if (!el || !inner || typeof ResizeObserver === "undefined") return;
    let anim: Animation | undefined;
    let settled = false;
    const observer = new ResizeObserver(() => {
      const k = (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
      const next = inner.getBoundingClientRect().height / k;
      const from = el.getBoundingClientRect().height / k;
      anim?.cancel();
      el.style.height = `${next}px`;
      if (settled && !stillRef.current && animates(el) && Math.abs(next - from) > 0.5) {
        anim = el.animate([{ height: `${from}px` }, { height: `${next}px` }], {
          duration: T_TRAVEL * 1000,
          easing: CSS_TRAVEL,
        });
      }
      settled = true;
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
      anim?.cancel();
    };
  }, []);

  return (
    <div className={cn("w-[340px] max-w-full", className)}>
      <div
        ref={box}
        role="group"
        id={id}
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : "Domains")}
        aria-labelledby={ariaLabelledBy}
        className={cn(
          "overflow-hidden rounded-[10px] bg-dl-canvas",
          "transition-shadow duration-dl-press ease-dl-press",
          invalid
            ? "shadow-[inset_0_0_0_1px_var(--dl-status-danger),0_1px_2px_0_rgb(0_0_0/0.04)]"
            : "shadow-dl-border-rest has-[input:focus]:shadow-[var(--dl-focus-ring)]",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <div
          ref={body}
          onClick={focusInput}
          className="relative flex max-h-40 min-h-10 cursor-text flex-wrap content-center items-center gap-1 overflow-y-auto p-1"
        >
          <AnimatePresence initial={false} mode="popLayout">
            {shown.map(token => (
              <ChipShell key={token} glide wait={relocateWait} pulseKey={flash.token === token ? flash.n : 0} still={reduced} delay={delayFor(token)}>
                <span className="min-w-0 truncate pl-2 pr-1">{token}</span>
                <button
                  type="button"
                  aria-label={`Remove ${token}`}
                  disabled={disabled}
                  onClick={() => remove(token)}
                  className="dl-focus-ring mr-[3px] grid size-4 shrink-0 place-items-center rounded-[5px] text-dl-ink-muted outline-none transition-colors duration-dl-press ease-dl-press hover:bg-[rgb(var(--dl-shadow-ink)/0.1)] hover:text-dl-ink-primary"
                >
                  <X aria-hidden="true" className="size-3" strokeWidth={2} />
                </button>
              </ChipShell>
            ))}
            {showToggle && (
              <ChipShell
                key={expanded ? `${TOGGLE}:less` : `${TOGGLE}:more`}
                glide={false}
                tone={expanded ? "soft" : "solid"}
                wait={relocateWait}
                pulseKey={flash.token === TOGGLE ? flash.n : 0}
                still={reduced}
                delay={toggleDelay}
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={expanded ? "Show fewer domains" : `Show ${hidden.length} more domains`}
                  disabled={disabled}
                  onClick={toggle}
                  className={cn(
                    "dl-focus-ring h-full rounded-[7px] px-2 text-[13px] font-medium tabular-nums outline-none transition-colors duration-dl-press ease-dl-press",
                    expanded ? "text-dl-ink-secondary hover:text-dl-ink-primary" : "text-dl-ink-inverse",
                  )}
                >
                  {expanded ? "Less" : `+${hidden.length}`}
                </button>
              </ChipShell>
            )}
          </AnimatePresence>
          <div ref={inputSlot} className="min-w-24 flex-1">
            <input
              ref={input}
              type="text"
              value={draft}
              disabled={disabled}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              placeholder={placeholder}
              aria-label={placeholder.replace(/\u2026$/, "") || "Add"}
              aria-invalid={invalid || undefined}
              aria-describedby={messageId}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className={cn(
                "h-7 w-full min-w-0 bg-transparent px-1.5 text-[13px] leading-none outline-none placeholder:text-dl-ink-faint",
                "transition-colors duration-dl-press ease-dl-press",
                invalid ? "text-dl-danger" : "text-dl-ink-primary",
              )}
            />
          </div>
        </div>
      </div>
      <div id={messageId} aria-live="polite" className="h-[18px] pt-1">
        <AnimatePresence initial={false}>
          {invalid && (
            <motion.p
              key="error"
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } }}
              exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
              className="px-1 text-[12px] leading-[14px] text-dl-danger"
            >
              {errorMessage}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
