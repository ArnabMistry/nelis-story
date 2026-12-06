"use client";

import { useEffect, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import type { OpeningBeat } from "@/types/story";

interface CinematicOpeningTextProps {
  beat: OpeningBeat;
  /** True while the surrounding sentence fades out leaving the highlighted name alone. */
  dissolveSurrounding: boolean;
  /** True while the entire beat (or retained name) fades out to darkness. */
  fadingOut: boolean;
  reducedMotion: boolean;
}

export function CinematicOpeningText({
  beat,
  dissolveSurrounding,
  fadingOut,
  reducedMotion,
}: CinematicOpeningTextProps) {
  const [entered, setEntered] = useState(false);

  // Defer entry transition to the next frame so opacity & micro-drift animate smoothly on mount
  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setEntered(true);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) {
        window.cancelAnimationFrame(raf2);
      }
    };
  }, []);

  const fadeInMs = reducedMotion
    ? 350
    : (beat.fadeInMs ?? ANIMATION_TIMING.cinematicFadeInMs);
  const fadeOutMs = reducedMotion
    ? 300
    : (beat.fadeOutMs ?? ANIMATION_TIMING.cinematicFadeOutMs);
  const dissolveMs = reducedMotion
    ? 350
    : ANIMATION_TIMING.nameRetentionDissolveMs;
  const finalNameFadeMs = reducedMotion
    ? 300
    : ANIMATION_TIMING.nameFinalFadeMs;

  if (beat.highlight) {
    const surroundingVisible = entered && !dissolveSurrounding && !fadingOut;
    const wordVisible = entered && !fadingOut;

    const surroundingDuration = !entered
      ? 0
      : dissolveSurrounding
        ? dissolveMs
        : fadingOut
          ? fadeOutMs
          : fadeInMs;

    const wordDuration = !entered ? 0 : fadingOut ? finalNameFadeMs : fadeInMs;

    return (
      <div
        className="w-full max-w-[30ch] sm:max-w-[34ch] mx-auto text-center select-none"
        style={{
          transform:
            reducedMotion || entered ? "translateY(0)" : "translateY(8px)",
          transition: reducedMotion
            ? "none"
            : `transform ${fadeInMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        <p className="story-typography text-[#F5EDE4] text-center m-0 w-full">
          <span
            style={{
              opacity: surroundingVisible ? 1 : 0,
              transition: `opacity ${surroundingDuration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
          >
            {beat.highlight.prefix}
          </span>
          <span
            className="text-[#B21F3B]"
            style={{
              opacity: wordVisible ? 1 : 0,
              transition: `opacity ${wordDuration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
          >
            {beat.highlight.word}
          </span>
          <span
            style={{
              opacity: surroundingVisible ? 1 : 0,
              transition: `opacity ${surroundingDuration}ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
          >
            {beat.highlight.suffix}
          </span>
        </p>
      </div>
    );
  }

  const isVisible = entered && !fadingOut;
  const opacityDuration = !entered ? 0 : fadingOut ? fadeOutMs : fadeInMs;

  return (
    <div
      className="w-full max-w-[30ch] sm:max-w-[34ch] mx-auto text-center select-none"
      style={{
        opacity: isVisible ? 1 : 0,
        transform:
          reducedMotion || entered ? "translateY(0)" : "translateY(8px)",
        transition: reducedMotion
          ? `opacity ${opacityDuration}ms cubic-bezier(0.22, 1, 0.36, 1)`
          : `opacity ${opacityDuration}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${fadeInMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
    >
      <p className="story-typography text-[#F5EDE4] text-center m-0 w-full">
        {beat.text}
      </p>
    </div>
  );
}
