"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { STORY_CONFIG } from "@/config/story";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import { StorySequence } from "./StorySequence";

const StargazerScene = dynamic(
  () =>
    import("@/components/flower/StargazerScene").then(
      (mod) => mod.StargazerScene
    ),
  { ssr: false }
);

type ExperiencePhase = "narrative" | "pre-reveal" | "glow" | "flower";

export function StoryExperience() {
  const reducedMotion = usePrefersReducedMotion();
  const [phase, setPhase] = useState<ExperiencePhase>("narrative");
  const [runKey, setRunKey] = useState(0);
  const [wasSkipped, setWasSkipped] = useState(false);
  const [showReplay, setShowReplay] = useState(false);

  const handleNarrativeComplete = useCallback((skipped: boolean) => {
    setWasSkipped(skipped);
    setShowReplay(false);
    setPhase("pre-reveal");
  }, []);

  // Phase progression: pre-reveal darkness -> subtle pink glow -> flower materialization
  useEffect(() => {
    if (phase === "pre-reveal") {
      const darknessMs = wasSkipped
        ? 300
        : reducedMotion
          ? 350
          : ANIMATION_TIMING.preRevealDarknessMs;

      const timer = window.setTimeout(() => {
        setPhase("glow");
      }, darknessMs);
      return () => window.clearTimeout(timer);
    }

    if (phase === "glow") {
      const glowLeadMs = reducedMotion ? 150 : 480;
      const timer = window.setTimeout(() => {
        setPhase("flower");
      }, glowLeadMs);
      return () => window.clearTimeout(timer);
    }

    if (phase === "flower") {
      const replayDelayMs = reducedMotion ? 400 : 1800;
      const timer = window.setTimeout(() => {
        setShowReplay(true);
      }, replayDelayMs);
      return () => window.clearTimeout(timer);
    }
  }, [phase, reducedMotion, wasSkipped]);

  const handleReplay = useCallback(() => {
    setWasSkipped(false);
    setShowReplay(false);
    setRunKey((prev) => prev + 1);
    setPhase("narrative");
  }, []);

  const shouldMountFlower = phase !== "narrative";
  const isGlowVisible = phase === "glow" || phase === "flower";
  const isFlowerActive = phase === "flower";

  return (
    <main
      className="relative min-h-story w-full overflow-hidden bg-black"
      aria-label="Neli's Story"
    >
      {phase === "narrative" && (
        <StorySequence
          key={runKey}
          config={STORY_CONFIG}
          onComplete={handleNarrativeComplete}
        />
      )}

      {shouldMountFlower && (
        <section
          className="relative h-story w-full overflow-hidden bg-black"
          aria-label="Stargazer lily"
        >
          {/* Lazy-loaded WebGL Stargazer scene; remains dark until phase === "flower" */}
          <div className="absolute inset-0">
            <StargazerScene active={isFlowerActive} />
          </div>

          {/* Subtle pink ambient aura emerging gently before and around the flower */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 mix-blend-screen"
            style={{
              opacity: isGlowVisible ? 1 : 0,
              transition: `opacity ${
                reducedMotion ? 350 : ANIMATION_TIMING.glowFadeInMs
              }ms cubic-bezier(0.22, 1, 0.36, 1)`,
              background:
                "radial-gradient(circle at 50% 50%, rgba(232, 130, 162, 0.15) 0%, rgba(168, 36, 82, 0.07) 28%, rgba(92, 14, 42, 0.03) 48%, rgba(0, 0, 0, 0) 68%)",
            }}
          />

          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleReplay}
              tabIndex={showReplay ? 0 : -1}
              className={`pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[11px] tracking-[0.22em] uppercase text-[#f5ede4]/42 transition-all duration-700 hover:text-[#f5ede4]/85 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full ${
                showReplay
                  ? "opacity-100"
                  : "opacity-0 pointer-events-none"
              }`}
              aria-label="Replay opening story"
            >
              Replay
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
