"use client";

import { useEffect, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";

interface HandDrawnHeartProps {
  visible: boolean;
  activated: boolean;
  reducedMotion: boolean;
  onReady: () => void;
  onActivate: (origin: { x: number; y: number }) => void;
}

type HeartPhase = "hidden" | "drawing" | "first-beat" | "idle" | "activated";

/**
 * Slightly imperfect, hand-drawn #B21F3B crimson heart outline.
 * Visually appears as a delicate pen sketch while acting as a keyboard-accessible button.
 */
export function HandDrawnHeart({
  visible,
  activated,
  reducedMotion,
  onReady,
  onActivate,
}: HandDrawnHeartProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [phase, setPhase] = useState<HeartPhase>("hidden");
  const [strokeDrawn, setStrokeDrawn] = useState(false);
  const readyReportedRef = useRef(false);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    if (!visible) return;

    if (reducedMotion) {
      const t = window.setTimeout(() => {
        setStrokeDrawn(true);
        setPhase("idle");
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
        setStrokeDrawn(true);
      });
    });

    const drawTimer = window.setTimeout(() => {
      setPhase("first-beat");
      if (!readyReportedRef.current) {
        readyReportedRef.current = true;
        onReadyRef.current();
      }
    }, ANIMATION_TIMING.heartDrawMs);

    const idleTimer = window.setTimeout(
      () => {
        setPhase((prev) => (prev === "activated" ? prev : "idle"));
      },
      ANIMATION_TIMING.heartDrawMs + ANIMATION_TIMING.heartBeatMs
    );

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(drawTimer);
      window.clearTimeout(idleTimer);
    };
  }, [reducedMotion, visible]);

  const effectivePhase: HeartPhase = activated ? "activated" : phase;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!visible || activated) return;
    if (effectivePhase !== "first-beat" && effectivePhase !== "idle") {
      return;
    }

    const rect = buttonRef.current?.getBoundingClientRect();
    const origin = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.8 };

    setPhase("activated");
    onActivate(origin);
  };

  const canActivate =
    visible &&
    !activated &&
    (effectivePhase === "first-beat" || effectivePhase === "idle");

  const animClass =
    effectivePhase === "activated"
      ? "heart-activate-beat"
      : effectivePhase === "first-beat"
        ? "heart-first-beat"
        : effectivePhase === "idle"
          ? "heart-idle-pulse"
          : "";

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleClick}
      disabled={!canActivate}
      tabIndex={canActivate ? 0 : -1}
      aria-label="Open the two-month anniversary letter"
      className={`group relative inline-flex items-center justify-center p-2.5 bg-transparent border-0 rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B21F3B]/75 transition-opacity duration-500 ${
        visible ? "opacity-100" : "opacity-0 pointer-events-none"
      } ${canActivate ? "cursor-pointer" : "cursor-default"}`}
    >
      <svg
        viewBox="0 0 40 38"
        className={`w-[34px] h-[32px] overflow-visible ${animClass}`}
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M 20.4 33.2 C 18.2 31.1 8.4 23.6 5.6 16.5 C 3.4 10.9 6.6 5.8 11.8 5.4 C 15.9 5.1 18.8 8.0 20.1 10.9 C 21.6 7.7 24.8 4.8 29.1 5.3 C 34.1 5.9 36.8 11.2 34.4 16.9 C 31.6 23.4 22.8 30.8 20.4 33.2 Z"
          pathLength={1}
          stroke="#B21F3B"
          strokeWidth={1.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            strokeDasharray: 1,
            strokeDashoffset: strokeDrawn ? 0 : 1,
            transition: reducedMotion
              ? "stroke-dashoffset 200ms ease"
              : `stroke-dashoffset ${ANIMATION_TIMING.heartDrawMs}ms cubic-bezier(0.37, 0, 0.63, 1)`,
          }}
        />
      </svg>
    </button>
  );
}
