"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BouquetMessageOverlay } from "@/components/bouquet/BouquetMessageOverlay";
import type { AwakeningPointerInput } from "@/components/flower/StargazerScene";
import { AnniversaryLetterScene } from "@/components/letter/AnniversaryLetterScene";
import { ANIMATION_TIMING } from "@/config/animation";
import { OPENING_INVITATION_LINE, OPENING_SCRIPT } from "@/config/story";
import {
  getNextCharDelayMs,
  segmentGraphemes,
} from "@/lib/animation/typewriter";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import { TypingAudioEngine } from "@/lib/audio/typingAudioEngine";
import {
  readStoredSoundEnabled,
  useSoundPreference,
  writeStoredSoundEnabled,
} from "@/lib/audio/useSoundPreference";
import {
  useSingleTapActivation,
  type TapActivationMeta,
} from "@/lib/interaction/useSingleTapActivation";
import type {
  FlowerInteractionState,
  OpeningBeat,
  OpeningState,
  ScreenOrigin,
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
  "pointer-events-auto min-h-[44px] min-w-[44px] touch-manipulation px-4 py-2 font-sans text-[10px] tracking-[0.24em] uppercase text-[#f5ede4]/38 transition-opacity duration-700 [@media(hover:hover)]:hover:text-[#f5ede4]/80 active:text-[#f5ede4]/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full";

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
  const [bouquetMessageActive, setBouquetMessageActive] = useState(false);
  const [heartOrigin, setHeartOrigin] = useState<ScreenOrigin | null>(null);
  const soundEnabled = useSoundPreference();
  const letterBloomRef = useRef(0);
  const typingAudioRef = useRef<TypingAudioEngine | null>(null);
  const awakeningCommittedRef = useRef(false);
  const activeHoldPointerIdRef = useRef<number | null>(null);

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

  // Initialize shared audio engine with global default ON preference & deduplicated gesture unlock
  useEffect(() => {
    const engine = new TypingAudioEngine({
      initialEnabled: readStoredSoundEnabled(),
    });
    typingAudioRef.current = engine;
    engine.preload();

    let nextEventId = 1;

    const handleTrustedUnlock = (event: Event) => {
      if (!event.isTrusted) return;
      const target = event.target as Element | null;
      if (target && target.closest("[data-sound-toggle]")) {
        return;
      }
      if (!engine.isEnabled()) return;

      // Retry unlock on trusted pointerup/touchend only if context is still not running
      if (
        (event.type === "pointerup" || event.type === "touchend") &&
        engine.isAudioUnlocked()
      ) {
        return;
      }

      const ptrType =
        "pointerType" in event
          ? String((event as PointerEvent).pointerType)
          : event.type === "touchstart" || event.type === "touchend"
            ? "touch"
            : "keyboard";

      void engine.unlockSyncFromGesture({
        eventId: nextEventId++,
        eventType: event.type,
        pointerType: ptrType,
        isTrusted: event.isTrusted,
      });
    };

    const handleVisibility = () => {
      if (document.hidden) {
        engine.stopActiveVoices();
        if (!awakeningCommittedRef.current && pointerInputRef.current.isHolding) {
          pointerInputRef.current.isHolding = false;
          activeHoldPointerIdRef.current = null;
          engine.cancelAwakeningHold();
        }
      }
    };

    const supportsPointer =
      typeof window !== "undefined" && "PointerEvent" in window;

    if (supportsPointer) {
      document.addEventListener("pointerdown", handleTrustedUnlock, {
        capture: true,
        passive: true,
      });
      document.addEventListener("pointerup", handleTrustedUnlock, {
        capture: true,
        passive: true,
      });
    } else {
      document.addEventListener("touchstart", handleTrustedUnlock, {
        capture: true,
        passive: true,
      });
      document.addEventListener("touchend", handleTrustedUnlock, {
        capture: true,
        passive: true,
      });
    }

    document.addEventListener("keydown", handleTrustedUnlock, {
      capture: true,
      passive: true,
    });
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (supportsPointer) {
        document.removeEventListener("pointerdown", handleTrustedUnlock, {
          capture: true,
        });
        document.removeEventListener("pointerup", handleTrustedUnlock, {
          capture: true,
        });
      } else {
        document.removeEventListener("touchstart", handleTrustedUnlock, {
          capture: true,
        });
        document.removeEventListener("touchend", handleTrustedUnlock, {
          capture: true,
        });
      }
      document.removeEventListener("keydown", handleTrustedUnlock, {
        capture: true,
      });
      document.removeEventListener("visibilitychange", handleVisibility);
      engine.dispose();
      typingAudioRef.current = null;
    };
  }, []);

  const handleToggleSound = useCallback((meta?: TapActivationMeta) => {
    const nextEnabled = !readStoredSoundEnabled();
    writeStoredSoundEnabled(nextEnabled);
    void typingAudioRef.current?.setEnabledFromGesture(nextEnabled, meta);
  }, []);

  useEffect(() => {
    const engine = typingAudioRef.current;
    if (!engine || engine.isEnabled() === soundEnabled) return;
    void engine.setEnabledFromGesture(soundEnabled);
  }, [soundEnabled]);

  const handleCharacterTyped = useCallback(() => {
    typingAudioRef.current?.playKeyPress();
  }, []);

  const graphemes = useMemo(
    () => (activeBeat ? segmentGraphemes(activeBeat.text) : []),
    [activeBeat]
  );
  const totalGraphemes = graphemes.length;
  const charsPerSecond = Math.round(
    1000 / ANIMATION_TIMING.baseCharIntervalMs
  );

  // Sequential prologue typewriter, name retention, and bouquet settle transitions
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
        setBouquetMessageActive(true);
        setState("bouquet-message");
      }, settleMs);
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

  const handleHoldCommitted = useCallback(() => {
    awakeningCommittedRef.current = true;
    typingAudioRef.current?.commitAwakeningPlayback();
  }, []);

  const handleAwakeningTriggered = useCallback(() => {
    awakeningCommittedRef.current = true;
    activeHoldPointerIdRef.current = null;
    typingAudioRef.current?.commitAwakeningPlayback();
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

  // Touch-and-hold handlers during Awakening, and gentle toggle once bouquet has formed
  const handleSurfacePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!flowerReady || state === "heart-journey") return;

      if (awaitingAwakening) {
        // Ignore duplicate pointerdown if already holding or threshold has committed
        if (
          awakeningCommittedRef.current ||
          pointerInputRef.current.isHolding ||
          activeHoldPointerIdRef.current !== null
        ) {
          return;
        }
        activeHoldPointerIdRef.current = event.pointerId;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Ignore pointer capture failure on synthetic/non-capturable events
        }
        pointerInputRef.current.isHolding = true;
        pointerInputRef.current.clientX = event.clientX;
        pointerInputRef.current.clientY = event.clientY;
        setHasInteractedWithFlower(true);

        const audioEngine = typingAudioRef.current;
        if (audioEngine && audioEngine.isEnabled()) {
          audioEngine.beginAwakeningHoldFromGesture();
        }
        return;
      }

      pointerDownPos.current = { x: event.clientX, y: event.clientY };
      dragMovedRef.current = false;
    },
    [awaitingAwakening, flowerReady, state]
  );

  const handleSurfacePointerMove = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (awaitingAwakening) {
        if (
          pointerInputRef.current.isHolding &&
          (activeHoldPointerIdRef.current === null ||
            event.pointerId === activeHoldPointerIdRef.current)
        ) {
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

  const handleSurfacePointerRelease = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!awaitingAwakening) return;
      if (
        activeHoldPointerIdRef.current !== null &&
        event.pointerId !== activeHoldPointerIdRef.current
      ) {
        return;
      }
      if (
        activeHoldPointerIdRef.current === null &&
        !pointerInputRef.current.isHolding
      ) {
        return;
      }

      activeHoldPointerIdRef.current = null;
      pointerInputRef.current.isHolding = false;

      // Once hold threshold succeeded, pointer lift MUST NOT interrupt the 5s audio
      if (awakeningCommittedRef.current) {
        return;
      }

      typingAudioRef.current?.cancelAwakeningHold();
    },
    [awaitingAwakening]
  );

  const togglePostAwakeningFlower = useCallback(() => {
    if (!flowerReady || awaitingAwakening || state === "heart-journey") return;

    if (flowerInteractionState === "single") {
      setFlowerTargetMode("bouquet");
      setFlowerInteractionState("expanding");
      return;
    }

    if (flowerInteractionState === "bouquet") {
      setFlowerTargetMode("single");
      setFlowerInteractionState("collapsing");
    }
  }, [awaitingAwakening, flowerInteractionState, flowerReady, state]);

  const handleSurfaceClick = useCallback(() => {
    if (awaitingAwakening) {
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

      if (awaitingAwakening && !awakeningCommittedRef.current) {
        event.preventDefault();
        awakeningCommittedRef.current = true;
        setHasInteractedWithFlower(true);
        pointerInputRef.current.keyboardTriggerCount += 1;

        const audioEngine = typingAudioRef.current;
        if (audioEngine && audioEngine.isEnabled()) {
          audioEngine.beginAwakeningHoldFromGesture();
          audioEngine.commitAwakeningPlayback();
        }
      }
    },
    [awaitingAwakening, flowerReady]
  );

  const handleHeartReady = useCallback(() => {
    setState((current) =>
      current === "bouquet-message" ? "heart-ready" : current
    );
  }, []);

  const handleHeartActivated = useCallback((origin: ScreenOrigin) => {
    setHeartOrigin(origin);
    setState("heart-journey");
  }, []);

  const handleFireworkStart = useCallback(() => {
    setState("firework");
  }, []);

  const handleLetterEntered = useCallback(() => {
    setState("anniversary-letter");
  }, []);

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

    typingAudioRef.current?.stopActiveVoices();
    awakeningCommittedRef.current = false;
    activeHoldPointerIdRef.current = null;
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
    setBouquetMessageActive(false);
  }, [state]);

  const handleReplay = useCallback(() => {
    typingAudioRef.current?.resetForReplay();
    awakeningCommittedRef.current = false;
    activeHoldPointerIdRef.current = null;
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
    setBouquetMessageActive(false);
    setHeartOrigin(null);
    letterBloomRef.current = 0;
    setRevealedCount(0);
    setBeatPhase("dark");
    setRunKey((prev) => prev + 1);
    setState("opening");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, []);

  const soundTapHandlers = useSingleTapActivation(handleToggleSound);
  const skipTapHandlers = useSingleTapActivation(handleSkipOpening, {
    disabled: state === "opening",
  });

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

  const isLetterActive = state === "firework" || state === "anniversary-letter";
  const shouldMountFlower = !isTextPhase;
  const shouldMountInteractiveFlowerUI = !isTextPhase && !isLetterActive;
  const isDissolvingToLetter = state === "heart-journey";

  const canInteractWithFlower =
    flowerReady &&
    !isDissolvingToLetter &&
    (awaitingAwakening ||
      flowerInteractionState === "single" ||
      flowerInteractionState === "bouquet");
  const isBouquetGlow =
    flowerTargetMode === "bouquet" ||
    flowerInteractionState === "bouquet" ||
    flowerInteractionState === "expanding";
  const isInvitationLineVisible =
    awaitingAwakening && showInvitationLine && !hasInteractedWithFlower;

  const statusAnnouncement =
    !flowerReady
      ? ""
      : isDissolvingToLetter || isLetterActive
        ? "A spark rises into a firework and reveals the two-month anniversary letter."
        : awaitingAwakening
          ? isCharging
            ? "Gathering light toward the Stargazer lily."
            : OPENING_INVITATION_LINE
          : flowerInteractionState === "expanding"
            ? "Three more Stargazer lilies bloom into a bouquet."
            : flowerInteractionState === "collapsing"
              ? "The bouquet gently returns to a single Stargazer lily."
              : state === "heart-ready"
                ? "For my Nelicat. I wish I could place these in your hands myself. With love, Arnab. Activate the hand-drawn heart to continue."
                : "";

  return (
    <main
      className="relative min-h-story w-full overflow-x-hidden bg-[#08080C]"
      aria-label="Strangers Until October"
    >
      {/* Scene 1 — Opening typewriter statements & crimson name retention */}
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
                  onCharacterTyped={handleCharacterTyped}
                />
              )}
          </div>

          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-center justify-center gap-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {!reducedMotion && (
              <button
                type="button"
                data-sound-toggle="true"
                onPointerDown={soundTapHandlers.onPointerDown}
                onPointerUp={soundTapHandlers.onPointerUp}
                onPointerCancel={soundTapHandlers.onPointerCancel}
                onClick={soundTapHandlers.onClick}
                aria-pressed={soundEnabled}
                className={`${MICRO_ACTION_BUTTON_CLASS} opacity-100`}
                aria-label={
                  soundEnabled
                    ? "Mute sound effects"
                    : "Enable sound effects"
                }
              >
                {soundEnabled ? "Sound on" : "Sound off"}
              </button>
            )}

            <button
              type="button"
              onPointerDown={skipTapHandlers.onPointerDown}
              onPointerUp={skipTapHandlers.onPointerUp}
              onPointerCancel={skipTapHandlers.onPointerCancel}
              onClick={skipTapHandlers.onClick}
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

      {/* Persistent single WebGL Stargazer pipeline across flower, dissolve, and letter-background */}
      {shouldMountFlower && (
        <div
          key={`stargazer-stage-${runKey}`}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#08080C]"
        >
          <div
            className="absolute inset-0"
            style={{
              opacity: isDissolvingToLetter
                ? 0
                : isLetterActive
                  ? 1
                  : 1,
              transition: `opacity ${
                reducedMotion ? 450 : ANIMATION_TIMING.sparkLaunchMs
              }ms cubic-bezier(0.22, 1, 0.36, 1)`,
            }}
          >
            <StargazerScene
              active={shouldMountFlower}
              targetMode={flowerTargetMode}
              awaitingAwakening={awaitingAwakening}
              pointerInputRef={pointerInputRef}
              sceneMode={
                isLetterActive
                  ? "letter-background"
                  : isDissolvingToLetter
                    ? "dissolving"
                    : "interactive"
              }
              letterBloomRef={letterBloomRef}
              onInitialReady={handleFlowerInitialReady}
              onHoldCommitted={handleHoldCommitted}
              onAwakeningTriggered={handleAwakeningTriggered}
              onChargingChange={handleChargingChange}
              onInteractionStateChange={handleInteractionStateChange}
            />

            {/* Spotlight reserved strictly for interactive flower/bouquet phases (never behind letter) */}
            {!isLetterActive && !isDissolvingToLetter && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 mix-blend-screen"
                style={{
                  opacity: glowVisible ? 1 : 0,
                  transition: `opacity ${
                    reducedMotion ? 350 : ANIMATION_TIMING.glowFadeInMs
                  }ms cubic-bezier(0.22, 1, 0.36, 1)`,
                  background: isBouquetGlow
                    ? "radial-gradient(circle at 50% 38%, rgba(216, 138, 155, 0.14) 0%, rgba(168, 36, 82, 0.07) 32%, rgba(92, 14, 42, 0.03) 54%, rgba(8, 8, 12, 0) 74%)"
                    : "radial-gradient(circle at 50% 50%, rgba(216, 138, 155, 0.14) 0%, rgba(168, 36, 82, 0.07) 28%, rgba(92, 14, 42, 0.03) 48%, rgba(8, 8, 12, 0) 68%)",
                }}
              />
            )}

            {/* Subtle dark contrast veil over flower background during letter reading */}
            {isLetterActive && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(ellipse at 50% 48%, rgba(8, 8, 12, 0.56) 0%, rgba(8, 8, 12, 0.38) 65%, rgba(8, 8, 12, 0.24) 100%)",
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Scenes 2–6 — Awakening interaction surface, invitation, light-written message & heart */}
      {shouldMountInteractiveFlowerUI && (
        <section
          key={`flower-${runKey}`}
          className="relative h-story w-full overflow-hidden"
          aria-label="Midnight Stargazer garden"
        >
          <div className="sr-only" aria-live="polite">
            {statusAnnouncement}
          </div>

          {/* Awakening touch-and-hold & post-awakening flower interaction surface */}
          {flowerReady && !isDissolvingToLetter && (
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
              className={`absolute inset-0 z-10 h-full w-full bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D88A9B]/50 ${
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
                    ? "Stargazer bouquet; touch to return to a single flower"
                    : "Single Stargazer lily; touch to bloom the bouquet"
              }
            />
          )}

          {/* Scene 3 — Single romantic invitation line */}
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

          {/* Discreet mute/sound toggle during flower awakening before Scene 5 message/heart */}
          {flowerReady && !bouquetMessageActive && !isDissolvingToLetter && (
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                data-sound-toggle="true"
                onPointerDown={soundTapHandlers.onPointerDown}
                onPointerUp={soundTapHandlers.onPointerUp}
                onPointerCancel={soundTapHandlers.onPointerCancel}
                onClick={soundTapHandlers.onClick}
                aria-pressed={soundEnabled}
                className={`${MICRO_ACTION_BUTTON_CLASS} opacity-100`}
                aria-label={
                  soundEnabled ? "Mute sound effects" : "Enable sound effects"
                }
              >
                {soundEnabled ? "Sound on" : "Sound off"}
              </button>
            </div>
          )}

          {/* Scenes 5–6 — Light-written bouquet message & hand-drawn heart */}
          {bouquetMessageActive && (
            <BouquetMessageOverlay
              key={`msg-${runKey}`}
              active={bouquetMessageActive}
              dissolving={isDissolvingToLetter}
              reducedMotion={reducedMotion}
              onHeartReady={handleHeartReady}
              onHeartActivated={handleHeartActivated}
            />
          )}
        </section>
      )}

      {/* Scene 7 — Continuous spark launch, 8-ray firework & handwritten anniversary letter */}
      {heartOrigin && (
        <AnniversaryLetterScene
          key={`letter-${runKey}`}
          heartOrigin={heartOrigin}
          reducedMotion={reducedMotion}
          letterBloomRef={letterBloomRef}
          onFireworkStart={handleFireworkStart}
          onLetterEntered={handleLetterEntered}
          onReplay={handleReplay}
        />
      )}
    </main>
  );
}
