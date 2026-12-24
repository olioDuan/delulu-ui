"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { bezier, EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { ArcTexture, SwatchTexture, TEXTURES } from "./arc-share/textures";

export type ArcSlice = { id: string; label: string; value: number };

export type ArcLook = "texture" | "gray";
const LOOKS: readonly ArcLook[] = ["texture", "gray"];
const LOOK_NAMES: Record<ArcLook, string> = { texture: "Texture", gray: "Gray" };

export interface ArcShareProps {
  slices: readonly ArcSlice[];
  /** The look, when the parent owns it. Pressing the number asks for the next one. */
  look?: ArcLook;
  /** The look to start with when the component owns it. */
  defaultLook?: ArcLook;
  onLookChange?: (look: ArcLook) => void;
  /** What the total counts, under the number. */
  unit: string;
  /** Slices that start out removed. */
  defaultRemoved?: readonly string[];
  /** Fires after a slice is removed or brought back, with the ids still shown. */
  onRemovedChange?: (removed: string[]) => void;
  /** How the total reads in the middle. Defaults to `24.1k` style. */
  format?: (value: number) => string;
  "aria-label"?: string;
  className?: string;
}

const W = 340;
const H = 170;
const CX = 170;
const CY = 166;
const R = 138;
const STROKE = 36;
const SWELL = 10;
const GAP = (5.3 / R) * (180 / Math.PI);
const DIM = 0.7;
const TONES = ["var(--dl-bg-inverse)", "var(--dl-ink-secondary)", "var(--dl-ink-faint)", "var(--dl-border-strong)"];
const INK = "var(--dl-bg-inverse)";
const FADE = { transition: "opacity var(--dl-motion-enter)" } as const;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const rad = (deg: number) => (deg * Math.PI) / 180;
const pointAt = (deg: number) => ({ x: CX + R * Math.cos(rad(deg)), y: CY - R * Math.sin(rad(deg)) });

export function defaultFormat(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
}

export function layoutArcs(values: readonly number[], weights: readonly number[]) {
  const total = values.reduce((sum, v, i) => sum + v * weights[i], 0);
  const cuts = weights.reduce((sum, w) => sum + w * GAP, 0);
  const room = 180 + GAP - cuts;
  let cursor = 180 + GAP / 2;
  return values.map((v, i) => {
    const w = weights[i];
    const content = total > 0 ? (v * w / total) * room : 0;
    const start = cursor - (w * GAP) / 2;
    cursor -= w * GAP + content;
    return { from: start, to: start - content };
  });
}

export function arcPath(from: number, to: number, limit = 0) {
  const end = Math.max(to, limit);
  if (from - end < 0.02) return "";
  const a = pointAt(from);
  const b = pointAt(end);
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${R} ${R} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

type Track = { x: number; v: number; t: number; rate: number };
const settled = (k: Track) => Math.abs(k.x - k.t) < 5e-4 && Math.abs(k.v) < 5e-3;

function stepTrack(k: Track, dt: number) {
  const delta = k.x - k.t;
  const tmp = k.v + k.rate * delta;
  const decay = Math.exp(-k.rate * dt);
  k.x = k.t + (delta + tmp * dt) * decay;
  k.v = (k.v - k.rate * tmp * dt) * decay;
  if (settled(k)) {
    k.x = k.t;
    k.v = 0;
  }
}

const REMOVE_RATE = 9;
const SWELL_RATE = 24;
const REVEAL_MS = 1000;
const fanEase = bezier(EASE_ENTER);

class ArcMotion {
  weight: Track[];
  swell: Track[];
  dim: Track[];
  reveal = 1;
  angles: { from: number; to: number }[] = [];
  private raf = 0;
  private last = 0;
  private fan = 0;
  private fanStart = 0;

  private values: readonly number[];
  private paint: (m: ArcMotion) => void;

  constructor(
    values: readonly number[],
    weights: readonly number[],
    paint: (m: ArcMotion) => void,
  ) {
    this.values = values;
    this.paint = paint;
    const track = (x: number, rate: number): Track => ({ x, v: 0, t: x, rate });
    this.weight = weights.map(w => track(w, REMOVE_RATE));
    this.swell = weights.map(() => track(0, SWELL_RATE));
    this.dim = weights.map(() => track(0, SWELL_RATE));
  }

  target(weights: readonly number[], swell: readonly number[], dim: readonly number[], instant: boolean) {
    weights.forEach((t, i) => (this.weight[i].t = t));
    swell.forEach((t, i) => (this.swell[i].t = t));
    dim.forEach((t, i) => (this.dim[i].t = t));
    if (instant) this.snap();
    else this.run();
  }

  snap() {
    for (const k of [...this.weight, ...this.swell, ...this.dim]) {
      k.x = k.t;
      k.v = 0;
    }
    this.stop();
    this.paint(this);
  }

  repaint() {
    this.paint(this);
  }

  hold() {
    this.stopFan();
    this.reveal = 0;
    this.paint(this);
  }

  play() {
    this.stopFan();
    this.fanStart = 0;
    const frame = (now: number) => {
      this.fanStart ||= now;
      const p = clamp((now - this.fanStart) / REVEAL_MS, 0, 1);
      this.reveal = fanEase(p);
      this.paint(this);
      this.fan = p < 1 ? requestAnimationFrame(frame) : 0;
    };
    this.fan = requestAnimationFrame(frame);
  }

  finishFan() {
    this.stopFan();
    this.reveal = 1;
    this.paint(this);
  }

  private stopFan() {
    cancelAnimationFrame(this.fan);
    this.fan = 0;
  }

  private run() {
    if (this.raf) return;
    this.last = 0;
    const frame = (now: number) => {
      const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
      this.last = now;
      let moving = false;
      for (const k of [...this.weight, ...this.swell, ...this.dim]) {
        if (settled(k)) continue;
        stepTrack(k, dt);
        moving ||= !settled(k);
      }
      this.paint(this);
      this.raf = moving ? requestAnimationFrame(frame) : 0;
    };
    this.raf = requestAnimationFrame(frame);
  }

  private stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  destroy() {
    this.stop();
    this.stopFan();
  }

  frame() {
    const arcs = layoutArcs(this.values, this.weight.map(k => k.x));
    this.angles = arcs;
    return arcs;
  }
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function Roll({ text, dir, reduced }: { text: string; dir: number; reduced: boolean }) {
  const chars = Array.from(text);
  const offset = reduced ? "0%" : "60%";
  return chars.map((char, index) => (
    <span key={chars.length - index} className="inline-grid overflow-hidden align-top" style={{ letterSpacing: 0, marginRight: "-1.7px" }}>
      <AnimatePresence initial={false} custom={dir}>
        <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
          variants={{
            from: (d: number) => ({ y: d > 0 ? offset : "-" + offset, opacity: 0 }),
            to: { y: "0%", opacity: 1 },
            away: (d: number) => ({ y: d > 0 ? "-" + offset : offset, opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }),
          }}
          initial="from" animate="to" exit="away"
          transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
          {char}
        </motion.span>
      </AnimatePresence>
    </span>
  ));
}

function Caption({ text, reduced }: { text: string; reduced: boolean }) {
  return (
    <span className="inline-grid">
      <AnimatePresence initial={false}>
        <motion.span key={text} className="col-start-1 row-start-1 text-center"
          initial={{ opacity: 0, y: reduced ? 0 : 4 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
          transition={{ duration: T_ENTER, ease: EASE_ENTER }}>
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

type Source = "arc" | "legend";

function Swatch({ index, look }: { index: number; look: ArcLook }) {
  const layer = (name: ArcLook, children: ReactNode) => (
    <span className="absolute inset-0" style={{ opacity: look === name ? 1 : 0, ...FADE }}>{children}</span>
  );
  return (
    <span aria-hidden className="relative size-3 shrink-0 overflow-hidden rounded-full">
      {layer("texture", <SwatchTexture kind={TEXTURES[index % TEXTURES.length]} />)}
      {layer("gray", <span className="block size-full" style={{ background: TONES[index % TONES.length] }} />)}
    </span>
  );
}

function keyboardFocus(el: HTMLElement, viaPointer: boolean) {
  try {
    return el.matches(":focus-visible") || !viaPointer;
  } catch {
    return !viaPointer;
  }
}

export function ArcShare({
  slices, unit, defaultRemoved = [], onRemovedChange, format = defaultFormat,
  look: lookProp, defaultLook = "texture", onLookChange,
  "aria-label": label = "Share of total", className,
}: ArcShareProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const root = useRef<HTMLDivElement>(null);
  const graphic = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const targets = useRef<{ arcs: SVGElement[][]; fades: SVGElement[][] } | null>(null);
  const legend = useRef<(HTMLButtonElement | null)[]>([]);
  const motionRef = useRef<ArcMotion | null>(null);
  const clearTimer = useRef(0);
  const viaPointer = useRef(false);
  const hint = useId();
  const maskId = `arc-mask-${useId().replace(/:/g, "")}`;

  const values = useMemo(() => slices.map(s => s.value), [slices]);
  const [removed, setRemoved] = useState<boolean[]>(() => slices.map(s => defaultRemoved.includes(s.id)));
  const [sources, setSources] = useState<Partial<Record<Source, number>>>({});
  const [dir, setDir] = useState(1);
  const [ownLook, setOwnLook] = useState<ArcLook>(defaultLook);
  const look = lookProp ?? ownLook;
  const [said, setSaid] = useState("");
  const [initialD] = useState(() =>
    layoutArcs(values, slices.map(s => (defaultRemoved.includes(s.id) ? 0 : 1))).map(a => arcPath(a.from, a.to)));

  const focus = sources.arc ?? sources.legend ?? null;
  const shownTotal = values.reduce((sum, v, i) => (removed[i] ? sum : sum + v), 0);
  const shownCount = removed.filter(r => !r).length;
  const share = (i: number) => Math.round((values[i] / (shownTotal || 1)) * 100);
  const number = focus === null ? format(shownTotal) : `${share(focus)}%`;
  const caption = focus === null ? unit : slices[focus].label;

  const paint = useCallback((m: ArcMotion) => {
    const root = svg.current;
    if (!root) return;
    if (!targets.current) {
      const arcs: SVGElement[][] = m.weight.map(() => []);
      const fades: SVGElement[][] = m.weight.map(() => []);
      root.querySelectorAll<SVGElement>("[data-arc]").forEach(el => arcs[Number(el.dataset.arc)]?.push(el));
      root.querySelectorAll<SVGElement>("[data-fade]").forEach(el => fades[Number(el.dataset.fade)]?.push(el));
      targets.current = { arcs, fades };
    }
    const { arcs: arcEls, fades: fadeEls } = targets.current;
    const arcs = m.frame();
    const limit = 180 - 180 * m.reveal;
    arcs.forEach((arc, i) => {
      const w = m.weight[i].x;
      const d = arcPath(arc.from, arc.to, limit);
      const width = String(STROKE + SWELL * m.swell[i].x);
      for (const el of arcEls[i] ?? []) {
        el.setAttribute("d", d);
        el.setAttribute("stroke-width", width);
      }
      const fade = clamp(w / 0.25, 0, 1);
      const opacity = String((1 - DIM * clamp(m.dim[i].x, 0, 1)) * fade);
      const visibility = d && w > 0.002 ? "visible" : "hidden";
      for (const el of fadeEls[i] ?? []) {
        el.style.opacity = opacity;
        el.style.visibility = visibility;
      }
    });
  }, []);

  useIsoLayoutEffect(() => {
    const weights = slices.map((_, i) => (removed[i] ? 0 : 1));
    const m = new ArcMotion(values, weights, paint);
    motionRef.current = m;
    targets.current = null;
    if (reducedRef.current) {
      m.repaint();
    } else {
      m.hold();
      if (typeof IntersectionObserver === "undefined") m.play();
    }
    return () => {
      m.destroy();
      motionRef.current = null;
    };
  }, [values, paint]);

  useEffect(() => {
    const el = root.current;
    const m = motionRef.current;
    if (!el || !m || m.reveal >= 1 || typeof IntersectionObserver === "undefined") return;
    if (reducedRef.current) return;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      m.play();
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [values]);

  useEffect(() => {
    reducedRef.current = reduced;
    if (reduced) motionRef.current?.finishFan();
  }, [reduced]);

  useEffect(() => {
    const m = motionRef.current;
    if (!m) return;
    const keep = removed.map(r => (r ? 0 : 1));
    const swell = slices.map((_, i) => (!reduced && focus === i ? 1 : 0));
    const dim = slices.map((_, i) => (focus !== null && focus !== i ? 1 : 0));
    m.target(keep, swell, dim, reduced);
  }, [removed, focus, reduced, slices]);

  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  function point(event: PointerEvent<HTMLDivElement>) {
    const box = graphic.current?.getBoundingClientRect();
    if (!box?.width) return null;
    const scale = box.width / W;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  }

  function partAt(x: number, y: number) {
    const m = motionRef.current;
    if (!m) return null;
    const dx = x - CX;
    const dy = CY - y;
    const radius = Math.hypot(dx, dy);
    if (Math.abs(radius - R) > STROKE / 2 + SWELL / 2 + 2 || dy < -4) return null;
    const angle = (Math.atan2(Math.max(dy, 0), dx) * 180) / Math.PI;
    let best: number | null = null;
    let far = Infinity;
    m.angles.forEach((arc, i) => {
      if (m.weight[i].x < 0.5) return;
      const off = angle > arc.from ? angle - arc.from : angle < arc.to ? arc.to - angle : 0;
      if (off < far) {
        far = off;
        best = i;
      }
    });
    return far <= GAP ? best : null;
  }

  function setSource(source: Source, index: number | null) {
    window.clearTimeout(clearTimer.current);
    setSources(prev => {
      if (prev[source] === (index ?? undefined)) return prev;
      const next = { ...prev };
      if (index === null) delete next[source];
      else next[source] = index;
      return next;
    });
    setDir(index === null ? -1 : 1);
  }

  function hover(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" && event.type === "pointermove" && event.buttons === 0) return;
    const p = point(event);
    const part = p ? partAt(p.x, p.y) : null;
    if (part !== null) setSource("arc", part);
    else if (sources.arc !== undefined) {
      window.clearTimeout(clearTimer.current);
      clearTimer.current = window.setTimeout(() => setSource("arc", null), 70);
    }
  }

  function toggle(index: number) {
    const next = removed.slice();
    if (!next[index] && shownCount <= 1) return;
    next[index] = !next[index];
    setRemoved(next);
    if (next[index] && sources.arc === index) setSource("arc", null);
    if (next[index] && sources.legend === index) setSource("legend", null);
    const gone = slices.filter((_, i) => next[i]).map(s => s.id);
    const total = values.reduce((sum, v, i) => (next[i] ? sum : sum + v), 0);
    setSaid(`${slices[index].label} ${next[index] ? "removed" : "back"}, ${format(total)} ${unit}`);
    onRemovedChange?.(gone);
  }

  function cycleLook() {
    const next = LOOKS[(LOOKS.indexOf(look) + 1) % LOOKS.length];
    if (lookProp === undefined) setOwnLook(next);
    setSaid(`${LOOK_NAMES[next]} style`);
    onLookChange?.(next);
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    viaPointer.current = false;
    if (event.key === "Escape") {
      if (focus !== null) event.stopPropagation();
      setSources({});
      return;
    }
    const at = legend.current.findIndex(el => el === document.activeElement);
    if (at < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const last = slices.length - 1;
    const nextAt = event.key === "Home" ? 0
      : event.key === "End" ? last
      : clamp(at + (event.key === "ArrowRight" ? 1 : -1), 0, last);
    legend.current[nextAt]?.focus();
  }

  const layer = (name: ArcLook) => ({ "data-layer": name, style: { opacity: look === name ? 1 : 0, ...FADE } });
  const fill = { fill: "none", strokeWidth: STROKE } as const;

  return (
    <div ref={root} data-arc-share={focus !== null ? "pointing" : removed.some(Boolean) ? "removed" : "rest"}
      data-look={look}
      role="group" aria-label={label}
      onKeyDown={key} onPointerDownCapture={() => { viaPointer.current = true; }}
      onReset={() => {
        setSources({});
        setRemoved(slices.map(s => defaultRemoved.includes(s.id)));
        setOwnLook(defaultLook);
      }}
      className={cn("relative font-sans text-dl-ink-primary tabular-nums select-none", className)}
      style={{ width: W, height: 224 }}>
      <span className="sr-only" role="status">{said}</span>
      <span className="sr-only" data-readout="">{number} {caption}</span>

      <div ref={graphic} className="absolute top-0 left-0"
        style={{ width: W, height: H }}
        onPointerMove={hover} onPointerDown={hover}
        onPointerLeave={() => setSource("arc", null)}>
        <svg ref={svg} aria-hidden width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 overflow-visible">
          <defs>
            {slices.map((slice, i) => (
              <mask key={slice.id} id={`${maskId}-${i}`} maskUnits="userSpaceOnUse" x={-20} y={-40} width={W + 40} height={H + 60}>
                <path data-arc={i} d={initialD[i]} stroke="#fff" {...fill} />
              </mask>
            ))}
          </defs>
          <g {...layer("texture")}>
            {slices.map((slice, i) => {
              const kind = TEXTURES[i % TEXTURES.length];
              return kind === "solid"
                ? <path key={slice.id} data-arc={i} data-fade={i} d={initialD[i]} stroke={INK} {...fill} />
                : (
                  <g key={slice.id} data-fade={i} mask={`url(#${maskId}-${i})`}>
                    <ArcTexture kind={kind} cx={CX} cy={CY} r={R} />
                  </g>
                );
            })}
          </g>
          <g {...layer("gray")}>
            {slices.map((slice, i) => (
              <path key={slice.id} data-slice={slice.id} data-arc={i} data-fade={i}
                d={initialD[i]} stroke={TONES[i % TONES.length]} {...fill} />
            ))}
          </g>
        </svg>
      </div>

      <div aria-hidden className="pointer-events-none absolute flex flex-col items-center whitespace-nowrap"
        style={{ left: 70, top: 92, width: 200, height: 76 }}>
        <span className="text-[42px] leading-[48px] font-semibold tracking-[-1.7px]">
          <Roll text={number} dir={dir} reduced={reduced} />
        </span>
        <span className="text-[15px] leading-5 text-dl-ink-muted">
          <Caption text={caption} reduced={reduced} />
        </span>
      </div>

      <div className="absolute left-0 flex items-center justify-center gap-5" style={{ top: 200, width: W, height: 24 }}>
        {slices.map((slice, i) => (
          <button key={slice.id} ref={el => { legend.current[i] = el; }} type="button"
            aria-pressed={!removed[i]} aria-describedby={hint}
            onClick={() => toggle(i)}
            onPointerEnter={event => { if (event.pointerType !== "touch" && !removed[i]) setSource("legend", i); }}
            onPointerLeave={() => setSource("legend", null)}
            onFocus={event => { if (!removed[i] && keyboardFocus(event.currentTarget, viaPointer.current)) setSource("legend", i); }}
            onBlur={() => setSource("legend", null)}
            className="dl-focus-ring -mx-1.5 flex cursor-pointer items-center gap-[7px] rounded-full px-1.5 py-1 text-[14px] leading-[normal] font-medium whitespace-nowrap outline-none"
            style={{
              opacity: removed[i] ? 0.22 : focus !== null && focus !== i ? 0.35 : 1,
              transition: "opacity var(--dl-motion-press)",
            }}>
            <Swatch index={i} look={look} />
            {slice.label}
            <span className="sr-only">{removed[i] ? ", removed" : `, ${share(i)}%`}</span>
          </button>
        ))}
      </div>
      <span id={hint} className="sr-only">Press to remove or bring back</span>

      <button type="button" aria-label={`Style: ${LOOK_NAMES[look]}. Press for the next`} onClick={cycleLook}
        className="dl-focus-ring absolute cursor-pointer rounded-[28px] outline-none"
        style={{ left: 90, top: 98, width: 160, height: 70 }} />
    </div>
  );
}
