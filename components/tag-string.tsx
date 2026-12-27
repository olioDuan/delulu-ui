"use client";

import { useRef, useState, type PointerEvent } from "react";
import { HUES } from "@/lib/hues";
import { useLoop, useOnScreen } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface Tag {
  name: string;
  /** Its own color, the same wherever the tag shows up. */
  hue: string;
}

export interface TagStringProps {
  title?: string;
  tags?: readonly Tag[];
  /** The tags that hang there to begin with. */
  start?: readonly string[];
  onChange?: (names: string[]) => void;
}

const TAGS: readonly Tag[] = [
  { name: "Crash", hue: HUES[0] },
  { name: "Maps", hue: HUES[1] },
  { name: "Urgent", hue: HUES[2] },
  { name: "Mobile", hue: HUES[3] },
  { name: "Beta", hue: HUES[4] },
  { name: "Copy", hue: HUES[5] },
];
const W = 344;
const TOP = 58;

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  hung: boolean;
  falling: boolean;
}

export function TagString({ title = "Map freezes on zoom", tags = TAGS, start = ["Crash", "Maps"], onChange }: TagStringProps) {
  const reduced = useReducedMotion();
  const [on, setOn] = useState<readonly string[]>(start);
  const [shown, setShown] = useState<readonly string[]>(start);
  const root = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const picks = useRef(new Map<string, HTMLElement>());
  const bodies = useRef(new Map<string, Body>());
  const seen = useOnScreen(root);
  const begun = useRef(false);

  useLoop(dt => {
    const still = reduced;
    const sag = 10 + on.length * 5;
    const hooks: [number, number][] = [];
    for (const [name, el] of nodes.current) {
      let body = bodies.current.get(name);
      const i = on.indexOf(name);
      const t = (i + 1) / (on.length + 1);
      const tx = 6 + t * (W - 12);
      const ty = TOP + 4 * sag * t * (1 - t);
      if (!body) {
        const pick = picks.current.get(name);
        const box = root.current!.getBoundingClientRect();
        const at = pick?.getBoundingClientRect();
        const thrown = at && box.width && begun.current && !still;
        body = {
          x: thrown ? at.left - box.left + 8 : tx,
          y: thrown ? at.top - box.top : ty,
          vx: 0,
          vy: thrown ? -520 : 0,
          turn: 0,
          spin: thrown ? 5 : 0,
          hung: !thrown,
          falling: false,
        };
        bodies.current.set(name, body);
      }
      if (i < 0) {
        body.falling = true;
        body.vy += 1700 * dt;
        body.y += body.vy * dt;
        body.x += body.vx * dt;
        body.turn += body.spin * dt;
        el.style.opacity = String(Math.max(0, 1 - (body.y - 150) / 150));
        if (still || body.y > 340) {
          bodies.current.delete(name);
          nodes.current.delete(name);
          setShown(all => all.filter(n => n !== name));
        }
      } else {
        const vx = body.vx;
        if (still) {
          body.x = tx;
          body.y = ty;
          body.turn = 0;
          body.vx = 0;
          body.vy = 0;
          body.hung = true;
        } else {
          body.vx += ((tx - body.x) * 130 - body.vx * 15) * dt;
          body.vy += ((ty - body.y) * 130 - body.vy * 11) * dt;
          body.x += body.vx * dt;
          body.y += body.vy * dt;
          body.spin += (-42 * Math.sin(body.turn) - 1.5 * body.spin - ((body.vx - vx) / dt) * 0.004) * dt;
          body.turn += body.spin * dt;
        }
        if (!body.hung && Math.hypot(tx - body.x, ty - body.y) < 16) {
          body.hung = true;
          for (const [other, b] of bodies.current)
            if (other !== name && b.hung) {
              b.vy += 90;
              b.spin += Math.sign(b.x - body.x) * 1.8;
            }
        }
        if (body.hung) hooks.push([body.x, body.y]);
      }
      el.style.transform = `translate(${body.x}px, ${body.y}px) rotate(${body.turn}rad)`;
      el.style.visibility = "visible";
    }
    hooks.sort((a, b) => a[0] - b[0]);
    const all: [number, number][] = [[6, TOP], ...hooks, [W - 6, TOP]];
    let path = `M${all[0]}`;
    for (let i = 1; i < all.length; i++) {
      const [px, py] = all[i - 1];
      const [x, y] = all[i];
      const before = all[i - 2] ?? all[i - 1];
      const after = all[i + 1] ?? all[i];
      const k = 0.17;
      path += `C${px + (x - before[0]) * k} ${py + (y - before[1]) * k} ${x - (after[0] - px) * k} ${y - (after[1] - py) * k} ${x} ${y}`;
    }
    if (all.length === 2) path = `M6 ${TOP}Q${W / 2} ${TOP + 22} ${W - 6} ${TOP}`;
    line.current?.setAttribute("d", path);
    begun.current = true;
  }, seen);

  function stir(event: PointerEvent) {
    const box = root.current!.getBoundingClientRect();
    const scale = box.width / W || 1;
    const x = (event.clientX - box.left) / scale;
    const y = (event.clientY - box.top) / scale;
    for (const body of bodies.current.values()) {
      if (body.hung && !body.falling && Math.abs(body.x - x) < 34 && y > body.y && y < body.y + 100)
        body.spin -= Math.max(-14, Math.min(14, event.movementX || 0)) * 0.09;
    }
  }

  function toggle(name: string) {
    const next = on.includes(name) ? on.filter(n => n !== name) : [...on, name];
    if (on.includes(name)) {
      const body = bodies.current.get(name);
      if (body) {
        body.vy = -160;
        body.vx = 30 * Math.sign(body.x - W / 2 || 1);
        body.spin = 2.4 * Math.sign(body.x - W / 2 || 1);
      }
    } else {
      const body = bodies.current.get(name);
      if (body) {
        body.falling = false;
        body.hung = false;
        const el = nodes.current.get(name);
        if (el) el.style.opacity = "1";
      }
      setShown(all => (all.includes(name) ? all : [...all, name]));
    }
    setOn(next);
    onChange?.([...next]);
  }

  return (
    <div ref={root} className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: 294 }} onPointerMove={stir}>
      <span className="block text-center text-[20px] leading-7 font-semibold tracking-[-0.4px]">{title}</span>
      <svg aria-hidden="true" width={W} height="294" className="pointer-events-none absolute inset-0">
        <path ref={line} fill="none" stroke="var(--dl-ink-primary)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {shown.map(name => {
        const tag = tags.find(t => t.name === name)!;
        const place = on.indexOf(name);
        return (
          <span
            key={name}
            ref={el => {
              if (el) nodes.current.set(name, el);
              else nodes.current.delete(name);
            }}
            className="absolute top-0 left-0 z-10 size-0"
            style={{ visibility: "hidden", transformOrigin: "0 0" }}>
            <span aria-hidden="true" className="absolute top-0 -left-[0.75px] w-[1.5px] bg-dl-inverse" style={{ height: place % 2 ? 58 : 14 }} />
            <button
              type="button"
              aria-label={`Remove ${name}`}
              onClick={() => toggle(name)}
              style={{ top: place % 2 ? 50 : 6 }}
              className="dl-focus-ring absolute left-0 flex h-[50px] -translate-x-1/2 flex-col items-center rounded-t-[18px] rounded-b-[12px] bg-dl-canvas px-3 pt-[7px] text-[14px] leading-5 font-medium whitespace-nowrap">
              <span aria-hidden="true" className="mb-0.5 size-[11px] rounded-full" style={{ boxShadow: `inset 0 0 0 3px ${tag.hue}` }} />
              {name}
            </button>
          </span>
        );
      })}
      <div className="absolute inset-x-0 bottom-0 grid grid-cols-3 gap-y-1">
        {tags.map(tag => {
          const picked = on.includes(tag.name);
          return (
            <button
              key={tag.name}
              type="button"
              aria-pressed={picked}
              onClick={() => toggle(tag.name)}
              className="dl-focus-ring flex h-9 items-center gap-2 rounded-full px-3 text-[15px] font-medium transition-colors"
              style={{ color: picked ? "var(--dl-ink-faint)" : "var(--dl-ink-primary)" }}>
              <span
                ref={el => {
                  if (el) picks.current.set(tag.name, el);
                }}
                aria-hidden="true"
                className="size-[11px] rounded-full transition-[box-shadow] duration-300"
                style={{ boxShadow: `inset 0 0 0 ${picked ? 1.5 : 6}px var(--dl-border-strong)` }}
              />
              {tag.name}
            </button>
          );
        })}
      </div>
      <span role="status" className="sr-only">
        {on.join(", ")}
      </span>
    </div>
  );
}
