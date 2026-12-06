"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import {
  getNextCharDelayMs,
  segmentGraphemes,
} from "@/lib/animation/typewriter";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import type { StoryConfig } from "@/types/story";
import { TypewriterText } from "./TypewriterText";

type SequenceStage =
  | "blackout"
  | "typing"
  | "holding"
  | "fading"
  | "between"
  | "complete";

interface StorySequenceProps {
  config: StoryConfig;
  onComplete: (skipped: boolean) => void;
}

export function StorySequence({ config, onComplete }: StorySequenceProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [lineIndex, setLineIndex] = useState(0);
  const [stage, setStage] = useState<SequenceStage>("blackout");
  const [revealedCount, setRevealedCount] = useState(0);
  const [showSkip, setShowSkip] = useState(false);

  const currentLine = config.lines[lineIndex];
  const graphemes = useMemo(
    () => (currentLine ? segmentGraphemes(currentLine.text) : []),
    [currentLine]
  );
  const totalGraphemes = graphemes.length;

  const fadeInMs = currentLine?.fadeInMs;
  const fadeMs = currentLine?.fadeMs ?? config.defaultFadeMs;
  const holdMs = currentLine?.holdMs ?? config.defaultHoldMs;
  const charsPerSecond =
    currentLine?.charsPerSecond ?? config.defaultCharsPerSecond;

  // Reveal the discreet skip control only after the initial pure-black opening moment
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowSkip(true);
    }, ANIMATION_TIMING.skipButtonDelayMs);

    return () => window.clearTimeout(timer);
  }, []);

  // Main sequential state machine
  useEffect(() => {
    if (!currentLine || stage === "complete") {
      return;
    }

    if (stage === "blackout") {
      const startDelayMs = currentLine.delayBeforeMs ?? config.initialDelayMs;
      const timer = window.setTimeout(() => {
        if (reducedMotion) {
          setRevealedCount(totalGraphemes);
          setStage("holding");
        } else {
          setRevealedCount(0);
          setStage("typing");
        }
      }, startDelayMs);
      return () => window.clearTimeout(timer);
    }

    if (stage === "typing") {
      if (reducedMotion) {
        const timer = window.setTimeout(() => {
          setRevealedCount(totalGraphemes);
          setStage("holding");
        }, 0);
        return () => window.clearTimeout(timer);
      }

      if (revealedCount >= totalGraphemes) {
        const timer = window.setTimeout(() => {
          setStage("holding");
        }, 0);
        return () => window.clearTimeout(timer);
      }

      const delay = getNextCharDelayMs(
        graphemes,
        revealedCount,
        charsPerSecond
      );
      const timer = window.setTimeout(() => {
        const nextCount = revealedCount + 1;
        setRevealedCount(nextCount);
        if (nextCount >= totalGraphemes) {
          setStage("holding");
        }
      }, delay);

      return () => window.clearTimeout(timer);
    }

    if (stage === "holding") {
      const effectiveHoldMs = reducedMotion ? Math.max(holdMs, 2200) : holdMs;
      const timer = window.setTimeout(() => {
        setStage("fading");
      }, effectiveHoldMs);
      return () => window.clearTimeout(timer);
    }

    if (stage === "fading") {
      const effectiveFadeMs = reducedMotion ? Math.min(fadeMs, 350) : fadeMs;
      const timer = window.setTimeout(() => {
        if (lineIndex < config.lines.length - 1) {
          // Prepare the next sentence in its final layout while invisible
          setLineIndex((prev) => prev + 1);
          setRevealedCount(0);
          setStage("between");
        } else {
          setStage("complete");
          onComplete(false);
        }
      }, effectiveFadeMs);
      return () => window.clearTimeout(timer);
    }

    if (stage === "between") {
      const betweenDelayMs =
        currentLine.delayBeforeMs ?? config.betweenLinesDelayMs;
      const timer = window.setTimeout(() => {
        if (reducedMotion) {
          setRevealedCount(totalGraphemes);
          setStage("holding");
        } else {
          setRevealedCount(0);
          setStage("typing");
        }
      }, betweenDelayMs);
      return () => window.clearTimeout(timer);
    }
  }, [
    charsPerSecond,
    config.betweenLinesDelayMs,
    config.initialDelayMs,
    config.lines.length,
    currentLine,
    fadeMs,
    graphemes,
    holdMs,
    lineIndex,
    onComplete,
    reducedMotion,
    revealedCount,
    stage,
    totalGraphemes,
  ]);

  const handleAdvance = useCallback(() => {
    if (!currentLine) return;

    if (stage === "blackout" || stage === "between") {
      if (reducedMotion) {
        setRevealedCount(totalGraphemes);
        setStage("holding");
      } else {
        setRevealedCount(0);
        setStage("typing");
      }
      return;
    }

    if (stage === "typing") {
      setRevealedCount(totalGraphemes);
      setStage("holding");
      return;
    }

    if (stage === "holding") {
      setStage("fading");
    }
  }, [currentLine, reducedMotion, stage, totalGraphemes]);

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLButtonElement) return;
      if (
        event.key === " " ||
        event.key === "Enter" ||
        event.key === "ArrowRight"
      ) {
        event.preventDefault();
        handleAdvance();
      }
    };

    window.addEventListener("keydown", handleWindowKeyDown);
    return () => window.removeEventListener("keydown", handleWindowKeyDown);
  }, [handleAdvance]);

  const handleSkip = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      setStage("complete");
      onComplete(true);
    },
    [onComplete]
  );

  const isTextVisible = stage === "typing" || stage === "holding";

  return (
    <div
      className="relative flex min-h-story w-full flex-col items-center justify-center story-safe-area cursor-pointer"
      onClick={handleAdvance}
      role="region"
      aria-label="Opening story"
      aria-live="polite"
    >
      <div className="flex w-full flex-1 items-center justify-center">
        <div className="w-full max-w-[30ch] sm:max-w-[34ch] mx-auto">
          {currentLine && stage !== "complete" && (
            <TypewriterText
              key={currentLine.id}
              text={currentLine.text}
              revealedCount={revealedCount}
              visible={isTextVisible}
              fadeInMs={fadeInMs}
              fadeMs={fadeMs}
              isTyping={stage === "typing"}
              reducedMotion={reducedMotion}
            />
          )}
        </div>
      </div>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <button
          type="button"
          onClick={handleSkip}
          className={`pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[11px] tracking-[0.22em] uppercase text-[#f5ede4]/40 transition-opacity duration-700 hover:text-[#f5ede4]/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full ${
            showSkip && stage !== "complete"
              ? "opacity-100"
              : "opacity-0 pointer-events-none"
          }`}
          tabIndex={showSkip && stage !== "complete" ? 0 : -1}
          aria-label="Skip opening narrative"
        >
          Skip
        </button>
      </div>
    </div>
  );
}
