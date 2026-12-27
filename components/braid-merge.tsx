"use client";

import { animate, motion, motionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { HUES, deep } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface BraidCommit {
  id: string;
  title: string;
  /** How long ago, in as few letters as possible. */
  when: string;
  /** The branch it is on. Leave it out for the main cord. */
  branch?: string;
}

export interface BraidMergeProps {
  /** Newest first, as a log reads. One to three branches. */
  commits?: readonly BraidCommit[];
  main?: string;
  /** Merged branches, in the order they were merged. */
  merged?: readonly string[];
  defaultMerged?: readonly string[];
  onMergedChange?: (merged: string[]) => void;
}

export const DEFAULT_COMMITS: readonly BraidCommit[] = [
  { id: "fonts-2", title: "Load fonts on demand", when: "9m", branch: "fonts" },
  { id: "checkout-2", title: "One page checkout", when: "26m", branch: "checkout" },
  { id: "main-2", title: "Fix the tax rounding", when: "2h" },
  { id: "checkout-1", title: "Keep the cart on reload", when: "4h", branch: "checkout" },
  { id: "fonts-1", title: "Drop two old weights", when: "Tue", branch: "fonts" },
  { id: "main-1", title: "Release 3.1", when: "Mon" },
];

const W = 344;
const ROW = 42;
const HEAD = 40;
const MAIN_X = 20;
const LANE = 28;
const TIP = 25;
const CATCH = 34;
const UNTIE = 36;
const SLOP = 4;
const CORDS = [HUES[2], HUES[3], HUES[1]];

const SETTLE = { type: "spring", visualDuration: 0.42, bounce: 0.18 } as const;
const SWING = { type: "spring", stiffness: 260, damping: 11 } as const;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const px = (v: number) => Math.round(v * 100) / 100;

interface Branch {
  name: string;
  x: number;
  hue: string;
  newest: number;
  oldest: number;
  base: number;
}

function layout(commits: readonly BraidCommit[]): Branch[] {
  const names = [...new Set(commits.map(c => c.branch).filter(name => name !== undefined))]
    .sort((a, b) => commits.findIndex(c => c.branch === b) - commits.findIndex(c => c.branch === a));
  return names.map((name, i) => {
    const rows = commits.flatMap((c, row) => (c.branch === name ? [row] : []));
    const oldest = rows[rows.length - 1];
    const base = commits.findIndex((c, row) => row > oldest && c.branch === undefined);
    return { name, x: MAIN_X + LANE * (i + 1), hue: CORDS[i % CORDS.length], newest: rows[0], oldest, base: base < 0 ? commits.length : base };
  });
}

interface Rope {
  tie: MotionValue<number>;
  dx: MotionValue<number>;
  dy: MotionValue<number>;
}

function Knot({ x, y, color, wide, stripes }: { x: number; y: MotionValue<number>; color: string; wide?: boolean; stripes: string }) {
  const w = wide ? 11 : 8.5;
  const h = wide ? 7.5 : 5.75;
  return (
    <motion.g style={{ x, y }}>
      <rect x={-w - 2.5} y={-h - 2.5} width={2 * w + 5} height={2 * h + 5} rx={h + 2.5} className="fill-dl-subtle" />
      <rect x={-w} y={-h} width={2 * w} height={2 * h} rx={h} fill={color} />
      <path d={wide ? "M-4.6 4.6L-1.4-4.6M1.4 4.6L4.6-4.6" : "M-3.2 3.2L-.6-3.2M.9 3.2L3.5-3.2"} stroke={stripes} strokeWidth={wide ? 2.6 : 1.7} strokeLinecap="round" />
    </motion.g>
  );
}

function Cord({ d, color, width }: { d: MotionValue<string>; color: string; width: number }) {
  return (
    <>
      <motion.path d={d} stroke={color} strokeWidth={width} />
      <motion.path d={d} stroke="#fff" strokeOpacity="0.3" strokeWidth={width} strokeLinecap="butt" strokeDasharray="1.3 3.7" />
    </>
  );
}

export function BraidMerge({
  commits = DEFAULT_COMMITS, main = "main", merged, defaultMerged = [], onMergedChange,
}: BraidMergeProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState<readonly string[]>(defaultMerged);
  const order = merged ?? inner;
  const branches = useMemo(() => layout(commits), [commits]);
  const [ropes] = useState(() => new Map<string, Rope>());
  const rope = (name: string) => {
    let found = ropes.get(name);
    if (!found) ropes.set(name, found = { tie: motionValue(order.includes(name) ? 1 : 0), dx: motionValue(0), dy: motionValue(0) });
    return found;
  };
  const list = branches.map(branch => ({ branch, rope: rope(branch.name) }));

  const [lit, setLit] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const [caught, setCaught] = useState(false);
  const [note, setNote] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ name: string; x: number; y: number; dx: number; dy: number; moved: boolean; tied: boolean; caught: boolean } | null>(null);
  const undoButtons = useRef(new Map<string, HTMLButtonElement>());
  const ends = useRef(new Map<string, HTMLButtonElement>());

  const count = branches.length;
  const shift = useTransform(() => list.reduce((sum, item) => sum + item.rope.tie.get(), 0));
  const first = useTransform(() => HEAD + ROW / 2 + ((count - shift.get()) * ROW) / 2);
  const height = HEAD + (commits.length + count) * ROW + 12;
  const rowY = (row: number) => first.get() + (row + shift.get()) * ROW;
  const topY = () => first.get() - 26;
  const mergeY = (name: string) => first.get() + order.slice(order.indexOf(name) + 1).reduce((sum, other) => sum + (ropes.get(other)?.tie.get() ?? 0), 0) * ROW;

  useEffect(() => {
    for (const { branch, rope: { tie, dx, dy } } of list) {
      const goal = order.includes(branch.name) ? 1 : 0;
      if (tie.get() === goal && !tie.isAnimating()) continue;
      if (reduced) {
        tie.set(goal);
        dx.set(0);
        dy.set(0);
        continue;
      }
      animate(tie, goal, SETTLE);
      if (!goal && drag.current?.name !== branch.name) {
        animate(dx, 0, { ...SWING, velocity: 160 });
        animate(dy, 0, SETTLE);
      }
    }
  });

  function commit(next: string[], message: string) {
    setInner(next);
    onMergedChange?.(next);
    setNote(message);
  }
  function tie(name: string) {
    if (!order.includes(name)) commit([...order, name], `${name} merged into ${main}`);
  }
  function untie(name: string) {
    if (order.includes(name)) commit(order.filter(other => other !== name), `${name} taken back out of ${main}`);
  }

  const local = (event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    const scale = box.width / W || 1;
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
  };

  function grab(event: ReactPointerEvent<HTMLButtonElement>, name: string) {
    if (event.button !== 0 || drag.current) return;
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId);
    const { dx, dy } = rope(name);
    const at = local(event);
    dx.stop();
    dy.stop();
    drag.current = { name, ...at, dx: dx.get(), dy: dy.get(), moved: false, tied: order.includes(name), caught: false };
    setLit(name);
  }

  function pull(event: ReactPointerEvent) {
    const now = drag.current;
    if (!now) return;
    const at = local(event);
    const mx = at.x - now.x;
    const my = at.y - now.y;
    if (!now.moved && Math.hypot(mx, my) < SLOP) return;
    const { branch } = list.find(item => item.branch.name === now.name)!;
    const { dx, dy } = rope(now.name);
    if (!now.moved) {
      now.moved = true;
      setHeld(now.name);
    }
    if (now.tied) {
      if (Math.hypot(mx, my) < UNTIE) return;
      now.tied = false;
      dx.set(at.x - branch.x);
      dy.set(at.y - (rowY(branch.newest) - TIP));
      now.dx = dx.get() - mx;
      now.dy = dy.get() - my;
      untie(now.name);
      return;
    }
    const near = Math.hypot(at.x - MAIN_X, at.y - topY()) < CATCH;
    if (near !== now.caught) setCaught(now.caught = near);
    const goalX = near ? MAIN_X - branch.x : now.dx + mx;
    const goalY = near ? topY() - (rowY(branch.newest) - TIP) : now.dy + my;
    if (near && !reduced) {
      animate(dx, goalX, { type: "spring", stiffness: 700, damping: 34 });
      animate(dy, goalY, { type: "spring", stiffness: 700, damping: 34 });
    } else {
      dx.set(goalX);
      dy.set(goalY);
    }
  }

  function drop(cancelled = false) {
    const now = drag.current;
    if (!now) return;
    drag.current = null;
    setHeld(null);
    setCaught(false);
    setLit(null);
    if (!now.moved) return;
    if (now.caught && !cancelled) return tie(now.name);
    if (now.tied) return;
    const { dx, dy } = rope(now.name);
    if (reduced) {
      dx.set(0);
      dy.set(0);
    } else {
      animate(dx, 0, SWING);
      animate(dy, 0, SETTLE);
    }
  }

  const mainPath = useTransform(() => `M${MAIN_X} ${px(topY())}V${px(rowY(commits.length - 1) + 24)}`);
  const top = useTransform(topY);
  const textX = MAIN_X + LANE * count + 32;
  const faded = (name: string | undefined) => (lit === null || name === lit ? 1 : 0.3);
  const fade = "opacity var(--dl-motion-enter)";

  return (
    <div ref={root} role="group" aria-label={`Commits on ${main}`} data-braid-merge="" onReset={() => commit([], "")}
      className="relative font-sans text-dl-ink-primary select-none" style={{ width: W, height }}
      onPointerLeave={() => { if (!drag.current) setLit(null); }}>
      <svg aria-hidden="true" width={W} height={height} fill="none" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute inset-0 overflow-visible">
        <Cord d={mainPath} color="var(--dl-ink-primary)" width={6} />
        <motion.g style={{ x: MAIN_X, y: top }}>
          <motion.circle className="fill-dl-subtle" stroke="var(--dl-ink-primary)" initial={false}
            animate={{ r: held && !order.includes(held) ? (caught ? 6.5 : 9) : 0, strokeWidth: held && !order.includes(held) ? 4 : 0 }}
            transition={reduced ? { duration: 0 } : { type: "spring", visualDuration: 0.22, bounce: 0.4 }} />
        </motion.g>
        {[...list].sort((a, b) => Number(a.branch.name === lit) - Number(b.branch.name === lit)).map(({ branch, rope }) => (
          <Strand key={branch.name} branch={branch} rope={rope} dim={faded(branch.name)} rowY={rowY}
            topOf={() => (order.includes(branch.name) ? mergeY(branch.name) : first.get())} />
        ))}
        {commits.map((commit, row) => {
          const branch = branches.find(b => b.name === commit.branch);
          return (
            <g key={commit.id} style={{ opacity: branch ? faded(branch.name) : 1, transition: fade }}>
              <RowKnot x={branch?.x ?? MAIN_X} y={() => rowY(row)} color={branch ? branch.hue : "var(--dl-ink-primary)"} stripes={branch ? "rgb(255 255 255 / 0.62)" : "var(--dl-bg-subtle)"} />
            </g>
          );
        })}
        {list.map(({ branch, rope }) => <Bond key={branch.name} hue={branch.hue} tie={rope.tie} y={() => mergeY(branch.name)} />)}
      </svg>

      <motion.span aria-hidden="true" className="pointer-events-none absolute top-0 left-0 size-px" style={{ x: MAIN_X, y: top }} />

      <ul className="m-0 list-none p-0">
        {list.map(({ branch, rope }) => {
          const on = order.includes(branch.name);
          return (
            <MergeRow key={branch.name} left={textX} y={() => mergeY(branch.name)} tie={rope.tie} hidden={!on} dim={faded(branch.name)}
              onHover={() => { if (!drag.current) setLit(branch.name); }}>
              <span className="min-w-0 flex-1 truncate font-semibold">Merge {branch.name}</span>
              <button type="button" ref={node => { if (node) undoButtons.current.set(branch.name, node); }} tabIndex={on ? 0 : -1}
                aria-label={`Undo the merge of ${branch.name}`}
                onClick={event => {
                  untie(branch.name);
                  if (event.isTrusted) requestAnimationFrame(() => ends.current.get(branch.name)?.focus({ preventScroll: true }));
                }}
                className="dl-focus-ring -mr-2 h-9 cursor-pointer rounded-full px-2 text-[14px] text-dl-ink-secondary hover:text-dl-ink-primary">Undo</button>
            </MergeRow>
          );
        })}
        {commits.map((commit, row) => (
          <LogRow key={commit.id} left={textX} y={() => rowY(row)} dim={faded(commit.branch)}
            onHover={() => { if (!drag.current) setLit(commit.branch ?? null); }}>
            <span className="min-w-0 flex-1 truncate font-medium">{commit.title}</span>
            <span className="text-[14px] text-dl-ink-muted tabular-nums">{commit.when}</span>
          </LogRow>
        ))}
      </ul>

      {list.map(({ branch, rope }) => (
        <EndButton key={branch.name} branch={branch} rope={rope} rowY={rowY} topOf={() => mergeY(branch.name)} tied={order.includes(branch.name)}
          label={order.includes(branch.name) ? `Pull ${branch.name} back out of ${main}` : `Merge ${branch.name} into ${main}`}
          attach={node => { if (node) ends.current.set(branch.name, node); }}
          grabbing={held === branch.name}
          onEnter={() => {
            if (drag.current) return;
            setLit(branch.name);
            if (!order.includes(branch.name) && !reduced) animate(rope.dx, 0, { ...SWING, velocity: 90 });
          }}
          onDown={event => grab(event, branch.name)} onMove={pull} onUp={() => drop()} onCancel={() => drop(true)}
          onPress={trusted => {
            if (order.includes(branch.name)) return untie(branch.name);
            tie(branch.name);
            if (trusted) requestAnimationFrame(() => undoButtons.current.get(branch.name)?.focus({ preventScroll: true }));
          }} />
      ))}
      <span role="status" className="sr-only">{note}</span>
    </div>
  );
}

function useEnd(branch: Branch, { tie, dx, dy }: Rope, rowY: (row: number) => number, topOf: () => number) {
  return () => {
    const t = tie.get();
    return {
      t,
      x: lerp(branch.x + dx.get(), MAIN_X, t),
      y: lerp(rowY(branch.newest) - TIP + dy.get(), topOf() + 21, t),
    };
  };
}

function Strand({ branch, rope, dim, rowY, topOf }: { branch: Branch; rope: Rope; dim: number; rowY: (row: number) => number; topOf: () => number }) {
  const end = useEnd(branch, rope, rowY, topOf);
  const d = useTransform(() => {
    const { x, base, oldest, newest } = branch;
    const from = rowY(base);
    const knot = rowY(newest);
    const { t, x: ex, y: ey } = end();
    const leave = lerp(knot, Math.min(knot, topOf() + 48), t);
    const bend = Math.max(9, Math.abs(leave - ey) * 0.5);
    return `M${MAIN_X} ${px(from)}C${MAIN_X} ${px(from - 24)} ${x} ${px(from - ROW + 24)} ${x} ${px(Math.max(rowY(oldest), from - ROW))}V${px(leave)}`
      + `C${x} ${px(leave - bend)} ${px(ex)} ${px(ey + bend)} ${px(ex)} ${px(ey)}`;
  });
  const x = useTransform(() => branch.x + rope.dx.get());
  const y = useTransform(() => rowY(branch.newest) - TIP + rope.dy.get());
  const tip = useTransform(rope.tie, [0, 0.12], [1, 0]);
  return (
    <g style={{ opacity: dim, transition: "opacity var(--dl-motion-enter)" }}>
      <Cord d={d} color={branch.hue} width={5} />
      <motion.path d="M-4-6.5a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3V6h-8z" style={{ x, y, opacity: tip }} fill={deep(branch.hue, 66)} />
    </g>
  );
}

function RowKnot({ x, y, color, stripes }: { x: number; y: () => number; color: string; stripes: string }) {
  const at = useTransform(y);
  return <Knot x={x} y={at} color={color} stripes={stripes} />;
}

function Bond({ hue, tie, y }: { hue: string; tie: MotionValue<number>; y: () => number }) {
  const at = useTransform(y);
  const scale = useTransform(tie, [0.62, 1], [0, 1]);
  const opacity = useTransform(tie, [0.5, 0.7], [0, 1]);
  return (
    <motion.g style={{ opacity }}>
      {[0, 1, 2].map(i => <Wind key={i} i={i} hue={hue} tie={tie} y={at} />)}
      <motion.g style={{ scale, transformBox: "fill-box", originX: "50%", originY: "50%" }}>
        <Knot x={MAIN_X} y={at} color="var(--dl-ink-primary)" stripes={hue} wide />
      </motion.g>
    </motion.g>
  );
}

function Wind({ i, hue, tie, y }: { i: number; hue: string; tie: MotionValue<number>; y: MotionValue<number> }) {
  const d = useTransform(() => {
    const t = Math.min(1, Math.max(0, (tie.get() - 0.55 - i * 0.12) / 0.16));
    const at = y.get() + 21.5 - i * 5;
    return `M${MAIN_X + 4.2} ${px(at + 2)}L${px(MAIN_X + 4.2 - 8.4 * t)} ${px(at + 2 - 4 * t)}`;
  });
  return <motion.path d={d} stroke={hue} strokeWidth="3.4" strokeLinecap="round" />;
}

const row = "absolute top-0 flex h-[42px] items-center gap-3 text-[15px] leading-5 tracking-[-0.1px]";

function LogRow({ left, y, dim, onHover, children }: { left: number; y: () => number; dim: number; onHover: () => void; children: ReactNode }) {
  const at = useTransform(() => y() - ROW / 2);
  return (
    <motion.li className={row} style={{ left, right: 0, y: at }} onPointerEnter={onHover}>
      <span className="flex min-w-0 flex-1 items-center gap-3" style={{ opacity: dim, transition: "opacity var(--dl-motion-enter)" }}>{children}</span>
    </motion.li>
  );
}

function MergeRow({ left, y, tie, hidden, dim, onHover, children }: {
  left: number; y: () => number; tie: MotionValue<number>; hidden: boolean; dim: number; onHover: () => void; children: ReactNode;
}) {
  const at = useTransform(() => y() - ROW / 2);
  const opacity = useTransform(tie, [0.55, 1], [0, 1]);
  return (
    <motion.li className={row} aria-hidden={hidden || undefined} style={{ left, right: 0, y: at, opacity, pointerEvents: hidden ? "none" : undefined }} onPointerEnter={onHover}>
      <span className="flex min-w-0 flex-1 items-center gap-3" style={{ opacity: dim, transition: "opacity var(--dl-motion-enter)" }}>{children}</span>
    </motion.li>
  );
}

function EndButton({ branch, rope, rowY, topOf, tied, label, attach, grabbing, onEnter, onDown, onMove, onUp, onCancel, onPress }: {
  branch: Branch; rope: Rope; rowY: (row: number) => number; topOf: () => number; tied: boolean; label: string;
  attach: (node: HTMLButtonElement | null) => void; grabbing: boolean; onEnter: () => void;
  onDown: (event: ReactPointerEvent<HTMLButtonElement>) => void; onMove: (event: ReactPointerEvent) => void; onUp: () => void; onCancel: () => void; onPress: (trusted: boolean) => void;
}) {
  const end = useEnd(branch, rope, rowY, topOf);
  const moved = useRef(false);
  const x = useTransform(() => { const e = end(); return lerp(e.x, (MAIN_X + branch.x) / 2, e.t) - 20; });
  const y = useTransform(() => { const e = end(); return lerp(e.y, topOf() + 34, e.t) - 22; });
  return (
    <motion.button type="button" ref={attach} aria-label={label} aria-pressed={tied}
      className={`dl-focus-ring absolute top-0 left-0 h-11 w-10 touch-none rounded-full ${grabbing ? "cursor-grabbing" : "cursor-grab"}`} style={{ x, y }}
      onPointerEnter={onEnter}
      onPointerDown={event => { moved.current = false; onDown(event); }}
      onPointerMove={event => { onMove(event); moved.current ||= grabbing; }}
      onPointerUp={onUp} onPointerCancel={onCancel}
      onClick={event => { if (!moved.current) onPress(event.isTrusted); moved.current = false; }} />
  );
}
