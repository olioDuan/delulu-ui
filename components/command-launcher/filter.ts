import type { CommandGroup, CommandItem } from "../command-launcher";

function match(text: string, query: string) {
  const lower = text.toLowerCase();
  const contiguous = lower.indexOf(query);
  let cursor = Math.max(0, contiguous);
  const hits = new Set<number>();
  let score = contiguous >= 0 ? 100 : 0;
  for (const char of query) {
    const pos = lower.indexOf(char, cursor);
    if (pos < 0) return;
    if (!pos || /[\s_-]/.test(lower[pos - 1])) score += 10;
    if (pos === cursor) score++;
    hits.add(pos);
    cursor = pos + 1;
  }
  return { hits, score };
}

function rank(item: CommandItem, query: string) {
  const result = match(item.label, query);
  if (result) return { item, ...result };
  if (item.keywords?.some((keyword) => match(keyword, query))) {
    return { item, score: -1, hits: new Set<number>() };
  }
}

export function filterGroups(groups: CommandGroup[], value: string) {
  const query = value.trim().toLowerCase();
  return groups.flatMap(({ heading, items, fixed }) =>
    items.map((item) => rank(item, query))
      .filter((row) => row !== undefined)
      .sort((a, b) => b.score - a.score)
      .map((row, index) => ({ ...row, heading: index === 0 ? heading : undefined, fixed: Boolean(fixed) && !query })),
  );
}
