import { motion } from "motion/react";
import { EASE_PRESS, T_PRESS } from "@/lib/motion-tokens";

export function CardNetworkMark() {
  return (
    <svg aria-hidden="true" width="40" height="28" viewBox="0 0 40 28" fill="none" className="block">
      <path
        d="M14 27C21.1797 27 27 21.1797 27 14C27 6.8203 21.1797 1 14 1C6.8203 1 1 6.8203 1 14C1 21.1797 6.8203 27 14 27Z"
        fill="#FAFAFA"
        fillOpacity="0.9"
      />
      <path
        d="M26 27C33.1797 27 39 21.1797 39 14C39 6.8203 33.1797 1 26 1C18.8203 1 13 6.8203 13 14C13 21.1797 18.8203 27 26 27Z"
        fill="#FAFAFA"
        fillOpacity="0.45"
      />
    </svg>
  );
}

export function SnowflakeIcon() {
  return (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 21 21" fill="none" className="block">
      <path d="M1.75 10.5H19.25" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10.5 1.75V19.25" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.5 14L14 10.5L17.5 7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.5 7L7 10.5L3.5 14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 3.5L10.5 7L7 3.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 17.5L10.5 14L14 17.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LockIcon({ open, reduced }: { open: boolean; reduced: boolean }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" className="block overflow-visible">
      <path
        d="M3.75 8.25H14.25C15.0784 8.25 15.75 8.92157 15.75 9.75V15C15.75 15.8284 15.0784 16.5 14.25 16.5H3.75C2.92157 16.5 2.25 15.8284 2.25 15V9.75C2.25 8.92157 2.92157 8.25 3.75 8.25Z"
        stroke="#7E95A1"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <motion.path
        d="M5.25 8.25V5.25C5.25 4.25544 5.64509 3.30161 6.34835 2.59835C7.05161 1.89509 8.00544 1.5 9 1.5C9.99456 1.5 10.9484 1.89509 11.6517 2.59835C12.3549 3.30161 12.75 4.25544 12.75 5.25V8.25"
        stroke="#7E95A1"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ y: reduced ? 0 : open ? -2.6 : 0 }}
        transition={{ duration: reduced ? 0 : T_PRESS * 0.8, ease: EASE_PRESS }}
      />
    </svg>
  );
}
