export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function tween(a: Box, b: Box, t: number): Box {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    w: mix(a.w, b.w, t),
    h: mix(a.h, b.h, t),
  };
}

function contour(
  box: Box,
  distance: (x: number, y: number) => number,
  length: number,
) {
  const step = 2;
  let start = box.x - box.w / 2 + 0.5;
  while (distance(start - step, box.y) < 0) start -= step;
  let x = start,
    y = box.y,
    dx = -step,
    dy = 0;
  const points: Point[] = [];
  const limit = 4 * (box.w + box.h + length + 50);
  do {
    const inside = distance(x, y);
    const t = inside / (inside - distance(x + dx, y + dy));
    points.push({ x: x + dx * t, y: y + dy * t });
    const u = -dy,
      v = dx;
    if (distance(x + u, y + v) >= 0) {
      dx = u;
      dy = v;
    } else {
      x += u;
      y += v;
      if (distance(x + dx, y + dy) < 0) {
        x += dx;
        y += dy;
        dx = -u;
        dy = -v;
      }
    }
  } while (
    (Math.abs(x - start) > 0.001 ||
      Math.abs(y - box.y) > 0.001 ||
      dx !== -step) &&
    points.length < limit
  );

  const end = (a: Point, b: Point) =>
    (0.5 * (a.x + b.x)).toFixed(2) + " " + (0.5 * (a.y + b.y)).toFixed(2);
  let d = "M" + end(points.at(-1)!, points[0]) + "Q";
  points.forEach((p, i) => {
    d +=
      " " +
      p.x.toFixed(2) +
      " " +
      p.y.toFixed(2) +
      " " +
      end(p, points[(i + 1) % points.length]);
  });
  return d + "Z";
}

function blend(a: number, b: number, k: number) {
  const overlap = Math.max(0, k - Math.abs(a - b));
  return Math.min(a, b) - (overlap * overlap) / (4 * k);
}

export function rounded({ x, y, w, h }: Box) {
  const r = Math.min(12, w / 2, h / 2);
  const corner = `a${r} ${r} 0 0 1`;
  return `M${x - w / 2} ${y - h / 2 + r} ${corner} ${r} ${-r} h${w - 2 * r} ${corner} ${r} ${r} v${h - 2 * r} ${corner} ${-r} ${r} h${2 * r - w} ${corner} ${-r} ${-r}Z`;
}

export function pull(box: Box, tip: Point, bulb = 11) {
  const root = box.x + box.w / 2 - 17;
  const dx = tip.x - root,
    dy = tip.y - box.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return rounded(box);
  const waist = 2.8 + 6 * Math.exp(-length / 50);
  return contour(
    box,
    (x, y) => {
      const a = Math.abs(x - box.x) - box.w / 2 + 12;
      const b = Math.abs(y - box.y) - box.h / 2 + 12;
      const row =
        Math.hypot(Math.max(a, 0), Math.max(b, 0)) +
        Math.min(Math.max(a, b), 0) -
        12;
      const t = Math.min(
        1,
        Math.max(0, ((x - root) * dx + (y - box.y) * dy) / (length * length)),
      );
      const radius = waist + (12.5 - waist) * (1 - t) ** 2;
      const neck = Math.hypot(x - root - t * dx, y - box.y - t * dy) - radius;
      const head = Math.hypot(x - tip.x, y - tip.y) - bulb;
      return blend(row, bulb > 0 ? blend(neck, head, 9) : neck, 11);
    },
    length,
  );
}
