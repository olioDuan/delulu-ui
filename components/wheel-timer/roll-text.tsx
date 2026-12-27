"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { EASE_ENTER, EASE_EXIT, T_ENTER, T_EXIT } from "@/lib/motion-tokens";

const ease = (e: readonly number[]) => `cubic-bezier(${e.join(",")})`;

type Layer = { ch: string; id: number; out: boolean };

function RollChar({ ch, reduced }: { ch: string; reduced: boolean }) {
  const [prev, setPrev] = useState(ch);
  const [layers, setLayers] = useState<Layer[]>([{ ch, id: 0, out: false }]);
  if (prev !== ch) {
    setPrev(ch);
    setLayers(list => {
      const id = list.reduce((m, l) => Math.max(m, l.id), 0) + 1;
      return [...list.map(l => ({ ...l, out: true })), { ch, id, out: false }];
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
      if (layer.out) {
        el.getAnimations().forEach(a => a.cancel());
        const a = el.animate(
          reduced ? { opacity: [1, 0] } : { opacity: [1, 0], transform: ["translateY(0)", "translateY(42%)"] },
          { duration: T_EXIT * 1000, easing: ease(EASE_EXIT), fill: "forwards" },
        );
        a.onfinish = remove;
      } else {
        el.animate(
          reduced ? { opacity: [0, 1] } : { opacity: [0, 1], transform: ["translateY(-42%)", "translateY(0)"] },
          { duration: T_ENTER * 1000, easing: ease(EASE_ENTER), fill: "backwards" },
        );
      }
    }
  }, [layers, reduced]);

  return (
    <span className="inline-grid">
      {layers.map(layer => (
        <span
          key={layer.id}
          ref={el => {
            if (el) nodes.current.set(layer.id, el);
            else nodes.current.delete(layer.id);
          }}
          className="[grid-area:1/1]"
        >
          {layer.ch}
        </span>
      ))}
    </span>
  );
}

export function RollText({ text, reduced }: { text: string; reduced: boolean }) {
  const chars = [...text];
  return (
    <>
      {chars.map((ch, i) => (
        <RollChar key={chars.length - i} ch={ch} reduced={reduced} />
      ))}
    </>
  );
}
