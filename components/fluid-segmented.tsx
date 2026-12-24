"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { cn } from "@/lib/cn";
import { EASE_ENTER, EASE_PRESS, EASE_TRAVEL, T_ENTER, T_PRESS, T_TRAVEL } from "@/lib/motion-tokens";

export interface FluidSegmentedOption<T extends string = string> {
  value: T;
  label?: ReactNode;
  icon?: ReactNode;
  count?: number | string;
  disabled?: boolean;
  "aria-label"?: string;
}

export interface FluidSegmentedProps<T extends string = string> {
  options: FluidSegmentedOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  size?: "md" | "sm";
  variant?: "tray" | "underline";
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
}

interface ItemRect {
  x: number;
  w: number;
}

interface PressState {
  pointerId: number;
  trusted: boolean;
  startX: number;
  isTouch: boolean;
  dragging: boolean;
  startLeft: number;
  width: number;
}

const UNSET = Symbol("unset");

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function formatCount(count: number | string | undefined): string | null {
  if (typeof count === "number") {
    return Number.isFinite(count) ? count.toLocaleString("en-US") : null;
  }
  if (typeof count === "string" && count.length > 0) {
    return count;
  }
  return null;
}

export function FluidSegmented<T extends string = string>({
  options: rawOptions,
  value,
  defaultValue,
  onValueChange,
  size = "md",
  variant = "tray",
  disabled = false,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  id,
}: FluidSegmentedProps<T>) {
  const options = useMemo(() => {
    const seen = new Set<string>();
    return (Array.isArray(rawOptions) ? rawOptions : []).filter((opt): opt is FluidSegmentedOption<T> => {
      if (!opt || opt.value == null) return false;
      const key = String(opt.value);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [rawOptions]);

  const [internalValue, setInternalValue] = useState<T | undefined>(
    () => defaultValue ?? options.find((o) => !o.disabled)?.value,
  );
  const current = value !== undefined ? value : internalValue;

  const [dragHighlightIndex, setDragHighlightIndex] = useState<number | null>(null);
  const reduced = useReducedMotion() ?? false;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const latestRef = useRef(current);

  const placedValueRef = useRef<T | undefined | typeof UNSET>(UNSET);
  const hoveredIndexRef = useRef<number | null>(null);
  const pressRef = useRef<PressState | null>(null);
  const justDraggedSnapRef = useRef(false);
  const suppressClickRef = useRef(false);

  const animsRef = useRef<{
    left: AnimationPlaybackControls | null;
    right: AnimationPlaybackControls | null;
    scale: AnimationPlaybackControls | null;
    opacity: AnimationPlaybackControls | null;
    hoverLeft: AnimationPlaybackControls | null;
    hoverRight: AnimationPlaybackControls | null;
    hoverOpacity: AnimationPlaybackControls | null;
  }>({
    left: null,
    right: null,
    scale: null,
    opacity: null,
    hoverLeft: null,
    hoverRight: null,
    hoverOpacity: null,
  });

  const pillLeft = useMotionValue(0);
  const pillRight = useMotionValue(0);
  const pillOpacity = useMotionValue(0);
  const pillScale = useMotionValue(1);
  const innerWidthMV = useMotionValue(0);

  const hoverLeft = useMotionValue(0);
  const hoverRight = useMotionValue(0);
  const hoverOpacity = useMotionValue(0);

  const pillRadius = size === "sm" ? 5 : 6;
  const innerPillRadius = Math.max(0, pillRadius - 1);

  const pillTranslate = useTransform(pillLeft, (l) => `translate3d(${l}px, 0, 0)`);
  const pillScaleTransform = useTransform(pillScale, (s) => (s === 1 ? "scale(1)" : `scale(${s})`));
  const pillOrigin = useTransform([pillLeft, pillRight], ([l, r]: number[]) => {
    const w = Math.max(0, r - l);
    return `${w / 2}px 50%`;
  });
  const pillOuterClip = useTransform([pillLeft, pillRight, innerWidthMV], ([l, r, tw]: number[]) => {
    const w = Math.max(0, r - l);
    const rightInset = Math.max(0, tw - w);
    return `inset(0px ${rightInset}px 0px 0px round ${pillRadius}px)`;
  });
  const pillInnerClip = useTransform([pillLeft, pillRight, innerWidthMV], ([l, r, tw]: number[]) => {
    const w = Math.max(2, r - l);
    const rightInset = Math.max(0, tw - w + 1);
    return `inset(1px ${rightInset}px 1px 1px round ${innerPillRadius}px)`;
  });
  const underlineClip = useTransform([pillLeft, pillRight, innerWidthMV], ([l, r, tw]: number[]) => {
    const w = Math.max(0, r - l);
    const rightInset = Math.max(0, tw - w);
    return `inset(0px ${rightInset}px 0px 0px round 1px)`;
  });

  const hoverTranslate = useTransform(hoverLeft, (l) => `translate3d(${l}px, 0, 0)`);
  const hoverClip = useTransform([hoverLeft, hoverRight, innerWidthMV], ([l, r, tw]: number[]) => {
    const w = Math.max(0, r - l);
    const rightInset = Math.max(0, tw - w);
    const rPx = variant === "underline" ? 1 : pillRadius;
    return `inset(0px ${rightInset}px 0px 0px round ${rPx}px)`;
  });

  const activeIndex = options.findIndex((o) => o.value === current);
  const firstEnabledIndex = options.findIndex((o) => !o.disabled);
  const tabbableIndex = activeIndex >= 0 ? activeIndex : firstEnabledIndex;

  const optionsKey = options
    .map((o) => `${String(o.value)}:${o.disabled ? "1" : "0"}:${formatCount(o.count) ?? ""}`)
    .join("|");

  const getItemRect = useCallback((index: number): ItemRect | null => {
    if (index < 0) return null;
    const btn = buttonRefs.current[index];
    if (!btn || btn.offsetWidth === 0) return null;
    return { x: btn.offsetLeft, w: btn.offsetWidth };
  }, []);

  const syncOverflowState = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const overflows = scroller.scrollWidth > scroller.clientWidth + 1;
    scroller.dataset.overflow = overflows ? "true" : "false";
  }, []);

  const revealActiveInScroller = useCallback((index: number, smooth: boolean) => {
    const scroller = scrollerRef.current;
    const btn = buttonRefs.current[index];
    if (!scroller || !btn || scroller.scrollWidth <= scroller.clientWidth + 1) return;
    const targetLeft = btn.offsetLeft - (scroller.clientWidth - btn.offsetWidth) / 2;
    scroller.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: smooth && !reduced ? "smooth" : "auto",
    });
  }, [reduced]);

  const stopPillAnimations = useCallback(() => {
    animsRef.current.left?.stop();
    animsRef.current.right?.stop();
    animsRef.current.left = null;
    animsRef.current.right = null;
  }, []);

  const jumpPillTo = useCallback(
    (rect: ItemRect | null, tw: number) => {
      stopPillAnimations();
      innerWidthMV.jump(tw);
      if (!rect) {
        animsRef.current.opacity?.stop();
        pillOpacity.jump(0);
        return;
      }
      pillLeft.jump(rect.x);
      pillRight.jump(rect.x + rect.w);
      animsRef.current.opacity?.stop();
      pillOpacity.jump(1);
    },
    [innerWidthMV, pillLeft, pillOpacity, pillRight, stopPillAnimations],
  );

  const slidePillTo = useCallback(
    (rect: ItemRect, tw: number) => {
      const targetLeft = rect.x;
      const targetRight = rect.x + rect.w;
      innerWidthMV.jump(tw);

      if (pillOpacity.get() < 0.05) {
        jumpPillTo(rect, tw);
        return;
      }

      if (reduced) {
        jumpPillTo(rect, tw);
        return;
      }

      const currentLeft = pillLeft.get();
      const currentRight = pillRight.get();
      if (Math.abs(currentLeft - targetLeft) < 0.25 && Math.abs(currentRight - targetRight) < 0.25) {
        jumpPillTo(rect, tw);
        return;
      }

      const currentCenter = (currentLeft + currentRight) / 2;
      const targetCenter = (targetLeft + targetRight) / 2;
      const movingRight = targetCenter >= currentCenter;

      const leftDuration = movingRight ? T_TRAVEL : T_ENTER;
      const leftEase = movingRight ? EASE_TRAVEL : EASE_ENTER;
      const rightDuration = movingRight ? T_ENTER : T_TRAVEL;
      const rightEase = movingRight ? EASE_ENTER : EASE_TRAVEL;

      stopPillAnimations();
      animsRef.current.left = animate(pillLeft, targetLeft, { duration: leftDuration, ease: leftEase });
      animsRef.current.right = animate(pillRight, targetRight, { duration: rightDuration, ease: rightEase });
    },
    [innerWidthMV, jumpPillTo, pillLeft, pillOpacity, pillRight, reduced, stopPillAnimations],
  );

  const hideHoverPreview = useCallback(() => {
    hoveredIndexRef.current = null;
    animsRef.current.hoverOpacity?.stop();
    animsRef.current.hoverOpacity = animate(hoverOpacity, 0, {
      duration: T_PRESS,
      ease: EASE_PRESS,
    });
  }, [hoverOpacity]);

  const showHoverPreview = useCallback(
    (index: number) => {
      if (disabled || pressRef.current?.dragging) return;
      const opt = options[index];
      if (!opt || opt.disabled || index === activeIndex) {
        hideHoverPreview();
        return;
      }
      const rect = getItemRect(index);
      const tw = innerRef.current?.clientWidth ?? 0;
      if (!rect || tw <= 0) return;

      hoveredIndexRef.current = index;
      innerWidthMV.jump(tw);

      const targetLeft = rect.x;
      const targetRight = rect.x + rect.w;
      const wasHidden = hoverOpacity.get() < 0.05;

      animsRef.current.hoverLeft?.stop();
      animsRef.current.hoverRight?.stop();
      animsRef.current.hoverOpacity?.stop();

      if (wasHidden || reduced) {
        hoverLeft.jump(targetLeft);
        hoverRight.jump(targetRight);
      } else {
        animsRef.current.hoverLeft = animate(hoverLeft, targetLeft, {
          duration: T_PRESS,
          ease: EASE_PRESS,
        });
        animsRef.current.hoverRight = animate(hoverRight, targetRight, {
          duration: T_PRESS,
          ease: EASE_PRESS,
        });
      }

      animsRef.current.hoverOpacity = animate(hoverOpacity, 1, {
        duration: T_PRESS,
        ease: EASE_PRESS,
      });
    },
    [activeIndex, disabled, getItemRect, hideHoverPreview, hoverLeft, hoverOpacity, hoverRight, innerWidthMV, options, reduced],
  );

  const selectValue = useCallback(
    (nextValue: T) => {
      const opt = options.find((o) => o.value === nextValue);
      if (!opt || opt.disabled || disabled || nextValue === latestRef.current) return;
      latestRef.current = nextValue;
      if (value === undefined) {
        setInternalValue(nextValue);
      }
      onValueChange?.(nextValue);
    },
    [disabled, onValueChange, options, value],
  );

  useIsomorphicLayoutEffect(() => {
    latestRef.current = current;
    const inner = innerRef.current;
    if (!inner) return;
    syncOverflowState();

    const tw = inner.clientWidth;
    const rect = getItemRect(activeIndex);
    const isInitial = placedValueRef.current === UNSET;
    const valueChanged = !isInitial && placedValueRef.current !== current;
    placedValueRef.current = current;

    if (rect && tw > 0) {
      inner.dataset.ready = "true";
    }

    if (isInitial) {
      jumpPillTo(rect, tw);
      if (activeIndex >= 0) revealActiveInScroller(activeIndex, false);
    } else if (valueChanged) {
      if (hoveredIndexRef.current === activeIndex) {
        hideHoverPreview();
      }
      if (justDraggedSnapRef.current) {
        justDraggedSnapRef.current = false;
      } else if (rect && tw > 0) {
        slidePillTo(rect, tw);
      } else {
        jumpPillTo(rect, tw);
      }
      if (activeIndex >= 0) revealActiveInScroller(activeIndex, true);
    } else {
      if (!pressRef.current?.dragging) {
        jumpPillTo(rect, tw);
      }
    }
  }, [
    activeIndex,
    current,
    getItemRect,
    hideHoverPreview,
    jumpPillTo,
    optionsKey,
    revealActiveInScroller,
    size,
    slidePillTo,
    syncOverflowState,
    variant,
  ]);

  useEffect(() => {
    const inner = innerRef.current;
    const scroller = scrollerRef.current;
    if (!inner || !scroller) return;

    const remeasure = () => {
      syncOverflowState();
      if (pressRef.current?.dragging) return;
      const tw = inner.clientWidth;
      const idx = options.findIndex((o) => o.value === latestRef.current);
      const rect = getItemRect(idx);
      if (rect && tw > 0) {
        inner.dataset.ready = "true";
      }
      jumpPillTo(rect, tw);
      if (hoveredIndexRef.current != null && hoveredIndexRef.current !== idx) {
        const hoverRect = getItemRect(hoveredIndexRef.current);
        if (hoverRect) {
          animsRef.current.hoverLeft?.stop();
          animsRef.current.hoverRight?.stop();
          hoverLeft.jump(hoverRect.x);
          hoverRight.jump(hoverRect.x + hoverRect.w);
        }
      }
    };

    let raf = 0;
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(remeasure);
      });
      ro.observe(scroller);
      ro.observe(inner);
      buttonRefs.current.forEach((btn) => {
        if (btn) ro?.observe(btn);
      });
    }

    let cancelled = false;
    if (typeof document !== "undefined" && "fonts" in document && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) remeasure();
      });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [getItemRect, hoverLeft, hoverRight, jumpPillTo, options, optionsKey, size, syncOverflowState, variant]);

  useEffect(() => {
    const anims = animsRef.current;
    return () => {
      anims.left?.stop();
      anims.right?.stop();
      anims.scale?.stop();
      anims.opacity?.stop();
      anims.hoverLeft?.stop();
      anims.hoverRight?.stop();
      anims.hoverOpacity?.stop();
    };
  }, []);

  const findOptionIndexFromEvent = (target: EventTarget | null): number => {
    if (!(target instanceof Element)) return -1;
    const btn = target.closest<HTMLElement>("[data-seg-index]");
    if (!btn) return -1;
    const idx = Number(btn.dataset.segIndex);
    return Number.isInteger(idx) ? idx : -1;
  };

  const findNearestEnabledIndex = useCallback(
    (pillCenterX: number): number => {
      let bestIdx = -1;
      let bestDist = Infinity;
      options.forEach((opt, i) => {
        if (opt.disabled) return;
        const rect = getItemRect(i);
        if (!rect) return;
        const center = rect.x + rect.w / 2;
        const dist = Math.abs(pillCenterX - center);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      });
      return bestIdx;
    },
    [getItemRect, options],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const enabled = options.filter((o) => !o.disabled);
    if (!enabled.length) return;

    const currentEnabledIdx = enabled.findIndex((o) => o.value === latestRef.current);
    let targetOption: FluidSegmentedOption<T> | undefined;

    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      const idx = currentEnabledIdx >= 0 ? (currentEnabledIdx - 1 + enabled.length) % enabled.length : enabled.length - 1;
      targetOption = enabled[idx];
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      const idx = currentEnabledIdx >= 0 ? (currentEnabledIdx + 1) % enabled.length : 0;
      targetOption = enabled[idx];
    } else if (e.key === "Home") {
      targetOption = enabled[0];
    } else if (e.key === "End") {
      targetOption = enabled[enabled.length - 1];
    }

    if (!targetOption) return;
    e.preventDefault();

    const targetIndex = options.indexOf(targetOption);
    selectValue(targetOption.value);
    buttonRefs.current[targetIndex]?.focus({ preventScroll: true });
    revealActiveInScroller(targetIndex, true);
  };

  const releaseScale = useCallback(() => {
    animsRef.current.scale?.stop();
    animsRef.current.scale = animate(pillScale, 1, {
      duration: T_PRESS,
      ease: EASE_PRESS,
    });
  }, [pillScale]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    const idx = findOptionIndexFromEvent(e.target);
    if (idx < 0 || idx !== activeIndex) return;
    const opt = options[idx];
    if (!opt || opt.disabled) return;

    const width = pillRight.get() - pillLeft.get();
    pressRef.current = {
      pointerId: e.pointerId,
      trusted: e.nativeEvent.isTrusted,
      startX: e.clientX,
      isTouch: e.pointerType === "touch",
      dragging: false,
      startLeft: pillLeft.get(),
      width: width > 0 ? width : buttonRefs.current[idx]?.offsetWidth ?? 0,
    };
    if (e.nativeEvent.isTrusted) listenForRelease();

    if (!reduced && variant === "tray") {
      animsRef.current.scale?.stop();
      animsRef.current.scale = animate(pillScale, 0.97, {
        duration: T_PRESS,
        ease: EASE_PRESS,
      });
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current;
    if (p && p.trusted && p.pointerId === e.pointerId && e.nativeEvent.isTrusted && e.buttons === 0) {
      endPress(e.pointerId, false);
      return;
    }
    if (p && p.pointerId === e.pointerId) {
      const track = innerRef.current;
      const k = (track?.offsetWidth ? track.getBoundingClientRect().width / track.offsetWidth : 1) || 1;
      const dx = (e.clientX - p.startX) / k;
      const threshold = p.isTouch ? 6 : 3;
      if (!p.dragging && Math.abs(dx) >= threshold) {
        p.dragging = true;
        hideHoverPreview();
        stopPillAnimations();
        try {
          if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
        }
      }
      if (p.dragging) {
        const tw = innerRef.current?.clientWidth ?? 0;
        const maxX = Math.max(0, tw - p.width);
        const clampedX = Math.min(maxX, Math.max(0, p.startLeft + dx));
        pillLeft.jump(clampedX);
        pillRight.jump(clampedX + p.width);

        const nearest = findNearestEnabledIndex(clampedX + p.width / 2);
        if (nearest >= 0) {
          setDragHighlightIndex(nearest);
        }
        return;
      }
    }

    if (e.pointerType !== "touch") {
      const idx = findOptionIndexFromEvent(e.target);
      if (idx >= 0) {
        showHoverPreview(idx);
      } else {
        hideHoverPreview();
      }
    }
  };

  const endPress = (pointerId: number, cancelled: boolean) => {
    const p = pressRef.current;
    if (!p || p.pointerId !== pointerId) return;
    pressRef.current = null;
    unlistenRef.current?.();
    releaseScale();

    if (!p.dragging) return;

    const track = innerRef.current;
    try {
      if (track?.hasPointerCapture?.(pointerId)) {
        track.releasePointerCapture(pointerId);
      }
    } catch {
    }

    setDragHighlightIndex(null);
    suppressClickRef.current = true;
    queueMicrotask(() => {
      suppressClickRef.current = false;
    });

    const tw = innerRef.current?.clientWidth ?? 0;
    if (cancelled) {
      const activeRect = getItemRect(activeIndex);
      if (activeRect) slidePillTo(activeRect, tw);
      return;
    }

    const nearest = findNearestEnabledIndex(pillLeft.get() + p.width / 2);
    const targetIdx = nearest >= 0 ? nearest : activeIndex;
    const targetRect = getItemRect(targetIdx);
    const targetOpt = options[targetIdx];

    if (targetRect && targetOpt) {
      if (targetOpt.value !== latestRef.current) {
        justDraggedSnapRef.current = true;
        slidePillTo(targetRect, tw);
        selectValue(targetOpt.value);
      } else {
        slidePillTo(targetRect, tw);
      }
    }
  };

  const finishPress = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    endPress(e.pointerId, cancelled);
  };

  const endPressRef = useRef(endPress);
  useIsomorphicLayoutEffect(() => {
    endPressRef.current = endPress;
  });
  const unlistenRef = useRef<(() => void) | null>(null);
  const listenForRelease = () => {
    unlistenRef.current?.();
    const onUp = (ev: PointerEvent) => {
      if (ev.isTrusted && pressRef.current?.trusted) endPressRef.current(ev.pointerId, false);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.isTrusted && pressRef.current?.trusted) endPressRef.current(ev.pointerId, true);
    };
    const onBlur = () => {
      const p = pressRef.current;
      if (p?.trusted) endPressRef.current(p.pointerId, false);
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
    unlistenRef.current = () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
      unlistenRef.current = null;
    };
  };
  useEffect(() => () => unlistenRef.current?.(), []);

  const onLostPointerCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current;
    if (p?.trusted && p.dragging && p.pointerId === e.pointerId) endPress(e.pointerId, false);
  };

  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pressRef.current?.dragging && e.pointerType !== "touch") {
      hideHoverPreview();
    }
  };

  const isSm = size === "sm";
  const isUnderline = variant === "underline";

  return (
    <div
      id={id}
      data-size={size}
      data-variant={variant}
      data-disabled={disabled ? "true" : undefined}
      className={cn(
        "relative inline-flex max-w-full min-w-0 select-none align-middle font-sans",
        isUnderline
          ? "bg-transparent"
          : cn("bg-[rgb(var(--dl-shadow-ink)/0.045)]", isSm ? "rounded-[8px]" : "rounded-[10px]"),
        isSm ? "h-[30px]" : "h-9",
        !isUnderline && (isSm ? "p-[3px]" : "p-1"),
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <div
        ref={scrollerRef}
        data-overflow="false"
        className={cn(
          "scrollbar-none relative min-w-0 flex-1 overflow-visible",
          "data-[overflow=true]:overflow-x-auto data-[overflow=true]:overflow-y-hidden",
        )}
      >
        <div
          ref={innerRef}
          role="radiogroup"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledby}
          aria-disabled={disabled || undefined}
          data-ready="false"
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finishPress(e, false)}
          onPointerCancel={(e) => finishPress(e, true)}
          onLostPointerCapture={onLostPointerCapture}
          onPointerLeave={onPointerLeave}
          style={{ overflowX: "clip", overflowY: "visible" }}
          className={cn(
            "group/track relative flex h-full w-max min-w-full touch-pan-y items-center",
          )}
        >
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              opacity: hoverOpacity,
              transform: hoverTranslate,
            }}
          >
            {isUnderline ? (
              <motion.div
                className="absolute inset-x-0 bottom-0 h-[1.5px] bg-dl-hairline-strong"
                style={{ clipPath: hoverClip }}
              />
            ) : (
              <motion.div
                className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.07)]"
                style={{ clipPath: hoverClip }}
              />
            )}
          </motion.div>

          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[1]"
            style={{
              opacity: pillOpacity,
              transform: pillTranslate,
            }}
          >
            {isUnderline ? (
              <motion.div
                className="absolute inset-x-0 bottom-0 h-[1.5px] bg-dl-ink-primary"
                style={{ clipPath: underlineClip }}
              />
            ) : (
              <motion.div
                className="relative h-full w-full"
                style={{
                  transform: pillScaleTransform,
                  transformOrigin: pillOrigin,
                  filter: "drop-shadow(0 1px 2px rgb(0 0 0 / 0.04)) drop-shadow(0 2px 4px rgb(0 0 0 / 0.025))",
                }}
              >
                <motion.div
                  className="absolute inset-0 bg-[rgb(var(--dl-shadow-ink)/0.08)]"
                  style={{ clipPath: pillOuterClip }}
                />
                <motion.div
                  className="absolute inset-0 bg-dl-canvas"
                  style={{ clipPath: pillInnerClip }}
                />
              </motion.div>
            )}
          </motion.div>

          {options.map((opt, index) => {
            const isSelected = index === activeIndex;
            const isHighlighted = dragHighlightIndex !== null ? index === dragHighlightIndex : isSelected;
            const isDisabled = Boolean(opt.disabled || disabled);
            const label = opt.label ?? (opt.icon ? null : String(opt.value));
            const count = formatCount(opt.count);

            return (
              <button
                key={String(opt.value)}
                ref={(el) => {
                  buttonRefs.current[index] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={opt["aria-label"]}
                data-seg-index={index}
                data-active={isSelected ? "true" : undefined}
                disabled={isDisabled}
                tabIndex={index === tabbableIndex ? 0 : -1}
                onClick={() => {
                  if (suppressClickRef.current) return;
                  selectValue(opt.value);
                }}
                className={cn(
                  "dl-focus-ring relative z-[2] inline-flex h-full shrink-0 items-center justify-center whitespace-nowrap font-medium outline-none",
                  "transition-colors duration-dl-press ease-dl-press",
                  "after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']",
                  isSm
                    ? "rounded-[5px] px-[10px] text-[13px] leading-[18px]"
                    : "min-w-[64px] rounded-[6px] px-3 text-[14px] leading-[20px]",
                  isUnderline && "rounded-[4px]",
                  isHighlighted
                    ? "text-dl-ink-primary"
                    : isDisabled
                      ? "text-dl-ink-faint"
                      : "text-dl-ink-muted hover:text-dl-ink-secondary",
                  isDisabled ? "cursor-not-allowed" : isSelected ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                  !isUnderline &&
                    "group-data-[ready=false]/track:data-[active=true]:bg-dl-canvas group-data-[ready=false]/track:data-[active=true]:shadow-dl-border-rest",
                  isUnderline &&
                    "group-data-[ready=false]/track:data-[active=true]:shadow-[inset_0_-1.5px_0_var(--dl-ink-primary)]",
                )}
              >
                <span className="inline-flex items-center gap-[6px]">
                  {opt.icon ? (
                    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center [&>svg]:size-[14px] [&>svg]:shrink-0">
                      {opt.icon}
                    </span>
                  ) : null}
                  {label != null ? <span>{label}</span> : null}
                  {count !== null ? (
                    <span
                      className={cn(
                        "inline-flex h-[18px] items-center justify-center rounded-[4px] px-[5px] font-sans text-[11px] leading-none font-medium tabular-nums transition-colors duration-dl-press ease-dl-press",
                        isHighlighted
                          ? "bg-[rgb(var(--dl-shadow-ink)/0.045)] text-dl-ink-secondary"
                          : "bg-[rgb(var(--dl-shadow-ink)/0.05)] text-dl-ink-muted",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
