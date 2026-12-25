"use client";

import { glass, gloss } from "@/lib/marble";
import { useReducedMotion } from "@/lib/use-reduced-motion";

export interface HuddleRingProps {
  /** Three names, the local user last. */
  participants?: readonly [string, string, string];
  joined: boolean;
  muted: boolean;
  speaker?: 0 | 1 | 2 | null;
  level?: number;
  onJoinedChange: (joined: boolean) => void;
  onMutedChange: (muted: boolean) => void;
}

const people = ["Mena", "Mina", "Theo"] as const;

const button = "dl-focus-ring absolute grid h-[52px] cursor-pointer place-items-center rounded-full motion-safe:active:scale-[.97] transition-[scale] motion-reduce:transition-none duration-dl-press ease-dl-press";
const icon = (name: string) => `url(/huddle-ring/${name}.svg) center / 20px 20px no-repeat`;

export function HuddleRing({
  participants = people, joined, muted, speaker = null, level = 0.5, onJoinedChange, onMutedChange,
}: HuddleRingProps) {
  const reduced = useReducedMotion();
  const active = joined && !(muted && speaker === 2) ? speaker : null;
  const speaking = active !== null;
  const travel = reduced ? "none" : "transform var(--dl-motion-travel)";
  const fade = (show: boolean) => ({
    opacity: Number(show),
    transition: reduced ? "opacity var(--dl-motion-exit)" : show ? "opacity var(--dl-motion-enter) 55ms" : "opacity var(--dl-motion-press)",
  });

  const centers = !joined ? [-38, 38, 106] : !speaking ? [-67, 9, 76]
    : active === 0 ? [-74, 8, 82] : active === 1 ? [-82, 0, 82] : [-82, -8, 74];
  const clip = speaking ? 19.5 : joined ? 0 : 1;
  return (
    <div role="group" aria-label="Huddle" className="relative h-[150px] w-[232px] select-none font-sans font-semibold">
      <div className="absolute inset-x-0 top-0 grid h-[76px] place-items-center">
        {participants.map((name, index) => {
          const local = index === 2;
          const size = !joined && local ? 22 : active === index ? 76 : speaking ? 60 : local ? 46 : 64;
          return (
            <span key={index} data-person={name} aria-hidden={local && !joined}
              className="absolute size-16 rounded-full"
              style={{
                opacity: local ? !joined ? 0 : speaking ? 1 : 0.6 : 1,
                transform: `translateX(${centers[index]}px) scale(${size / 64})`,
                transition: reduced ? "opacity var(--dl-motion-exit)" :
                  `${travel}, opacity var(--dl-motion-${joined ? "enter" : "exit"})`,
              }}>
              <span className="absolute inset-0 rounded-full motion-safe:animate-dl-turn"
                style={{ backgroundImage: glass(name), animationPlayState: active === index ? "running" : "paused" }} />
              <span className="absolute inset-0 rounded-full" style={{ backgroundImage: gloss(name) }} />
            </span>
          );
        })}
        <span aria-hidden className="absolute size-[82px] rounded-full border-[3px] border-dl-ink-primary"
          style={{
            opacity: Number(speaking),
            transform: `translateX(${centers[active ?? 1]}px)`,
            scale: reduced ? 1 : 0.98 + Math.min(1, Math.max(0, level)) * 0.04,
            transition: reduced ? "opacity var(--dl-motion-exit)" :
              `${travel}, scale var(--dl-motion-press), opacity var(--dl-motion-${speaking ? "enter" : "exit"})`,
          }} />
      </div>
      <div className="absolute inset-x-0 bottom-0 grid h-[52px] place-items-center"
        style={{ transform: `translateY(${speaking ? 0 : -6}px)`, transition: travel }}>
        <button type="button" aria-label="Mute microphone" aria-pressed={muted} disabled={!joined} onClick={() => onMutedChange(!muted)}
          className={`${button} w-[52px] bg-dl-canvas text-dl-ink-primary shadow-[0_8px_22px_#00000014,inset_0_0_0_1px_#09090b0d] disabled:pointer-events-none`}
          style={{
            transform: `translateX(${!joined ? 0 : speaking ? -30 : -49.5}px)`,
            opacity: Number(joined),
            transition: reduced ? "opacity var(--dl-motion-exit)" : `${travel}, scale var(--dl-motion-press), opacity var(--dl-motion-${joined ? "enter" : "exit"})`,
          }}>
          <span className="absolute inset-0 rounded-full bg-dl-inverse" style={fade(muted)} />
          <span className="absolute size-5 bg-current" style={{ mask: icon("mic"), ...fade(!muted) }} />
          <span className="absolute size-5 bg-dl-ink-inverse" style={{
            mask: icon("muted"), clipPath: muted ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)",
            transition: reduced ? "none" : "clip-path var(--dl-motion-enter)",
          }} />
        </button>
        <button type="button" aria-label={joined ? "Leave" : "Join"}
          onClick={() => onJoinedChange(!joined)}
          className={`${button} w-[91px] text-[17px] text-white`}
          style={{
            transform: `translateX(${joined ? 30 : 0}px)`,
            transition: reduced ? "none" : `${travel}, scale var(--dl-motion-press)`,
            width: speaking ? 52 : 91,
          }}>
          <span className="absolute grid h-full w-[91px] place-items-center"
            style={{ clipPath: `inset(0 ${clip}px round 26px)`, transition: reduced ? "none" : "clip-path var(--dl-motion-travel)" }}>
            <span className="absolute inset-0 bg-dl-inverse" style={{
              opacity: Number(!joined),
              transition: joined ? "opacity 0s linear calc(var(--dl-motion-enter-duration) + 55ms)" : "none",
            }} />
            <span className="absolute inset-0 bg-dl-danger" style={fade(joined)} />
            <span className="absolute text-dl-ink-inverse" style={fade(!joined)}>Join</span>
            <span className="absolute" style={fade(joined && !speaking)}>Leave</span>
            <span className="absolute size-5 bg-current" style={{
              mask: icon("leave"), ...fade(speaking), scale: speaking || reduced ? 1 : 0.8,
              transition: reduced ? "opacity var(--dl-motion-exit)" : "opacity var(--dl-motion-exit), scale var(--dl-motion-micro)",
            }} />
          </span>
        </button>
      </div>
      <span role="status" className="sr-only">{!joined ? "" : speaking ? `${participants[active]} speaking` : "Joined"}</span>
    </div>
  );
}
