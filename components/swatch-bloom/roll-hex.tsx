"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";

const ease = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;

type Layer = { ch: string; id: number; out: boolean; dir: 1 | -1 };

function RollChar({ ch, reduced }: { ch: string; reduced: boolean }) {
  const [prev, setPrev] = useState(ch);
  const [layers, setLayers] = useState<Layer[]>([{ ch, id: 0, out: false, dir: 1 }]);
  if (prev !== ch) {
    const dir = parseInt(ch, 16) >= parseInt(prev, 16) ? 1 : -1;
    setPrev(ch);
    setLayers(list => {
      const id = list.reduce((m, l) => Math.max(m, l.id), 0) + 1;
      return [...list.map(l => ({ ...l, out: true, dir: l.out ? l.dir : dir })), { ch, id, out: false, dir }];
    });
  }
  const nodes = useRef(new Map<number, HTMLSpanElement>());
  const started = useRef(new Set<number>([0]));

  useLayoutEffect(() => {
    for (const layer of layers) {
      const key = layer.out ? -layer.id - 1 : layer.id;
      if (started.current.has(key)) continue;
      started.current.add(key);
      const el = nodes.current.get(layer.id);
      const remove = () => setLayers(list => list.filter(l => l.id !== layer.id));
      if (!el || typeof el.animate !== "function") {
        if (layer.out) remove();
        continue;
      }
      const d = layer.dir * 46;
      if (layer.out) {
        el.getAnimations().forEach(a => a.cancel());
        const a = el.animate(
          reduced ? { opacity: [1, 0] } : { opacity: [1, 0], transform: ["translateY(0)", `translateY(${-d}%)`] },
          { duration: T_EXIT * 1000, easing: ease(EASE_EXIT), fill: "forwards" },
        );
        a.onfinish = remove;
      } else {
        el.animate(
          reduced ? { opacity: [0, 1] } : { opacity: [0, 1], transform: [`translateY(${d}%)`, "translateY(0)"] },
          { duration: T_ENTER * 1000, easing: ease(EASE_ENTER), fill: "backwards" },
        );
      }
    }
  }, [layers, reduced]);

  return (
    <span className="relative inline-block [overflow-y:clip]">
      {layers.map(layer => (
        <span
          key={layer.id}
          ref={el => {
            if (el) nodes.current.set(layer.id, el);
            else nodes.current.delete(layer.id);
          }}
          className={layer.out ? "absolute inset-x-0 text-center" : "block"}
        >
          {layer.ch}
        </span>
      ))}
    </span>
  );
}

export function RollHex({ hex, reduced }: { hex: string; reduced: boolean }) {
  return (
    <>
      {[...hex].map((ch, i) => (
        <RollChar key={i} ch={ch} reduced={reduced} />
      ))}
    </>
  );
}
