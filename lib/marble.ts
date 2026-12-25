const GLASS = [
  ["#f0ab00", "#fff3a0", "#f4600f", "#ffffff"],
  ["#e8372c", "#ffb08f", "#861a58", "#ffe9e2"],
  ["#10b3d4", "#c9fff4", "#2466ff", "#ffffff"],
  ["#0cab76", "#c8f76a", "#0a6f86", "#ffffff"],
  ["#0f7c8c", "#9df2d2", "#143f9c", "#ffffff"],
  ["#86c916", "#f4ffb0", "#0b9a6a", "#ffffff"],
  ["#5b4bf5", "#a9c4ff", "#a12be0", "#ffffff"],
  ["#ff6f61", "#ffe0a8", "#e02d78", "#ffffff"],
  ["#2478ff", "#8fe0ff", "#4a2bf0", "#ffffff"],
  ["#8f57f0", "#ff9fe0", "#4326c9", "#ffffff"],
  ["#f96a1c", "#ffdc5e", "#d9252b", "#fff6dc"],
  ["#f3437e", "#ffc0d8", "#ff7a3d", "#fff3b8"],
];

function seedOf(name: string) {
  let hash = 30390;
  for (const letter of name.trim().toLowerCase().split(/[\s@._]/)[0]) hash = Math.imul(hash ^ letter.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return (hash ^ (hash >>> 13)) >>> 0;
}

function ribbon(width: number, angle: number, shift: number, twist: number) {
  const points = Array.from({ length: 20 }, (_, i) => {
    const side = i < 10 ? 1 : -1;
    const along = ((i < 10 ? i : 19 - i) / 9) * 2 - 1;
    const across = shift + side * width * Math.cos((along * Math.PI) / 2) ** 0.9;
    const wound = angle + twist * Math.exp(-(across ** 2 + (along * 1.25) ** 2) / 0.75 ** 2);
    const x = across * Math.cos(wound) - along * 1.25 * Math.sin(wound);
    const y = across * Math.sin(wound) + along * 1.25 * Math.cos(wound);
    return [32 + 32 * x, 32 + 32 * y];
  });
  const middle = ([ax, ay]: number[], [bx, by]: number[]) => `${((ax + bx) / 2).toFixed(1)} ${((ay + by) / 2).toFixed(1)}`;
  const bends = points.map((point, i) => `Q${point.map((v) => v.toFixed(1)).join(" ")} ${middle(point, points[(i + 1) % 20])}`);
  return `M${middle(points[19], points[0])}${bends.join("")}Z`;
}

const drawn = new Map<string, string>();
const glassOf = (name: string) => GLASS[seedOf(name) % GLASS.length];

export function gloss(name: string): string {
  return `radial-gradient(95% 95% at 32% 24%, rgb(255 255 255 / 0.62), rgb(255 255 255 / 0.12) 22%, rgb(255 255 255 / 0) 55%, ${glassOf(name)[2]}8c)`;
}

export function glass(name: string): string {
  const seed = seedOf(name);
  const key = String(seed);
  const known = drawn.get(key);
  if (known) return known;
  const [base, light, deep, core] = glassOf(name);
  const angle = (((seed >>> 8) % 360) * Math.PI) / 180;
  const twist = (seed & 0x100000 ? 1 : -1) * (2.3 + ((seed >>> 21) % 100) / 125);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>`
    + `<filter id='f' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='1.9'/></filter>`
    + `<path d='M0 0H64V64H0Z' fill='${base}'/><g filter='url(#f)'>`
    + `<path d='${ribbon(0.62, angle + 1.15, 0.1, twist)}' fill='${deep}' fill-opacity='.75'/>`
    + `<path d='${ribbon(0.4, angle, 0, twist)}' fill='${light}' fill-opacity='.92'/>`
    + `<path d='${ribbon(0.13, angle - 0.1, 0.1, twist)}' fill='${core}' fill-opacity='.95'/>`
    + `</g></svg>`;
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, "%27").replace(/%20/g, " ")}")`;
  drawn.set(key, image);
  return image;
}

export const marble = (name: string) => `${gloss(name)}, ${glass(name)}`;
