import { memo } from "react";

export const TEXTURES = ["solid", "diagonal", "dots", "lines"] as const;
export type Texture = (typeof TEXTURES)[number];

const INK = "var(--dl-bg-inverse)";
const REACH = 26;
const rad = (deg: number) => (deg * Math.PI) / 180;
const f = (n: number) => n.toFixed(2);

type Frame = { cx: number; cy: number; r: number };
const at = ({ cx, cy }: Frame, radius: number, deg: number) => ({
  x: cx + radius * Math.cos(rad(deg)),
  y: cy - radius * Math.sin(rad(deg)),
});

export const ArcTexture = memo(function ArcTexture({ kind, ...frame }: Frame & { kind: Exclude<Texture, "solid"> }) {
  if (kind === "lines") {
    const rings = Array.from({ length: 11 }, (_, i) => frame.r + (i - 5) * 4.2);
    return (
      <g fill="none" stroke={INK} strokeWidth={1.3}>
        {rings.map(r => <path key={r} d={`M${f(frame.cx - r)} ${frame.cy}A${f(r)} ${f(r)} 0 0 1 ${f(frame.cx + r)} ${frame.cy}`} />)}
      </g>
    );
  }
  if (kind === "diagonal") {
    const ticks = Array.from({ length: 74 }, (_, i) => 192 - i * 2.9);
    return (
      <g fill="none" stroke={INK} strokeWidth={2}>
        {ticks.map(deg => {
          const a = at(frame, frame.r - REACH, deg + 10);
          const b = at(frame, frame.r + REACH, deg - 10);
          return <path key={deg} d={`M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`} />;
        })}
      </g>
    );
  }
  const step = 4.2;
  const dots = [-25, -15, -5, 5, 15, 25].flatMap((offset, ring) =>
    Array.from({ length: 49 }, (_, i) => {
      const deg = 184 - i * step - (ring % 2 ? step / 2 : 0);
      const p = at(frame, frame.r + offset, deg);
      return <circle key={`${ring}-${i}`} cx={f(p.x)} cy={f(p.y)} r={1.8} />;
    }));
  return <g fill={INK}>{dots}</g>;
});

export function SwatchTexture({ kind }: { kind: Texture }) {
  return (
    <svg aria-hidden viewBox="0 0 12 12" className="absolute inset-0 size-full">
      {kind === "solid" && <rect width="12" height="12" fill={INK} />}
      {kind === "diagonal" && (
        <path d="M0 2L2 0M0 6L6 0M0 10L10 0M2 12L12 2M6 12L12 6M10 12L12 10" stroke={INK} strokeWidth="1.4" fill="none" />
      )}
      {kind === "dots" && (
        <g fill={INK}>
          {[2.4, 6, 9.6].flatMap(x => [2.4, 6, 9.6].map(y => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.15" />))}
        </g>
      )}
      {kind === "lines" && (
        <path d="M0 2H12M0 4.7H12M0 7.3H12M0 10H12" stroke={INK} strokeWidth="1.1" fill="none" />
      )}
    </svg>
  );
}
