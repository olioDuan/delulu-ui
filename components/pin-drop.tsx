"use client";

import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { MapPin } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface Place {
  street: string;
  city: string;
  state: string;
  zip: string;
  /** Where it is on the map, in the map's own pixels. */
  x: number;
  y: number;
}

export interface PinDropProps {
  places?: readonly Place[];
  /** Drawn under the places, from the map's top left corner. */
  map?: ReactNode;
  placeholder?: string;
  onChoose?: (place: Place) => void;
}

export const DEFAULT_PLACES: readonly Place[] = [
  { street: "31 Pier Lane", city: "Duluth", state: "MN", zip: "55802", x: 150, y: 118 },
  { street: "310 Larch Ave", city: "Duluth", state: "MN", zip: "55802", x: 356, y: 84 },
  { street: "56 Beacon Hill", city: "Duluth", state: "MN", zip: "55802", x: 470, y: 226 },
  { street: "4 Ferry Row", city: "Duluth", state: "MN", zip: "55802", x: 236, y: 262 },
];
const W = 340;
const H = 196;
const GLIDE = { type: "spring", visualDuration: 0.5, bounce: 0.16 } as const;
const SPLIT = { type: "spring", visualDuration: 0.44, bounce: 0.34 } as const;

const matches = (place: Place, text: string) => place.street.toLowerCase().startsWith(text.trim().toLowerCase());

export function PinDrop({ places = DEFAULT_PLACES, map = <Harbor />, placeholder = "Street and number", onChoose }: PinDropProps) {
  const [text, setText] = useState("");
  const [at, setAt] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const open = text.trim() ? places.map((_, i) => i).filter(i => matches(places[i], text)) : [];
  const best = at !== null && (open.includes(at) || !text) ? at : (open[0] ?? null);
  const target = chosen ?? best;
  const view = target === null ? { x: -130, y: -74 } : { x: W / 2 - places[target].x, y: H / 2 + 14 - places[target].y };
  const parts = chosen === null ? [] : [places[chosen].street, places[chosen].city, places[chosen].state, places[chosen].zip];

  function choose(index: number) {
    setChosen(index);
    setText(places[index].street);
    onChoose?.(places[index]);
  }
  function again(byHand: boolean) {
    setChosen(null);
    setAt(null);
    if (byHand)
      setTimeout(() => {
        field.current?.focus({ preventScroll: true });
        field.current?.select();
      }, 60);
  }
  function key(event: KeyboardEvent) {
    if (event.key === "Enter" && best !== null) choose(best);
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (by && open.length) {
      event.preventDefault();
      setAt(open[(open.indexOf(best ?? open[0]) + by + open.length) % open.length]);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="font-sans text-dl-ink-primary select-none" style={{ width: W }}>
        <div className="relative h-[50px]">
          <AnimatePresence initial={false} mode="popLayout">
            {chosen === null ? (
              <motion.label
                key="one"
                className="absolute inset-0 flex cursor-text items-center rounded-full bg-dl-canvas px-5 text-[16px]"
                exit={{ opacity: 0, transition: { duration: 0.05 } }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}>
                <input
                  ref={field}
                  aria-label="Address"
                  value={text}
                  placeholder={placeholder}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={e => {
                    setText(e.target.value);
                    setAt(null);
                  }}
                  onKeyDown={key}
                  className="relative z-10 w-full bg-transparent outline-none placeholder:text-dl-ink-faint"
                />
                {best !== null && text && matches(places[best], text) && (
                  <span aria-hidden="true" className="pointer-events-none absolute left-5 whitespace-pre text-dl-ink-faint">
                    <span className="invisible">{text}</span>
                    {places[best].street.slice(text.length)}, {places[best].city}
                  </span>
                )}
              </motion.label>
            ) : (
              <motion.div key="four" className="absolute inset-0 flex" initial={{ gap: 0 }} animate={{ gap: 7 }} transition={SPLIT}>
                {parts.map((part, i) => (
                  <motion.button
                    key={i}
                    type="button"
                    onClick={e => again(e.isTrusted)}
                    aria-label={`Change ${part}`}
                    className={cn(
                      "dl-focus-ring flex h-full items-center justify-center bg-dl-canvas text-[15px] font-medium whitespace-nowrap",
                      i === 0 && "grow",
                    )}
                    initial={{ borderRadius: i === 0 ? "25px 0 0 25px" : i === 3 ? "0 25px 25px 0" : "0px", paddingInline: 9 }}
                    animate={{ borderRadius: "18px 18px 18px 18px", paddingInline: 13 }}
                    transition={{ ...SPLIT, delay: i * 0.03 }}>
                    {part}
                  </motion.button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="relative mt-2.5 overflow-hidden rounded-[24px] bg-dl-filler-strong" style={{ height: H }}>
          <motion.div className="absolute top-0 left-0" initial={false} animate={view} transition={GLIDE}>
            {map}
            {places.map((place, i) => {
              const lit = target === i;
              const live = lit || open.includes(i) || (!text && chosen === null);
              return (
                <button
                  key={place.street}
                  type="button"
                  aria-label={place.street}
                  onPointerEnter={() => {
                    if (chosen === null) setAt(i);
                  }}
                  onClick={() => choose(i)}
                  className="dl-focus-ring absolute grid size-10 -translate-1/2 place-items-center rounded-full"
                  style={{ left: place.x, top: place.y }}>
                  <motion.span
                    className="block rounded-full"
                    initial={false}
                    animate={{ width: lit ? 14 : 11, height: lit ? 14 : 11, scale: chosen === i ? 0.5 : 1, opacity: live ? 1 : 0.25 }}
                    transition={SPLIT}
                    style={{
                      background: lit ? "var(--dl-ink-primary)" : "var(--dl-ink-faint)",
                      boxShadow: "0 0 0 3px var(--dl-bg-canvas)",
                      transition: "background 200ms",
                    }}
                  />
                </button>
              );
            })}
            <AnimatePresence>
              {chosen !== null && (
                <motion.span
                  key={chosen}
                  aria-hidden="true"
                  className="pointer-events-none absolute"
                  style={{ left: places[chosen].x - 21, top: places[chosen].y - 41, originY: 1 }}
                  initial={{ y: -150, scaleY: 1.2, scaleX: 0.86 }}
                  animate={{ y: [-150, 0, 0, 0], scaleY: [1.2, 1.2, 0.72, 1], scaleX: [0.86, 0.86, 1.2, 1] }}
                  exit={{ y: -60, opacity: 0 }}
                  transition={{ duration: 0.62, times: [0, 0.5, 0.68, 1], ease: ["easeIn", "easeOut", "easeOut"], delay: 0.16 }}>
                  <MapPin size={42} fill="var(--dl-ink-primary)" stroke="var(--dl-bg-canvas)" strokeWidth={1.6} />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
        <span role="status" className="sr-only">
          {parts.join(", ")}
        </span>
      </div>
    </MotionConfig>
  );
}

function Harbor() {
  const ground = "var(--dl-filler-bar-soft)";
  return (
    <svg aria-hidden="true" width="620" height="360" viewBox="0 0 620 360" className="absolute top-0 left-0 overflow-visible">
      <rect x="-300" y="-240" width="1300" height="900" fill={ground} />
      <path d="M-300 320C-60 300 90 350 260 322S520 282 1000 350V700H-300Z" fill={`color-mix(in srgb, var(--dl-hue-blue) 20%, ${ground})`} />
      <path
        d="M398 118h112a10 10 0 0 1 10 10v52a10 10 0 0 1-10 10h-112a10 10 0 0 1-10-10v-52a10 10 0 0 1 10-10Z"
        fill={`color-mix(in srgb, var(--dl-hue-green) 22%, ${ground})`}
      />
      <g fill="none" stroke="var(--dl-bg-canvas)" strokeLinecap="round">
        <path strokeWidth="13" d="M-300 100C-40 86 120 112 330 98S640 60 1000 96M196 -240V320" />
        <path
          strokeWidth="8"
          d="M-300 206C-20 214 220 196 370 208S700 190 1000 210M300 -240V312M560 -240V310M88 -240V322M-300 20H1000M374 100V300M-300 270C-60 256 140 276 300 262"
        />
        <path strokeWidth="5" d="M-300 154H196M430 208V-240M140 206V322M248 98V206M480 208V310M-300 -50H1000M-10 -240V320" />
      </g>
    </svg>
  );
}
