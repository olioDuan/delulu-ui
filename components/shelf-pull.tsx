"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface ShelfBook {
  title: string;
  author: string;
  color: string;
  width: number;
  height: number;
  /** Title ink on the cover. */
  ink: string;
  /** Author ink on the cover. */
  sub: string;
  /** The hinge line drawn near the cover's spine edge. */
  crease: string;
  /** Spine marks: a short rule near the foot (default) or two rules near the head. */
  marks?: "foot" | "head";
  /** Mark color and opacity on the spine. */
  mark?: string;
  markOpacity?: number;
}

export const DEFAULT_BOOKS: readonly ShelfBook[] = [
  { title: "De", author: "Google", color: "#3f4a4f", width: 30, height: 170, ink: "#f6f4ee", sub: "#c9cfd1", crease: "#323b3f" },
  { title: "Lu", author: "Meta", color: "#c9bda6", width: 24, height: 150, ink: "#2f3a3f", sub: "#5d5a50", crease: "#b3a68e" },
  { title: "Lu", author: "OpenAI", color: "#a96a4a", width: 36, height: 186, ink: "#fdf6f0", sub: "#efd3c3", crease: "#8f553a" },
  { title: "Is", author: "Anthropic", color: "#dcd5c6", width: 28, height: 164, ink: "#2f3a3f", sub: "#615d53", crease: "#c6bdab" },
  {
    title: "All", author: "Apple", color: "#5f7345", width: 32, height: 178, ink: "#fbfdf3", sub: "#dfe3cf", crease: "#4c5e36",
    marks: "head", mark: "#dfe3cf", markOpacity: 0.75,
  },
  { title: "You", author: "Microsoft", color: "#93a6b3", width: 32, height: 146, ink: "#1f2a30", sub: "#3d4c55", crease: "#7d909d" },
  { title: "Need", author: "Nvidia", color: "#2f3a3f", width: 42, height: 190, ink: "#f6f4ee", sub: "#bcc5c9", crease: "#232c30" },
  { title: ".", author: "Amazon", color: "#c39c96", width: 26, height: 158, ink: "#2f2626", sub: "#5e4643", crease: "#ad857f" },
];

const spoken = (title: string) => (title.trim() === "." ? "period" : title);

const GAP = 4;
const COVER = 132;
const OPEN_GAP = 18;
const HEAD = 64;
const FOOT = 28;
const LIFT = 30;
const PULL = 54;
const TALLER = 8;
const PERSPECTIVE = 900;
const SPINE_BASELINE = 112;
const TILT = 2.5;
const SLOP = 4;
const PULL_OPEN = 22;
const FLICK_OPEN = -0.35;

function packed(books: readonly Pick<ShelfBook, "width">[]) {
  const starts: number[] = [];
  let cursor = 0;
  for (const book of books) {
    starts.push(cursor);
    cursor += book.width + GAP;
  }
  return { starts, row: Math.max(0, cursor - GAP) };
}

function openWidth(books: readonly Pick<ShelfBook, "width">[], open: number) {
  const { starts, row } = packed(books);
  const last = books.length - 1;
  const leftSpan = open > 0 ? starts[open] - GAP : 0;
  const rightStart = open < last ? starts[open + 1] : row;
  return leftSpan + (open > 0 ? OPEN_GAP : 0) + COVER + (open < last ? OPEN_GAP : 0) + (row - rightStart);
}

export function shelfFrameWidth(books: readonly Pick<ShelfBook, "width">[]) {
  const { row } = packed(books);
  return Math.ceil(Math.max(row, ...books.map((_, i) => openWidth(books, i))));
}

export function shelfLayout(books: readonly Pick<ShelfBook, "width">[], open: number | null): number[] {
  const { starts, row } = packed(books);
  const frameW = shelfFrameWidth(books);
  if (open === null || open < 0 || open >= books.length) {
    const left = (frameW - row) / 2;
    return starts.map(s => left + s);
  }
  const last = books.length - 1;
  const leftSpan = open > 0 ? starts[open] - GAP : 0;
  const rightStart = open < last ? starts[open + 1] : row;
  const origin = (frameW - openWidth(books, open)) / 2;
  const coverLeft = origin + leftSpan + (open > 0 ? OPEN_GAP : 0);
  return starts.map((s, i) => {
    if (i < open) return origin + s;
    if (i === open) return coverLeft + COVER / 2 - books[i].width / 2;
    return coverLeft + COVER + OPEN_GAP + (s - rightStart);
  });
}

interface Spring {
  x: number;
  v: number;
  to: number;
}
type Params = readonly [stiffness: number, damping: number];
const S_LIFT: Params = [420, 30];
const S_RISE: Params = [320, 28];
const S_TURN_OPEN: Params = [150, 20];
const S_TURN_CLOSE: Params = [300, 33];
const S_SHIFT: Params = [210, 25];
const S_SHIFT_BACK: Params = [300, 30];
const S_TILT: Params = [460, 26];

function stepSpring(s: Spring, [k, c]: Params, dt: number) {
  const a = -k * (s.x - s.to) - c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
}
const settled = (s: Spring, eps = 0.01) => Math.abs(s.v) < eps * 10 && Math.abs(s.x - s.to) < eps;
const snap = (s: Spring) => {
  s.x = s.to;
  s.v = 0;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Motion {
  x: Spring;
  y: Spring;
  tilt: Spring;
  turn: Spring;
  openedAt: number;
  turning: boolean;
  shown: boolean;
}

interface Pull {
  index: number;
  pointerId: number;
  trusted: boolean;
  startY: number;
  base: number;
  scale: number;
  moved: number;
  samples: { y: number; t: number }[];
  detach?: () => void;
}

const newMotion = (x: number): Motion => ({
  x: { x, v: 0, to: x },
  y: { x: 0, v: 0, to: 0 },
  tilt: { x: 0, v: 0, to: 0 },
  turn: { x: 0, v: 0, to: 0 },
  openedAt: 0,
  turning: false,
  shown: false,
});

function rubber(y: number, top: number) {
  if (y > 0) return y * 0.25;
  if (y < top) return top - (top - y) * 0.3;
  return y;
}

interface Targets {
  books: readonly ShelfBook[];
  open: number | null;
  lifted: number | null;
  reduced: boolean;
  pulled: number | null;
}
type Layer = "slots" | "boxes" | "spineShadows" | "coverShadows" | "titles";

class ShelfMotion {
  motion: Motion[] = [];
  slots: (HTMLButtonElement | null)[] = [];
  boxes: (HTMLElement | null)[] = [];
  spineShadows: (HTMLElement | null)[] = [];
  coverShadows: (HTMLElement | null)[] = [];
  titles: (HTMLElement | null)[] = [];
  private state: Targets = { books: [], open: null, lifted: null, reduced: false, pulled: null };
  private raf: number | undefined;
  private last = 0;

  attach(layer: Layer, index: number, el: HTMLElement | null) {
    (this[layer] as (HTMLElement | null)[])[index] = el;
  }

  lift(index: number) {
    return this.motion[index]?.y.x ?? 0;
  }

  place(index: number, y: number) {
    const m = this.motion[index];
    if (!m) return y;
    m.y.x = y;
    m.y.v = 0;
    this.paint();
    this.kick();
    return y;
  }

  release(index: number, velocity: number) {
    const m = this.motion[index];
    if (!m) return 0;
    m.y.v = velocity;
    m.openedAt = performance.now();
    this.kick();
    return m.y.x;
  }

  owns(node: Node) {
    return this.slots.some(slot => slot?.contains(node));
  }

  sync(next: Targets) {
    const prev = this.state;
    if (this.motion.length !== next.books.length) {
      const rest = shelfLayout(next.books, null);
      this.motion = next.books.map((_, i) => this.motion[i] ?? newMotion(rest[i]));
    }
    if (next.open !== prev.open && next.open !== null && this.motion[next.open]) {
      const m = this.motion[next.open];
      if (prev.pulled !== next.open) m.openedAt = performance.now();
      m.turning = false;
    }
    this.state = next;
    this.kick();
  }

  kick() {
    if (typeof requestAnimationFrame === "undefined") {
      this.tick(performance.now(), 1);
      this.paint();
      return;
    }
    if (this.raf !== undefined) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    if (this.raf !== undefined) cancelAnimationFrame(this.raf);
    this.raf = undefined;
  }

  private loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const more = this.tick(now, dt);
    this.paint();
    this.raf = more ? requestAnimationFrame(this.loop) : undefined;
  };

  private tick(now: number, dt: number) {
    const { books: list, open: o, lifted: up, reduced: still, pulled } = this.state;
    const layout = shelfLayout(list, o);
    const rest = shelfLayout(list, null);
    let moving = false;
    list.forEach((_, i) => {
      const m = this.motion[i];
      const dragged = pulled === i;
      const isOpen = o === i;
      if (isOpen && !m.turning && (still || m.y.x <= -PULL + 8 || now - m.openedAt > 220)) m.turning = true;
      if (!isOpen) m.turning = false;
      m.turn.to = isOpen && m.turning ? 1 : 0;
      m.x.to = layout[i];
      if (!dragged) {
        if (isOpen) m.y.to = m.turning ? 0 : -PULL;
        else if (m.turn.x > 0.3) m.y.to = -LIFT * 0.8;
        else m.y.to = up === i && !still ? -LIFT : 0;
      }
      const lean = up !== null && o !== i && !still ? (i === up - 1 ? TILT : i === up + 1 ? -TILT : 0) : 0;
      const drift = still ? 0 : clamp(-m.x.v * 0.004, -2, 2);
      m.tilt.to = isOpen ? 0 : lean + drift;
      if (still) {
        snap(m.x);
        if (!dragged) snap(m.y);
        snap(m.tilt);
        snap(m.turn);
      } else {
        const back = m.x.to === rest[i];
        for (let t = dt; t > 0; t -= 1 / 240) {
          const h = Math.min(t, 1 / 240);
          stepSpring(m.x, back ? S_SHIFT_BACK : S_SHIFT, h);
          if (!dragged) stepSpring(m.y, isOpen && !m.turning ? S_RISE : S_LIFT, h);
          stepSpring(m.tilt, S_TILT, h);
          stepSpring(m.turn, m.turn.to === 1 ? S_TURN_OPEN : S_TURN_CLOSE, h);
        }
        for (const s of [m.x, m.y, m.tilt, m.turn]) {
          if (dragged && s === m.y) continue;
          if (settled(s, s === m.turn ? 0.001 : 0.02)) snap(s);
          else moving = true;
        }
      }
      m.shown = isOpen && m.turning && m.turn.x > 0.86;
    });
    return moving || pulled !== null;
  }

  private paint() {
    const { books: list, reduced: still, pulled } = this.state;
    const rest = shelfLayout(list, null);
    list.forEach((book, i) => {
      const m = this.motion[i];
      const slot = this.slots[i];
      const box = this.boxes[i];
      if (!m || !slot || !box) return;
      const turn = clamp(m.turn.x, 0, 1.08);
      const facing = clamp(turn, 0, 1);
      const grow = (book.height + TALLER) / book.height;
      const k = 1 + (grow - 1) * facing;
      const depth = COVER / grow;
      const dx = m.x.x - rest[i];
      slot.style.transform =
        `translate3d(${dx.toFixed(2)}px, ${m.y.x.toFixed(2)}px, 0) rotate(${m.tilt.x.toFixed(3)}deg) scale(${k.toFixed(4)})`;
      slot.style.zIndex = pulled === i ? "4" : m.turn.x > 0.001 || m.y.x < -0.5 ? "3" : "1";
      const z = ((depth - book.width) / 2) * (still ? (turn > 0.5 ? 1 : 0) : facing);
      const angle = still ? (turn > 0.5 ? -90 : 0) : -90 * turn;
      box.style.transform = z === 0 && angle === 0 ? "" : `translateZ(${z.toFixed(2)}px) rotateY(${angle.toFixed(2)}deg)`;
      const spineShadow = this.spineShadows[i];
      if (spineShadow) spineShadow.style.opacity = String(clamp(-m.y.x / LIFT, 0, 1) * (1 - facing));
      const coverShadow = this.coverShadows[i];
      if (coverShadow) coverShadow.style.opacity = String(facing);
      const title = this.titles[i];
      if (title && title.dataset.shown !== String(m.shown)) {
        title.dataset.shown = String(m.shown);
        const [t, ease] = m.shown ? [T_ENTER, EASE_ENTER] : [T_EXIT, EASE_EXIT];
        const curve = `${t}s cubic-bezier(${ease.join(",")})`;
        title.style.transition = `opacity ${curve}, transform ${curve}`;
        title.style.opacity = m.shown ? "1" : "0";
        title.style.transform = m.shown || still ? "" : "translateY(4px)";
      }
    });
  }
}

export interface ShelfPullProps {
  books?: readonly ShelfBook[];
  /** Controlled index of the book facing you, or null when every book is on the shelf. */
  open?: number | null;
  defaultOpen?: number | null;
  onOpenChange?: (open: number | null) => void;
  className?: string;
  "aria-label"?: string;
}

export function ShelfPull({
  books = DEFAULT_BOOKS,
  open: openProp,
  defaultOpen = null,
  onOpenChange,
  className,
  "aria-label": ariaLabel = "Bookshelf",
}: ShelfPullProps) {
  const reduced = useReducedMotion();
  const [inner, setInner] = useState<number | null>(defaultOpen);
  const open = openProp !== undefined ? openProp : inner;
  const [hover, setHover] = useState<number | null>(null);
  const [keyHover, setKeyHover] = useState<number | null>(null);
  const [pulling, setPulling] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [said, setSaid] = useState("");
  const liveId = useId();

  const frame = useRef<HTMLDivElement>(null);
  const [engine] = useState(() => new ShelfMotion());
  const pull = useRef<Pull | null>(null);
  const suppressClick = useRef(false);

  const lifted = pulling ?? (hover !== null && hover !== open ? hover : keyHover !== null && keyHover !== open ? keyHover : null);

  const setOpen = useCallback(
    (next: number | null) => {
      if (openProp === undefined) setInner(next);
      onOpenChange?.(next);
      const book = next !== null ? books[next] : open !== null ? books[open] : undefined;
      if (book) {
        const name = spoken(book.title);
        setSaid(next !== null ? `${name} by ${book.author}, facing you` : `${name} back on the shelf`);
      }
    },
    [openProp, onOpenChange, books, open],
  );

  useLayoutEffect(() => {
    engine.sync({ books, open, lifted, reduced, pulled: pulling });
  }, [engine, books, open, lifted, reduced, pulling]);
  useEffect(() => () => {
    engine.dispose();
    pull.current?.detach?.();
  }, [engine]);

  useEffect(() => {
    if (open === null) return;
    const onDown = (event: PointerEvent) => {
      if (!event.isTrusted) return;
      const target = event.target as Node | null;
      if (target && engine.owns(target)) return;
      setOpen(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, setOpen, engine]);

  const pick = (clientX: number, clientY: number) => {
    const el = frame.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const scale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
    const x = (clientX - rect.left) / scale;
    const y = (clientY - rect.top) / scale;
    if (y < HEAD - LIFT - 12 || y > HEAD + 190 + 4) return null;
    const layout = shelfLayout(books, open);
    let best: number | null = null;
    let gap = Infinity;
    books.forEach((book, i) => {
      const span = open === i ? COVER : book.width;
      const center = layout[i] + book.width / 2;
      const d = Math.abs(x - center) - span / 2;
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return gap <= GAP ? best : null;
  };

  const onFramePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" || pull.current) return;
    const next = pick(event.clientX, event.clientY);
    if (next !== hover) setHover(next);
  };
  const onFramePointerLeave = () => {
    if (!pull.current) setHover(null);
  };

  const localScale = () => {
    const el = frame.current;
    if (!el || !el.offsetWidth) return 1;
    return el.getBoundingClientRect().width / el.offsetWidth || 1;
  };

  const follow = (clientY: number, time: number) => {
    const p = pull.current;
    if (!p) return;
    const dy = (clientY - p.startY) / p.scale;
    p.moved = Math.max(p.moved, Math.abs(dy));
    const y = engine.place(p.index, rubber(p.base + dy, -(PULL + 40)));
    p.samples.push({ y, t: time });
    while (p.samples.length > 2 && time - p.samples[0].t > 90) p.samples.shift();
  };

  const finish = (commit: boolean) => {
    const p = pull.current;
    if (!p) return;
    pull.current = null;
    p.detach?.();
    setPulling(null);
    const first = p.samples[0];
    const end = p.samples[p.samples.length - 1];
    const span = first && end ? end.t - first.t : 0;
    const vy = span >= 12 ? (end.y - first.y) / span : 0;
    const y = engine.release(p.index, commit ? clamp(vy * 1000, -2400, 2400) : 0);
    if (p.moved >= SLOP) {
      if (p.trusted) suppressClick.current = true;
      if (commit && (y < p.base - PULL_OPEN || vy < FLICK_OPEN)) {
        setOpen(p.index);
      }
    }
    engine.kick();
  };

  const handlers = useRef({ follow, finish });
  useLayoutEffect(() => {
    handlers.current = { follow, finish };
  });

  const onBookPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0) return;
    suppressClick.current = false;
    if (open === index) return;
    const trusted = event.nativeEvent.isTrusted;
    if (pull.current) {
      if (!trusted || pull.current.trusted) return;
      finish(false);
    }
    const el = event.currentTarget;
    const base = engine.lift(index);
    const p: Pull = {
      index, pointerId: event.pointerId, trusted, startY: event.clientY, base,
      scale: localScale(), moved: 0, samples: [{ y: base, t: event.timeStamp }],
    };
    if (trusted) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
      }
      const move = (e: PointerEvent) => {
        if (e.isTrusted && e.pointerId === p.pointerId) handlers.current.follow(e.clientY, e.timeStamp);
      };
      const up = (e: PointerEvent) => {
        if (e.isTrusted && e.pointerId === p.pointerId) handlers.current.finish(true);
      };
      const cancel = (e: PointerEvent) => {
        if (e.isTrusted && e.pointerId === p.pointerId) handlers.current.finish(false);
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      p.detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
        try {
          if (el.hasPointerCapture?.(p.pointerId)) el.releasePointerCapture(p.pointerId);
        } catch {
        }
      };
    }
    pull.current = p;
    setPulling(index);
    if (event.pointerType !== "touch") setHover(index);
    engine.kick();
  };

  const synthetic = (event: ReactPointerEvent) =>
    !event.nativeEvent.isTrusted && pull.current !== null && !pull.current.trusted && pull.current.pointerId === event.pointerId;
  const onBookPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(event)) follow(event.clientY, event.timeStamp);
  };
  const onBookPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(event)) finish(true);
  };
  const onBookPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (synthetic(event)) finish(false);
  };

  useEffect(() => {
    if (pulling === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && pull.current?.trusted) {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const onBookClick = (index: number) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setOpen(open === index ? null : index);
  };

  const moveFocus = (index: number) => {
    const next = clamp(index, 0, books.length - 1);
    setFocusIndex(next);
    engine.slots[next]?.focus();
  };

  const onBookKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const key = event.key;
    suppressClick.current = false;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      event.preventDefault();
      moveFocus(index + (key === "ArrowLeft" ? -1 : 1));
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      moveFocus(key === "Home" ? 0 : books.length - 1);
    } else if (key === "ArrowUp") {
      event.preventDefault();
      if (open !== index) setOpen(index);
    } else if (key === "ArrowDown") {
      event.preventDefault();
      if (open === index) setOpen(null);
    } else if (key === "Escape" && open !== null) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(null);
    }
  };

  const rest = shelfLayout(books, null);
  const tabbable = open ?? focusIndex;

  return (
    <div
      ref={frame}
      role="group"
      aria-label={ariaLabel}
      data-state={open === null ? "rest" : "open"}
      data-open={open ?? undefined}
      className={cn("relative shrink-0 select-none", className)}
      style={{ width: shelfFrameWidth(books), height: HEAD + 190 + FOOT }}
      onPointerMove={onFramePointerMove}
      onPointerLeave={onFramePointerLeave}
    >
      {books.map((book, i) => {
        const isOpen = open === i;
        const grow = (book.height + TALLER) / book.height;
        const depth = COVER / grow;
        return (
          <button
            key={i}
            ref={el => engine.attach("slots", i, el)}
            type="button"
            aria-label={`Book ${i + 1}, ${spoken(book.title)}, ${book.author}`}
            aria-pressed={isOpen}
            data-state={isOpen ? "facing" : lifted === i ? "lifted" : "spine"}
            tabIndex={i === tabbable ? 0 : -1}
            className="group absolute cursor-pointer touch-none rounded-[5px] p-0 outline-none"
            style={{
              left: rest[i],
              top: HEAD + 190 - book.height,
              width: book.width,
              height: book.height,
              transformOrigin: "50% 100%",
              perspective: PERSPECTIVE,
            }}
            onClick={() => onBookClick(i)}
            onKeyDown={event => onBookKeyDown(event, i)}
            onFocus={event => {
              setFocusIndex(i);
              let visible = false;
              try {
                visible = event.currentTarget.matches(":focus-visible");
              } catch {
              }
              if (visible) setKeyHover(i);
            }}
            onBlur={() => setKeyHover(null)}
            onPointerDown={event => onBookPointerDown(event, i)}
            onPointerMove={onBookPointerMove}
            onPointerUp={onBookPointerUp}
            onPointerCancel={onBookPointerCancel}
          >
            <span
              ref={el => engine.attach("boxes", i, el)}
              aria-hidden="true"
              className="absolute inset-0 block"
              style={{ transformStyle: "preserve-3d", transformOrigin: `${book.width / 2}px 50% ${-depth / 2}px` }}
            >
              <span
                data-face="spine"
                className={cn(
                  "absolute inset-0 block rounded-[5px] [backface-visibility:hidden]",
                  "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-dl-ink-primary",
                )}
                style={{
                  backgroundColor: book.color,
                  opacity: reduced && isOpen ? 0 : 1,
                  transition: reduced ? `opacity ${T_ENTER}s cubic-bezier(${EASE_ENTER.join(",")})` : undefined,
                }}
              >
                <span
                  ref={el => engine.attach("spineShadows", i, el)}
                  className="pointer-events-none absolute inset-0 rounded-[5px] shadow-[0_12px_10px_rgba(0,0,0,0.18)]"
                  style={{ opacity: 0 }}
                />
                {(book.marks === "head" ? [16, 23] : [book.height - 26]).map(top => (
                  <span
                    key={top}
                    className="absolute left-1.5 h-[3px] rounded-[2px]"
                    style={{ top, width: book.width - 12, backgroundColor: book.mark ?? "#fdfcf8", opacity: book.markOpacity ?? 0.55 }}
                  />
                ))}
                <svg
                  data-spine-word=""
                  className="pointer-events-none absolute inset-0 overflow-visible"
                  width={book.width}
                  height={book.height}
                >
                  <text
                    x={book.width / 2}
                    y={book.height - SPINE_BASELINE}
                    textAnchor="middle"
                    fill={book.ink}
                    className="font-sans text-[13px] font-semibold"
                  >
                    {book.title}
                  </text>
                </svg>
              </span>
              <span
                data-face="cover"
                className={cn(
                  "absolute top-0 block h-full rounded-l-[6px] rounded-r-[12px] [backface-visibility:hidden]",
                  "group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-dl-ink-primary",
                )}
                style={{
                  left: book.width,
                  width: depth,
                  backgroundColor: book.color,
                  transformOrigin: "0 50%",
                  transform: "rotateY(90deg)",
                  opacity: reduced && !isOpen ? 0 : 1,
                  transition: reduced ? `opacity ${T_ENTER}s cubic-bezier(${EASE_ENTER.join(",")})` : undefined,
                }}
              >
                <span
                  ref={el => engine.attach("coverShadows", i, el)}
                  className="pointer-events-none absolute inset-0 rounded-l-[6px] rounded-r-[12px] shadow-[0_16px_14px_rgba(0,0,0,0.2)]"
                  style={{ opacity: 0 }}
                />
                <span
                  className="absolute top-0 left-0 block origin-top-left"
                  style={{ width: COVER, height: book.height + TALLER, scale: String(1 / grow) }}
                >
                  <span className="absolute top-0 left-2 h-full w-[1.5px]" style={{ backgroundColor: book.crease }} />
                  <span
                    ref={el => engine.attach("titles", i, el)}
                    data-title=""
                    data-shown="false"
                    className="absolute inset-0 block"
                    style={{ opacity: 0, transform: "translateY(4px)" }}
                  >
                    <span
                      className={cn(
                        "absolute top-[22px] left-6 block text-left font-sans font-semibold whitespace-nowrap",
                        spoken(book.title) === "period"
                          ? "text-[88px] leading-[88px]"
                          : "text-[36px] leading-[52px] tracking-[-0.04em]",
                      )}
                      style={{ color: book.ink }}
                    >
                      {book.title}
                    </span>
                    <span
                      className="absolute bottom-[22px] left-6 block text-left font-sans text-[13px] font-medium whitespace-nowrap"
                      style={{ color: book.sub }}
                    >
                      {book.author}
                    </span>
                  </span>
                </span>
              </span>
            </span>
          </button>
        );
      })}
      <span id={liveId} className="sr-only" aria-live="polite">
        {said}
      </span>
    </div>
  );
}
