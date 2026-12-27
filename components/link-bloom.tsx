"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/cn";
import { encodeQr } from "./link-bloom/qr";

export interface LinkBloomProps {
  /** What the code encodes. */
  url: string;
  /** The text in the pill. Defaults to the URL without its scheme. */
  label?: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Side of the finished code in px. */
  size?: number;
  className?: string;
}

const QR_INK = "#09090b";
const QR_PAPER = "#ffffff";
const BUTTON = 44;
const HUB = 42;
const PAD = 14;

const SLIDE = T_TRAVEL * 1000;
const DOTS_FROM = 200;
const DOTS_SPREAD = 470;
const FLIGHT = 400;
const FINDERS_FROM = 720;
const FINDERS = T_MICRO * 1000;
const OPEN_MS = FINDERS_FROM + FINDERS;
const CLOSE_RATE = OPEN_MS / 700;
const R_PILL = T_EXIT * 1000;
const R_CODE = T_ENTER * 1000;
const R_MS = R_PILL + R_CODE + 120;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const span = (t: number, from: number, length: number) => clamp((t - from) / length);
const easeOut = (v: number) => 1 - (1 - v) ** 3;

function hash(i: number) {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

interface Dot {
  x: number;
  y: number;
  d: number;
  angle: number;
  delay: number;
  swirl: number;
}

function layout(url: string, size: number) {
  const qr = encodeQr(url);
  const n = qr.size;
  const m = size / n;
  const c = size / 2;
  const clear = HUB / 2 + m * 0.45;
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  const raw: Omit<Dot, "delay" | "swirl">[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.modules[y][x] || finder(x, y)) continue;
      const px = (x + 0.5) * m - c, py = (y + 0.5) * m - c;
      const d = Math.hypot(px, py);
      if (d < clear) continue;
      raw.push({ x: px, y: py, d, angle: Math.atan2(py, px) });
    }
  }
  const far = Math.max(...raw.map(dot => dot.d), 1);
  const dots: Dot[] = raw.map((dot, i) => ({
    ...dot,
    delay: DOTS_FROM + DOTS_SPREAD * ((dot.d - clear) / (far - clear)) + (hash(i) - 0.5) * 70,
    swirl: (hash(i + 7919) - 0.5) * 1.1,
  }));
  return { qr, n, m, dots, finders: [[0, 0], [n - 7, 0], [0, n - 7]] as const };
}

function Finder({ x, y, m }: { x: number; y: number; m: number }) {
  const o = 0.5 * m, w = 6 * m;
  return (
    <g data-finder="">
      <rect x={x * m + o} y={y * m + o} width={w} height={w} rx={1.875 * m} fill="none" stroke={QR_INK} strokeWidth={m} />
      <rect x={(x + 2) * m} y={(y + 2) * m} width={3 * m} height={3 * m} rx={0.9375 * m} fill={QR_INK} />
    </g>
  );
}

export function LinkBloom({
  url, label, open: openProp, defaultOpen = false, onOpenChange, size = 216, className,
}: LinkBloomProps) {
  const reduced = useReducedMotion();
  const [own, setOwn] = useState(defaultOpen);
  const open = openProp ?? own;
  const text = label ?? url.replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "");
  const { n, m, dots, finders } = useMemo(() => layout(url, size), [url, size]);

  const refs = useRef({
    root: null as HTMLDivElement | null,
    pill: null as HTMLDivElement | null,
    surface: null as HTMLDivElement | null,
    label: null as HTMLSpanElement | null,
    button: null as HTMLButtonElement | null,
    ink: null as HTMLSpanElement | null,
    glyph: null as SVGSVGElement | null,
    spark: null as SVGSVGElement | null,
    pad: null as HTMLDivElement | null,
    dots: null as SVGGElement | null,
    finders: null as SVGGElement | null,
  });
  const clock = useRef({ t: open ? OPEN_MS : 0, reduced: false, frame: 0, last: 0, dx: 0, pillW: 0 });

  const paint = useCallback((t: number) => {
    const r = refs.current;
    const k = clock.current;
    if (!r.button || !r.surface || !r.dots) return;
    r.root?.setAttribute("data-phase", t <= 0 ? "link" : t >= (reduced ? R_MS : OPEN_MS) ? "code" : "moving");
    if (reduced) {
      const out = span(t, 0, R_PILL);
      const inn = span(t, R_PILL, R_CODE);
      r.surface.style.clipPath = "";
      r.surface.style.opacity = String(1 - out);
      if (r.label) r.label.style.opacity = String(1 - out);
      const atCenter = t >= R_PILL;
      r.button.style.transform = atCenter ? `translateX(${-k.dx}px) scale(${HUB / BUTTON})` : "";
      r.button.style.opacity = String(atCenter ? inn : 1 - out);
      if (r.ink) r.ink.style.opacity = atCenter ? "1" : "0";
      if (r.glyph) r.glyph.style.opacity = atCenter ? "0" : "1";
      if (r.spark) r.spark.style.opacity = atCenter ? "1" : "0";
      if (r.pad) {
        r.pad.style.clipPath = "";
        r.pad.style.opacity = String(inn);
      }
      const nodes = r.dots.children;
      for (let i = 0; i < nodes.length; i++) {
        const dot = dots[i];
        const node = nodes[i] as SVGElement;
        node.setAttribute("transform", `translate(${dot.x} ${dot.y})`);
        node.setAttribute("opacity", String(span(t, R_PILL + (dot.delay - DOTS_FROM) * 0.12, R_CODE * 0.7)));
      }
      if (r.finders) {
        r.finders.removeAttribute("transform");
        r.finders.setAttribute("opacity", String(span(t, R_PILL + R_CODE * 0.4, R_CODE * 0.6)));
      }
      return;
    }

    const slide = travelEase(span(t, 0, SLIDE));
    const scale = 1 + (HUB / BUTTON - 1) * slide;
    r.button.style.opacity = "";
    r.button.style.transform = slide ? `translateX(${-k.dx * slide}px) scale(${scale})` : "";
    if (r.ink) r.ink.style.opacity = String(span(t, 120, 200));
    if (r.glyph) r.glyph.style.opacity = String(1 - span(t, 60, 150));
    if (r.spark) r.spark.style.opacity = String(span(t, 170, 170));

    const w = k.pillW;
    const hubLeft = w - 8 - BUTTON - k.dx * slide;
    const s = travelEase(span(t, 0, SLIDE));
    const left = hubLeft * s, right = (w - hubLeft - BUTTON) * s, v = 8 * s;
    r.surface.style.clipPath = s ? `inset(${v}px ${right}px ${v}px ${left}px round ${30 - 8 * s}px)` : "";
    r.surface.style.opacity = String(1 - span(t, SLIDE - 90, 110));
    if (r.label) r.label.style.opacity = String(1 - span(t, 0, T_EXIT * 1000));

    const nodes = r.dots.children;
    let front = 0;
    for (let i = 0; i < nodes.length; i++) {
      const dot = dots[i];
      const node = nodes[i] as SVGElement;
      const p = span(t, dot.delay, FLIGHT);
      if (p <= 0) {
        node.setAttribute("opacity", "0");
        continue;
      }
      const e = easeOut(p);
      const start = HUB / 2 - m * 0.5;
      const dist = start + (dot.d - start) * e;
      const angle = dot.angle + dot.swirl * (1 - e) * (1 - e);
      const x = p >= 1 ? dot.x : Math.cos(angle) * dist;
      const y = p >= 1 ? dot.y : Math.sin(angle) * dist;
      const grow = 0.45 + 0.55 * e;
      node.setAttribute("transform", p >= 1 ? `translate(${dot.x} ${dot.y})` : `translate(${x} ${y}) scale(${grow})`);
      node.setAttribute("opacity", String(clamp(p * 3.5)));
      front = Math.max(front, dist + m * 1.2 * clamp(p * 4));
    }

    const f = span(t, FINDERS_FROM, FINDERS);
    if (r.finders) {
      const fs = 1.16 - 0.16 * easeMicro(f);
      r.finders.setAttribute("opacity", String(clamp(f * 2.2)));
      r.finders.setAttribute("transform", f >= 1 ? "" : `translate(${size / 2} ${size / 2}) scale(${fs}) translate(${-size / 2} ${-size / 2})`);
    }

    if (r.pad) {
      const full = (size / 2 + PAD) * Math.SQRT2;
      const radius = Math.max(front, HUB / 2 * slide, full * travelEase(f));
      r.pad.style.opacity = t > 0 ? "1" : "0";
      r.pad.style.clipPath = radius >= full ? "" : `circle(${radius}px at 50% 50%)`;
    }
  }, [dots, m, reduced, size]);

  const measure = useCallback(() => {
    const { pill, root } = refs.current;
    if (!pill || !root) return;
    clock.current.pillW = pill.offsetWidth;
    clock.current.dx = pill.offsetLeft + pill.offsetWidth - 8 - BUTTON / 2 - root.clientWidth / 2;
  }, []);

  useLayoutEffect(() => {
    measure();
    const pill = refs.current.pill;
    if (!pill || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      measure();
      paint(clock.current.t);
    });
    observer.observe(pill);
    return () => observer.disconnect();
  }, [measure, paint]);

  useLayoutEffect(() => {
    const k = clock.current;
    const end = reduced ? R_MS : OPEN_MS;
    if (k.reduced !== reduced) k.t = (k.t / (reduced ? OPEN_MS : R_MS)) * end;
    k.reduced = reduced;
    const target = open ? end : 0;
    cancelAnimationFrame(k.frame);
    paint(k.t);
    if (k.t === target) return;
    k.last = 0;
    const tick = (now: number) => {
      const dt = k.last ? Math.min(64, now - k.last) : 16;
      k.last = now;
      k.t = open ? Math.min(target, k.t + dt) : Math.max(0, k.t - dt * (reduced ? 1.4 : CLOSE_RATE));
      paint(k.t);
      if (k.t !== target) k.frame = requestAnimationFrame(tick);
    };
    k.frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(k.frame);
  }, [open, reduced, paint]);

  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwn(next);
    onOpenChange?.(next);
  };

  const [pressed, setPressed] = useState(false);
  const down = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture?.(event.pointerId);
    setPressed(true);
  };
  const up = () => setPressed(false);
  useEffect(() => {
    if (!pressed) return;
    const release = () => setPressed(false);
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, [pressed]);

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !open || !event.isTrusted) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  };

  const r = refs.current;
  const [first] = useState(open);
  return (
    <div
      ref={node => { r.root = node; }}
      data-link-bloom=""
      data-open={open || undefined}
      onKeyDown={key}
      className={cn("relative grid shrink-0 place-items-center", className)}
      style={{ minWidth: size, height: size }}
    >
      <div
        ref={node => { r.pad = node; }}
        aria-hidden
        className="absolute top-1/2 left-1/2 hidden rounded-[22px] transition-none! dark:block"
        style={{
          width: size + 2 * PAD, height: size + 2 * PAD, margin: -(size / 2 + PAD),
          background: QR_PAPER, opacity: first ? 1 : 0,
        }}
      />
      <svg
        role="img"
        aria-label={`QR code for ${url}`}
        aria-hidden={!open}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="pointer-events-none relative col-start-1 row-start-1 overflow-visible [&_*]:transition-none!"
        data-modules={n}
      >
        <g transform={`translate(${size / 2} ${size / 2})`}>
          <g ref={node => { r.dots = node; }} fill={QR_INK}>
            {dots.map((dot, i) => (
              <circle key={i} r={m * 0.44} transform={`translate(${dot.x} ${dot.y})`} opacity={first ? 1 : 0} />
            ))}
          </g>
        </g>
        <g ref={node => { r.finders = node; }} opacity={first ? 1 : 0}>
          {finders.map(([x, y]) => <Finder key={`${x}-${y}`} x={x} y={y} m={m} />)}
        </g>
      </svg>

      <div
        ref={node => { r.pill = node; }}
        className="relative col-start-1 row-start-1 flex h-[60px] items-center gap-[18px] pr-2 pl-[26px]"
      >
        <div aria-hidden className="absolute inset-0 drop-shadow-[0_8px_11px_#00000014]">
          <div
            ref={node => { r.surface = node; }}
            className="absolute inset-0 rounded-[30px] border border-dl-ink-primary/5 bg-dl-canvas transition-none!"
            style={first ? { opacity: 0 } : undefined}
          />
        </div>
        <span
          ref={node => { r.label = node; }}
          className="relative text-[19px] font-semibold whitespace-nowrap text-dl-ink-primary transition-none!"
          style={first ? { opacity: 0 } : undefined}
        >
          {text}
        </span>
        <span aria-hidden className="size-11 shrink-0" />
        <button
          ref={node => { r.button = node; }}
          type="button"
          aria-expanded={open}
          aria-label={open ? "Show link" : "Show QR code"}
          onClick={() => setOpen(!open)}
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
          className="absolute top-2 right-2 size-11 cursor-pointer rounded-full outline-offset-2 transition-none! select-none focus-visible:outline-2 focus-visible:outline-solid"
          style={{ outlineColor: open ? QR_INK : "var(--dl-ink-primary)", WebkitTapHighlightColor: "transparent" }}
        >
          <span
            className="absolute inset-0 grid place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse"
            style={{ transform: pressed ? "scale(.92)" : undefined, transition: `transform ${T_PRESS}s cubic-bezier(.2,0,0,1)` }}
          >
            <span ref={node => { r.ink = node; }} className="absolute inset-0 rounded-full transition-none!" style={{ background: QR_INK, opacity: first ? 1 : 0 }} />
            <svg ref={node => { r.glyph = node; }} width="20" height="20" viewBox="0 0 20 20" fill="none" className="absolute transition-none!" style={{ opacity: first ? 0 : 1 }}>
              <path d="M2 2H8V8H2V2ZM12 2H18V8H12V2ZM2 12H8V18H2V12Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <path d="M13 13V13.1M17 17V17.1M17 13V13.1M13 17V17.1" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
            <svg ref={node => { r.spark = node; }} width="20" height="20" viewBox="0 0 20 20" fill="none" className="absolute transition-none!" style={{ opacity: first ? 1 : 0 }}>
              <path
                d="M10 2.5L11.58 7.33C11.66 7.59 11.8 7.82 11.99 8.01C12.18 8.2 12.41 8.34 12.67 8.42L17.5 10L12.67 11.58C12.41 11.66 12.18 11.8 11.99 11.99C11.8 12.18 11.66 12.41 11.58 12.67L10 17.5L8.42 12.67C8.34 12.41 8.2 12.18 8.01 11.99C7.82 11.8 7.59 11.66 7.33 11.58L2.5 10L7.33 8.42C7.59 8.34 7.82 8.2 8.01 8.01C8.2 7.82 8.34 7.59 8.42 7.33L10 2.5Z"
                stroke={QR_PAPER} strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>
      </div>
    </div>
  );
}
