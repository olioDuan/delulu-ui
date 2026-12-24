"use client";

import { PanelLeft, type LucideIcon } from "lucide-react";
import { animate, motion, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface RailItem {
  id: string;
  label: string;
  icon: LucideIcon;
}

export interface MorphSidebarRailProps {
  items: RailItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Expanded width. The rail is always 56px, and icons never move between the two. */
  width?: number;
  height?: number;
  "aria-label"?: string;
  className?: string;
}

const RAIL = 56;
const ROW = 40;
const GAP = 2;
const PAD = 8;
const ink = "bg-[rgb(var(--dl-shadow-ink)/0.05)]";
export const TIP_GRACE_MS = 120;
const GRACE = TIP_GRACE_MS;

export function MorphSidebarRail({
  items, value: valueProp, defaultValue, onValueChange, collapsed: collapsedProp, defaultCollapsed = false,
  onCollapsedChange, width = 216, height = 300, "aria-label": label = "Sidebar", className,
}: MorphSidebarRailProps) {
  const [ownValue, setOwnValue] = useState(defaultValue ?? items[0]?.id);
  const [ownCollapsed, setOwnCollapsed] = useState(defaultCollapsed);
  const value = valueProp ?? ownValue;
  const collapsed = collapsedProp ?? ownCollapsed;
  const reduced = useReducedMotion();
  const w = useMotionValue(collapsed ? RAIL : width);
  const root = useRef<HTMLElement>(null);
  const [tip, setTip] = useState({ index: -1, on: false, glide: false });
  const [hovered, setHovered] = useState(-1);
  const tipRow = useRef(-1);
  const grace = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fade = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [initialWidth] = useState(collapsed ? RAIL : width);

  useEffect(() => {
    const target = collapsed ? RAIL : width;
    if (reduced) {
      w.set(target);
      return;
    }
    const controls = animate(w, target, { duration: T_TRAVEL, ease: EASE_TRAVEL });
    return () => controls.stop();
  }, [collapsed, width, reduced, w]);

  useMotionValueEvent(w, "change", latest => {
    root.current?.style.setProperty("--rail-w", String(latest));
  });

  function select(id: string) {
    if (valueProp === undefined) setOwnValue(id);
    onValueChange?.(id);
  }

  function toggle() {
    const next = !collapsed;
    if (collapsedProp === undefined) setOwnCollapsed(next);
    onCollapsedChange?.(next);
  }

  useEffect(() => () => {
    clearTimeout(grace.current);
    clearTimeout(fade.current);
  }, []);

  function showTip(index: number) {
    const live = grace.current !== undefined || tipRow.current !== -1 || fade.current !== undefined;
    clearTimeout(grace.current);
    clearTimeout(fade.current);
    grace.current = fade.current = undefined;
    tipRow.current = index;
    setHovered(index);
    setTip(t => ({ index, on: true, glide: collapsed && t.index !== -1 && t.index !== index && live }));
  }
  function hideTip(index: number) {
    if (tipRow.current !== index) return;
    tipRow.current = -1;
    setHovered(-1);
    clearTimeout(grace.current);
    grace.current = setTimeout(() => {
      grace.current = undefined;
      fade.current = setTimeout(() => { fade.current = undefined; }, T_EXIT * 1000);
      setTip(t => ({ ...t, on: false }));
    }, GRACE);
  }

  const active = Math.max(0, items.findIndex(item => item.id === value));
  const rows = [...items.map(item => ({ ...item, toggle: false })),
    { id: "__toggle", label: collapsed ? "Expand" : "Collapse", icon: PanelLeft, toggle: true }];
  const toggleTop = height - PAD - ROW;
  const rowTop = (i: number) => (i < items.length ? PAD + i * (ROW + GAP) : toggleTop);
  const visibleTip = collapsed && tip.on ? rows[tip.index] : undefined;
  const [shownLabel, setShownLabel] = useState("");
  if (visibleTip && visibleTip.label !== shownLabel) setShownLabel(visibleTip.label);
  const tipY = rowTop(Math.max(0, tip.index)) + 5;
  const clip = (radius: number, extra = 0) => `inset(0px calc((${width} - var(--rail-w)) * 1px + ${extra}px) 0px 0px round ${radius}px)`;
  const labelTransition = (i: number) => reduced
    ? { duration: T_EXIT }
    : collapsed
      ? { duration: T_EXIT, ease: EASE_EXIT }
      : { duration: T_ENTER, ease: EASE_ENTER, delay: T_TRAVEL / 2 + i * 0.03 };

  return (
    <nav ref={root} aria-label={label} data-collapsed={collapsed ? "" : undefined}
      className={cn("relative shrink-0 font-sans", className)}
      style={{ width, height, "--rail-w": initialWidth } as CSSProperties}>
      <div aria-hidden className="pointer-events-none absolute inset-0 [filter:drop-shadow(0_1px_1px_rgb(0_0_0/0.04))_drop-shadow(0_2px_2px_rgb(0_0_0/0.025))]">
        <span className="absolute inset-y-0 left-0 w-4 rounded-l-[16px] border-y border-l border-dl-hairline bg-dl-canvas" />
        <span className="absolute inset-y-0 left-[15px] w-px origin-left border-y border-dl-hairline bg-dl-canvas"
          style={{ transform: "scaleX(calc(var(--rail-w) - 30))" }} />
        <span className="absolute inset-y-0 left-0 w-4 rounded-r-[16px] border-y border-r border-dl-hairline bg-dl-canvas"
          style={{ transform: "translateX(calc(var(--rail-w) * 1px - 16px))" }} />
      </div>
      <div className="absolute inset-0" style={{ clipPath: clip(0, 1) }}>
        <span aria-hidden className={cn("pointer-events-none absolute left-2 h-10 rounded-[10px]", ink,
          !reduced && "transition-transform motion-reduce:transition-none duration-dl-travel ease-dl-travel")}
          style={{ width: width - PAD * 2, top: 0, transform: `translateY(${rowTop(active)}px)`, clipPath: clip(10) }} />
        {rows.map((row, i) => {
          const Icon = row.icon;
          const current = !row.toggle && i === active;
          return (
            <button key={row.id} type="button"
              aria-current={current ? "page" : undefined}
              aria-expanded={row.toggle ? !collapsed : undefined}
              aria-label={row.toggle ? (collapsed ? "Expand sidebar" : "Collapse sidebar") : undefined}
              onClick={() => (row.toggle ? toggle() : select(row.id))}
              onPointerEnter={event => { if (event.pointerType !== "touch") showTip(i); }}
              onPointerLeave={() => hideTip(i)}
              onFocus={event => { if (event.currentTarget.matches(":focus-visible")) showTip(i); }}
              onBlur={() => hideTip(i)}
              className={cn("group absolute left-2 flex h-10 items-center gap-3 rounded-[10px] pl-3 text-left text-[14px] leading-5 tracking-[-0.08px] outline-none",
                "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.98]",
                current || hovered === i ? "text-dl-ink-primary" : "text-dl-ink-secondary", current && "font-medium")}
              style={{ width: width - PAD * 2, top: rowTop(i) }}>
              <span aria-hidden className={cn("pointer-events-none absolute inset-0 rounded-[10px]", !current && ink, hovered !== i && "opacity-0")}
                style={{ clipPath: clip(10) }} />
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 hidden rounded-[10px] shadow-[var(--dl-focus-ring)] group-focus-visible:block"
                style={{ width: `calc(var(--rail-w) * 1px - ${PAD * 2}px)` }} />
              <Icon size={16} strokeWidth={1.75} aria-hidden className="relative shrink-0" />
              <motion.span className="relative truncate" initial={false}
                animate={{ opacity: collapsed ? 0 : 1 }} transition={labelTransition(i)}>
                {row.toggle ? "Collapse" : row.label}
              </motion.span>
            </button>
          );
        })}
      </div>
      <motion.div aria-hidden initial={false} data-visible={visibleTip ? "" : undefined}
        data-row={tip.index} data-glide={tip.glide ? "" : undefined}
        className="pointer-events-none absolute top-0 z-10 flex h-[30px] items-center rounded-[8px] bg-dl-tooltip px-2.5 text-[13px] leading-[18px] font-medium whitespace-nowrap text-dl-ink-tooltip"
        style={{ left: RAIL + 10 }}
        animate={{ opacity: visibleTip ? 1 : 0, x: visibleTip || reduced ? 0 : -4, y: tipY }}
        transition={{
          opacity: { duration: visibleTip ? T_PRESS : T_EXIT, ease: visibleTip ? EASE_PRESS : EASE_EXIT },
          x: { duration: T_PRESS, ease: EASE_PRESS },
          y: tip.glide && !reduced ? { duration: T_TRAVEL, ease: EASE_TRAVEL } : { duration: 0 },
        }}>
        {visibleTip?.label ?? shownLabel}
      </motion.div>
    </nav>
  );
}
