export type Word = { id: number; text: string; tone: "new" | "kept" | "settled" };

export type Slot = { text: string; edited: boolean };

export const words = (text: string) => text.split(/\s+/).filter(Boolean);
export const compose = (slots: readonly Pick<Slot, "text">[]) => slots.map(s => s.text).filter(Boolean).join(" ");

const key = (word: string) => word.toLowerCase();

export function align(before: readonly string[], after: readonly string[]): number[] {
  const n = before.length;
  const m = after.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = key(before[i]) === key(after[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const match = new Array<number>(m).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (lcs[i][j + 1] === lcs[i][j]) j++;
    else if (lcs[i + 1][j] === lcs[i][j]) i++;
    else match[j++] = i++;
  }
  return match;
}

export function rewrite(before: readonly Word[], text: string, nextId: () => number, tone: "diff" | "settled"): Word[] {
  const after = words(text);
  const match = align(before.map(w => w.text), after);
  return after.map((word, j) => {
    const old = match[j] >= 0 ? before[match[j]] : undefined;
    if (!old) return { id: nextId(), text: word, tone: tone === "diff" ? "new" : "settled" };
    return { id: old.id, text: word, tone: tone === "diff" ? "kept" : "settled" };
  });
}

export function removed(before: readonly Word[], after: readonly Word[]) {
  const alive = new Set(after.map(w => w.id));
  return before.filter(w => !alive.has(w.id));
}

export function applyEdit(slots: readonly Slot[], next: string): Slot[] {
  const prev = compose(slots);
  if (next === prev) return slots.map(s => ({ ...s }));
  let a = 0;
  while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
  let b = 0;
  while (b < prev.length - a && b < next.length - a && prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
  const end = prev.length - b;
  const ranges: { index: number; start: number; end: number }[] = [];
  let at = 0;
  slots.forEach((slot, index) => {
    if (!slot.text) return;
    ranges.push({ index, start: at, end: at + slot.text.length });
    at += slot.text.length + 1;
  });
  const hit = ranges.filter(r => r.start <= end && r.end >= a);
  if (!hit.length) {
    return slots.map((_, i) => (i === 0 ? { text: next, edited: true } : { text: "", edited: true }));
  }
  const first = hit[0];
  const last = hit[hit.length - 1];
  const merged = next.slice(first.start, next.length - (prev.length - last.end));
  return slots.map((slot, index) => {
    if (index === first.index) return { text: merged, edited: true };
    if (hit.some(r => r.index === index)) return { text: "", edited: true };
    return { ...slot };
  });
}
