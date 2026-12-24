"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
  amplitude,
  badgeLabel,
  clapperAngle,
  push,
  restingSwing,
  settleSwing,
  springResting,
  stepLinear,
  stepSpring,
  stepSwing,
  swingResting,
  type Spring,
} from "./hinge-bell/physics";

export interface HingeBellItem {
  id: string;
  /** The line beside the avatar, such as "Mena replied". */
  name: string;
  /** Initials, or any node (an `<img>`), shown in the round avatar. */
  avatar: ReactNode;
  /** Avatar fill. A content color: it is the same in light and dark mode. */
  tint?: string;
}

export interface HingeBellProps {
  /** Every notification, oldest first. Append to send one; the bell swings for each new id. */
  items: readonly HingeBellItem[];
  /** How many of the latest drop out when the bell opens. */
  limit?: number;
  onOpenChange?: (open: boolean) => void;
  "aria-label"?: string;
  className?: string;
}

const BELL_W = 80;
const HINGE = { x: 40, y: 8 };
const SHOULDER = { x: 81, y: 3 };
const INSIDE = { x: 58, y: 26 };
const MOUTH_DEPTH = 30;
const BADGE_H = 30;
const BADGE_MAX_W = 60;
const BADGE_GAP = 4;
const ROW_PITCH = 50;
const ROW_TOP = 88;
const AVATAR_R = 18;
const ROW_MID = 22;
const RED = "#dc2626";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const rotate = (x: number, y: number, a: number) => ({
  x: x * Math.cos(a) - y * Math.sin(a),
  y: x * Math.sin(a) + y * Math.cos(a),
});

const bellTop = (height: number, rows: number) =>
  rows > 0 ? (height - (ROW_TOP - 4 + ROW_PITCH * rows)) / 2 : (height - 68) / 2;

interface RowState {
  drop: Spring;
  slot: Spring;
  keep: Spring;
  at: number;
  next: number;
}

const spring = (value: number): Spring => ({ value, speed: 0, target: value });

export function HingeBell({
  items,
  limit = 3,
  onOpenChange,
  "aria-label": label = "Notifications",
  className,
}: HingeBellProps) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const unread = open ? 0 : items.reduce((n, item) => (seen.has(item.id) ? n : n + 1), 0);
  const [shown, setShown] = useState(unread);
  if (unread > 0 && unread !== shown) setShown(unread);
  const text = badgeLabel(unread || shown);

  const listId = useId();
  const maskId = `${useId()}-badge`;
  const height = (ROW_TOP - 4) + ROW_PITCH * limit;
  const recent = items.slice(-(limit + 2)).reverse();
  const rows = Math.min(limit, items.length);

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const swingRef = useRef<SVGSVGElement>(null);
  const clapperRef = useRef<SVGGElement>(null);
  const holeRef = useRef<SVGRectElement>(null);
  const badgeRef = useRef<HTMLSpanElement>(null);
  const numberRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<HTMLSpanElement>(null);
  const rowEls = useRef(new Map<string, { row: HTMLLIElement; text: HTMLSpanElement }>());

  const model = useRef({
    open,
    reduced,
    unread,
    recent,
    limit,
    height,
    rows,
    badgeWidth: BADGE_H,
    openedByPerson: false,
  });
  const sim = useRef({
    swing: restingSwing(),
    top: spring(bellTop(height, 0)),
    badge: spring(unread > 0 ? 1 : 0),
    width: spring(BADGE_H),
    rows: new Map<string, RowState>(),
    known: null as Set<string> | null,
    announce: null as null | { at: number; names: string[] },
    frame: 0,
    last: 0,
    visible: true,
  });

  const draw = useCallback(() => {
    const s = sim.current;
    const m = model.current;
    const root = rootRef.current;
    const button = buttonRef.current;
    if (!root || !button) return;
    const theta = m.reduced ? 0 : s.swing.angle;
    const top = s.top.value;
    const left = root.clientWidth / 2 - BELL_W / 2;

    button.style.transform = `translateY(${top}px)`;
    swingRef.current!.style.transform = theta ? `rotate(${deg(theta)}deg)` : "";
    clapperRef.current!.setAttribute(
      "transform",
      `rotate(${m.reduced ? 0 : deg(clapperAngle(s.swing) - theta)} ${HINGE.x} ${HINGE.y})`,
    );

    const b = s.badge.value;
    const w = s.width.value;
    const reach = m.reduced ? 1 : clamp01(b);
    const local = {
      x: INSIDE.x + (SHOULDER.x - INSIDE.x) * reach,
      y: INSIDE.y + (SHOULDER.y - INSIDE.y) * reach,
    };
    const scale = m.reduced ? 1 : Math.max(0, b);
    const alpha = m.reduced ? clamp01(b) : clamp01(b * 2.5);
    const onScreen = rotate(local.x - HINGE.x, local.y - HINGE.y, theta);
    const badge = badgeRef.current!;
    const hidden = b <= 0.002 && s.badge.target === 0;
    badge.style.visibility = hidden ? "hidden" : "";
    badge.style.opacity = String(alpha);
    badge.style.transform =
      `translate(${left + HINGE.x + onScreen.x - BADGE_H / 2}px, ${top + HINGE.y + onScreen.y - BADGE_H / 2}px)` +
      (scale === 1 ? "" : ` scale(${scale})`);
    badge.style.clipPath = `inset(0 ${BADGE_MAX_W - w}px 0 0 round ${BADGE_H / 2}px)`;
    numberRef.current!.style.transform = `translateX(${(w - BADGE_MAX_W) / 2}px)`;
    const hole = holeRef.current!;
    const cut = hidden ? 0 : m.reduced ? (alpha > 0.5 ? 1 : 0) : scale * alpha * alpha;
    hole.setAttribute("width", String(w + BADGE_GAP * 2));
    hole.setAttribute("transform", `translate(${local.x} ${local.y}) rotate(${-deg(theta)}) scale(${cut})`);

    const list = listRef.current!;
    const natX = list.offsetLeft + AVATAR_R;
    const natY = ROW_TOP + ROW_MID;
    const mouth = rotate(0, MOUTH_DEPTH, theta);
    const mx = left + HINGE.x + mouth.x;
    const my = top + HINGE.y + mouth.y;
    for (const [id, el] of rowEls.current) {
      const r = s.rows.get(id);
      if (!r) continue;
      const p = r.drop.value;
      const keep = clamp01(r.keep.value);
      const gone = (p <= 0.002 && r.drop.target === 0 && r.next === 0) || (keep <= 0.002 && r.keep.target === 0);
      el.row.style.visibility = gone ? "hidden" : "";
      if (gone) continue;
      const fx = natX;
      const fy = top + natY + ROW_PITCH * r.slot.value;
      if (m.reduced) {
        el.row.style.transform = `translate(0, ${fy - natY}px)`;
        el.row.style.opacity = String(clamp01(p) * keep);
        el.text.style.opacity = "";
        continue;
      }
      const px = Math.pow(clamp01(p), 1.3);
      const x = mx + (fx - mx) * px;
      const y = my + (fy - my) * p + (1 - keep) * 10;
      const k = 0.4 + 0.6 * clamp01(p);
      el.row.style.transform = `translate(${x - natX}px, ${y - natY}px)` + (k === 1 ? "" : ` scale(${k})`);
      el.row.style.opacity = String(keep);
      el.text.style.opacity = String(clamp01((p - 0.7) / 0.3));
    }
  }, []);

  const tick = useCallback(
    function step(now: number) {
      const s = sim.current;
      const m = model.current;
      s.frame = 0;
      const dt = s.last ? Math.min(0.034, Math.max(0, (now - s.last) / 1000)) : 1 / 60;
      s.last = now;

      if (m.reduced) settleSwing(s.swing);
      else stepSwing(s.swing, dt, m.open);
      if (!m.reduced && amplitude(s.swing) < 1e-3 && swingResting(s.swing)) settleSwing(s.swing);

      s.top.target = bellTop(m.height, m.open ? m.rows : 0);
      if (m.reduced) {
        s.top.value = s.top.target;
        s.top.speed = 0;
      } else stepSpring(s.top, dt, 170, 0.95);

      s.badge.target = m.unread > 0 && !m.open ? 1 : 0;
      if (m.reduced) stepLinear(s.badge, dt, s.badge.target ? T_ENTER : T_EXIT);
      else if (s.badge.target) stepSpring(s.badge, dt, 420, 0.42);
      else stepSpring(s.badge, dt, 520, 1);
      s.width.target = m.badgeWidth;
      if (m.reduced) s.width.value = s.width.target;
      else stepSpring(s.width, dt, 300, 0.9);

      const nowMs = performance.now();
      m.recent.forEach((item, index) => {
        const r = s.rows.get(item.id);
        if (!r) return;
        r.slot.target = index;
        r.keep.target = index < m.limit ? 1 : 0;
        if (r.next !== 0 && nowMs >= r.at) {
          r.drop.target = r.next > 0 ? 1 : 0;
          r.next = 0;
        }
        if (m.reduced) {
          stepLinear(r.drop, dt, r.drop.target ? T_ENTER : T_EXIT);
          r.slot.value = r.slot.target;
          stepLinear(r.keep, dt, T_EXIT);
        } else {
          if (r.drop.target) stepSpring(r.drop, dt, 230, 0.62);
          else stepSpring(r.drop, dt, 420, 1);
          stepSpring(r.slot, dt, 260, 0.9);
          stepLinear(r.keep, dt, T_EXIT);
        }
      });

      const a = s.announce;
      if (a && amplitude(s.swing) < rad(1.5) && nowMs - a.at > 350) {
        const live = liveRef.current;
        if (live) {
          const n = m.unread;
          live.textContent = m.open
            ? a.names.join(", ")
            : n > 0
              ? `${n} new notification${n === 1 ? "" : "s"}`
              : "";
        }
        s.announce = null;
      }

      draw();

      const rowsResting = [...s.rows.values()].every(
        (r) => r.next === 0 && springResting(r.drop) && springResting(r.slot) && springResting(r.keep),
      );
      const resting =
        (m.reduced || swingResting(s.swing)) &&
        springResting(s.top, 0.05) &&
        springResting(s.badge) &&
        springResting(s.width, 0.05) &&
        rowsResting &&
        !s.announce;
      if (resting) {
        if (!m.reduced) settleSwing(s.swing);
        s.last = 0;
        draw();
        return;
      }
      if (s.visible) s.frame = requestAnimationFrame(step);
      else s.last = 0;
    },
    [draw],
  );

  const wake = useCallback(() => {
    const s = sim.current;
    if (s.frame || !s.visible) return;
    if (typeof requestAnimationFrame === "undefined") return;
    s.frame = requestAnimationFrame(tick);
  }, [tick]);

  useLayoutEffect(() => {
    const s = sim.current;
    const m = model.current;
    const wasOpen = m.open;
    Object.assign(m, { open, reduced, unread, recent, limit, height, rows });
    const measured = measureRef.current?.offsetWidth ?? 0;
    m.badgeWidth = Math.min(BADGE_MAX_W, Math.max(BADGE_H, measured + 16));

    const first = s.known === null;
    const known = s.known ?? new Set<string>();
    const fresh = items.filter((item) => !known.has(item.id));
    for (const item of items) known.add(item.id);
    s.known = known;

    for (const [index, item] of recent.entries()) {
      if (s.rows.has(item.id)) continue;
      const placed = open && first;
      s.rows.set(item.id, {
        drop: spring(placed ? 1 : 0),
        slot: spring(index),
        keep: spring(index < limit ? 1 : 0),
        at: 0,
        next: open && !first ? 1 : 0,
      });
    }
    for (const id of s.rows.keys()) if (!recent.some((item) => item.id === id)) s.rows.delete(id);

    if (wasOpen !== open) {
      const now = performance.now();
      recent.forEach((item, index) => {
        const r = s.rows.get(item.id)!;
        if (index >= limit) return;
        r.next = open ? 1 : -1;
        r.at = now + (open ? 90 + (Math.min(limit, recent.length) - 1 - index) * 85 : index * 45);
        const p = r.drop.value;
        if (p > 0.02 && p < 0.98) r.at = now;
      });
    }

    if (!first && fresh.length) {
      if (!reduced) for (let i = 0; i < fresh.length; i++) push(s.swing, open ? 0.5 : 1);
      const names = open ? [...(s.announce?.names ?? []), ...fresh.map((item) => item.name)] : [];
      s.announce = { at: performance.now(), names };
    }
    if (first) {
      s.top.value = s.top.target = bellTop(height, open ? rows : 0);
      s.width.value = s.width.target = m.badgeWidth;
    }
    draw();
    wake();
  });

  useEffect(() => {
    const root = rootRef.current!;
    const s = sim.current;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      s.visible = entries[entries.length - 1].isIntersecting;
      if (s.visible) wake();
      else if (s.frame) {
        cancelAnimationFrame(s.frame);
        s.frame = 0;
        s.last = 0;
      }
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [wake]);

  useEffect(
    () => () => {
      const s = sim.current;
      if (s.frame) cancelAnimationFrame(s.frame);
      s.frame = 0;
    },
    [],
  );

  const setOpenState = useCallback(
    (next: boolean) => {
      setOpen(next);
      setSeen(new Set(items.map((item) => item.id)));
      onOpenChange?.(next);
    },
    [items, onOpenChange],
  );

  useEffect(() => {
    if (!open || !model.current.openedByPerson) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !e.isTrusted) return;
      e.preventDefault();
      setOpenState(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpenState]);

  const onClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
    model.current.openedByPerson = !open && e.isTrusted;
    setOpenState(!open);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    e.stopPropagation();
    setOpenState(false);
  };

  const name = unread === 0 ? label : `${label}, ${unread} new`;

  return (
    <div
      ref={rootRef}
      data-hinge-bell=""
      data-state={open ? "open" : "closed"}
      className={cn("relative flex min-w-[190px] flex-col items-center px-[14px] select-none", className)}
      style={{ height }}
      onKeyDown={onKeyDown}
    >
      <ul
        ref={listRef}
        id={listId}
        aria-label={label}
        className="mt-[88px] grid w-max list-none p-0"
      >
        {recent.map((item, index) => (
          <li
            key={item.id}
            ref={(row) => {
              const textEl = row?.lastElementChild as HTMLSpanElement | null;
              if (row && textEl) rowEls.current.set(item.id, { row, text: textEl });
              else rowEls.current.delete(item.id);
            }}
            data-row={index}
            className="flex h-[44px] items-center gap-3 [grid-area:1/1]"
            style={{ transformOrigin: `${AVATAR_R}px ${ROW_MID}px`, visibility: "hidden" }}
          >
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-[14px] font-semibold text-[#09090b]"
              style={{ backgroundColor: item.tint ?? "#d8dccf" }}
            >
              {item.avatar}
            </span>
            <span className="text-[17px] font-medium whitespace-nowrap text-dl-ink-primary">{item.name}</span>
          </li>
        ))}
      </ul>

      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={name}
        onClick={onClick}
        className="dl-focus-ring absolute top-0 left-1/2 -ml-[40px] h-[74px] w-[80px] cursor-pointer rounded-[16px] text-dl-ink-primary"
        style={{ transform: `translateY(${bellTop(height, 0)}px)` }}
      >
        <svg
          ref={swingRef}
          width="80"
          height="74"
          viewBox="0 0 80 74"
          aria-hidden="true"
          className="block overflow-visible"
          style={{ transformOrigin: `${HINGE.x}px ${HINGE.y}px` }}
        >
          <defs>
            <mask id={maskId} maskUnits="userSpaceOnUse" x="-40" y="-40" width="180" height="154">
              <rect x="-40" y="-40" width="180" height="154" fill="white" />
              <rect
                ref={holeRef}
                x={-(BADGE_H / 2 + BADGE_GAP)}
                y={-(BADGE_H / 2 + BADGE_GAP)}
                width={BADGE_H + BADGE_GAP * 2}
                height={BADGE_H + BADGE_GAP * 2}
                rx={BADGE_H / 2 + BADGE_GAP}
                fill="black"
                transform={`translate(${SHOULDER.x} ${SHOULDER.y}) scale(${unread > 0 ? 1 : 0})`}
              />
            </mask>
          </defs>
          <g ref={clapperRef}>
            <path d="M32 61a8 8 0 0 0 16 0Z" fill="currentColor" />
          </g>
          <g mask={`url(#${maskId})`} fill="currentColor">
            <path d="M40 10C26 10 19 20 19 32C19 46 12 50 12 55H68C68 50 61 46 61 32C61 20 54 10 40 10Z" />
            <circle cx="40" cy="8" r="4.5" />
          </g>
        </svg>
      </button>

      <span
        ref={badgeRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-[30px] text-[16px] font-semibold text-white tabular-nums"
        style={{
          width: BADGE_MAX_W,
          backgroundColor: RED,
          transformOrigin: `${BADGE_H / 2}px ${BADGE_H / 2}px`,
          visibility: unread > 0 ? undefined : "hidden",
          clipPath: `inset(0 ${BADGE_MAX_W - BADGE_H}px 0 0 round ${BADGE_H / 2}px)`,
        }}
      >
        <span ref={numberRef} className="absolute inset-0 flex items-center justify-center">
          <Roll text={text} reduced={reduced} />
        </span>
        <span ref={measureRef} className="invisible absolute top-0 left-0 whitespace-nowrap">
          {text}
        </span>
      </span>

      <span ref={liveRef} role="status" aria-live="polite" className="sr-only" />
    </div>
  );
}

function Roll({ text, reduced }: { text: string; reduced: boolean }) {
  const chars = [...text];
  return (
    <span className="relative inline-flex h-5 overflow-hidden leading-5">
      {chars.map((ch, i) => (
        <Cell key={chars.length - i} ch={ch} reduced={reduced} />
      ))}
    </span>
  );
}

function Cell({ ch, reduced }: { ch: string; reduced: boolean }) {
  const [state, setState] = useState({ cur: ch, old: "", n: 0 });
  if (state.cur !== ch) setState({ cur: ch, old: state.cur, n: state.n + 1 });
  const curRef = useRef<HTMLSpanElement>(null);
  const oldRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (state.n === 0) return;
    const cur = curRef.current;
    const old = oldRef.current;
    if (!cur?.animate) return;
    const travel = { duration: T_TRAVEL * 1000, easing: `cubic-bezier(${EASE_TRAVEL.join(",")})` };
    const exit = { duration: T_EXIT * 1000, easing: `cubic-bezier(${EASE_EXIT.join(",")})`, fill: "forwards" as const };
    if (reduced) {
      cur.animate({ opacity: [0, 1] }, travel);
      old?.animate({ opacity: [1, 0] }, exit);
    } else {
      cur.animate({ transform: ["translateY(75%)", "translateY(0)"], opacity: [0, 1] }, travel);
      old?.animate({ transform: ["translateY(0)", "translateY(-75%)"], opacity: [1, 0] }, exit);
    }
  }, [state.n, reduced]);
  return (
    <span className="relative inline-block">
      <span key={`c${state.n}`} ref={curRef} className="inline-block">
        {state.cur}
      </span>
      {state.old && (
        <span key={`o${state.n}`} ref={oldRef} className="absolute inset-0 inline-block opacity-0">
          {state.old}
        </span>
      )}
    </span>
  );
}
