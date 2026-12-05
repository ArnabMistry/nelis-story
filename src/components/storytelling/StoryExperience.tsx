"use client";

import { useCallback, useEffect, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { STORY_CONFIG } from "@/config/story";
import { StorySequence } from "./StorySequence";

type ExperiencePhase = "narrative" | "pre-reveal" | "flower";

export function StoryExperience() {
  const [phase, setPhase] = useState<ExperiencePhase>("narrative");
  const [runKey, setRunKey] = useState(0);
  const [wasSkipped, setWasSkipped] = useState(false);

  const handleNarrativeComplete = useCallback((skipped: boolean) => {
    setWasSkipped(skipped);
    setPhase("pre-reveal");
  }, []);

  useEffect(() => {
    if (phase !== "pre-reveal") {
      return;
    }

    const darknessMs = wasSkipped ? 320 : ANIMATION_TIMING.preRevealDarknessMs;
    const timer = window.setTimeout(() => {
      setPhase("flower");
    }, darknessMs);

    return () => window.clearTimeout(timer);
  }, [phase, wasSkipped]);

  const handleReplay = useCallback(() => {
    setWasSkipped(false);
    setRunKey((prev) => prev + 1);
    setPhase("narrative");
  }, []);

  return (
    <main
      className="relative min-h-screen min-h-[100svh] w-full overflow-hidden bg-black"
      aria-label="Neli's Story"
    >
      {phase === "narrative" && (
        <StorySequence
          key={runKey}
          config={STORY_CONFIG}
          onComplete={handleNarrativeComplete}
        />
      )}

      {phase === "flower" && (
        <section
          className="relative flex min-h-screen min-h-[100svh] w-full items-center justify-center bg-black"
          aria-label="Stargazer lily"
        >
          {/* Subtle ambient pink glow backing the central flower reveal */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 48%, rgba(232, 140, 165, 0.14) 0%, rgba(130, 28, 60, 0.06) 28%, rgba(0, 0, 0, 0) 62%)",
            }}
          />

          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleReplay}
              className="pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[11px] tracking-[0.22em] uppercase text-[#f5ede4]/45 transition-colors duration-300 hover:text-[#f5ede4]/85 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full"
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
