import { EASE_PRESS, T_ENTER, T_EXIT, T_MICRO, T_PRESS, T_TRAVEL, easeMicro } from "@/lib/motion-tokens";
import {
  BASE, BASELINE, BUBBLE_GAP, BUBBLE_H, BUBBLE_PAD, DOT, DOT_GAP,
  clampIndex, layout, scalesFor, solveU, xAt, type Tide,
} from "./tide";

export const PILL_MAX = 160;

const MICRO = `linear(${Array.from({ length: 29 }, (_, i) => +easeMicro(i / 28).toFixed(3)).join(", ")})`;

export function itemTransforms(n: number, width: number, tide: Tide) {
  const scales = scalesFor(n, tide);
  const { x } = layout(scales);
  return scales.map((s, i) => `translate(${(width / 2 + x[i] - BASE / 2).toFixed(2)}px, 0px) scale(${s.toFixed(4)})`);
}

export function dotTransform(n: number, width: number, tide: Tide) {
  const { x } = layout(scalesFor(n, tide));
  return `translate(${(width / 2 + xAt(tide.openU, x) - DOT / 2).toFixed(2)}px, ${BASELINE + DOT_GAP}px)`;
}

export class TideEngine {
  buttons: (HTMLElement | null)[] = [];
  labels: (HTMLElement | null)[] = [];
  bubble: HTMLElement | null = null;
  pill: HTMLElement | null = null;
  dot: HTMLElement | null = null;
  reduced = false;

  tide: Tide;
  private waveTarget = 0;
  private openTarget: number;
  private openUTarget: number;
  private pointer: number | null = null;
  private glideTo = 0;
  private hushedAt: number | null = null;
  private pillW = 0;
  private shown = -1;
  private bubbleOn = false;
  private raf = 0;
  private last = 0;

  readonly n: number;
  readonly width: number;

  constructor(n: number, width: number, opened: number) {
    this.n = n;
    this.width = width;
    this.tide = { waveU: 0, wave: 0, openU: Math.max(0, opened), open: opened >= 0 ? 1 : 0 };
    this.openTarget = this.tide.open;
    this.openUTarget = this.tide.openU;
  }

  attach(part: "bubble" | "pill" | "dot", node: HTMLElement | null) {
    this[part] = node;
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    this.kick();
  }

  point(px: number) {
    this.pointer = px;
    if (this.hushedAt !== null && Math.abs(px - this.hushedAt) > 12) this.hushedAt = null;
    this.waveTarget = this.hushedAt === null ? 1 : 0;
    this.kick();
  }

  focus(index: number) {
    this.pointer = null;
    this.hushedAt = null;
    this.glideTo = index;
    if (this.tide.wave < 0.02) this.tide.waveU = index;
    this.waveTarget = 1;
    this.kick();
  }

  leave() {
    this.pointer = null;
    this.hushedAt = null;
    this.waveTarget = 0;
    this.kick();
  }

  hush() {
    this.hushedAt = this.pointer ?? Number.NEGATIVE_INFINITY;
    if (this.pointer === null) this.glideTo = this.tide.waveU;
    this.waveTarget = 0;
    this.kick();
  }

  crest() {
    const u = this.tide.waveU;
    return u < -0.5 || u > this.n - 0.5 ? -1 : clampIndex(u, this.n);
  }

  setOpen(index: number) {
    if (index < 0) {
      this.openTarget = 0;
    } else {
      if (this.tide.open < 0.05) this.tide.openU = index;
      this.openUTarget = index;
      this.openTarget = 1;
    }
    if (this.dot) this.dot.style.opacity = index < 0 ? "0" : "1";
    this.kick();
  }

  squash(index: number) {
    const button = this.buttons[index];
    if (this.reduced || !button) return;
    const total = (T_PRESS + T_MICRO) * 1000;
    const offset = T_PRESS / (T_PRESS + T_MICRO);
    const press = `cubic-bezier(${EASE_PRESS.join(", ")})`;
    for (const layer of button.querySelectorAll<HTMLElement>("[data-tide-face]")) {
      layer.animate?.([
        { transform: "scale(1, 1)", easing: press },
        { transform: "scale(1.08, 0.84)", offset, easing: MICRO },
        { transform: "scale(1, 1)" },
      ], { duration: total });
    }
    for (const icon of button.querySelectorAll<HTMLElement>("[data-tide-icon]")) {
      icon.animate?.([
        { transform: "translateY(0px)", easing: press },
        { transform: `translateY(${(BASE * 0.08).toFixed(2)}px)`, offset, easing: MICRO },
        { transform: "translateY(0px)" },
      ], { duration: total });
    }
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  kick() {
    if (this.raf || typeof requestAnimationFrame === "undefined") return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    const t = this.tide;
    const ease = (duration: number) => (this.reduced ? 1 : 1 - Math.exp(-dt / ((duration * 1000) / 3)));
    const waveTarget = this.reduced ? 0 : this.waveTarget;
    t.wave += (waveTarget - t.wave) * ease(waveTarget > t.wave ? T_ENTER : T_EXIT);
    t.open += (this.openTarget - t.open) * ease(this.openTarget > t.open ? T_TRAVEL : T_EXIT);
    t.openU += (this.openUTarget - t.openU) * ease(T_TRAVEL);
    if (this.pointer !== null) t.waveU = solveU(this.pointer, this.n, t);
    else t.waveU += (this.glideTo - t.waveU) * ease(T_TRAVEL);
    const settled = this.apply(dt);
    this.raf = settled ? 0 : requestAnimationFrame(this.tick);
  };

  apply(dt = 16): boolean {
    const t = this.tide;
    let settled = true;
    const snap = (value: number, target: number) => {
      if (Math.abs(value - target) < 1e-3) return target;
      settled = false;
      return value;
    };
    t.wave = snap(t.wave, this.reduced ? 0 : this.waveTarget);
    t.open = snap(t.open, this.openTarget);
    t.openU = snap(t.openU, this.openUTarget);
    if (this.pointer === null) t.waveU = snap(t.waveU, this.glideTo);

    const scales = scalesFor(this.n, t);
    const { x } = layout(scales);
    const transforms = itemTransforms(this.n, this.width, t);
    transforms.forEach((value, i) => {
      const button = this.buttons[i];
      if (button) button.style.transform = value;
    });
    if (this.dot) this.dot.style.transform = dotTransform(this.n, this.width, t);

    const index = this.crest();
    const visible = this.waveTarget > 0 && index >= 0;
    if (visible !== this.bubbleOn && this.bubble) {
      this.bubbleOn = visible;
      this.bubble.style.transition = `opacity var(--dl-motion-${visible ? "enter" : "exit"})`;
      this.bubble.style.opacity = visible ? "1" : "0";
    }
    if (visible && index !== this.shown) {
      this.labels.forEach((label, i) => {
        if (!label) return;
        label.style.transition = `opacity var(--dl-motion-${i === index ? "enter" : "exit"})`;
        label.style.opacity = i === index ? "1" : "0";
      });
      const first = this.shown < 0;
      this.shown = index;
      if (first) this.pillW = this.labelWidth(index);
    }
    if (this.shown >= 0 && this.bubble && this.pill) {
      const target = this.labelWidth(this.shown);
      const k = this.reduced ? 1 : 1 - Math.exp(-dt / ((T_TRAVEL * 1000) / 4));
      this.pillW += (target - this.pillW) * k;
      if (Math.abs(this.pillW - target) < 0.1) this.pillW = target;
      else settled = false;
      const center = this.reduced ? x[this.shown] : xAt(t.waveU, x);
      const half = this.pillW / 2;
      const cx = Math.min(this.width - half, Math.max(half, this.width / 2 + center));
      const lo = Math.max(0, Math.min(this.n - 1, Math.floor(t.waveU)));
      const hi = Math.max(0, Math.min(this.n - 1, Math.ceil(t.waveU)));
      const crestTop = BASELINE - BASE * Math.max(scales[lo], scales[hi]);
      this.bubble.style.transform = `translate(${(cx - PILL_MAX / 2).toFixed(2)}px, ${(crestTop - BUBBLE_GAP - BUBBLE_H).toFixed(2)}px)`;
      this.pill.style.clipPath = `inset(0px ${((PILL_MAX - this.pillW) / 2).toFixed(2)}px round ${BUBBLE_H / 2}px)`;
    }
    return settled;
  }

  private labelWidth(index: number) {
    const label = this.labels[index];
    const w = label?.offsetWidth || (label?.textContent?.length ?? 4) * 9.2;
    return Math.min(PILL_MAX, w + BUBBLE_PAD * 2);
  }
}
