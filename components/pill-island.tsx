"use client";

import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
} from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import {
  EASE_ENTER,
  EASE_TRAVEL,
  T_ENTER,
  T_EXIT,
  easeMicro,
  travelEase,
} from "@/lib/motion-tokens";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { CloseIcon, PhoneIcon, Ring } from "./pill-island/marks";

export interface PillCall {
  name: string;
  /** Two letters shown in the avatar. Defaults to the initials of `name`. */
  initials?: string;
}

export interface PillIslandProps {
  /** Seconds left on the timer (controlled). */
  remaining?: number;
  defaultRemaining?: number;
  /** Called every second while the timer runs. */
  onRemainingChange?: (remaining: number) => void;
  /** Seconds the ring counts against. The ring is full at `total`. */
  total?: number;
  /** Whether the timer counts down. */
  running?: boolean;
  /** The incoming call, or null for none (controlled). */
  call?: PillCall | null;
  defaultCall?: PillCall | null;
  /** Called with null when the call is declined or hung up. Accepting keeps the call. */
  onCallChange?: (call: PillCall | null) => void;
  onAccept?: () => void;
  onDecline?: () => void;
  /** Voice level on the call, 0 to 1. The ring around the caller breathes with it. */
  volume?: number;
  /** Makes the resting timer a button; the app decides what pressing it does. */
  onTimerPress?: () => void;
  className?: string;
  "aria-label"?: string;
}

const W = 378;
const H = 80;
const GEO_END = 0.78;
const MID = 0.45;
const CALL_MS = 0.85;
const END_MS = 0.6;
const SWAP_MS = 0.5;

interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}

const REST: Rect = { l: 138, t: 16, r: 240, b: 64 };
const CALL_MID: Rect = { l: 52.5, t: 9, r: 278.5, b: 71 };
const CALL_FULL: Rect = { l: 0, t: 0, r: 318, b: 80 };
const TIMER_MID: Rect = { l: 285.5, t: 18, r: 325.5, b: 62 };
const TIMER_FULL: Rect = { l: 330, t: 16, r: 378, b: 64 };
const TIMER_SWAPPED: Rect = { l: 108, t: 16, r: 210, b: 64 };
const CALL_SWAPPED: Rect = { l: 222, t: 16, r: 270, b: 64 };

const AVATAR_BIG = 52;
const AVATAR_MINI_SCALE = 40 / AVATAR_BIG;
const NAME_MINI_SCALE = 17 / 18;
const DECLINE_X = 217;
const ACCEPT_X = 275;
const BUTTON = 46;
const ACCEPT_SHRINK = 58;
const ACCEPT_SHIFT = 29;
const ACCEPT_MS = 0.6;
const NAME_RISE = 10;
const TALK_RISE = 6;
const VOLUME_MS = 190;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function kf(x: number, xs: readonly number[], ys: readonly number[]) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return lerp(ys[i - 1], ys[i], (x - xs[i - 1]) / (xs[i] - xs[i - 1]));
  }
  return ys[ys.length - 1];
}

function mixRect(rest: Rect, mid: Rect, full: Rect, g: number, swapped: Rect, s: number): Rect {
  const at = (k: keyof Rect) => lerp(kf(g, [0, MID, 1], [rest[k], mid[k], full[k]]), swapped[k], s);
  return { l: at("l"), t: at("t"), r: at("r"), b: at("b") };
}

export interface IslandFrame {
  call: Rect;
  timer: Rect;
  /** Accepting: how far accept has slid onto decline and turned red (0 to 1). */
  merge: number;
  declineX: number;
  acceptX: number;
  nameY: number;
  talkY: number;
  talkO: number;
  /** The ring around the caller while on the call. */
  haloO: number;
  callVisible: number;
  ringX: number;
  ringScale: number;
  timeX: number;
  timeO: number;
  avatarX: number;
  avatarScale: number;
  avatarO: number;
  nameX: number;
  nameScale: number;
  nameO: number;
  declineScale: number;
  declineO: number;
  acceptScale: number;
  acceptO: number;
}

export function islandFrame(p: number, s: number, veil = 1, a = 0): IslandFrame {
  const g = travelEase(clamp01(p / GEO_END));
  const merge = travelEase(clamp01(a / 0.7));
  const shift = travelEase(clamp01((a - 0.3) / 0.7)) * ACCEPT_SHIFT * g;
  const shrink = merge * ACCEPT_SHRINK * g;
  const rise = travelEase(clamp01((a - 0.2) / 0.7));
  const onCall = (r: Rect, right: number, left: number): Rect => ({ l: r.l + shift - left, t: r.t, r: r.r + shift - right, b: r.b });
  const callBase = mixRect(REST, CALL_MID, CALL_FULL, g, REST, 0);
  const timerBase = mixRect(REST, TIMER_MID, TIMER_FULL, g, REST, 0);
  const blend = (r: Rect, to: Rect): Rect => ({ l: lerp(r.l, to.l, s), t: lerp(r.t, to.t, s), r: lerp(r.r, to.r, s), b: lerp(r.b, to.b, s) });
  const call = blend(onCall(callBase, shrink, 0), CALL_SWAPPED);
  const timer = blend(onCall(timerBase, shrink, shrink), TIMER_SWAPPED);
  const timerWidth = timer.r - timer.l;
  const inset = 12 + clamp01((timerWidth - 48) / 54);
  const ringBase = kf(g, [0, MID, 1], [1, 20 / 24, 1]);
  const timeRest = kf(p, [0, 0.14], [1, 0]);
  const callL = kf(g, [0, MID, 1], [REST.l, CALL_MID.l, CALL_FULL.l]) + shift;
  const swapFade = clamp01(s * 5);
  const pop = (a: number, b: number) => ({
    scale: easeMicro(clamp01((p - a) / (b - a))),
    o: clamp01((p - a) / ((b - a) * 0.4)),
  });
  const decline = pop(0.72, 0.9);
  const accept = pop(0.8, 0.98);
  const buttonsOut = 1 - clamp01(s * 6);
  const nameO = kf(g, [0, 0.25, MID, 0.9], [0, 0, 0.35, 1]) * (1 - swapFade) * veil;
  return {
    call,
    timer,
    merge,
    declineX: DECLINE_X + shift,
    acceptX: lerp(ACCEPT_X, DECLINE_X, merge) + shift,
    nameY: -NAME_RISE * rise,
    talkY: TALK_RISE * (1 - rise),
    talkO: 0.6 * rise * nameO,
    haloO: clamp01(a / 0.5) * lerp(kf(g, [0, 0.15, MID, 0.85], [0, 0, 0.6, 1]), 1, s) * veil,
    callVisible: p > 0.0001 || s > 0.0001 ? 1 : 0,
    ringX: timer.l + inset,
    ringScale: lerp(ringBase, 1, s),
    timeX: timer.l + 49,
    timeO: lerp(timeRest, 1, s) * veil,
    avatarX: lerp(callL + kf(g, [0, MID, 1], [31, 31, 40]), (CALL_SWAPPED.l + CALL_SWAPPED.r) / 2, s) - AVATAR_BIG / 2,
    avatarScale: lerp(kf(g, [0, MID, 1], [AVATAR_MINI_SCALE, AVATAR_MINI_SCALE, 1]), AVATAR_MINI_SCALE, s),
    avatarO: lerp(kf(g, [0, 0.15, MID, 0.85], [0, 0, 0.6, 1]), 1, s) * veil,
    nameX: callL + kf(g, [0, MID, 1], [64, 64, 78]),
    nameScale: kf(g, [0, MID, 1], [NAME_MINI_SCALE, NAME_MINI_SCALE, 1]),
    nameO,
    declineScale: decline.scale * buttonsOut,
    declineO: decline.o * buttonsOut * veil,
    acceptScale: accept.scale * buttonsOut,
    acceptO: accept.o * buttonsOut * veil,
  };
}

const clip = (r: Rect) =>
  `inset(${r.t}px ${W - r.r}px ${H - r.b}px ${r.l}px round ${(r.b - r.t) / 2}px)`;

function useFrameValue<T>(frame: MotionValue<IslandFrame>, pick: (f: IslandFrame) => T) {
  return useTransform(frame, pick);
}

const format = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]!.toUpperCase())
    .join("");

function Slot({ ch, reduced }: { ch: string; reduced: boolean }) {
  return (
    <span className="relative inline-block">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={ch}
          className="inline-block"
          initial={{ opacity: 0, y: reduced ? 0 : "55%" }}
          animate={{ opacity: 1, y: 0, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
          exit={{ opacity: 0, y: reduced ? 0 : "-55%", transition: { duration: T_EXIT } }}
        >
          {ch}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function RollingTime({ text, reduced }: { text: string; reduced: boolean }) {
  const chars = [...text];
  return (
    <span className="inline-flex tabular-nums" data-island-time="">
      {chars.map((ch, i) => (
        <Slot key={chars.length - 1 - i} ch={ch} reduced={reduced} />
      ))}
    </span>
  );
}

const SHADOW = "drop-shadow(0 16px 15px rgb(0 0 0 / 0.24))";
const hit = "absolute z-10 block appearance-none bg-transparent p-0 dl-focus-ring disabled:pointer-events-none";

export function PillIsland({
  remaining: remainingProp,
  defaultRemaining = 252,
  onRemainingChange,
  total = 360,
  running = true,
  call: callProp,
  defaultCall = null,
  onCallChange,
  onAccept,
  onDecline,
  volume = 0,
  onTimerPress,
  className,
  "aria-label": ariaLabel = "Timer and calls",
}: PillIslandProps) {
  const reduced = useReducedMotion();
  const gooId = `goo-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const [innerRemaining, setInnerRemaining] = useState(defaultRemaining);
  const remaining = remainingProp ?? innerRemaining;
  useEffect(() => {
    if (!running || remaining <= 0) return;
    const id = window.setTimeout(() => {
      const next = remaining - 1;
      if (remainingProp === undefined) setInnerRemaining(next);
      onRemainingChange?.(next);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [running, remaining, remainingProp, onRemainingChange]);

  const [innerCall, setInnerCall] = useState<PillCall | null>(defaultCall);
  const call = callProp === undefined ? innerCall : callProp;
  const hasCall = call !== null;
  const [shown, setShown] = useState<PillCall | null>(call);
  if (call && (!shown || call.name !== shown.name || call.initials !== shown.initials)) setShown(call);
  const who = shown ?? call;

  const [swappedState, setSwapped] = useState(false);
  const [prevHasCall, setPrevHasCall] = useState(hasCall);
  if (prevHasCall !== hasCall) {
    setPrevHasCall(hasCall);
    setSwapped(false);
  }
  const swapped = swappedState && hasCall;

  const [acceptedState, setAccepted] = useState(false);
  if (acceptedState && !hasCall) setAccepted(false);
  const accepted = acceptedState && hasCall;
  const [talk, setTalk] = useState(0);
  useEffect(() => {
    if (!accepted) return;
    const id = window.setTimeout(() => setTalk(t => t + 1), 1000);
    return () => window.clearTimeout(id);
  }, [accepted, talk]);

  const p = useMotionValue(hasCall ? 1 : 0);
  const s = useMotionValue(0);
  const veil = useMotionValue(1);
  const a = useMotionValue(accepted ? 1 : 0);
  const frame = useTransform([p, s, veil, a], ([pv, sv, vv, av]: number[]) => islandFrame(pv, sv, vv, av));
  const rootRef = useRef<HTMLDivElement>(null);
  const gooOn = useMotionValue(0);
  const gooFilter = useTransform(gooOn, on => (on ? `url(#${gooId})` : "none"));
  const pAnim = useRef<AnimationPlaybackControls | null>(null);
  const sAnim = useRef<AnimationPlaybackControls | null>(null);
  const aAnim = useRef<AnimationPlaybackControls | null>(null);
  const moving = useRef({ p: 0, s: 0, a: 0, pLive: false, sLive: false, aLive: false });
  const settle = useCallback((key: "p" | "s" | "a") => {
    moving.current[`${key}Live`] = false;
    if (moving.current.pLive || moving.current.sLive || moving.current.aLive) return;
    gooOn.set(0);
    if (rootRef.current) rootRef.current.dataset.state = "rest";
  }, [gooOn]);
  const track = useCallback((key: "p" | "s" | "a", run: (onComplete: () => void) => AnimationPlaybackControls) => {
    const id = ++moving.current[key];
    const live = `${key}Live` as const;
    moving.current[live] = true;
    gooOn.set(1);
    if (rootRef.current) rootRef.current.dataset.state = "moving";
    return run(() => {
      if (moving.current[key] === id) settle(key);
    });
  }, [gooOn, settle]);
  const veilAnim = useRef<AnimationPlaybackControls | null>(null);

  const fadeIn = useCallback(() => {
    veilAnim.current?.stop();
    veil.set(0);
    veilAnim.current = animate(veil, 1, { duration: T_ENTER, ease: EASE_ENTER });
  }, [veil]);

  useEffect(() => {
    const target = hasCall ? 1 : 0;
    pAnim.current?.stop();
    const from = p.get();
    if (from === target) return settle("p");
    if (reduced) {
      p.set(target);
      settle("p");
      fadeIn();
      return;
    }
    const duration = Math.max(0.2, (hasCall ? CALL_MS : END_MS) * Math.abs(target - from));
    pAnim.current = track("p", onComplete => animate(p, target, { duration, ease: "linear", onComplete }));
  }, [hasCall, reduced, p, fadeIn, track, settle]);

  useEffect(() => {
    const target = swapped ? 1 : 0;
    sAnim.current?.stop();
    const from = s.get();
    if (from === target) return settle("s");
    if (reduced) {
      s.set(target);
      settle("s");
      fadeIn();
      return;
    }
    const duration = Math.max(0.2, SWAP_MS * Math.abs(target - from));
    sAnim.current = track("s", onComplete => animate(s, target, { duration, ease: EASE_TRAVEL, onComplete }));
  }, [swapped, reduced, s, fadeIn, track, settle]);

  useEffect(() => {
    aAnim.current?.stop();
    const from = a.get();
    if (!hasCall) {
      if (p.get() === 0) a.set(0);
      return settle("a");
    }
    const target = accepted ? 1 : 0;
    if (from === target) return settle("a");
    if (reduced) {
      a.set(target);
      settle("a");
      fadeIn();
      return;
    }
    const duration = Math.max(0.2, (accepted ? ACCEPT_MS : CALL_MS) * Math.abs(target - from));
    aAnim.current = track("a", onComplete => animate(a, target, { duration, ease: "linear", onComplete }));
  }, [hasCall, accepted, reduced, a, p, fadeIn, track, settle]);

  useEffect(() => p.on("change", v => {
    if (v === 0 && !hasCall) a.set(0);
  }), [p, a, hasCall]);

  const halo = useMotionValue(1);
  const volumeRef = useRef(volume);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    if (!accepted || reduced) {
      halo.set(1);
      return;
    }
    let run: AnimationPlaybackControls | null = null;
    const id = window.setInterval(() => {
      run?.stop();
      const level = clamp01(volumeRef.current);
      run = animate(halo, 1 + 0.1 * level, { duration: VOLUME_MS / 1000, ease: "easeInOut" });
    }, VOLUME_MS);
    return () => {
      window.clearInterval(id);
      run?.stop();
    };
  }, [accepted, reduced, halo]);

  useEffect(
    () => () => {
      pAnim.current?.stop();
      sAnim.current?.stop();
      aAnim.current?.stop();
      veilAnim.current?.stop();
    },
    [],
  );

  const [announce, setAnnounce] = useState("");
  const [prevAnnounced, setPrevAnnounced] = useState(hasCall);
  if (prevAnnounced !== hasCall) {
    setPrevAnnounced(hasCall);
    setAnnounce(hasCall ? `Incoming call from ${who?.name ?? ""}` : "Call ended");
  }

  const endCall = () => {
    if (callProp === undefined) setInnerCall(null);
    onCallChange?.(null);
  };
  const decline = () => {
    onDecline?.();
    endCall();
  };
  const acceptCall = () => {
    if (accepted) return;
    setAccepted(true);
    setTalk(0);
    setAnnounce(`On call with ${who?.name ?? ""}`);
    onAccept?.();
  };
  const settled = () => p.get() > 0.9;
  const swap = () => {
    if (!hasCall || !settled()) return;
    setSwapped(v => !v);
    setAnnounce(swapped ? "Showing call" : "Showing timer");
  };

  const callClip = useFrameValue(frame, f => clip(f.call));
  const timerClip = useFrameValue(frame, f => clip(f.timer));
  const callVisible = useFrameValue(frame, f => f.callVisible);
  const ringX = useFrameValue(frame, f => f.ringX);
  const ringScale = useFrameValue(frame, f => f.ringScale);
  const timeX = useFrameValue(frame, f => f.timeX);
  const timeO = useFrameValue(frame, f => f.timeO);
  const avatarX = useFrameValue(frame, f => f.avatarX);
  const avatarScale = useFrameValue(frame, f => f.avatarScale);
  const avatarO = useFrameValue(frame, f => f.avatarO);
  const nameX = useFrameValue(frame, f => f.nameX);
  const nameScale = useFrameValue(frame, f => f.nameScale);
  const nameO = useFrameValue(frame, f => f.nameO);
  const declineScale = useFrameValue(frame, f => f.declineScale);
  const declineO = useFrameValue(frame, f => f.declineO);
  const acceptScale = useFrameValue(frame, f => f.acceptScale);
  const acceptO = useFrameValue(frame, f => f.acceptO);
  const declineX = useFrameValue(frame, f => f.declineX - BUTTON / 2);
  const acceptX = useFrameValue(frame, f => f.acceptX - BUTTON / 2);
  const crossO = useFrameValue(frame, f => 1 - f.merge);
  const redO = useFrameValue(frame, f => f.merge);
  const handsetRotate = useFrameValue(frame, f => 135 * f.merge);
  const nameY = useFrameValue(frame, f => f.nameY);
  const talkY = useFrameValue(frame, f => f.talkY);
  const talkO = useFrameValue(frame, f => f.talkO);
  const haloO = useFrameValue(frame, f => f.haloO);
  const timerLeft = useFrameValue(frame, f => f.timer.l);
  const timerTop = useFrameValue(frame, f => f.timer.t);
  const timerWidth = useFrameValue(frame, f => f.timer.r - f.timer.l);
  const timerHeight = useFrameValue(frame, f => f.timer.b - f.timer.t);
  const timerRadius = useFrameValue(frame, f => (f.timer.b - f.timer.t) / 2);
  const callLeft = useFrameValue(frame, f => f.call.l);
  const callTop = useFrameValue(frame, f => f.call.t);
  const callWidth = useFrameValue(frame, f => f.call.r - f.call.l);
  const callHeight = useFrameValue(frame, f => f.call.b - f.call.t);
  const callRadius = useFrameValue(frame, f => (f.call.b - f.call.t) / 2);

  const time = format(remaining);
  const caller = who?.name ?? "";
  const initials = who ? (who.initials ?? initialsOf(who.name)) : "";
  const timerActionable = hasCall ? !swapped : !!onTimerPress;
  const timerLabel = hasCall && !swapped ? `Show timer, ${time}` : `Timer, ${time}`;
  const callInteractive = hasCall && !swapped;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-call={accepted ? "active" : hasCall ? "incoming" : "none"}
      data-swapped={swapped ? "true" : "false"}
      data-state="rest"
      ref={rootRef}
      className={cn("relative shrink-0 font-sans select-none", className)}
      style={{ width: W, height: H }}
    >
      <svg aria-hidden="true" width="0" height="0" className="pointer-events-none absolute">
        <defs>
          <filter id={gooId} x="-30%" y="-80%" width="160%" height="260%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
          </filter>
        </defs>
      </svg>

      <div className="pointer-events-none absolute inset-0" style={{ filter: SHADOW }}>
        <motion.div className="absolute inset-0" style={{ filter: gooFilter }}>
          <motion.div
            data-island-body="call"
            className="absolute inset-0 bg-dl-inverse"
            style={{ clipPath: callClip, opacity: callVisible }}
          />
          <motion.div data-island-body="timer" className="absolute inset-0 bg-dl-inverse" style={{ clipPath: timerClip }} />
        </motion.div>
      </div>

      <div className="pointer-events-none absolute inset-0 text-dl-ink-inverse">
        <motion.div className="absolute top-[28px] left-0 size-6" style={{ x: ringX, scale: ringScale }}>
          <Ring progress={total > 0 ? remaining / total : 0} smooth={running && !reduced} />
        </motion.div>
        <motion.div
          className="absolute top-[16px] left-0 flex h-12 items-center text-[18px] leading-none font-semibold whitespace-nowrap"
          style={{ x: timeX, opacity: timeO }}
        >
          <RollingTime text={time} reduced={reduced} />
        </motion.div>
        <motion.div
          data-island-avatar=""
          className="absolute top-[14px] left-0 grid size-[52px] place-items-center rounded-full bg-[#d6d3cd] text-[20px] leading-none font-semibold text-[#09090b]"
          style={{ x: avatarX, scale: avatarScale, opacity: avatarO }}
        >
          {initials}
          <motion.span
            aria-hidden="true"
            data-island-halo=""
            className="absolute -inset-[5px] rounded-full border-2 border-dl-success"
            style={{ opacity: haloO, scale: halo }}
          />
        </motion.div>
        <motion.div
          data-island-name=""
          className="absolute top-[28px] left-0 flex h-6 w-[104px] items-center text-[18px] leading-none font-semibold tracking-[-0.2px]"
          style={{ x: nameX, y: nameY, scale: nameScale, opacity: nameO, originX: 0 }}
        >
          <span className="truncate">{caller}</span>
        </motion.div>
        <motion.div
          data-island-talk=""
          aria-hidden="true"
          className="absolute top-[42px] left-0 flex h-4 items-center text-[14px] leading-none whitespace-nowrap"
          style={{ x: nameX, y: talkY, opacity: talkO }}
        >
          <RollingTime text={format(talk)} reduced={reduced} />
        </motion.div>
      </div>

      <motion.button
        type="button"
        aria-label={`Decline call from ${caller}`}
        inert={!callInteractive || accepted}
        onClick={decline}
        className="dl-focus-ring absolute top-[17px] left-0 z-20 grid cursor-pointer place-items-center rounded-full bg-dl-danger text-white"
        style={{ x: declineX, width: BUTTON, height: BUTTON, scale: declineScale, opacity: declineO }}
      >
        <motion.span className="grid place-items-center" style={{ opacity: crossO }}>
          <CloseIcon />
        </motion.span>
      </motion.button>
      <motion.button
        type="button"
        aria-label={accepted ? "Hang up" : `Accept call from ${caller}`}
        inert={!callInteractive}
        onClick={accepted ? endCall : acceptCall}
        className="dl-focus-ring absolute top-[17px] left-0 z-20 grid cursor-pointer place-items-center rounded-full bg-dl-success text-white"
        style={{ x: acceptX, width: BUTTON, height: BUTTON, scale: acceptScale, opacity: acceptO }}
      >
        <motion.span aria-hidden="true" className="absolute inset-0 rounded-full bg-dl-danger" style={{ opacity: redO }} />
        <motion.span className="relative grid place-items-center" style={{ rotate: handsetRotate }}>
          <PhoneIcon />
        </motion.span>
      </motion.button>

      <motion.button
        type="button"
        data-island-hit="timer"
        aria-label={timerLabel}
        disabled={!timerActionable}
        onClick={() => (hasCall ? swap() : onTimerPress?.())}
        className={cn(hit, timerActionable && "cursor-pointer")}
        style={{ left: timerLeft, top: timerTop, width: timerWidth, height: timerHeight, borderRadius: timerRadius }}
      />
      {hasCall && (
        <motion.button
          type="button"
          data-island-hit="call"
          aria-label={`Show call from ${caller}`}
          disabled={!swapped}
          onClick={swap}
          className={cn(hit, swapped && "cursor-pointer")}
          style={{ left: callLeft, top: callTop, width: callWidth, height: callHeight, borderRadius: callRadius }}
        />
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {announce}
      </span>
    </div>
  );
}
