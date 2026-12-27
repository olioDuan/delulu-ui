"use client";

import { motion, MotionConfig } from "motion/react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { SPRING } from "@/lib/kit";

export interface AlignFindProps {
  options?: readonly string[];
  /** The text to begin with. */
  start?: string;
  /** The field's accessible name. */
  label?: string;
  /** Said after a word that is not in the list yet. Leave it empty to allow only the options. */
  fresh?: string;
  onPick?: (value: string, isNew: boolean) => void;
}

const OPTIONS = ["Maple", "Grapevine", "Snapdragon", "Pineapple", "Apple", "Rosemary", "Thyme"];
const X = 128;
const ROWS = 5;

export function AlignFind({ options = OPTIONS, start = "", label = "Find a plant", fresh = "as new", onPick }: AlignFindProps) {
  const id = useId();
  const [text, setText] = useState(start);
  const [picked, setPicked] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const [measure, setMeasure] = useState<(text: string) => number>(() => (text: string) => text.length * 13);
  useEffect(() => {
    let live = true;
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) return;
    (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!live || !field.current) return;
      const { fontWeight, fontSize, fontFamily } = getComputedStyle(field.current);
      pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
      setMeasure(() => (text: string) => pen.measureText(text).width);
    });
    return () => {
      live = false;
    };
  }, []);

  const query = text.trim().toLowerCase();
  const found = picked ? [] : options.filter(option => option.toLowerCase().includes(query)).slice(0, ROWS);
  const isNew = !picked && !found.length && !!query && !!fresh;
  const rows = isNew ? [text.trim()] : found;
  const active = Math.min(at, rows.length - 1);
  function pick(value: string) {
    setPicked(value);
    setText(value);
    onPick?.(value, !options.includes(value));
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Enter" && rows[active]) pick(rows[active]);
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!by || !rows.length) return;
    event.preventDefault();
    setAt((active + by + rows.length) % rows.length);
  }
  const pale = (i: number) => (i === active ? "var(--dl-ink-muted)" : "var(--dl-border-strong)");

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-[24px] font-semibold text-dl-ink-primary select-none" style={{ width: 340, height: 296 }}>
        <label className="block h-14 cursor-text rounded-full bg-dl-canvas">
          <motion.input
            ref={field}
            role="combobox"
            aria-label={label}
            aria-expanded={rows.length > 0}
            aria-controls={`${id}-list`}
            aria-activedescendant={rows.length ? `${id}-${active}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={e => {
              setText(e.target.value);
              setPicked(null);
              setAt(0);
            }}
            onKeyDown={key}
            initial={false}
            animate={{ paddingLeft: picked ? 24 : X }}
            transition={SPRING}
            className="size-full rounded-full bg-transparent pr-6 outline-none"
          />
        </label>
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="mt-2">
          {rows.map((row, i) => {
            const from = isNew ? 0 : Math.max(0, row.toLowerCase().indexOf(query));
            const to = from + (isNew ? row.length : query.length);
            return (
              <motion.li
                key={isNew ? "new" : row}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={e => e.preventDefault()}
                onClick={() => pick(row)}
                onPointerEnter={() => setAt(i)}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={SPRING}
                className="h-11 cursor-pointer overflow-hidden leading-[44px] whitespace-pre">
                <motion.span
                  className="inline-block"
                  initial={false}
                  animate={{ x: X - measure(row.slice(0, from)) }}
                  transition={{ ...SPRING, delay: i * 0.025 }}>
                  <span className="transition-colors" style={{ color: pale(i) }}>
                    {row.slice(0, from)}
                  </span>
                  {row.slice(from, to)}
                  <span className="transition-colors" style={{ color: pale(i) }}>
                    {row.slice(to)}
                  </span>
                  {isNew && <span className="ml-2 text-dl-ink-faint">{fresh}</span>}
                </motion.span>
              </motion.li>
            );
          })}
        </ul>
        <span role="status" className="sr-only">
          {picked ? `${picked} picked` : query ? `${found.length} found` : ""}
        </span>
      </div>
    </MotionConfig>
  );
}
