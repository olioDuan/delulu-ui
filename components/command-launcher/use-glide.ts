"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

const FOLLOW = 46;
const EDGE = 16;
const MEMORY = 140;

export function useGlide({ zoneRef, blockRef, listRef, reduced }: {
  zoneRef: RefObject<HTMLElement | null>;
  blockRef: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLElement | null>;
  reduced: boolean;
}) {
  const now = useRef({ y: 0, h: 0, shown: false, gone: 0, frame: 0, last: 0, scroll: 0, goal: null as number | null });

  const measure = useCallback(() => {
    const zone = zoneRef.current;
    const row = zone?.querySelector<HTMLElement>("[data-on]");
    if (!zone || !row) return null;
    const offset = (el: HTMLElement) => {
      let y = 0;
      for (let n: HTMLElement | null = el; n && n !== zone; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
      return y;
    };
    let top = offset(row);
    let bottom = top + row.offsetHeight;
    const list = listRef.current;
    if (list?.contains(row)) {
      const start = offset(list);
      top = Math.max(start, top - list.scrollTop);
      bottom = Math.min(start + list.clientHeight, bottom - list.scrollTop);
    }
    return { y: top, h: Math.max(0, bottom - top) };
  }, [zoneRef, listRef]);

  const step = useCallback((share: number) => {
    const s = now.current;
    const block = blockRef.current;
    const list = listRef.current;
    if (!block) return true;
    let still = true;
    if (s.goal !== null && list) {
      s.scroll += (s.goal - s.scroll) * share;
      if (Math.abs(s.goal - s.scroll) < 0.5) s.scroll = s.goal;
      else still = false;
      list.scrollTop = s.scroll;
      if (still) s.goal = null;
    }
    const to = measure();
    if (!to || to.h < 2) {
      if (s.shown && !s.gone) s.gone = performance.now();
      block.style.opacity = "0";
      return still;
    }
    if (s.gone && performance.now() - s.gone > MEMORY) s.shown = false;
    s.gone = 0;
    const k = s.shown ? share : 1;
    s.y += (to.y - s.y) * k;
    s.h += (to.h - s.h) * k;
    if (Math.abs(to.y - s.y) + Math.abs(to.h - s.h) < 0.3) Object.assign(s, to);
    else still = false;
    s.shown = true;
    block.style.opacity = "1";
    block.style.height = `${s.h}px`;
    block.style.transform = `translateY(${s.y}px)`;
    return still;
  }, [blockRef, listRef, measure]);

  const wake = useCallback((jump = false) => {
    const s = now.current;
    if (jump) s.shown = false;
    if (jump || reduced) {
      step(1);
      return;
    }
    if (s.frame) return;
    s.last = 0;
    const run = (time: number) => {
      const dt = s.last ? Math.min(40, time - s.last) : 16;
      s.last = time;
      s.frame = step(1 - Math.exp(-dt / FOLLOW)) ? 0 : requestAnimationFrame(run);
    };
    s.frame = requestAnimationFrame(run);
  }, [reduced, step]);

  const reveal = useCallback(() => {
    const s = now.current;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>("[data-on]");
    if (!list || !row) return;
    const from = s.goal ?? list.scrollTop;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    let goal = from;
    if (top < from + EDGE) goal = row.dataset.first === undefined ? top - EDGE : 0;
    else if (bottom > from + list.clientHeight - EDGE) goal = bottom - list.clientHeight + EDGE;
    if (goal === from) return;
    if (s.goal === null) s.scroll = list.scrollTop;
    s.goal = goal;
  }, [listRef]);

  const release = useCallback(() => {
    now.current.goal = null;
  }, []);

  useEffect(() => {
    const s = now.current;
    return () => {
      cancelAnimationFrame(s.frame);
      s.frame = 0;
    };
  }, []);

  return { wake, reveal, release };
}
