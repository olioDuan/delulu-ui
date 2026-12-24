"use client";

import { animate, motion, useMotionValue, useTransform, type MotionValue } from "motion/react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { EASE_ENTER, EASE_PRESS, T_ENTER, T_EXIT, T_PRESS } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type SinkTiltLayer = {
  /** Fills a box that reaches 12px past every edge of the photo. */
  art: ReactNode;
  /**
   * Travel in px at full tilt, at most 12. Positive layers sit nearer and move toward the
   * pointer, negative ones sit farther and move away from it.
   */
  depth?: number;
};

export interface SinkTiltProps {
  /** The picture from back to front. */
  layers?: readonly SinkTiltLayer[];
  /** A single picture, used instead of `layers`. */
  src?: string;
  /** With a handler the photo is a button. Without one it is a picture that only tilts. */
  onClick?: () => void;
  "aria-label"?: string;
}

const TILT_X = 14;
const TILT_Y = 18;
const OVER = 1.1;
const TOP_SPEED = 12;
const MARGIN = 0.1;
const BLEED = 12;

const rest = { restDelta: 0.001, restSpeed: 0.01 };
const FOLLOW = { type: "spring", stiffness: 170, damping: 22, ...rest } as const;
const FLOAT = { type: "spring", stiffness: 70, damping: 8.4, ...rest } as const;
const RISE = { type: "spring", stiffness: 220, damping: 20, ...rest } as const;

const clamp = (value: number, limit = 1) => Math.max(-limit, Math.min(limit, value));
const trim = (value: number) => Math.round(value * 1000) / 1000 || 0;

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;
export function sense(box: Box, x: number, y: number) {
  const nx = ((x - box.left) / box.width) * 2 - 1;
  const ny = ((y - box.top) / box.height) * 2 - 1;
  const reach = 1 + MARGIN * 2 + 1e-6;
  return { x: clamp(nx), y: clamp(ny), near: Math.abs(nx) <= reach && Math.abs(ny) <= reach };
}

const depthOf = (x: number, y: number) => Math.min(1, Math.hypot(x, y));

function Picture({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="block size-full"
      viewBox={`${-BLEED} ${-BLEED} ${210 + BLEED * 2} ${250 + BLEED * 2}`}
      preserveAspectRatio="none"
    >
      {children}
    </svg>
  );
}

const LANDSCAPE: readonly SinkTiltLayer[] = [
  { art: <Picture><path d="M-12-12H222V262H-12Z" fill="#F3DCC0" /></Picture> },
  { art: <Picture><circle cx="134.4" cy="75" r="27.3" fill="#FFF6E6" /></Picture>, depth: -8 },
  {
    art: (
      <Picture>
        <path
          d="M-12 168.4C-8 165.7-4 162.9 0 160C42 130 84 128.333 126 155C168 181.667 196 176.667 210 140C214 129.5 218 124 222 122V262H-12Z"
          fill="#E8B98A"
        />
      </Picture>
    ),
    depth: -3,
  },
  {
    art: (
      <Picture>
        <path
          d="M-12 217C-8 214.6-4 212.2 0 210C56 180 126 181.667 210 215C214 216.6 218 218.4 222 220.4V262H-12Z"
          fill="#A9683F"
        />
      </Picture>
    ),
    depth: 7,
  },
];

function Layer({ art, depth = 0, nx, ny }: SinkTiltLayer & { nx: MotionValue<number>; ny: MotionValue<number> }) {
  const travel = clamp(depth, BLEED);
  const transform = useTransform(() => {
    const x = clamp(nx.get());
    const y = clamp(ny.get());
    return travel && (x || y) ? `translate(${travel * x}px, ${travel * 0.7 * y}px)` : "none";
  });
  return (
    <motion.span className="absolute block" style={{ inset: -BLEED, transform }}>
      {art}
    </motion.span>
  );
}

export function SinkTilt({ layers, src, onClick, "aria-label": label = "Sun over two hills" }: SinkTiltProps) {
  const reduced = useReducedMotion();
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const press = useMotionValue(0);
  const over = useMotionValue(0);
  const inside = useRef(false);
  const root = useRef<HTMLElement | null>(null);
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const pressToken = useRef(0);
  const held = useRef<(() => void) | null>(null);

  const picture: readonly SinkTiltLayer[] =
    layers ??
    (src
      ? [
          {
            art: <img src={src} alt="" draggable={false} className="block size-full object-cover" />,
          },
        ]
      : LANDSCAPE);

  const tilt = useTransform(() => {
    const x = trim(clamp(nx.get(), OVER));
    const y = trim(clamp(ny.get(), OVER));
    const p = trim(press.get());
    if (reduced || (!x && !y && !p)) return "none";
    const scale = 1 - 0.015 * depthOf(x, y) - 0.04 * p;
    return `perspective(600px) rotateX(${trim(-TILT_X * y)}deg) rotateY(${trim(TILT_Y * x)}deg) scale(${trim(scale)})`;
  });
  const shadow = useTransform(() => {
    const x = trim(clamp(nx.get(), OVER));
    const y = trim(clamp(ny.get(), OVER));
    const p = trim(press.get());
    if (reduced || (!x && !y && !p)) return "none";
    return `translate(${-8 * x}px, ${-8 * y}px) scale(${1 - 0.08 * depthOf(x, y) - 0.05 * p})`;
  });
  const shade = useTransform(() => {
    const sunk = reduced ? 0.45 * over.get() : 0.55 * depthOf(nx.get(), ny.get());
    return Math.max(0, Math.min(1, 1 - sunk - 0.4 * press.get()));
  });
  const veil = useTransform(() => {
    const p = press.get();
    return reduced ? Math.max(0, 0.08 * p) : 0;
  });

  function presence(next: boolean) {
    if (inside.current === next) return;
    inside.current = next;
    animate(over, next ? 1 : 0, { duration: next ? T_ENTER : T_EXIT, ease: EASE_ENTER });
  }

  function aim(x: number, y: number, spring: typeof FOLLOW | typeof FLOAT) {
    animate(nx, x, { ...spring, velocity: clamp(nx.getVelocity(), TOP_SPEED) });
    animate(ny, y, { ...spring, velocity: clamp(ny.getVelocity(), TOP_SPEED) });
  }

  function follow(event: ReactPointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (event.nativeEvent.isTrusted && event.pointerType !== "touch") {
      mouse.current = { x: event.clientX, y: event.clientY };
    }
    presence(true);
    if (reduced) return;
    const to = sense(box, event.clientX, event.clientY);
    aim(to.x, to.y, FOLLOW);
  }

  function near(x: number, y: number) {
    const el = root.current;
    const box = el?.getBoundingClientRect();
    if (!el || !box?.width || !box.height) return false;
    const to = sense(box, x, y);
    if (!to.near) return false;
    const edge = document.elementFromPoint?.(
      Math.max(box.left + 1, Math.min(box.left + box.width - 1, x)),
      Math.max(box.top + 1, Math.min(box.top + box.height - 1, y)),
    );
    if (edge !== undefined && !(edge && el.contains(edge))) return false;
    mouse.current = { x, y };
    presence(true);
    if (!reduced) aim(to.x, to.y, FOLLOW);
    return true;
  }

  function settle() {
    mouse.current = null;
    presence(false);
    aim(0, 0, FLOAT);
  }

  function sink() {
    pressToken.current++;
    return animate(press, 1, { duration: T_PRESS, ease: EASE_PRESS });
  }

  function rise() {
    pressToken.current++;
    animate(press, 0, reduced ? { duration: T_EXIT, ease: EASE_ENTER } : RISE);
  }

  function release() {
    if (!held.current) return;
    held.current();
    held.current = null;
    rise();
  }

  function down(event: ReactPointerEvent<HTMLElement>) {
    if (event.button > 0 || held.current) return;
    follow(event);
    sink();
    const { pointerId, pointerType } = event;
    const trusted = event.nativeEvent.isTrusted;
    const mine = (e: PointerEvent) => e.pointerId === pointerId && e.isTrusted === trusted;
    const end = (e: PointerEvent) => {
      if (!mine(e)) return;
      release();
      if (e.type === "pointercancel" || pointerType === "touch") settle();
    };
    const move = (e: PointerEvent) => {
      if (mine(e) && e.buttons === 0) release();
    };
    const blur = () => {
      release();
      settle();
    };
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("blur", blur);
    held.current = () => {
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("blur", blur);
    };
  }

  function leave(event: ReactPointerEvent<HTMLElement>) {
    release();
    const real = event.nativeEvent.isTrusted && event.type === "pointerleave" && event.pointerType !== "touch";
    if (!real || !near(event.clientX, event.clientY)) settle();
  }

  function click(event: ReactMouseEvent) {
    if (event.detail === 0) {
      const finished = sink();
      const token = pressToken.current;
      finished.then(() => {
        if (pressToken.current === token) rise();
      });
    }
    onClick?.();
  }

  const roam = useEffectEvent((event: PointerEvent) => {
    if (!event.isTrusted || event.pointerType === "touch") return;
    if (root.current?.contains(event.target as Node)) return;
    if (!near(event.clientX, event.clientY) && mouse.current) settle();
  });
  const scrolled = useEffectEvent(() => {
    if (mouse.current && !near(mouse.current.x, mouse.current.y)) settle();
  });
  const gone = useEffectEvent(() => {
    if (mouse.current) settle();
  });
  useEffect(() => {
    const page = document.documentElement;
    const move = (event: PointerEvent) => roam(event);
    const scroll = () => scrolled();
    const away = () => gone();
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true, capture: true });
    window.addEventListener("blur", away);
    page.addEventListener("pointerleave", away);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("blur", away);
      page.removeEventListener("pointerleave", away);
    };
  }, []);

  useEffect(() => () => held.current?.(), []);
  useEffect(() => {
    if (!reduced) return;
    nx.jump(0);
    ny.jump(0);
  }, [reduced, nx, ny]);

  const body = (
    <>
      <motion.span
        aria-hidden="true"
        data-part="shadow"
        className="pointer-events-none absolute inset-x-0 top-[18px] block h-full"
        style={{ transform: shadow, opacity: shade }}
      >
        <span className="block size-full rounded-[30px] bg-black/16 blur-[17px]" />
      </motion.span>
      <motion.span
        aria-hidden="true"
        data-part="tilt"
        className="pointer-events-none absolute inset-0 block"
        style={{ transform: tilt }}
      >
        <span className="absolute inset-0 isolate block overflow-hidden rounded-[30px]">
          {picture.map((layer, index) => (
            <Layer key={index} {...layer} nx={nx} ny={ny} />
          ))}
          <motion.span className="absolute inset-0 block bg-black" style={{ opacity: veil }} />
        </span>
        {onClick && (
          <span className="absolute inset-0 block rounded-[30px] outline-offset-(--dl-focus-ring-offset-gap) outline-(--dl-ink-primary) group-focus-visible:outline-solid group-focus-visible:outline-[1.5px]" />
        )}
      </motion.span>
    </>
  );

  const shared = {
    "aria-label": label,
    className:
      "group relative block h-[250px] w-[210px] shrink-0 touch-pan-y border-0 bg-transparent p-0 outline-none select-none [-webkit-touch-callout:none]",
    onPointerEnter: follow,
    onPointerMove: follow,
    onPointerDown: down,
    onPointerLeave: leave,
    onPointerCancel: leave,
    onLostPointerCapture: release,
    onClick: click,
    onDragStart: (event: { preventDefault(): void }) => event.preventDefault(),
  };

  return onClick ? (
    <button ref={el => { root.current = el; }} type="button" {...shared}>
      {body}
    </button>
  ) : (
    <div ref={el => { root.current = el; }} role="img" {...shared}>
      {body}
    </div>
  );
}
