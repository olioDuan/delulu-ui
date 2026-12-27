"use client";

import { animate, motion, useMotionValue, type AnimationPlaybackControls } from "motion/react";
import { TextCursor, Undo2 } from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface InlineReviewProps {
  /** The sentence before the suggested words. */
  before?: string;
  /** The words the suggestion replaces. They carry the underline. */
  original?: string;
  /** The replacement shown in the capsule and set into the sentence on apply. */
  suggestion?: string;
  /** The sentence after the suggested words. */
  after?: string;
  onApply?: () => void;
  /** The applied edit was taken back with Undo. */
  onUndo?: () => void;
  /** The suggestion was sent away with Esc, an arrow down or a swipe down. */
  onDismiss?: () => void;
  className?: string;
}

type Exit = "word" | "drag";
type Pos = Record<string, { x: number; y: number }>;
interface Leaving {
  side: "orig" | "repl";
  pos: Pos;
}
interface Spot {
  left: number;
  top: number;
  cx: number;
  cy: number;
}

const TRAVEL = "cubic-bezier(0.45, 0, 0.1, 1)";
const ENTER = "cubic-bezier(0.25, 0.8, 0.25, 1)";
const FLIP_MS = Math.round(T_TRAVEL * 1000 * 1.2);
const LEAVE_MS = 260;
const DIM_MS = 1400;
const CLOSE_DELAY = 160;
const DISMISS_DRAG = 40;
const DISMISS_SPEED = 0.6;
const FLIGHT_SCALE = 17 / 23;
const HALF = T_TRAVEL / 2;
const SHADOW = "drop-shadow-[0_18px_8.5px_#00000018]";
const capsuleClip = (small: boolean, inset: number) => {
  const [right, bottom, radius] = small ? [208, 20, 18] : [0, 0, 28];
  return `inset(${inset}px ${right + inset}px ${bottom + inset}px ${inset}px round ${radius - inset}px)`;
};

const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};
const words = (text: string) => text.split(" ").filter(Boolean);
const sec = (s: number) => `${s}s`;

function Check({ size }: { size: 14 | 18 }) {
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" aria-hidden="true">
      <path
        d={size === 14 ? "M11.667 3.5 5.25 9.917 2.333 7" : "M15 4.5 6.75 12.75 3 9"}
        stroke="currentColor"
        strokeWidth={size === 14 ? 1.458 : 1.875}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InlineReview({
  before = "We ship on Friday",
  original = "unless the tests are red",
  suggestion = "once the tests are green",
  after = "by noon.",
  onApply,
  onUndo,
  onDismiss,
  className,
}: InlineReviewProps) {
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  const [peek, setPeek] = useState(false);
  const [applied, setApplied] = useState(false);
  const [dim, setDim] = useState(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [origin, setOrigin] = useState({ x: 0, y: -60 });
  const [exit, setExit] = useState<Exit>("word");
  const [announce, setAnnounce] = useState("");

  const peekRef = useRef(false);
  const appliedRef = useRef(false);
  const exitRef = useRef<Exit>("word");
  const root = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const group = useRef<HTMLSpanElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const snap = useRef(new Map<string, Spot>());
  const flip = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const leaveTimer = useRef<number | undefined>(undefined);
  const dimTimer = useRef<number | undefined>(undefined);
  const exitTimer = useRef<number | undefined>(undefined);
  const openTimer = useRef<number | undefined>(undefined);
  const focusNext = useRef<"undo" | "words" | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const skipFocus = useRef(false);
  const lastPointer = useRef("mouse");
  const dragging = useRef<{ id: number; y0: number; t: number; last: number; v: number } | null>(null);
  const spring = useRef<AnimationPlaybackControls | undefined>(undefined);
  const y = useMotionValue(0);

  const lead = useMemo(() => words(before), [before]);
  const orig = useMemo(() => words(original), [original]);
  const repl = useMemo(() => words(suggestion), [suggestion]);
  const tail = useMemo(() => words(after), [after]);

  useLayoutEffect(() => {
    reducedRef.current = reduced;
  });

  const setEntry = (key: string) => (el: HTMLElement | null) => {
    if (el) els.current.set(key, el);
    else els.current.delete(key);
  };

  const unit = () => {
    const el = root.current;
    const box = el?.getBoundingClientRect();
    return el && box && box.width ? el.offsetWidth / box.width : 1;
  };

  const takeSnap = () => {
    const next = new Map<string, Spot>();
    els.current.forEach((el, key) => {
      const r = el.getBoundingClientRect();
      next.set(key, { left: r.left, top: r.top, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
    });
    els.current.forEach(el => {
      if (typeof el.getAnimations === "function") el.getAnimations().forEach(a => a.cancel());
    });
    snap.current = next;
  };

  const rel = (keys: string[]): Pos => {
    const k = unit();
    const base = text.current?.getBoundingClientRect();
    const out: Pos = {};
    for (const key of keys) {
      const spot = snap.current.get(key);
      if (spot && base) out[key] = { x: (spot.left - base.left) * k, y: (spot.top - base.top) * k };
    }
    return out;
  };

  useLayoutEffect(() => {
    orig.forEach((_, i) => {
      const el = els.current.get("o" + i);
      const next = els.current.get("o" + (i + 1));
      if (!el) return;
      const same = !!next && Math.abs(next.offsetTop - el.offsetTop) < 4;
      el.style.setProperty("--ext", same ? "-0.26em" : "0px");
    });
  });

  useLayoutEffect(() => {
    if (!flip.current) return;
    flip.current = false;
    if (reducedRef.current) return;
    const old = snap.current;
    const k = unit();
    els.current.forEach((el, key) => {
      if (key.startsWith("p") || typeof el.animate !== "function") return;
      const now = el.getBoundingClientRect();
      const prev = old.get(key);
      if (prev) {
        const dx = (prev.left - now.left) * k;
        const dy = (prev.top - now.top) * k;
        if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0px, 0px)" }], {
          duration: FLIP_MS,
          easing: TRAVEL,
          fill: "backwards",
        });
      } else if (key.startsWith("r")) {
        const i = Number(key.slice(1));
        const from = old.get("p" + i);
        if (!from) return;
        const dx = (from.cx - (now.left + now.width / 2)) * k;
        const dy = (from.cy - (now.top + now.height / 2)) * k;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px) scale(${FLIGHT_SCALE})` }, { transform: "translate(0px, 0px) scale(1)" }],
          { duration: Math.round(FLIP_MS * 1.15), delay: i * 22, easing: TRAVEL, fill: "backwards" },
        );
      } else if (key.startsWith("o")) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T_ENTER * 1000, easing: ENTER, fill: "backwards" });
      }
    });
  });

  useEffect(
    () => () => {
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(openTimer.current);
      window.clearTimeout(leaveTimer.current);
      window.clearTimeout(dimTimer.current);
      window.clearTimeout(exitTimer.current);
      spring.current?.stop();
    },
    [],
  );

  const show = useCallback(() => {
    if (appliedRef.current || peekRef.current) return;
    const k = unit();
    const w = els.current.get("o0")?.getBoundingClientRect();
    const box = root.current?.getBoundingClientRect();
    if (w && box) {
      setOrigin({ x: (w.left + w.width / 2 - (box.left + (44 + 150) / k)) * k, y: (w.top + w.height / 2 - (box.top + (124 + 28) / k)) * k });
    }
    peekRef.current = true;
    setPeek(true);
  }, []);

  const open = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    if (appliedRef.current || peekRef.current) return;
    window.clearTimeout(exitTimer.current);
    if (exitRef.current !== "word") {
      exitRef.current = "word";
      setExit("word");
      window.clearTimeout(openTimer.current);
      openTimer.current = window.setTimeout(show, 40);
    } else show();
  }, [show]);

  const close = useCallback((mode: Exit = "word") => {
    window.clearTimeout(openTimer.current);
    if (!peekRef.current) return;
    peekRef.current = false;
    exitRef.current = mode;
    setExit(mode);
    setPeek(false);
    window.clearTimeout(exitTimer.current);
    exitTimer.current = window.setTimeout(() => {
      exitRef.current = "word";
      setExit("word");
      y.set(0);
    }, 420);
  }, [y]);

  const closeSoon = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      const r = root.current;
      if (!r || dragging.current) return;
      const active = document.activeElement;
      if (active && r.contains(active) && matches(active, ":focus-visible")) return;
      close();
    }, CLOSE_DELAY);
  }, [close]);

  useLayoutEffect(() => {
    const wanted = focusNext.current;
    focusNext.current = null;
    if (wanted) (wanted === "undo" ? undoRef.current : group.current)?.focus({ preventScroll: true });
  }, [applied]);

  const apply = (keyboard: boolean) => {
    if (appliedRef.current) return;
    window.clearTimeout(closeTimer.current);
    window.clearTimeout(openTimer.current);
    takeSnap();
    const pos = rel(orig.map((_, i) => "o" + i));
    flip.current = true;
    appliedRef.current = true;
    peekRef.current = false;
    exitRef.current = "word";
    focusNext.current = keyboard ? "undo" : null;
    spring.current?.stop();
    if (y.get() !== 0) spring.current = animate(y, 0, { duration: reducedRef.current ? 0 : T_TRAVEL, ease: EASE_TRAVEL });
    window.clearTimeout(leaveTimer.current);
    window.clearTimeout(dimTimer.current);
    window.clearTimeout(exitTimer.current);
    setLeaving({ side: "orig", pos });
    setApplied(true);
    setPeek(false);
    setExit("word");
    setDim(true);
    setAnnounce(`Applied: ${suggestion}`);
    leaveTimer.current = window.setTimeout(() => setLeaving(null), LEAVE_MS);
    dimTimer.current = window.setTimeout(() => setDim(false), DIM_MS);
    onApply?.();
  };

  const undo = (keyboard: boolean) => {
    if (!appliedRef.current) return;
    window.clearTimeout(closeTimer.current);
    takeSnap();
    const pos = rel(repl.map((_, i) => "r" + i));
    flip.current = true;
    appliedRef.current = false;
    peekRef.current = true;
    focusNext.current = keyboard ? "words" : null;
    window.clearTimeout(leaveTimer.current);
    window.clearTimeout(dimTimer.current);
    setLeaving({ side: "repl", pos });
    setApplied(false);
    setPeek(true);
    setDim(false);
    setAnnounce("Suggestion undone");
    leaveTimer.current = window.setTimeout(() => setLeaving(null), LEAVE_MS);
    onUndo?.();
  };

  const dismiss = (mode: Exit) => {
    if (!peekRef.current) return;
    close(mode);
    setAnnounce("Suggestion dismissed");
    onDismiss?.();
  };

  useEffect(() => {
    if (!peek) return;
    const away = (event: globalThis.PointerEvent) => {
      if (root.current?.contains(event.target as Node)) return;
      close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [peek, close]);

  useEffect(() => {
    if (!peek) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      const r = root.current;
      if (event.key !== "Escape" || !r) return;
      const inside = r.contains(document.activeElement);
      if (!inside && !r.contains(event.target as Node) && !matches(r, ":hover")) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss("word");
      if (inside && document.activeElement !== group.current) {
        skipFocus.current = true;
        group.current?.focus({ preventScroll: true });
        skipFocus.current = false;
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" && peekRef.current) {
      event.preventDefault();
      if (!reducedRef.current) animate(y, 70, { type: "spring", stiffness: 420, damping: 34 });
      dismiss("drag");
    }
  };

  const onGroupKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.repeat) return;
    if (peekRef.current) apply(event.nativeEvent.isTrusted);
    else open();
  };

  const onSurfaceDown = (event: PointerEvent<HTMLDivElement>) => {
    if (appliedRef.current || !event.isTrusted || event.button > 0 || (event.target as HTMLElement).closest("button")) return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
    spring.current?.stop();
    dragging.current = { id: event.pointerId, y0: event.clientY - y.get() / unit(), t: event.timeStamp, last: event.clientY, v: 0 };
  };

  const onSurfaceMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d || d.id !== event.pointerId || !event.isTrusted) return;
    const dt = event.timeStamp - d.t;
    if (dt > 0) d.v = ((event.clientY - d.last) * unit()) / dt;
    d.t = event.timeStamp;
    d.last = event.clientY;
    const dy = (event.clientY - d.y0) * unit();
    y.set(dy > 0 ? dy : dy * 0.25);
  };

  const onSurfaceEnd = (event: PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d || d.id !== event.pointerId) return;
    dragging.current = null;
    const away = event.type === "pointerup" && (y.get() > DISMISS_DRAG || d.v > DISMISS_SPEED);
    if (away) {
      if (!reducedRef.current) spring.current = animate(y, y.get() + 80, { type: "spring", stiffness: 300, damping: 34, velocity: d.v * 1000 });
      dismiss("drag");
    } else {
      spring.current = animate(y, 0, { type: "spring", stiffness: 420, damping: 32, velocity: d.v * 1000 });
      if (root.current && !matches(root.current, ":hover")) closeSoon();
    }
  };

  const origShown = !applied || leaving?.side === "orig";
  const replShown = applied || leaving?.side === "repl";
  const list: { key: string; word: string; kind: "b" | "o" | "r" | "a"; i: number }[] = [
    ...lead.map((word, i) => ({ key: "b" + i, word, kind: "b" as const, i })),
    ...(origShown ? orig.map((word, i) => ({ key: "o" + i, word, kind: "o" as const, i })) : []),
    ...(replShown ? repl.map((word, i) => ({ key: "r" + i, word, kind: "r" as const, i })) : []),
    ...tail.map((word, i) => ({ key: "a" + i, word, kind: "a" as const, i })),
  ];
  const isGone = (kind: string) => (kind === "o" && applied) || (kind === "r" && !applied);
  const strikeDelay = (i: number) => (reduced ? 0 : i * 55);

  const wordNode = (item: (typeof list)[number], spaceBefore: boolean) => {
    const { key, word, kind, i } = item;
    const gone = isGone(kind);
    const out = gone ? leaving?.pos[key] : undefined;
    const style: CSSProperties | undefined = gone
      ? { position: "absolute", left: out?.x ?? 0, top: out?.y ?? 0, pointerEvents: "none", whiteSpace: "nowrap" }
      : undefined;
    let ink = 1;
    let inkTransition = `opacity ${sec(T_EXIT)} ${TRAVEL}`;
    if (kind === "o") {
      ink = gone ? 0 : peek ? 0.16 : 1;
      inkTransition = `opacity ${peek && !gone ? sec(T_ENTER) : sec(T_EXIT)} ${peek && !gone ? ENTER : TRAVEL}`;
    } else if (kind === "r") {
      ink = gone ? 0 : 1;
    } else {
      ink = dim ? 0.4 : 1;
      inkTransition = `opacity ${sec(T_ENTER)} ${ENTER}`;
    }
    return (
      <Fragment key={key}>
        {spaceBefore ? " " : null}
        <span ref={setEntry(key)} data-word={key} className="relative inline-block" style={style}>
          <span style={{ opacity: ink, transition: inkTransition }}>{word}</span>
          {kind === "o" ? (
            <>
              <i
                aria-hidden="true"
                data-underline=""
                className="pointer-events-none absolute left-0 h-px bg-dl-ink-primary"
                style={{
                  right: "var(--ext, 0px)",
                  bottom: 4,
                  opacity: peek || gone ? 0 : 1,
                  transition: `opacity ${sec(peek ? T_EXIT : T_ENTER)} ${TRAVEL}`,
                }}
              />
              <i
                aria-hidden="true"
                data-strike={i}
                className="pointer-events-none absolute left-0 h-[1.5px] bg-dl-ink-primary/16"
                style={{
                  right: "var(--ext, 0px)",
                  top: 18,
                  transformOrigin: "0 50%",
                  transform: reduced || peek || gone ? "scaleX(1)" : "scaleX(0)",
                  opacity: gone ? 0 : peek ? 1 : reduced ? 0 : 1,
                  transition: peek
                    ? `transform ${sec(T_TRAVEL)} ${TRAVEL} ${strikeDelay(i)}ms, opacity ${sec(T_ENTER)} ${ENTER}`
                    : `transform ${sec(T_EXIT)} ${TRAVEL}, opacity ${sec(T_EXIT)} ${TRAVEL}`,
                }}
              />
            </>
          ) : null}
        </span>
      </Fragment>
    );
  };

  const closedTransform = !reduced && exit === "word" ? `translate(${origin.x}px, ${origin.y}px) scale(0.6)` : "none";
  const open_ = peek && !applied;
  const shown = open_ || applied;
  const shapeChange = `clip-path ${sec(T_TRAVEL)} ${TRAVEL}`;
  const swap = (arriving: boolean) => `opacity ${sec(HALF)} linear ${sec(arriving ? HALF : 0)}`;
  const surfaceWords = repl.map((word, i) => (
    <Fragment key={i}>
      {i > 0 ? " " : null}
      <span
        ref={setEntry("p" + i)}
        data-word={"p" + i}
        className="inline-block"
        style={{ opacity: applied ? 0 : 1, transition: `opacity ${applied ? "60ms" : sec(T_ENTER)} linear` }}
      >
        {word}
      </span>
    </Fragment>
  ));

  return (
    <div
      ref={root}
      role="group"
      aria-label="Writing suggestion"
      data-inline-review=""
      data-state={applied ? "applied" : peek ? "peek" : "rest"}
      className={cn("relative h-[180px] w-[344px] font-sans", className)}
      onPointerEnter={event => {
        if (event.pointerType !== "touch") window.clearTimeout(closeTimer.current);
      }}
      onPointerLeave={event => {
        if (event.pointerType !== "touch") closeSoon();
      }}
      onPointerDownCapture={event => {
        lastPointer.current = event.pointerType;
      }}
      onKeyDown={onKeyDown}
      onBlur={event => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        if (!matches(event.currentTarget, ":hover")) close();
      }}
    >
      <span data-badge="" aria-hidden="true" className="absolute top-1 left-0 size-7 rounded-full">
        <span
          className="absolute inset-0 flex items-center justify-center rounded-full bg-dl-inverse text-dl-ink-inverse"
          style={{
            opacity: applied ? 0 : 1,
            transform: reduced || !applied ? "scale(1)" : "scale(0.6)",
            transition: `opacity ${sec(T_ENTER)} ${ENTER}, transform ${sec(T_ENTER)} ${ENTER}`,
          }}
        >
          <TextCursor size={14} strokeWidth={2.5} />
        </span>
        <span
          data-check=""
          className="absolute inset-0 flex items-center justify-center rounded-full bg-dl-success text-white"
          style={{
            opacity: applied ? 1 : 0,
            transform: reduced || applied ? "scale(1)" : "scale(0.6)",
            transition: `opacity ${sec(T_ENTER)} ${ENTER}, transform ${applied && !reduced ? "440ms var(--dl-motion-micro-ease)" : `${sec(T_ENTER)} ${ENTER}`}`,
          }}
        >
          <Check size={14} />
        </span>
      </span>

      <p
        ref={text}
        className="absolute top-0 left-11 z-10 w-[300px] text-[23px] leading-[36px] font-normal tracking-[-0.4px] text-dl-ink-primary"
      >
        {list.filter(item => item.kind === "b").map(item => wordNode(item, item.i > 0))}
        {" "}
        <span
              ref={group}
              role="button"
              tabIndex={applied ? -1 : 0}
              aria-expanded={applied ? undefined : peek}
              aria-label={applied ? undefined : `Suggested edit: ${original}`}
              aria-disabled={applied || undefined}
              className={cn(
                "rounded-[6px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary",
                !applied && "cursor-pointer",
              )}
              onPointerEnter={event => {
                if (!applied && event.pointerType !== "touch") open();
              }}
              onFocus={() => {
                if (!skipFocus.current) open();
              }}
              onClick={() => open()}
              onKeyDown={onGroupKeyDown}
            >
              {list
                .filter(item => item.kind === "o" || item.kind === "r")
                .map(item => wordNode(item, !isGone(item.kind) && item.i > 0))}
            </span>
        {list.filter(item => item.kind === "a").map(item => wordNode(item, true))}
      </p>

      <div
        data-pill=""
        role="group"
        aria-label="Suggestion"
        aria-hidden={shown ? undefined : true}
        inert={!shown}
        className="absolute top-[124px] left-11 h-14 w-[300px]"
        style={{
          transform: shown ? "none" : closedTransform,
          opacity: shown ? 1 : 0,
          transition: shown
            ? `transform ${sec(T_TRAVEL)} ${TRAVEL}, opacity ${sec(T_ENTER * 0.7)} ${ENTER}`
            : `transform ${sec(T_EXIT)} ${TRAVEL}, opacity ${sec(T_EXIT)} ${TRAVEL}`,
        }}
      >
        <motion.div
          ref={surface}
          data-surface=""
          className={cn("relative h-full w-full touch-none select-none", applied && "pointer-events-none")}
          style={{ y }}
          onPointerDown={onSurfaceDown}
          onPointerMove={onSurfaceMove}
          onPointerUp={onSurfaceEnd}
          onPointerCancel={onSurfaceEnd}
        >
          <motion.span
            key={reduced ? String(applied) : "still"}
            aria-hidden="true"
            className="absolute inset-0"
            initial={{ opacity: reduced ? 0 : 1 }}
            animate={{ opacity: 1 }}
            transition={{ duration: T_EXIT }}
          >
            <span
              data-weight=""
              className={cn("absolute inset-0", SHADOW)}
              style={{ opacity: applied ? 0 : 1, transition: `opacity ${sec(T_TRAVEL)} linear` }}
            >
              <span className="absolute inset-0 bg-dl-canvas" style={{ clipPath: capsuleClip(applied, 0), transition: shapeChange }} />
            </span>
            <span className={cn("absolute inset-0", SHADOW)}>
              <span
                data-shape=""
                className="absolute inset-0 bg-[color-mix(in_srgb,var(--dl-ink-primary)_5%,var(--dl-bg-canvas))]"
                style={{ clipPath: capsuleClip(applied, 0), transition: shapeChange }}
              />
              <span className="absolute inset-0 bg-dl-canvas" style={{ clipPath: capsuleClip(applied, 1), transition: shapeChange }} />
            </span>
          </motion.span>
          <div
            data-offer=""
            inert={applied}
            aria-hidden={applied ? true : undefined}
            className="absolute inset-0 flex items-center justify-between py-px pr-[9px] pl-[21px]"
            style={{
              clipPath: capsuleClip(applied, 0),
              opacity: applied ? 0 : 1,
              visibility: reduced && applied ? "hidden" : undefined,
              transition: `${shapeChange}, ${swap(!applied)}`,
            }}
          >
            <span className="text-[17px] font-medium tracking-[-0.2px] whitespace-nowrap text-dl-ink-primary">{surfaceWords}</span>
            <button
              type="button"
              aria-label="Apply suggestion"
              onClick={event => apply(event.nativeEvent.isTrusted && event.detail === 0)}
              className="dl-focus-ring-offset flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-dl-inverse text-dl-ink-inverse transition-transform motion-reduce:transition-none duration-[var(--dl-motion-press-duration)] ease-[var(--dl-motion-press-ease)] active:scale-[0.94]"
            >
              <Check size={18} />
            </button>
          </div>
          <button
            ref={undoRef}
            type="button"
            aria-label="Undo suggestion"
            inert={!applied}
            onClick={event => undo(event.nativeEvent.isTrusted && event.detail === 0)}
            onKeyDown={event => {
              if (event.repeat) event.preventDefault();
            }}
            className={cn(
              "dl-focus-ring absolute top-0 left-0 flex h-9 w-[92px] cursor-pointer items-center justify-center gap-1.5 rounded-[18px] text-[15px] font-medium text-dl-ink-secondary after:absolute after:inset-x-0 after:-inset-y-1 hover:text-dl-ink-primary",
              applied ? "pointer-events-auto" : "pointer-events-none",
            )}
            style={{
              opacity: applied ? 1 : 0,
              visibility: reduced && !applied ? "hidden" : undefined,
              transition: `${swap(applied)}, color var(--dl-motion-press)`,
            }}
          >
            <Undo2 size={15} strokeWidth={1.75} aria-hidden="true" />
            Undo
          </button>
        </motion.div>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
