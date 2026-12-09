"use client";

import { useEffect, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { useSingleTapActivation } from "@/lib/interaction/useSingleTapActivation";
import type { ScreenOrigin } from "@/types/story";

interface HandDrawnHeartProps {
  visible: boolean;
  activated: boolean;
  reducedMotion: boolean;
  onReady: () => void;
  onActivate: (origin: { x: number; y: number }) => void;
}

type HeartPhase = "hidden" | "drawing" | "beating" | "activated";

/**
 * Hand-drawn #B21F3B crimson heart outline adapted in the spirit of
 * rough sketched CC0 ink strokes (two overlapping fine pen passes).
 * Drawing (stroke-dashoffset) and heartbeat (wrapper scale/glow) are kept
 * on separate elements so neither overrides the other.
 */
export const HEART_VIEWBOX = { width: 48, height: 44 } as const;

export const PRIMARY_SKETCH_PATH =
  "M 24.4 13.6 C 22.6 8.2, 16.2 4.8, 10.6 7.3 C 5.0 9.8, 4.4 17.2, 8.7 23.1 C 13.0 29.0, 20.6 34.4, 24.8 38.7 C 28.6 34.0, 36.8 27.6, 40.3 20.6 C 43.3 14.6, 40.0 7.4, 33.6 6.4 C 28.4 5.6, 24.2 9.2, 23.0 14.4";

const SECONDARY_SKETCH_PATH =
  "M 22.4 12.6 C 18.6 7.4, 11.8 6.8, 8.2 11.4 C 4.8 15.8, 7.8 23.4, 14.4 29.4 C 18.8 33.4, 22.6 36.2, 24.2 38.0 C 27.6 34.4, 34.8 28.4, 38.6 21.8";

export function HandDrawnHeart({
  visible,
  activated,
  reducedMotion,
  onReady,
  onActivate,
}: HandDrawnHeartProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [phase, setPhase] = useState<HeartPhase>("hidden");
  const [primaryDrawn, setPrimaryDrawn] = useState(false);
  const [secondaryDrawn, setSecondaryDrawn] = useState(false);
  const readyReportedRef = useRef(false);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    if (!visible) return;

    if (reducedMotion) {
      const t = window.setTimeout(() => {
        setPrimaryDrawn(true);
        setSecondaryDrawn(true);
        setPhase("beating");
        if (!readyReportedRef.current) {
          readyReportedRef.current = true;
          onReadyRef.current();
        }
      }, 60);
      return () => window.clearTimeout(t);
    }

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      setPhase("drawing");
      raf2 = window.requestAnimationFrame(() => {
        setPrimaryDrawn(true);
      });
    });

    const secondaryTimer = window.setTimeout(() => {
      setSecondaryDrawn(true);
    }, 260);

    // Pause briefly (~550ms) after drawing finishes before beginning the double heartbeat
    const beatStartTimer = window.setTimeout(
      () => {
        setPhase((prev) => (prev === "activated" ? prev : "beating"));
        if (!readyReportedRef.current) {
          readyReportedRef.current = true;
          onReadyRef.current();
        }
      },
      ANIMATION_TIMING.heartDrawMs + ANIMATION_TIMING.heartPostDrawPauseMs
    );

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(secondaryTimer);
      window.clearTimeout(beatStartTimer);
    };
  }, [reducedMotion, visible]);

  const effectivePhase: HeartPhase = activated ? "activated" : phase;

  const canActivate = visible && !activated && effectivePhase === "beating";

  const triggerActivation = () => {
    if (!canActivate) return;

    const rect = buttonRef.current?.getBoundingClientRect();
    const origin: ScreenOrigin = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.8 };

    setPhase("activated");
    onActivate(origin);
  };

  const tapHandlers = useSingleTapActivation(triggerActivation, {
    disabled: !canActivate,
    stopPropagation: true,
  });

  const beatClass =
    effectivePhase === "activated"
      ? "heart-activate-beat"
      : effectivePhase === "beating"
        ? "heart-double-beat"
        : "";

  const showRipple = effectivePhase === "beating" && !reducedMotion;

  return (
    <button
      ref={buttonRef}
      type="button"
      onPointerDown={tapHandlers.onPointerDown}
      onPointerUp={tapHandlers.onPointerUp}
      onPointerCancel={tapHandlers.onPointerCancel}
      onClick={tapHandlers.onClick}
      disabled={!canActivate}
      tabIndex={canActivate ? 0 : -1}
      aria-label="Open the two-month anniversary letter"
      className={`relative inline-flex min-h-[72px] min-w-[72px] touch-manipulation items-center justify-center bg-transparent border-0 rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B21F3B]/75 transition-opacity duration-500 ${
        visible ? "opacity-100" : "opacity-0 pointer-events-none"
      } ${canActivate ? "cursor-pointer" : "cursor-default"}`}
    >
      {/* Delicate outer ripple synchronized with the two-beat rhythm */}
      {showRipple && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <svg
            viewBox="0 0 48 44"
            className="w-[38px] h-[35px] sm:w-[42px] sm:h-[39px] overflow-visible heart-beat-ripple"
            fill="none"
          >
            <path
              d={PRIMARY_SKETCH_PATH}
              stroke="#B21F3B"
              strokeOpacity={0.55}
              strokeWidth={1.0}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}

      {/* Heartbeat scale/glow wrapper kept independent from SVG stroke-dashoffset */}
      <span
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center ${beatClass}`}
      >
        <svg
          viewBox="0 0 48 44"
          className="w-[38px] h-[35px] sm:w-[42px] sm:h-[39px] overflow-visible"
          fill="none"
        >
          <path
            d={PRIMARY_SKETCH_PATH}
            pathLength={1}
            stroke="#B21F3B"
            strokeWidth={1.35}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              strokeDasharray: 1.02,
              strokeDashoffset: primaryDrawn ? 0 : 1.02,
              transition: reducedMotion
                ? "stroke-dashoffset 200ms ease"
                : `stroke-dashoffset ${ANIMATION_TIMING.heartDrawMs}ms cubic-bezier(0.37, 0, 0.63, 1)`,
            }}
          />
          <path
            d={SECONDARY_SKETCH_PATH}
            pathLength={1}
            stroke="#B21F3B"
            strokeOpacity={0.62}
            strokeWidth={0.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              strokeDasharray: 1.02,
              strokeDashoffset: secondaryDrawn ? 0 : 1.02,
              transition: reducedMotion
                ? "stroke-dashoffset 200ms ease"
                : "stroke-dashoffset 1120ms cubic-bezier(0.37, 0, 0.63, 1)",
            }}
          />
        </svg>
      </span>
    </button>
  );
}
