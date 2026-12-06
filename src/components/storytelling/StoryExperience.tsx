"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { OPENING_SCRIPT, OPENING_TITLE } from "@/config/story";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import type { OpeningBeat, OpeningState } from "@/types/story";
import { CinematicOpeningText } from "./CinematicOpeningText";

const StargazerScene = dynamic(
  () =>
    import("@/components/flower/StargazerScene").then(
      (mod) => mod.StargazerScene
    ),
  { ssr: false }
);

type BeatPhase = "in" | "dissolving" | "out" | "dark";

const SCENE_BEATS: Record<
  "sentence-01" | "sentence-02" | "sentence-03" | "name-reveal",
  OpeningBeat
> = {
  "sentence-01": OPENING_SCRIPT[0],
  "sentence-02": OPENING_SCRIPT[1],
  "sentence-03": OPENING_SCRIPT[2],
  "name-reveal": OPENING_SCRIPT[3],
};

export function StoryExperience() {
  const reducedMotion = usePrefersReducedMotion();
  const [state, setState] = useState<OpeningState>("opening");
  const [beatPhase, setBeatPhase] = useState<BeatPhase>("in");
  const [runKey, setRunKey] = useState(0);
  const [glowVisible, setGlowVisible] = useState(false);
  const [showReplay, setShowReplay] = useState(false);

  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);
  const dragMovedRef = useRef(false);

  // Opening text sequence state machine
  useEffect(() => {
    if (state === "opening") {
      const delay = reducedMotion ? 350 : ANIMATION_TIMING.initialBlackoutMs;
      const timer = window.setTimeout(() => {
        setBeatPhase("in");
        setState("sentence-01");
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (
      state === "sentence-01" ||
      state === "sentence-02" ||
      state === "sentence-03"
    ) {
      const beat = SCENE_BEATS[state];
      const fadeInMs = reducedMotion ? 350 : ANIMATION_TIMING.cinematicFadeInMs;
      const holdMs = reducedMotion
        ? 1700
        : (beat.holdMs ?? ANIMATION_TIMING.cinematicHoldMs);
      const fadeOutMs = reducedMotion ? 300 : ANIMATION_TIMING.cinematicFadeOutMs;
      const darkMs = reducedMotion ? 220 : ANIMATION_TIMING.betweenBeatsBlackMs;

      if (beatPhase === "in") {
        const timer = window.setTimeout(
          () => setBeatPhase("out"),
          fadeInMs + holdMs
        );
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "out") {
        const timer = window.setTimeout(() => setBeatPhase("dark"), fadeOutMs);
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "dark") {
        const nextState: OpeningState =
          state === "sentence-01"
            ? "sentence-02"
            : state === "sentence-02"
              ? "sentence-03"
              : "name-reveal";
        const timer = window.setTimeout(() => {
          setBeatPhase("in");
          setState(nextState);
        }, darkMs);
        return () => window.clearTimeout(timer);
      }
    }

    if (state === "name-reveal") {
      const beat = SCENE_BEATS["name-reveal"];
      const fadeInMs = reducedMotion ? 350 : ANIMATION_TIMING.cinematicFadeInMs;
      const holdMs = reducedMotion
        ? 1600
        : (beat.holdMs ?? ANIMATION_TIMING.cinematicHoldMs);

      const timer = window.setTimeout(() => {
        setBeatPhase("dissolving");
        setState("name-retention");
      }, fadeInMs + holdMs);
      return () => window.clearTimeout(timer);
    }

    if (state === "name-retention") {
      const dissolveMs = reducedMotion
        ? 350
        : ANIMATION_TIMING.nameRetentionDissolveMs;
      const nameHoldMs = reducedMotion
        ? 1700
        : ANIMATION_TIMING.nameRetentionHoldMs;
      const nameFadeMs = reducedMotion ? 300 : ANIMATION_TIMING.nameFinalFadeMs;
      const preFlowerMs = reducedMotion
        ? 300
        : ANIMATION_TIMING.preFlowerBlackMs;

      if (beatPhase === "dissolving") {
        const timer = window.setTimeout(
          () => setBeatPhase("out"),
          dissolveMs + nameHoldMs
        );
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "out") {
        const timer = window.setTimeout(() => setBeatPhase("dark"), nameFadeMs);
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "dark") {
        const timer = window.setTimeout(() => {
          setState("flower-intro");
        }, preFlowerMs);
        return () => window.clearTimeout(timer);
      }
    }

    if (state === "flower-intro") {
      const timer = window.setTimeout(() => {
        setGlowVisible(true);
      }, 80);
      return () => window.clearTimeout(timer);
    }

    if (state === "bouquet-complete") {
      const settleMs = reducedMotion ? 250 : ANIMATION_TIMING.bouquetSettleMs;
      const timer = window.setTimeout(() => {
        setState("title-reveal");
      }, settleMs);
      return () => window.clearTimeout(timer);
    }

    if (state === "title-reveal") {
      const replayDelay = reducedMotion
        ? 800
        : ANIMATION_TIMING.replayRevealDelayMs;
      const timer = window.setTimeout(() => {
        setShowReplay(true);
      }, replayDelay);
      return () => window.clearTimeout(timer);
    }
  }, [beatPhase, reducedMotion, state]);

  const handleFlowerReady = useCallback(() => {
    setState((current) =>
      current === "flower-intro" ? "flower-interactive" : current
    );
  }, []);

  const triggerBouquetTransformation = useCallback(() => {
    setState((current) =>
      current === "flower-interactive" ? "bouquet-transforming" : current
    );
  }, []);

  const handleBouquetComplete = useCallback(() => {
    setState((current) =>
      current === "bouquet-transforming" ? "bouquet-complete" : current
    );
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      pointerDownPos.current = { x: event.clientX, y: event.clientY };
      dragMovedRef.current = false;
    },
    []
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!pointerDownPos.current) return;
      const dx = event.clientX - pointerDownPos.current.x;
      const dy = event.clientY - pointerDownPos.current.y;
      if (Math.hypot(dx, dy) > 16) {
        dragMovedRef.current = true;
      }
    },
    []
  );

  const handleFlowerActivate = useCallback(() => {
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      pointerDownPos.current = null;
      return;
    }
    pointerDownPos.current = null;
    triggerBouquetTransformation();
  }, [triggerBouquetTransformation]);

  const handleReplay = useCallback(() => {
    setGlowVisible(false);
    setShowReplay(false);
    setBeatPhase("in");
    setRunKey((prev) => prev + 1);
    setState("opening");
  }, []);

  const isTextPhase =
    state === "opening" ||
    state === "sentence-01" ||
    state === "sentence-02" ||
    state === "sentence-03" ||
    state === "name-reveal" ||
    state === "name-retention";

  const activeBeat =
    state === "sentence-01" ||
    state === "sentence-02" ||
    state === "sentence-03" ||
    state === "name-reveal"
      ? SCENE_BEATS[state]
      : state === "name-retention"
        ? SCENE_BEATS["name-reveal"]
        : null;

  const shouldMountFlower = !isTextPhase;
  const isFlowerInteractive = state === "flower-interactive";
  const isBouquetTriggered =
    state === "bouquet-transforming" ||
    state === "bouquet-complete" ||
    state === "title-reveal";
  const isTitleVisible = state === "title-reveal";

  const statusAnnouncement =
    state === "flower-interactive"
      ? "A single pink Stargazer lily rests in darkness. Activate to bloom a bouquet of four."
      : state === "bouquet-transforming"
        ? "Three more Stargazer lilies bloom into a bouquet."
        : state === "title-reveal"
          ? `${OPENING_TITLE.title}. ${OPENING_TITLE.subtitle}`
          : "";

  return (
    <main
      className="relative min-h-story w-full overflow-hidden bg-[#050505]"
      aria-label="Strangers Until October"
    >
      {/* Opening cinematic statements & name retention */}
      {isTextPhase && (
        <section
          className="relative flex min-h-story w-full items-center justify-center story-safe-area"
          aria-label="Opening prologue"
          aria-live="polite"
        >
          {activeBeat && beatPhase !== "dark" && (
            <CinematicOpeningText
              key={`${runKey}-${activeBeat.id}`}
              beat={activeBeat}
              dissolveSurrounding={state === "name-retention"}
              fadingOut={beatPhase === "out"}
              reducedMotion={reducedMotion}
            />
          )}
        </section>
      )}

      {/* Lazy-loaded WebGL Stargazer reveal, interaction, bouquet growth, and title */}
      {shouldMountFlower && (
        <section
          key={`flower-${runKey}`}
          className="relative h-story w-full overflow-hidden bg-[#050505]"
          aria-label="Stargazer lily reveal"
        >
          <div className="sr-only" aria-live="polite">
            {statusAnnouncement}
          </div>

          <div className="absolute inset-0">
            <StargazerScene
              active={shouldMountFlower}
              bouquetTriggered={isBouquetTriggered}
              onInteractiveReady={handleFlowerReady}
              onBouquetComplete={handleBouquetComplete}
            />
          </div>

          {/* Soft nocturnal rose spotlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 mix-blend-screen"
            style={{
              opacity: glowVisible ? 1 : 0,
              transition: `opacity ${
                reducedMotion ? 350 : ANIMATION_TIMING.glowFadeInMs
              }ms cubic-bezier(0.22, 1, 0.36, 1)`,
              background: isBouquetTriggered
                ? "radial-gradient(circle at 50% 45%, rgba(232, 130, 162, 0.16) 0%, rgba(168, 36, 82, 0.08) 32%, rgba(92, 14, 42, 0.03) 54%, rgba(5, 5, 5, 0) 74%)"
                : "radial-gradient(circle at 50% 50%, rgba(232, 130, 162, 0.15) 0%, rgba(168, 36, 82, 0.07) 28%, rgba(92, 14, 42, 0.03) 48%, rgba(5, 5, 5, 0) 68%)",
            }}
          />

          {/* Keyboard- and touch-accessible flower activation surface */}
          {isFlowerInteractive && (
            <button
              type="button"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onClick={handleFlowerActivate}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e88ca5]/55"
              aria-label="Touch the Stargazer lily to bloom a bouquet of four"
            />
          )}

          {/* Final filmic title card anchored softly near the bottom safe area */}
          <header
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center justify-end px-6 pb-[max(4.5rem,calc(env(safe-area-inset-bottom)+4rem))] text-center"
            style={{
              opacity: isTitleVisible ? 1 : 0,
              transform:
                reducedMotion || isTitleVisible
                  ? "translateY(0)"
                  : "translateY(8px)",
              transition: reducedMotion
                ? "opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)"
                : `opacity ${ANIMATION_TIMING.titleRevealMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${ANIMATION_TIMING.titleRevealMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
            aria-hidden={!isTitleVisible}
          >
            <h1 className="story-title-typography text-[#F5EDE4] m-0">
              {OPENING_TITLE.title}
            </h1>
            <p className="story-subtitle-typography mt-2 mb-0">
              {OPENING_TITLE.subtitle}
            </p>
          </header>

          {/* Discreet replay cue appearing only after the closing title frame settles */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleReplay}
              tabIndex={showReplay ? 0 : -1}
              className={`pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[10px] tracking-[0.24em] uppercase text-[#f5ede4]/38 transition-opacity duration-700 hover:text-[#f5ede4]/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full ${
                showReplay ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
              aria-label="Replay opening experience"
            >
              Replay
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
