export interface Patch { color: string; points: number[] }

const EDGE = 5;
const MOST_POINTS = 1600;

export function push(patches: readonly Patch[], cx: number, cy: number, area: number) {
  for (const { points } of patches) {
    for (let i = 0; i < points.length; i += 2) {
      const dx = points[i] - cx;
      const dy = points[i + 1] - cy;
      const k = Math.sqrt(1 + area / (dx * dx + dy * dy || 1e-6));
      points[i] = cx + dx * k;
      points[i + 1] = cy + dy * k;
    }
  }
}

export function drop(cx: number, cy: number, color: string): Patch {
  return { color, points: Array.from({ length: 96 }, (_, i) => {
    const angle = (Math.floor(i / 2) / 48) * Math.PI * 2;
    return i % 2 ? cy + Math.sin(angle) * 0.6 : cx + Math.cos(angle) * 0.6;
  }) };
}

export function comb(patches: readonly Patch[], ax: number, ay: number, bx: number, by: number, reach = 13) {
  const dx = bx - ax;
  const dy = by - ay;
  const long = dx * dx + dy * dy;
  if (!long) return;
  for (const { points } of patches) {
    for (let i = 0; i < points.length; i += 2) {
      const t = Math.min(1, Math.max(0, ((points[i] - ax) * dx + (points[i + 1] - ay) * dy) / long));
      const away = Math.hypot(points[i] - ax - dx * t, points[i + 1] - ay - dy * t);
      const pull = 0.96 * 2 ** (-away / reach);
      points[i] += dx * pull;
      points[i + 1] += dy * pull;
    }
  }
}

export function smooth(patches: readonly Patch[]) {
  for (const patch of patches) {
    const { points } = patch;
    if (points.length > MOST_POINTS * 2) continue;
    let out: number[] | null = null;
    for (let i = 0; i < points.length; i += 2) {
      const j = (i + 2) % points.length;
      const cut = Math.min(8, Math.ceil(Math.hypot(points[j] - points[i], points[j + 1] - points[i + 1]) / EDGE));
      if (cut > 1 && !out) out = points.slice(0, i);
      if (!out) continue;
      for (let k = 0; k < cut; k++) out.push(points[i] + ((points[j] - points[i]) * k) / cut, points[i + 1] + ((points[j + 1] - points[i + 1]) * k) / cut);
    }
    if (out) patch.points = out;
  }
}

export function paint(context: CanvasRenderingContext2D, patches: readonly Patch[], water: string, size: number, scale: number) {
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.fillStyle = water;
  context.fillRect(0, 0, size, size);
  for (const { color, points } of patches) {
    context.beginPath();
    const n = points.length;
    context.moveTo((points[n - 2] + points[0]) / 2, (points[n - 1] + points[1]) / 2);
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      context.quadraticCurveTo(points[i], points[i + 1], (points[i] + points[j]) / 2, (points[i + 1] + points[j + 1]) / 2);
    }
    context.fillStyle = color;
    context.fill();
  }
}

export function firstSheet(inks: readonly string[], size: number): Patch[] {
  const patches: Patch[] = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 17; i++) {
    const x = (0.08 + 0.84 * random()) * size;
    const y = (0.08 + 0.84 * random()) * size;
    patches.push(drop(x, y, inks[i % inks.length]));
    push(patches, x, y, (17 + 20 * random()) ** 2);
    smooth(patches);
  }
  const strokes = [[0.16, 0, 1], [0.39, 1, -1], [0.62, 0, 1], [0.85, 1, -1]] as const;
  for (const [x, from, way] of strokes) {
    for (let k = 0; k < 24; k++) {
      const y = from + (way * k) / 24;
      comb(patches, x * size, y * size, x * size, (y + way / 24) * size, 20);
      if (k % 6 === 0) smooth(patches);
    }
  }
  smooth(patches);
  return patches;
}
