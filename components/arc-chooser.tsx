"use client";

import { Bell, Clock, Flag, Moon, Music, Sun } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, T_ENTER } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const GUTTER = 24;
export const ARC_WIDTH = 340 + GUTTER * 2;
export const ARC_HEIGHT = 176;
const CX = ARC_WIDTH / 2;
const CY = 276;
const R = 230;
export const STEP = 19.2;
const MAX_ANGLE = 48;
const BASE = 72;
const ICON = 28;
const WHEEL_PX = 100;

const SNAP = { k: 225, c: 18.6 };
const FOLLOW = { k: 784, c: 56 };
const CARRY = 0.1;
const MAX_V = 8;
const WHEEL_IDLE = 160;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export interface ArcChooserItem {
  value: string;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string; style?: CSSProperties; "aria-hidden"?: boolean }>;
}

export const ARC_ITEMS: ArcChooserItem[] = [
  { value: "night", label: "Night", icon: Moon },
  { value: "timer", label: "Timer", icon: Clock },
  { value: "morning", label: "Morning", icon: Sun },
  { value: "alarm", label: "Alarm", icon: Bell },
  { value: "sound", label: "Sound", icon: Music },
  { value: "focus", label: "Focus", icon: Flag },
];

export function lookAt(d: number) {
  const a = Math.abs(d) * STEP;
  const near = Math.min(a, STEP) / STEP;
  const size = BASE - 26 * near;
  const icon = ICON - 9 * near;
  const fill = clamp(1 - a / (STEP / 2));
  const ink = clamp((STEP - a) / (STEP / 2));
  const opacity = a <= STEP ? 1
    : a <= MAX_ANGLE ? 1 - (0.21 * (a - STEP)) / (STEP / 2)
      : Math.max(0, 0.37 * (1 - (a - MAX_ANGLE) / (STEP / 4)));
  const angle = (clamp(d * STEP, -MAX_ANGLE, MAX_ANGLE) * Math.PI) / 180;
  return {
    x: CX + R * Math.sin(angle),
    y: CY - R * Math.cos(angle),
    scale: size / BASE,
    glyph: icon / ICON / (size / BASE),
    fill,
    ink,
    opacity,
    z: 100 - Math.round(Math.abs(d) * 10),
  };
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

function itemStyle(d: number): CSSProperties {
  const l = lookAt(d);
  return {
    transform: `translate(${r4(l.x - BASE / 2)}px, ${r4(l.y - BASE / 2)}px) scale(${r4(l.scale)})`,
    opacity: r4(l.opacity),
    zIndex: l.z,
    pointerEvents: l.opacity < 0.05 ? "none" : undefined,
  };
}

const labelOpacity = (pos: number) => r4(1 - 1.4 * Math.min(0.5, Math.abs(pos - Math.round(pos))));

function rubber(raw: number, last: number) {
  const band = (x: number) => 0.6 * (1 - 1 / ((x * 0.55) / 0.6 + 1));
  if (raw < 0) return -band(-raw);
  if (raw > last) return last + band(raw - last);
  return raw;
}

type Mode = "idle" | "drag" | "snap" | "follow";
type Drag = {
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  startAngle: number;
  origin: number;
  start: number;
  index: number | null;
  moved: boolean;
  samples: { t: number; pos: number }[];
  detach?: () => void;
};

export interface ArcChooserProps {
  items?: ArcChooserItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  "aria-label"?: string;
  className?: string;
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function ArcChooser({
  items = ARC_ITEMS,
  value: controlled,
  defaultValue,
  onValueChange,
  "aria-label": ariaLabel = "Mode",
  className,
}: ArcChooserProps) {
  const last = items.length - 1;
  const indexOf = useCallback((v: string | undefined) => {
    const i = items.findIndex(item => item.value === v);
    return i < 0 ? 0 : i;
  }, [items]);

  const [initial] = useState(() => indexOf(controlled ?? defaultValue ?? items[Math.floor((items.length - 1) / 2)]?.value));
  const [selected, setSelected] = useState(initial);
  const [shown, setShown] = useState(initial);
  const [said, setSaid] = useState("");
  const reduced = useReducedMotion();

  const root = useRef<HTMLDivElement>(null);
  const arc = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const sim = useRef({ pos: initial, vel: 0, target: initial, mode: "idle" as Mode, time: 0, raf: 0 });
  const committed = useRef(initial);
  const shownRef = useRef(initial);
  const drag = useRef<Drag | null>(null);
  const tapped = useRef(false);
  const focusOrigin = useRef<number | null>(null);
  const wheel = useRef({ timer: 0, carry: 0 });
  const reducedRef = useRef(reduced);
  const onChange = useRef(onValueChange);
  useIsoLayoutEffect(() => {
    reducedRef.current = reduced;
    onChange.current = onValueChange;
  });

  const paint = useCallback(() => {
    const { pos } = sim.current;
    buttons.current.forEach((button, i) => {
      if (!button) return;
      const d = i - pos;
      const l = lookAt(d);
      const style = itemStyle(d);
      button.style.transform = style.transform as string;
      button.style.opacity = String(style.opacity);
      button.style.zIndex = String(style.zIndex);
      button.style.pointerEvents = style.pointerEvents ?? "";
      const parts = button.children;
      (parts[1] as HTMLElement).style.opacity = String(r4(l.fill));
      const glyph = parts[2] as HTMLElement;
      glyph.style.transform = `scale(${r4(l.glyph)})`;
      (glyph.children[1] as HTMLElement | SVGElement).style.opacity = String(r4(l.ink));
      (glyph.children[2] as HTMLElement | SVGElement).style.opacity = String(r4(l.fill));
    });
    if (label.current) label.current.style.opacity = String(labelOpacity(pos));
    const near = clamp(Math.round(pos), 0, last);
    if (near !== shownRef.current) {
      shownRef.current = near;
      setShown(near);
    }
  }, [last]);

  const run = useCallback(() => {
    const s = sim.current;
    if (s.raf) return;
    s.time = 0;
    const tick = (time: number) => {
      s.raf = 0;
      if (s.mode !== "snap" && s.mode !== "follow") return;
      const dt = Math.min(0.05, s.time ? (time - s.time) / 1000 : 1 / 60);
      s.time = time;
      const { k, c } = s.mode === "snap" ? SNAP : FOLLOW;
      const steps = Math.max(1, Math.ceil(dt * 240));
      const h = dt / steps;
      for (let n = 0; n < steps; n++) {
        s.vel += (-k * (s.pos - s.target) - c * s.vel) * h;
        s.pos += s.vel * h;
      }
      if (s.mode === "snap" && Math.abs(s.pos - s.target) < 5e-4 && Math.abs(s.vel) < 5e-3) {
        s.pos = s.target;
        s.vel = 0;
        s.mode = "idle";
      }
      paint();
      if (s.mode === "snap" || s.mode === "follow") s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  }, [paint]);

  const land = useCallback((index: number) => {
    const s = sim.current;
    cancelAnimationFrame(s.raf);
    s.raf = 0;
    const moved = s.pos !== index;
    s.pos = index;
    s.target = index;
    s.vel = 0;
    s.mode = "idle";
    paint();
    if (moved) {
      for (const el of [arc.current, label.current]) {
        el?.animate?.({ opacity: [0.35, 1] }, { duration: T_ENTER * 1000, easing: `cubic-bezier(${EASE_ENTER.join(",")})` });
      }
    }
  }, [paint]);

  const commit = useCallback((index: number, announce: boolean) => {
    if (index === committed.current) return;
    committed.current = index;
    setSelected(index);
    if (announce) setSaid(items[index].label);
    onChange.current?.(items[index].value);
  }, [items]);

  const goTo = useCallback((index: number, announce = false, velocity?: number) => {
    const next = clamp(index, 0, last);
    commit(next, announce);
    if (reducedRef.current) return land(next);
    const s = sim.current;
    if (velocity !== undefined) s.vel = velocity;
    s.target = next;
    s.mode = "snap";
    run();
  }, [commit, land, last, run]);

  useEffect(() => {
    if (controlled === undefined) return;
    const next = indexOf(controlled);
    if (next !== committed.current && !drag.current) goTo(next);
  }, [controlled, indexOf, goTo]);

  useEffect(() => () => {
    cancelAnimationFrame(sim.current.raf);
    sim.current.raf = 0;
    window.clearTimeout(wheel.current.timer);
    drag.current?.detach?.();
  }, []);

  const angleOf = (clientX: number, clientY: number) => {
    const rect = root.current!.getBoundingClientRect();
    const k = rect.width ? ARC_WIDTH / rect.width : 1;
    const x = (clientX - rect.left) * k;
    const y = (clientY - rect.top) * k;
    return (Math.atan2(x - CX, CY - y) * 180) / Math.PI;
  };

  const handlers = useRef<{ move: (e: PointerEvent) => void; end: (e: PointerEvent, cancel: boolean) => void }>({
    move: () => {}, end: () => {},
  });

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      drag.current.detach?.();
      drag.current = null;
    }
    const s = sim.current;
    cancelAnimationFrame(s.raf);
    s.raf = 0;
    window.clearTimeout(wheel.current.timer);
    s.mode = "drag";
    s.vel = 0;
    const el = event.currentTarget;
    let detach: (() => void) | undefined;
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, false); };
      const cancel = (e: PointerEvent) => { if (e.isTrusted) handlers.current.end(e, true); };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        try {
          if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
        } catch {
        }
      };
    }
    const hit = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
    drag.current = {
      pointerId: event.pointerId, trusted, detach,
      startX: event.clientX, startY: event.clientY,
      startAngle: angleOf(event.clientX, event.clientY),
      origin: s.pos, start: committed.current,
      index: hit ? Number(hit.dataset.index) : null,
      moved: false,
      samples: [{ t: performance.now(), pos: s.pos }],
    };
  }

  function onMove(event: PointerEvent) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    if (!d.moved && Math.hypot(event.clientX - d.startX, event.clientY - d.startY) < 4) return;
    d.moved = true;
    let turn = angleOf(event.clientX, event.clientY) - d.startAngle;
    if (turn > 180) turn -= 360;
    if (turn < -180) turn += 360;
    const s = sim.current;
    s.pos = rubber(d.origin - turn / STEP, last);
    const t = performance.now();
    d.samples.push({ t, pos: s.pos });
    while (d.samples.length > 2 && t - d.samples[0].t > 100) d.samples.shift();
    paint();
  }

  function swallowClick(trusted: boolean) {
    if (!trusted) return;
    tapped.current = true;
    window.setTimeout(() => { tapped.current = false; }, 400);
  }

  function finish(cancel: "escape" | "pointer" | false) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach?.();
    const s = sim.current;
    s.mode = "idle";
    if (cancel === "escape") return goTo(d.start, false, 0);
    if (!d.moved) {
      if (cancel) return goTo(committed.current, false, 0);
      swallowClick(d.trusted);
      return goTo(d.index ?? committed.current, d.trusted);
    }
    swallowClick(d.trusted);
    const now = performance.now();
    const recent = d.samples.filter(p => now - p.t <= 100);
    let v = 0;
    if (!cancel && recent.length > 1 && now - recent[recent.length - 1].t < 60) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      if (b.t > a.t) v = clamp(((b.pos - a.pos) / (b.t - a.t)) * 1000, -MAX_V, MAX_V);
    }
    goTo(Math.round(clamp(s.pos + v * CARRY, 0, last)), d.trusted, v);
  }

  useIsoLayoutEffect(() => {
    handlers.current = {
      move: onMove,
      end: (e, cancel) => {
        const d = drag.current;
        if (!d || d.pointerId !== e.pointerId) return;
        finish(cancel ? "pointer" : false);
      },
    };
  });

  const synthetic = (e: ReactPointerEvent) => !e.nativeEvent.isTrusted && !!drag.current && !drag.current.trusted;

  function choose(index: number, trusted: boolean) {
    if (index === committed.current) return;
    goTo(index);
    if (trusted) buttons.current[index]?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !event.isTrusted) return;
      const d = drag.current;
      const origin = focusOrigin.current;
      const focused = !!arc.current?.contains(document.activeElement);
      if (d?.trusted) {
        event.preventDefault();
        event.stopPropagation();
        finish("escape");
      } else if (!d && focused && origin !== null && origin !== committed.current) {
        event.preventDefault();
        event.stopPropagation();
        choose(origin, true);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      if (drag.current) return;
      const px = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 300 : 1);
      const s = sim.current;
      const w = wheel.current;
      window.clearTimeout(w.timer);
      if (reducedRef.current) {
        w.carry += px / WHEEL_PX;
        const n = Math.trunc(w.carry);
        if (n) {
          w.carry -= n;
          goTo(committed.current + n, event.isTrusted);
        }
        w.timer = window.setTimeout(() => { w.carry = 0; }, WHEEL_IDLE);
        return;
      }
      const from = s.mode === "follow" ? s.target : s.pos;
      s.target = clamp(from + px / WHEEL_PX, -0.3, last + 0.3);
      s.mode = "follow";
      run();
      const trusted = event.isTrusted;
      w.timer = window.setTimeout(() => {
        if (sim.current.mode !== "follow") return;
        goTo(Math.round(clamp(sim.current.target, 0, last)), trusted);
      }, WHEEL_IDLE);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [goTo, last, run]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (drag.current) return;
    const at = committed.current;
    if (event.key === "Escape") {
      const origin = focusOrigin.current;
      if (origin !== null && origin !== at) {
        event.preventDefault();
        event.stopPropagation();
        choose(origin, event.nativeEvent.isTrusted);
      }
      return;
    }
    const moves: Record<string, number> = {
      ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: last,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    choose(clamp(moves[event.key], 0, last), event.nativeEvent.isTrusted);
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focusOrigin.current = committed.current;
  }
  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focusOrigin.current = null;
  }

  return (
    <div
      ref={root}
      data-arc-chooser=""
      className={cn("relative shrink-0 touch-pan-y select-none", className)}
      style={{ width: ARC_WIDTH, height: ARC_HEIGHT, WebkitTapHighlightColor: "transparent" }}
      onPointerDown={onPointerDown}
      onPointerMove={e => { if (synthetic(e)) onMove(e.nativeEvent); }}
      onPointerUp={e => { if (synthetic(e) && drag.current!.pointerId === e.pointerId) finish(false); }}
      onPointerCancel={e => { if (synthetic(e) && drag.current!.pointerId === e.pointerId) finish("pointer"); }}
    >
      <div
        ref={arc}
        role="radiogroup"
        aria-label={ariaLabel}
        className="absolute inset-0"
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {items.map((item, i) => {
          const Icon = item.icon;
          const l = lookAt(i - initial);
          return (
            <button
              key={item.value}
              ref={el => { buttons.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={i === selected}
              aria-label={item.label}
              tabIndex={i === selected ? 0 : -1}
              data-index={i}
              className="absolute top-0 left-0 size-[72px] origin-center cursor-pointer rounded-full outline-none focus-visible:outline-[1.5px] focus-visible:outline-offset-[3px] focus-visible:outline-dl-ink-primary focus-visible:outline-solid"
              style={itemStyle(i - initial)}
              onClick={event => {
                if (tapped.current) {
                  tapped.current = false;
                  return;
                }
                goTo(i, event.nativeEvent.isTrusted);
              }}
            >
              <span aria-hidden="true" className="absolute inset-0 rounded-full border border-dl-ink-primary/5 bg-dl-canvas shadow-[0_8px_11px_rgb(0_0_0/0.08)]" />
              <span aria-hidden="true" className="absolute inset-0 rounded-full bg-dl-inverse shadow-[0_14px_14px_rgb(0_0_0/0.22)]" style={{ opacity: r4(l.fill) }} />
              <span aria-hidden="true" className="absolute inset-0 grid place-items-center" style={{ transform: `scale(${r4(l.glyph)})` }}>
                <Icon aria-hidden size={ICON} strokeWidth={2} className="col-start-1 row-start-1 text-dl-ink-secondary" />
                <Icon aria-hidden size={ICON} strokeWidth={2} className="col-start-1 row-start-1 text-dl-ink-primary" style={{ opacity: r4(l.ink) }} />
                <Icon aria-hidden size={ICON} strokeWidth={2} className="col-start-1 row-start-1 text-dl-ink-inverse" style={{ opacity: r4(l.fill) }} />
              </span>
            </button>
          );
        })}
      </div>
      <span
        ref={label}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[122px] flex h-11 items-center justify-center text-[30px] leading-none font-semibold tracking-[-1px] whitespace-nowrap text-dl-ink-primary"
        style={{ opacity: labelOpacity(initial) }}
      >
        {items[shown].label}
      </span>
      <span role="status" className="sr-only">{said}</span>
    </div>
  );
}
