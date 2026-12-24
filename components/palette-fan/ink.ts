type Rgb = [number, number, number];

export function parseColor(color: string): Rgb {
  const c = color.trim();
  if (c.startsWith("#")) {
    const h = c.slice(1);
    const full = h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6);
    return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as Rgb;
  }
  const parts = c.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance([r, g, b]: Rgb) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: Rgb, b: Rgb, m: number): Rgb => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * m) as Rgb;

export const INK_CONTRAST = 4.5;

export function inkFor(color: string): string {
  const base = parseColor(color);
  const l = relativeLuminance(base);
  const toward: Rgb = (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? [0, 0, 0] : [255, 255, 255];
  let lo = 0;
  let hi = 1;
  if (contrast(mix(base, toward, hi), base) < INK_CONTRAST) lo = hi;
  for (let i = 0; i < 16 && lo < hi; i++) {
    const m = (lo + hi) / 2;
    if (contrast(mix(base, toward, m), base) >= INK_CONTRAST) hi = m;
    else lo = m;
  }
  const [r, g, b] = mix(base, toward, hi).map(v => (toward[0] ? Math.ceil(v) : Math.floor(v)));
  return `rgb(${r}, ${g}, ${b})`;
}
