"use client";

import {
  useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent,
} from "react";
import { cn } from "@/lib/cn";
import { T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { ART, BACK_PATH, type PreviewArt } from "./preview-folder/art";

export type PreviewFolderFile = {
  id: string;
  /** Shown under the file in the open grid. */
  name: string;
  /** The thumbnail's fill. A content color, so it is the same in light and dark mode. */
  color: string;
  /** SVG children: `portrait` is drawn in 92 × 104 (the folder), `landscape` in 118 × 84 (the grid). */
  art?: PreviewArt;
};

export interface PreviewFolderProps {
  /** The folder's name. It sits on the cover, then becomes the open grid's title. */
  name?: string;
  /** Every file in the folder. The first three peek out of the mouth. */
  files?: readonly PreviewFolderFile[];
  /** The line under the name on the cover. */
  countLabel?: (count: number) => string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const DEFAULT_FILES: readonly PreviewFolderFile[] = [
  { id: "layout", name: "Layout", color: "#eef4fa", art: ART.layout },
  { id: "numbers", name: "Numbers", color: "#2478ff", art: ART.numbers },
  { id: "cover", name: "Cover", color: "#e6f3fd", art: ART.cover },
  { id: "marks", name: "Marks", color: "#f96a1c", art: ART.marks },
  { id: "motion", name: "Motion", color: "#12356f", art: ART.motion },
];

const W = 396;
const FX = 78;
const FY = 72;
const EW = 118;
const EH = 104;
const CELL = { w: 118, h: 84, gapX: 13, pitchY: 120, top: 50, center: 194 };
const COVER_TILT = "perspective(1040px) rotateX(-28deg)";
const COVER_FLAT = "perspective(1040px) rotateX(0deg)";
const SINK = 28;

type Pose = "rest" | "fan" | "grid";
type Place = { x: number; y: number; r: number; s: number };

const REST: Place[] = [
  { x: FX + 86, y: FY + 56, r: 0, s: 88 / 92 },
  { x: FX + 120, y: FY + 52, r: 0, s: 88 / 92 },
  { x: FX + 156, y: FY + 56, r: 0, s: 88 / 92 },
];
const FAN: Place[] = [
  { x: FX + 64, y: FY + 18, r: -13, s: 1 },
  { x: FX + 124, y: FY - 4, r: 1, s: 1 },
  { x: FX + 184, y: FY + 20, r: 14, s: 1 },
];
const INSIDE: Place = { x: FX + 120, y: FY + 100, r: 0, s: 0.7 };

function focusVisible(el: Element) {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

const SLOTS = [[], [1], [0, 2], [0, 1, 2]];

function gridCell(index: number, count: number) {
  const row = Math.floor(index / 3);
  const inRow = Math.min(3, count - row * 3);
  const rowWidth = inRow * CELL.w + (inRow - 1) * CELL.gapX;
  const left = CELL.center - rowWidth / 2 + (index % 3) * (CELL.w + CELL.gapX);
  return { left, top: CELL.top + row * CELL.pitchY };
}

const ART_OUT = "opacity 110ms var(--dl-motion-exit-ease) 40ms";
const ART_IN = "opacity var(--dl-motion-enter-duration) var(--dl-motion-enter-ease) 130ms";

const PORTRAIT_CLIP = "inset(0px 13px round 11px)";
const PORTRAIT_INNER = "inset(2.5px 15.5px round 8.5px)";
const LANDSCAPE_CLIP = "inset(10px 0px round 14px)";
const LANDSCAPE_INNER = "inset(12.5px 2.5px round 11.5px)";

const travel = (props: string[], delay = 0) =>
  props.map(p => `${p} var(--dl-motion-travel-duration) var(--dl-motion-travel-ease) ${delay}ms`).join(", ");
const rise = (props: string[], delay = 0) =>
  props.map(p => `${p} var(--dl-motion-travel-duration) var(--dl-motion-enter-ease) ${delay}ms`).join(", ");
const timed = (props: string[], kind: "enter" | "exit", delay = 0) =>
  props.map(p => `${p} var(--dl-motion-${kind}-duration) var(--dl-motion-${kind}-ease) ${delay}ms`).join(", ");

export function PreviewFolder({
  name = "Winter campaign",
  files = DEFAULT_FILES,
  countLabel = count => `${count} ${count === 1 ? "file" : "files"}`,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
}: PreviewFolderProps) {
  const reduced = useReducedMotion();
  const [innerOpen, setInnerOpen] = useState(defaultOpen);
  const open = openProp ?? innerOpen;
  const [hovered, setHovered] = useState(false);
  const [touchPeek, setTouchPeek] = useState(false);
  const [focusPeek, setFocusPeek] = useState(false);
  const [settling, setSettling] = useState(false);
  const [dip, setDip] = useState(false);
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    setSettling(!open && !reduced);
  }

  const wrap = useRef<HTMLDivElement>(null);
  const folderButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const pointerType = useRef("");
  const moveFocus = useRef<"folder" | "close" | null>(null);
  const dipTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), T_TRAVEL * 1000 + 140);
    return () => window.clearTimeout(timer);
  }, [settling]);

  useEffect(() => {
    if (!touchPeek) return;
    const away = (event: globalThis.PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setTouchPeek(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [touchPeek]);

  useEffect(() => () => window.clearTimeout(dipTimer.current), []);

  useLayoutEffect(() => {
    const target = moveFocus.current === "close" ? closeButton.current : moveFocus.current === "folder" ? folderButton.current : null;
    moveFocus.current = null;
    target?.focus({ preventScroll: true });
  }, [open]);

  function commit(next: boolean) {
    const active = typeof document === "undefined" ? null : document.activeElement;
    if (next && active === folderButton.current) moveFocus.current = "close";
    if (!next && active === closeButton.current) moveFocus.current = "folder";
    if (next) {
      setHovered(false);
      setTouchPeek(false);
    }
    if (openProp === undefined) setInnerOpen(next);
    onOpenChange?.(next);
  }

  function setOpen(next: boolean) {
    if (next === open) return;
    if (!reduced) return commit(next);
    window.clearTimeout(dipTimer.current);
    setDip(true);
    dipTimer.current = window.setTimeout(() => {
      commit(next);
      setDip(false);
    }, T_EXIT * 1000);
  }

  const peeking = hovered || touchPeek || focusPeek || settling;
  const pose: Pose = open ? "grid" : peeking ? "fan" : "rest";

  function onFolderClick() {
    if (open) return;
    const touch = pointerType.current === "touch";
    pointerType.current = "";
    if (touch && !peeking) return setTouchPeek(true);
    setOpen(true);
  }

  const enter = (event: PointerEvent) => {
    if (event.pointerType !== "touch" && !open) setHovered(true);
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== "touch") setHovered(false);
  };

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const previews = SLOTS[Math.min(3, files.length)];
  const rows = Math.ceil(files.length / 3);
  const H = Math.max(278, rows * CELL.pitchY + 38);
  const count = countLabel(files.length);

  const folderOut = pose === "grid";
  const folderStyle = (extra: CSSProperties = {}): CSSProperties => ({
    opacity: folderOut ? 0 : 1,
    transition: folderOut
      ? `${travel(["transform"])}, ${timed(["opacity"], "exit", 40)}`
      : `${travel(["transform"])}, ${timed(["opacity"], "enter")}`,
    ...extra,
  });

  return (
    <div
      data-preview-folder={pose}
      role="group"
      aria-label={name}
      onKeyDown={onKeyDown}
      className={cn("relative shrink-0 select-none", className)}
      style={{
        width: W,
        height: H,
        opacity: dip ? 0 : 1,
        transition: timed(["opacity"], dip ? "exit" : "enter"),
      }}
    >
      <div
        ref={wrap}
        className="pointer-events-none absolute inset-0"
        onPointerEnter={enter}
        onPointerLeave={leave}
        onPointerDown={event => { pointerType.current = event.pointerType; }}
        onClick={onFolderClick}
      >
        <svg
          aria-hidden="true"
          width="240"
          height="190"
          viewBox="0 0 240 190"
          className="absolute"
          style={folderStyle({ left: FX, top: FY, transform: `translateY(${folderOut ? SINK : 0}px)` })}
        >
          <path d={BACK_PATH} fill="#3F3F46" />
        </svg>

        {files.map((file, i) => {
          const preview = i < previews.length;
          const cell = gridCell(i, files.length);
          const place: Place = pose === "grid"
            ? { x: cell.left + CELL.w / 2, y: cell.top + CELL.h / 2, r: 0, s: 1 }
            : preview ? (pose === "fan" ? FAN : REST)[previews[i]] : INSIDE;
          const landscape = pose === "grid" || !preview;
          const visible = preview || pose === "grid";
          const back = Math.max(0, previews.length - 1 - i);
          let move: string;
          let fade: string;
          if (pose === "grid") {
            move = travel(["transform", "clip-path"], i * 40 + (preview ? 0 : 40));
            fade = timed(["opacity"], "enter", preview ? 0 : i * 40 + 40);
          } else if (pose === "fan") {
            move = settling ? travel(["transform", "clip-path"], back * 30) : rise(["transform", "clip-path"], i * 40);
            fade = timed(["opacity"], "exit", preview ? 0 : 120);
          } else {
            move = timed(["transform", "clip-path"], "exit", back * 20);
            fade = timed(["opacity"], "exit", preview ? 0 : 80);
          }
          const art = file.art ?? { landscape: null };
          return (
            <div
              key={file.id}
              aria-hidden="true"
              data-file={file.id}
              data-place={`${Math.round(place.x)},${Math.round(place.y)},${place.r},${place.s.toFixed(2)}`}
              className={cn("absolute top-0 left-0", !open && preview && "pointer-events-auto")}
              style={{
                width: EW,
                height: EH,
                transform: `translate(${place.x - EW / 2}px, ${place.y - EH / 2}px) rotate(${place.r}deg) scale(${place.s})`,
                opacity: visible ? 1 : 0,
                filter: "drop-shadow(0 8px 9px rgb(0 0 0 / 0.17))",
                transition: `${move}, ${fade}`,
              }}
            >
              <div
                className="absolute inset-0 bg-white"
                style={{ clipPath: landscape ? LANDSCAPE_CLIP : PORTRAIT_CLIP, transition: move }}
              />
              <div
                className="absolute inset-0"
                style={{ background: file.color, clipPath: landscape ? LANDSCAPE_INNER : PORTRAIT_INNER, transition: move }}
              >
                {art.portrait && (
                  <svg width="92" height="104" viewBox="0 0 92 104" fill="none" className="absolute top-0 left-[13px]"
                    style={{ opacity: landscape ? 0 : 1, transition: landscape ? ART_OUT : ART_IN }}>
                    {art.portrait}
                  </svg>
                )}
                <svg width="118" height="84" viewBox="0 0 118 84" fill="none" className="absolute top-[10px] left-0"
                  style={{ opacity: landscape || !art.portrait ? 1 : 0, transition: landscape ? ART_IN : ART_OUT }}>
                  {art.landscape}
                </svg>
              </div>
            </div>
          );
        })}

        <div
          aria-hidden="true"
          className="absolute rounded-[20px] bg-[#18181b]"
          style={folderStyle({
            left: FX,
            top: FY + 50,
            width: 240,
            height: 140,
            transformOrigin: "50% 100%",
            transform: `translateY(${folderOut ? SINK : 0}px) ${pose === "rest" ? COVER_FLAT : COVER_TILT}`,
            transition: folderOut
              ? `${travel(["transform"])}, ${timed(["opacity"], "exit", 40)}`
              : pose === "fan"
                ? `${rise(["transform"])}, ${timed(["opacity"], "enter")}`
                : `${timed(["transform"], "exit")}, ${timed(["opacity"], "enter")}`,
          })}
        />
        <span
          aria-hidden="true"
          className="absolute text-dl-ui-small whitespace-nowrap text-[#a1a1aa]"
          style={folderStyle({ left: FX + 20, top: FY + 156, transform: `translateY(${folderOut ? SINK : 0}px)` })}
        >
          {count}
        </span>

        <button
          ref={folderButton}
          type="button"
          aria-label={`${name}, ${count}`}
          aria-expanded={open}
          inert={open}
          onFocus={event => setFocusPeek(focusVisible(event.currentTarget))}
          onBlur={() => setFocusPeek(false)}
          className={cn(
            "absolute cursor-pointer rounded-[20px] outline-none focus-visible:shadow-[var(--dl-focus-ring)]",
            !open && "pointer-events-auto",
          )}
          style={{ left: FX, top: FY + 10, width: 240, height: 180 }}
        />
      </div>

      <span
        aria-hidden={!open}
        className="pointer-events-none absolute top-[2px] left-[4px] origin-top-left text-[22px] leading-[28px] font-semibold tracking-[-0.5px] whitespace-nowrap"
        style={{
          transform: open ? "translate(0px, 0px) scale(1)" : `translate(${FX + 16}px, ${FY + 132}px) scale(${17 / 22})`,
          transition: travel(["transform"], open ? 60 : 0),
        }}
      >
        <span className="text-white" style={{ opacity: open ? 0 : 1, transition: timed(["opacity"], open ? "exit" : "enter", open ? 80 : 60) }}>
          {name}
        </span>
        <span className="absolute inset-0 text-dl-ink-primary" style={{ opacity: open ? 1 : 0, transition: timed(["opacity"], open ? "enter" : "exit", open ? 60 : 0) }}>
          {name}
        </span>
      </span>

      <button
        ref={closeButton}
        type="button"
        aria-label={`Close ${name}`}
        inert={!open}
        onClick={() => setOpen(false)}
        className={cn(
          "absolute top-0 left-[360px] flex size-8 cursor-pointer items-center justify-center rounded-full bg-dl-hover text-dl-ink-primary outline-none",
          "focus-visible:shadow-[var(--dl-focus-ring)] active:scale-[0.94]",
          !open && "pointer-events-none",
        )}
        style={{
          opacity: open ? 1 : 0,
          transition: `${open ? timed(["opacity"], "enter", 180) : timed(["opacity"], "exit")}, transform var(--dl-motion-press)`,
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="1.33333" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <ul aria-hidden={!open} className="pointer-events-none absolute inset-0">
        {files.map((file, i) => {
          const cell = gridCell(i, files.length);
          return (
            <li
              key={file.id}
              className="absolute text-center text-dl-ui-small-medium whitespace-nowrap text-dl-ink-secondary"
              style={{
                left: cell.left,
                top: cell.top + CELL.h + 6,
                width: CELL.w,
                opacity: open ? 1 : 0,
                transition: open ? timed(["opacity"], "enter", 200 + i * 30) : timed(["opacity"], "exit"),
              }}
            >
              {file.name}
            </li>
          );
        })}
      </ul>

      <span role="status" aria-live="polite" className="sr-only">
        {open ? `${name} open, ${count}` : ""}
      </span>
    </div>
  );
}

export { DEFAULT_FILES as PREVIEW_FOLDER_FILES };
