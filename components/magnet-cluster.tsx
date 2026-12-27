"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { BASE, HOMES, LIFT_SET, STAGE_H, STAGE_W, layout, step, type Point } from "./magnet-cluster/field";
import { DRAWN, MagnetField, oneHot, placementTransform } from "./magnet-cluster/engine";
import { BellIcon, CloudIcon, HeartIcon, MoonIcon, MusicIcon, SnowflakeIcon, SunIcon } from "./magnet-cluster/icons";

export interface MagnetOption {
  value: string;
  /** Accessible name. Options show only their icon. */
  label: string;
  icon: ReactNode;
}

export const defaultMagnetOptions: MagnetOption[] = [
  { value: "sun", label: "Sun", icon: <SunIcon /> },
  { value: "snow", label: "Snow", icon: <SnowflakeIcon /> },
  { value: "bell", label: "Bell", icon: <BellIcon /> },
  { value: "moon", label: "Moon", icon: <MoonIcon /> },
  { value: "cloud", label: "Cloud", icon: <CloudIcon /> },
  { value: "heart", label: "Heart", icon: <HeartIcon /> },
  { value: "music", label: "Music", icon: <MusicIcon /> },
];

export interface MagnetClusterProps {
  /** Up to seven options: the first sits in the centre, the rest ring it. */
  options?: MagnetOption[];
  value?: string | null;
  defaultValue?: string | null;
  /** `null` when the chosen option is tapped again and the cluster returns to rest. */
  onValueChange?: (value: string | null) => void;
  "aria-label"?: string;
}

export function MagnetCluster({
  options = defaultMagnetOptions,
  value,
  defaultValue = null,
  onValueChange,
  "aria-label": label = "Choose one",
}: MagnetClusterProps) {
  const items = options.slice(0, HOMES.length);
  const n = items.length;
  const [own, setOwn] = useState(defaultValue);
  const selectedValue = value === undefined ? own : value;
  const selected = items.findIndex(o => o.value === selectedValue);
  const reduced = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const [field] = useState(() => new MagnetField(n, selected));
  const [initial] = useState(() => layout(oneHot(n, selected), LIFT_SET));

  useEffect(() => {
    field.setReduced(reduced);
  }, [field, reduced]);

  useEffect(() => {
    if (!field.held) field.select(selected);
  }, [field, selected]);

  useEffect(() => () => field.stop(), [field]);

  function commit(index: number) {
    if (index === selected) return;
    const next = index < 0 ? null : items[index].value;
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  }

  function toggle(index: number) {
    commit(index === selected ? -1 : index);
  }

  function local(event: { clientX: number; clientY: number }): Point {
    const box = stage.current!.getBoundingClientRect();
    return {
      x: (event.clientX - box.left) * (STAGE_W / (box.width || STAGE_W)),
      y: (event.clientY - box.top) * (STAGE_H / (box.height || STAGE_H)),
    };
  }

  function press(index: number, event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || field.held) return;
    if (!event.isTrusted && event.target !== event.currentTarget) return;
    if (event.isTrusted) stage.current?.setPointerCapture(event.pointerId);
    field.press(index, local(event), event.pointerId, event.isTrusted);
  }

  const mine = (event: PointerEvent) => field.owns(event.pointerId, event.isTrusted);

  function release(event: PointerEvent) {
    if (!mine(event)) return;
    const tap = !field.held?.moved;
    const index = field.release(selected);
    if (tap && index === selected && index >= 0) {
      field.select(-1);
      toggle(index);
    } else commit(index);
    if (event.isTrusted && index >= 0) {
      stage.current?.querySelectorAll<HTMLButtonElement>("[role=option]")[index]?.focus({ preventScroll: true });
    }
  }

  function cancel() {
    if (field.held) field.release(selected, true);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && field.held) {
      event.stopPropagation();
      cancel();
      return;
    }
    const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=option]")];
    const from = radios.indexOf(event.target as HTMLButtonElement);
    if (from < 0) return;
    const index = event.key === "Home" ? 0 : event.key === "End" ? n - 1 : step(from, event.key, n);
    if (index < 0) return;
    event.preventDefault();
    cancel();
    if (index === selected) field.select(index);
    commit(index);
    radios[index]?.focus({ preventScroll: true });
  }

  const focusable = selected >= 0 ? selected : 0;

  return (
    <div ref={stage} role="listbox" aria-label={label}
      className="relative shrink-0 select-none"
      style={{ width: STAGE_W, height: STAGE_H }}
      onPointerMove={event => { if (mine(event)) field.move(local(event)); }}
      onPointerUp={release}
      onPointerCancel={event => { if (mine(event)) cancel(); }}
      onLostPointerCapture={event => { if (mine(event)) cancel(); }}
      onKeyDown={keyDown}>
      {items.map((option, i) => (
        <button key={option.value} ref={node => { field.buttons[i] = node; }}
          type="button" role="option" aria-selected={i === selected} aria-label={option.label}
          tabIndex={i === focusable ? 0 : -1}
          onPointerDown={event => press(i, event)}
          onClick={event => { if (!event.detail) toggle(i); }}
          className="group absolute cursor-pointer touch-none rounded-full text-dl-ink-primary outline-none active:cursor-grabbing"
          style={{
            left: HOMES[i].x - DRAWN / 2, top: HOMES[i].y - DRAWN / 2, width: DRAWN, height: DRAWN,
            transform: placementTransform(initial[i], i), zIndex: Math.round(initial[i].scale * 10),
          }}>
          <span aria-hidden className="absolute left-0 top-0 origin-top-left rounded-full group-focus-visible:[outline:var(--dl-focus-ring-offset-outline)] group-focus-visible:[outline-offset:var(--dl-focus-ring-offset-gap)] group-focus-visible:[box-shadow:var(--dl-focus-ring-offset)]"
            style={{ width: BASE, height: BASE, transform: `scale(${DRAWN / BASE})` }}>
            <span className="absolute inset-0 grid place-items-center rounded-full border border-[rgb(var(--dl-shadow-ink)/0.05)] bg-dl-canvas shadow-[0_8px_11px_rgb(0_0_0/0.08)]">
              {option.icon}
            </span>
            <span ref={node => { field.inks[i] = node; }}
              className="absolute inset-0 grid place-items-center rounded-full bg-dl-inverse text-dl-ink-inverse shadow-[0_12px_12px_rgb(0_0_0/0.22)]"
              style={{ opacity: initial[i].ink, transition: reduced ? "opacity var(--dl-motion-exit)" : undefined }}>
              {option.icon}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
