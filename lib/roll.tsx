"use client";

import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";

const DIGITS = "0123456789";

export function Roll({ text, className }: { text: string; className?: string }) {
  const reduced = useReducedMotion();
  const chars = Array.from(text);
  return (
    <span className={cn("relative inline-flex tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="inline-flex h-[1lh] overflow-hidden">
        {chars.map((char, i) => {
          const place = chars.length - i;
          const digit = DIGITS.indexOf(char);
          return digit < 0 ? <span key={`${place}${char}`} className="whitespace-pre">{char}</span> : (
            <span key={place} className="flex flex-col"
              style={{ transform: `translateY(${-digit}lh)`, transition: reduced ? "none" : "transform 460ms cubic-bezier(0.2, 0.9, 0.25, 1)" }}>
              {Array.from(DIGITS, (d) => <span key={d} className="h-[1lh]">{d}</span>)}
            </span>
          );
        })}
      </span>
    </span>
  );
}
