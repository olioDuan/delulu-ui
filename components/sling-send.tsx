"use client";

import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { easeMicro, T_ENTER, T_EXIT, T_MICRO, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface SlingShot {
  /** Launch direction in degrees, screen axes: 0 is right, 90 is down. */
  angle: number;
  /** How far the band was drawn, 0 to 1. A tap or Enter sends at a fixed medium power. */
  power: number;
}

export interface SlingSendProps {
  /** Called once per send, the moment the button leaves the band. */
  onSend?: (shot: SlingShot) => void;
  /** Accessible name of the button. */
  label?: string;
  className?: string;
}

const W = 320;
const H = 240;
const CX = W / 2;
const CY = H / 2;
const HALF = 88;
const BUTTON = 54;
const SOFT = 60;
export const MAX_PULL = 92;
export const SEND_PULL = 36;
const AUTO_PULL = { x: -34, y: 28 };

const SNAP = { k: 360, c: 4 };
const RETURN = { k: 520, c: 23 };
const BAND = { k: 700, c: 7 };
const KEY = { k: 900, c: 60 };
const GRAVITY = 520;
const AIR = 3.2;
const DOT_STEP = 28;
const DOTS = [
  { r: 5.4, o: 0.09 },
  { r: 6.8, o: 0.12 },
  { r: 8.2, o: 0.16 },
  { r: 9.6, o: 0.19 },
] as const;
const FLIGHT_FADE = [0.14, 0.4] as const;
const REGROW_AT = 0.28;
const MAX_RELEASE_SPEED = 2600;

type Vec = { x: number; y: number };
type Phase = "rest" | "pull" | "return" | "snap" | "flight";

interface Drag {
  pointerId: number;
  trusted: boolean;
  startX: number;
  startY: number;
  base: Vec;
  scale: number;
  travelled: number;
  samples: { t: number; x: number; y: number }[];
  detach?: () => void;
}

interface Sim {
  phase: Phase;
  p: Vec;
  v: Vec;
  key: Vec | null;
  drag: Drag | null;
  from: Vec;
  band: Vec | null;
  bv: Vec;
  ghost: { p: Vec; v: Vec; t: number; dist: number; dots: number } | null;
  since: number;
  dots: { p: Vec; born: number }[];
  auto: { t: number; from: Vec } | null;
  grow: number | null;
  last: number;
}

const len = (v: Vec) => Math.hypot(v.x, v.y);

export function stretch(d: Vec): Vec {
  const l = len(d);
  if (l <= SOFT) return d;
  const span = MAX_PULL - SOFT;
  const k = (SOFT + span * (1 - Math.exp(-(l - SOFT) / span))) / l;
  return { x: d.x * k, y: d.y * k };
}

function SendIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 21 21" fill="none" aria-hidden="true" className="block">
      <path
        d="M12.72 18.98a.44.44 0 0 0 .82-.02l5.69-16.63a.44.44 0 0 0-.56-.56L2.05 7.46a.44.44 0 0 0-.02.82l6.94 2.78c.22.09.42.22.59.39.17.17.3.37.38.59l2.78 6.94Z"
        stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
      />
      <path d="M19.12 1.88 9.55 11.45" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const FACE = "absolute top-0 left-0 grid place-items-center rounded-full border border-dl-ink-primary/5 bg-dl-canvas text-dl-ink-primary shadow-[0_8px_11px_rgb(0_0_0/0.08)]";
const DEEP = "pointer-events-none absolute -inset-px rounded-[inherit] shadow-[0_18px_17px_rgb(0_0_0/0.18)]";

export function SlingSend({ onSend, label = "Send", className }: SlingSendProps) {
  const reduced = useReducedMotion();
  const hintId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const deep = useRef<HTMLSpanElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const band = useRef<SVGPathElement>(null);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const frame = useRef(0);
  const [sent, setSent] = useState(0);

  const sim = useRef<Sim>({
    phase: "rest", p: { x: 0, y: 0 }, v: { x: 0, y: 0 }, key: null, drag: null, from: { x: 0, y: 0 },
    band: null, bv: { x: 0, y: 0 }, ghost: null, since: 0, dots: [], auto: null, grow: null, last: 0,
  });
  const live = useRef({ onSend, reduced });
  useLayoutEffect(() => {
    live.current = { onSend, reduced };
  });

  function draw(tremble = 0) {
    const s = sim.current;
    const btn = button.current;
    if (!btn) return;
    const jx = tremble ? (Math.random() - 0.5) * 2 * tremble : 0;
    const jy = tremble ? (Math.random() - 0.5) * 2 * tremble : 0;
    const bx = s.p.x + jx;
    const by = s.p.y + jy;
    const tension = Math.min(1, len(s.p) / MAX_PULL);

    let scale = 1;
    let opacity = 1;
    if (s.phase === "flight") {
      if (s.grow === null) {
        opacity = 0;
        scale = 0.25;
      } else if (live.current.reduced) {
        opacity = Math.min(1, s.grow / T_ENTER);
      } else {
        scale = 0.25 + 0.75 * easeMicro(Math.min(1, s.grow / T_MICRO));
        opacity = Math.min(1, s.grow / (T_ENTER / 2));
      }
    }
    btn.style.transform = `translate(${bx}px, ${by}px) scale(${scale})`;
    btn.style.opacity = String(opacity);
    if (deep.current) deep.current.style.opacity = s.phase === "flight" ? "0" : String(tension);

    const path = band.current;
    if (path) {
      if (s.band) {
        const qx = CX + 2 * s.band.x;
        const qy = CY + 2 * s.band.y;
        path.setAttribute("d", `M${CX - HALF} ${CY}Q${qx} ${qy} ${CX + HALF} ${CY}`);
        path.setAttribute("stroke-width", "4");
      } else {
        path.setAttribute("d", `M${CX - HALF} ${CY}L${CX + bx} ${CY + by}L${CX + HALF} ${CY}`);
        path.setAttribute("stroke-width", String(4 - 1.5 * tension));
      }
    }

    const g = ghost.current;
    if (g) {
      if (s.ghost) {
        const t = s.ghost.t;
        const fade = live.current.reduced
          ? Math.min(1, t / T_EXIT)
          : Math.max(0, Math.min(1, (t - FLIGHT_FADE[0]) / (FLIGHT_FADE[1] - FLIGHT_FADE[0])));
        g.style.transform = `translate(${s.ghost.p.x}px, ${s.ghost.p.y}px) scale(${live.current.reduced ? 1 : 1 - 0.14 * fade})`;
        g.style.opacity = String(1 - fade);
        g.style.visibility = "visible";
      } else {
        g.style.visibility = "hidden";
      }
    }

    DOTS.forEach((spec, i) => {
      const el = dots.current[i];
      if (!el) return;
      const dot = s.dots[i];
      if (!dot) {
        el.setAttribute("opacity", "0");
        return;
      }
      const age = s.since - dot.born;
      const fadeAt = FLIGHT_FADE[1] + i * 0.04;
      const grow = Math.min(1, age / 0.12);
      const out = Math.max(0, Math.min(1, (s.since - fadeAt) / T_EXIT));
      el.setAttribute("cx", String(CX + dot.p.x));
      el.setAttribute("cy", String(CY + dot.p.y));
      el.setAttribute("r", String(spec.r * (0.5 + 0.5 * grow)));
      el.setAttribute("opacity", String(spec.o * grow * (1 - out)));
    });

    root.current?.setAttribute("data-state", s.phase);
  }

  function kick() {
    if (frame.current) return;
    sim.current.last = performance.now();
    frame.current = requestAnimationFrame(tick);
  }

  function tick() {
    frame.current = 0;
    const s = sim.current;
    const now = performance.now();
    const dt = Math.min(1 / 30, Math.max(0, (now - s.last) / 1000));
    s.last = now;
    let tremble = 0;

    if (s.phase === "pull") {
      if (s.auto) {
        s.auto.t += dt;
        const q = Math.min(1, s.auto.t / T_PRESS);
        const e = 1 - (1 - q) ** 3;
        s.p = { x: s.auto.from.x + (AUTO_PULL.x - s.auto.from.x) * e, y: s.auto.from.y + (AUTO_PULL.y - s.auto.from.y) * e };
        if (q >= 1) {
          s.auto = null;
          release({ x: 0, y: 0 });
        }
      } else if (s.key) {
        spring(s.p, s.v, s.key, KEY, dt);
      }
      const tension = len(s.p) / MAX_PULL;
      if (s.phase === "pull" && !live.current.reduced && tension > 0.82) tremble = ((tension - 0.82) / 0.18) * 0.9;
    } else if (s.phase === "return") {
      spring(s.p, s.v, { x: 0, y: 0 }, RETURN, dt);
      if (len(s.p) < 0.2 && len(s.v) < 4) settle();
    } else if (s.phase === "snap") {
      spring(s.p, s.v, { x: 0, y: 0 }, SNAP, dt);
      if (s.p.x * s.from.x + s.p.y * s.from.y <= 0) launch();
    }

    if (s.phase === "flight") {
      s.since += dt;
      const g = s.ghost;
      if (g) {
        g.t += dt;
        if (!live.current.reduced) {
          g.v.y += GRAVITY * dt;
          const air = Math.exp(-AIR * dt);
          g.v.x *= air;
          g.v.y *= air;
          const step = { x: g.v.x * dt, y: g.v.y * dt };
          g.p.x += step.x;
          g.p.y += step.y;
          g.dist += len(step);
          while (g.dots < DOTS.length && g.dist >= (g.dots + 1) * DOT_STEP) {
            s.dots.push({ p: { x: g.p.x, y: g.p.y }, born: s.since });
            g.dots += 1;
          }
        }
        if (g.t >= (live.current.reduced ? T_EXIT : FLIGHT_FADE[1])) s.ghost = null;
      }
      if (s.band) {
        spring(s.band, s.bv, { x: 0, y: 0 }, BAND, dt);
        if (len(s.band) < 0.4 && len(s.bv) < 8) s.band = null;
      }
      if (s.grow === null && s.since >= (live.current.reduced ? T_EXIT * 0.6 : REGROW_AT)) s.grow = 0;
      else if (s.grow !== null) s.grow += dt;
      const dotsDone = s.dots.length === 0 || s.since >= FLIGHT_FADE[1] + DOTS.length * 0.04 + T_EXIT;
      const grown = s.grow !== null && s.grow >= Math.max(T_MICRO, T_ENTER);
      if (!s.ghost && !s.band && dotsDone && grown) settle();
    }

    draw(tremble);
    if (s.phase !== "rest") frame.current = requestAnimationFrame(tick);
  }

  function spring(p: Vec, v: Vec, to: Vec, { k, c }: { k: number; c: number }, dt: number) {
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      v.x += (-k * (p.x - to.x) - c * v.x) * h;
      v.y += (-k * (p.y - to.y) - c * v.y) * h;
      p.x += v.x * h;
      p.y += v.y * h;
    }
  }

  function settle() {
    const s = sim.current;
    s.phase = "rest";
    s.p = { x: 0, y: 0 };
    s.v = { x: 0, y: 0 };
    s.key = null;
    s.auto = null;
    s.band = null;
    s.ghost = null;
    s.dots = [];
    s.grow = null;
  }

  function release(v: Vec) {
    const s = sim.current;
    s.key = null;
    const speed = len(v);
    s.v = speed > MAX_RELEASE_SPEED ? { x: (v.x / speed) * MAX_RELEASE_SPEED, y: (v.y / speed) * MAX_RELEASE_SPEED } : { ...v };
    if (len(s.p) < SEND_PULL) {
      if (live.current.reduced) {
        settle();
        draw();
        return;
      }
      s.phase = "return";
    } else {
      s.from = { ...s.p };
      if (live.current.reduced) {
        launch();
        draw();
        kick();
        return;
      }
      s.phase = "snap";
    }
    kick();
  }

  function launch() {
    const s = sim.current;
    const from = s.from;
    const power = Math.min(1, len(from) / MAX_PULL);
    const reduced = live.current.reduced;
    const dir = { x: -from.x / (len(from) || 1), y: -from.y / (len(from) || 1) };
    const along = s.v.x * dir.x + s.v.y * dir.y;
    const minimum = 700 + 600 * power;
    const v = along < minimum ? { x: s.v.x + dir.x * (minimum - along), y: s.v.y + dir.y * (minimum - along) } : { ...s.v };
    s.ghost = { p: { x: reduced ? from.x : s.p.x, y: reduced ? from.y : s.p.y }, v, t: 0, dist: 0, dots: 0 };
    s.band = reduced ? null : { ...s.p };
    s.bv = { x: v.x * 0.2, y: v.y * 0.2 };
    s.phase = "flight";
    s.since = 0;
    s.dots = [];
    s.grow = null;
    s.p = { x: 0, y: 0 };
    s.v = { x: 0, y: 0 };
    setSent(n => n + 1);
    live.current.onSend?.({ angle: Math.round((Math.atan2(dir.y, dir.x) * 180) / Math.PI) || 0, power: Math.round(power * 100) / 100 });
  }

  function autoSend() {
    const s = sim.current;
    if (s.phase === "flight" && s.grow !== null) finishGrow();
    if (s.auto || s.key || s.phase === "snap" || s.phase === "flight") return;
    detachDrag();
    if (live.current.reduced) {
      s.p = { x: 0, y: 0 };
      s.from = { ...AUTO_PULL };
      launch();
      kick();
      return;
    }
    s.phase = "pull";
    s.key = null;
    s.v = { x: 0, y: 0 };
    s.auto = { t: 0, from: { ...s.p } };
    kick();
  }

  function finishGrow() {
    const s = sim.current;
    s.ghost = null;
    s.dots = [];
    s.band = null;
    settle();
  }

  function cancel() {
    const s = sim.current;
    detachDrag();
    s.key = null;
    s.auto = null;
    if (s.phase !== "pull") return;
    if (live.current.reduced) {
      settle();
      draw();
      return;
    }
    s.phase = "return";
    kick();
  }

  function detachDrag() {
    const d = sim.current.drag;
    if (!d) return;
    d.detach?.();
    sim.current.drag = null;
  }

  function scaleOf() {
    const el = root.current;
    if (!el || !el.offsetWidth) return 1;
    const s = el.getBoundingClientRect().width / el.offsetWidth;
    return s > 0 ? s : 1;
  }

  function grab(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    const trusted = event.nativeEvent.isTrusted;
    const s = sim.current;
    if (s.drag) {
      if (!trusted || s.drag.trusted) return;
      detachDrag();
    }
    if (s.phase === "flight") {
      if (s.grow === null) return;
      finishGrow();
    }
    if (s.phase === "snap" || s.auto) return;
    let detach: (() => void) | undefined;
    if (trusted) {
      const el = event.currentTarget;
      const id = event.pointerId;
      try {
        el.setPointerCapture(id);
      } catch {
      }
      const move = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.move(e); };
      const up = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.up(e); };
      const lost = (e: PointerEvent) => { if (e.isTrusted && e.pointerId === id) handlers.current.cancel(); };
      const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && e.isTrusted) handlers.current.cancel(); };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", lost, true);
      document.addEventListener("keydown", esc);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", lost, true);
        document.removeEventListener("keydown", esc);
        try {
          if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
        } catch {
        }
      };
    }
    s.phase = "pull";
    s.key = null;
    s.v = { x: 0, y: 0 };
    s.drag = {
      pointerId: event.pointerId, trusted, startX: event.clientX, startY: event.clientY, base: { ...s.p }, scale: scaleOf(),
      travelled: 0, samples: [{ t: performance.now(), x: s.p.x, y: s.p.y }], detach,
    };
    kick();
  }

  function follow(e: { clientX: number; clientY: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d || s.phase !== "pull") return;
    const dx = (e.clientX - d.startX) / d.scale;
    const dy = (e.clientY - d.startY) / d.scale;
    d.travelled = Math.max(d.travelled, Math.hypot(e.clientX - d.startX, e.clientY - d.startY));
    s.p = stretch({ x: d.base.x + dx, y: d.base.y + dy });
    const t = performance.now();
    d.samples.push({ t, x: s.p.x, y: s.p.y });
    while (d.samples.length > 2 && t - d.samples[0].t > 80) d.samples.shift();
    if (live.current.reduced) draw();
    else kick();
  }

  function letGo(e: { clientX: number; clientY: number }) {
    const s = sim.current;
    const d = s.drag;
    if (!d) return;
    follow(e);
    detachDrag();
    if (d.travelled < 5) {
      autoSend();
      return;
    }
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const span = (last.t - first.t) / 1000;
    release(span > 0.004 ? { x: (last.x - first.x) / span, y: (last.y - first.y) / span } : { x: 0, y: 0 });
  }

  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }>({
    move: () => {}, up: () => {}, cancel: () => {},
  });
  useLayoutEffect(() => {
    handlers.current = { move: follow, up: letGo, cancel };
  });

  const synthetic = (e: ReactPointerEvent) => {
    const d = sim.current.drag;
    return !e.nativeEvent.isTrusted && d !== null && !d.trusted && d.pointerId === e.pointerId;
  };

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const s = sim.current;
    const arrows: Record<string, Vec> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
    const dir = arrows[event.key];
    if (dir) {
      event.preventDefault();
      if (s.drag || s.auto || s.phase === "snap") return;
      if (s.phase === "flight") {
        if (s.grow === null) return;
        finishGrow();
      }
      const step = event.shiftKey ? 24 : 12;
      const from = s.key ?? s.p;
      let next = { x: from.x + dir.x * step, y: from.y + dir.y * step };
      const l = len(next);
      if (l > MAX_PULL) next = { x: (next.x / l) * MAX_PULL, y: (next.y / l) * MAX_PULL };
      s.phase = "pull";
      s.key = next;
      if (live.current.reduced) {
        s.p = { ...next };
        draw();
      } else kick();
      return;
    }
    if (event.key === "Escape") {
      if (s.phase === "pull" && !s.auto) {
        event.preventDefault();
        cancel();
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (s.phase === "pull" && s.key) {
        s.p = { ...s.key };
        release({ x: 0, y: 0 });
        return;
      }
      autoSend();
    }
  }

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    sim.current.drag?.detach?.();
  }, []);

  const at = (x: number, y: number) => ({ left: x - BUTTON / 2, top: y - BUTTON / 2, width: BUTTON, height: BUTTON });

  return (
    <div
      ref={root}
      data-sling-send=""
      data-state="rest"
      className={cn("relative font-sans select-none", className)}
      style={{ width: W, height: H }}
    >
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" className="absolute inset-0 overflow-visible text-dl-ink-primary">
        {DOTS.map((dot, i) => (
          <circle key={i} ref={el => { dots.current[i] = el; }} data-dot={i} cx={CX} cy={CY} r={dot.r} fill="currentColor" opacity={0} />
        ))}
        <path
          ref={band}
          data-band=""
          d={`M${CX - HALF} ${CY}L${CX} ${CY}L${CX + HALF} ${CY}`}
          fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"
        />
        <circle cx={CX - HALF} cy={CY} r={7} fill="currentColor" />
        <circle cx={CX + HALF} cy={CY} r={7} fill="currentColor" />
      </svg>

      <div ref={ghost} aria-hidden="true" data-ghost="" className={cn(FACE, "pointer-events-none")} style={{ ...at(CX, CY), visibility: "hidden" }}>
        <span className={DEEP} />
        <SendIcon />
      </div>

      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-describedby={hintId}
        className={cn(
          FACE,
          "cursor-grab touch-none active:cursor-grabbing",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
        )}
        style={at(CX, CY)}
        onPointerDown={grab}
        onPointerMove={e => { if (synthetic(e)) follow(e); }}
        onPointerUp={e => { if (synthetic(e)) letGo(e); }}
        onPointerCancel={e => { if (synthetic(e)) cancel(); }}
        onKeyDown={onKeyDown}
        onKeyUp={e => { if (e.key === " ") e.preventDefault(); }}
        onBlur={() => { if (sim.current.key) cancel(); }}
        onClick={(e: ReactMouseEvent) => {
          if (e.detail === 0) autoSend();
        }}
        onContextMenu={e => { if (sim.current.drag) e.preventDefault(); }}
      >
        <span ref={deep} className={DEEP} style={{ opacity: 0 }} />
        <SendIcon />
      </button>

      <span id={hintId} className="sr-only">Pull back and let go to send. Arrow keys pull, Enter sends, Escape cancels.</span>
      <span className="sr-only" aria-live="polite">{sent > 0 ? <span key={sent}>Sent</span> : null}</span>
    </div>
  );
}
