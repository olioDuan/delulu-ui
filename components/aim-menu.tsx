"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import { T_ENTER, T_EXIT, T_TRAVEL, travelEase } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { ActionFace, useFeedback, type Action } from "./aim-menu/feedback";
import {
  mix,
  pull,
  rounded,
  tween,
  type Box,
  type Point,
} from "./aim-menu/outline";

export type AimMenuItem = Action & { items?: readonly Action[] };
export interface AimMenuProps {
  items: readonly AimMenuItem[];
  initialId?: string;
  onSelect?: (id: string) => void;
  "aria-label": string;
}

const row = (main: number, child = -1): Box => ({
  x: child < 0 ? 75 : 266,
  y: 28 + 40 * (main + Math.max(0, child)),
  w: child < 0 ? 134 : 124,
  h: 36,
});
const origin = (b: Box) => ({ x: b.x + b.w / 2 - 17, y: b.y });
const toward = (a: Point, b: Point, t: number) => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
});

export function AimMenu({
  items,
  initialId,
  onSelect,
  "aria-label": name,
}: AimMenuProps) {
  const initial = Math.max(
    0,
    items.findIndex((item) => item.id === initialId),
  );
  const [active, setActive] = useState({ main: initial, child: -1 });
  const { elapsed, play, settle, announcement } = useFeedback();
  const { main, child } = active;

  const menuId = useId();
  const reduced = useReducedMotion();
  const host = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLDivElement>(null);
  const motion = useRef({
    box: row(initial),
    frame: 0,
    timer: 0,
    last: null as Point | null,
    tip: null as Point | null,
    target: null as Point | null,
    tracking: false,
    current: active,
  });
  useEffect(() => {
    const m = motion.current;
    return () => {
      cancelAnimationFrame(m.frame);
      window.clearTimeout(m.timer);
    };
  }, []);

  function animate(seconds: number, draw: (t: number) => void) {
    const m = motion.current;
    cancelAnimationFrame(m.frame);
    if (reduced) {
      draw(1);
      return;
    }
    const start = performance.now();
    function frame(now: number) {
      const t = Math.min(1, Math.max(0, (now - start) / (seconds * 1000)));
      draw(t);
      if (t < 1) m.frame = requestAnimationFrame(frame);
    }
    frame(start);
  }

  function paint(path: string) {
    if (ink.current) ink.current.style.clipPath = 'path("' + path + '")';
  }

  function select(i: number, j = -1, arriving = false) {
    const m = motion.current;
    window.clearTimeout(m.timer);
    const same = m.current.main === i && m.current.child === j;
    if (same && !m.tracking) return;
    const from = m.box,
      tip = m.tip,
      dest = row(i, j);
    m.tracking = false;
    if (!same) settle(m.current.main !== i);
    m.current = { main: i, child: j };
    setActive(m.current);
    if (arriving && tip && j >= 0 && !reduced) {
      const seed = { ...tip, w: 22, h: 22 };
      m.tip = null;
      animate(T_ENTER, (t) => {
        const p = 1 - (1 - t) ** 3;
        m.box = tween(seed, dest, p);
        const retreat = Math.min(1, (t * T_ENTER) / T_EXIT);
        const recoil = Math.min(1, retreat / 0.65);
        const end = toward(tip, origin(from), 1 - (1 - recoil) ** 2);
        const root =
          recoil < 1
            ? pull(from, end, 11 * Math.max(0, 1 - recoil * 8))
            : rounded({ ...from, h: (from.h * (1 - retreat)) / 0.35 });
        paint((retreat < 1 ? root : "") + rounded(m.box));
      });
      return;
    }
    animate(tip ? T_EXIT : T_TRAVEL, (t) => {
      const p = travelEase(t);
      m.box = tween(from, dest, p);
      m.tip =
        tip && t < 1 ? toward(tip, origin(m.box), 1 - (1 - t) ** 3) : null;
      paint(m.tip ? pull(m.box, m.tip) : rounded(m.box));
    });
  }

  function stretch(point: Point, index: number, over: number) {
    const m = motion.current;
    window.clearTimeout(m.timer);
    m.timer = window.setTimeout(() => select(over < 0 ? index : over), 300);
    m.target = point;
    if (m.tracking && m.frame) return;
    const attached = m.tracking;
    m.tracking = true;
    if (reduced) return;
    cancelAnimationFrame(m.frame);
    const from = m.box;
    const start = performance.now();
    let last = start - 16;
    function follow(now: number) {
      if (!m.tracking || !m.target) return;
      const dt = Math.max(1, now - last);
      last = now;
      m.box = tween(
        from,
        row(index),
        Math.min(1, Math.max(0, (now - start) / 100)),
      );
      const d = Math.hypot(
        m.target.x - (m.tip?.x ?? point.x),
        m.target.y - (m.tip?.y ?? point.y),
      );
      const lag = Math.min(8, d * Math.exp(-dt / 32));
      m.tip = toward(m.tip ?? point, m.target, d ? 1 - lag / d : 1);
      paint(
        pull(
          m.box,
          m.tip,
          11 *
            Math.min(1, (attached ? 1 : 0.45) + Math.max(0, now - start) / 100),
        ),
      );
      if (lag > 0.05 || now - start < 100)
        m.frame = requestAnimationFrame(follow);
      else m.frame = 0;
    }
    follow(start);
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "touch") return;
    const m = motion.current,
      rect = e.currentTarget.getBoundingClientRect();
    const scale = 336 / (rect.width || 336);
    const x = (e.clientX - rect.left) * scale,
      y = (e.clientY - rect.top) * scale;
    const previous = m.last;
    m.last = { x, y };
    const { main: i, child: j } = m.current;
    const branch = items[i]?.items;
    const index = Math.floor((y - 8) / 40);
    const over = x < 150 && index >= 0 && index < items.length ? index : -1;
    if (branch?.length && x >= 196 && index >= i && index < i + branch.length) {
      if (j < 0 && previous && previous.x < 196 && !reduced && !m.tip) {
        m.tip = {
          x: 196,
          y: mix(previous.y, y, (196 - previous.x) / (x - previous.x)),
        };
      }
      select(i, index - i, true);
    } else if (over === i) {
      select(i);
    } else if (
      branch?.length &&
      j < 0 &&
      x < 196 &&
      previous &&
      x >= previous.x &&
      (m.tracking || x > previous.x)
    ) {
      stretch({ x, y }, i, over);
    } else if (over >= 0) select(over);
    else if (m.tracking && previous && x < previous.x) select(i);
  }
  function leave() {
    const m = motion.current;
    m.last = null;
    settle(false);
    if (!host.current?.contains(document.activeElement)) select(initial);
    else select(m.current.main, m.current.child);
  }
  function key(e: KeyboardEvent<HTMLButtonElement>, i: number, j: number) {
    const sub = j >= 0,
      count = sub ? items[i].items!.length : items.length;
    let n = sub ? j : i,
      next = sub;
    switch (e.key) {
      case "ArrowRight":
        if (sub || !items[i].items?.length) return;
        next = true;
        n = 0;
        break;
      case "ArrowLeft":
      case "Escape":
        next = false;
        n = sub ? i : initial;
        break;
      case "ArrowUp":
        n = (n + count - 1) % count;
        break;
      case "ArrowDown":
        n = (n + 1) % count;
        break;
      case "Home":
        n = 0;
        break;
      case "End":
        n = count - 1;
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        e.currentTarget.click();
        return;
      default:
        return;
    }
    e.preventDefault();
    select(next ? i : n, next ? n : -1);
    if (e.isTrusted)
      host.current
        ?.querySelector<HTMLButtonElement>(
          `[role="menu"]:not([inert]) [data-slot-index="${next ? "s" : "m"}${n}"]`,
        )
        ?.focus({ preventScroll: true });
  }

  function activate(i: number, j: number, item: AimMenuItem) {
    select(i, j);
    if (!item.items?.length) {
      play(item);
      onSelect?.(item.id);
    }
  }
  const panels = {
    items,
    main,
    child,
    elapsed,
    reduced,
    menuId,
    name,
    handleKey: key,
    handleClick: activate,
  };
  const submenus = (copy: boolean) =>
    items.map((item, opened) =>
      item.items?.length ? (
        <Panel key={item.id} {...panels} opened={opened} copy={copy} />
      ) : null,
    );
  return (
    <div
      ref={host}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) settle(false);
      }}
      className="relative isolate w-[336px] select-none font-sans text-[15px] font-medium leading-[18px] tracking-[-0.2px] text-dl-ink-primary"
      style={{
        height:
          16 +
          40 *
            Math.max(
              items.length,
              ...items.map((item, i) => i + (item.items?.length ?? 0)),
            ),
      }}
      onPointerMove={move}
      onPointerLeave={(e) => {
        if (e.pointerType !== "touch") leave();
      }}
      onPointerCancel={leave}
    >
      <Panel {...panels} />
      {submenus(false)}
      <div
        ref={ink}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-dl-inverse text-dl-ink-inverse"
        style={{ clipPath: 'path("' + rounded(row(initial)) + '")' }}
      >
        <Panel {...panels} copy />
        {submenus(true)}
      </div>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

function Panel({
  items,
  main,
  child,
  opened = -1,
  elapsed,
  reduced,
  menuId,
  name,
  handleKey,
  handleClick,
  copy = false,
}: {
  items: readonly AimMenuItem[];
  main: number;
  child: number;
  opened?: number;
  elapsed: Record<string, number>;
  reduced: boolean;
  menuId: string;
  name: string;
  handleKey: (
    event: KeyboardEvent<HTMLButtonElement>,
    i: number,
    j: number,
  ) => void;
  handleClick: (i: number, j: number, item: AimMenuItem) => void;
  copy?: boolean;
}) {
  const sub = opened >= 0;
  const list: readonly AimMenuItem[] | undefined = sub
    ? items[opened]?.items
    : items;
  const visible = opened === main;
  if (!list?.length) return null;
  return (
    <div
      key={sub ? opened : "main"}
      inert={sub && !visible}
      aria-hidden={sub && !visible ? true : undefined}
      role={copy ? undefined : "menu"}
      id={sub && visible && !copy ? menuId : undefined}
      aria-label={copy ? undefined : sub ? items[opened].label : name}
      className={
        "absolute rounded-[18px] p-2 " +
        (copy ? "" : "bg-dl-canvas shadow-[0_12px_24px_rgba(0,0,0,0.14)] dark:shadow-dl-overlay-float")
      }
      style={{
        left: sub ? 196 : 0,
        opacity: sub && !visible ? 0 : 1,
        transition: "opacity " + T_EXIT + "s",
        top: sub ? 40 * opened : 0,
        width: sub ? 140 : 150,
      }}
    >
      {list.map((item, n) => {
        const i = sub ? opened : n,
          j = sub ? n : -1;
        const branch = !!item.items?.length;
        const current = i === main && j === child;
        const content = (
          <>
            {item.icon || item.feedbackLabel ? (
              <ActionFace
                item={item}
                elapsed={elapsed[item.id] ?? 0}
                reduced={reduced}
                copy={copy}
              />
            ) : (
              item.label
            )}
            {branch && (
              <svg
                aria-hidden
                width="12"
                height="12"
                viewBox="0 0 12 12"
                className={copy ? "" : "text-dl-ink-muted"}
              >
                <path
                  d="M4 2l4 4-4 4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            )}
          </>
        );
        const classes = "flex h-10 w-full items-center justify-between px-3 text-left";
        if (copy)
          return (
            <div key={item.id} className={classes}>
              {content}
            </div>
          );
        return (
          <button
            type="button"
            role="menuitem"
            key={item.id}
            data-slot-index={(sub ? "s" : "m") + n}
            aria-haspopup={branch ? "menu" : undefined}
            aria-expanded={branch ? i === main : undefined}
            aria-controls={branch && i === main ? menuId : undefined}
            tabIndex={current ? 0 : -1}
            className={
              classes +
              " relative cursor-pointer rounded-[14px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-dl-ink-primary"
            }
            onKeyDown={(e) => handleKey(e, i, j)}
            onClick={() => handleClick(i, j, item)}
          >
            {!sub && (
              <span
                aria-hidden
                className="absolute inset-x-0 inset-y-0.5 rounded-[14px] bg-dl-hairline transition-opacity duration-dl-exit"
                style={{ opacity: main === i && child >= 0 ? 1 : 0 }}
              />
            )}
            <span className="relative flex w-full items-center justify-between">
              {content}
            </span>
          </button>
        );
      })}
    </div>
  );
}
