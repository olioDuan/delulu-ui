"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { bezier, easeMicro, EASE_EXIT, EASE_TRAVEL, T_EXIT } from "@/lib/motion-tokens";
import { deep } from "@/lib/hues";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type BracketRound = 0 | 1 | 2;
type Score = readonly [number, number];

export interface BracketRunProps {
  /** In draw order: the first two meet, and the last two meet. */
  teams?: readonly [string, string, string, string];
  /** Each pair follows the order of the teams that meet. A level score goes to the first. */
  scores?: { semis: readonly [Score, Score]; final: Score };
  /** 0: no games yet. 1: semifinals played. 2: champion decided. */
  round?: BracketRound;
  defaultRound?: BracketRound;
  onRoundChange?: (round: BracketRound) => void;
}

const TEAMS = ["Oslo", "Lima", "Kyoto", "Porto"] as const;
const SCORES = { semis: [[3, 1], [2, 0]], final: [4, 2] } as const;

const END = [0, 0.9, 2.2] as const;
const WALKS = [[0.25, 0.9], [1.15, 1.8]] as const;
const POP = [1.75, 2.19] as const;

const LEAF_TOP = [0, 52, 130, 182] as const;
const SEMI_TOP = [26, 156] as const;

const W = 380;
const H = 224;
const CIRCLE = { x: 308 + 30 * 1.2, y: 76 + 6 + 30 } as const;

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const travel = bezier(EASE_TRAVEL);

export function bracketRoute(x0: number, y0: number, turn: number, y1: number, x1: number) {
  const r = 8;
  const k = r / 3;
  const s = Math.sign(y1 - y0);
  const a = turn - r;
  const b = turn + r;
  const d = `M${x0} ${y0}H${a}C${round3(turn - k)} ${y0} ${turn} ${round3(y0 + s * k)} ${turn} ${y0 + s * r}` +
    `V${y1 - s * r}C${turn} ${round3(y1 - s * k)} ${round3(turn + k)} ${y1} ${b} ${y1}H${x1}`;
  const points = [{ x: x0, y: y0 }];
  const curve = (p: readonly [number, number][]) => {
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const u = 1 - t;
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      points.push({
        x: p.reduce((sum, point, n) => sum + point[0] * w[n], 0),
        y: p.reduce((sum, point, n) => sum + point[1] * w[n], 0),
      });
    }
  };
  curve([[a, y0], [turn - k, y0], [turn, y0 + s * k], [turn, y0 + s * r]]);
  curve([[turn, y1 - s * r], [turn, y1 - s * k], [turn + k, y1], [b, y1]]);
  points.push({ x: x1, y: y1 });
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = lengths[lengths.length - 1];
  return {
    d,
    at(p: number) {
      if (p >= 1) return points[points.length - 1];
      const length = clamp(p) * total;
      let i = 1;
      while (lengths[i] < length) i++;
      const span = lengths[i] - lengths[i - 1];
      const t = span ? (length - lengths[i - 1]) / span : 0;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    },
  };
}

const LEAF_ROUTES = LEAF_TOP.map((top, i) => bracketRoute(114, top + 21, 140, SEMI_TOP[i >> 1] + 21, 158));
const SEMI_ROUTES = SEMI_TOP.map(top => bracketRoute(274, top + 21, 292, 112, 306));

function useRunClock(round: BracketRound, reduced: boolean, onPop: () => void) {
  const [time, setTime] = useState<number>(END[round]);
  const popped = useRef(onPop);
  useLayoutEffect(() => { popped.current = onPop; });
  const clock = useRef<number>(END[round]);
  const last = useRef(round);
  useEffect(() => {
    const previous = last.current;
    last.current = round;
    const target = END[round];
    const set = (value: number) => { clock.current = value; setTime(value); };
    if (reduced) { set(target); return; }
    if (round < previous) {
      const id = setTimeout(() => set(target), T_EXIT * 1000);
      return () => clearTimeout(id);
    }
    const from = Math.min(clock.current, END[previous]);
    set(from);
    if (from >= target) return;
    let frame = 0;
    let began: number | undefined;
    const tick = () => {
      const now = performance.now();
      began ??= now - 16;
      const next = Math.min(target, from + (now - began) / 1000);
      const prev = clock.current;
      set(next);
      if (prev < POP[0] && next >= POP[0] && next - prev < 0.25 && document.visibilityState !== "hidden") popped.current();
      if (next < target) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [round, reduced]);
  return time;
}

const COLORS = ["var(--dl-hue-blue)", "var(--dl-hue-orange)", "var(--dl-hue-pink)", "var(--dl-hue-green)"];
const colorOf = (team: number) => deep(COLORS[team % COLORS.length], 92);

const pill = "dl-focus-ring absolute h-[42px] w-[112px] cursor-pointer rounded-[21px] text-left text-[15px] leading-[18px]";
const surface = "absolute inset-0 rounded-[inherit] bg-dl-canvas shadow-[0_8px_22px_#00000014,inset_0_0_0_1px_#09090b0d]";
const outline = "absolute inset-0 rounded-[inherit] border-2 border-(--dl-border-strong)";
const dimming = "opacity var(--dl-motion-enter), scale var(--dl-motion-press)";
const appear = (show: boolean): CSSProperties => ({
  opacity: Number(show),
  transition: `opacity var(--dl-motion-${show ? "enter" : "exit"})`,
});

function Digits({ value, show, reduced }: { value: number; show: boolean; reduced: boolean }) {
  return (
    <span className="absolute top-3 right-4 block h-[18px] overflow-hidden font-medium tabular-nums">
      <span className="block" style={{
        transform: `translateY(${show || reduced ? 0 : 100}%)`,
        opacity: Number(show),
        transition: reduced ? "opacity var(--dl-motion-enter)" :
          `transform var(--dl-motion-${show ? "enter" : "exit"}), opacity var(--dl-motion-${show ? "enter" : "exit"})`,
      }}>{value}</span>
    </span>
  );
}

const STREAMER_COLORS = ["#E0794B", "#EFC25A", "#5F7F94", "#C98AA8", "#7F9A5B", "var(--bracket-black, #09090B)"] as const;
const DARK_BLACK = "dark:[--bracket-black:#f4f4f5]";
export const STREAMERS = 24;
const RISE = 0.18;
const FLIGHT = 1.5;
const FADE = 0.4;
const EDGE = 16;

interface Streamer {
  color: string; length: number; bend: number;
  dx: number; dy: number;
  fall: number; sway: number; swayRate: number; phase: number; spin: number; tilt: number; twist: number;
}

function seeded(seed: number) {
  let a = (seed * 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeStreamers(seed: number): Streamer[] {
  const rnd = seeded(seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rnd();
  return Array.from({ length: STREAMERS }, (_, i) => {
    const angle = (between(-158, -82) * Math.PI) / 180;
    const reach = between(34, 92);
    return {
      color: STREAMER_COLORS[i % STREAMER_COLORS.length], length: between(8, 14), bend: between(1.2, 2.4) * (rnd() < 0.5 ? -1 : 1),
      dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach,
      fall: between(24, 44), sway: between(3, 7), swayRate: between(5, 8), phase: between(0, Math.PI * 2),
      spin: between(7, 12), tilt: between(-70, 70), twist: between(-90, 90),
    };
  });
}

export function streamerAt(s: Streamer, t: number) {
  const rise = Math.min(1, t / RISE);
  const up = 1 - (1 - rise) ** 3;
  const after = Math.max(0, t - RISE);
  const tau = 0.35;
  const drop = s.fall * (after - tau * (1 - Math.exp(-after / tau)));
  const sway = s.sway * Math.sin(s.swayRate * after + s.phase) * Math.min(1, after / 0.25);
  const x = CIRCLE.x + s.dx * up + sway;
  const y = CIRCLE.y + s.dy * up + drop;
  const edge = Math.min(1, (W - x) / EDGE, y / EDGE, (H - y) / EDGE, x / EDGE);
  const opacity = Math.max(0, Math.min(1, (FLIGHT - t) / FADE) * Math.max(0, edge) * Math.min(1, t / 0.04));
  return {
    x, y, opacity,
    rotate: s.tilt + s.twist * after + 18 * Math.sin(s.swayRate * after + s.phase),
    flip: Math.cos(s.spin * after + s.phase),
  };
}

function Streamers({ seed, leaving, onDone }: { seed: number; leaving: boolean; onDone: () => void }) {
  const [list] = useState(() => makeStreamers(seed));
  const els = useRef<(HTMLSpanElement | null)[]>([]);
  const done = useRef(onDone);
  useLayoutEffect(() => { done.current = onDone; });
  useEffect(() => {
    let frame = 0;
    let began: number | undefined;
    const paint = (now: number) => {
      began ??= now;
      const t = (now - began) / 1000;
      list.forEach((s, i) => {
        const el = els.current[i];
        if (!el) return;
        const p = streamerAt(s, t);
        el.style.transform = `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) rotate(${p.rotate.toFixed(1)}deg) scaleY(${p.flip.toFixed(3)})`;
        el.style.opacity = p.opacity.toFixed(3);
      });
      if (t < FLIGHT) frame = requestAnimationFrame(paint);
      else done.current();
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [list]);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => done.current(), T_EXIT * 1000);
    return () => clearTimeout(id);
  }, [leaving]);
  return (
    <div aria-hidden data-streamers="" className="pointer-events-none absolute inset-0 overflow-hidden" style={{
      opacity: leaving ? 0 : 1, transition: `opacity ${T_EXIT}s cubic-bezier(${EASE_EXIT.join(",")})`,
    }}>
      {list.map((s, i) => (
        <span key={i} ref={el => { els.current[i] = el; }} data-streamer=""
          className="absolute top-0 left-0 block" style={{ opacity: 0, transform: `translate(${CIRCLE.x}px, ${CIRCLE.y}px)` }}>
          <svg width="16" height="8" viewBox="-8 -4 16 8" className="absolute -top-1 -left-2 overflow-visible" fill="none">
            <path d={`M${round3(-s.length / 2)} 0Q0 ${round3(s.bend)} ${round3(s.length / 2)} 0`} stroke={s.color}
              strokeWidth="3" strokeLinecap="round" />
          </svg>
        </span>
      ))}
    </div>
  );
}

export function BracketRun({
  teams = TEAMS, scores = SCORES, round: controlled, defaultRound = 0, onRoundChange,
}: BracketRunProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState<BracketRound>(defaultRound);
  const round = controlled ?? inner;
  const [burst, setBurst] = useState(0);
  const [flying, setFlying] = useState(false);
  const time = useRunClock(round, reduced, () => {
    if (reduced) return;
    setBurst(n => n + 1);
    setFlying(true);
  });
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const pointer = useRef("");

  const semiWinners = scores.semis.map(([a, b], m) => m * 2 + (a >= b ? 0 : 1));
  const [a, b] = scores.final;
  const finalist = a >= b ? 0 : 1;
  const champion = semiWinners[finalist];
  const lit = hovered ?? focused ?? pinned;

  const scored = [round >= 1 && time > 0, round >= 2 && time > END[1]] as const;
  const walk = WALKS.map(([from, to]) => travel(clamp((time - from) / (to - from))));
  const land = walk.map(p => clamp((p - 0.6) / 0.4));
  const pop = 1 + 0.2 * easeMicro(clamp((time - POP[0]) / (POP[1] - POP[0])));

  const dim = (team: number | null, lost: boolean) => (lit === null ? !lost : team === lit) ? 1 : 0.4;

  function act(team: number | null, event: MouseEvent) {
    if (round === 2 && !event.currentTarget.hasAttribute("data-champion")) {
      if (event.detail > 0 && pointer.current === "touch") setPinned(current => current === team ? null : team);
      return;
    }
    setHovered(null);
    setPinned(null);
    const next = (value: BracketRound) => ((value + 1) % 3) as BracketRound;
    if (controlled === undefined) setInner(next);
    onRoundChange?.(next(round));
  }

  const point = (team: number | null) => ({
    onPointerEnter: (event: PointerEvent) => { if (event.pointerType !== "touch") setHovered(team); },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== "touch") setHovered(current => current === team ? null : current);
    },
    onFocus: (event: { currentTarget: HTMLElement }) => {
      let visible = true;
      try { visible = event.currentTarget.matches(":focus-visible"); } catch {}
      if (visible) setFocused(team);
    },
    onBlur: () => setFocused(null),
  });

  const roads = [
    ...LEAF_ROUTES.map((route, team) => {
      const walked = semiWinners[team >> 1] === team;
      const on = walked && scored[0] && walk[0] > 0 && (lit === null ? !scored[1] || team === champion : lit === team);
      return { id: `leaf-${team}`, route, p: walked ? walk[0] : 0, on, ghost: lit === null || lit === team };
    }),
    ...SEMI_ROUTES.map((route, m) => {
      const walked = finalist === m;
      const on = walked && scored[1] && walk[1] > 0 && (lit === null || lit === champion);
      return { id: `semi-${m}`, route, p: walked ? walk[1] : 0, on, ghost: lit === null || (lit >> 1 === m && semiWinners[m] === lit) };
    }),
  ];

  const winner = teams[champion];
  const announcement = round === 0 ? "" : round === 1
    ? semiWinners.map((team, m) => {
      const [high, low] = [...scores.semis[m]].sort((x, y) => y - x);
      return `${teams[team]} beats ${teams[team ^ 1]} ${high} to ${low}.`;
    }).join(" ")
    : `${winner} beats ${teams[semiWinners[1 - finalist]]} ${Math.max(a, b)} to ${Math.min(a, b)}.`;

  return (
    <div role="group" aria-label="Knockout bracket" data-round={round}
      className={`relative h-[224px] w-[380px] select-none font-sans font-semibold text-dl-ink-primary ${DARK_BLACK}`}
      onPointerDownCapture={event => { pointer.current = event.pointerType || (event.nativeEvent as globalThis.PointerEvent).pointerType; }}
      onPointerEnter={event => { if (event.nativeEvent.isTrusted && event.pointerType !== "touch") setHovered(null); }}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        setFocused(null);
        setPinned(null);
      }}>
      {flying && <Streamers key={burst} seed={burst} leaving={round !== 2} onDone={() => setFlying(false)} />}
      <svg aria-hidden width="320" height="224" viewBox="0 0 320 224" fill="none" strokeLinecap="round" strokeLinejoin="round"
        className="pointer-events-none absolute top-0 left-0 overflow-visible">
        {roads.map(({ id, route, ghost }) => (
          <path key={id} d={route.d} stroke="var(--dl-border-strong)" strokeWidth="2"
            style={{ opacity: ghost ? 1 : 0.4, transition: "opacity var(--dl-motion-enter)" }} />
        ))}
        {roads.map(({ id, route, p, on }) => (
          <path key={id} data-run={id} d={route.d} strokeWidth="3" pathLength={1} strokeDasharray="1 2"
            style={{ stroke: colorOf(id.startsWith("semi") ? semiWinners[Number(id.slice(5))] : Number(id.slice(5))), strokeDashoffset: 1 - p, ...(on && p < 1 ? { opacity: 1, transition: "none" } : appear(on)) }} />
        ))}
      </svg>

      {teams.map((name, team) => {
        const match = team >> 1;
        const won = semiWinners[match] === team;
        const score = scores.semis[match][team % 2];
        const dark = won && scored[0];
        const inked = dark && (lit === null ? !scored[1] : lit === team && !scored[1]);
        return (
          <button key={team} type="button" aria-label={scored[0] ? `${name}, ${score}` : name}
            {...point(team)} onClick={event => act(team, event)} className={`${pill} left-0 motion-safe:active:scale-[.97]`}
            style={{ top: LEAF_TOP[team], opacity: dim(team, scored[1] ? team !== champion : scored[0] && !won), transition: dimming }}>
            <span className={surface} />
            <span className="absolute top-3 left-4">{name}</span>
            <span className="text-dl-ink-faint"><Digits value={score} show={scored[0]} reduced={reduced} /></span>
            <span aria-hidden className="absolute inset-0 rounded-[inherit] text-white"
              style={{
                background: colorOf(team),
                clipPath: `inset(0 ${dark || reduced ? 0 : 100}% 0 0 round 21px)`,
                opacity: Number(inked),
                transition: reduced ? "opacity var(--dl-motion-enter)" : dark
                  ? "clip-path var(--dl-motion-travel), opacity var(--dl-motion-enter)"
                  : "opacity var(--dl-motion-exit), clip-path 0s linear var(--dl-motion-exit-duration)",
              }}>
              <span className="absolute top-3 left-4">{name}</span>
              <Digits value={score} show={scored[0]} reduced={reduced} />
            </span>
          </button>
        );
      })}

      {semiWinners.map((team, m) => {
        const tip = LEAF_ROUTES[team].at(walk[0]);
        const landed = round >= 1 ? land[0] : 0;
        const moving = round >= 1 ? clamp(walk[0] * 4) : 0;
        const known = round >= 1 ? team : null;
        return (
          <button key={m} type="button" tabIndex={-1}
            aria-label={scored[1] ? `${teams[team]}, ${scores.final[m]}` : known === null ? "Semifinal slot" : teams[team]}
            {...point(known)} onClick={event => act(known, event)} className={`${pill} left-[160px]`}
            style={{ top: SEMI_TOP[m], opacity: dim(known, scored[1] && team !== champion), transition: dimming }}>
            <span className={outline} style={{ opacity: 1 - landed, transition: round >= 1 && !reduced ? "none" : "opacity var(--dl-motion-exit)" }} />
            <span className={surface} style={{ opacity: landed, transition: round >= 1 && !reduced ? "none" : "opacity var(--dl-motion-exit)" }} />
            <span data-traveller className="pointer-events-none absolute top-3 left-4 whitespace-nowrap" style={{
              transform: `translate(${tip.x + 18 - 176}px, ${tip.y - (SEMI_TOP[m] + 21)}px)`,
              opacity: moving,
              transition: round >= 1 && !reduced ? "none" : "opacity var(--dl-motion-exit)",
            }}>{teams[team]}</span>
            <span className="text-dl-ink-faint"><Digits value={scores.final[m]} show={scored[1]} reduced={reduced} /></span>
          </button>
        );
      })}

      {(() => {
        const tip = SEMI_ROUTES[finalist].at(walk[1]);
        const on = round >= 2;
        const fill = on ? land[1] : 0;
        const moving = on ? clamp(walk[1] * 4) : 0;
        const follow: CSSProperties["transition"] = on && !reduced ? "none" : "opacity var(--dl-motion-exit)";
        const grown = on ? pop : 1;
        return (
          <button type="button" data-champion
            aria-label={on ? `${winner} wins, replay` : round === 1 ? "Play final" : "Play first round"}
            {...point(on ? champion : null)} onClick={event => act(on ? champion : null, event)}
            className="dl-focus-ring absolute top-[76px] left-[308px] size-[72px] cursor-pointer rounded-full text-[17px] leading-[21px]"
            style={{ opacity: dim(on ? champion : null, false), transition: dimming }}>
            <span className="absolute top-1.5 left-0 size-[60px] origin-left"
              style={{ transform: `scale(${grown})`, transition: on ? "none" : "transform var(--dl-motion-exit)" }}>
              <span className={`${outline} rounded-full`} style={{ opacity: 1 - fill, transition: follow }} />
              <span className="absolute inset-0 rounded-full bg-dl-inverse" style={{ opacity: fill, transition: follow }} />
            </span>
            <span data-traveller className="pointer-events-none absolute inset-0 grid place-items-center whitespace-nowrap"
              style={{
                transform: `translate(${tip.x + 38 - 344}px, ${tip.y - 112}px) scale(${15 / 17 + (2 / 17) * fill})`,
                opacity: moving,
                transition: follow,
              }}>
              <span className="col-start-1 row-start-1" style={{ opacity: 1 - fill }}>{winner}</span>
              <span aria-hidden className="col-start-1 row-start-1 text-dl-ink-inverse" style={{ opacity: fill }}>{winner}</span>
            </span>
          </button>
        );
      })()}
      <span role="status" className="sr-only">{announcement}</span>
    </div>
  );
}
