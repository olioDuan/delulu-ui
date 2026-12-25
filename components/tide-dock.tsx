"use client";

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Bell, Calendar, Clock, Cloud, Heart, Mail, Music } from "lucide-react";
import { cn } from "@/lib/cn";
import { deep } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { PILL_MAX, TideEngine, dotTransform, itemTransforms } from "./tide-dock/engine";
import { BASE, BASELINE, BOX_H, BUBBLE_H, ICON, LABEL, RADIUS, maxWidth } from "./tide-dock/tide";

export interface DockItem {
  value: string;
  /** Shown in the name bubble over the crest, and the button's accessible name. */
  label: string;
  icon: ReactNode;
  /** The app's own color: its icon wears it, and its tile fills with it once opened. */
  hue?: string;
}

const icon = (Icon: typeof Mail) => <Icon size={BASE * ICON} strokeWidth={1.9} aria-hidden />;

export const defaultDockItems: DockItem[] = [
  { value: "mail", label: "Mail", icon: icon(Mail), hue: "var(--dl-hue-blue)" },
  { value: "calendar", label: "Calendar", icon: icon(Calendar), hue: "var(--dl-hue-orange)" },
  { value: "weather", label: "Weather", icon: icon(Cloud), hue: "var(--dl-hue-green)" },
  { value: "music", label: "Music", icon: icon(Music), hue: "var(--dl-hue-pink)" },
  { value: "health", label: "Health", icon: icon(Heart), hue: "var(--dl-hue-violet)" },
  { value: "clock", label: "Clock", icon: icon(Clock) },
  { value: "alerts", label: "Alerts", icon: icon(Bell), hue: "var(--dl-hue-yellow)" },
];

export interface TideDockProps {
  items?: DockItem[];
  /** The opened item. */
  value?: string | null;
  defaultValue?: string | null;
  /** Called with the opened item, or `null` when the opened one is pressed again and closes. */
  onValueChange?: (value: string | null) => void;
  "aria-label"?: string;
}

const READ_MS = 900;
const TAP_SLOP = 10;

const NEXT: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function TideDock({
  items = defaultDockItems,
  value,
  defaultValue = null,
  onValueChange,
  "aria-label": label = "Dock",
}: TideDockProps) {
  const n = items.length;
  const [own, setOwn] = useState(defaultValue);
  const openValue = value === undefined ? own : value;
  const opened = items.findIndex(item => item.value === openValue);
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [width] = useState(() => Math.ceil(maxWidth(n)) + 2);
  const [engine] = useState(() => new TideEngine(n, width, opened));
  const [first] = useState(() => ({ items: itemTransforms(n, width, engine.tide), dot: dotTransform(n, width, engine.tide) }));
  const [focusable, setFocusable] = useState(Math.max(0, opened));
  const finger = useRef<number | null>(null);
  const fingerOpened = useRef(0);
  const downAt = useRef(0);
  const reading = useRef<number | undefined>(undefined);

  useEffect(() => engine.setReduced(reduced), [engine, reduced]);
  useEffect(() => engine.setOpen(opened), [engine, opened]);
  useEffect(() => {
    document.fonts?.ready.then(() => engine.kick(), () => {});
    return () => {
      window.clearTimeout(reading.current);
      engine.stop();
    };
  }, [engine]);

  function toggle(index: number) {
    if (index < 0 || index >= n) return;
    engine.squash(index);
    setFocusable(index);
    const next = index === opened ? null : items[index].value;
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  }

  function local(event: { clientX: number }) {
    const rect = box.current!.getBoundingClientRect();
    return (event.clientX - rect.left) * (width / (rect.width || width)) - width / 2;
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" || finger.current !== null || event.button !== 0) return;
    if (event.isTrusted) box.current?.setPointerCapture(event.pointerId);
    finger.current = event.pointerId;
    downAt.current = event.clientX;
    window.clearTimeout(reading.current);
    engine.point(local(event));
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (finger.current !== null ? event.pointerId === finger.current : event.pointerType === "mouse") {
      engine.point(local(event));
    }
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== finger.current) return;
    finger.current = null;
    engine.point(local(event));
    const index = engine.crest();
    const tapped = Math.abs(event.clientX - downAt.current) < TAP_SLOP;
    if (index >= 0) fingerOpened.current = Date.now();
    const opens = index >= 0 && index !== opened;
    if (opens || (index >= 0 && tapped)) toggle(index);
    if (opens) reading.current = window.setTimeout(() => engine.leave(), READ_MS);
    else engine.leave();
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== finger.current) return;
    finger.current = null;
    engine.leave();
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const from = buttons.indexOf(event.target as HTMLButtonElement);
    if (event.key === "Escape") {
      if (finger.current !== null) {
        if (box.current?.hasPointerCapture?.(finger.current)) box.current.releasePointerCapture(finger.current);
        finger.current = null;
      }
      engine.hush();
      return;
    }
    if (from < 0) return;
    const to = event.key === "Home" ? 0 : event.key === "End" ? n - 1 : event.key in NEXT ? (from + NEXT[event.key] + n) % n : -1;
    if (to < 0) return;
    event.preventDefault();
    setFocusable(to);
    buttons[to].focus({ preventScroll: true });
  }

  function focusIn(event: FocusEvent<HTMLDivElement>) {
    const index = [...event.currentTarget.querySelectorAll("button")].indexOf(event.target as unknown as HTMLButtonElement);
    if (index >= 0 && event.target.matches(":focus-visible")) engine.focus(index);
  }

  function focusOut(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !event.currentTarget.matches(":hover")) engine.leave();
  }

  return (
    <div ref={box} role="toolbar" aria-label={label}
      className="relative shrink-0 touch-pan-y select-none"
      style={{ width, height: BOX_H }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerLeave={event => { if (event.pointerType === "mouse" && finger.current === null) engine.leave(); }}
      onKeyDown={keyDown}
      onFocus={focusIn}
      onBlur={focusOut}>
      {items.map((item, i) => (
        <button key={item.value} ref={node => { engine.buttons[i] = node; }}
          type="button" aria-label={item.label} aria-pressed={i === opened}
          tabIndex={i === focusable ? 0 : -1}
          onClick={() => {
            if (Date.now() - fingerOpened.current <= 600) return;
            toggle(i);
            engine.hush();
          }}
          className="dl-focus-ring-offset absolute top-0 left-0 cursor-pointer before:absolute before:inset-y-0 before:-inset-x-1"
          style={{
            top: BASELINE - BASE, width: BASE, height: BASE, borderRadius: BASE * RADIUS,
            transformOrigin: "50% 100%", transform: first.items[i],
          }}>
          <span aria-hidden data-tide-face=""
            className="absolute inset-0 origin-bottom border-[0.9px] border-[rgb(var(--dl-shadow-ink)/0.05)] bg-dl-canvas shadow-[0_7.2px_9.9px_rgb(0_0_0/0.08)]"
            style={{ borderRadius: BASE * RADIUS }} />
          <span aria-hidden data-tide-face=""
            className="absolute inset-0 origin-bottom bg-dl-inverse shadow-[0_7.2px_9.9px_rgb(0_0_0/0.08)]"
            style={{ background: item.hue && deep(item.hue, 94), borderRadius: BASE * RADIUS, opacity: i === opened ? 1 : 0, transition: `opacity var(--dl-motion-${i === opened ? "enter" : "exit"})` }} />
          <span aria-hidden data-tide-icon="" className="absolute inset-0 grid place-items-center text-dl-ink-primary" style={{ color: item.hue }}>
            {item.icon}
          </span>
          <span aria-hidden data-tide-icon="" className={cn("absolute inset-0 grid place-items-center", item.hue ? "text-white" : "text-dl-ink-inverse")}
            style={{ opacity: i === opened ? 1 : 0, transition: `opacity var(--dl-motion-${i === opened ? "enter" : "exit"})` }}>
            {item.icon}
          </span>
        </button>
      ))}
      <span aria-hidden ref={node => engine.attach("dot", node)}
        className="pointer-events-none absolute top-0 left-0 rounded-full bg-dl-inverse"
        style={{ width: 4.5, height: 4.5, transform: first.dot, opacity: opened >= 0 ? 1 : 0, transition: "opacity var(--dl-motion-enter)" }} />
      <span aria-hidden ref={node => engine.attach("bubble", node)}
        className="pointer-events-none absolute top-0 left-0" style={{ width: PILL_MAX, height: BUBBLE_H, opacity: 0 }}>
        <span ref={node => engine.attach("pill", node)} className="absolute inset-0 bg-dl-inverse"
          style={{ clipPath: `inset(0px ${PILL_MAX / 2}px round ${BUBBLE_H / 2}px)` }}>
          {items.map((item, i) => (
            <span key={item.value} ref={node => { engine.labels[i] = node; }}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 leading-none font-medium whitespace-nowrap text-dl-ink-inverse"
              style={{ fontSize: LABEL, opacity: 0 }}>
              {item.label}
            </span>
          ))}
        </span>
      </span>
    </div>
  );
}
