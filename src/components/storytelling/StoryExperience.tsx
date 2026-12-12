"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BouquetMessageOverlay } from "@/components/bouquet/BouquetMessageOverlay";
import type { AwakeningPointerInput } from "@/components/flower/StargazerScene";
import { AnniversaryLetterScene } from "@/components/letter/AnniversaryLetterScene";
import {
  CosmicPrelude,
  type PreludeGestureUnlockMeta,
} from "@/components/storytelling/CosmicPrelude";
import { ANIMATION_TIMING } from "@/config/animation";
import { OPENING_INVITATION_LINE, OPENING_SCRIPT } from "@/config/story";
import {
  getNextCharDelayMs,
  segmentGraphemes,
} from "@/lib/animation/typewriter";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import {
  markStargazerSceneVisible,
  preloadStargazerSceneModule,
  prewarmStargazerGeometryCpu,
} from "@/lib/flower/stargazerPrewarm";
import { TypingAudioEngine } from "@/lib/audio/typingAudioEngine";
import {
  readStoredSoundEnabled,
  useSoundPreference,
  writeStoredSoundEnabled,
} from "@/lib/audio/useSoundPreference";
import {
  MOCK_TOUCH_POINTER_IDS,
  useAutomaticMockTouches,
  type MockTouchEventRecord,
} from "@/lib/interaction/useAutomaticMockTouches";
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

const loadStargazerScene = () => import("@/components/flower/StargazerScene");

const StargazerScene = dynamic(
  () =>
    preloadStargazerSceneModule(loadStargazerScene).then(
      (mod) =>
        (
          mod as {
            StargazerScene: typeof import("@/components/flower/StargazerScene").StargazerScene;
          }
        ).StargazerScene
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
  const [state, setState] = useState<OpeningState>("cosmic-prelude");
  const [beatPhase, setBeatPhase] = useState<BeatPhase>("dark");
  const [revealedCount, setRevealedCount] = useState(0);
  const [runKey] = useState(0);
  const [letterRunKey, setLetterRunKey] = useState(0);

  const [glowVisible, setGlowVisible] = useState(false);
  const [prewarmFlowerStage, setPrewarmFlowerStage] = useState(false);
  const [flowerReady, setFlowerReady] = useState(false);
  const [awaitingAwakening, setAwaitingAwakening] = useState(true);
  const [showInvitationLine, setShowInvitationLine] = useState(false);
  const [hasInteractedWithFlower, setHasInteractedWithFlower] = useState(false);
  const [isCharging, setIsCharging] = useState(false);

  const flowerFirstFrameReadyRef = useRef(false);
  const awaitingPrewarmTransitionRef = useRef(false);
  const prewarmTimersRef = useRef<number[]>([]);

  const enterFlowerIntroIfReady = useCallback(() => {
    setPrewarmFlowerStage(true);
    if (flowerFirstFrameReadyRef.current) {
      awaitingPrewarmTransitionRef.current = false;
      markStargazerSceneVisible();
      setState("flower-intro");
    } else {
      awaitingPrewarmTransitionRef.current = true;
    }
  }, []);

  const handleFlowerFirstValidFrame = useCallback(() => {
    flowerFirstFrameReadyRef.current = true;
    if (awaitingPrewarmTransitionRef.current) {
      awaitingPrewarmTransitionRef.current = false;
      markStargazerSceneVisible();
      setState("flower-intro");
    }
  }, []);

  useEffect(() => {
    return () => {
      for (let i = 0; i < prewarmTimersRef.current.length; i++) {
        window.clearTimeout(prewarmTimersRef.current[i]);
      }
      prewarmTimersRef.current = [];
    };
  }, []);

  // Ensure prewarm runs cleanly if entering opening directly under reducedMotion or fast path
  useEffect(() => {
    if (state === "opening" && !prewarmFlowerStage) {
      void preloadStargazerSceneModule(loadStargazerScene).then(() => {
        prewarmStargazerGeometryCpu();
        setPrewarmFlowerStage(true);
      });
    }
  }, [state, prewarmFlowerStage]);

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
    engine.preloadSfxCues([
      "cosmic-activation",
      "cosmic-ambience",
      "cosmic-impact",
    ]);

    let nextEventId = 1;

    const handleTrustedUnlock = (event: Event) => {
      const pointerId =
        "pointerId" in event ? (event as PointerEvent).pointerId : undefined;
      const mockTouchStep: "1/2" | "2/2" | undefined =
        pointerId === MOCK_TOUCH_POINTER_IDS.first
          ? "1/2"
          : pointerId === MOCK_TOUCH_POINTER_IDS.second
            ? "2/2"
            : undefined;

      // Reject untrusted synthetic noise unless generated by our controlled mock-touch sequence
      if (!event.isTrusted && !mockTouchStep) return;

      const target = event.target as Element | null;
      if (target && target.closest("[data-sound-toggle]")) {
        return;
      }

      // CosmicPrelude handles `pointerdown` itself synchronously before visuals.
      // For follow-up activation phases (`pointerup`, `touchend`, `click`), allow retry
      // if mobile browser did not unlock AudioContext during `pointerdown`.
      if (
        event.isTrusted &&
        target &&
        target.closest("[data-cosmic-prelude]") &&
        (event.type === "pointerdown" ||
          event.type === "touchstart" ||
          engine.isAudioUnlocked())
      ) {
        return;
      }

      const ptrType =
        "pointerType" in event
          ? String((event as PointerEvent).pointerType)
          : event.type === "touchstart" || event.type === "touchend"
            ? "touch"
            : event.type === "click"
              ? "mouse"
              : "keyboard";

      const isPrimary =
        "isPrimary" in event ? Boolean((event as PointerEvent).isPrimary) : true;
      const clientX =
        "clientX" in event ? Math.round((event as PointerEvent).clientX) : undefined;
      const clientY =
        "clientY" in event ? Math.round((event as PointerEvent).clientY) : undefined;
      const targetElement = target ? target.tagName.toLowerCase() : "document";

      if (!engine.isEnabled()) {
        if (mockTouchStep && process.env.NODE_ENV === "development") {
          console.debug(`[AUTO MOCK TOUCH ${mockTouchStep}]`, {
            eventType: event.type,
            coordinates: { x: clientX, y: clientY },
            targetElement,
            isTrusted: event.isTrusted,
            internalHandlerReceived: true,
            resumeAttempted: false,
            contextState: engine.getContextState(),
            audiblePlaybackPermitted: false,
            reason: "muted-by-preference",
          });
        }
        return;
      }

      // Skip redundant follow-up unlock retries once AudioContext is confirmed running
      if (
        (event.type === "pointerup" ||
          event.type === "touchend" ||
          event.type === "click") &&
        engine.isAudioUnlocked()
      ) {
        return;
      }

      void engine.unlockSyncFromGesture({
        eventId: nextEventId++,
        eventType: event.type,
        pointerType: ptrType,
        isPrimary,
        isTrusted: event.isTrusted,
        mockTouchStep,
        clientX,
        clientY,
        targetElement,
        internalHandlerReceived: true,
      });
    };

    const handleVisibility = () => {
      engine.handleVisibilityChange(document.hidden);
      if (document.hidden) {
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

    document.addEventListener("click", handleTrustedUnlock, {
      capture: true,
      passive: true,
    });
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
      document.removeEventListener("click", handleTrustedUnlock, {
        capture: true,
      });
      document.removeEventListener("keydown", handleTrustedUnlock, {
        capture: true,
      });
      document.removeEventListener("visibilitychange", handleVisibility);
      engine.dispose();
      typingAudioRef.current = null;
    };
  }, []);

  const handleMockTouchDispatch = useCallback((record: MockTouchEventRecord) => {
    if (process.env.NODE_ENV === "development") {
      console.debug(`[AUTO MOCK TOUCH ${record.step}] dispatched`, {
        eventType: record.eventType,
        pointerId: record.pointerId,
        coordinates: { x: record.x, y: record.y },
        targetElement: record.targetDescription,
        isTrusted: record.isTrusted,
      });
    }
  }, []);

  useAutomaticMockTouches({
    ready: true,
    onDispatch: handleMockTouchDispatch,
  });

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
    typingAudioRef.current?.playKeyPress({ triggerSource: "typewriter" });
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
          enterFlowerIntroIfReady();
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
    enterFlowerIntroIfReady,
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
    // Preload Chapter 2/3 SFX cleanly after opening sequence finishes without delaying initial story
    typingAudioRef.current?.preloadSfxCues([
      "bouquet-reveal",
      "heart-launch",
      "heart-burst",
    ]);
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
      // Ignore synthetic mock-touch events so automatic testing never triggers the awakening surface
      if (
        event.pointerId === MOCK_TOUCH_POINTER_IDS.first ||
        event.pointerId === MOCK_TOUCH_POINTER_IDS.second
      ) {
        return;
      }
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
          audioEngine.beginAwakeningHoldFromGesture({
            eventType: event.type,
            pointerType: event.pointerType,
            triggerSource: event.pointerType === "touch" ? "touch" : "pointer",
            isTrusted: event.isTrusted,
          });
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
          audioEngine.beginAwakeningHoldFromGesture({
            eventType: event.type,
            pointerType: "keyboard",
            triggerSource: "keyboard",
            isTrusted: event.isTrusted,
          });
          audioEngine.commitAwakeningPlayback();
        }
      }
    },
    [awaitingAwakening, flowerReady]
  );

  const handleBouquetRevealStart = useCallback(() => {
    typingAudioRef.current?.playSfxCue("bouquet-reveal", {
      triggerSource: "lifecycle",
      dedupKey: `bouquet-reveal-${runKey}`,
    });
  }, [runKey]);

  const handleBouquetLinesWritten = useCallback(() => {
    typingAudioRef.current?.fadeOutSfxCue("bouquet-reveal", 0.68);
  }, []);

  const handleHeartReady = useCallback(() => {
    setState((current) =>
      current === "bouquet-message" ? "heart-ready" : current
    );
  }, []);

  const handleHeartActivated = useCallback(
    (origin: ScreenOrigin) => {
      const engine = typingAudioRef.current;
      if (engine) {
        engine.stopSfxCue("bouquet-reveal");
        void engine.unlockSyncFromGesture({
          eventType: "heart-activate",
          pointerType: "touch",
          triggerSource: "pointer",
          isTrusted: true,
        });
        engine.playSfxCue("heart-launch", {
          triggerSource: "pointer",
          isTrusted: true,
          dedupKey: `heart-launch-${runKey}`,
        });
      }
      setHeartOrigin(origin);
      setState("heart-journey");
    },
    [runKey]
  );

  const handleFireworkStart = useCallback(() => {
    typingAudioRef.current?.playSfxCue("heart-burst", {
      triggerSource: "lifecycle",
      dedupKey: `heart-burst-${runKey}`,
    });
    setState("firework");
  }, [runKey]);

  const handleLetterWritingStart = useCallback(() => {
    typingAudioRef.current?.playSfxCue("letter-reveal", {
      triggerSource: "lifecycle",
      dedupKey: `letter-reveal-${runKey}-${letterRunKey}`,
      progress: 0,
    });
  }, [runKey, letterRunKey]);

  const handleLetterWritingProgress = useCallback((progress: number) => {
    typingAudioRef.current?.setSfxCueProgress("letter-reveal", progress);
  }, []);

  const handleLetterWritingComplete = useCallback(() => {
    typingAudioRef.current?.setSfxCueProgress("letter-reveal", 1);
    typingAudioRef.current?.fadeOutSfxCue("letter-reveal", 0.65);
  }, []);

  const handleLetterEntered = useCallback(() => {
    setState("anniversary-letter");
  }, []);

  const handlePreludeTrustedUnlock = useCallback(
    (meta: PreludeGestureUnlockMeta) => {
      const engine = typingAudioRef.current;
      if (!engine || !engine.isEnabled()) return undefined;
      const unlockPromise = engine.unlockSyncFromGesture({
        triggerSource: meta.triggerSource,
        eventType: meta.eventType,
        pointerType: meta.pointerType,
        isPrimary: meta.isPrimary,
        isTrusted: meta.isTrusted,
        clientX: meta.clientX,
        clientY: meta.clientY,
        targetElement: meta.targetElement,
        internalHandlerReceived: true,
      });
      engine.preloadSfxCues([
        "cosmic-activation",
        "cosmic-ambience",
        "cosmic-impact",
      ]);
      return unlockPromise;
    },
    []
  );

  const isPreludeAudioUnlocked = useCallback(
    () => typingAudioRef.current?.isAudioUnlocked() ?? false,
    []
  );

  const handleCosmicSequenceStart = useCallback(() => {
    const engine = typingAudioRef.current;
    if (engine && engine.isEnabled()) {
      const dedupKey = `cosmic-run-${runKey}`;
      engine.playSfxCue("cosmic-activation", {
        triggerSource: "cosmic-prelude",
        isTrusted: true,
        dedupKey,
      });
      engine.playSfxCue("cosmic-ambience", {
        triggerSource: "cosmic-prelude",
        isTrusted: true,
        dedupKey,
      });
    }

    // Stagger Stargazer preload & GPU warm-up cleanly during calm Acts II-III (well before Act VI birth)
    const moduleTimer = window.setTimeout(
      () => {
        void preloadStargazerSceneModule(loadStargazerScene).then(() => {
          const geoTimer = window.setTimeout(
            () => {
              prewarmStargazerGeometryCpu();
              const mountTimer = window.setTimeout(
                () => setPrewarmFlowerStage(true),
                reducedMotion ? 80 : 650
              );
              prewarmTimersRef.current.push(mountTimer);
            },
            reducedMotion ? 60 : 320
          );
          prewarmTimersRef.current.push(geoTimer);
        });
      },
      reducedMotion ? 120 : 1900
    );
    prewarmTimersRef.current.push(moduleTimer);
  }, [runKey, reducedMotion]);

  const handleCosmicImpact = useCallback(() => {
    const engine = typingAudioRef.current;
    if (!engine || !engine.isEnabled()) return;
    engine.duckSfxCue("cosmic-ambience", 0.42, 0.16, 0.9, 0.8);
    engine.playSfxCue("cosmic-impact", {
      triggerSource: "lifecycle",
      dedupKey: `cosmic-run-${runKey}`,
    });
  }, [runKey]);

  const handleCosmicSilenceFade = useCallback(() => {
    typingAudioRef.current?.fadeOutSfxCue(
      "cosmic-ambience",
      reducedMotion ? 0.55 : 1.15
    );
  }, [reducedMotion]);

  const handleCosmicCleanup = useCallback(() => {
    const engine = typingAudioRef.current;
    if (!engine) return;
    engine.stopSfxCue("cosmic-activation");
    engine.stopSfxCue("cosmic-ambience");
    engine.stopSfxCue("cosmic-impact");
  }, []);

  const handlePreludeMidpointCheckpoint = useCallback(() => {
    typingAudioRef.current?.logLifecycleCheckpoint("cosmic-prelude:midpoint");
  }, []);

  const handleCosmicPreludeComplete = useCallback(() => {
    handleCosmicCleanup();
    typingAudioRef.current?.logLifecycleCheckpoint("cosmic-prelude:handoff");
    setState((current) =>
      current === "cosmic-prelude" ? "opening" : current
    );
  }, [handleCosmicCleanup]);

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
    enterFlowerIntroIfReady();
  }, [state, enterFlowerIntroIfReady]);

  const handleReplay = useCallback(() => {
    // Scope Replay strictly to the Anniversary Letter experience without restarting earlier scenes
    typingAudioRef.current?.resetForReplay();
    letterBloomRef.current = 0;
    setState("firework");
    setLetterRunKey((prev) => prev + 1);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, []);

  const soundTapHandlers = useSingleTapActivation(handleToggleSound);
  const skipTapHandlers = useSingleTapActivation(handleSkipOpening, {
    disabled: state === "opening",
  });

  const isPreludePhase = state === "cosmic-prelude";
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
  const isFlowerVisible = !isPreludePhase && !isTextPhase;
  const shouldMountFlower = prewarmFlowerStage || isFlowerVisible;
  const shouldMountInteractiveFlowerUI =
    isFlowerVisible && !isLetterActive;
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
      {/* Scene 0 — The First Convergence interactive cosmic prelude */}
      {isPreludePhase && (
        <CosmicPrelude
          reducedMotion={reducedMotion}
          onTrustedUnlock={handlePreludeTrustedUnlock}
          isAudioUnlocked={isPreludeAudioUnlocked}
          onCosmicSequenceStart={handleCosmicSequenceStart}
          onCosmicImpact={handleCosmicImpact}
          onCosmicSilenceFade={handleCosmicSilenceFade}
          onCosmicCleanup={handleCosmicCleanup}
          onMidpointCheckpoint={handlePreludeMidpointCheckpoint}
          onComplete={handleCosmicPreludeComplete}
        />
      )}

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

      {/* Persistent single WebGL Stargazer pipeline (prewarmed during Prelude, reused across flower -> dissolve -> letter) */}
      {shouldMountFlower && (
        <div
          key={`stargazer-stage-${runKey}`}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#08080C]"
        >
          <div
            className="absolute inset-0"
            style={{
              opacity: !isFlowerVisible
                ? 0
                : isDissolvingToLetter
                  ? 0
                  : 1,
              transition: isFlowerVisible
                ? `opacity ${
                    reducedMotion ? 450 : ANIMATION_TIMING.sparkLaunchMs
                  }ms cubic-bezier(0.22, 1, 0.36, 1)`
                : "none",
            }}
          >
            <StargazerScene
              active={isFlowerVisible}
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
              onFirstValidFrame={handleFlowerFirstValidFrame}
              onWebglUnavailable={handleFlowerFirstValidFrame}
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

          {/* Scenes 5–6 — Light-written bouquet message & hand-drawn heart */}
          {bouquetMessageActive && (
            <BouquetMessageOverlay
              key={`msg-${runKey}`}
              active={bouquetMessageActive}
              dissolving={isDissolvingToLetter}
              reducedMotion={reducedMotion}
              onRevealStart={handleBouquetRevealStart}
              onAllLinesWritten={handleBouquetLinesWritten}
              onHeartReady={handleHeartReady}
              onHeartActivated={handleHeartActivated}
            />
          )}
        </section>
      )}

      {/* Scene 7 — Continuous spark launch, 8-ray firework & handwritten anniversary letter */}
      {heartOrigin && (
        <AnniversaryLetterScene
          key={`letter-${runKey}-${letterRunKey}`}
          heartOrigin={heartOrigin}
          reducedMotion={reducedMotion}
          letterBloomRef={letterBloomRef}
          onFireworkStart={handleFireworkStart}
          onWritingStart={handleLetterWritingStart}
          onWritingProgress={handleLetterWritingProgress}
          onWritingComplete={handleLetterWritingComplete}
          onLetterEntered={handleLetterEntered}
          onReplay={handleReplay}
        />
      )}
    </main>
  );
}
