"use client";

import {
  animate, AnimatePresence, motion, useMotionTemplate, useMotionValue, useTransform,
} from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { EASE_ENTER, EASE_EXIT, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface StrataLayer {
  id: string;
  label: string;
  /** Raw token count. The component shows thousands: 48000 reads "48k". */
  tokens: number;
}

export interface ContextStrataProps {
  /** Top to bottom, as the legend reads. Each layer's thickness is its share of `capacity`. */
  layers: readonly StrataLayer[];
  /** The whole window, in tokens. The space above the layers is what remains. */
  capacity: number;
  /**
   * A layer was pressed (click, Enter or Space), or `null` for the open space above the layers.
   * Growing a layer drops the new content in from above; shrinking one squashes it down.
   */
  onPress?: (id: string | null) => void;
  "aria-label"?: string;
}

const H = 220;
const SLOT_W = 96;
const SLOT_X = 10;
const PAD = 12;
const LIFT = 8;
const SQUASH_MS = Math.round(T_TRAVEL * 1600);
const MERGE_MS = Math.round(T_PRESS * 1000);
const GHOST_LINGER_MS = 1100;
const TONES = ["var(--dl-bg-inverse)", "var(--dl-ink-secondary)", "var(--dl-ink-faint)", "var(--dl-border-strong)"];
const GRAVITY = [0.5, 0, 0.9, 0.55] as const;

const fmt = (tokens: number) => Math.round(tokens / 1000) + "k";
const toneOf = (index: number, count: number) => TONES[(count - 1 - index) % TONES.length];

type Geo = { top: number; bottom: number; height: number };

function geometry(layers: readonly StrataLayer[], capacity: number) {
  const out = new Map<string, Geo>();
  let floor = H;
  for (let i = layers.length - 1; i >= 0; i--) {
    const slot = (Math.max(0, layers[i].tokens) / capacity) * H;
    const top = floor - slot;
    const visible = slot >= 2;
    out.set(layers[i].id, {
      top: visible ? top + 1 : floor - slot / 2,
      bottom: visible ? floor - 1 : floor - slot / 2,
      height: visible ? slot - 2 : 0,
    });
    floor = top;
  }
  return { geo: out, stackTop: floor };
}

type Step =
  | { type: "set"; to: readonly StrataLayer[] }
  | { type: "squash"; to: readonly StrataLayer[] }
  | { type: "drop"; id: string; to: readonly StrataLayer[] };

const stepKey = (layers: readonly StrataLayer[]) => layers.map(l => l.id + ":" + l.label + ":" + l.tokens).join("|");

function plan(prev: readonly StrataLayer[], next: readonly StrataLayer[]): Step[] {
  const same = prev.length === next.length && prev.every((l, i) => l.id === next[i].id);
  if (!same) return [{ type: "set", to: next }];
  const steps: Step[] = [];
  let current = prev.map((l, i) => ({ ...l, label: next[i].label }));
  const shrunk = current.map((l, i) => ({ ...l, tokens: Math.min(l.tokens, next[i].tokens) }));
  if (shrunk.some((l, i) => l.tokens !== current[i].tokens)) {
    current = shrunk;
    steps.push({ type: "squash", to: current });
  }
  next.forEach((target, i) => {
    if (target.tokens <= current[i].tokens) return;
    current = current.map((l, j) => (j === i ? { ...l, tokens: target.tokens } : l));
    steps.push({ type: "drop", id: target.id, to: current });
  });
  if (!steps.length) steps.push({ type: "set", to: next });
  return steps;
}

function Odometer({ value, reduced }: { value: number; reduced: boolean }) {
  const [last, setLast] = useState(value);
  const [dir, setDir] = useState(1);
  if (value !== last) {
    setLast(value);
    setDir(value > last ? 1 : -1);
  }
  const text = fmt(value);
  const digits = text.replace(/\D/g, "").length;
  let seen = 0;
  const cells = Array.from(text).map(char => {
    const isDigit = /\d/.test(char);
    const key = isDigit ? "d" + (digits - seen++) + ":" + char : "s:" + char;
    return { char, key };
  });
  const shift = reduced ? "0%" : "70%";
  return (
    <span className="relative inline-flex align-top [overflow:visible_clip]" aria-hidden>
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        {cells.map(({ char, key }) => (
          <motion.span key={key} custom={dir} layout={reduced ? false : "position"} className="inline-block"
            variants={{
              enter: (d: number) => ({ y: d > 0 ? shift : "-" + shift, opacity: 0 }),
              center: { y: "0%", opacity: 1, transition: { duration: reduced ? T_EXIT : T_ENTER, ease: EASE_ENTER } },
              exit: (d: number) => ({
                y: d > 0 ? "-" + shift : shift, opacity: 0,
                transition: { duration: T_PRESS, ease: EASE_EXIT },
              }),
            }}
            initial="enter" animate="center" exit="exit">
            {char}
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}

const radiusFor = (height: number, lifted: boolean) => Math.min(lifted ? 8 : 5, height * 0.705);

type Kind = "squash" | "merge" | "instant";

function useGeometryMotion(geo: Geo, lifted: boolean, kind: Kind, reduced: boolean) {
  const top = useMotionValue(geo.top);
  const bottom = useMotionValue(H - geo.bottom);
  const side = useMotionValue(lifted ? PAD - LIFT : PAD);
  const radius = useMotionValue(radiusFor(geo.height, lifted));
  const ringTop = useTransform(top, v => v - 2);
  const ringBottom = useTransform(bottom, v => v - 2);
  const ringSide = useTransform(side, v => v - 2);
  const ringRadius = useTransform(radius, v => v + 2);
  const clip = useMotionTemplate`inset(${top}px ${side}px ${bottom}px ${side}px round ${radius}px)`;
  const ringClip = useMotionTemplate`inset(${ringTop}px ${ringSide}px ${ringBottom}px ${ringSide}px round ${ringRadius}px)`;

  useEffect(() => {
    const move = reduced || kind === "instant" ? { duration: 0 }
      : kind === "squash" ? { duration: SQUASH_MS / 1000, ease: EASE_TRAVEL }
      : { duration: T_PRESS, ease: EASE_PRESS };
    const runs = [animate(top, geo.top, move), animate(bottom, H - geo.bottom, move)];
    return () => runs.forEach(run => run.stop());
  }, [geo.top, geo.bottom, kind, reduced, top, bottom]);

  useEffect(() => {
    const move = reduced ? { duration: 0 } : { duration: T_ENTER, ease: EASE_ENTER };
    const runs = [
      animate(side, lifted ? PAD - LIFT : PAD, move),
      animate(radius, radiusFor(geo.height, lifted), move),
    ];
    return () => runs.forEach(run => run.stop());
  }, [lifted, geo.height, reduced, side, radius]);

  return { clip, ringClip };
}

interface LayerProps {
  id: string;
  label: string;
  value: string;
  geo: Geo;
  tone: string;
  lifted: boolean;
  dimmed: boolean;
  ring: boolean;
  kind: Kind;
  reduced: boolean;
  tabStop: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onFocusLayer: (visible: boolean) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onPress: () => void;
  register: (node: HTMLButtonElement | null) => void;
}

function Layer({ register, ...p }: LayerProps) {
  const { clip, ringClip } = useGeometryMotion(p.geo, p.lifted, p.kind, p.reduced);
  const fade = { duration: p.dimmed ? T_ENTER : T_EXIT, ease: EASE_ENTER };
  const box = "absolute inset-y-0 -left-3 w-[120px]";
  return (
    <motion.div className="pointer-events-none absolute inset-0" initial={false} animate={{ opacity: p.dimmed ? 0.35 : 1 }}
      transition={p.reduced ? { duration: T_EXIT } : fade}>
      <motion.div aria-hidden className={box} initial={false} animate={{ opacity: p.ring ? 1 : 0 }}
        transition={{ duration: T_PRESS }}
        style={{ clipPath: ringClip, background: "var(--dl-ink-primary)" }} />
      <motion.div aria-hidden className={box} initial={false} animate={{ opacity: p.lifted ? 1 : 0 }}
        transition={{ duration: p.lifted ? T_ENTER : T_EXIT }}
        style={{ filter: "drop-shadow(0 8px 18px rgba(0,0,0,0.21))" }}>
        <motion.div className="absolute inset-0" style={{ clipPath: clip, background: p.tone }} />
      </motion.div>
      <motion.div aria-hidden className={box} style={{ clipPath: clip, background: p.tone }} />
      <motion.button type="button" ref={register} data-layer={p.id} data-lifted={p.lifted || undefined}
        aria-label={p.label + ", " + p.value} tabIndex={p.tabStop ? 0 : -1}
        className={box + " pointer-events-auto cursor-pointer appearance-none border-0 bg-transparent p-0 outline-none"}
        style={{ clipPath: clip }}
        onPointerEnter={p.onEnter} onPointerLeave={p.onLeave}
        onFocus={event => {
          let visible = true;
          try { visible = event.currentTarget.matches(":focus-visible"); } catch { }
          p.onFocusLayer(visible);
        }}
        onBlur={p.onLeave} onKeyDown={p.onKeyDown}
        onClick={event => {
          event.stopPropagation();
          p.onPress();
        }}>
      </motion.button>
    </motion.div>
  );
}

function Drop({ geo, tone, reduced, onLand }: { geo: Geo; tone: string; reduced: boolean; onLand: () => void }) {
  const from = -(geo.bottom + 28);
  const travel = Math.min(460, 300 + Math.abs(from) * 0.8) / 1000;
  const clip = `inset(${geo.top}px ${PAD}px ${H - geo.bottom}px ${PAD}px round ${radiusFor(geo.height, false)}px)`;
  return (
    <motion.div aria-hidden data-drop className="absolute inset-y-0 -left-3 w-[120px]"
      style={{ clipPath: clip, background: tone }}
      initial={{ y: reduced ? 0 : from, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: T_PRESS } }}
      transition={reduced
        ? { opacity: { duration: T_EXIT } }
        : { y: { duration: travel, ease: GRAVITY }, opacity: { duration: travel * 0.3, ease: "linear" } }}
      onAnimationComplete={onLand} />
  );
}

interface Ghost { key: number; top: number; bottom: number }

export function ContextStrata({ layers, capacity, onPress, "aria-label": label = "Context window" }: ContextStrataProps) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(layers);
  const [kind, setKind] = useState<Kind>("instant");
  const [drop, setDrop] = useState<{ key: number; id: string; geo: Geo; tone: string } | null>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [ring, setRing] = useState(false);
  const [tabStop, setTabStop] = useState<string | null>(null);
  const press = useMotionValue(1);

  const shownRef = useRef(shown);
  const capacityRef = useRef(capacity);
  const reducedRef = useRef(reduced);
  const target = useRef(layers);
  const queue = useRef<Step[]>([]);
  const running = useRef(false);
  const alive = useRef(true);
  const landing = useRef<(() => void) | null>(null);
  const timers = useRef(new Set<number>());
  const clearTimer = useRef<number | undefined>(undefined);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const serial = useRef(0);
  useLayoutEffect(() => {
    capacityRef.current = capacity;
    reducedRef.current = reduced;
  }, [capacity, reduced]);

  const wait = useCallback((ms: number) => new Promise<void>(resolve => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      resolve();
    }, ms);
    timers.current.add(id);
  }), []);

  const commit = useCallback((to: readonly StrataLayer[], how: Kind) => {
    shownRef.current = to;
    setKind(how);
    setShown(to);
  }, []);

  const perform = useCallback(async (step: Step) => {
    if (step.type === "set") return commit(step.to, "instant");
    if (step.type === "squash") {
      window.clearTimeout(clearTimer.current);
      setActive(null);
      setRing(false);
      const before = geometry(shownRef.current, capacityRef.current).stackTop;
      const after = geometry(step.to, capacityRef.current).stackTop;
      const key = ++serial.current;
      if (after - before > 12) {
        setGhosts(list => [...list, { key, top: before + 1, bottom: after - 2 }]);
        const id = window.setTimeout(() => {
          timers.current.delete(id);
          setGhosts(list => list.filter(g => g.key !== key));
        }, (T_ENTER + 0.12) * 1000 + GHOST_LINGER_MS);
        timers.current.add(id);
      }
      commit(step.to, "squash");
      await wait(reducedRef.current ? T_EXIT * 1000 : SQUASH_MS);
      return;
    }
    setGhosts([]);
    const current = shownRef.current;
    const index = current.findIndex(l => l.id === step.id);
    const delta = step.to[index].tokens - current[index].tokens;
    const used = current.reduce((sum, l) => sum + l.tokens, 0);
    const floor = H - (used / capacityRef.current) * H;
    const slot = (delta / capacityRef.current) * H;
    const geo: Geo = { top: floor - slot + 1, bottom: floor - 1, height: Math.max(0, slot - 2) };
    const landed = new Promise<void>(resolve => { landing.current = resolve; });
    setDrop({ key: ++serial.current, id: step.id, geo, tone: toneOf(index, current.length) });
    await landed;
    if (!alive.current) return;
    landing.current = null;
    if (!reducedRef.current) animate(press, [1, 0.984, 1], { duration: T_MICRO, times: [0, 0.28, 1], ease: ["easeOut", "easeInOut"] });
    commit(step.to, "merge");
    setDrop(null);
    await wait(reducedRef.current ? T_EXIT * 1000 : MERGE_MS);
  }, [commit, press, wait]);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (alive.current && queue.current.length) await perform(queue.current.shift()!);
    running.current = false;
  }, [perform]);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      queue.current = [];
      pending.forEach(id => window.clearTimeout(id));
      pending.clear();
      window.clearTimeout(clearTimer.current);
      landing.current?.();
      running.current = false;
    };
  }, []);

  const signature = stepKey(layers);
  useEffect(() => {
    if (stepKey(target.current) === signature) return;
    const steps = plan(target.current, layers);
    target.current = layers;
    if (queue.current.length >= 2) {
      const head = queue.current[0];
      queue.current = [head, ...plan(head.to, layers)];
    } else {
      queue.current.push(...steps);
    }
    void run();
  }, [signature, layers, run]);

  const point = useCallback((id: string) => {
    window.clearTimeout(clearTimer.current);
    setActive(id);
  }, []);
  const leave = useCallback(() => {
    window.clearTimeout(clearTimer.current);
    clearTimer.current = window.setTimeout(() => {
      setActive(null);
      setRing(false);
    }, 70);
  }, []);

  const { geo } = geometry(shown, capacity);
  const used = shown.reduce((sum, l) => sum + l.tokens, 0);
  const current = shown.find(l => l.id === active);
  const total = current ? current.tokens : used;
  const stop = tabStop && shown.some(l => l.id === tabStop) ? tabStop : shown[0]?.id;

  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = shown.length - 1;
    const next = event.key === "ArrowUp" || event.key === "ArrowLeft" ? Math.max(0, index - 1)
      : event.key === "ArrowDown" || event.key === "ArrowRight" ? Math.min(last, index + 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next >= 0) {
      event.preventDefault();
      buttons.current.get(shown[next].id)?.focus();
    } else if (event.key === "Escape" && active !== null) {
      event.preventDefault();
      event.stopPropagation();
      window.clearTimeout(clearTimer.current);
      setActive(null);
      setRing(false);
    }
  }

  const status = current ? current.label + ", " + fmt(current.tokens) : fmt(used) + " of " + fmt(capacity);

  return (
    <div className="relative h-[220px] w-[316px] font-sans whitespace-pre text-dl-ink-primary tabular-nums"
      data-context-strata={active ?? ""} aria-label={label} role="group"
      onKeyDown={event => {
        if (event.key === "Escape" && active !== null && event.target === event.currentTarget) setActive(null);
      }}>
      <span className="sr-only" role="status">{status}</span>
      <div className="absolute top-0 h-[220px] rounded-[12px] bg-dl-canvas"
        style={{ left: SLOT_X, width: SLOT_W, cursor: onPress ? "pointer" : undefined }}
        onClick={() => onPress?.(null)}>
        <AnimatePresence>
          {ghosts.map(g => (
            <motion.div key={g.key} aria-hidden data-ghost
              className="pointer-events-none absolute left-0 w-full rounded-[8px] border-[1.5px] border-dashed border-dl-ink-faint"
              style={{ top: g.top, height: g.bottom - g.top }}
              initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: T_ENTER, delay: reduced ? 0 : 0.12 } }}
              exit={{ opacity: 0, transition: { duration: T_ENTER * 1.5, ease: EASE_EXIT } }} />
          ))}
        </AnimatePresence>
        <motion.div className="absolute inset-0" style={{ scaleY: press, originY: 1 }}>
          {shown.map((layer, index) => (
            <Layer key={layer.id} id={layer.id} label={layer.label} value={fmt(layer.tokens)}
              geo={geo.get(layer.id)!} tone={toneOf(index, shown.length)}
              lifted={active === layer.id} dimmed={active !== null && active !== layer.id}
              ring={ring && active === layer.id} kind={kind} reduced={reduced} tabStop={layer.id === stop}
              onEnter={() => point(layer.id)} onLeave={leave}
              onFocusLayer={visible => {
                setTabStop(layer.id);
                setRing(visible);
                point(layer.id);
              }}
              onKeyDown={event => key(event, index)}
              onPress={() => onPress?.(layer.id)}
              register={node => {
                if (node) buttons.current.set(layer.id, node);
                else buttons.current.delete(layer.id);
              }} />
          ))}
          <AnimatePresence>
            {drop && <Drop key={drop.key} geo={drop.geo} tone={drop.tone} reduced={reduced}
              onLand={() => landing.current?.()} />}
          </AnimatePresence>
        </motion.div>
      </div>
      <div aria-hidden className="absolute top-0" style={{ left: 144 }}>
        <div className="h-10 text-[36px] leading-10 font-semibold tracking-[-1.4px]">
          <Odometer value={total} reduced={reduced} />
        </div>
        <div className="h-5 text-[14px] leading-5 text-dl-ink-muted">of {fmt(capacity)}</div>
      </div>
      <div className="absolute top-[76px] h-[126px] w-[172px]" style={{ left: 144 }}>
        {shown.map((layer, index) => {
          const lifted = active === layer.id;
          return (
            <div key={layer.id} data-row={layer.id}
              className="absolute left-0 flex h-6 w-[172px] items-center gap-[10px]"
              style={{ top: index * 32, opacity: active !== null && !lifted ? 0.35 : 1,
                transition: `opacity ${(lifted ? T_PRESS : T_ENTER) * 1000}ms cubic-bezier(.25,.8,.25,1)` }}
              onPointerEnter={() => point(layer.id)} onPointerLeave={leave}>
              <span aria-hidden className="size-[10px] shrink-0 rounded-[3px]" style={{ background: toneOf(index, shown.length) }} />
              <span aria-hidden className="relative grid w-[106px] text-[14px]">
                <span className="col-start-1 row-start-1 font-medium" style={{ opacity: lifted ? 0 : 1, transition: "opacity 140ms" }}>{layer.label}</span>
                <span className="col-start-1 row-start-1 font-semibold" style={{ opacity: lifted ? 1 : 0, transition: "opacity 140ms" }}>{layer.label}</span>
              </span>
              <span aria-hidden className="flex w-9 justify-end text-[14px] text-dl-ink-muted">
                <Odometer value={layer.tokens} reduced={reduced} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
