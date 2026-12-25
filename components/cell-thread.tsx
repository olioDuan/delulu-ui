"use client";

import { animate, motion, motionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { hueAt, pale } from "@/lib/hues";
import { Roll } from "@/lib/roll";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface CellThreadRow {
  id: string;
  label: string;
  /** One number per column, or null where the row has none. */
  cells: readonly (number | null)[];
}

export interface CellThreadProps {
  columns?: readonly string[];
  rows?: readonly CellThreadRow[];
  label?: string;
  /** Cells plugged into the total at first, each as `row:column`, such as `"vase:2"`. Defaults to the last column. */
  defaultCells?: readonly string[];
  onChange?: (cells: string[], total: number) => void;
}

export const DEFAULT_COLUMNS = ["Qty", "Price", "Total"];
export const DEFAULT_ROWS: readonly CellThreadRow[] = [
  { id: "tulips", label: "Tulips", cells: [12, 1.5, 18] },
  { id: "vase", label: "Vase", cells: [1, 24, 24] },
  { id: "delivery", label: "Delivery", cells: [null, null, 5] },
];

const CARD = 300;
const W = 352;
const HEAD = 46;
const ROW = 46;
const CELL_W = 68;
const CELL_H = 32;
const GUTTER = 8;
const RIGHT = 284;
const SUM_W = 108;
const SUM_H = 46;
const REACH = 20;
const SLOP = 4;
const FLY = { type: "spring", visualDuration: 0.36, bounce: 0.16 } as const;
const REEL = { duration: 0.24, ease: [0.5, 0, 0.75, 0.4] } as const;

let serial = 0;

interface Point { x: MotionValue<number>; y: MotionValue<number> }
interface Cord { key: number; cell: string; hue: string; on: boolean; gone: boolean; from: Point; to: Point }

export function CellThread({
  columns = DEFAULT_COLUMNS, rows = DEFAULT_ROWS, label = "Total", defaultCells, onChange,
}: CellThreadProps) {
  const reduced = useReducedMotion();
  const last = columns.length - 1;
  const sumY = HEAD + rows.length * ROW + 34;
  const height = sumY + SUM_H / 2 + 18;

  const place = (cell: string) => {
    const [id, column] = cell.split(":");
    return { x: RIGHT - (last - Number(column)) * CELL_W, y: HEAD + rows.findIndex(row => row.id === id) * ROW + ROW / 2 };
  };
  const valueOf = (cell: string) => {
    const [id, column] = cell.split(":");
    return rows.find(row => row.id === id)?.cells[Number(column)] ?? 0;
  };
  const print = (value: number, column: number) => (column === last || !Number.isInteger(value) || columns[column] === "Price" ? value.toFixed(2) : String(value));
  const port = (index: number, count: number) => ({ x: RIGHT, y: sumY + ((count - 1) / 2 - index) * 11 });

  const make = (cell: string, hue: string, on: boolean, at?: { x: number; y: number }): Cord => {
    const start = place(cell);
    const end = at ?? start;
    return { key: serial++, cell, hue, on, gone: false, from: { x: motionValue(start.x), y: motionValue(start.y) }, to: { x: motionValue(end.x), y: motionValue(end.y) } };
  };
  const sorted = (list: readonly Cord[]) => [...list].sort((a, b) => place(a.cell).y - place(b.cell).y || place(b.cell).x - place(a.cell).x);

  const [cords, setCords] = useState<Cord[]>(() => {
    const cells = defaultCells ?? rows.flatMap(row => (row.cells[last] === null ? [] : [`${row.id}:${last}`]));
    return cells.map((cell, i) => make(cell, hueAt(i === 1 ? 2 : i === 2 ? 1 : i), true, port(i, cells.length)));
  });
  const live = useRef(cords);
  const [aimed, setAimed] = useState<string | null>(null);
  const [heldKey, setHeld] = useState<number | null>(null);
  const [heldEnd, setHeldEnd] = useState<"from" | "to">("to");
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ key: number; end: "from" | "to"; x: number; y: number; moved: boolean; fresh: boolean; over: string | null } | null>(null);
  const clicked = useRef(true);

  const plugged = sorted(cords.filter(cord => cord.on));
  const total = plugged.reduce((sum, cord) => sum + valueOf(aimed !== null && cord.key === heldKey ? aimed : cord.cell), 0);

  function update(next: Cord[]) {
    live.current = next;
    setCords(next);
    const on = next.filter(cord => cord.on).map(cord => cord.cell);
    onChange?.(on, on.reduce((sum, cell) => sum + valueOf(cell), 0));
  }
  const patch = (key: number, change: Partial<Cord>) => update(live.current.map(cord => (cord.key === key ? { ...cord, ...change } : cord)));

  function move(point: Point, to: { x: number; y: number }, how: typeof FLY | typeof REEL | null = FLY) {
    if (reduced || !how) {
      point.x.stop();
      point.y.stop();
      point.x.set(to.x);
      point.y.set(to.y);
      return Promise.resolve();
    }
    return Promise.all([animate(point.x, to.x, how), animate(point.y, to.y, how)]);
  }

  const held = heldKey;
  useEffect(() => {
    plugged.forEach((cord, i) => {
      if (cord.key === held && drag.current?.end === "to") return;
      const goal = port(i, plugged.length);
      if (cord.to.x.get() !== goal.x || cord.to.y.get() !== goal.y) void move(cord.to, goal);
      const start = place(cord.cell);
      if (cord.key !== held && (cord.from.x.get() !== start.x || cord.from.y.get() !== start.y)) void move(cord.from, start);
    });
  }, [cords, held]);

  function reel(key: number) {
    const cord = live.current.find(item => item.key === key);
    if (!cord || cord.gone) return;
    patch(key, { on: false, gone: true });
    void move(cord.to, { x: cord.from.x.get(), y: cord.from.y.get() }, REEL).then(() => {
      if (live.current.find(item => item.key === key)?.gone) update(live.current.filter(item => item.key !== key));
    });
  }
  const freeHue = () => {
    for (let i = 0; i < 6; i++) if (!live.current.some(cord => cord.hue === hueAt(i) && !cord.gone)) return hueAt(i);
    return hueAt(live.current.length);
  };
  function toggle(cell: string) {
    const known = live.current.find(cord => cord.cell === cell && cord.on);
    if (known) return reel(known.key);
    const back = live.current.find(cord => cord.cell === cell);
    if (back) return patch(back.key, { on: true, gone: false });
    update([...live.current, make(cell, freeHue(), true)]);
  }

  const local = (event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    const scale = box.width / W || 1;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  };
  const overSum = (at: { x: number; y: number }) => at.x > RIGHT - SUM_W - REACH && at.x < RIGHT + REACH && Math.abs(at.y - sumY) < SUM_H / 2 + REACH;
  const cellAt = (at: { x: number; y: number }) => {
    const r = Math.floor((at.y - HEAD) / ROW);
    const c = last - Math.floor((RIGHT - at.x) / CELL_W);
    return rows[r] && at.x <= RIGHT + 6 && c >= 0 && rows[r].cells[c] !== null ? `${rows[r].id}:${c}` : null;
  };

  function press(event: ReactPointerEvent<HTMLElement>, key: number | null, cell: string, end: "from" | "to") {
    if (event.button !== 0 || drag.current) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    clicked.current = true;
    drag.current = { key: key ?? -1, end, ...local(event), moved: false, fresh: key === null, over: null };
    if (key === null) pending.current = cell;
  }
  const pending = useRef("");

  function follow(event: ReactPointerEvent) {
    const now = drag.current;
    if (!now) return;
    const at = local(event);
    if (!now.moved) {
      if (Math.hypot(at.x - now.x, at.y - now.y) < SLOP) return;
      now.moved = true;
      clicked.current = false;
      if (now.fresh) {
        const cord = make(pending.current, freeHue(), false, at);
        now.key = cord.key;
        update([...live.current, cord]);
      }
      setHeld(now.key);
      setHeldEnd(now.end);
    }
    const cord = live.current.find(item => item.key === now.key);
    if (!cord) return;
    if (now.end === "to") {
      void move(cord.to, at, null);
      const on = overSum(at);
      if (on !== cord.on) patch(cord.key, { on });
      return;
    }
    const over = cellAt(at);
    const free = over !== null && (over === cord.cell || !live.current.some(item => item.cell === over && item.on)) ? over : null;
    if (free !== now.over) setAimed(now.over = free);
    void move(cord.from, free ? place(free) : at, free ? FLY : null);
  }

  function letGo(cancelled = false) {
    const now = drag.current;
    if (!now) return;
    drag.current = null;
    setHeld(null);
    setAimed(null);
    if (!now.moved) return;
    const cord = live.current.find(item => item.key === now.key);
    if (!cord) return;
    if (now.end === "from") {
      if (now.over && now.over !== cord.cell && !cancelled) patch(cord.key, { cell: now.over });
      else void move(cord.from, place(cord.cell));
      return;
    }
    if (cancelled && !now.fresh) return patch(cord.key, { on: true });
    if (!cord.on) reel(cord.key);
  }

  const handlers = { onPointerMove: follow, onPointerUp: () => letGo(), onPointerCancel: () => letGo(true) };

  return (
    <div ref={root} role="group" aria-label={`${label}, ${total.toFixed(2)}`} data-cell-thread=""
      className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height }}>
      <div className="absolute inset-y-0 left-0 rounded-[26px] bg-dl-canvas shadow-[0_14px_34px_-12px_rgb(0_0_0/0.16),inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]" style={{ width: CARD }} />
      {columns.map((name, c) => (
        <span key={name} className="absolute text-right text-[13px] leading-[18px] text-dl-ink-muted" style={{ left: RIGHT - (last - c) * CELL_W - CELL_W, width: CELL_W - 10, top: 20 }}>{name}</span>
      ))}
      {rows.map((row, r) => (
        <div key={row.id}>
          <span className="absolute left-5 truncate text-[15px] leading-5 font-medium" style={{ top: HEAD + r * ROW + 13 }}>{row.label}</span>
          {row.cells.map((value, c) => {
            if (value === null) return null;
            const cell = `${row.id}:${c}`;
            const cord = cords.find(item => item.cell === cell && !item.gone);
            const counted = cord?.on ?? false;
            const aim = aimed === cell;
            const lifted = !!cord && cord.key === heldKey && heldEnd === "from" && !aim;
            return (
              <button key={cell} type="button" aria-pressed={counted} aria-label={`${row.label}, ${columns[c]}, ${print(value, c)}`}
                onPointerDown={event => press(event, cord?.key ?? null, cell, cord ? "from" : "to")} {...handlers}
                onClick={event => { if (clicked.current || !event.isTrusted || event.detail === 0) toggle(cell); }}
                className="group dl-focus-ring absolute touch-none cursor-grab rounded-[10px] text-right text-[15px] leading-5 tabular-nums active:cursor-grabbing"
                style={{ left: RIGHT - (last - c) * CELL_W - CELL_W, top: HEAD + r * ROW + (ROW - CELL_H) / 2, width: CELL_W, height: CELL_H, paddingRight: 10 }}>
                <span aria-hidden="true" className="absolute inset-y-0 right-0 left-2 rounded-[inherit] opacity-0 shadow-[inset_0_0_0_1.5px_var(--dl-border-hairline)] transition-opacity group-hover:opacity-100 motion-reduce:transition-none" />
                <span aria-hidden="true" className="absolute inset-y-0 right-0 left-2 rounded-[inherit]"
                  style={{ boxShadow: `inset 0 0 0 2px ${aim ? cords.find(item => item.key === heldKey)?.hue : cord && !lifted ? (counted ? cord.hue : pale(cord.hue, 34)) : "transparent"}`, transition: "box-shadow var(--dl-motion-enter)" }} />
                <span className="relative" style={{ fontWeight: (counted && !lifted) || aim ? 600 : 400, opacity: c === last && (!counted || lifted) && !aim ? 0.42 : 1, transition: "opacity var(--dl-motion-enter)" }}>{print(value, c)}</span>
              </button>
            );
          })}
        </div>
      ))}
      <span className="absolute left-5 text-[17px] leading-6 font-semibold" style={{ top: sumY - 12 }}>{label}</span>
      <div className="absolute flex items-center justify-end rounded-[14px] bg-dl-canvas pr-3.5 text-[22px] leading-7 font-semibold tracking-[-0.4px] shadow-[inset_0_0_0_2.5px_var(--dl-ink-primary)]"
        style={{ left: RIGHT - SUM_W, top: sumY - SUM_H / 2, width: SUM_W, height: SUM_H }}>
        <Roll text={total.toFixed(2)} />
      </div>

      <svg aria-hidden="true" width={W} height={height} fill="none" className="pointer-events-none absolute inset-0 overflow-visible">
        {cords.map(cord => {
          const rank = plugged.findIndex(item => item.key === cord.key);
          return <Line key={cord.key} cord={cord} loose={cord.key === heldKey && heldEnd === "from" && aimed === null} bulge={24 + 15 * (plugged.length - 1 - (rank < 0 ? plugged.length - 1 : rank))} />;
        })}
      </svg>
      {cords.map(cord => (
        <Plug key={cord.key} cord={cord} held={heldKey === cord.key} name={rows.find(row => row.id === cord.cell.split(":")[0])?.label ?? ""}
          onDown={event => press(event, cord.key, cord.cell, "to")} {...handlers}
          onPress={trusted => { if (clicked.current || !trusted) reel(cord.key); }} />
      ))}
      <span role="status" className="sr-only">{`${label} ${total.toFixed(2)}`}</span>
    </div>
  );
}

const path = (p: readonly number[]) => p.reduce((d, v, i) => d + (i === 0 ? "M" : i % 6 === 2 ? "C" : " ") + v.toFixed(1), "");

function thirds(p: readonly number[]) {
  const cut = (c: readonly number[], t: number) => {
    const mix = (a: number, b: number) => [c[a] + (c[b] - c[a]) * t, c[a + 1] + (c[b + 1] - c[a + 1]) * t];
    const [a, b, e] = [mix(0, 2), mix(2, 4), mix(4, 6)];
    const go = (m: number[], n: number[]) => m.map((v, i) => v + (n[i] - v) * t);
    const [f, g] = [go(a, b), go(b, e)];
    const h = go(f, g);
    return [[c[0], c[1], ...a, ...f, ...h], [...h, ...g, ...e, c[6], c[7]]];
  };
  const [one, rest] = cut(p, 1 / 3);
  const [two, three] = cut(rest, 1 / 2);
  return [...one, ...two.slice(2), ...three.slice(2)];
}

function Line({ cord, bulge, loose }: { cord: Cord; bulge: number; loose: boolean }) {
  const [out] = useState(() => motionValue(bulge));
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) out.set(bulge);
    else animate(out, bulge, FLY);
  }, [bulge, out, reduced]);
  const settled = cord.on && !loose ? 1 : 0;
  const [plugged] = useState(() => motionValue(settled));
  useEffect(() => {
    if (reduced) plugged.set(settled);
    else animate(plugged, settled, FLY);
  }, [settled, plugged, reduced]);
  const d = useTransform(() => {
    const [x1, y1, x2, y2] = [cord.from.x.get(), cord.from.y.get(), cord.to.x.get(), cord.to.y.get()];
    const reach = Math.min(1, Math.hypot(x2 - x1, y2 - y1) / 56) * out.get() * 1.333;
    const hang = [x1, y1, x1 + reach, y1, x2 + reach, y2, x2, y2];
    const inner = Math.max(0, (RIGHT - x1) / CELL_W);
    const laid = plugged.get() * Math.min(1, inner);
    if (laid < 0.01) return path(hang);
    const gap = y1 + ROW / 2 - 2.5 + 5 * Math.min(1, Math.max(0, inner - 1));
    const [near, far] = [x1 + 14, Math.max(x1 + 14, RIGHT - 6)];
    const lay = [x1, y1, x1 + GUTTER - 1, y1, x1 + 1, gap, near, gap, near + (far - near) / 3, gap, far - (far - near) / 3, gap, far, gap, far + reach, gap, x2 + reach, y2, x2, y2];
    return path(thirds(hang).map((v, i) => v + (lay[i] - v) * laid));
  });
  return (
    <g>
      <motion.path d={d} stroke="var(--dl-bg-canvas)" strokeOpacity="0.9" strokeWidth="6.5" />
      <motion.path d={d} stroke={cord.hue} strokeWidth="3.5" strokeLinecap="round" />
      <motion.circle r="4" fill={cord.hue} style={{ x: cord.from.x, y: cord.from.y }} />
    </g>
  );
}

function Plug({ cord, held, name, onDown, onPress, ...handlers }: {
  cord: Cord; held: boolean; name: string; onDown: (event: ReactPointerEvent<HTMLElement>) => void; onPress: (trusted: boolean) => void;
  onPointerMove: (event: ReactPointerEvent) => void; onPointerUp: () => void; onPointerCancel: () => void;
}) {
  const x = useTransform(cord.to.x, v => v - 11);
  const y = useTransform(cord.to.y, v => v - 5.5);
  return (
    <motion.button type="button" aria-label={`Unplug ${name}`} tabIndex={-1}
      className="absolute top-0 left-0 grid h-[11px] w-[34px] touch-none cursor-grab place-items-center rounded-full outline-none active:cursor-grabbing"
      style={{ x, y, paddingRight: 12 }} onPointerDown={onDown} {...handlers} onClick={event => onPress(event.isTrusted)}>
      <span aria-hidden="true" className="block rounded-full"
        style={{
          width: 10, height: 10, background: cord.hue, scale: held ? 1.5 : 1,
          boxShadow: held ? "0 0 0 2px var(--dl-bg-canvas), 0 4px 8px rgb(0 0 0 / 0.25)" : "0 0 0 1.5px var(--dl-bg-canvas)",
          transition: "scale var(--dl-motion-press), box-shadow var(--dl-motion-press)",
        }} />
    </motion.button>
  );
}
