"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AwakeningPointerInput } from "@/components/flower/StargazerScene";
import { ANIMATION_TIMING } from "@/config/animation";
import {
  OPENING_INVITATION_LINE,
  OPENING_SCRIPT,
  OPENING_TITLE,
} from "@/config/story";
import {
  getNextCharDelayMs,
  segmentGraphemes,
} from "@/lib/animation/typewriter";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import type {
  FlowerInteractionState,
  OpeningBeat,
  OpeningState,
} from "@/types/story";
import { TypewriterText } from "./TypewriterText";

const StargazerScene = dynamic(
  () =>
    import("@/components/flower/StargazerScene").then(
      (mod) => mod.StargazerScene
    ),
  { ssr: false }
);

type BeatPhase = "typing" | "holding" | "dissolving" | "fading" | "dark";

const MICRO_ACTION_BUTTON_CLASS =
  "pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[10px] tracking-[0.24em] uppercase text-[#f5ede4]/38 transition-opacity duration-700 hover:text-[#f5ede4]/80 active:text-[#f5ede4]/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full";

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
  const [beatPhase, setBeatPhase] = useState<BeatPhase>("dark");
  const [revealedCount, setRevealedCount] = useState(0);
  const [runKey, setRunKey] = useState(0);

  const [glowVisible, setGlowVisible] = useState(false);
  const [flowerReady, setFlowerReady] = useState(false);
  const [awaitingAwakening, setAwaitingAwakening] = useState(true);
  const [showInvitationLine, setShowInvitationLine] = useState(false);
  const [hasInteractedWithFlower, setHasInteractedWithFlower] = useState(false);
  const [isCharging, setIsCharging] = useState(false);

  const [flowerTargetMode, setFlowerTargetMode] = useState<"single" | "bouquet">(
    "single"
  );
  const [flowerInteractionState, setFlowerInteractionState] =
    useState<FlowerInteractionState>("single");
  const [showReplay, setShowReplay] = useState(false);

  const pointerInputRef = useRef<AwakeningPointerInput>({
    isHolding: false,
    clientX: 0,
    clientY: 0,
    keyboardTriggerCount: 0,
  });
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);
  const dragMovedRef = useRef(false);

  const activeBeat = useMemo(() => {
    if (
      state === "sentence-01" ||
      state === "sentence-02" ||
      state === "sentence-03" ||
      state === "name-reveal"
    ) {
      return SCENE_BEATS[state];
    }
    if (state === "name-retention") {
      return SCENE_BEATS["name-reveal"];
    }
    return null;
  }, [state]);

  const graphemes = useMemo(
    () => (activeBeat ? segmentGraphemes(activeBeat.text) : []),
    [activeBeat]
  );
  const totalGraphemes = graphemes.length;
  const charsPerSecond = Math.round(
    1000 / ANIMATION_TIMING.baseCharIntervalMs
  );

  // Sequential prologue typewriter & name-retention state machine
  useEffect(() => {
    if (state === "opening") {
      const delay = reducedMotion ? 350 : ANIMATION_TIMING.initialBlackoutMs;
      const timer = window.setTimeout(() => {
        const firstBeatGraphemes = segmentGraphemes(OPENING_SCRIPT[0].text);
        if (reducedMotion) {
          setRevealedCount(firstBeatGraphemes.length);
          setBeatPhase("holding");
        } else {
          setRevealedCount(0);
          setBeatPhase("typing");
        }
        setState("sentence-01");
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (
      state === "sentence-01" ||
      state === "sentence-02" ||
      state === "sentence-03" ||
      state === "name-reveal"
    ) {
      if (!activeBeat) return;

      if (beatPhase === "typing") {
        if (reducedMotion) {
          const timer = window.setTimeout(() => {
            setRevealedCount(totalGraphemes);
            setBeatPhase("holding");
          }, 0);
          return () => window.clearTimeout(timer);
        }

        if (revealedCount >= totalGraphemes) {
          const timer = window.setTimeout(() => {
            setBeatPhase("holding");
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
            setBeatPhase("holding");
          }
        }, delay);
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "holding") {
        const holdMs = reducedMotion
          ? 1800
          : (activeBeat.holdMs ?? ANIMATION_TIMING.cinematicHoldMs);

        const timer = window.setTimeout(() => {
          if (state === "name-reveal") {
            setBeatPhase("dissolving");
            setState("name-retention");
          } else {
            setBeatPhase("fading");
          }
        }, holdMs);
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "fading") {
        const fadeOutMs = reducedMotion
          ? 300
          : (activeBeat.fadeOutMs ?? ANIMATION_TIMING.cinematicFadeOutMs);
        const timer = window.setTimeout(() => {
          const nextState: OpeningState =
            state === "sentence-01"
              ? "sentence-02"
              : state === "sentence-02"
                ? "sentence-03"
                : "name-reveal";
          setRevealedCount(0);
          setBeatPhase("dark");
          setState(nextState);
        }, fadeOutMs);
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "dark") {
        const darkMs = reducedMotion
          ? 240
          : ANIMATION_TIMING.betweenBeatsBlackMs;
        const timer = window.setTimeout(() => {
          if (reducedMotion) {
            setRevealedCount(totalGraphemes);
            setBeatPhase("holding");
          } else {
            setRevealedCount(0);
            setBeatPhase("typing");
          }
        }, darkMs);
        return () => window.clearTimeout(timer);
      }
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
          () => setBeatPhase("fading"),
          dissolveMs + nameHoldMs
        );
        return () => window.clearTimeout(timer);
      }

      if (beatPhase === "fading") {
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
  }, [
    activeBeat,
    beatPhase,
    charsPerSecond,
    graphemes,
    reducedMotion,
    revealedCount,
    state,
    totalGraphemes,
  ]);

  // Fade in the gentle poetic invitation line shortly after the solitary Stargazer settles
  useEffect(() => {
    if (!flowerReady || !awaitingAwakening || hasInteractedWithFlower) {
      return;
    }
    const timer = window.setTimeout(
      () => setShowInvitationLine(true),
      reducedMotion ? 200 : 450
    );
    return () => window.clearTimeout(timer);
  }, [awaitingAwakening, flowerReady, hasInteractedWithFlower, reducedMotion]);

  const handleFlowerInitialReady = useCallback(() => {
    setFlowerReady(true);
    setFlowerInteractionState("single");
    setState((current) =>
      current === "flower-intro" ? "flower-interactive" : current
    );
  }, []);

  const handleAwakeningTriggered = useCallback(() => {
    pointerInputRef.current.isHolding = false;
    setIsCharging(false);
    setAwaitingAwakening(false);
    setFlowerTargetMode("bouquet");
    setFlowerInteractionState("expanding");
    setState((current) =>
      current === "flower-interactive" ? "bouquet-transforming" : current
    );
  }, []);

  const handleChargingChange = useCallback((charging: boolean) => {
    setIsCharging(charging);
  }, []);

  const handleInteractionStateChange = useCallback(
    (nextFlowerState: FlowerInteractionState) => {
      setFlowerInteractionState(nextFlowerState);
      if (nextFlowerState === "bouquet") {
        setState((current) =>
          current === "bouquet-transforming" ? "bouquet-complete" : current
        );
      }
    },
    []
  );

  // Touch-and-hold handlers during The Awakening phase, and tap-to-toggle once bouquet has formed
  const handleSurfacePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!flowerReady) return;

      if (awaitingAwakening) {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Ignore pointer capture failure on synthetic/non-capturable events
        }
        pointerInputRef.current.isHolding = true;
        pointerInputRef.current.clientX = event.clientX;
        pointerInputRef.current.clientY = event.clientY;
        setHasInteractedWithFlower(true);
        return;
      }

      pointerDownPos.current = { x: event.clientX, y: event.clientY };
      dragMovedRef.current = false;
    },
    [awaitingAwakening, flowerReady]
  );

  const handleSurfacePointerMove = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (awaitingAwakening) {
        if (pointerInputRef.current.isHolding) {
          pointerInputRef.current.clientX = event.clientX;
          pointerInputRef.current.clientY = event.clientY;
        }
        return;
      }

      if (!pointerDownPos.current) return;
      const dx = event.clientX - pointerDownPos.current.x;
      const dy = event.clientY - pointerDownPos.current.y;
      if (Math.hypot(dx, dy) > 16) {
        dragMovedRef.current = true;
      }
    },
    [awaitingAwakening]
  );

  const handleSurfacePointerRelease = useCallback(() => {
    if (awaitingAwakening) {
      pointerInputRef.current.isHolding = false;
    }
  }, [awaitingAwakening]);

  const togglePostAwakeningFlower = useCallback(() => {
    if (!flowerReady || awaitingAwakening) return;

    if (flowerInteractionState === "single") {
      setFlowerTargetMode("bouquet");
      setFlowerInteractionState("expanding");
      setState((current) =>
        current === "flower-interactive" ? "bouquet-transforming" : current
      );
      return;
    }

    if (flowerInteractionState === "bouquet") {
      setFlowerTargetMode("single");
      setFlowerInteractionState("collapsing");
    }
  }, [awaitingAwakening, flowerInteractionState, flowerReady]);

  const handleSurfaceClick = useCallback(() => {
    if (awaitingAwakening) {
      // Ordinary quick taps never trigger awakening; holding or keyboard activation is required
      return;
    }
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      pointerDownPos.current = null;
      return;
    }
    pointerDownPos.current = null;
    togglePostAwakeningFlower();
  }, [awaitingAwakening, togglePostAwakeningFlower]);

  const handleSurfaceKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!flowerReady) return;
      if (event.key !== "Enter" && event.key !== " ") return;

      if (awaitingAwakening) {
        event.preventDefault();
        setHasInteractedWithFlower(true);
        pointerInputRef.current.keyboardTriggerCount += 1;
      }
    },
    [awaitingAwakening, flowerReady]
  );

  const handleSkipOpening = useCallback(() => {
    const stillInTextSequence =
      state === "opening" ||
      state === "sentence-01" ||
      state === "sentence-02" ||
      state === "sentence-03" ||
      state === "name-reveal" ||
      state === "name-retention";

    if (!stillInTextSequence) {
      return;
    }

    pointerInputRef.current = {
      isHolding: false,
      clientX: 0,
      clientY: 0,
      keyboardTriggerCount: 0,
    };
    setState("flower-intro");
    setRevealedCount(0);
    setBeatPhase("dark");
    setGlowVisible(false);
    setFlowerReady(false);
    setAwaitingAwakening(true);
    setShowInvitationLine(false);
    setHasInteractedWithFlower(false);
    setIsCharging(false);
    setFlowerTargetMode("single");
    setFlowerInteractionState("single");
    setShowReplay(false);
  }, [state]);

  const handleReplay = useCallback(() => {
    pointerInputRef.current = {
      isHolding: false,
      clientX: 0,
      clientY: 0,
      keyboardTriggerCount: 0,
    };
    setGlowVisible(false);
    setFlowerReady(false);
    setAwaitingAwakening(true);
    setShowInvitationLine(false);
    setHasInteractedWithFlower(false);
    setIsCharging(false);
    setFlowerTargetMode("single");
    setFlowerInteractionState("single");
    setShowReplay(false);
    setRevealedCount(0);
    setBeatPhase("dark");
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

  const isBeatVisible =
    beatPhase === "typing" ||
    beatPhase === "holding" ||
    beatPhase === "dissolving";

  const shouldMountFlower = !isTextPhase;
  const canInteractWithFlower =
    flowerReady &&
    (awaitingAwakening ||
      flowerInteractionState === "single" ||
      flowerInteractionState === "bouquet");
  const isBouquetGlow =
    flowerTargetMode === "bouquet" ||
    flowerInteractionState === "bouquet" ||
    flowerInteractionState === "expanding";
  const isTitleVisible = state === "title-reveal";
  const isInvitationLineVisible =
    awaitingAwakening && showInvitationLine && !hasInteractedWithFlower;

  const statusAnnouncement =
    !flowerReady
      ? ""
      : awaitingAwakening
        ? isCharging
          ? "Gathering light toward the Stargazer lily."
          : OPENING_INVITATION_LINE
        : flowerInteractionState === "expanding"
          ? "Three more Stargazer lilies bloom into a bouquet."
          : flowerInteractionState === "collapsing"
            ? "The bouquet gently returns to a single Stargazer lily."
            : state === "title-reveal" && flowerInteractionState === "bouquet"
              ? `${OPENING_TITLE.title}. ${OPENING_TITLE.subtitle}`
              : flowerInteractionState === "single"
                ? "A single pink Stargazer lily rests in darkness. Activate to bloom a bouquet of four."
                : "A bouquet of four pink Stargazer lilies. Activate to return to a single flower.";

  return (
    <main
      className="relative min-h-story w-full overflow-hidden bg-[#050505]"
      aria-label="Strangers Until October"
    >
      {/* Opening typewriter statements & crimson name retention */}
      {isTextPhase && (
        <section
          className="relative flex min-h-story w-full items-center justify-center story-safe-area"
          aria-label="Opening prologue"
          aria-live="polite"
        >
          <div className="w-full max-w-[30ch] sm:max-w-[34ch] mx-auto">
            {activeBeat &&
              !(state === "name-retention" && beatPhase === "dark") && (
                <TypewriterText
                  key={`${runKey}-${activeBeat.id}`}
                  text={activeBeat.text}
                  revealedCount={revealedCount}
                  visible={isBeatVisible}
                  fadeInMs={activeBeat.fadeInMs ?? 280}
                  fadeMs={
                    state === "name-retention"
                      ? ANIMATION_TIMING.nameFinalFadeMs
                      : (activeBeat.fadeOutMs ??
                        ANIMATION_TIMING.cinematicFadeOutMs)
                  }
                  isTyping={beatPhase === "typing"}
                  reducedMotion={reducedMotion}
                  highlight={activeBeat.highlight}
                  dissolveSurrounding={state === "name-retention"}
                  dissolveMs={ANIMATION_TIMING.nameRetentionDissolveMs}
                />
              )}
          </div>

          {/* Discreet Skip control matching Replay styling during Stage 1 text sequence */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleSkipOpening}
              disabled={state === "opening"}
              tabIndex={state !== "opening" ? 0 : -1}
              className={`${MICRO_ACTION_BUTTON_CLASS} ${
                state !== "opening"
                  ? "opacity-100"
                  : "opacity-0 pointer-events-none"
              }`}
              aria-label="Skip opening text sequence"
            >
              Skip
            </button>
          </div>
        </section>
      )}

      {/* Lazy-loaded WebGL Stargazer awakening, reversible bouquet, and closing title */}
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
              targetMode={flowerTargetMode}
              awaitingAwakening={awaitingAwakening}
              pointerInputRef={pointerInputRef}
              onInitialReady={handleFlowerInitialReady}
              onAwakeningTriggered={handleAwakeningTriggered}
              onChargingChange={handleChargingChange}
              onInteractionStateChange={handleInteractionStateChange}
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
              background: isBouquetGlow
                ? "radial-gradient(circle at 50% 44%, rgba(232, 130, 162, 0.16) 0%, rgba(168, 36, 82, 0.08) 32%, rgba(92, 14, 42, 0.03) 54%, rgba(5, 5, 5, 0) 74%)"
                : "radial-gradient(circle at 50% 50%, rgba(232, 130, 162, 0.15) 0%, rgba(168, 36, 82, 0.07) 28%, rgba(92, 14, 42, 0.03) 48%, rgba(5, 5, 5, 0) 68%)",
            }}
          />

          {/* Full-screen awakening touch-and-hold & post-awakening bouquet toggle surface */}
          {flowerReady && (
            <button
              type="button"
              disabled={!canInteractWithFlower}
              onPointerDown={handleSurfacePointerDown}
              onPointerMove={handleSurfacePointerMove}
              onPointerUp={handleSurfacePointerRelease}
              onPointerCancel={handleSurfacePointerRelease}
              onLostPointerCapture={handleSurfacePointerRelease}
              onClick={handleSurfaceClick}
              onKeyDown={handleSurfaceKeyDown}
              className={`absolute inset-0 z-10 h-full w-full bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e88ca5]/55 ${
                awaitingAwakening ? "touch-none" : "touch-manipulation"
              } ${
                canInteractWithFlower
                  ? "cursor-pointer pointer-events-auto"
                  : "cursor-default pointer-events-none"
              }`}
              aria-label={
                awaitingAwakening
                  ? "Touch and hold anywhere to awaken the Stargazer lily, or press Enter"
                  : flowerInteractionState === "bouquet"
                    ? "Touch the bouquet to return to a single Stargazer lily"
                    : "Touch the Stargazer lily to bloom a bouquet of four"
              }
            />
          )}

          {/* Single romantic invitation line near the solitary flower */}
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-7 pb-[max(3.25rem,calc(env(safe-area-inset-bottom)+2.5rem))] text-center"
            style={{
              opacity: isInvitationLineVisible ? 1 : 0,
              transform:
                reducedMotion || isInvitationLineVisible
                  ? "translateY(0)"
                  : "translateY(6px)",
              transition: reducedMotion
                ? "opacity 400ms cubic-bezier(0.22, 1, 0.36, 1)"
                : "opacity 1100ms cubic-bezier(0.22, 1, 0.36, 1), transform 1100ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            aria-hidden={!isInvitationLineVisible}
          >
            <p className="story-subtitle-typography text-[#F5EDE4]/75 max-w-[30ch] sm:max-w-[36ch] m-0">
              {OPENING_INVITATION_LINE}
            </p>
          </div>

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
              className={`${MICRO_ACTION_BUTTON_CLASS} ${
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
