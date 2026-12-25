"use client";

import {
  AnimatePresence,
  animate,
  motion,
  motionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_MICRO,
  T_PRESS,
  T_TRAVEL,
  easeMicro,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { PocketStitch, ReceiptCheck } from "./pocket-wallet/marks";

export interface PocketWalletCard {
  id: string;
  /** Issuer name, top-left on the card face and on the pocket. */
  name: string;
  /** Last four digits, top-right on the card face. */
  last4: string;
  /** Card face fill. A content color: it does not change with the theme. */
  color: string;
  /** Text color on the face: `dark` ink for light faces, `light` for dark faces. */
  ink?: "dark" | "light";
}

export type PocketWalletStage = "rest" | "falling" | "landed" | "printing" | "paid" | "tearing";

export interface PocketWalletProps {
  /** Cards from back to front. The last one sits closest to the pocket. */
  cards?: readonly PocketWalletCard[];
  /** Controlled id of the card shown on the pocket. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  amount?: number;
  currency?: string;
  locale?: string;
  /** Shown on the pocket once the receipt prints. */
  merchant?: string;
  /** Fired when a pull passes the pay height, or Pay is pressed. */
  onPay?: (cardId: string) => void;
  /** Fired when the receipt is torn off. */
  onDone?: () => void;
  className?: string;
  "aria-label"?: string;
}

const PAPER = {
  rings: "radial-gradient(circle at 72% -14%, #6aa5ff 0 64px, transparent 65px), radial-gradient(circle at 96% 34%, #458dff 0 92px, transparent 93px), #2478ff",
  tide: "radial-gradient(circle at 22% 206%, #ffa765 0 308px, transparent 309px), radial-gradient(circle at 58% 214%, #ff8a3f 0 326px, transparent 327px), #f3611a",
  bands: "linear-gradient(118deg, #a67bf8 0 26%, transparent 26.4%), linear-gradient(118deg, #9763f3 0 52%, transparent 52.4%), #8446ea",
};

export const DEFAULT_WALLET_CARDS: readonly PocketWalletCard[] = [
  { id: "juniper", name: "Juniper", last4: "5518", color: PAPER.rings, ink: "light" },
  { id: "harbor", name: "Harbor", last4: "0347", color: PAPER.tide, ink: "light" },
  { id: "northline", name: "Northline", last4: "2096", color: PAPER.bands, ink: "light" },
];

const HEADROOM = 24;
const CARD_LEFT = 18;
const CARD_TOP = 34;
const CARD_STEP = 34;
const CARD_W = 264;
const CARD_H = 160;
const POCKET_TOP = 140;
const RECEIPT_LEFT = 62;
const RECEIPT_TOP = -6;
const RECEIPT_W = 176;
const RECEIPT_H = 190;
const MOUTH = 146;
const RECEIPT_HIDDEN = MOUTH - RECEIPT_TOP + 4;

export const PAY_HEIGHT = 72;
const FREE_LIFT = 96;
const MAX_LIFT = 120;
const KEY_STEP = 24;
const SINK = 6;
const TILT = 3;

const LAND_AT = 0.24;
const PRINT_AT = 0.48;
const FEED_STEPS = 4;
const FEED_MOVE = 0.11;
const FEED_PAUSE = 0.14;
const TEAR = 0.28;
const DONE_GUARD = 350;

const SNAP = { type: "spring", stiffness: 420, damping: 32, mass: 1 } as const;
const DROP = { type: "spring", stiffness: 560, damping: 38, mass: 1 } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function resist(raw: number) {
  if (raw < 0) return Math.max(-10, raw * 0.2);
  if (raw > FREE_LIFT) return Math.min(MAX_LIFT, FREE_LIFT + (raw - FREE_LIFT) * 0.35);
  return raw;
}

function money(amount: number, currency: string, locale: string, cents: boolean) {
  const whole = Number.isInteger(amount) && !cents;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

interface CardMotion {
  lift: MotionValue<number>;
  tilt: MotionValue<number>;
  originX: MotionValue<number>;
  originY: MotionValue<number>;
  anim?: AnimationPlaybackControls;
}

type PointerLike = { pointerId: number; clientX: number; clientY: number; timeStamp: number; isTrusted?: boolean };

interface Drag {
  id: string;
  el: HTMLElement;
  trusted: boolean;
  detach?: () => void;
  pointerId: number;
  startY: number;
  startLift: number;
  scale: number;
  centerX: number;
  halfW: number;
  moved: boolean;
  samples: { lift: number; t: number }[];
}

const rollVariants = {
  enter: ({ dir, reduced }: { dir: number; reduced: boolean }) => ({ y: reduced ? 0 : `${dir * 100}%`, opacity: 0 }),
  show: { y: 0, opacity: 1, transition: { duration: T_TRAVEL, ease: EASE_TRAVEL } },
  exit: ({ dir, reduced }: { dir: number; reduced: boolean }) => ({
    y: reduced ? 0 : `${dir * -100}%`,
    opacity: 0,
    transition: { duration: T_EXIT, ease: EASE_EXIT },
  }),
};

function Roll({ text, dir, reduced, className }: { text: string; dir: number; reduced: boolean; className?: string }) {
  const custom = { dir, reduced };
  return (
    <span className={cn("relative inline-flex overflow-y-clip", className)}>
      <AnimatePresence initial={false} mode="popLayout" custom={custom}>
        {text ? (
          <motion.span
            key={text}
            custom={custom}
            variants={rollVariants}
            initial="enter"
            animate="show"
            exit="exit"
            className="inline-block whitespace-pre"
          >
            {text}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

function PocketLabel({ name, digits, dir, reduced }: { name: string; digits: string; dir: number; reduced: boolean }) {
  const slots = Array.from({ length: 4 }, (_, i) => digits[i] ?? "");
  return (
    <span className="flex h-[22px] items-center text-[17px] leading-[22px] font-semibold whitespace-nowrap text-white tabular-nums">
      <Roll text={name} dir={dir} reduced={reduced} />
      <motion.span layout={reduced ? false : "position"} transition={{ duration: T_TRAVEL, ease: EASE_TRAVEL }} className={cn("inline-flex", digits && "ml-[0.26em]")}>
        {slots.map((d, i) => (
          <Roll key={i} text={d} dir={dir} reduced={reduced} />
        ))}
      </motion.span>
    </span>
  );
}

const textFade = (hidden: boolean) => ({
  opacity: hidden ? 0 : 1,
  transition: hidden ? "opacity var(--dl-motion-exit)" : `opacity var(--dl-motion-enter) ${Math.round(TEAR * 600)}ms`,
});

function CardFace({
  card,
  index,
  motionOf,
  others,
  selected,
  focusable,
  hideText,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onKeyDown,
  onBlur,
}: {
  card: PocketWalletCard;
  index: number;
  motionOf: CardMotion;
  others: MotionValue<number>[];
  selected: boolean;
  focusable: boolean;
  hideText: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  onBlur: () => void;
}) {
  const { lift, tilt, originX, originY } = motionOf;
  const y = useTransform(() => {
    let pull = 0;
    for (const other of others) pull = Math.max(pull, other.get());
    return -lift.get() + SINK * clamp(pull / PAY_HEIGHT, 0, 1);
  });
  const rotate = useTransform(() => tilt.get() * clamp(lift.get() / PAY_HEIGHT, 0, 1));
  const ink = card.ink === "light" ? "text-white" : "text-[#09090b]";
  return (
    <motion.div
      role="radio"
      aria-checked={selected}
      aria-label={`${card.name} ${card.last4}`}
      tabIndex={focusable ? 0 : -1}
      data-card={card.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      className="absolute cursor-grab touch-none rounded-[16px] outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dl-ink-primary active:cursor-grabbing"
      style={{
        left: CARD_LEFT,
        top: CARD_TOP + CARD_STEP * index,
        width: CARD_W,
        height: CARD_H,
        background: card.color,
        boxShadow: "0 -4px 7px rgb(0 0 0 / 0.19)",
        y,
        rotate,
        originX,
        originY,
      }}
    >
      <span
        aria-hidden="true"
        className={cn("pointer-events-none absolute top-[13px] left-[16px] text-[14px] leading-[17px] font-semibold whitespace-nowrap", ink)}
        style={textFade(hideText)}
      >
        {card.name}
      </span>
      <span
        aria-hidden="true"
        className={cn("pointer-events-none absolute top-[13px] right-[18px] text-[14px] leading-[17px] font-medium whitespace-nowrap tabular-nums", ink)}
        style={textFade(hideText)}
      >
        {card.last4}
      </span>
    </motion.div>
  );
}

export function PocketWallet({
  cards = DEFAULT_WALLET_CARDS,
  value,
  defaultValue,
  onValueChange,
  amount = 38,
  currency = "USD",
  locale = "en-US",
  merchant = "Fern & Co.",
  onPay,
  onDone,
  className,
  "aria-label": ariaLabel = "Wallet",
}: PocketWalletProps) {
  const reduced = useReducedMotion();
  const [innerValue, setInnerValue] = useState(defaultValue ?? cards[1]?.id ?? cards[0]?.id ?? "");
  const selectedId = value ?? innerValue;
  const selected = cards.find(c => c.id === selectedId) ?? cards[0];

  const [stage, setStage] = useState<PocketWalletStage>("rest");
  const stageRef = useRef<PocketWalletStage>("rest");
  const [preview, setPreview] = useState<string | null>(null);
  const [labelDir, setLabelDir] = useState(1);
  const [armed, setArmed] = useState(false);
  const [paidId, setPaidId] = useState<string | null>(null);
  const [printed, setPrinted] = useState(false);
  const [tearAt, setTearAt] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const [motions] = useState(() => new Map<string, CardMotion>());
  const drag = useRef<Drag | null>(null);
  const keyLift = useRef<{ id: string; lift: number } | null>(null);
  const timers = useRef<number[]>([]);
  const doneReadyAt = useRef(0);
  const receiptAnims = useRef<AnimationPlaybackControls[]>([]);
  const handlers = useRef<{
    move: (card: PocketWalletCard, e: PointerLike) => void;
    end: (card: PocketWalletCard, e: PointerLike, cancelled: boolean) => void;
  }>({ move: () => {}, end: () => {} });

  const [receipt] = useState(() => ({
    y: motionValue(RECEIPT_HIDDEN),
    rotate: motionValue(0),
    opacity: motionValue(1),
  }));

  const motionOf = useCallback((id: string) => {
    let m = motions.get(id);
    if (!m) {
      m = { lift: motionValue(0), tilt: motionValue(0), originX: motionValue(0.5), originY: motionValue(0.1) };
      motions.set(id, m);
    }
    return m;
  }, [motions]);

  const go = useCallback((next: PocketWalletStage) => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  useEffect(() => {
    const pending = timers.current;
    const anims = receiptAnims.current;
    const cardMotions = motions;
    return () => {
      pending.forEach(t => window.clearTimeout(t));
      anims.forEach(a => a.stop());
      cardMotions.forEach(m => m.anim?.stop());
      drag.current?.detach?.();
    };
  }, [motions]);

  const select = useCallback(
    (id: string) => {
      if (value === undefined) setInnerValue(id);
      if (id !== selectedId) onValueChange?.(id);
    },
    [value, selectedId, onValueChange],
  );

  const settle = useCallback(
    (id: string, velocity: number, spring: typeof SNAP | typeof DROP, keyframes?: number[]) => {
      const m = motionOf(id);
      m.anim?.stop();
      if (reduced) {
        m.lift.set(0);
        m.tilt.set(0);
        return;
      }
      m.anim = keyframes
        ? animate(m.lift, keyframes, { duration: T_TRAVEL * 1.6, times: [0, 0.4, 1], ease: [EASE_ENTER, EASE_TRAVEL] })
        : animate(m.lift, 0, { ...spring, velocity });
    },
    [motionOf, reduced],
  );

  const snapBack = useCallback(
    (id: string, velocity = 0) => {
      settle(id, velocity, SNAP);
      setArmed(false);
      if (id !== selectedId) setLabelDir(-1);
      setPreview(null);
    },
    [settle, selectedId],
  );

  const printReceipt = useCallback(() => {
    receiptAnims.current.forEach(a => a.stop());
    receipt.rotate.set(0);
    setTearAt(null);
    setPrinted(false);
    if (reduced) {
      receipt.y.set(0);
      receipt.opacity.set(0);
      receiptAnims.current = [animate(receipt.opacity, 1, { duration: T_ENTER, ease: EASE_ENTER })];
      later(T_ENTER * 1000, () => {
        setPrinted(true);
        go("paid");
      });
      return;
    }
    receipt.opacity.set(1);
    receipt.y.set(RECEIPT_HIDDEN);
    const values: number[] = [RECEIPT_HIDDEN];
    const times: number[] = [0];
    const ease: (typeof EASE_PRESS | "linear")[] = [];
    const total = FEED_STEPS * FEED_MOVE + (FEED_STEPS - 1) * FEED_PAUSE;
    let t = 0;
    for (let i = 1; i <= FEED_STEPS; i++) {
      const v = RECEIPT_HIDDEN * (1 - i / FEED_STEPS);
      t += FEED_MOVE;
      values.push(v);
      times.push(t / total);
      ease.push(EASE_PRESS);
      if (i < FEED_STEPS) {
        t += FEED_PAUSE;
        values.push(v);
        times.push(t / total);
        ease.push("linear");
      }
    }
    const feed = animate(receipt.y, values, { duration: total, times, ease });
    receiptAnims.current = [feed];
    feed.then(() => {
      if (stageRef.current !== "printing") return;
      setPrinted(true);
      go("paid");
    });
  }, [go, later, receipt, reduced]);

  const pay = useCallback(
    (id: string, velocity: number, popFirst = false) => {
      if (stageRef.current !== "rest") return;
      const card = cards.find(c => c.id === id);
      if (!card) return;
      drag.current = null;
      keyLift.current = null;
      setArmed(false);
      select(id);
      setPreview(null);
      setPaidId(id);
      go("falling");
      onPay?.(id);
      setAnnounce(`Paid ${money(amount, currency, locale, true)} with ${card.name}`);
      settle(id, velocity, DROP, popFirst && !reduced ? [motionOf(id).lift.get(), 40, 0] : undefined);
      const lead = popFirst && !reduced ? T_TRAVEL * 1.6 * 1000 * 0.75 : 0;
      later(lead + (reduced ? 120 : LAND_AT * 1000), () => {
        if (stageRef.current !== "falling") return;
        setLabelDir(1);
        doneReadyAt.current = Date.now() + DONE_GUARD;
        go("landed");
      });
      later(lead + (reduced ? 160 : PRINT_AT * 1000), () => {
        if (stageRef.current !== "landed") return;
        go("printing");
        printReceipt();
      });
    },
    [amount, cards, currency, go, later, locale, motionOf, onPay, printReceipt, reduced, select, settle],
  );

  const done = useCallback(() => {
    const s = stageRef.current;
    if (s !== "landed" && s !== "printing" && s !== "paid") return;
    if (Date.now() < doneReadyAt.current) return;
    receiptAnims.current.forEach(a => a.stop());
    timers.current.forEach(t => window.clearTimeout(t));
    timers.current = [];
    setLabelDir(-1);
    go("tearing");
    onDone?.();
    setAnnounce("");
    const finish = () => {
      if (stageRef.current !== "tearing") return;
      go("rest");
      setPaidId(null);
      setPrinted(false);
      setTearAt(null);
      receipt.y.set(RECEIPT_HIDDEN);
      receipt.rotate.set(0);
      receipt.opacity.set(1);
    };
    if (s === "landed") {
      finish();
      return;
    }
    if (reduced) {
      receiptAnims.current = [animate(receipt.opacity, 0, { duration: T_EXIT, ease: EASE_EXIT })];
      later(T_EXIT * 1000, finish);
      return;
    }
    const y0 = receipt.y.get();
    setTearAt(MOUTH - RECEIPT_TOP - y0);
    const opts = { duration: TEAR, times: [0, 0.22, 1], ease: [EASE_PRESS, EASE_EXIT] };
    receiptAnims.current = [
      animate(receipt.y, [y0, y0 + 3, y0 - 84], opts),
      animate(receipt.rotate, [0, 0, -5], opts),
      animate(receipt.opacity, [1, 1, 0], { duration: TEAR, times: [0, 0.4, 1], ease: ["linear", EASE_EXIT] }),
    ];
    later(TEAR * 1000, finish);
  }, [go, later, onDone, receipt, reduced]);

  function onCardPointerDown(card: PocketWalletCard, e: ReactPointerEvent<HTMLDivElement>) {
    if (stageRef.current !== "rest" || e.button !== 0 || drag.current) return;
    const m = motionOf(card.id);
    m.anim?.stop();
    keyLift.current = null;
    const el = e.currentTarget;
    let detach: (() => void) | undefined;
    if (e.nativeEvent.isTrusted) {
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
      }
      const move = (ev: PointerEvent) => ev.isTrusted && handlers.current.move(card, ev);
      const up = (ev: PointerEvent) => ev.isTrusted && handlers.current.end(card, ev, false);
      const cancel = (ev: PointerEvent) => ev.isTrusted && handlers.current.end(card, ev, true);
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
      detach = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", cancel, true);
      };
    }
    const box = root.current;
    const scale = box && box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth || 1 : 1;
    const rect = el.getBoundingClientRect();
    if (!reduced && rect.width && rect.height) {
      m.originX.set(clamp((e.clientX - rect.left) / rect.width, 0, 1));
      m.originY.set(clamp((e.clientY - rect.top) / rect.height, 0, 1));
    }
    drag.current = {
      id: card.id,
      el,
      trusted: e.nativeEvent.isTrusted,
      detach,
      pointerId: e.pointerId,
      startY: e.clientY,
      startLift: m.lift.get(),
      scale,
      centerX: rect.left + rect.width / 2,
      halfW: rect.width / 2 || CARD_W / 2,
      moved: false,
      samples: [{ lift: m.lift.get(), t: e.timeStamp }],
    };
  }

  function onCardPointerMove(card: PocketWalletCard, e: PointerLike) {
    const d = drag.current;
    if (!d || d.id !== card.id || d.pointerId !== e.pointerId || (e.isTrusted ?? d.trusted) !== d.trusted) return;
    const m = motionOf(card.id);
    const delta = (d.startY - e.clientY) / d.scale;
    if (!d.moved && Math.abs(delta) < 3) return;
    if (!d.moved) {
      d.moved = true;
      if (card.id !== selectedId) setLabelDir(1);
      setPreview(card.id);
    }
    const lift = resist(d.startLift + delta);
    m.lift.set(lift);
    if (!reduced) m.tilt.set(-TILT * clamp(((e.clientX - d.centerX) / d.halfW) * 1.6, -1, 1));
    const now = e.timeStamp;
    d.samples.push({ lift, t: now });
    if (d.samples.length > 6) d.samples.shift();
    const isArmed = lift >= PAY_HEIGHT;
    setArmed(a => (a === isArmed ? a : isArmed));
  }

  function endDrag(card: PocketWalletCard, e: PointerLike, cancelled: boolean) {
    const d = drag.current;
    if (!d || d.id !== card.id || d.pointerId !== e.pointerId || (e.isTrusted ?? d.trusted) !== d.trusted) return;
    drag.current = null;
    d.detach?.();
    try {
      if (d.el.hasPointerCapture?.(e.pointerId)) d.el.releasePointerCapture(e.pointerId);
    } catch {
    }
    if (!d.moved) {
      if (cancelled) return;
      if (card.id !== selectedId) {
        setLabelDir(1);
        select(card.id);
        setAnnounce(`${card.name} ${card.last4}`);
      }
      return;
    }
    const lift = motionOf(card.id).lift.get();
    let velocity = 0;
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt > 0.005) velocity = (last.lift - first.lift) / dt;
    if (cancelled) return snapBack(card.id, velocity);
    const flung = lift >= PAY_HEIGHT * 0.65 && velocity > 900 && lift + velocity * 0.1 >= PAY_HEIGHT;
    if (lift >= PAY_HEIGHT || flung) pay(card.id, velocity);
    else snapBack(card.id, velocity);
  }

  useEffect(() => {
    handlers.current = { move: onCardPointerMove, end: endDrag };
  });

  function keyTo(card: PocketWalletCard, lift: number) {
    const m = motionOf(card.id);
    m.anim?.stop();
    keyLift.current = lift > 0 ? { id: card.id, lift } : null;
    if (lift > 0) {
      if (card.id !== selectedId && preview !== card.id) setLabelDir(1);
      setPreview(card.id);
      if (!reduced) {
        m.originX.set(0.85);
        m.originY.set(0.1);
        m.tilt.set(-TILT * 0.8);
      }
    }
    setArmed(lift >= PAY_HEIGHT);
    if (reduced) m.lift.set(lift);
    else m.anim = animate(m.lift, lift, SNAP);
    if (lift === 0) snapBack(card.id);
  }

  function onCardKeyDown(card: PocketWalletCard, index: number, e: KeyboardEvent<HTMLDivElement>) {
    if (stageRef.current !== "rest") return;
    const current = keyLift.current?.id === card.id ? keyLift.current.lift : 0;
    const focusCard = (i: number) => {
      const next = cards[(i + cards.length) % cards.length];
      if (current > 0) snapBack(card.id);
      keyLift.current = null;
      setLabelDir(1);
      select(next.id);
      setAnnounce(`${next.name} ${next.last4}`);
      root.current?.querySelectorAll<HTMLElement>("[data-card]")[cards.indexOf(next)]?.focus();
    };
    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        keyTo(card, Math.min(PAY_HEIGHT, current + KEY_STEP));
        break;
      case "ArrowDown":
        e.preventDefault();
        keyTo(card, Math.max(0, current - KEY_STEP));
        break;
      case "ArrowLeft":
        e.preventDefault();
        focusCard(index - 1);
        break;
      case "ArrowRight":
        e.preventDefault();
        focusCard(index + 1);
        break;
      case "Home":
        e.preventDefault();
        focusCard(0);
        break;
      case "End":
        e.preventDefault();
        focusCard(cards.length - 1);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (current >= PAY_HEIGHT) pay(card.id, 0);
        else if (current > 0) keyTo(card, 0);
        else if (card.id !== selectedId) {
          setLabelDir(1);
          select(card.id);
          setAnnounce(`${card.name} ${card.last4}`);
        }
        break;
      case "Escape":
        if (current > 0) {
          e.preventDefault();
          keyTo(card, 0);
        }
        break;
    }
  }

  function onCardBlur(card: PocketWalletCard) {
    if (keyLift.current?.id === card.id && stageRef.current === "rest") keyTo(card, 0);
  }

  const paying = stage !== "rest" && stage !== "tearing";
  const showMerchant = stage === "landed" || stage === "printing" || stage === "paid";
  const labelCard = cards.find(c => c.id === (preview ?? selectedId)) ?? selected;
  const paidCard = cards.find(c => c.id === paidId) ?? selected;
  const receiptShown = stage === "printing" || stage === "paid" || stage === "tearing";
  const payText = `Pay ${money(amount, currency, locale, false)}`;
  const lifts = cards.map(c => motionOf(c.id).lift);

  const tearClip =
    tearAt === null
      ? undefined
      : (() => {
          const pts = ["0 0", "100% 0", `100% ${tearAt}px`];
          const teeth = 22;
          for (let i = teeth - 1; i >= 0; i--) {
            const x = (RECEIPT_W * (i + 0.5)) / teeth;
            pts.push(`${x}px ${tearAt - (i % 2 === 0 ? 4 : 0)}px`);
          }
          pts.push(`0 ${tearAt}px`);
          return `polygon(${pts.join(", ")})`;
        })();

  return (
    <div
      ref={root}
      role="group"
      aria-label={ariaLabel}
      data-stage={stage}
      onKeyDown={e => {
        if (e.key === "Escape" && (stage === "paid" || stage === "printing")) {
          e.preventDefault();
          doneReadyAt.current = 0;
          done();
        }
      }}
      className={cn("relative shrink-0 font-sans", className)}
      style={{ width: 300, height: 282 + HEADROOM }}
    >
      <div className="absolute left-0" style={{ top: HEADROOM, width: 300, height: 282 }}>
        <div role="radiogroup" aria-label="Cards">
          {cards.map((card, i) => (
            <CardFace
              key={card.id}
              card={card}
              index={i}
              motionOf={motionOf(card.id)}
              others={lifts.filter((_, j) => j !== i)}
              selected={card.id === selectedId}
              focusable={card.id === selectedId && stage === "rest"}
              hideText={paying}
              onPointerDown={e => onCardPointerDown(card, e)}
              onPointerMove={e => onCardPointerMove(card, e)}
              onPointerUp={e => endDrag(card, e, false)}
              onPointerCancel={e => endDrag(card, e, true)}
              onKeyDown={e => onCardKeyDown(card, i, e)}
              onBlur={() => onCardBlur(card)}
            />
          ))}
        </div>

        <div
          aria-hidden={!receiptShown}
          className="pointer-events-none absolute inset-0"
          style={{ clipPath: `inset(-400px -80px ${282 - MOUTH}px -80px)` }}
        >
          {receiptShown && (
            <motion.div
              data-receipt=""
              data-printed={printed ? "" : undefined}
              className="absolute rounded-t-[10px] bg-white"
              style={{
                left: RECEIPT_LEFT,
                top: RECEIPT_TOP,
                width: RECEIPT_W,
                height: RECEIPT_H,
                boxShadow: "0 8px 12px rgb(0 0 0 / 0.19)",
                y: receipt.y,
                rotate: receipt.rotate,
                opacity: receipt.opacity,
                originX: 1,
                originY: tearAt === null ? 1 : tearAt / RECEIPT_H,
                clipPath: tearClip,
              }}
            >
              <div className="absolute inset-x-0 top-4 flex flex-col items-center gap-[5px]">
                <motion.span
                  className="flex size-7 items-center justify-center rounded-full bg-[#16a34a]"
                  initial={false}
                  animate={printed ? { scale: 1, opacity: 1 } : { scale: reduced ? 1 : 0, opacity: 0 }}
                  transition={
                    printed
                      ? reduced
                        ? { duration: T_ENTER, ease: EASE_ENTER }
                        : { scale: { duration: T_MICRO, ease: easeMicro }, opacity: { duration: T_PRESS, ease: EASE_ENTER } }
                      : { duration: 0 }
                  }
                >
                  <ReceiptCheck />
                </motion.span>
                <span className="text-[26px] leading-[30px] font-semibold tracking-[-0.8px] whitespace-nowrap text-[#09090b] tabular-nums">
                  {money(amount, currency, locale, true)}
                </span>
                <span className="text-[13px] leading-4 whitespace-nowrap text-[#71717a]">Paid with {paidCard.name}</span>
              </div>
            </motion.div>
          )}
        </div>

        <div
          className="absolute left-0 rounded-t-[14px] rounded-b-[30px] bg-[#18181b]"
          style={{ top: POCKET_TOP, width: 300, height: 142, boxShadow: "0 18px 17px rgb(0 0 0 / 0.34)" }}
        >
          <PocketStitch />
          <div className="absolute top-[76px] left-6">
            <PocketLabel
              name={showMerchant ? merchant : labelCard.name}
              digits={showMerchant ? "" : labelCard.last4}
              dir={labelDir}
              reduced={reduced}
            />
          </div>
          <button
            type="button"
            data-action={showMerchant ? "done" : "pay"}
            onClick={() => {
              if (showMerchant) done();
              else if (stage === "rest" && !drag.current) pay(selectedId, 0, true);
            }}
            className="absolute top-[66px] right-5 h-[42px] w-[92px] rounded-[21px] outline-none focus-visible:shadow-[0_0_0_2px_#18181b,0_0_0_3.5px_white]"
          >
            <motion.span
              aria-hidden="true"
              className="absolute inset-0 rounded-[21px] bg-white"
              initial={false}
              animate={{
                opacity: showMerchant ? 0 : 1,
                scale: showMerchant ? (reduced ? 1 : 0.86) : armed && !reduced ? 0.94 : 1,
              }}
              transition={
                showMerchant
                  ? { duration: T_EXIT, ease: EASE_EXIT }
                  : armed
                    ? { duration: T_MICRO, ease: easeMicro }
                    : { duration: T_ENTER, ease: EASE_ENTER }
              }
            />
            <span
              className="absolute inset-0 flex items-center justify-center text-[15px] leading-[18px] font-semibold whitespace-nowrap text-[#09090b] tabular-nums"
              style={{ opacity: showMerchant ? 0 : 1, transition: `opacity var(${showMerchant ? "--dl-motion-exit" : "--dl-motion-enter"})` }}
              aria-hidden={showMerchant}
            >
              {payText}
            </span>
            <span
              className="absolute inset-y-0 right-1.5 flex items-center text-[15px] leading-[18px] font-medium whitespace-nowrap text-white"
              style={{ opacity: showMerchant ? 1 : 0, transition: `opacity var(${showMerchant ? "--dl-motion-enter" : "--dl-motion-exit"})` }}
              aria-hidden={!showMerchant}
            >
              Done
            </span>
          </button>
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
