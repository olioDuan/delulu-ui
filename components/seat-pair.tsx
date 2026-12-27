"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, bezier,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SeatPairValue = { row: string; seats: [number, number]; price: number };

export interface SeatPairProps {
  /** Sold seats as row letter and seat number, such as `"D9"`. Seats are numbered 1 to 12, left to right. */
  sold?: readonly string[];
  /** Price of one seat. The readout and the pay button show the pair's price. */
  price?: number;
  format?: (amount: number) => string;
  /** Left seat of the pair shown before anyone points, such as `"D7"`. */
  defaultPair?: string;
  defaultChosen?: boolean;
  onChoose?: (pair: SeatPairValue | null) => void;
  onPay?: (pair: SeatPairValue) => void;
  className?: string;
}

const W = 360;
const H = 185;
const CX = 180;
const CY = -422.8;
const ROWS = 6;
const SIDE = 6;
const COLS = SIDE * 2;
const SEAT = 17;
const PICK = 1.18;
const LETTERS = "ABCDEFGHIJ";
const SCREEN = "M70 14C143.333 -0.667 216.667 -0.667 290 14";
const CONE_TOP = "M70 18C143.333 3.333 216.667 3.333 290 18";
const HYSTERESIS = 3;

type Seat = { x: number; y: number; angle: number };

function seatAt(row: number, col: number): Seat {
  const radius = 464.6 + 27 * row;
  const right = col >= SIDE;
  const fromAisle = right ? col - SIDE : SIDE - 1 - col;
  const t = (18.6 + 0.3 * row + 26 * fromAisle) / radius;
  const side = right ? 1 : -1;
  return { x: CX + side * radius * Math.sin(t), y: CY + radius * Math.cos(t), angle: (-side * t * 180) / Math.PI };
}

export const SEATS: Seat[][] = Array.from({ length: ROWS }, (_, row) =>
  Array.from({ length: COLS }, (_, col) => seatAt(row, col)));

type Pair = { row: number; col: number };
const samePair = (a: Pair | null, b: Pair | null) => a?.row === b?.row && a?.col === b?.col;
const spansAisle = (col: number) => col === SIDE - 1 || col < 0 || col >= COLS - 1;

function midpoint({ row, col }: Pair) {
  const a = SEATS[row][col];
  const b = SEATS[row][col + 1];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function parseSeat(id: string) {
  const row = LETTERS.indexOf(id.trim().charAt(0).toUpperCase());
  const col = Number(id.trim().slice(1)) - 1;
  return row >= 0 && row < ROWS && col >= 0 && col < COLS ? { row, col } : null;
}

const defaultFormat = (amount: number) => `$${amount}`;

const SOLD = ["A3", "A4", "B6", "B7", "B10", "C2", "C5", "C6", "D4", "D9", "D10", "E3", "E4", "E8", "F6", "F7", "F11"];

type Tween = { from: number[]; to: number[]; t0: number; dur: number; ease: (t: number) => number };
type Channel = "pose" | "reach" | "cone" | "alpha" | "scale";

const clock = () => performance.now();

const enterEase = bezier(EASE_ENTER);
const exitEase = bezier(EASE_EXIT);
const travelEase = bezier(EASE_TRAVEL);
const inEase = bezier([0.4, 0, 0.7, 0.2]);

function sample(tween: Tween, now: number) {
  const p = tween.dur <= 0 ? 1 : Math.min(1, Math.max(0, (now - tween.t0) / tween.dur));
  const e = tween.ease(p);
  return tween.from.map((from, i) => from + (tween.to[i] - from) * e);
}

function poseOf(pair: Pair) {
  const a = SEATS[pair.row][pair.col];
  const b = SEATS[pair.row][pair.col + 1];
  return [a.x, a.y, a.angle, b.x, b.y, b.angle];
}

function conePath([x1, y1, , x2, y2]: number[], reach: number) {
  const lx = 70 + (x1 - 9 - 70) * reach;
  const ly = 18 + (y1 - 18) * reach;
  const rx = 290 + (x2 + 9 - 290) * reach;
  const ry = 18 + (y2 - 18) * reach;
  const r = (n: number) => Math.round(n * 100) / 100;
  return `${CONE_TOP}L${r(rx)} ${r(ry)}L${r(lx)} ${r(ly)}Z`;
}

function Roll({ text, dir, reduced }: { text: string; dir: number; reduced: boolean }) {
  const chars = Array.from(text);
  const offset = reduced ? "0%" : "60%";
  return chars.map((char, index) => {
    const slot = chars.length - index;
    if (!/[\dA-Z]/.test(char)) return <span key={"s" + slot}>{char}</span>;
    return (
      <span key={"d" + slot} className="inline-grid overflow-hidden align-top">
        <AnimatePresence initial={false} custom={dir}>
          <motion.span key={char} className="col-start-1 row-start-1" custom={dir}
            variants={{
              from: (d: number) => ({ y: d >= 0 ? offset : "-" + offset, opacity: 0 }),
              to: { y: "0%", opacity: 1 },
              away: (d: number) => ({ y: d >= 0 ? "-" + offset : offset, opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }),
            }}
            initial="from" animate="to" exit="away"
            transition={{ duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER }}>
            {char}
          </motion.span>
        </AnimatePresence>
      </span>
    );
  });
}

export function SeatPair({
  sold = SOLD, price = 18, format = defaultFormat, defaultPair, defaultChosen = false,
  onChoose, onPay, className,
}: SeatPairProps) {
  const reduced = useReducedMotion();
  const taken = useMemo(() => {
    const grid = SEATS.map(row => row.map(() => false));
    for (const id of sold) {
      const seat = parseSeat(id);
      if (seat) grid[seat.row][seat.col] = true;
    }
    return grid;
  }, [sold]);
  const free = (pair: Pair) => !spansAisle(pair.col) && !taken[pair.row][pair.col] && !taken[pair.row][pair.col + 1];
  const pairs = useMemo(() => {
    const list: Pair[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS - 1; col++) {
        if (!spansAisle(col) && !taken[row][col] && !taken[row][col + 1]) list.push({ row, col });
      }
    }
    return list;
  }, [taken]);

  const [pair, setPair] = useState<Pair | null>(() => {
    const seat = defaultPair ? parseSeat(defaultPair) : null;
    return seat && free(seat) ? seat : null;
  });
  const [chosen, setChosen] = useState(() => defaultChosen && pair !== null);
  const [dir, setDir] = useState(1);
  const [shown, setShown] = useState<Pair | null>(pair);

  const root = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const picks = useRef<(SVGGElement | null)[]>([]);
  const cone = useRef<SVGPathElement>(null);
  const rows = useRef<SVGGElement>(null);
  const skipClick = useRef(false);
  const hovering = useRef(false);

  const [initial] = useState<Record<Channel, Tween>>(() => {
    const still = (v: number[]): Tween => ({ from: v, to: v, t0: 0, dur: 0, ease: t => t });
    const on = pair !== null;
    return {
      pose: still(poseOf(pair ?? { row: 3, col: 6 })),
      reach: still([on && !chosen ? 1 : 0]),
      cone: still([on && !chosen ? 1 : 0]),
      alpha: still([on ? 1 : 0]),
      scale: still([on ? PICK : 1]),
    };
  });
  const anim = useRef(initial);
  const frame = useRef(0);

  function paint(now: number) {
    const a = anim.current;
    const pose = sample(a.pose, now);
    const [alpha] = sample(a.alpha, now);
    const [scale] = sample(a.scale, now);
    picks.current.forEach((pick, i) => {
      if (!pick) return;
      const [x, y, angle] = pose.slice(i * 3, i * 3 + 3);
      pick.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(2)}) scale(${scale.toFixed(3)})`);
      pick.style.opacity = String(alpha);
    });
    if (cone.current) {
      cone.current.setAttribute("d", conePath(pose, sample(a.reach, now)[0]));
      cone.current.style.opacity = String(sample(a.cone, now)[0]);
    }
    const busy = (Object.values(a) as Tween[]).some(t => now < t.t0 + t.dur);
    frame.current = busy ? requestAnimationFrame(tick) : 0;
  }

  function tick() {
    paint(clock());
  }

  function tween(channel: Channel, to: number[], dur: number, ease: (t: number) => number, from?: number[]) {
    const now = performance.now();
    const a = anim.current;
    a[channel] = { from: from ?? sample(a[channel], now), to, t0: now, dur: dur * 1000, ease };
    if (!frame.current) frame.current = requestAnimationFrame(tick);
  }

  useLayoutEffect(() => {
    paint(performance.now());
    return () => cancelAnimationFrame(frame.current);
  }, []);

  useLayoutEffect(() => {
    const group = rows.current;
    if (!group || typeof IntersectionObserver === "undefined" || typeof matchMedia === "undefined") return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const layers = [...group.querySelectorAll<SVGGElement>("[data-layer]")];
    for (const layer of layers) layer.style.opacity = "0";
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      layers.forEach((layer, i) => {
        layer.style.opacity = "";
        layer.animate(
          still ? { opacity: [0, 1] } : { opacity: [0, 1], transform: ["translateY(5px)", "translateY(0)"] },
          { duration: T_ENTER * 1000 + 120, delay: i * 70, easing: `cubic-bezier(${EASE_ENTER.join(",")})`, fill: "backwards" },
        );
      });
    }, { threshold: 0.35 });
    observer.observe(group.ownerSVGElement ?? group);
    return () => {
      observer.disconnect();
      for (const layer of layers) layer.style.opacity = "";
    };
  }, []);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const value = (p: Pair): SeatPairValue => ({ row: LETTERS[p.row], seats: [p.col + 1, p.col + 2], price: price * 2 });

  function point(next: Pair | null) {
    if (samePair(next, pair) && !chosen) return;
    const a = anim.current;
    const now = performance.now();
    if (next) {
      const visible = sample(a.alpha, now)[0] > 0.05;
      if (reduced) {
        tween("pose", poseOf(next), 0, enterEase);
        if (!samePair(next, pair) || !visible) tween("alpha", [1], T_EXIT, enterEase, [visible ? 0.3 : 0]);
        tween("scale", [PICK], 0, enterEase);
        tween("reach", [1], 0, enterEase);
        tween("cone", [1], T_ENTER, enterEase);
      } else {
        tween("pose", poseOf(next), visible ? T_TRAVEL : 0, travelEase);
        tween("alpha", [1], T_ENTER, enterEase);
        tween("scale", [PICK], T_ENTER, enterEase);
        tween("reach", [1], T_TRAVEL, enterEase);
        tween("cone", [1], T_ENTER, enterEase);
      }
      if (pair && !samePair(next, pair)) setDir(next.row * COLS + next.col >= pair.row * COLS + pair.col ? 1 : -1);
      setShown(next);
    } else {
      tween("alpha", [0], T_EXIT, exitEase);
      tween("scale", [reduced ? PICK : 1], reduced ? 0 : T_EXIT, exitEase);
      tween("reach", [0], reduced ? 0 : T_EXIT, exitEase);
      tween("cone", [0], T_EXIT, exitEase);
    }
    if (chosen) {
      setChosen(false);
      onChoose?.(null);
    }
    setPair(next);
  }

  function choose() {
    if (!pair || chosen) return;
    setChosen(true);
    onChoose?.(value(pair));
    tween("reach", [0], reduced ? 0 : T_TRAVEL, travelEase);
    tween("cone", [0], reduced ? T_EXIT : T_TRAVEL, reduced ? exitEase : inEase);
    if (reduced) return;
    picks.current.forEach((pick, i) => {
      pick?.firstElementChild?.animate?.(
        [{ transform: "scale(1)" }, { transform: "scale(1.12, 0.8)", offset: 0.32 }, { transform: "scale(1)" }],
        { duration: T_MICRO * 1000, delay: i * 40, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)" },
      );
    });
  }

  function nearest(clientX: number, clientY: number): Pair | null {
    const box = svg.current?.getBoundingClientRect();
    const x = box && box.width ? ((clientX - box.left) / box.width) * W : clientX;
    const y = box && box.height ? ((clientY - box.top) / box.height) * H : clientY;
    let best: Pair | null = null;
    let bestD = Infinity;
    for (const p of pairs) {
      const m = midpoint(p);
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (pair && best && !samePair(pair, best) && free(pair)) {
      const m = midpoint(pair);
      if (Math.hypot(m.x - x, m.y - y) - bestD < HYSTERESIS) return pair;
    }
    return best;
  }

  function centered() {
    let best: Pair | null = null;
    let bestD = Infinity;
    for (const p of pairs) {
      const m = midpoint(p);
      const d = Math.hypot(m.x - (CX + 12), m.y - H * 0.62);
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  }

  function step(key: string): Pair | null {
    if (!pair) return centered();
    const { row, col } = pair;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const d = key === "ArrowLeft" ? -1 : 1;
      for (let c = col + d; c >= 0 && c < COLS - 1; c += d) {
        if (free({ row, col: c })) return { row, col: c };
      }
      return pair;
    }
    const d = key === "ArrowUp" ? -1 : 1;
    const here = midpoint(pair);
    for (let r = row + d; r >= 0 && r < ROWS; r += d) {
      const options = pairs.filter(p => p.row === r);
      if (!options.length) continue;
      return options.reduce((a, b) => (Math.abs(midpoint(b).x - here.x) < Math.abs(midpoint(a).x - here.x) ? b : a));
    }
    return pair;
  }

  function reset() {
    skipClick.current = false;
    point(null);
  }

  const readout = shown ? value(shown) : null;
  const total = readout ? format(readout.price) : "";
  const label = pair ? `Row ${LETTERS[pair.row]}, seats ${pair.col + 1} and ${pair.col + 2}, ${format(price * 2)}` : "Seats";
  const anchor = pair ? midpoint(pair) : null;
  const fade = (show: boolean) => ({ duration: show ? T_ENTER : T_EXIT, ease: show ? EASE_ENTER : EASE_EXIT });
  const seatStyle: CSSProperties = { transformBox: "fill-box", transformOrigin: "center" };

  return (
    <div ref={root} role="group" aria-label="Pick two seats" data-seat-pair="" onReset={reset}
      className={"relative h-[244px] w-[360px] select-none font-sans text-dl-ink-primary " + (className ?? "")}
      onKeyDown={event => {
        if (event.key === "Escape" && pair) {
          event.stopPropagation();
          if (root.current?.contains(document.activeElement)) map.current?.focus({ preventScroll: true });
          reset();
        }
      }}
      onBlur={event => {
        if (!chosen && !hovering.current && !event.currentTarget.contains(event.relatedTarget)) point(null);
      }}>
      <button ref={map} type="button" aria-label={label} aria-pressed={chosen}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Enter Escape"
        className="dl-focus-ring absolute top-0 left-0 block h-[185px] w-[360px] cursor-pointer rounded-[16px]"
        style={{ touchAction: "manipulation" }}
        onPointerMove={event => {
          if (event.pointerType === "touch" || chosen) return;
          hovering.current = true;
          point(nearest(event.clientX, event.clientY));
        }}
        onPointerLeave={event => {
          if (event.pointerType === "touch") return;
          hovering.current = false;
          let keep = false;
          try { keep = event.currentTarget.matches(":focus-visible"); } catch { keep = false; }
          if (!chosen && !keep) point(null);
        }}
        onPointerDown={event => {
          if (event.pointerType !== "touch" || chosen) return;
          const next = nearest(event.clientX, event.clientY);
          if (next && !samePair(next, pair)) {
            skipClick.current = true;
            point(next);
          }
        }}
        onClick={event => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          const fromPointer = event.detail > 0 && (event.clientX !== 0 || event.clientY !== 0);
          if (chosen) {
            point(fromPointer ? nearest(event.clientX, event.clientY) : pair);
          } else if (pair) {
            choose();
          } else if (fromPointer) {
            point(nearest(event.clientX, event.clientY));
          }
        }}
        onKeyDown={event => {
          if (!event.key.startsWith("Arrow")) return;
          event.preventDefault();
          point(step(event.key));
        }}>
        <svg ref={svg} aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none" className="block overflow-visible">
          <path ref={cone} d={conePath(initial.pose.to, 0)} fill="currentColor" fillOpacity="0.07" style={{ opacity: 0 }} />
          <g ref={rows}>
            <g data-layer="">
              <path d={SCREEN} stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
            </g>
            {SEATS.map((row, r) => (
              <g key={r} data-layer="">
                {row.map((seat, c) => (
                  <rect key={c} x={-SEAT / 2} y={-SEAT / 2} width={SEAT} height={SEAT} rx="6"
                    transform={`translate(${seat.x.toFixed(2)} ${seat.y.toFixed(2)}) rotate(${seat.angle.toFixed(2)})`}
                    data-seat={`${LETTERS[r]}${c + 1}`} data-sold={taken[r][c] || undefined}
                    className={taken[r][c] ? "fill-[var(--dl-border-strong)]" : "fill-[var(--dl-bg-canvas)] stroke-[var(--dl-border-strong)]"}
                    strokeWidth={taken[r][c] ? undefined : 1.5} />
                ))}
              </g>
            ))}
          </g>
          {[0, 1].map(i => (
            <g key={i} ref={node => { picks.current[i] = node; }} data-pick="" style={{ opacity: 0 }}>
              <rect x={-SEAT / 2} y={-SEAT / 2} width={SEAT} height={SEAT} rx="6" fill="currentColor" style={seatStyle} />
            </g>
          ))}
        </svg>
        {anchor && (
          false
        )}
      </button>

      <div className="absolute top-[204px] left-0 flex h-10 w-[360px] items-center justify-between">
        <motion.div aria-hidden="true" initial={false} animate={{ opacity: +(pair !== null) }} transition={fade(pair !== null)}
          className="flex flex-col whitespace-nowrap tabular-nums">
          <motion.p initial={false} animate={{ y: chosen && !reduced ? 9 : 0 }}
            transition={{ duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL }}
            className="text-base leading-[21px] font-semibold">
            {readout && (
              <>
                Row <Roll text={readout.row} dir={dir} reduced={reduced} />, <Roll text={String(readout.seats[0])} dir={dir} reduced={reduced} /> and <Roll text={String(readout.seats[1])} dir={dir} reduced={reduced} />
              </>
            )}
          </motion.p>
          <motion.p initial={false} animate={{ opacity: +!chosen }} transition={fade(!chosen)}
            className="text-[13px] leading-[18px] text-dl-ink-muted">
            {readout && <Roll text={total} dir={dir} reduced={reduced} />}
          </motion.p>
        </motion.div>
        <button type="button" disabled={!chosen} aria-hidden={!chosen} tabIndex={chosen ? 0 : -1}
          onClick={() => { if (pair && chosen) onPay?.(value(pair)); }}
          className="dl-focus-ring relative h-[38px] cursor-pointer rounded-full transition-transform duration-dl-press ease-dl-press active:scale-[.97] disabled:pointer-events-none motion-reduce:transition-none motion-reduce:active:scale-100">
          <motion.span initial={false}
            animate={{ opacity: +chosen, x: chosen || reduced ? 0 : 14 }}
            transition={{ ...fade(chosen), delay: chosen ? T_PRESS : 0, x: { duration: reduced ? 0 : chosen ? T_TRAVEL : T_EXIT, ease: chosen ? EASE_ENTER : EASE_EXIT, delay: chosen ? T_PRESS : 0 } }}
            className="flex h-[38px] items-center rounded-full bg-dl-inverse px-4 text-[15px] font-semibold whitespace-nowrap text-dl-ink-inverse tabular-nums">
            <span>Pay {readout && <Roll text={total} dir={dir} reduced={reduced} />}</span>
          </motion.span>
        </button>
      </div>
      <span role="status" className="sr-only">
        {pair && (chosen ? `${label}, chosen` : label)}
      </span>
    </div>
  );
}
