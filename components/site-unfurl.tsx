"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { STEP, useWidth } from "@/lib/kit";

export interface SitePage {
  name: string;
  /** A few words next to the name, where there is room for them. */
  note?: string;
  /** The top of the page itself, drawn at full size. The menu shows it small. */
  preview: ReactNode;
}

export interface SiteMenu {
  name: string;
  pages: readonly SitePage[];
}

export interface SiteUnfurlProps {
  menus: readonly SiteMenu[];
  logo?: ReactNode;
  /** What stands at the other end of the bar, like a button to sign in. */
  action?: ReactNode;
  /** The name of the menu that is open to begin with. */
  defaultOpen?: string;
  /** How much of a page is drawn, in pixels. */
  pageHeight?: number;
  onVisit?: (page: SitePage) => void;
  className?: string;
}

const ROW = 46;
const PAD = 10;

export function SiteUnfurl({ menus, logo, action, defaultOpen, pageHeight = 244, onVisit, className }: SiteUnfurlProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root, 344);
  const [open, setOpen] = useState(() => menus.findIndex(menu => menu.name === defaultOpen));
  const [row, setRow] = useState(0);
  const [visiting, setVisiting] = useState(false);
  const pages = menus[open]?.pages ?? [];
  const page = pages[row];

  const wide = width >= 480;
  const list = wide ? Math.round(width * 0.5) : 128;
  const small = { left: list + PAD, top: PAD, width: width - list - PAD * 2 };
  const scale = small.width / width;
  const closed = Math.max(pages.length * ROW, pageHeight * scale) + PAD * 2;

  function look(menu: number) {
    setVisiting(false);
    setOpen(menu);
    setRow(0);
  }
  function visit() {
    setVisiting(true);
    onVisit?.(page);
  }
  function close() {
    setVisiting(false);
    setOpen(-1);
  }

  useEffect(() => {
    if (open < 0) return;
    const away = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || root.current?.contains(e.target as Node)) return;
      setVisiting(false);
      setOpen(-1);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={root}
        className={cn("relative z-10 w-full font-sans text-dl-ink-primary select-none", className)}
        onPointerLeave={e => e.pointerType === "mouse" && !visiting && setOpen(-1)}
        onKeyDown={e => {
          if (e.key !== "Escape" || open < 0) return;
          e.preventDefault();
          close();
        }}>
        <nav aria-label="Site" className="flex h-12 items-center rounded-full bg-dl-canvas pr-1.5 pl-4">
          {logo}
          <div className="ml-auto flex">
            {menus.map((menu, i) => (
              <button
                key={menu.name}
                type="button"
                aria-expanded={open === i}
                onPointerEnter={e => e.pointerType === "mouse" && !visiting && open !== i && look(i)}
                onClick={e => {
                  const mouse = (e.nativeEvent as PointerEvent).pointerType === "mouse";
                  if (open !== i || (mouse && visiting)) look(i);
                  else if (!mouse) close();
                }}
                className={cn(
                  "dl-focus-ring relative h-9 rounded-full px-3 text-[15px] font-medium transition-colors",
                  open !== i && "text-dl-ink-muted hover:text-dl-ink-primary",
                )}>
                {open === i && <motion.span layoutId={`${id}here`} className="absolute inset-0 rounded-full bg-dl-subtle" transition={STEP} />}
                <span className="relative">{menu.name}</span>
              </button>
            ))}
          </div>
          {action}
        </nav>
        <AnimatePresence key={width} initial={false}>
          {page && (
            <motion.div
              className="absolute inset-x-0 top-12 pt-2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.18 } }}>
              <motion.div
                className="relative overflow-hidden rounded-[24px] bg-dl-canvas shadow-[0_16px_40px_-20px_rgb(0_0_0/0.25)]"
                initial={{ height: 0 }}
                animate={{ height: visiting ? pageHeight : closed }}
                exit={{ height: 0 }}
                transition={{ ...STEP, bounce: 0.12 }}>
                <motion.div
                  key={open}
                  inert={visiting}
                  className="absolute"
                  style={{ left: PAD, top: PAD, width: list - PAD }}
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: visiting ? 0 : 1, x: 0 }}
                  transition={{ duration: 0.2 }}>
                  {pages.map((item, i) => (
                    <button
                      key={item.name}
                      type="button"
                      onPointerEnter={() => setRow(i)}
                      onFocus={() => setRow(i)}
                      onClick={visit}
                      className="dl-focus-ring relative flex w-full flex-col justify-center rounded-[14px] px-3 text-left"
                      style={{ height: ROW }}>
                      {i === row && <motion.span layoutId={`${id}row`} className="absolute inset-0 rounded-[14px] bg-dl-subtle" transition={STEP} />}
                      <span className={cn("relative text-[15px] leading-5 font-medium transition-colors", i !== row && "text-dl-ink-muted")}>
                        {item.name}
                      </span>
                      {wide && item.note && <span className="relative truncate text-[13px] leading-4 text-dl-ink-muted">{item.note}</span>}
                    </button>
                  ))}
                </motion.div>
                <motion.div
                  className="absolute overflow-hidden"
                  initial={false}
                  animate={
                    visiting
                      ? { left: 0, top: 0, width, height: pageHeight, borderRadius: 24 }
                      : { ...small, height: pageHeight * scale, borderRadius: 14 }
                  }
                  transition={STEP}>
                  <motion.div
                    className="absolute top-0 left-0 origin-top-left bg-dl-subtle"
                    style={{ width, height: pageHeight }}
                    initial={false}
                    animate={{ scale: visiting ? 1 : scale }}
                    transition={STEP}>
                    <AnimatePresence initial={false}>
                      <motion.div
                        key={page.name}
                        className="absolute inset-0"
                        initial={{ opacity: 0, y: 22 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, transition: { duration: 0.12 } }}
                        transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
                        {page.preview}
                      </motion.div>
                    </AnimatePresence>
                  </motion.div>
                  {!visiting && (
                    <button
                      type="button"
                      aria-label={`Open ${page.name}`}
                      onClick={visit}
                      className="dl-focus-ring absolute inset-0 rounded-[14px]"
                    />
                  )}
                </motion.div>
                {visiting && (
                  <motion.button
                    type="button"
                    aria-label={`Close ${page.name}`}
                    onClick={close}
                    className="dl-focus-ring absolute top-4 right-4 grid size-9 place-items-center rounded-full bg-dl-canvas"
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ ...STEP, delay: 0.15 }}>
                    <X size={17} strokeWidth={2.4} />
                  </motion.button>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
