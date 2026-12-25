"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_EXIT,
  EASE_PRESS,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  T_PRESS,
  T_TRAVEL,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type CardNetwork = "visa" | "mastercard" | "amex" | "discover";

export interface CardInkValue {
  /** Digits only. */
  number: string;
  name: string;
  /** `MM/YY`, as far as it is typed. */
  expiry: string;
  cvc: string;
  network: CardNetwork | null;
}

const NETWORK_NAME: Record<CardNetwork, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
};

export function detectNetwork(digits: string): CardNetwork | null {
  if (/^4/.test(digits)) return "visa";
  if (/^3[47]/.test(digits)) return "amex";
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/.test(digits)) return "mastercard";
  if (/^(6011|65|64[4-9])/.test(digits)) return "discover";
  return null;
}

export function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return digits.length > 0 && sum % 10 === 0;
}

const numberLength = (network: CardNetwork | null) => (network === "amex" ? 15 : 16);
const cvcLength = (network: CardNetwork | null) => (network === "amex" ? 4 : 3);
const groupsOf = (network: CardNetwork | null) => (network === "amex" ? [4, 6, 5] : [4, 4, 4, 4]);

export const INK_AT = 6;

export function formatExpiry(raw: string, prev: string) {
  let d = raw.replace(/\D/g, "");
  if (/^\s*\d{1,2}\s*\/\s*20\d{2}\s*$/.test(raw) || (d.length === 6 && !raw.includes("/"))) {
    d = d.slice(0, d.length - 4) + d.slice(-2);
  }
  d = d.slice(0, 4);
  if (d.length === 1 && Number(d) > 1) d = `0${d}`;
  const deleting = raw.length < prev.length;
  if (deleting && prev.endsWith("/") && !raw.includes("/")) d = d.slice(0, -1);
  if (d.length < 2) return d;
  if (d.length === 2) return deleting && !raw.includes("/") ? d : `${d}/`;
  return `${d.slice(0, 2)}/${d.slice(2)}`;
}

export function expiryValid(expiry: string, now = new Date()) {
  const m = /^(\d{2})\/(\d{2})$/.exec(expiry);
  if (!m) return false;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return false;
  const y = now.getFullYear();
  return year > y || (year === y && month >= now.getMonth() + 1);
}

interface Palette {
  ink: string;
  chip: string;
  chipLine: string;
}

const PALETTES: Record<CardNetwork, Palette> = {
  visa: { ink: "#2456c9", chip: "#cfe0ff", chipLine: "#8fb2f7" },
  mastercard: { ink: "#c4472a", chip: "#ffd9cd", chipLine: "#f3a48e" },
  amex: { ink: "#0d7f5c", chip: "#c4f2e1", chipLine: "#7fd0b3" },
  discover: { ink: "#7a49cf", chip: "#e6d9ff", chipLine: "#b99cf0" },
};

const CARD_W = 336;
const CARD_H = 204;
const CHIP = { x: 24, y: 24, w: 42, h: 32 };
const CHIP_CX = CHIP.x + CHIP.w / 2;
const CHIP_CY = CHIP.y + CHIP.h / 2;
const INK_R = Math.ceil(Math.hypot(CARD_W - CHIP_CX, CARD_H - CHIP_CY)) + 4;
const ROW_Y = 86;
const SLOT = 16;
const GAP = 11;
const ROW_X = 22;
const FIELD_Y = 154;
const NAME_X = 24;
const NAME_W = 164;
const EXPIRY_X = 196;
const CVC_X = 276;
const MAX_NAME = 22;
const BACK_ROW_END = ROW_X + 16 * SLOT + 3 * GAP;
const CLOSE_AFTER = 420;
const FLIP = T_TRAVEL * 2;
const INK_IN = T_TRAVEL * 2;
const INK_OUT = T_EXIT * 2;

function slotXs(groups: number[]) {
  const xs: number[] = [];
  let x = ROW_X;
  groups.forEach((size, g) => {
    if (g > 0) x += GAP;
    for (let i = 0; i < size; i++) {
      xs.push(x);
      x += SLOT;
    }
  });
  return xs;
}

const cubic = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;

type Field = "number" | "name" | "expiry" | "cvc";
type Tone = "base" | "ink";

function Chip({ fill, line }: { fill: string; line: string }) {
  return (
    <svg width={CHIP.w} height={CHIP.h} viewBox="0 0 42 32" fill="none" aria-hidden="true"
      className="absolute" style={{ left: CHIP.x, top: CHIP.y }}>
      <path d="M34 0H8C3.58172 0 0 3.58172 0 8V24C0 28.4183 3.58172 32 8 32H34C38.4183 32 42 28.4183 42 24V8C42 3.58172 38.4183 0 34 0Z" fill={fill} />
      <path d="M0 11H14M14 11V21M14 11V0M14 21H0M14 21V32M42 11H28M28 11V21M28 11V0M28 21H42M28 21V32" strokeWidth="1.5" stroke={line} />
    </svg>
  );
}

function toneClass(tone: Tone, filled: boolean, error: boolean) {
  if (tone === "ink") return error && filled ? "text-[#ffc4bd]" : filled ? "text-white" : "text-white/45";
  if (error && filled) return "text-dl-danger";
  return filled ? "text-dl-ink-primary" : "text-dl-hairline-strong";
}

function Slot({ x, char, tone, error, gone, reduced }: {
  x: number;
  char: string | undefined;
  tone: Tone;
  error: boolean;
  gone?: boolean;
  reduced: boolean;
}) {
  const [shown, setShown] = useState(char);
  const [seen, setSeen] = useState(char);
  if (char !== seen) {
    setSeen(char);
    if (char !== undefined) setShown(char);
  }
  const digit = useRef<HTMLSpanElement>(null);
  const zero = useRef<HTMLSpanElement>(null);
  const last = useRef(char);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = char;
    if (before === char) return;
    const d = digit.current;
    const z = zero.current;
    if (char !== undefined) {
      d?.animate?.(
        reduced
          ? { opacity: [0, 1] }
          : { opacity: [0, 1], transform: ["scale(1.32)", "scale(1)"] },
        { duration: T_PRESS * 1000, easing: cubic(EASE_PRESS) },
      );
      if (before === undefined) {
        z?.animate?.(
          reduced ? { opacity: [1, 0] } : { opacity: [1, 0], transform: ["scale(1)", "scale(0.72)"] },
          { duration: T_PRESS * 1000, easing: cubic(EASE_PRESS) },
        );
      }
      return;
    }
    z?.animate?.({ opacity: [0, 1] }, { duration: T_ENTER * 1000, easing: cubic(EASE_ENTER) });
    const out = d?.animate?.({ opacity: [1, 0] }, { duration: T_EXIT * 1000, easing: cubic(EASE_EXIT) });
    let live = true;
    const clear = () => { if (live) setShown(undefined); };
    if (out?.finished) out.finished.then(clear, () => {});
    else window.setTimeout(clear, 0);
    return () => { live = false; };
  }, [char, reduced]);

  const filled = char !== undefined;
  return (
    <span aria-hidden="true" data-slot={filled ? "filled" : "empty"}
      className="absolute top-0 flex h-[30px] w-4 items-center justify-center motion-safe:transition-[transform,opacity] duration-dl-travel ease-dl-travel"
      style={{ transform: `translateX(${x}px)`, opacity: gone ? 0 : 1 }}>
      <span ref={zero} className={cn("absolute", toneClass(tone, false, false))} style={{ opacity: filled ? 0 : 1 }}>0</span>
      <span ref={digit} className={cn("absolute", toneClass(tone, true, error))} style={{ opacity: filled ? 1 : 0 }}>
        {filled ? char : shown}
      </span>
    </span>
  );
}

function Caret({ tone, at, beat, height = 26, top = 2 }: { tone: Tone; at?: number; beat?: number; height?: number; top?: number }) {
  return (
    <span aria-hidden="true" data-caret=""
      className={cn("pointer-events-none absolute w-[2px] rounded-[1px]", tone === "ink" ? "bg-white" : "bg-dl-inverse",
        at !== undefined && "transition-transform motion-reduce:transition-none duration-dl-press ease-dl-press")}
      style={{ height, top, left: at === undefined ? -1 : 0, transform: at === undefined ? undefined : `translateX(${at}px)` }}>
      <span key={beat} className="block size-full rounded-[1px] [animation:dl-caret-blink_1.1s_linear_0.5s_infinite]" style={{ backgroundColor: "inherit" }} />
    </span>
  );
}

function Written({ text, sel, caret, tone }: { text: string; sel: number; caret: boolean; tone: Tone }) {
  if (!caret) return <>{text}</>;
  return (
    <>
      {text.slice(0, sel)}
      <span className="relative inline-block h-[21px] w-0 align-top">
        <Caret tone={tone} height={20} top={0.5} />
      </span>
      {text.slice(sel)}
    </>
  );
}

function DigitRow({ xs, digits, count, tone, error, shake, caretAt, reduced, className }: {
  xs: number[];
  digits: string;
  count: number;
  tone: Tone;
  error: boolean;
  shake: number;
  caretAt: number | null;
  reduced: boolean;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  useShake(row, shake, reduced);
  return (
    <div ref={row} aria-hidden="true" className={cn("absolute left-0 h-[30px] text-[22px] leading-[27px] font-semibold tabular-nums", className)}
      style={{ top: ROW_Y }}>
      {xs.map((x, i) => (
        <Slot key={i} x={x} char={digits[i]} tone={tone} error={error} gone={i >= count} reduced={reduced} />
      ))}
      {caretAt !== null && <Caret tone={tone} at={caretAt} beat={digits.length} />}
    </div>
  );
}

export interface CardInkProps {
  /** Every change, for the form around the card. Nothing typed is logged or stored here. */
  onChange?: (value: CardInkValue) => void;
  /** Once the number, name, expiry and CVC are all filled and valid. */
  onComplete?: (value: CardInkValue) => void;
  /** Prefix for the inputs' `name` attributes (`<prefix>-number`, ...). */
  name?: string;
  "aria-label"?: string;
  className?: string;
}

const inputClass =
  "absolute m-0 rounded-[10px] border-0 bg-transparent p-0 font-sans font-semibold text-transparent caret-transparent outline-none " +
  "selection:bg-transparent placeholder:text-transparent";

export function CardInk({
  onChange,
  onComplete,
  name = "cc",
  "aria-label": ariaLabel = "Payment card",
  className,
}: CardInkProps) {
  const id = useId();
  const reduced = useReducedMotion();
  const [number, setNumber] = useState("");
  const [holder, setHolder] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [active, setActive] = useState<Field | null>(null);
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState({ number: false, expiry: false });
  const [shakes, setShakes] = useState({ number: 0, expiry: 0 });
  const [focusRing, setFocusRing] = useState<Field | null>(null);
  const [said, setSaid] = useState("");

  const numberRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const expiryRef = useRef<HTMLInputElement>(null);
  const cvcRef = useRef<HTMLInputElement>(null);
  const inputOf = (field: Field) =>
    ({ number: numberRef, name: nameRef, expiry: expiryRef, cvc: cvcRef })[field].current;
  const closeTimer = useRef(0);
  const tabAt = useRef(0);

  const network = detectNetwork(number);
  const inked = network !== null && number.length >= INK_AT;
  const [palette, setPalette] = useState<Palette>(PALETTES.visa);
  if (inked && PALETTES[network] !== palette) setPalette(PALETTES[network]);
  const max = numberLength(network);
  const cvcMax = cvcLength(network);
  const xs = slotXs(groupsOf(network));
  const groups16 = slotXs([4, 4, 4, 4]);
  const rowXs = xs.length < 16 ? [...xs, groups16[15]] : xs;
  const backXs = Array.from({ length: 4 }, (_, i) => BACK_ROW_END - (cvcMax - i) * SLOT);

  const latest = useRef({ onChange, onComplete });
  useEffect(() => { latest.current = { onChange, onComplete }; });
  const reported = useRef("");
  const completed = useRef(false);
  useEffect(() => {
    const key = JSON.stringify([number, holder, expiry, cvc]);
    if (key === reported.current) return;
    reported.current = key;
    const v = { number, name: holder, expiry, cvc, network: detectNetwork(number) };
    latest.current.onChange?.(v);
    const done = number.length === numberLength(v.network) && luhn(number) && holder.trim() !== "" &&
      expiryValid(expiry) && cvc.length === cvcLength(v.network);
    if (done && !completed.current) latest.current.onComplete?.(v);
    completed.current = done;
  }, [number, holder, expiry, cvc]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useEffect(() => {
    const note = (e: globalThis.KeyboardEvent) => { if (e.key === "Tab" && e.isTrusted) tabAt.current = Date.now(); };
    window.addEventListener("keydown", note, true);
    return () => window.removeEventListener("keydown", note, true);
  }, []);

  useLayoutEffect(() => {
    if (!active) return;
    const input = inputOf(active);
    if (input && document.activeElement === input && input.selectionStart !== sel) {
      const at = Math.min(sel, input.value.length);
      input.setSelectionRange(at, at);
    }
  });

  const focused = (field: Field) => document.activeElement === inputOf(field);

  function advance(from: Field, to: Field, event: SyntheticEvent) {
    const next = inputOf(to);
    if (event.nativeEvent.isTrusted && focused(from) && next) {
      tabAt.current = 0;
      next.focus({ preventScroll: true });
    }
    setActive(to);
    setSel(next?.value.length ?? 0);
    if (to === "cvc") openBack();
  }

  function openBack() {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  }
  function closeBack(after = 0) {
    window.clearTimeout(closeTimer.current);
    if (after) closeTimer.current = window.setTimeout(() => setOpen(false), after);
    else setOpen(false);
  }

  function onNumber(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    let digits = raw.replace(/\D/g, "");
    const len = numberLength(detectNetwork(digits));
    digits = digits.slice(0, len);
    const at = focused("number") && e.target.selectionStart !== null
      ? Math.min(raw.slice(0, e.target.selectionStart).replace(/\D/g, "").length, digits.length)
      : digits.length;
    setNumber(digits);
    const net = detectNetwork(digits);
    if (net && digits.length >= INK_AT && !inked) setSaid(`${NETWORK_NAME[net]} card`);
    setActive("number");
    setSel(at);
    setErrors(s => ({ ...s, number: false }));
    if (digits.length === len && digits.length > number.length) {
      if (!luhn(digits)) {
        setErrors(s => ({ ...s, number: true }));
        setShakes(s => ({ ...s, number: s.number + 1 }));
        setSaid("Check the card number");
      } else if (at === len) {
        advance("number", "name", e);
      }
    }
  }

  function onName(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.value.replace(/\s+/g, " ").replace(/^\s/, "").slice(0, MAX_NAME);
    setHolder(next);
    setActive("name");
    setSel(focused("name") ? Math.min(e.target.selectionStart ?? next.length, next.length) : next.length);
  }

  function onExpiry(e: ChangeEvent<HTMLInputElement>) {
    const next = formatExpiry(e.target.value, expiry);
    setExpiry(next);
    setActive("expiry");
    setSel(next.length);
    setErrors(s => ({ ...s, expiry: false }));
    if (next.length === 5 && expiry.length < 5) {
      if (!expiryValid(next)) {
        setErrors(s => ({ ...s, expiry: true }));
        setShakes(s => ({ ...s, expiry: s.expiry + 1 }));
        setSaid("Check the expiry date");
      } else {
        advance("expiry", "cvc", e);
      }
    }
  }

  function onCvc(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.value.replace(/\D/g, "").slice(0, cvcMax);
    setCvc(next);
    setActive("cvc");
    setSel(next.length);
    if (next.length === cvcMax) {
      closeBack(CLOSE_AFTER);
    } else {
      openBack();
    }
  }

  const fieldOf = (el: HTMLInputElement) => el.dataset.field as Field;
  function onFocus(e: SyntheticEvent<HTMLInputElement>) {
    const field = fieldOf(e.currentTarget);
    setActive(field);
    setSel(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
    setFocusRing(Date.now() - tabAt.current < 400 ? field : null);
    if (field === "cvc") openBack();
  }
  function onBlur(e: SyntheticEvent<HTMLInputElement>) {
    const field = fieldOf(e.currentTarget);
    setActive(a => (a === field ? null : a));
    setFocusRing(f => (f === field ? null : f));
    if (field === "cvc") closeBack();
  }
  function onSelect(e: SyntheticEvent<HTMLInputElement>) {
    if (document.activeElement !== e.currentTarget) return;
    setSel(e.currentTarget.selectionStart ?? 0);
  }

  function onNumberPointerUp(e: ReactPointerEvent<HTMLInputElement>) {
    if (!e.isTrusted) return;
    const input = e.currentTarget;
    const rect = input.getBoundingClientRect();
    const scale = input.offsetWidth ? rect.width / input.offsetWidth : 1;
    const x = (e.clientX - rect.left) / scale + input.offsetLeft;
    let best = 0;
    for (let i = 0; i <= number.length; i++) {
      const edge = i < max ? xs[i] : xs[max - 1] + SLOT;
      const bestEdge = best < max ? xs[best] : xs[max - 1] + SLOT;
      if (Math.abs(edge - x) < Math.abs(bestEdge - x)) best = i;
    }
    input.setSelectionRange(best, best);
    setSel(best);
  }

  function onCvcKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && e.nativeEvent.isTrusted && open) {
      e.preventDefault();
      closeBack();
    }
  }

  function onCvcSlot(e: ReactMouseEvent) {
    if (e.isTrusted) cvcRef.current?.focus({ preventScroll: true });
    setActive("cvc");
    setSel(cvc.length);
    openBack();
  }

  function keepFocus(e: ReactMouseEvent) {
    if (e.target !== cvcRef.current) e.preventDefault();
  }

  function onBack(e: ReactMouseEvent) {
    if (e.isTrusted && e.target !== cvcRef.current) cvcRef.current?.focus({ preventScroll: true });
  }

  function reset() {
    window.clearTimeout(closeTimer.current);
    setNumber("");
    setHolder("");
    setExpiry("");
    setCvc("");
    setActive(null);
    setSel(0);
    setOpen(false);
    setErrors({ number: false, expiry: false });
    setFocusRing(null);
  }

  const numberCaret = active === "number" && !open
    ? (sel < max ? xs[sel] + 1 : xs[max - 1] + SLOT)
    : null;
  const backCaret = active === "cvc" && open
    ? (sel < cvcMax ? backXs[sel] + 1 : backXs[cvcMax - 1] + SLOT)
    : null;

  function front(tone: Tone) {
    return (
      <>
        <Chip fill={tone === "ink" ? palette.chip : "var(--dl-border-hairline)"} line={tone === "ink" ? palette.chipLine : "var(--dl-border-strong)"} />
        <DigitRow xs={rowXs} digits={number} count={max} tone={tone} error={errors.number} shake={shakes.number}
          caretAt={numberCaret} reduced={reduced} />
        <div aria-hidden="true" className="absolute whitespace-pre text-[17px] leading-[21px] font-semibold tabular-nums" style={{ left: 0, top: FIELD_Y, width: CARD_W }}>
          <span className={cn("absolute overflow-hidden", toneClass(tone, holder !== "", false))} style={{ left: NAME_X, maxWidth: NAME_W }}>
            {holder === "" ? (
              <>{active === "name" && <span className="relative inline-block h-[21px] w-0 align-top"><Caret tone={tone} height={20} top={0.5} /></span>}Name</>
            ) : (
              <Written text={holder} sel={sel} caret={active === "name"} tone={tone} />
            )}
          </span>
          <Shaker shake={shakes.expiry} reduced={reduced} className="absolute" style={{ left: EXPIRY_X }}>
            <span className={toneClass(tone, true, errors.expiry)}>
              <Written text={expiry} sel={Math.min(sel, expiry.length)} caret={active === "expiry"} tone={tone} />
            </span>
            <span className={toneClass(tone, false, false)}>{"MM/YY".slice(expiry.length)}</span>
          </Shaker>
          <span className={cn("absolute", toneClass(tone, cvc !== "", false))} style={{ left: CVC_X }}>
            {cvc === "" ? "CVC" : "•".repeat(cvc.length)}
          </span>
        </div>
      </>
    );
  }

  function back(tone: Tone) {
    return (
      <>
        <span aria-hidden="true" className={cn("absolute inset-x-0", tone === "ink" ? "bg-black/35" : "bg-dl-inverse")}
          style={{ top: 24, height: 40 }} />
        <DigitRow xs={backXs} digits={cvc} count={cvcMax} tone={tone} error={false} shake={0}
          caretAt={backCaret} reduced={reduced} />
      </>
    );
  }

  const inkLayer = (cx: number, children: ReactNode) => (
    <div aria-hidden="true" data-ink={inked ? "on" : "off"} className="pointer-events-none absolute inset-0"
      style={{
        backgroundColor: palette.ink,
        clipPath: `circle(${inked || reduced ? INK_R : 0}px at ${cx}px ${CHIP_CY}px)`,
        opacity: reduced ? (inked ? 1 : 0) : 1,
        transition: reduced
          ? `opacity ${(inked ? T_ENTER : T_EXIT) * 1000}ms ${cubic(inked ? EASE_ENTER : EASE_EXIT)}`
          : `clip-path ${(inked ? INK_IN : INK_OUT) * 1000}ms ${cubic(inked ? EASE_TRAVEL : EASE_EXIT)}`,
      }}>
      {children}
    </div>
  );

  const faceClass = "absolute inset-0 overflow-hidden rounded-[24px] [backface-visibility:hidden] shadow-[0_18px_34px_rgb(0_0_0/0.18)]";
  const fade = (shown: boolean) => reduced
    ? { opacity: shown ? 1 : 0, transition: `opacity ${T_ENTER * 1000}ms ${cubic(EASE_ENTER)}` }
    : undefined;
  const ring = (field: Field, x: number, y: number, w: number, h: number) =>
    focusRing === field && active === field && (
      <span aria-hidden="true" data-focus-ring="" className="pointer-events-none absolute rounded-[10px]"
        style={{ left: x, top: y, width: w, height: h, boxShadow: inked ? "0 0 0 1.5px rgb(255 255 255 / 0.9)" : "var(--dl-focus-ring)" }} />
    );

  return (
    <div data-card-ink="" role="group" aria-label={ariaLabel} onReset={reset}
      className={cn("relative font-sans [perspective:1100px]", className)}
      style={{ width: CARD_W, height: CARD_H }}>
      <div data-side={open ? "back" : "front"} className="relative size-full [transform-style:preserve-3d]"
        style={{
          transform: !reduced && open ? "rotateY(180deg)" : "rotateY(0deg)",
          transition: reduced ? undefined : `transform ${FLIP * 1000}ms ${cubic(EASE_TRAVEL)}`,
        }}>
        <div className={cn(faceClass, open && reduced && "pointer-events-none")} style={fade(!open)}>
          <div aria-hidden="true" className="absolute inset-0 rounded-[24px] border border-[#09090b0d] bg-dl-canvas">{front("base")}</div>
          {inkLayer(CHIP_CX, front("ink"))}
          <input ref={numberRef} data-field="number" id={`${id}-number`} name={`${name}-number`}
            type="text" inputMode="numeric" autoComplete="cc-number" aria-label="Card number" maxLength={23}
            aria-invalid={errors.number || undefined} spellCheck={false}
            value={number} onChange={onNumber} onFocus={onFocus} onBlur={onBlur}
            onSelect={onSelect} onPointerUp={onNumberPointerUp}
            className={cn(inputClass, "text-[22px]")} style={{ left: 14, top: ROW_Y - 6, width: 306, height: 42 }} />
          <input ref={nameRef} data-field="name" id={`${id}-name`} name={`${name}-name`}
            type="text" autoComplete="cc-name" aria-label="Name on card" maxLength={MAX_NAME} spellCheck={false}
            autoCapitalize="words" value={holder} onChange={onName} onFocus={onFocus} onBlur={onBlur}
            onSelect={onSelect}
            className={cn(inputClass, "text-[17px] leading-[21px] tabular-nums px-2 py-2")}
            style={{ left: NAME_X - 8, top: FIELD_Y - 8, width: NAME_W + 16, height: 37 }} />
          <input ref={expiryRef} data-field="expiry" id={`${id}-expiry`} name={`${name}-exp`}
            type="text" inputMode="numeric" autoComplete="cc-exp" aria-label="Expiry date, MM/YY" placeholder="MM/YY"
            maxLength={7} aria-invalid={errors.expiry || undefined} spellCheck={false}
            value={expiry} onChange={onExpiry} onFocus={onFocus} onBlur={onBlur}
            onSelect={onSelect}
            className={cn(inputClass, "text-[17px] leading-[21px] tabular-nums px-2 py-2")}
            style={{ left: EXPIRY_X - 8, top: FIELD_Y - 8, width: 80, height: 37 }} />
          <div aria-hidden="true" onClick={onCvcSlot}
            className="absolute cursor-text rounded-[10px]" style={{ left: CVC_X - 8, top: FIELD_Y - 8, width: CARD_W - CVC_X, height: 37 }} />
          {ring("number", 14, ROW_Y - 6, 306, 42)}
          {ring("name", NAME_X - 8, FIELD_Y - 8, NAME_W + 16, 37)}
          {ring("expiry", EXPIRY_X - 8, FIELD_Y - 8, 80, 37)}
        </div>
        <div className={cn(faceClass, !open && reduced && "pointer-events-none")} onClick={onBack} onMouseDown={keepFocus}
          style={{ transform: reduced ? undefined : "rotateY(180deg)", ...(fade(open) ?? {}) }}>
          <div aria-hidden="true" className="absolute inset-0 rounded-[24px] border border-[#09090b0d] bg-dl-canvas">{back("base")}</div>
          {inkLayer(CARD_W - CHIP_CX, back("ink"))}
          <input ref={cvcRef} data-field="cvc" id={`${id}-cvc`} name={`${name}-csc`}
            type="text" inputMode="numeric" autoComplete="cc-csc" aria-label="Security code" maxLength={4}
            spellCheck={false} value={cvc} onChange={onCvc} onFocus={onFocus} onBlur={onBlur}
            onKeyDown={onCvcKey}
            className={cn(inputClass, "text-[22px]")}
            style={{ left: backXs[0] - 8, top: ROW_Y - 6, width: cvcMax * SLOT + 16, height: 42 }} />
          {ring("cvc", backXs[0] - 8, ROW_Y - 6, cvcMax * SLOT + 16, 42)}
        </div>
      </div>
      <span className="sr-only" aria-live="polite">{said}</span>
      <style>{`
        [data-card-ink] input:-webkit-autofill,
        [data-card-ink] input:autofill {
          -webkit-text-fill-color: transparent;
          caret-color: transparent;
          transition: background-color 100000s, color 100000s;
        }
      `}</style>
    </div>
  );
}

function useShake(el: { current: HTMLElement | null }, shake: number, reduced: boolean) {
  const shook = useRef(shake);
  useEffect(() => {
    if (shake === shook.current) return;
    shook.current = shake;
    if (reduced) return;
    el.current?.animate?.(
      { transform: ["translateX(0)", "translateX(-6px)", "translateX(5px)", "translateX(-3px)", "translateX(2px)", "translateX(0)"] },
      { duration: T_TRAVEL * 1300, easing: "ease-out" },
    );
  }, [el, shake, reduced]);
}

function Shaker({ shake, reduced, className, style, children }: {
  shake: number;
  reduced: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const el = useRef<HTMLSpanElement>(null);
  useShake(el, shake, reduced);
  return <span ref={el} className={cn("inline-block", className)} style={style}>{children}</span>;
}
