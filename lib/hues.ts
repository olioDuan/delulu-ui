export const HUES = [
  "var(--dl-hue-blue)",
  "var(--dl-hue-green)",
  "var(--dl-hue-orange)",
  "var(--dl-hue-violet)",
  "var(--dl-hue-yellow)",
  "var(--dl-hue-pink)",
] as const;
const [BLUE, GREEN, ORANGE, VIOLET, YELLOW, PINK] = HUES;

export const hueAt = (index: number) => HUES[index % HUES.length];

export const pale = (hue: string, share = 30) => `color-mix(in srgb, ${hue} ${share}%, var(--dl-bg-subtle))`;

export const deep = (hue: string, share = 84) => `color-mix(in srgb, ${hue} ${share}%, #09090b)`;

const MARKS = [BLUE, ORANGE, GREEN, VIOLET, PINK];

export function hueOf(name: string): string {
  let hash = 67202;
  for (const letter of name.trim().toLowerCase().split(/\s/)[0]) hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return MARKS[((hash ^ (hash >>> 13)) >>> 0) % MARKS.length];
}

const FILES: [string, string][] = [
  [BLUE, "ts tsx js jsx mjs py go rs rb swift kt java c cpp sh sql"],
  [VIOLET, "css scss less html vue svelte"],
  [ORANGE, "md mdx txt pdf doc docx pages"],
  [GREEN, "csv tsv xls xlsx db parquet"],
  [YELLOW, "json yml yaml toml xml env lock"],
  [PINK, "svg png jpg jpeg gif webp fig mp4 mov mp3 wav"],
];
const byExtension = new Map(FILES.flatMap(([hue, list]) => list.split(" ").map((extension) => [extension, hue] as const)));

export const fileHue = (name: string) => byExtension.get(name.slice(name.lastIndexOf(".") + 1).toLowerCase());
