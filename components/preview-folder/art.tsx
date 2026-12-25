import type { ReactNode } from "react";

export type PreviewArt = { portrait?: ReactNode; landscape: ReactNode };

const BLUE = "#2478ff";
const NAVY = "#12356f";
const ORANGE = "#f96a1c";
const SHADE = "#a9cde8";

const Pine = ({ at, size = 1 }: { at: [number, number]; size?: number }) => (
  <g transform={`translate(${at.join(" ")}) scale(${size})`}>
    <circle cx="2.4" cy="4.6" r="10" fill={SHADE} />
    <path d="M11 0 7.6 2.8 8.4 7.1 4.1 7 1.9 10.8-1.4 8-5.5 9.5-6.2 5.2-10.3 3.8-8.1 0-10.3-3.8-6.2-5.2-5.5-9.5-1.4-8 1.9-10.8 4.1-7 8.4-7.1 7.6-2.8Z" fill="#0c8f66" />
    <circle cx="-1.3" cy="-1.3" r="4.6" fill="#3cc492" />
  </g>
);

const Skier = ({ at }: { at: [number, number] }) => (
  <g transform={`translate(${at.join(" ")})`}>
    <path d="M-4.2-9.5-1.7 10.5M1.9-10.5 4.4 9.5" stroke="#18181b" strokeWidth="2.1" strokeLinecap="round" />
    <ellipse cx="4.2" cy="4.2" rx="8.4" ry="5.2" fill={SHADE} fillOpacity="0.75" />
    <ellipse rx="8.4" ry="5" fill={ORANGE} />
    <circle cy="-0.6" r="3.7" fill="#ffd23f" />
  </g>
);

export const ART: Record<"cover" | "numbers" | "layout" | "marks" | "motion", PreviewArt> = {
  cover: {
    portrait: (
      <>
        <path d="M18-4C14 26 66 16 62 40C59 54 40 48 43 62M24-4C21 20 72 11 68 40C65 57 46 52 49 62" stroke="#8dbfe6" strokeWidth="2.1" />
        <Pine at={[78, 20]} size={0.92} />
        <Pine at={[12, 70]} />
        <Pine at={[80, 86]} size={0.82} />
        <Skier at={[46, 66]} />
      </>
    ),
    landscape: (
      <>
        <path d="M20-4C16 24 80 12 77 34C75 47 56 42 59 54M26-4C23 18 86 7 83 34C80 50 62 46 65 54" stroke="#8dbfe6" strokeWidth="2.1" />
        <Pine at={[101, 17]} size={0.92} />
        <Pine at={[15, 60]} />
        <Pine at={[106, 67]} size={0.76} />
        <Skier at={[62, 58]} />
      </>
    ),
  },
  numbers: {
    portrait: (
      <g strokeWidth="11" strokeLinecap="round">
        <path d="M16.6 83.2V57.2M35.9 83.2V35.4M56.1 83.2V47.8" stroke="white" />
        <path d="M75.4 83.2V20.8" stroke={ORANGE} />
      </g>
    ),
    landscape: (
      <g strokeWidth="14" strokeLinecap="round">
        <path d="M21.2 67.2V46.2M46 67.2V28.6M72 67.2V38.6" stroke="white" />
        <path d="M96.8 67.2V16.8" stroke={ORANGE} />
      </g>
    ),
  },
  layout: {
    portrait: (
      <>
        <rect x="12.9" y="16.6" width="66.2" height="37.5" rx="4.6" fill={BLUE} />
        <path d="M15.6 69.7H73.6" stroke="#9dbfe2" strokeWidth="5" strokeLinecap="round" />
        <path d="M17.6 85.3H40.6" stroke={ORANGE} strokeWidth="9" strokeLinecap="round" />
      </>
    ),
    landscape: (
      <>
        <rect x="16.5" y="13.4" width="85" height="30.3" rx="5.9" fill={BLUE} />
        <path d="M20 55.8H94.4" stroke="#9dbfe2" strokeWidth="6" strokeLinecap="round" />
        <path d="M22 69.4H46" stroke={ORANGE} strokeWidth="9" strokeLinecap="round" />
      </>
    ),
  },
  marks: {
    landscape: (
      <>
        <circle cx="47.2" cy="42" r="26" fill="white" />
        <circle cx="73.2" cy="42" r="26" fill={NAVY} fillOpacity="0.88" />
      </>
    ),
  },
  motion: {
    landscape: (
      <>
        <path d="M14.2 58.8C35.4 8.4 53.1 79.8 70.8 37.8C83 9 92 14 98 18" stroke="white" strokeWidth="5.9" strokeLinecap="round" />
        <circle cx="102" cy="20.6" r="7" fill={ORANGE} />
      </>
    ),
  },
};

export const BACK_PATH =
  "M0 28C0 16 8 10 18 10H78C88 10 90 26 102 26H222C232 26 240 34 240 44V170C240 181 231 190 220 190H20C9 190 0 181 0 170V28Z";
