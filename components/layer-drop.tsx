"use client";

import { motion, MotionConfig } from "motion/react";
import { useState } from "react";
import { deep, hueAt } from "@/lib/hues";
import { SPRING } from "@/lib/kit";
import { Roll } from "@/lib/roll";

export interface Layer {
  name: string;
  /** One value for each bar. */
  values: readonly number[];
}

export interface LayerDropProps {
  /** From the ground up. */
  layers?: readonly Layer[];
  /** Said under the bars. */
  bars?: readonly string[];
  format?: (value: number) => string;
  onLayer?: (name: string | null) => void;
}

export const DEFAULT_LAYERS: readonly Layer[] = [
  { name: "Shop", values: [32, 28, 41, 36, 52, 61, 44] },
  { name: "Online", values: [40, 36, 30, 25, 22, 16, 12] },
  { name: "Market", values: [18, 34, 22, 40, 26, 48, 38] },
];
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const W = 336;
const H = 164;
const add = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);

export function LayerDrop({ layers = DEFAULT_LAYERS, bars = DAYS, format = String, onLayer }: LayerDropProps) {
  const [on, setOn] = useState<number | null>(null);
  const tallest = Math.max(1, ...bars.map((_, b) => add(layers.map(layer => layer.values[b]))));
  const step = W / (bars.length - 0.28);
  const wide = step * 0.72;
  const stack = layers.map((_, i) => i);
  const order = on === null ? stack : [on, ...stack.filter(i => i !== on)];
  const total = add((on === null ? layers : [layers[on]]).map(layer => add(layer.values)));
  function press(index: number) {
    const next = on === index ? null : index;
    setOn(next);
    onLayer?.(next === null ? null : layers[next].name);
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <Roll text={format(total)} className="text-[44px] leading-[52px] font-semibold tracking-[-1.5px]" />
        <div aria-hidden="true" className="relative mt-3" style={{ height: H }}>
          {bars.map((_, b) => {
            let ground = 0;
            return order.map((l, rank) => {
              const high = (layers[l].values[b] / tallest) * H;
              ground += high;
              return (
                <motion.div
                  key={`${b}-${l}`}
                  onClick={() => press(l)}
                  className="absolute cursor-pointer rounded-[7px]"
                  style={{ left: b * step, width: wide, background: hueAt(l) }}
                  initial={{ top: H, height: 0, opacity: 1 }}
                  animate={{ top: H - ground + 1.5, height: Math.max(0, high - 3), opacity: on === null || on === l ? 1 : 0.16 }}
                  transition={{ ...SPRING, bounce: 0.3, delay: b * 0.025 + rank * 0.02 }}
                />
              );
            });
          })}
        </div>
        <div aria-hidden="true" className="relative mt-2 h-5 text-[14px] leading-5 text-dl-ink-faint">
          {bars.map((bar, b) => (
            <span key={b} className="absolute text-center" style={{ left: b * step, width: wide }}>
              {on === null ? bar : <Roll text={String(layers[on].values[b])} className="font-medium text-dl-ink-primary" />}
            </span>
          ))}
        </div>
        <div className="mt-3 -ml-3 flex gap-1">
          {layers.map((layer, l) => (
            <button
              key={layer.name}
              type="button"
              aria-pressed={on === l}
              aria-label={`${layer.name}, ${format(add(layer.values))}`}
              onClick={() => press(l)}
              className="dl-focus-ring h-10 rounded-full px-3 text-[17px] font-semibold transition-opacity"
              style={{ color: deep(hueAt(l)), opacity: on === null || on === l ? 1 : 0.35 }}>
              {layer.name}
            </button>
          ))}
        </div>
        <span role="status" className="sr-only">
          {on === null ? "" : `${layers[on].name}: ${bars.map((bar, b) => `${bar} ${layers[on].values[b]}`).join(", ")}`}
        </span>
      </div>
    </MotionConfig>
  );
}
