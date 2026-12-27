"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { bezier, EASE_ENTER, T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";

const DOT = 14;
const GAP = 12;
const LONG = 92;
const STRETCH = LONG - DOT;
const PITCH = DOT + GAP;
const stripWidth = (count: number) => count * DOT + (count - 1) * GAP + STRETCH;

const DRAG_SLOP = 4;
const HIT = 44;
const STAGGER = 40;
const SPRING = { k: 420, c: 36 };
const MAX_FLING = 6;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 100) / 100;
const enterEase = bezier(EASE_ENTER);

type Frame = { w: number[]; f: number[]; a: number[] };

function restFrame(count: number, step: number, p: number, keep?: Frame): Frame {
  const frame: Frame = { w: [], f: [], a: [] };
  for (let i = 0; i < count; i++) {
    frame.w.push(i === step ? LONG : DOT);
    frame.f.push(i < step ? 1 : i === step ? p : (keep?.f[i] ?? 0));
    frame.a.push(i <= step ? 1 : 0);
  }
  return frame;
}

function scrubFrame(count: number, pos: number): Frame {
  const frame: Frame = { w: [], f: [], a: [] };
  for (let i = 0; i < count; i++) {
    frame.w.push(DOT + STRETCH * Math.max(0, 1 - Math.abs(i - pos)));
    frame.f.push(clamp(pos - i));
    frame.a.push(clamp(pos - i + 1));
  }
  return frame;
}

function layerStyles(frame: Frame) {
  const total = stripWidth(frame.w.length);
  const clip = (x: number, w: number) => `inset(0px ${round(Math.max(0, total - x - w))}px 0px ${round(x)}px round ${DOT / 2}px)`;
  let x = 0;
  return frame.w.map((w, i) => {
    const filled = DOT + (w - DOT) * frame.f[i];
    const style = {
      track: clip(x, w),
      fill: clip(x, filled),
      opacity: round(frame.a[i]),
      covered: frame.a[i] > 0.999 && filled > w - 0.05,
    };
    x += w + GAP;
    return style;
  });
}

type Pt = readonly [number, number];
const BEAD_W = 5;
const TRI_R = 3;
const BEADS: readonly (readonly Pt[])[] = [
  [[5, 4.5], [5, 4.5], [5, 15.5], [5, 15.5]],
  [[15, 4.5], [15, 4.5], [15, 15.5], [15, 15.5]],
];
const TRIANGLE: readonly (readonly Pt[])[] = [
  [[6.5, 4.5], [11, 7.25], [11, 12.75], [6.5, 15.5]],
  [[11, 7.25], [15.5, 10], [15.5, 10], [11, 12.75]],
];
const BOB = 1.5;
const BOB_MS = 1200;
const BOB_IN = 600;
const SQUASH_MS = 140;
const MORPH = { k: 150, c: 18.5 };

function iconShape(m: number, bob: readonly [number, number] = [0, 0], squash = 0) {
  const d = [0, 1].map(h => {
    const pts = BEADS[h].map(([x, y], i) => {
      const mid = 10;
      const by = mid + (y - mid) * (1 - 0.22 * squash) + bob[h];
      const [tx, ty] = TRIANGLE[h][i];
      return [x + (tx - x) * m, by + (ty - by) * m];
    });
    return `M${pts.map(([x, y]) => `${round(x)} ${round(y)}`).join("L")}Z`;
  }).join("");
  const width = BEAD_W + (TRI_R * 2 - BEAD_W) * m + 0.8 * squash * (1 - clamp(m));
  return { d, width: round(width) };
}

type IconPaint = { main: ReturnType<typeof iconShape>; mainOpacity: number; alt: number };
type Host = {
  paint: (styles: ReturnType<typeof layerStyles>) => void;
  change: (step: number, playing: boolean) => void;
  icon: (icon: IconPaint) => void;
};
type Blend = { from: Frame; at: number; ms: number; delay: number[] };

class Engine {
  step: number;
  playing: boolean;
  private p = 0;
  private duration = 3000;
  private reduced = false;
  private host: Host | null = null;
  private shown: Frame;
  private blend: Blend | null = null;
  private pos: number | null = null;
  private held = false;
  private spring: { to: number; v: number } | null = null;
  private samples: { t: number; pos: number }[] = [];
  private origin = { step: 0, p: 0 };
  private raf = 0;
  private last = 0;
  private morph: { x: number; v: number };
  private bobT = 0;
  private bobAmp = 0;
  private squashAt = -Infinity;
  private fade: number;
  private visible = true;

  readonly count: number;

  constructor(count: number, step: number, playing: boolean) {
    this.count = count;
    this.step = step;
    this.playing = playing;
    this.shown = restFrame(count, step, 0);
    this.morph = { x: playing ? 0 : 1, v: 0 };
    this.fade = playing ? 0 : 1;
    this.bobAmp = playing ? 1 : 0;
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    this.wake();
  }

  private iconTarget() {
    return this.playing ? 0 : 1;
  }

  private iconMoving() {
    const to = this.iconTarget();
    if (this.reduced) return Math.abs(this.fade - to) > 0.001;
    const m = this.morph;
    return Math.abs(m.x - to) > 0.001 || Math.abs(m.v) > 0.01 || (this.playing && this.visible) ||
      this.bobAmp > 0.001 || performance.now() - this.squashAt < SQUASH_MS;
  }

  private stepIcon(dt: number, now: number) {
    const to = this.iconTarget();
    if (this.reduced) {
      const rate = dt / (T_ENTER * 1000);
      this.fade = to > this.fade ? Math.min(to, this.fade + rate) : Math.max(to, this.fade - rate);
      this.morph = { x: to, v: 0 };
      this.bobAmp = 0;
    } else {
      this.fade = to;
      const m = this.morph;
      for (let left = dt / 1000; left > 0; left -= 0.004) {
        const h = Math.min(0.004, left);
        m.v += (-MORPH.k * (m.x - to) - MORPH.c * m.v) * h;
        m.x += m.v * h;
      }
      if (Math.abs(m.x - to) < 0.001 && Math.abs(m.v) < 0.01) this.morph = { x: to, v: 0 };
      const split = this.playing && this.morph.x < 0.05;
      this.bobAmp = split ? Math.min(1, this.bobAmp + dt / BOB_IN) : Math.max(0, this.bobAmp - dt / 150);
      if (this.visible && this.bobAmp > 0) this.bobT += dt;
    }
    if (this.visible) this.paintIcon(now);
  }

  private paintIcon(now: number) {
    if (!this.host) return;
    if (this.reduced) {
      this.host.icon({ main: iconShape(0), mainOpacity: round(1 - this.fade), alt: round(this.fade) });
      return;
    }
    const m = this.morph.x;
    const a = BOB * this.bobAmp * (1 - clamp(m)) * Math.sin((2 * Math.PI * this.bobT) / BOB_MS);
    const st = now - this.squashAt;
    const squash = st >= 0 && st < SQUASH_MS ? Math.sin((Math.PI * st) / SQUASH_MS) : 0;
    this.host.icon({ main: iconShape(m, [a, -a], squash), mainOpacity: 1, alt: 0 });
  }

  configure(duration: number, reduced: boolean) {
    this.duration = Math.max(1, duration);
    this.reduced = reduced;
  }

  attach(host: Host) {
    this.host = host;
    this.paint(performance.now());
    this.paintIcon(performance.now());
    this.wake();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.host = null;
  }

  private wake() {
    if (this.raf || !this.host) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    this.raf = 0;
    const now = performance.now();
    const dt = Math.min(100, now - this.last);
    this.last = now;
    if (this.spring) this.settle(dt / 1000);
    else if (this.playing && !this.held) this.advance(dt, now);
    this.paint(now);
    this.stepIcon(dt, now);
    if ((this.playing && !this.held) || this.spring || this.blend || this.iconMoving()) this.raf = requestAnimationFrame(this.tick);
  };

  private advance(dt: number, now: number) {
    this.p = Math.min(1, this.p + dt / this.duration);
    if (this.p < 1) return;
    if (this.step < this.count - 1) {
      this.startBlend(now, T_TRAVEL);
      this.step += 1;
      this.p = 0;
      if (!this.reduced) this.squashAt = now;
    } else {
      this.playing = false;
    }
    this.emit();
  }

  private settle(seconds: number) {
    const s = this.spring!;
    let pos = this.pos!;
    for (let left = seconds; left > 0; left -= 0.004) {
      const h = Math.min(0.004, left);
      s.v += (-SPRING.k * (pos - s.to) - SPRING.c * s.v) * h;
      pos += s.v * h;
      if (pos < 0 || pos > this.count - 1) {
        pos = clamp(pos, 0, this.count - 1);
        s.v = 0;
      }
    }
    if (Math.abs(pos - s.to) < 0.004 && Math.abs(s.v) < 0.05) {
      this.spring = null;
      this.pos = null;
    } else {
      this.pos = pos;
    }
  }

  private paint(now: number) {
    const target = this.pos === null ? restFrame(this.count, this.step, this.p, this.blend?.from) : scrubFrame(this.count, this.pos);
    let frame = target;
    const blend = this.blend;
    if (blend) {
      const t = now - blend.at;
      const move = this.reduced ? 1 : travelEase(clamp(t / blend.ms));
      const fadeMs = this.reduced ? T_EXIT * 1000 : blend.ms;
      const delay = (i: number) => (this.reduced ? 0 : blend.delay[i]);
      const fade = (i: number) => enterEase(clamp((t - delay(i)) / fadeMs));
      const mix = (a: number, b: number, e: number) => (e >= 1 ? b : a + (b - a) * e);
      frame = {
        w: target.w.map((w, i) => mix(blend.from.w[i], w, move)),
        f: target.f.map((f, i) => mix(blend.from.f[i], f, move)),
        a: target.a.map((a, i) => mix(blend.from.a[i], a, fade(i))),
      };
      if (t >= fadeMs + Math.max(...blend.delay.map((_, i) => delay(i)))) this.blend = null;
    }
    this.shown = frame;
    this.host?.paint(layerStyles(frame));
  }

  private startBlend(now: number, seconds: number, delay?: number[]) {
    const { w, f, a } = this.shown;
    this.blend = {
      from: { w: [...w], f: f.map((v, i) => (a[i] < 0.01 ? 0 : v)), a: [...a] },
      at: now,
      ms: seconds * 1000,
      delay: delay ?? w.map(() => 0),
    };
  }

  private emit() {
    this.host?.change(this.step, this.playing);
  }

  jump(to: number, p = 0) {
    const from = this.step;
    const next = clamp(to, 0, this.count - 1);
    if (next === from && this.pos === null) return;
    const between = (i: number) => (i - from) * (i - next) < 0;
    this.startBlend(performance.now(), T_TRAVEL, this.shown.w.map((_, i) => (between(i) ? Math.min(4, Math.abs(i - from)) * STAGGER : 0)));
    this.step = next;
    this.p = p;
    this.pos = null;
    this.spring = null;
    this.emit();
    this.wake();
  }

  toggle() {
    if (this.playing) this.playing = false;
    else {
      if (this.step === this.count - 1 && this.p >= 1) this.jump(0);
      this.playing = true;
    }
    this.emit();
    this.wake();
  }

  get progress() {
    return this.p;
  }

  grab() {
    this.origin = { step: this.step, p: this.p };
    this.startBlend(performance.now(), T_PRESS);
    this.held = true;
    this.spring = null;
    this.samples = [];
  }

  scrub(to: number) {
    const pos = clamp(to, 0, this.count - 1);
    const now = performance.now();
    this.pos = pos;
    this.samples = [...this.samples.filter(s => now - s.t < 80), { t: now, pos }];
    const step = Math.round(pos);
    if (step !== this.step) {
      this.step = step;
      this.p = 0;
      this.emit();
    }
    this.wake();
  }

  release() {
    const now = performance.now();
    const pos = this.pos ?? this.step;
    const recent = this.samples.filter(s => now - s.t < 80);
    const dt = recent.length > 1 ? now - recent[0].t : 0;
    const v = dt > 0 ? clamp(((pos - recent[0].pos) / dt) * 1000, -MAX_FLING, MAX_FLING) : 0;
    const to = Math.round(pos);
    this.held = false;
    this.step = to;
    this.p = 0;
    if (this.reduced) {
      this.startBlend(now, T_TRAVEL);
      this.pos = null;
    } else {
      this.spring = { to, v };
    }
    this.emit();
    this.wake();
  }

  cancel() {
    if (!this.held) return;
    this.held = false;
    this.pos = this.pos ?? this.step;
    this.jump(this.origin.step, this.origin.p);
  }
}

export interface BeadPlayerProps {
  /** How many steps. */
  count?: number;
  /** Milliseconds one step takes to fill. */
  duration?: number;
  /** Zero-based step shown first. */
  defaultStep?: number;
  defaultPlaying?: boolean;
  onStepChange?: (step: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  "aria-label"?: string;
  className?: string;
}

type Drag = {
  pointerId: number;
  trusted: boolean;
  x: number;
  scale: number;
  anchor: number;
  moved: boolean;
  detach: () => void;
};

export function BeadPlayer(props: BeadPlayerProps) {
  const count = Math.max(1, Math.round(props.count ?? 5));
  return <Player key={count} {...props} count={count} />;
}

function Player({
  count = 5,
  duration = 3000,
  defaultStep = 0,
  defaultPlaying = false,
  onStepChange,
  onPlayingChange,
  "aria-label": label = "Steps",
  className,
}: BeadPlayerProps) {
  const reduced = useReducedMotion();
  const [start] = useState(() => clamp(Math.round(defaultStep), 0, count - 1));
  const [engine] = useState(() => new Engine(count, start, defaultPlaying));
  const [first] = useState(() => layerStyles(restFrame(count, start, 0)));
  const [firstIcon] = useState(() => iconShape(defaultPlaying ? 0 : 1));
  const iconMain = useRef<SVGPathElement>(null);
  const iconAlt = useRef<SVGPathElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState({ step: start, playing: defaultPlaying });
  const [said, setSaid] = useState("");

  const stripRef = useRef<HTMLDivElement>(null);
  const tracks = useRef<(HTMLSpanElement | null)[]>([]);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);
  const beads = useRef<(HTMLButtonElement | null)[]>([]);
  const drag = useRef<Drag | null>(null);
  const swallow = useRef(false);
  const keyOrigin = useRef<{ step: number; p: number } | null>(null);
  const reported = useRef({ step: start, playing: defaultPlaying });
  const callbacks = useRef({ onStepChange, onPlayingChange });

  useLayoutEffect(() => {
    callbacks.current = { onStepChange, onPlayingChange };
    engine.configure(duration, reduced);
  });

  useLayoutEffect(() => {
    engine.attach({
      paint(styles) {
        styles.forEach((style, i) => {
          const track = tracks.current[i];
          const fill = fills.current[i];
          if (!track || !fill) return;
          track.style.clipPath = style.track;
          track.style.visibility = style.covered ? "hidden" : "";
          fill.style.clipPath = style.fill;
          fill.style.opacity = String(style.opacity);
        });
      },
      icon({ main, mainOpacity, alt }) {
        const a = iconMain.current;
        const b = iconAlt.current;
        if (!a || !b) return;
        a.setAttribute("d", main.d);
        a.setAttribute("stroke-width", String(main.width));
        a.style.opacity = mainOpacity >= 1 ? "" : String(mainOpacity);
        b.style.opacity = String(alt);
      },
      change(step, playing) {
        const last = reported.current;
        reported.current = { step, playing };
        setView({ step, playing });
        if (step !== last.step) callbacks.current.onStepChange?.(step);
        if (playing !== last.playing) callbacks.current.onPlayingChange?.(playing);
      },
    });
    return () => engine.dispose();
  }, [engine]);

  useEffect(() => () => drag.current?.detach(), []);

  useEffect(() => {
    const el = toggleRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => engine.setVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, [engine]);

  const announce = (step: number) => setSaid(`Step ${step + 1} of ${count}`);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    swallow.current = false;
    const trusted = event.nativeEvent.isTrusted;
    if (drag.current) {
      if (!trusted || drag.current.trusted) return;
      finish(false);
    }
    const strip = stripRef.current!;
    const pressed = (event.target as Element).closest<HTMLElement>("[data-index]");
    const pointerId = event.pointerId;
    const ours = (e: PointerEvent) => {
      const d = drag.current;
      return !!d && e.pointerId === d.pointerId && e.isTrusted === d.trusted && (d.trusted || strip.contains(e.target as Node));
    };
    const move = (e: PointerEvent) => {
      if (!ours(e)) return;
      const d = drag.current!;
      const dx = (e.clientX - d.x) / d.scale;
      if (!d.moved) {
        if (Math.abs(dx) <= DRAG_SLOP) return;
        d.moved = true;
        keyOrigin.current = null;
        if (d.trusted) strip.setPointerCapture?.(pointerId);
        engine.grab();
      }
      engine.scrub(d.anchor + dx / PITCH);
    };
    const up = (e: PointerEvent) => { if (ours(e)) finish(true); };
    const lost = (e: PointerEvent) => { if (ours(e)) finish(false); };
    const escape = (e: KeyboardEvent) => {
      const d = drag.current;
      if (e.key !== "Escape" || !d?.moved) return;
      if (e.isTrusted && d.trusted) {
        e.preventDefault();
        e.stopPropagation();
      }
      finish(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", lost);
    window.addEventListener("keydown", escape, true);
    drag.current = {
      pointerId,
      trusted,
      x: event.clientX,
      scale: strip.getBoundingClientRect().width / stripWidth(count) || 1,
      anchor: pressed ? Number(pressed.dataset.index) : engine.step,
      moved: false,
      detach: () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", lost);
        window.removeEventListener("keydown", escape, true);
      },
    };
  };

  function finish(commit: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    d.detach();
    if (!d.moved) return;
    if (commit) {
      engine.release();
      announce(engine.step);
      if (d.trusted && stripRef.current?.contains(document.activeElement)) beads.current[engine.step]?.focus({ preventScroll: true });
    } else {
      engine.cancel();
    }
    if (d.trusted) {
      swallow.current = true;
      window.setTimeout(() => { swallow.current = false; }, 0);
    }
  }

  const onClickCapture = (event: ReactMouseEvent) => {
    if (!swallow.current || event.detail === 0) return;
    swallow.current = false;
    event.stopPropagation();
  };

  const pick = (step: number) => {
    keyOrigin.current = null;
    engine.jump(step);
    announce(step);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    const trusted = event.nativeEvent.isTrusted;
    let to: number;
    let p = 0;
    if (key === "ArrowRight" || key === "ArrowDown") to = engine.step + 1;
    else if (key === "ArrowLeft" || key === "ArrowUp") to = engine.step - 1;
    else if (key === "Home") to = 0;
    else if (key === "End") to = count - 1;
    else if (key === "Escape" && keyOrigin.current) {
      ({ step: to, p } = keyOrigin.current);
      if (trusted) event.stopPropagation();
    } else return;
    event.preventDefault();
    to = clamp(to, 0, count - 1);
    if (key === "Escape") keyOrigin.current = null;
    else keyOrigin.current ??= { step: engine.step, p: engine.progress };
    engine.jump(to, p);
    announce(to);
    if (trusted) beads.current[to]?.focus();
  };

  const layer = "pointer-events-none absolute inset-0";
  const triangle = iconShape(1);
  const indexes = Array.from({ length: count }, (_, i) => i);

  return (
    <div data-bead-player="" className={cn("flex items-center gap-[22px] select-none", className)}>
      <button
        ref={toggleRef}
        type="button"
        aria-label={view.playing ? "Pause" : "Play"}
        onClick={() => engine.toggle()}
        className="dl-focus-ring-offset grid size-14 shrink-0 cursor-pointer place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.96]"
      >
        <svg aria-hidden="true" data-part="icon" viewBox="0 0 20 20" className="size-5 overflow-visible" fill="currentColor" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
          <path ref={iconMain} data-part="icon-shape" d={firstIcon.d} strokeWidth={firstIcon.width} />
          <path ref={iconAlt} d={triangle.d} strokeWidth={triangle.width} style={{ opacity: 0 }} />
        </svg>
      </button>
      <div
        ref={stripRef}
        role="group"
        aria-label={label}
        data-part="strip"
        className="relative h-3.5 shrink-0 touch-pan-y"
        style={{ width: stripWidth(count) }}
        onPointerDown={onPointerDown}
        onClickCapture={onClickCapture}
        onKeyDown={onKeyDown}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) keyOrigin.current = null;
        }}
      >
        {indexes.map(i => (
          <span key={i} aria-hidden="true">
            <span
              ref={el => { tracks.current[i] = el; }}
              data-part="track"
              className={cn(layer, "bg-dl-hairline-strong")}
              style={{ clipPath: first[i].track, visibility: first[i].covered ? "hidden" : undefined }}
            />
            <span
              ref={el => { fills.current[i] = el; }}
              data-part="fill"
              className={cn(layer, "bg-dl-inverse")}
              style={{ clipPath: first[i].fill, opacity: first[i].opacity }}
            />
          </span>
        ))}
        {indexes.map(i => {
          const w = i === view.step ? LONG : DOT;
          const x = i * PITCH + (i > view.step ? STRETCH : 0);
          return (
            <button
              key={i}
              ref={el => { beads.current[i] = el; }}
              type="button"
              aria-label={`Step ${i + 1}`}
              aria-current={i === view.step ? "step" : undefined}
              tabIndex={i === view.step ? 0 : -1}
              data-index={i}
              onClick={() => pick(i)}
              className="group absolute cursor-pointer outline-none"
              style={{ left: x - GAP / 2, width: w + GAP, height: HIT, top: (DOT - HIT) / 2 }}
            >
              <span
                className="absolute rounded-full group-focus-visible:outline-[1.5px] group-focus-visible:outline-offset-[2.25px] group-focus-visible:outline-dl-ink-primary group-focus-visible:outline-solid"
                style={{ left: GAP / 2, width: w, height: DOT, top: (HIT - DOT) / 2 }}
              />
            </button>
          );
        })}
      </div>
      <span role="status" className="sr-only">{said}</span>
    </div>
  );
}
