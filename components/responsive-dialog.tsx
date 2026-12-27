"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "motion/react";
import { forwardRef, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type DialogLayout = "auto" | "dialog" | "sheet";

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** The body, between the heading and the actions. */
  children?: ReactNode;
  /** The buttons, in reading order: the secondary one first, the main one last. */
  actions?: ReactNode;
  /** `auto` is a centered dialog from 640px and a bottom sheet below it. */
  layout?: DialogLayout;
  /** While busy the dialog refuses to close, with a small nudge. */
  busy?: boolean;
  /**
   * Renders inside this element instead of the page: positioned within it, without a
   * focus trap or scroll lock. For previews and embedded panels. It needs `position: relative`.
   */
  container?: HTMLElement | null;
  /** Dims what is behind. Defaults to on. */
  scrim?: boolean;
  className?: string;
}

const SHEET_QUERY = "(max-width: 639.98px)";
function subscribe(onChange: () => void) {
  const query = matchMedia(SHEET_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
function useNarrow() {
  return useSyncExternalStore(subscribe, () => matchMedia(SHEET_QUERY).matches, () => false);
}

export function ResponsiveDialog({
  open, onOpenChange, title, description, children, actions, layout = "auto", busy = false,
  container, scrim = true, className,
}: ResponsiveDialogProps) {
  const reduced = useReducedMotion();
  const narrow = useNarrow();
  const sheet = layout === "sheet" || (layout === "auto" && narrow);
  const contained = container !== undefined;
  const content = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const drag = useRef<{ id: number; y: number; t: number; dy: number; v: number; scale: number } | null>(null);
  const place = contained ? "absolute" : "fixed";

  function nudge() {
    if (reduced) return;
    content.current?.animate?.({ scale: [1, 1.012, 1] }, { duration: T_ENTER * 1000, easing: "ease-out" });
  }

  function change(next: boolean) {
    if (!next && busy) return nudge();
    onOpenChange(next);
  }

  function grab(event: PointerEvent<HTMLDivElement>) {
    if (busy || !content.current) return;
    try {
      if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    const box = content.current.getBoundingClientRect();
    const scale = box.height / (content.current.offsetHeight || box.height) || 1;
    drag.current = { id: event.pointerId, y: event.clientY, t: event.timeStamp, dy: 0, v: 0, scale };
    content.current.style.transition = "none";
  }
  function follow(event: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId || !content.current) return;
    const dy = Math.max(0, (event.clientY - d.y) / d.scale);
    const dt = Math.max(1, event.timeStamp - d.t);
    d.v = (dy - d.dy) / dt;
    d.dy = dy;
    d.t = event.timeStamp;
    content.current.style.translate = `0 ${dy}px`;
  }
  function letGo(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId || !content.current) return;
    drag.current = null;
    const el = content.current;
    if (!cancelled && (d.dy > el.offsetHeight * 0.32 || d.v > 0.5)) {
      el.style.transition = `translate ${T_EXIT}s cubic-bezier(${EASE_EXIT})`;
      el.style.translate = "0 100%";
      onOpenChange(false);
      return;
    }
    el.style.transition = reduced ? "none" : `translate ${T_TRAVEL}s cubic-bezier(${EASE_TRAVEL})`;
    el.style.translate = "";
  }

  const enter = { duration: reduced ? T_EXIT : sheet ? T_TRAVEL : T_ENTER, ease: sheet ? EASE_TRAVEL : EASE_ENTER };
  const leave = { duration: T_EXIT, ease: EASE_EXIT };
  const motionProps = sheet
    ? {
      initial: reduced ? { opacity: 0 } : { y: "100%" },
      animate: { y: 0, opacity: 1 },
      exit: reduced ? { opacity: 0, transition: leave } : { y: "100%", transition: leave },
    }
    : {
      initial: { opacity: 0, scale: reduced ? 1 : 0.96, y: reduced ? 0 : 6 },
      animate: { opacity: 1, scale: 1, y: 0 },
      exit: { opacity: 0, scale: reduced ? 1 : 0.98, transition: leave },
    };

  return (
    <Dialog.Root open={open} onOpenChange={change} modal={!contained}>
      <Dialog.Portal forceMount container={container ?? undefined}>
        <AnimatePresence>
          {open && scrim && (() => {
            const dim = (
              <motion.div key="scrim" data-dialog-scrim="" aria-hidden="true"
                className={cn(place, "inset-0 z-[80] bg-dl-scrim", !contained && "backdrop-blur-[2px]")}
                initial={{ opacity: 0 }} animate={{ opacity: 1, transition: enter }} exit={{ opacity: 0, transition: leave }} />
            );
            return contained ? dim : <Dialog.Overlay forceMount asChild key="scrim">{dim}</Dialog.Overlay>;
          })()}
          {open && (
            <Dialog.Content forceMount asChild key="content"
              {...(description ? {} : { "aria-describedby": undefined })}
              onOpenAutoFocus={event => {
                event.preventDefault();
                const from = document.activeElement;
                const person = from instanceof HTMLElement && from !== document.body;
                const move = contained ? person && !!container?.contains(from) : true;
                returnTo.current = move && person ? from : null;
                if (move) (event.target as HTMLElement).focus({ preventScroll: true });
              }}
              onCloseAutoFocus={event => {
                event.preventDefault();
                const inside = !document.activeElement || document.activeElement === document.body ||
                  content.current?.contains(document.activeElement);
                if (inside) returnTo.current?.focus({ preventScroll: true });
              }}
              onEscapeKeyDown={event => {
                if (contained && !content.current?.contains(document.activeElement)) event.preventDefault();
                else if (busy) {
                  event.preventDefault();
                  nudge();
                }
              }}
              onInteractOutside={event => {
                if (busy) {
                  event.preventDefault();
                  nudge();
                }
              }}>
              <motion.div
                ref={content}
                data-dialog-layout={sheet ? "sheet" : "dialog"}
                data-busy={busy || undefined}
                aria-busy={busy || undefined}
                {...motionProps}
                transition={enter}
                className={cn(
                  "z-[81] flex flex-col bg-dl-canvas font-sans text-dl-ink-primary outline-none",
                  sheet
                    ? cn(place, "inset-x-0 bottom-0 gap-[18px] rounded-t-[24px] px-5 pt-2.5 pb-[calc(28px+env(safe-area-inset-bottom))] shadow-dl-overlay-float")
                    : cn(place, "inset-0 m-auto h-fit w-[calc(100%-32px)] max-w-[344px] gap-[18px] rounded-[20px] p-5 shadow-dl-overlay-float"),
                  className,
                )}
              >
                {sheet && (
                  <div data-dialog-grabber="" aria-hidden="true"
                    onPointerDown={grab} onPointerMove={follow} onPointerUp={e => letGo(e)} onPointerCancel={e => letGo(e, true)}
                    className="-mx-5 -mt-2.5 flex h-6 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
                    <span className="h-1 w-9 rounded-[2px] bg-dl-hairline-strong" />
                  </div>
                )}
                <div className="flex flex-col gap-[3px]">
                  <Dialog.Title className="text-[16px] leading-[22px] font-semibold tracking-[-0.25px]">{title}</Dialog.Title>
                  {description ? (
                    <Dialog.Description className="text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-muted">{description}</Dialog.Description>
                  ) : null}
                </div>
                {children}
                {actions && (
                  <div data-dialog-actions="" className={cn("flex gap-2", sheet ? "flex-col-reverse" : "[&>*]:flex-1")}>{actions}</div>
                )}
              </motion.div>
            </Dialog.Content>
          )}
        </AnimatePresence>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface DialogButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger";
}

export const DialogButton = forwardRef<HTMLButtonElement, DialogButtonProps>(function DialogButton(
  { variant = "secondary", className, type = "button", ...props }, ref,
) {
  return (
    <button ref={ref} type={type} {...props}
      className={cn(
        "dl-focus-ring flex h-10 items-center justify-center gap-2 rounded-[11px] px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] whitespace-nowrap",
        "transition-[transform,opacity] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97] disabled:pointer-events-none",
        variant === "primary" && "bg-dl-inverse text-dl-ink-inverse",
        variant === "secondary" && "bg-[rgb(var(--dl-shadow-ink)/0.06)] text-dl-ink-primary",
        variant === "danger" && "bg-dl-danger text-white",
        className,
      )} />
  );
});
