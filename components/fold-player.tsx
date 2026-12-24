"use client";

import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
} from "react";
import { EASE_TRAVEL, T_ENTER, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface FoldPlayerTrack {
  id: string;
  title: string;
  artist: string;
  /** Seconds. */
  duration: number;
  /** Fills a 132px square, e.g. `<img className="size-full object-cover" />`. Defaults to a landscape. */
  cover?: ReactNode;
  /** Bar heights of the waveform, each 0 to 1. */
  peaks?: readonly number[];
}

export interface FoldPlayerProps {
  track: FoldPlayerTrack;
  playing: boolean;
  /** Seconds into the track. */
  position: number;
  onPlayingChange?: (playing: boolean) => void;
  onSeek?: (position: number) => void;
  /** Called when Previous is pressed in the first three seconds. Later than that it seeks to 0. */
  onPrevious?: () => void;
  /** Without it the Next button is disabled. */
  onNext?: () => void;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

const WIDTH = 320;
const HEIGHT = 252;
export const DRAG_RANGE = 180;
const FLICK = 400;
const SLOP = 4;
export const RESTART_AFTER = 3;
const WAVE = 272;
const WAVE_HIT = 38;
const SPEECH_STEP = 5;
const TEXT_ROOM = 124;

const PEAKS = [
  11.9, 18.3, 18.3, 23.1, 17.4, 17.2, 12.4, 8.5, 9.4, 16.4, 10.8, 7, 11.2, 12, 20, 20.5, 24, 15.2, 13.2, 7,
  14.2, 18, 10.9, 11.5, 7.6, 12.4, 19.7, 25.9, 19.1, 14, 14.4, 8.7, 12.7, 10.4, 15.2, 10.6, 6.7, 17.7, 21.4, 24.9,
].map(height => height / 26);

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const round = (n: number) => Math.round(n * 1000) / 1000;
const via = (p: number, a: number, m: number, b: number) => lerp(a, b, p) + (m - (a + b) / 2) * 4 * p * (1 - p);

const at = (x: number, y: number, scale = 1) =>
  `translate(${round(x)}px, ${round(y)}px)${scale === 1 ? "" : ` scale(${round(scale)})`}`;

export function layout(progress: number, bars = PEAKS.length) {
  const p = clamp(progress);
  const width = lerp(280, WIDTH, p);
  const height = via(p, 72, 170, HEIGHT);
  const radius = via(p, 36, 40, 44);
  const left = (WIDTH - width) / 2;

  const coverAt = via(p, 8, 16, 20);
  const cover = via(p, 56, 92, 132);
  const coverRadius = via(p, 28, 30, 28);

  const textX = via(p, 80, 124, 172);
  const titleScale = via(p, 17, 21, 25) / 25;
  const artistScale = via(p, 15, 16, 17) / 17;
  const textRight = width - lerp(64, 20, smooth((p - 0.55) / 0.3));

  const drop = smooth((p - 0.5) / 0.3);
  const slide = smooth((p - 0.56) / 0.38);
  const playX = lerp(width - lerp(38, 42, clamp(p * 2)), width / 2, slide);
  const playY = lerp(coverAt + cover / 2, height - 30, drop);

  const skip = clamp((p - 0.86) / 0.14);
  const skipScale = lerp(0.6, 1, skip);
  const waveScale = via(p, 248, 260, WAVE) / WAVE;
  const inset = (by: number) =>
    `inset(${by}px ${round(left + by)}px ${round(HEIGHT - height + by)}px ${round(left + by)}px round ${round(radius - by)}px)`;

  return {
    width, height, radius,
    stage: { transform: at(0, (HEIGHT - height) / 2) },
    edge: { clipPath: inset(0) },
    face: { clipPath: inset(1) },
    lift: String(round(clamp(p * 2))),
    cover: {
      transform: at(left + coverAt, coverAt, cover / 132),
      clipPath: `inset(0px round ${round((coverRadius * 132) / cover)}px)`,
    },
    title: { transform: at(left + textX, via(p, 24, 48, 62) - 16 * titleScale, titleScale) },
    artist: { transform: at(left + textX, via(p, 47, 73, 91) - 13 * artistScale, artistScale) },
    titleRoom: (textRight - textX) / titleScale,
    artistRoom: (textRight - textX) / artistScale,
    wave: { transform: at(left + via(p, 16, 20, 24), via(p, 96, 126, 166) - ((WAVE_HIT - 26) / 2) * waveScale, waveScale) },
    bars: Array.from({ length: bars }, (_, i) => clamp((p - 0.35 - (0.45 * i) / Math.max(1, bars - 1)) / 0.2)),
    play: { transform: at(left + playX - 22, playY - 22) },
    icon: { transform: `scale(${round(via(p, 22, 24, 28) / 28)})` },
    prev: { transform: at(left + width / 2 - 59 - 22, height - 30 - 22, skipScale), opacity: String(round(skip)), pointerEvents: skip > 0.5 ? "auto" : "none" },
    next: { transform: at(left + width / 2 + 59 - 22, height - 30 - 22, skipScale), opacity: String(round(skip)), pointerEvents: skip > 0.5 ? "auto" : "none" },
    toggle: {
      transform: at(left + coverAt * p, coverAt * p),
      width: `${round(lerp(width, cover, p))}px`,
      height: `${round(lerp(72, cover, p))}px`,
      borderRadius: `${round(lerp(36, coverRadius, p))}px`,
    },
  } as const;
}

export function glyph(m: number) {
  const line = (a: number[], b: number[]) => {
    const [x1, y1, x2, y2] = a.map((n, i) => round(lerp(n, b[i], m)));
    return `M${x1} ${y1}L${x2} ${y2}`;
  };
  return (
    line([9.33, 5.83, 9.33, 22.17], [8.5, 5.25, 8.5, 22.75]) +
    line([18.67, 5.83, 18.67, 14], [8.5, 5.25, 22, 14]) +
    line([18.67, 22.17, 18.67, 14], [8.5, 22.75, 22, 14])
  );
}

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
export function speak(seconds: number) {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (!minutes) return count(rest, "second");
  return rest ? `${count(minutes, "minute")} ${count(rest, "second")}` : count(minutes, "minute");
}

function Landscape() {
  return (
    <svg width="132" height="132" viewBox="0 0 132 132" className="block">
      <path fill="#c9d8e6" d="M0 0H132V132H0Z" />
      <circle cx="84.48" cy="39.6" r="17.16" fill="#f4f9fd" />
      <path fill="#8fb0c9" d="M0 84.48C26.4 68.64 52.8 67.76 79.2 81.84S123.2 93.28 132 73.92V132H0Z" />
      <path fill="#3f617b" d="M0 110.88C35.2 95.04 79.2 95.92 132 113.52V132H0Z" />
    </svg>
  );
}

function Skip({ back }: { back?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.83"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={back ? "-scale-x-100" : undefined}>
      <path d="M4.58 3.67 13.75 11 4.58 18.33Z" />
      <path d="M17.42 4.58V17.42" />
    </svg>
  );
}

type Gesture = { id: number; trusted: boolean; listeners: AbortController };

const REST_SHADOW = "drop-shadow(0 8px 11px #00000014)";
const LIFT_SHADOW = "drop-shadow(0 18px 17px #0000002e)";
const EDGE = "color-mix(in srgb, var(--dl-ink-primary) 6%, var(--dl-bg-canvas))";

function follow(
  event: PointerEvent,
  root: HTMLElement,
  holder: HTMLElement,
  gesture: Gesture,
  on: { move: (event: PointerEvent) => void; end: (cancelled: boolean, event?: PointerEvent) => void },
) {
  const { signal } = gesture.listeners;
  const ours = (e: PointerEvent) =>
    e.pointerId === gesture.id && e.isTrusted === gesture.trusted && (gesture.trusted || root.contains(e.target as Node));
  window.addEventListener("pointermove", e => {
    if (!ours(e)) return;
    if (gesture.trusted && e.buttons === 0) return on.end(false);
    on.move(e);
  }, { signal });
  window.addEventListener("pointerup", e => { if (ours(e)) on.end(false, e); }, { signal });
  window.addEventListener("pointercancel", e => { if (ours(e)) on.end(true); }, { signal });
  if (!event.isTrusted) return;
  holder.addEventListener("lostpointercapture", e => {
    if (e.pointerId === gesture.id && e.target === holder) on.end(false);
  }, { signal });
  window.addEventListener("blur", () => on.end(false), { signal });
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !e.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    on.end(true);
  }, { signal, capture: true });
}

function capture(holder: HTMLElement, id: number) {
  try {
    holder.setPointerCapture?.(id);
  } catch {
  }
}

export function FoldPlayer({
  track, playing, position, onPlayingChange, onSeek, onPrevious, onNext,
  expanded: controlled, defaultExpanded = false, onExpandedChange,
}: FoldPlayerProps) {
  const reduced = useReducedMotion();
  const [own, setOwn] = useState(defaultExpanded);
  const expanded = controlled ?? own;
  const [settle, setSettle] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);

  const peaks = track.peaks ?? PEAKS;
  const duration = Math.max(0, track.duration);
  const shown = Math.min(duration, Math.max(0, preview ?? position));
  const fraction = duration ? shown / duration : 0;

  const [start] = useState(() => (expanded ? 1 : 0));
  const [initial] = useState(() => layout(start, peaks.length));
  const [startGlyph] = useState(() => glyph(playing ? 0 : 1));
  const open = useMotionValue(start);
  const morph = useMotionValue(playing ? 0 : 1);

  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const els = useRef<Record<string, HTMLElement>>({});
  const icon = useRef<SVGPathElement>(null);
  const barEls = useRef<HTMLElement[]>([]);
  const fills = useRef<HTMLElement[]>([]);
  const overflow = useRef({ title: false, artist: false });
  const gesture = useRef<(Gesture & { cancel: () => void }) | null>(null);
  const dragged = useRef(false);
  const holding = useRef(false);
  const velocity = useRef<number | undefined>(undefined);
  const breath = useRef({ amount: 0, phase: 0, frame: 0, last: 0, playing, reduced, visible: true });

  const wake = useCallback(() => {
    const b = breath.current;
    const wanted = () => (b.playing && !b.reduced && open.get() > 0 ? 1 : 0);
    const paint = () => {
      fills.current.forEach((fill, i) => {
        const swell = 0.5 + 0.5 * Math.sin(b.phase + i * 0.75);
        fill.style.transform = b.amount ? `scaleY(${round(1 + 0.24 * b.amount * swell)})` : "";
      });
    };
    if (b.reduced) {
      cancelAnimationFrame(b.frame);
      b.frame = 0;
      b.amount = 0;
      paint();
      return;
    }
    if (b.frame || !b.visible || (!wanted() && !b.amount) || typeof requestAnimationFrame === "undefined") return;
    const tick = (now: number) => {
      const dt = b.last ? Math.min(0.05, (now - b.last) / 1000) : 1 / 60;
      b.last = now;
      const target = wanted();
      b.amount += (target - b.amount) * (1 - Math.exp(-dt / (target ? 0.25 : 0.5)));
      if (!target && b.amount < 0.01) b.amount = 0;
      b.phase += dt * 4.4 * (0.35 + 0.65 * b.amount);
      paint();
      b.frame = target || b.amount ? requestAnimationFrame(tick) : 0;
    };
    b.last = 0;
    b.frame = requestAnimationFrame(tick);
  }, [open]);

  const apply = useCallback((p: number) => {
    const f = layout(p, barEls.current.length);
    const { current: e } = els;
    if (stage.current) Object.assign(stage.current.style, f.stage);
    for (const name of ["edge", "face", "cover", "title", "artist", "wave", "play", "icon", "prev", "next", "toggle"] as const) {
      if (e[name]) Object.assign(e[name].style, f[name]);
    }
    for (const name of ["restShade", "liftShade"]) Object.assign(e[name]?.style ?? {}, f.edge);
    if (e.lift) e.lift.style.opacity = f.lift;
    for (const name of ["title", "artist"] as const) {
      const el = e[name];
      if (!el) continue;
      const room = round(name === "title" ? f.titleRoom : f.artistRoom);
      el.style.maskImage = overflow.current[name]
        ? `linear-gradient(90deg, #000 ${room - 20}px, transparent ${room}px)`
        : "";
    }
    barEls.current.forEach((bar, i) => {
      bar.style.opacity = String(round(f.bars[i]));
      bar.style.transform = `scaleY(${round(lerp(0.2, 1, f.bars[i]))})`;
    });
    wake();
  }, [wake]);

  useLayoutEffect(() => {
    const live = stage.current!;
    els.current = Object.fromEntries([...live.querySelectorAll<HTMLElement>("[data-fold]")].map(el => [el.dataset.fold!, el]));
    barEls.current = [...live.querySelectorAll<HTMLElement>("[data-bar]")];
    fills.current = [...live.querySelectorAll<HTMLElement>("[data-played]")];
  }, [peaks.length]);

  useMotionValueEvent(open, "change", apply);
  useMotionValueEvent(morph, "change", m => icon.current?.setAttribute("d", glyph(m)));

  const crossFade = useCallback((target: number) => {
    const box = root.current;
    const live = stage.current;
    box?.querySelector("[data-ghost]")?.remove();
    if (!box || !live || typeof live.animate !== "function") return open.jump(target);
    const ghost = live.cloneNode(true) as HTMLElement;
    ghost.setAttribute("data-ghost", "");
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("inert", "");
    open.jump(target);
    box.appendChild(ghost);
    const timing = { duration: T_ENTER * 1000, easing: "linear" };
    live.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, fill: "forwards" }).onfinish = () => ghost.remove();
  }, [open]);

  useEffect(() => {
    if (holding.current) return;
    const target = expanded ? 1 : 0;
    const speed = velocity.current;
    velocity.current = undefined;
    open.stop();
    const left = Math.abs(target - open.get());
    if (left < 0.001) return open.jump(target);
    if (reduced) return crossFade(target);
    if (speed !== undefined) {
      animate(open, target, { type: "spring", stiffness: 300, damping: 33, velocity: speed, restDelta: 0.001, restSpeed: 0.01 });
    } else {
      animate(open, target, { duration: (target ? 0.48 : 0.38) * Math.max(0.4, left), ease: EASE_TRAVEL });
    }
  }, [expanded, settle, reduced, open, crossFade]);

  useEffect(() => {
    breath.current.playing = playing;
    breath.current.reduced = reduced;
    wake();
    const target = playing ? 0 : 1;
    morph.stop();
    if (reduced || morph.get() === target) morph.jump(target);
    else animate(morph, target, { duration: T_PRESS });
  }, [playing, reduced, morph, wake]);

  useLayoutEffect(() => {
    let gone = false;
    const measure = () => {
      if (gone) return;
      overflow.current = {
        title: (els.current.title?.offsetWidth ?? 0) > TEXT_ROOM,
        artist: (els.current.artist?.offsetWidth ?? 0) > TEXT_ROOM,
      };
      apply(open.get());
    };
    measure();
    document.fonts?.ready.then(measure, () => {});
    return () => {
      gone = true;
    };
  }, [track.id, track.title, track.artist, peaks.length, apply, open]);

  const seenTrack = useRef(track.id);
  useEffect(() => {
    if (seenTrack.current === track.id) return;
    seenTrack.current = track.id;
    gesture.current?.cancel();
    for (const name of ["cover", "title", "artist"]) {
      els.current[name]?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: T_ENTER * 1000, easing: "ease-out" });
    }
  }, [track.id]);

  useEffect(() => {
    const b = breath.current;
    const stop = () => {
      cancelAnimationFrame(b.frame);
      b.frame = 0;
    };
    const box = root.current;
    const observer = box && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([entry]) => {
          b.visible = entry.isIntersecting;
          if (b.visible) wake();
          else stop();
        })
      : null;
    if (box) observer?.observe(box);
    return () => {
      observer?.disconnect();
      stop();
      gesture.current?.listeners.abort();
      gesture.current = null;
      open.stop();
    };
  }, [wake, open]);

  function change(next: boolean) {
    if (next === expanded) return;
    const inside = ["wave", "prev", "next"].some(name => els.current[name]?.contains(document.activeElement));
    if (!next && inside) els.current.toggle?.focus({ preventScroll: true });
    setOwn(next);
    onExpandedChange?.(next);
  }

  function press(event: PointerEvent) {
    const box = root.current!;
    gesture.current?.cancel();
    open.stop();
    const rect = box.getBoundingClientRect();
    const scale = box.offsetWidth ? rect.width / box.offsetWidth || 1 : 1;
    let from = open.get();
    let x = event.clientX;
    let y = event.clientY;
    let moved = false;
    const samples: { t: number; y: number }[] = [];
    const g: Gesture = { id: event.pointerId, trusted: event.isTrusted, listeners: new AbortController() };
    const end = (cancelled: boolean) => {
      if (gesture.current?.listeners !== g.listeners) return;
      gesture.current = null;
      holding.current = false;
      g.listeners.abort();
      if (g.trusted && box.hasPointerCapture?.(g.id)) box.releasePointerCapture(g.id);
      if (moved) dragged.current = true;
      if (moved && !cancelled) {
        const now = performance.now();
        const recent = samples.filter(s => now - s.t < 100);
        const a = recent[0];
        const b = recent[recent.length - 1];
        const speed = recent.length > 1 && b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
        velocity.current = -speed / DRAG_RANGE;
        change(speed > FLICK ? false : speed < -FLICK ? true : open.get() >= 0.5);
      }
      setSettle(n => n + 1);
    };
    gesture.current = { ...g, cancel: () => end(true) };
    follow(event, box, box, g, {
      move(e) {
        if (!moved) {
          if (from <= 0) return;
          const dx = (e.clientX - x) / scale;
          const dy = (e.clientY - y) / scale;
          if (Math.abs(dy) < SLOP || Math.abs(dx) > Math.abs(dy)) return;
          moved = true;
          holding.current = true;
          from = open.get();
          x = e.clientX;
          y = e.clientY;
          if (g.trusted) capture(box, g.id);
        }
        const dy = (e.clientY - y) / scale;
        samples.push({ t: performance.now(), y: dy });
        if (samples.length > 12) samples.shift();
        open.set(clamp(from - dy / DRAG_RANGE));
      },
      end,
    });
  }

  function seek(event: PointerEvent) {
    const wave = els.current.wave;
    gesture.current?.cancel();
    open.stop();
    const read = (clientX: number) => {
      const rect = wave.getBoundingClientRect();
      return rect.width ? clamp((clientX - rect.left) / rect.width) * duration : 0;
    };
    let value = read(event.clientX);
    const g: Gesture = { id: event.pointerId, trusted: event.isTrusted, listeners: new AbortController() };
    const end = (cancelled: boolean, up?: PointerEvent) => {
      if (gesture.current?.listeners !== g.listeners) return;
      gesture.current = null;
      g.listeners.abort();
      if (g.trusted && wave.hasPointerCapture?.(g.id)) wave.releasePointerCapture(g.id);
      if (!cancelled) onSeek?.(up ? read(up.clientX) : value);
      setPreview(null);
      setSettle(n => n + 1);
    };
    gesture.current = { ...g, cancel: () => end(true) };
    setPreview(value);
    follow(event, root.current!, wave, g, {
      move(e) {
        value = read(e.clientX);
        setPreview(value);
      },
      end,
    });
    if (!g.trusted) return;
    wave.focus({ preventScroll: true });
    capture(wave, g.id);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    dragged.current = false;
    if (els.current.wave?.contains(event.target as Node)) {
      event.preventDefault();
      seek(event.nativeEvent);
    } else press(event.nativeEvent);
  }

  function onSliderKey(event: ReactKeyboardEvent) {
    const next = {
      ArrowLeft: shown - SPEECH_STEP,
      ArrowDown: shown - SPEECH_STEP,
      ArrowRight: shown + SPEECH_STEP,
      ArrowUp: shown + SPEECH_STEP,
      PageDown: shown - SPEECH_STEP * 3,
      PageUp: shown + SPEECH_STEP * 3,
      Home: 0,
      End: duration,
    }[event.key];
    if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    onSeek?.(Math.min(duration, Math.max(0, next)));
  }

  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.key !== "Escape" || !expanded) return;
    event.preventDefault();
    event.stopPropagation();
    change(false);
  }

  function lean(el: HTMLElement, by: number) {
    if (reduced) return;
    el.firstElementChild?.animate?.(
      [{ transform: "translateX(0)" }, { transform: `translateX(${by}px)` }, { transform: "translateX(0)" }],
      { duration: T_ENTER * 1000, easing: "ease-out" },
    );
  }

  const pitch = peaks.length > 1 ? (WAVE - 4) / (peaks.length - 1) : 0;
  const button = "pointer-events-auto absolute top-0 left-0 flex size-11 cursor-pointer items-center justify-center rounded-full dl-focus-ring";

  return (
    <div ref={root} role="group" aria-label="Now playing" data-fold-player=""
      onPointerDown={onPointerDown} onKeyDown={onKeyDown}
      onClickCapture={event => {
        if (!dragged.current || event.detail === 0) return;
        dragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      className="pointer-events-none relative text-left text-dl-ink-primary select-none"
      style={{ width: WIDTH, height: HEIGHT, touchAction: expanded ? "none" : "manipulation" }}>
      <div ref={stage} className="absolute inset-0" style={initial.stage}>
        <div aria-hidden="true" className="absolute inset-0" style={{ filter: REST_SHADOW }}>
          <div data-fold="restShade" className="size-full bg-dl-canvas" style={initial.edge} />
        </div>
        <div data-fold="lift" aria-hidden="true" className="absolute inset-0" style={{ filter: LIFT_SHADOW, opacity: initial.lift }}>
          <div data-fold="liftShade" className="size-full bg-dl-canvas" style={initial.edge} />
        </div>
        <div data-fold="edge" data-part="surface" aria-hidden="true" className="pointer-events-auto absolute inset-0"
          style={{ ...initial.edge, background: EDGE }} />
        <div data-fold="face" aria-hidden="true" className="pointer-events-auto absolute inset-0 bg-dl-canvas" style={initial.face} />
        <div data-fold="cover" data-part="cover" aria-hidden="true"
          className="pointer-events-auto absolute top-0 left-0 size-[132px] origin-top-left overflow-hidden" style={initial.cover}>
          {track.cover ?? <Landscape />}
        </div>
        <div className="pointer-events-none absolute inset-0 overflow-hidden whitespace-nowrap proportional-nums">
          <div data-fold="title" data-part="title"
            className="absolute top-0 left-0 w-max origin-top-left text-[25px] leading-8 font-semibold tracking-[-0.6px]"
            style={initial.title}>
            {track.title}
          </div>
          <div data-fold="artist" data-part="artist"
            className="absolute top-0 left-0 w-max origin-top-left text-[17px] leading-[26px] text-dl-ink-muted"
            style={initial.artist}>
            {track.artist}
          </div>
        </div>
        <button data-fold="toggle" type="button" data-part="toggle"
          aria-expanded={expanded} aria-label={expanded ? "Close player" : "Open player"}
          onClick={() => change(!expanded)}
          onKeyDown={event => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            event.stopPropagation();
            change(event.key === "ArrowUp");
          }}
          className="pointer-events-auto absolute top-0 left-0 cursor-pointer dl-focus-ring" style={initial.toggle} />
        <div data-fold="wave" role="slider" tabIndex={expanded ? 0 : -1} inert={!expanded}
          aria-label="Position" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(shown)}
          aria-valuetext={`${speak(shown)} of ${speak(duration)}`} onKeyDown={onSliderKey}
          className={`absolute top-0 left-0 origin-top-left cursor-pointer touch-none rounded-[10px] outline-offset-4 outline-dl-ink-primary focus-visible:outline-[1.5px] focus-visible:outline-solid ${expanded ? "pointer-events-auto" : ""}`}
          style={{ width: WAVE, height: WAVE_HIT, ...initial.wave }}>
          {peaks.map((peak, i) => {
            const played = clamp((fraction * WAVE - i * pitch) / 4);
            const height = Math.max(4, clamp(peak) * 26);
            return (
              <span key={i} data-bar=""
                className="absolute w-1 rounded-full bg-dl-hairline-strong"
                style={{
                  left: round(i * pitch), top: round((WAVE_HIT - height) / 2), height: round(height),
                  opacity: round(initial.bars[i] ?? 0), transform: `scaleY(${round(lerp(0.2, 1, initial.bars[i] ?? 0))})`,
                }}>
                <span data-played={round(played)}
                  className="absolute inset-0 rounded-full bg-dl-ink-primary"
                  style={{ clipPath: `inset(0 ${round((1 - played) * 100)}% 0 0)` }} />
              </span>
            );
          })}
        </div>
        <button data-fold="prev" type="button" aria-label="Previous" inert={!expanded}
          onClick={event => {
            lean(event.currentTarget, -3);
            if (position > RESTART_AFTER || !onPrevious) onSeek?.(0);
            else onPrevious();
          }}
          className={button} style={initial.prev}>
          <span className="flex"><Skip back /></span>
        </button>
        <button data-fold="play" type="button" aria-label={playing ? "Pause" : "Play"} data-part="play"
          onClick={() => onPlayingChange?.(!playing)} className={`group ${button}`} style={initial.play}>
          <span className="flex transition-transform motion-reduce:transition-none duration-[var(--dl-motion-press-duration)] group-active:scale-90 motion-reduce:transform-none">
            <span className="absolute top-1/2 left-1/2 -z-10 size-8 -translate-1/2 rounded-full bg-dl-canvas" aria-hidden="true" />
            <svg data-fold="icon" width="28" height="28" viewBox="0 0 28 28" fill="none"
              aria-hidden="true" style={initial.icon}>
              <path ref={icon} d={startGlyph} stroke="currentColor" strokeWidth="2.33" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
        <button data-fold="next" type="button" aria-label="Next" inert={!expanded}
          aria-disabled={onNext ? undefined : true}
          onClick={event => {
            if (!onNext) return;
            lean(event.currentTarget, 3);
            onNext();
          }}
          className={`${button} aria-disabled:cursor-default aria-disabled:text-dl-ink-faint`} style={initial.next}>
          <span className="flex"><Skip /></span>
        </button>
      </div>
      <span className="sr-only" aria-live="polite">{`${track.title} by ${track.artist}`}</span>
    </div>
  );
}
