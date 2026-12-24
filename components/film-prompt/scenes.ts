export interface Mark {
  d: string;
  /** A color, or `@name` for one of the shared gradients in `GRADIENTS`. */
  fill?: string;
  stroke?: string;
  width?: number;
  opacity?: number;
  /** Fill with the even-odd rule, so an inner subpath cuts a hole. */
  evenodd?: boolean;
}

export interface FilmScene {
  id: string;
  /** An accessible name for the picture. */
  label: string;
  blocks: readonly Mark[];
  far: readonly Mark[];
  haze: readonly Mark[];
  near: readonly Mark[];
  detail: readonly Mark[];
}

export const LAYERS = ["blocks", "far", "haze", "near", "detail"] as const;
export type Layer = (typeof LAYERS)[number];

type Stop = [offset: number, color: string, opacity?: number];
export const GRADIENTS: Record<string, { radial?: boolean; stops: Stop[] }> = {
  sky: { stops: [[0, "#6D8294"], [0.55, "#A5B4C0"], [1, "#CAD4DB"]] },
  water: { stops: [[0, "#A6B5C1"], [1, "#4C5F71"]] },
  ground: { stops: [[0, "#A3B1BC"], [1, "#4F6172"]] },
  glow: { radial: true, stops: [[0, "#FFF3D2", 1], [0.16, "#FFD993", 0.9], [0.45, "#F4B562", 0.34], [1, "#EFA04C", 0]] },
  fog: { stops: [[0, "#DDE5EA", 0], [0.5, "#DDE5EA", 1], [1, "#DDE5EA", 0]] },
  beam: { stops: [[0, "#FFD48C", 0.85], [1, "#FFD48C", 0]] },
};

const INK = { far2: "#B6C3CC", far: "#9FAFBB", mid: "#6F8191", near: "#1F2A34", nearest: "#151D24" };
const WARM = { glass: "#FFE2A2", core: "#FFF7E2", lit: "#EDB56C", shimmer: "#FFDA9C" };
const RIPPLE = "#C4D0D8";

type Pt = readonly [number, number];
const n = (v: number) => +v.toFixed(1);
const pts = (list: readonly Pt[]) => list.map(([x, y]) => `${n(x)} ${n(y)}`).join("L");
const poly = (list: readonly Pt[]) => `M${pts(list)}Z`;
const open = (list: readonly Pt[]) => `M${pts(list)}`;
const rect = (x: number, y: number, w: number, h: number) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const ellipse = (cx: number, cy: number, rx: number, ry = rx) =>
  `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(rx * 2)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-rx * 2)} 0Z`;
const fogBand = (y: number, h: number, opacity: number): Mark => ({ d: rect(-10, y, 232, h), fill: "@fog", opacity });

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function pine(x: number, base: number, h: number, w: number, r: () => number) {
  const tiers = 6;
  const trunkTop = base - h * 0.1;
  const tw = Math.max(0.6, w * 0.05);
  const step = (h * 0.9) / tiers;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < tiers; i++) {
    const y = trunkTop - step * i;
    const hw = (w / 2) * (1 - i / tiers);
    left.push([x - hw * (0.85 + r() * 0.3), y + r() * 1.2], [x - hw * 0.32, y - step * 0.6]);
    right.push([x + hw * (0.85 + r() * 0.3), y + r() * 1.2], [x + hw * 0.32, y - step * 0.6]);
  }
  return poly([[x - tw, base], [x - tw, trunkTop], ...left, [x, base - h], ...right.reverse(), [x + tw, trunkTop], [x + tw, base]]);
}

function pineRow(from: number, to: number, base: number, h: [number, number], seed: number, gap?: [number, number]) {
  const r = rng(seed);
  const trees: string[] = [];
  for (let x = from; x < to; x += 5 + r() * 7) {
    if (gap && x > gap[0] && x < gap[1]) continue;
    const height = h[0] + r() * (h[1] - h[0]);
    trees.push(pine(x, base + r() * 2, height, height * (0.34 + r() * 0.12), r));
  }
  return trees.join("");
}

function glints(x: number, y0: number, y1: number, count: number, spread: number, seed: number) {
  const r = rng(seed);
  let d = "";
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = y0 + (y1 - y0) * t;
    const w = 3 + (spread * (0.4 + t * 0.6)) * (0.5 + r() * 0.5);
    const cx = x + (r() - 0.5) * (2 + t * 6);
    d += open([[cx - w / 2, y], [cx + w / 2, y]]);
  }
  return d;
}

function broken(x0: number, x1: number, y0: number, y1: number, rows: number, seed: number) {
  const r = rng(seed);
  let d = "";
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const y = y0 + (y1 - y0) * t;
    const inset = (x1 - x0) * 0.22 * t;
    for (let x = x0 + inset + r() * 4; x < x1 - inset; x += 4 + r() * 6) {
      const w = 2 + r() * 7 * (1 - t * 0.5);
      d += open([[x, y + (r() - 0.5)], [Math.min(x + w, x1 - inset), y]]);
      x += w;
    }
  }
  return d;
}

function tuft(x: number, y: number, w: number, r: () => number) {
  const blades = 9;
  const top: Pt[] = [];
  for (let i = 0; i <= blades; i++) {
    const bx = x - w + (2 * w * i) / blades;
    const edge = 1 - Math.abs(i / blades - 0.5) * 1.6;
    top.push([bx + (r() - 0.5) * w * 0.25, y - w * (0.25 + edge * (0.35 + r() * 0.5))], [bx + w / blades, y - w * 0.12 * edge]);
  }
  return poly([[x - w * 1.1, y], ...top.slice(0, -1), [x + w * 1.1, y]]);
}

function ripples(area: [x0: number, y0: number, x1: number, y1: number], count: number, seed: number, avoid?: [number, number]) {
  const r = rng(seed);
  let d = "";
  for (let i = 0; i < count; i++) {
    const y = area[1] + (area[3] - area[1]) * r();
    const x = area[0] + (area[2] - area[0]) * r();
    if (avoid && x > avoid[0] && x < avoid[1]) continue;
    const w = 3 + ((y - area[1]) / (area[3] - area[1])) * 9 * (0.5 + r());
    d += open([[x, y], [x + w, y]]);
  }
  return d;
}

function lantern(cx: number, cy: number, s: number, ink: string) {
  const gw = 4.6 * s, gh = 6.5 * s;
  const top = cy - gh - 5 * s;
  return {
    hook: top - 6 * s,
    glass: { d: rect(cx - gw, cy - gh, gw * 2, gh * 2), fill: WARM.glass } satisfies Mark,
    frame: [
      { d: poly([[cx - 3 * s, top], [cx + 3 * s, top], [cx + 7.2 * s, cy - gh], [cx - 7.2 * s, cy - gh]]), fill: ink },
      { d: rect(cx - 1.2 * s, top - 1.4 * s, 2.4 * s, 1.6 * s), fill: ink },
      { d: ellipse(cx, top - 3.6 * s, 2.3 * s), stroke: ink, width: 1.1 * s },
      { d: rect(cx - 6.2 * s, cy + gh, 12.4 * s, 2.6 * s), fill: ink },
      { d: rect(cx - gw - 0.5 * s, cy - gh, 1.4 * s, gh * 2), fill: ink },
      { d: rect(cx + gw - 0.9 * s, cy - gh, 1.4 * s, gh * 2), fill: ink },
    ] satisfies Mark[],
    flame: [
      { d: `M${n(cx)} ${n(cy - 3.8 * s)}C${n(cx + 2.2 * s)} ${n(cy - 0.8 * s)} ${n(cx + 2.2 * s)} ${n(cy + 2.8 * s)} ${n(cx)} ${n(cy + 2.8 * s)}C${n(cx - 2.2 * s)} ${n(cy + 2.8 * s)} ${n(cx - 2.2 * s)} ${n(cy - 0.8 * s)} ${n(cx)} ${n(cy - 3.8 * s)}Z`, fill: WARM.core },
      { d: open([[cx - gw + 1.6 * s, cy + gh - 0.2 * s], [cx + gw - 1.6 * s, cy + gh - 0.2 * s]]), stroke: ink, width: 0.6 * s, opacity: 0.5 },
    ] satisfies Mark[],
  };
}

function pier(): FilmScene {
  const L = lantern(106, 76, 1, INK.near);
  const back = (t: number): Pt => [90 - 110 * t, 108 + 42 * t];
  const front = (t: number): Pt => [108 - 58 * t, 111 + 73 * t];
  const posts = [0.14, 0.36, 0.62, 0.92].map(t => {
    const [x, y] = front(t);
    const w = 1.6 + 5 * t;
    return { x, y, w, above: t > 0.2 ? 4 + 11 * t : 0, below: 7 + 14 * t };
  });
  const tops = posts.filter(p => p.above).map(p => [p.x, p.y - p.above + 1] as Pt);
  let rope = "";
  for (let i = 0; i < tops.length - 1; i++) {
    const [a, b] = [tops[i], tops[i + 1]];
    rope += `M${n(a[0])} ${n(a[1])}Q${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2 + 5 + i * 2)} ${n(b[0])} ${n(b[1])}`;
  }
  return {
    id: "pier",
    label: "A lantern at the end of a wooden pier",
    blocks: [
      { d: rect(0, 0, 212, 176), fill: "@sky" },
      { d: rect(0, 100, 212, 76), fill: "@water" },
      { d: ellipse(106, 76, 60), fill: "@glow" },
      { d: ellipse(106, 146, 22, 34), fill: "@glow", opacity: 0.4 },
      { d: rect(101, 115, 10, 61), fill: "@beam", opacity: 0.7 },
      L.glass,
    ],
    far: [
      { d: pineRow(-6, 220, 99, [7, 18], 3) + rect(-10, 97, 232, 4), fill: INK.far2 },
      { d: pineRow(128, 220, 101, [14, 26], 5) + rect(126, 99, 96, 3), fill: INK.far },
      { d: rect(150, 90, 1.4, 15) + rect(157, 91, 1.4, 14) + rect(164, 92, 1.3, 13) + rect(149, 92.5, 17, 1), fill: INK.mid, opacity: 0.8 },
    ],
    haze: [fogBand(80, 32, 0.8), fogBand(34, 36, 0.35)],
    near: [
      { d: poly([[-20, 150], back(0), front(0), [50, 184], [-20, 184]]), fill: "#33414D" },
      { d: poly([front(0), [108, 114.5], [50, 192], front(1)]), fill: INK.nearest },
      ...posts.map(p => ({ d: rect(p.x - p.w / 2, p.y - p.above, p.w, p.above + 3 + p.below), fill: INK.nearest })),
      { d: rect(93, 54, 2.4, 56), fill: INK.near },
      { d: "M94.2 56Q100 51.5 106 55.5L106 59.5", stroke: INK.near, width: 1.4 },
      ...L.frame,
    ],
    detail: [
      ...[0.07, 0.15, 0.24, 0.34, 0.46, 0.6, 0.76, 0.94].map(t => ({ d: open([back(t), front(t)]), stroke: "#24303B", width: 0.4 + t })),
      { d: ellipse(100, 111.5, 16, 3.5), fill: "@glow", opacity: 0.8 },
      { d: open([front(0), front(0.5)]), stroke: WARM.lit, width: 0.8, opacity: 0.55 },
      { d: rope, stroke: INK.nearest, width: 0.8 },
      { d: glints(106, 118, 172, 9, 16, 7), stroke: WARM.shimmer, width: 1.1, opacity: 0.85 },
      { d: ripples([112, 104, 212, 174], 26, 9) + ripples([60, 104, 100, 112], 4, 13), stroke: RIPPLE, width: 0.8, opacity: 0.6 },
      { d: ellipse(106, 76, 30), fill: "@glow", opacity: 0.55 },
      ...L.flame,
      { d: "M100 150C120 145 150 147 170 152C188 156 206 154 222 150L222 162C196 166 160 162 130 160C114 159 104 158 100 150Z", fill: "@fog", opacity: 0.45 },
    ],
  };
}

function woods(): FilmScene {
  const L = lantern(111, 126, 0.8, INK.near);
  const r = rng(21);
  const trunk = (x: number, base: number, w: number) => poly([[x - w / 2, base], [x - w * 0.32, -4], [x + w * 0.32, -4], [x + w / 2, base]]);
  let needles = "";
  for (let i = 0; i <= 34; i++) {
    const t = i / 34;
    const x = -4 + 88 * t * (1 - 0.04 * t) + (r() - 0.5);
    const y = 10 + 4 * t + 20 * t * t;
    const len = (1 - t * 0.6) * (5 + r() * 5);
    for (const lean of [-0.7, 0.1, 0.8]) {
      needles += open([[x, y], [x + (lean + (r() - 0.5) * 0.5) * len * 0.7, y + len * (0.7 + r() * 0.4)]]);
    }
  }
  return {
    id: "woods",
    label: "Someone carrying a lantern along a path through the woods",
    blocks: [
      { d: rect(0, 0, 212, 176), fill: "@sky" },
      { d: rect(0, 106, 212, 70), fill: "@ground" },
      { d: poly([[101, 108], [111, 108], [156, 176], [56, 176]]), fill: "#C3CDD4", opacity: 0.55 },
      { d: ellipse(111, 124, 54), fill: "@glow" },
      { d: ellipse(108, 141, 40, 10), fill: "@glow", opacity: 0.6 },
      L.glass,
    ],
    far: [
      { d: pineRow(-6, 220, 108, [18, 34], 4, [96, 118]), fill: INK.far2 },
      { d: pineRow(-6, 220, 111, [32, 58], 8, [92, 122]), fill: INK.far },
    ],
    haze: [fogBand(84, 40, 0.75), fogBand(26, 40, 0.3)],
    near: [
      { d: trunk(46, 122, 4.6) + trunk(72, 119, 3.6) + trunk(142, 119, 3.8) + trunk(165, 123, 5) + pine(28, 124, 92, 34, r) + pine(190, 125, 98, 36, r), fill: INK.mid },
      { d: trunk(8, 182, 18) + trunk(205, 182, 22), fill: INK.near },
      { d: "M-4 10Q36 14 84 34", stroke: INK.near, width: 2.4 },
      { d: needles, stroke: INK.near, width: 0.9 },
      { d: "M-10 176L-10 156C0 150 10 152 18 146C26 150 34 152 44 160C50 162 56 170 58 176Z" + "M222 176L222 152C212 148 200 152 192 148C184 154 172 156 162 166C158 170 156 174 156 176Z", fill: INK.nearest },
      { d: "M98 95.5C101.6 95.5 103.4 98.6 103.4 102C104.4 104.2 106 106 106.4 108.6L108.8 138.6Q99 140.6 89.4 139L92 109C92 106 92.6 103.4 93 101C93.4 97.8 95.4 95.5 98 95.5Z", fill: INK.near },
      { d: "M104.6 108.4Q108.2 109.6 111 113.4", stroke: INK.near, width: 2.6 },
      ...L.frame,
    ],
    detail: [
      { d: poly([[90, 139], [106, 139.5], [66, 149], [56, 147]]), fill: INK.near, opacity: 0.22 },
      { d: "M103.4 102C104.4 104.2 106 106 106.4 108.6L108.8 138.6", stroke: WARM.lit, width: 0.9, opacity: 0.8 },
      { d: ellipse(98, 139.8, 10, 1.6), fill: INK.nearest, opacity: 0.5 },
      { d: ellipse(122, 150, 2.6, 0.9) + ellipse(92, 158, 3.4, 1.1) + ellipse(117, 167, 4.4, 1.4), fill: "#8E9DA9", opacity: 0.55 },
      { d: [118, 126, 136, 148, 160, 172].flatMap((y, i) => {
        const t = (y - 108) / 68;
        const w = 2 + t * 9;
        return [tuft(101 - 45 * t - w * 0.9, y, w, r), tuft(111 + 45 * t + w * (0.9 + (i % 2) * 0.4), y + 2, w * 0.8, r)];
      }).join(""), fill: INK.near, opacity: 0.6 },
      { d: open([[0, 140], [6, 128]]) + open([[204, 140], [210, 130]]), stroke: INK.near, width: 1.4 },
      { d: ellipse(111, 126, 26), fill: "@glow", opacity: 0.55 },
      ...L.flame,
      fogBand(146, 26, 0.4),
    ],
  };
}

function boat(): FilmScene {
  const L = lantern(105, 84, 0.95, INK.near);
  const water = 127;
  let reeds = "";
  let heads = "";
  const r = rng(31);
  for (const x of [2, 7, 12, 19, 146, 151, 155, 161, 168, 191, 197, 203, 209]) {
    const top = 120 + r() * 20;
    const lean = (r() - 0.5) * 8;
    reeds += `M${x} 178Q${n(x + lean * 0.3)} ${n((top + 178) / 2)} ${n(x + lean)} ${n(top)}`;
    if (r() > 0.45) heads += ellipse(x + lean * 0.96, top + 4, 1.4, 4);
  }
  return {
    id: "boat",
    label: "A lantern on a boat's bow, mirrored in the water",
    blocks: [
      { d: rect(0, 0, 212, 176), fill: "@sky" },
      { d: rect(0, 104, 212, 72), fill: "@water" },
      { d: ellipse(105, 84, 58), fill: "@glow" },
      { d: ellipse(105, 160, 20, 24), fill: "@glow", opacity: 0.45 },
      { d: rect(100, 130, 10, 46), fill: "@beam", opacity: 0.7 },
      L.glass,
    ],
    far: [
      { d: "M-10 105C14 86 40 78 70 86C90 92 104 80 126 76C152 72 182 86 222 96L222 106L-10 106Z", fill: INK.far2 },
      { d: "M-10 106C20 98 44 96 66 100C86 104 104 98 120 100L120 107L-10 107Z" + pineRow(146, 220, 103, [8, 20], 6) + "M140 107C150 100 176 98 222 101L222 107Z", fill: INK.far },
    ],
    haze: [fogBand(88, 32, 0.8), fogBand(46, 34, 0.35)],
    near: [
      { d: "M30 116L112 113Q118 112 122 106L124.6 107.6Q121 121 108 128.4L44 129.2Q34 127 30 116Z", fill: INK.near },
      { d: "M66 116C66 106 70 100 75 99C78 98.5 80 100 80.6 103C82 106 83 111 83.4 116Z" + ellipse(76.4, 95.6, 3.6, 3.9), fill: INK.near },
      { d: "M81 108L54 136", stroke: INK.near, width: 1.4 },
      { d: poly([[56.5, 133.5], [51, 139], [49, 137.4], [54.4, 131.8]]), fill: INK.near },
      { d: rect(112.4, 63, 1.8, 51), fill: INK.near },
      { d: `M113.3 64Q112.4 59.6 106.4 60.6L105 ${n(L.hook + 0.6)}`, stroke: INK.near, width: 1.3 },
      ...L.frame,
      { d: reeds, stroke: INK.nearest, width: 1.1 },
      { d: heads, fill: INK.nearest },
    ],
    detail: [
      { d: "M108 113.4Q118 112 122 106", stroke: WARM.lit, width: 0.9, opacity: 0.85 },
      { d: broken(44, 112, water + 4, 148, 6, 17), stroke: INK.near, width: 1.4, opacity: 0.32 },
      { d: glints(105, 132, 174, 8, 14, 19), stroke: WARM.shimmer, width: 1.1, opacity: 0.9 },
      { d: rect(101, 162, 8, 8), fill: WARM.glass, opacity: 0.45 },
      { d: ripples([0, 108, 212, 176], 30, 23, [36, 128]), stroke: RIPPLE, width: 0.8, opacity: 0.55 },
      { d: ellipse(105, 84, 28), fill: "@glow", opacity: 0.55 },
      ...L.flame,
      { d: "M-10 142C20 136 46 140 70 144C96 148 120 146 140 140C164 134 196 138 222 142L222 154C190 152 160 152 136 154C110 156 80 156 56 152C32 148 10 148 -10 152Z", fill: "@fog", opacity: 0.35 },
    ],
  };
}

function window_(): FilmScene {
  const L = lantern(106, 110, 1.1, INK.near);
  const r = rng(41);
  const opening = "M66 120L66 44A40 40 0 0 1 146 44L146 120Z";
  return {
    id: "window",
    label: "A lantern on a window sill, the fog outside",
    blocks: [
      { d: rect(0, 0, 212, 176), fill: "@sky" },
      { d: rect(-10, -10, 232, 196) + opening, fill: "#34414C", evenodd: true },
      { d: ellipse(106, 110, 66), fill: "@glow" },
      L.glass,
    ],
    far: [
      { d: pineRow(72, 142, 108, [16, 30], 12), fill: INK.far2 },
      { d: pineRow(74, 140, 113, [28, 46], 14, [96, 116]), fill: INK.far },
    ],
    haze: [fogBand(88, 34, 0.8), fogBand(60, 30, 0.45), fogBand(18, 36, 0.3)],
    near: [
      { d: pine(134, 121, 80, 30, r) + rect(66, 103, 80, 1.6) + [72, 86, 124, 138].map(x => rect(x, 100, 2.4, 22)).join(""), fill: INK.mid },
      { d: rect(-10, -10, 232, 196) + opening, fill: "#25303A", evenodd: true },
      { d: opening, stroke: "#36444F", width: 4.4 },
      { d: rect(104.8, 4, 2.4, 116) + rect(66, 62, 80, 2.4), fill: "#36444F" },
      { d: "M42 -4L82 -4Q72 40 74 80Q75.4 104 70.6 119L50 119Q56 80 48 40Q46 18 42 -4Z", fill: "#1A232B" },
      { d: rect(54, 119, 104, 6.6), fill: "#3B4853" },
      { d: rect(56, 125.6, 100, 4), fill: "#1C252D" },
      { d: rect(127, 113, 17, 3.2) + rect(129, 109.8, 13, 3.2) + rect(130, 106.6, 10, 3.2), fill: "#1A232B" },
      L.glass,
      ...L.frame,
    ],
    detail: [
      { d: ellipse(106, 108, 80, 64), fill: "@glow", opacity: 0.24 },
      { d: ellipse(106, 119.6, 36, 3.2), fill: "@glow", opacity: 0.95 },
      { d: open([[127.4, 113], [144, 113]]) + open([[129.4, 109.8], [142, 109.8]]), stroke: WARM.lit, width: 0.7, opacity: 0.6 },
      { d: open([[70.4, 116], [72.4, 96], [73, 78]]), stroke: WARM.lit, width: 0.8, opacity: 0.45 },
      { d: open([[66, 64.4], [146, 64.4]]) + open([[107.2, 64], [107.2, 96]]), stroke: WARM.lit, width: 0.6, opacity: 0.4 },
      { d: ellipse(106, 110, 26), fill: "@glow", opacity: 0.5 },
      ...L.flame,
    ],
  };
}

export const SCENES: readonly FilmScene[] = [pier(), woods(), boat(), window_()];
