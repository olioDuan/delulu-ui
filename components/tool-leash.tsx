"use client";

import { Calendar, Folder, Globe, Mail, NotebookPen, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { HUES } from "@/lib/hues";
import { clamp, lerp, noise, useLoop, useOnScreen } from "@/lib/kit";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface LeashTool {
  name: string;
  icon: LucideIcon;
  hue: string;
}

export interface ToolLeashProps {
  tools?: readonly LeashTool[];
  /** The ones it cannot reach to begin with. */
  cut?: readonly string[];
  onChange?: (tool: string, connected: boolean) => void;
}

const TOOLS: readonly LeashTool[] = [
  { name: "Mail", icon: Mail, hue: HUES[0] },
  { name: "Calendar", icon: Calendar, hue: HUES[5] },
  { name: "Files", icon: Folder, hue: HUES[4] },
  { name: "Browser", icon: Globe, hue: HUES[1] },
  { name: "Notes", icon: NotebookPen, hue: HUES[2] },
];
const CUT: readonly string[] = ["Browser"];
const W = 330;
const H = 280;
const X = W / 2;
const Y = H / 2 - 4;
const BACK = 2.35;
const THERE = 1;

interface Leash {
  gone: number;
  sway: number;
  speed: number;
  call: number;
  side: number;
}

export function ToolLeash({ tools = TOOLS, cut: start = CUT, onChange }: ToolLeashProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(root);
  const [cut, setCut] = useState<readonly string[]>(start);
  const lines = useRef<(SVGPathElement | null)[]>([]);
  const beads = useRef<(SVGCircleElement | null)[]>([]);
  const marks = useRef<(HTMLButtonElement | null)[]>([]);
  const [first] = useState(() =>
    tools.map((tool, i): Leash => ({ gone: start.includes(tool.name) ? 1 : 0, sway: 0, speed: 0, call: -noise(i, 2) * 3, side: 1 })),
  );
  const strings = useRef(first.map(string => ({ ...string })));

  function look(string: Leash, i: number, time: number) {
    const angle = -Math.PI / 2 + (i / tools.length) * Math.PI * 2;
    const x = X + Math.cos(angle) * 122;
    const y = Y + Math.sin(angle) * 104 + string.gone ** 2 * 7;
    const long = Math.hypot(x - X, y - Y);
    const bend = string.sway + (reduced ? 0 : Math.sin(time * 1.4 + i * 2) * 2.4);
    const midX = (X + x) / 2 - ((y - Y) / long) * bend;
    const midY = (Y + y) / 2 + ((x - X) / long) * bend;
    const reach = 1 - string.gone * 0.72;
    const endX = lerp(X, x, reach);
    const endY = lerp(Y, y, reach) + string.gone ** 2 * 20;
    const tilt = string.gone * (noise(i, 8) > 0.5 ? 9 : -9);
    return {
      line: `M${X} ${Y}Q${lerp(midX, (X + endX) / 2, string.gone).toFixed(2)} ${lerp(midY, (Y + endY) / 2 + 9, string.gone).toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`,
      mark: `translate(${(x - 22).toFixed(2)}px, ${(y - 22).toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`,
      at: (t: number) => {
        const q = 1 - t;
        return { x: q * q * X + 2 * q * t * midX + t * t * x, y: q * q * Y + 2 * q * t * midY + t * t * y };
      },
    };
  }

  useLoop((dt, time) => {
    strings.current.forEach((s, i) => {
      const off = cut.includes(tools[i].name);
      s.gone = reduced ? Number(off) : clamp(s.gone + dt * (off ? 3.2 : -4));
      s.speed += (-s.sway * 160 - s.speed * 5) * dt;
      s.sway += s.speed * dt;
      const now = look(s, i, time);
      lines.current[i]?.setAttribute("d", now.line);
      if (marks.current[i]) marks.current[i].style.transform = now.mark;

      const before = s.call;
      s.call += dt * 1.1;
      const bead = beads.current[i];
      const out = !off && !reduced && s.gone === 0 && s.call > 0 && s.call < BACK;
      if (bead) {
        const { x, y } = now.at(clamp(s.call < THERE ? s.call : BACK - s.call));
        bead.style.opacity = out ? "1" : "0";
        bead.setAttribute("cx", String(x));
        bead.setAttribute("cy", String(y));
      }
      if (out && before < THERE && s.call >= THERE) s.speed += 130 * s.side;
      if (s.call > BACK) {
        s.call = -0.4 - noise(i + Math.floor(time), 6) * 3.4;
        s.side *= -1;
      }
    });
  }, seen);

  function press(i: number) {
    const { name } = tools[i];
    const back = cut.includes(name);
    if (!reduced) strings.current[i].speed = 260;
    strings.current[i].call = -0.8;
    setCut(all => (back ? all.filter(tool => tool !== name) : [...all, name]));
    onChange?.(name, back);
  }

  return (
    <div ref={root} className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height: H }}>
      <svg aria-hidden="true" width={W} height={H} className="absolute inset-0 overflow-visible">
        {tools.map((tool, i) => (
          <path
            key={tool.name}
            ref={el => {
              lines.current[i] = el;
            }}
            d={look(first[i], i, 0).line}
            fill="none"
            stroke="var(--dl-ink-primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        ))}
        {tools.map((tool, i) => (
          <circle
            key={tool.name}
            ref={el => {
              beads.current[i] = el;
            }}
            r="6.5"
            fill={tool.hue}
            stroke="var(--dl-bg-subtle)"
            strokeWidth="2.5"
            opacity="0"
          />
        ))}
        <circle cx={X} cy={Y} r="21" fill="var(--dl-bg-inverse)" />
        <circle cx={X - 6.5} cy={Y - 1} r="2.8" fill="var(--dl-ink-inverse)" />
        <circle cx={X + 6.5} cy={Y - 1} r="2.8" fill="var(--dl-ink-inverse)" />
      </svg>
      {tools.map(({ name, icon: Icon, hue }, i) => {
        const off = cut.includes(name);
        return (
          <button
            key={name}
            ref={el => {
              marks.current[i] = el;
            }}
            type="button"
            aria-pressed={!off}
            onClick={() => press(i)}
            className="dl-focus-ring absolute top-0 left-0 grid size-[44px] place-items-center rounded-[15px] transition-colors duration-200"
            style={{
              transform: look(first[i], i, 0).mark,
              background: off ? "var(--dl-filler-bar-strong)" : "var(--dl-bg-canvas)",
              color: off ? "var(--dl-ink-faint)" : "var(--dl-ink-primary)",
            }}>
            <Icon
              aria-hidden="true"
              size={21}
              strokeWidth={2.2}
              className="transition-colors duration-200"
              style={{ color: off ? undefined : hue }}
            />
            <span className="absolute left-1/2 -translate-x-1/2 text-[14px] font-medium" style={i ? { top: 48 } : { bottom: 48 }}>
              {name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
