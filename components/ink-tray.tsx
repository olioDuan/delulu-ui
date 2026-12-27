"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { comb, drop, firstSheet, paint, push, smooth, type Patch } from "./ink-tray/marbling";

export interface Ink { name: string; color: string }

export interface InkTrayHandle {
  /** The sheet as a picture, for a cover or a card. */
  toBlob: (type?: string) => Promise<Blob | null>;
  /** Clear water. */
  clear: () => void;
}

export interface InkTrayProps {
  inks?: readonly Ink[];
  /** The color of the bare water. */
  water?: string;
  /** Start with clear water instead of a first sheet. */
  empty?: boolean;
  /** Called after each drop and each stroke. */
  onChange?: () => void;
  ref?: Ref<InkTrayHandle>;
}

export const DEFAULT_INKS: readonly Ink[] = [
  { name: "Blue", color: "#2478ff" },
  { name: "White", color: "#ffffff" },
  { name: "Pink", color: "#ff5c93" },
  { name: "Yellow", color: "#ffcf3f" },
];

const SIZE = 300;
const SLOP = 5;
const WAIT_MS = 90;
const FIRST = 15 ** 2;
const FLOW = 2300;
const SPOTS = [[0.3, 0.34], [0.68, 0.58], [0.2, 0.78], [0.86, 0.16], [0.14, 0.2], [0.82, 0.84]] as const;

export function InkTray({ inks = DEFAULT_INKS, water = "#14245e", empty = false, onChange, ref }: InkTrayProps) {
  const reduced = useReducedMotion();
  const [ink, setInk] = useState(0);
  const [cursor, setCursor] = useState({ x: SIZE / 2, y: SIZE / 2, shown: false });
  const canvas = useRef<HTMLCanvasElement>(null);
  const patches = useRef<Patch[]>([]);
  const frame = useRef(0);
  const well = useRef<{ x: number; y: number; left: number; open: boolean } | null>(null);
  const press = useRef<{ x: number; y: number; combing: boolean; timer: ReturnType<typeof setTimeout> | undefined; color: string } | null>(null);

  const draw = useCallback(() => {
    const el = canvas.current;
    const context = el?.getContext("2d");
    if (el && context) paint(context, patches.current, water, SIZE, el.width / SIZE);
  }, [water]);

  const run = useCallback(() => {
    if (frame.current) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const source = well.current;
      if (source) {
        if (source.open) source.left += FLOW * dt;
        const take = source.left * (1 - Math.exp(-dt * 13));
        source.left -= take;
        push(patches.current, source.x, source.y, take);
        smooth(patches.current);
        if (!source.open && source.left < 4) well.current = null;
      }
      draw();
      frame.current = well.current ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, [draw]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    el.width = el.height = SIZE * Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    if (!patches.current.length && !empty) patches.current = firstSheet(inks.map(item => item.color), SIZE);
    draw();
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      clearTimeout(press.current?.timer);
    };
  }, [draw, empty, inks]);

  useImperativeHandle(ref, () => ({
    toBlob: (type = "image/png") => new Promise(resolve => (canvas.current ? canvas.current.toBlob(resolve, type) : resolve(null))),
    clear: () => {
      patches.current = [];
      well.current = null;
      draw();
    },
  }), [draw]);

  function letIn(x: number, y: number, color: string, open: boolean) {
    if (well.current) push(patches.current, well.current.x, well.current.y, well.current.left);
    patches.current.push(drop(x, y, color));
    if (reduced && !open) {
      push(patches.current, x, y, FIRST * 2);
      smooth(patches.current);
      well.current = null;
      return draw();
    }
    well.current = { x, y, left: FIRST, open };
    run();
  }
  function stroke(ax: number, ay: number, bx: number, by: number) {
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
    for (let i = 0; i < steps; i++) {
      comb(patches.current, ax + ((bx - ax) * i) / steps, ay + ((by - ay) * i) / steps, ax + ((bx - ax) * (i + 1)) / steps, ay + ((by - ay) * (i + 1)) / steps);
      if (i % 3 === 2) smooth(patches.current);
    }
    smooth(patches.current);
    if (!frame.current) draw();
  }

  const local = (event: ReactPointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * SIZE, y: ((event.clientY - box.top) / box.height) * SIZE };
  };
  function down(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0 || press.current) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    const at = local(event);
    const color = inks[ink].color;
    press.current = { ...at, combing: false, color, timer: setTimeout(() => {
      if (!press.current) return;
      press.current.timer = undefined;
      letIn(at.x, at.y, color, true);
    }, WAIT_MS) };
    setCursor(now => ({ ...now, shown: false }));
  }
  function move(event: ReactPointerEvent) {
    const now = press.current;
    if (!now) return;
    const at = local(event);
    if (!now.combing) {
      if (Math.hypot(at.x - now.x, at.y - now.y) < SLOP) return;
      now.combing = true;
      clearTimeout(now.timer);
      if (well.current) well.current.open = false;
    }
    stroke(now.x, now.y, at.x, at.y);
    now.x = at.x;
    now.y = at.y;
  }
  function up() {
    const now = press.current;
    if (!now) return;
    press.current = null;
    if (!now.combing && now.timer !== undefined) {
      clearTimeout(now.timer);
      letIn(now.x, now.y, now.color, false);
    }
    if (well.current) well.current.open = false;
    onChange?.();
  }
  function key(event: KeyboardEvent) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (event.key === "Enter" || event.key === " ") {
      letIn(cursor.x, cursor.y, inks[ink].color, false);
      setCursor(now => ({ ...now, shown: true }));
      onChange?.();
    } else if (step) {
      const x = Math.min(SIZE, Math.max(0, cursor.x + step[0] * 22));
      const y = Math.min(SIZE, Math.max(0, cursor.y + step[1] * 22));
      if (!event.shiftKey) stroke(cursor.x, cursor.y, x, y);
      setCursor({ x, y, shown: true });
      onChange?.();
    } else return;
    event.preventDefault();
  }

  return (
    <div role="group" aria-label="Ink tray" className="relative flex flex-col items-center gap-[22px] font-sans select-none" style={{ width: SIZE }}>
      <div role="application" aria-label={`Tray. Enter drops ${inks[ink].name.toLowerCase()} ink, arrows comb it, Shift and arrows move without combing.`} tabIndex={0}
        className="relative cursor-crosshair touch-none overflow-hidden rounded-[40px] shadow-[0_18px_40px_-14px_rgb(0_0_0/0.32)] outline-none focus-visible:[box-shadow:var(--dl-focus-ring-offset)] focus-visible:[outline:var(--dl-focus-ring-offset-outline)] focus-visible:[outline-offset:var(--dl-focus-ring-offset-gap)]"
        style={{ width: SIZE, height: SIZE, background: water }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
        onBlur={() => setCursor(now => ({ ...now, shown: false }))}>
        <canvas ref={canvas} aria-hidden="true" className="pointer-events-none block size-full" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_2px_7px_rgb(0_0_0/0.3),inset_0_0_0_1px_rgb(0_0_0/0.1)]" />
        {cursor.shown && <span aria-hidden="true" className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_#09090b]" style={{ left: cursor.x, top: cursor.y }} />}
      </div>
      <div role="radiogroup" aria-label="Ink" className="flex items-center gap-[14px]">
        {inks.map((item, i) => (
          <button key={item.name} type="button" role="radio" aria-checked={i === ink} aria-label={item.name} tabIndex={i === ink ? 0 : -1} onClick={() => setInk(i)}
            onKeyDown={event => {
              const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              const next = (i + step + inks.length) % inks.length;
              setInk(next);
              (event.currentTarget.parentElement!.children[next] as HTMLElement).focus();
            }}
            className="grid size-11 cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-dl-ink-primary">
            <span className="block size-9 rounded-full" style={{
              background: item.color, scale: i === ink ? 1 : 0.68, boxShadow: `inset 0 0 0 1px rgb(0 0 0 / 0.08)${i === ink ? ", 0 0 0 3px var(--dl-bg-subtle), 0 0 0 5px var(--dl-ink-primary)" : ""}`,
              transition: reduced ? "none" : "scale var(--dl-motion-micro), box-shadow var(--dl-motion-press)",
            }} />
          </button>
        ))}
      </div>
    </div>
  );
}
