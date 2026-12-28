"use client";

import { ArrowUp } from "lucide-react";
import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from "react";
import { T_ENTER, T_EXIT, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export type PeelTip = { key: string; shift?: boolean; text: string };
export type TipPeelProps = { tips: readonly PeelTip[]; onClose?: () => void; onChange?: (index: number) => void };

const width = 280;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
type Fold = { x: number; y: number; at: number };

function crease(x: number, y: number, h: number) {
  const length = Math.hypot(x, y) || 1;
  const a = x / length,
    b = y / length,
    m = width - x / 2,
    n = h - y / 2;
  const reach = 2 * (width + h);
  function half(sign: number) {
    const point = (u: number, v: number) => `${m + reach * (a * u - b * v)}px ${n + reach * (b * u + a * v)}px`;
    return `polygon(${point(0, -1)},${point(sign, -1)},${point(sign, 1)},${point(0, 1)})`;
  }
  const d = 2 * (a * m + b * n);
  return {
    front: half(-1),
    back: half(1),
    transform: `matrix(${1 - 2 * a * a},${-2 * a * b},${-2 * a * b},${1 - 2 * b * b},${a * d},${b * d})`,
  };
}

function Content({ tip, down = false }: { tip: PeelTip; down?: boolean }) {
  const cap =
    "flex min-w-[52px] h-[52px] items-center justify-center rounded-[16px] bg-dl-ink-primary px-2 text-dl-ink-inverse transition-transform duration-dl-press ease-dl-press motion-reduce:transition-none";
  return (
    <div className="p-7 pb-[26px] font-semibold text-dl-ink-primary">
      <div className="mb-6 flex gap-1.5">
        {tip.shift && (
          <span className={cap + " " + (down ? "motion-safe:translate-y-1" : "")}>
            <ArrowUp size={22} />
          </span>
        )}
        <span
          className={
            cap +
            " max-w-full font-sans " +
            (tip.shift ? "text-xl" : "text-2xl") +
            (down ? " motion-safe:translate-y-1 motion-safe:scale-95 opacity-80" : "")
          }
        >
          {tip.key}
        </span>
      </div>
      <p className="text-[20px] leading-[27px] tracking-[-0.4px] [overflow-wrap:anywhere]">{tip.text}</p>
    </div>
  );
}

export function TipPeel({ tips, onChange, onClose }: TipPeelProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const active = useRef<null | { cancel: () => void }>(null);
  const suppress = useRef(false);
  const position = useMotionValue(0);
  const [pose, setPose] = useState(0);
  useMotionValueEvent(position, "change", setPose);
  const goal = useRef(0);
  const turningPage = useRef(false);
  const [index, setIndex] = useState(0);
  const [anchor, setAnchor] = useState<Fold>({ x: 0, y: 0, at: 0 });
  const [height, setHeight] = useState(184);
  const [closed, setClosed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const timer = useRef<number>(undefined);
  const count = tips.length;
  const wrap = (i: number) => ((i % count) + count) % count;
  const current = tips[wrap(index)];

  function settle(destination: number, velocity = 0, turning = false) {
    position.stop();
    turningPage.current = false;
    const delta = destination - position.get();
    const distance = Math.abs(delta);
    if (!distance) return;
    if (turning && !reduced) {
      const duration = (T_TRAVEL + T_ENTER) * Math.min(1, Math.sqrt(distance / 0.54));
      const slope = Math.min(2, Math.max(0, (velocity * duration) / delta));
      turningPage.current = true;
      animate(position, destination, {
        onComplete: () => {
          turningPage.current = false;
        },
        duration,
        ease: (u) => u * u * (3 - 2 * u) + slope * u * (1 - u) ** 2,
      });
      return;
    }
    animate(
      position,
      destination,
      reduced
        ? { duration: T_EXIT }
        : {
            type: "spring",
            visualDuration: T_TRAVEL * Math.min(1, Math.sqrt(distance) + 0.25),
            bounce: 0,
            velocity,
          },
    );
  }
  function turn(direction: number, velocity = 0) {
    window.clearTimeout(timer.current);
    setPressed(false);
    goal.current += direction;
    setIndex(goal.current);
    settle(goal.current, velocity, true);
    onChange?.(wrap(goal.current));
  }
  function hint(show: boolean) {
    if (active.current || reduced) return;
    if (turningPage.current) return;
    position.stop();
    const p = position.get();
    if (show && p === goal.current) setAnchor({ x: 36, y: 36, at: goal.current + 0.056 });
    animate(position, goal.current + (show ? 0.056 : 0), { duration: T_PRESS, ease: easeMicro });
  }

  function begin(event: ReactPointer<HTMLButtonElement>) {
    if (event.button !== 0 || active.current) return;
    window.clearTimeout(timer.current);
    setPressed(false);
    const { clientX, clientY, pointerId, isTrusted, currentTarget: button } = event;
    const box = root.current!.getBoundingClientRect();
    const scale = box.width / width || 1;
    const h = root.current!.offsetHeight || 184;
    const startX = box.width ? (box.right - clientX) / scale : 0;
    const startY = box.height ? (box.bottom - clientY) / scale : 0;
    const events = new AbortController();
    const options = { signal: events.signal, capture: true };
    let interrupted: number | undefined;
    let moved = false,
      progress = 0,
      speed = 0,
      last = event.timeStamp;
    suppress.current = false;
    const matches = (e: PointerEvent) => e.pointerId === pointerId && e.isTrusted === isTrusted;
    function move(e: PointerEvent) {
      if (!matches(e)) return;
      if (isTrusted && !e.buttons) {
        finish(e);
        return;
      }
      if (!moved && Math.hypot(clientX - e.clientX, clientY - e.clientY) < 4) return;
      moved = true;
      const x = width * clamp(((box.width ? box.right : clientX) - e.clientX) / scale / width);
      const y = h * clamp(((box.height ? box.bottom : clientY) - e.clientY) / scale / h);
      const next = Math.max((x - startX) / (width - startX), (y - startY) / (h - startY), 0);
      speed = ((next - progress) * 1000) / Math.max(8, e.timeStamp - last);
      progress = next;
      last = e.timeStamp;
      if (reduced) return;
      position.stop();
      if (turningPage.current) interrupted = position.get();
      turningPage.current = false;
      const at = goal.current + 0.46 * progress;
      const carry = interrupted === undefined ? 0 : 1 - clamp(progress * 4);
      const nextPose = at + ((interrupted ?? at) - at) * carry;
      setHeight(h);
      if (nextPose >= goal.current) setAnchor({ x, y, at });
      position.set(nextPose);
    }
    function end(commit: boolean) {
      events.abort();
      active.current = null;
      suppress.current = true;
      if (button.hasPointerCapture?.(pointerId)) button.releasePointerCapture(pointerId);
      if (commit) turn(1, Math.min(3, Math.max(0, speed * 0.46)));
      else settle(goal.current, Math.max(-3, Math.min(1, speed * 0.46)));
    }
    function finish(e: PointerEvent) {
      if (!matches(e)) return;
      if (e.timeStamp - last > 90) speed = 0;
      end(
        e.type !== "pointercancel" &&
          ((!moved && e.type === "pointerup") || progress > 0.5 || (progress > 0.14 && speed > 2.5)),
      );
    }
    const cancel = () => {
      speed = 0;
      end(false);
    };
    active.current = { cancel };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", finish, options);
    window.addEventListener("pointercancel", finish, options);
    window.addEventListener("blur", cancel, { signal: events.signal });
    button.addEventListener("lostpointercapture", finish, options);
    if (isTrusted) {
      button.setPointerCapture(pointerId);
      window.addEventListener(
        "keydown",
        (e) => {
          if (!e.defaultPrevented && e.key === "Escape" && e.isTrusted) {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        },
        options,
      );
    }
  }
  function dismiss() {
    if (active.current) active.current.cancel();
    else {
      window.clearTimeout(timer.current);
      position.stop();
      setClosed(true);
      onClose?.();
    }
  }
  const shortcut = (e: KeyboardEvent) => {
    if (e.isTrusted && e.key === "Escape" && root.current?.contains(document.activeElement)) {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
      return;
    }
    if (
      !e.isTrusted ||
      e.repeat ||
      e.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      document.hidden ||
      active.current ||
      pressed ||
      !current
    )
      return;
    if (
      e.target instanceof Element &&
      e.target.closest('input,textarea,select,[contenteditable],[role="textbox"]')
    )
      return;
    if (e.key.toLowerCase() !== current.key.toLowerCase() || e.shiftKey !== !!current.shift) return;
    setPressed(true);
    timer.current = window.setTimeout(() => turn(1), T_PRESS * 1000);
  };
  const latest = useRef(shortcut);
  useEffect(() => {
    latest.current = shortcut;
  });
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [closed, count]);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const key = (e: KeyboardEvent) => latest.current(e);
    const observer = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) window.addEventListener("keydown", key, true);
      else window.removeEventListener("keydown", key, true);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", key, true);
    };
  }, [closed, count]);
  useEffect(
    () => () => {
      active.current?.cancel();
      position.stop();
      window.clearTimeout(timer.current);
    },
    [position],
  );

  if (!current || closed) return null;
  const page = Math.floor(pose);
  const t = pose - page;
  const pull = clamp(t / 0.46);
  const fraction = anchor.at - page;
  const custom = fraction > 0 && fraction <= 0.460001;
  const ratio = custom ? Math.min(1, t / fraction) : 0;
  const follow = custom ? clamp((t - fraction) / Math.max(0.001, 0.46 - fraction)) : 0;
  const x = custom ? anchor.x * ratio + Math.max(0, width * 0.68 - anchor.x) * follow : width * 0.68 * pull;
  const y = custom ? anchor.y * ratio + Math.max(0, 150 - anchor.y) * follow : Math.min(height, 170) * pull;
  const behind = !reduced && t >= 0.72;
  const out = reduced ? 0 : clamp((t - 0.46) / 0.26);
  const back = reduced ? 0 : clamp((t - 0.72) / 0.28);
  const lift = Math.sin(((out - back) * Math.PI) / 2);
  const tilt = Math.acos(Math.min(1, 36 / height)) * lift;
  const offset = -(height / 2) * (1 - Math.cos(tilt)) - 42 * lift + 16 * back;
  const curl = 1 - clamp(out / 0.85);
  const fold = !reduced && t > 0 && curl > 0 ? crease(x * curl, y * curl, height) : null;
  const rise = reduced ? 1 : clamp(t / 0.64);
  const shadow = "drop-shadow(0 18px 17px #0000002e)";
  const paper = "absolute inset-0 rounded-[28px] bg-dl-canvas shadow-[inset_0_0_0_1px_rgb(var(--dl-shadow-ink)/0.05)]";
  return (
    <div
      className="relative mb-4 w-[280px] select-none"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          active.current?.cancel();
          turn(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <div role="status" aria-atomic="true" className="sr-only">
        {current.text}
      </div>
      <div aria-hidden="true" className="pointer-events-none isolate grid">
        {tips.map((tip, i) => (
          <div key={i} className="invisible col-start-1 row-start-1">
            <Content tip={tip} />
          </div>
        ))}
        {reduced && (
          <div
            className={paper}
            style={{ transform: "translateY(16px) scaleX(.914286)", opacity: 0.7, filter: shadow }}
          />
        )}
        <div
          key={Math.abs((page + 1) % 2)}
          data-sheet={wrap(page + 1)}
          className="absolute inset-0"
          style={{
            transform: `translateY(${16 * (1 - rise)}px)`,
            opacity: 0.7 + 0.3 * rise,
            filter: shadow,
            zIndex: behind ? 1 : 0,
          }}
        >
          <div className={paper} style={{ transform: `scaleX(${0.914286 + 0.085714 * rise})` }} />
          <div className="relative" style={{ opacity: rise }}>
            <Content tip={tips[wrap(page + 1)]} />
          </div>
        </div>
        <div
          key={Math.abs(page % 2)}
          data-sheet={wrap(page)}
          className="absolute inset-0"
          style={{
            zIndex: behind ? 0 : 1,
            opacity: reduced ? 1 - t : 1 - 0.3 * back,
            transform: reduced ? "none" : `translate(${-18 * lift}px,${offset}px) perspective(700px) rotateX(${tilt}rad)`,
            filter: shadow,
          }}
        >
          <div className={paper} style={{ clipPath: fold?.front, transform: `scaleX(${1 - 0.085714 * back})` }}>
            <div style={{ opacity: 1 - clamp(back * 4) }}>
              <Content tip={tips[wrap(page)]} down={pressed && page === index} />
            </div>
          </div>
          {fold && (
            <div className="absolute inset-0 drop-shadow-md">
              <div
                className="absolute inset-0 origin-top-left rounded-[28px] bg-dl-hairline-strong"
                style={{ clipPath: fold.back, transform: fold.transform }}
              />
            </div>
          )}
        </div>
      </div>
      <button
        type="button"
        aria-label="Next tip"
        className="dl-focus-ring absolute right-0 bottom-0 size-16 touch-none cursor-grab rounded-[24px] active:cursor-grabbing"
        onPointerEnter={() => hint(true)}
        onPointerLeave={() => hint(false)}
        onPointerDown={begin}
        onClick={(e) => {
          if (!suppress.current || !e.detail || !e.isTrusted) turn(1);
          suppress.current = false;
        }}
      />
    </div>
  );
}
