"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { Galaxy, type GalaxyHandle } from "@/components/cosmic/Galaxy";
import { Orb, type OrbHandle } from "@/components/cosmic/Orb";
import { ConvergenceParticles } from "@/lib/cosmic/ConvergenceParticles";
import { CosmicTimeline } from "@/lib/cosmic/CosmicTimeline";
import { StellarBirthRenderer } from "@/lib/cosmic/StellarBirthRenderer";
import { TouchRipple } from "@/lib/cosmic/TouchRipple";
import {
  CosmicPerfMonitor,
  computeCosmicBudget,
  type CosmicRenderBudget,
  type CosmicPerfSnapshot,
} from "@/lib/cosmic/cosmicBudget";
import {
  isValidPreludeKeyboardActivation,
  isValidPreludePointerActivation,
} from "@/lib/cosmic/preludeInput";

export interface PreludeGestureUnlockMeta {
  triggerSource: "cosmic-prelude";
  eventType: string;
  pointerType: string;
  isTrusted: boolean;
  isPrimary?: boolean;
  clientX: number;
  clientY: number;
  targetElement: string;
}

interface CosmicPreludeProps {
  reducedMotion: boolean;
  onTrustedUnlock?: (meta: PreludeGestureUnlockMeta) => Promise<boolean> | void;
  isAudioUnlocked?: () => boolean;
  onCosmicSequenceStart?: () => void;
  onCosmicImpact?: () => void;
  onCosmicSilenceFade?: () => void;
  onCosmicCleanup?: () => void;
  onMidpointCheckpoint?: () => void;
  onComplete: () => void;
}

type CosmicPerfWindow = Window & {
  __COSMIC_PERF__?: CosmicPerfSnapshot;
};

const COSMIC_STAR_COLORS: string[] = ["#F5EDE4", "#E8D3B4", "#B21F3B"];

/**
 * Scene 0 — The First Convergence:
 * Preserves the original WebGL2 Galaxy (deep-space background) and Orb (restrained
 * gravitational core) while orchestrating two distant protagonist stars on sweeping
 * diagonal paths joined by an invisible curved gravitational thread that awakens on
 * the visitor's first genuine touch, spiraling both stars into a singular celestial
 * convergence before dissolving cleanly into the existing typewriter opening.
 */
export function CosmicPrelude({
  reducedMotion,
  onTrustedUnlock,
  isAudioUnlocked,
  onCosmicSequenceStart,
  onCosmicImpact,
  onCosmicSilenceFade,
  onCosmicCleanup,
  onMidpointCheckpoint,
  onComplete,
}: CosmicPreludeProps) {
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const birthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const galaxyRef = useRef<GalaxyHandle | null>(null);
  const orbRef = useRef<OrbHandle | null>(null);

  const [webglFallback, setWebglFallback] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const webglFallbackRef = useRef(false);
  const [budget, setBudget] = useState<CosmicRenderBudget>(() =>
    computeCosmicBudget(390, 844, 1, reducedMotion)
  );
  const budgetRef = useRef<CosmicRenderBudget>(budget);
  const perfMonitorRef = useRef<CosmicPerfMonitor>(new CosmicPerfMonitor());

  // Timeline refs mutated at 60Hz by GSAP without triggering React re-renders
  const revealRef = useRef(0);
  const breathRef = useRef(0.22);
  const threadAwakeningRef = useRef(0);
  const convergeProgressRef = useRef(0);
  const ackProgressRef = useRef(0);
  const starAProgressRef = useRef(0);
  const starBProgressRef = useRef(0);
  const weaveProgressRef = useRef(0);
  const recognitionPulseRef = useRef(0);
  const mergeProgressRef = useRef(0);
  const bloomRef = useRef(0);
  const collapseRef = useRef(0);
  const pinpointFadeRef = useRef(0);
  const galaxyOpacityMulRef = useRef(1);
  const orbOpacityMulRef = useRef(1);
  const orbSizeMulRef = useRef(1);

  const particlesRef = useRef<ConvergenceParticles | null>(null);
  const rippleRef = useRef<TouchRipple | null>(null);
  const timelineRef = useRef<CosmicTimeline | null>(null);
  const stellarBirthRef = useRef<StellarBirthRenderer | null>(null);
  const activatedRef = useRef(false);
  const completedRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const hintTimerRef = useRef<number | null>(null);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const onMidpointCheckpointRef = useRef(onMidpointCheckpoint);
  useEffect(() => {
    onMidpointCheckpointRef.current = onMidpointCheckpoint;
  }, [onMidpointCheckpoint]);

  const onCosmicSequenceStartRef = useRef(onCosmicSequenceStart);
  useEffect(() => {
    onCosmicSequenceStartRef.current = onCosmicSequenceStart;
  }, [onCosmicSequenceStart]);

  const onCosmicImpactRef = useRef(onCosmicImpact);
  useEffect(() => {
    onCosmicImpactRef.current = onCosmicImpact;
  }, [onCosmicImpact]);

  const onCosmicSilenceFadeRef = useRef(onCosmicSilenceFade);
  useEffect(() => {
    onCosmicSilenceFadeRef.current = onCosmicSilenceFade;
  }, [onCosmicSilenceFade]);

  const onCosmicCleanupRef = useRef(onCosmicCleanup);
  useEffect(() => {
    onCosmicCleanupRef.current = onCosmicCleanup;
  }, [onCosmicCleanup]);

  // Delayed subtle interaction hint: starts invisible, appears at ~1.5s only if untouched
  useEffect(() => {
    if (activatedRef.current || completedRef.current) return;
    hintTimerRef.current = window.setTimeout(() => {
      hintTimerRef.current = null;
      if (!activatedRef.current && !completedRef.current) {
        setHintVisible(true);
      }
    }, 1500);

    return () => {
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = null;
      }
    };
  }, []);

  const handleShaderCompiled = useCallback((durationMs: number) => {
    perfMonitorRef.current.addShaderCompileMs(durationMs);
  }, []);

  const handleContextUnavailable = useCallback(() => {
    webglFallbackRef.current = true;
    particlesRef.current?.setFallbackBackdrop(true);
    setWebglFallback(true);
  }, []);

  // Single unified GSAP ticker + WebGL2 StellarBirth lifecycle (paused cleanly when hidden)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    const birthCanvas = birthCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    const perfMonitor = perfMonitorRef.current;
    const width = typeof window !== "undefined" ? Math.max(1, window.innerWidth) : 390;
    const height = typeof window !== "undefined" ? Math.max(1, window.innerHeight) : 844;
    const rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

    const initialBudget = computeCosmicBudget(width, height, rawDpr, reducedMotion);
    budgetRef.current = initialBudget;
    let disposed = false;

    const syncBudgetState = (nextBudget: CosmicRenderBudget) => {
      if (disposed) return;
      setBudget((prev) =>
        prev.galaxyDpr === nextBudget.galaxyDpr &&
        prev.orbDpr === nextBudget.orbDpr &&
        prev.overlayDpr === nextBudget.overlayDpr &&
        prev.birthDpr === nextBudget.birthDpr &&
        prev.galaxyLayers === nextBudget.galaxyLayers &&
        prev.birthCanvasSizePx === nextBudget.birthCanvasSizePx
          ? prev
          : nextBudget
      );
    };
    queueMicrotask(() => syncBudgetState(initialBudget));

    const particles = new ConvergenceParticles(width, height, reducedMotion);
    particles.setFallbackBackdrop(webglFallbackRef.current);
    particlesRef.current = particles;

    const birthRenderer = new StellarBirthRenderer(
      birthCanvas,
      initialBudget.birthParticleCount,
      reducedMotion
    );
    stellarBirthRef.current = birthRenderer;
    if (birthRenderer.isAvailable()) {
      perfMonitor.addShaderCompileMs(birthRenderer.getCompileDurationMs());
    }

    const ripple = new TouchRipple();
    rippleRef.current = ripple;

    const timeline = new CosmicTimeline();
    timelineRef.current = timeline;

    const applyCanvasSizing = (syncState: boolean) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const nextRawDpr = window.devicePixelRatio || 1;
      const nextBudget = computeCosmicBudget(w, h, nextRawDpr, reducedMotion);
      budgetRef.current = nextBudget;
      if (syncState) {
        syncBudgetState(nextBudget);
      }

      if (canvas && ctx) {
        canvas.width = Math.round(w * nextBudget.overlayDpr);
        canvas.height = Math.round(h * nextBudget.overlayDpr);
        ctx.setTransform(nextBudget.overlayDpr, 0, 0, nextBudget.overlayDpr, 0, 0);
      }
      birthRenderer.resize(
        nextBudget.birthCanvasSizePx,
        nextBudget.birthCanvasSizePx,
        nextBudget.birthDpr
      );
      particles.resize(w, h);
    };
    applyCanvasSizing(false);
    const resize = () => applyCanvasSizing(true);
    window.addEventListener("resize", resize);

    timeline.startAmbient(
      {
        reveal: revealRef,
        breath: breathRef,
        threadAwakening: threadAwakeningRef,
        convergeProgress: convergeProgressRef,
        ackProgress: ackProgressRef,
        starAProgress: starAProgressRef,
        starBProgress: starBProgressRef,
        weaveProgress: weaveProgressRef,
        recognitionPulse: recognitionPulseRef,
        mergeProgress: mergeProgressRef,
        bloom: bloomRef,
        collapse: collapseRef,
        pinpointFade: pinpointFadeRef,
        galaxyOpacityMul: galaxyOpacityMulRef,
        orbOpacityMul: orbOpacityMulRef,
        orbSizeMul: orbSizeMulRef,
      },
      reducedMotion
    );

    let lastPerfPublishMs = 0;

    const tick = (_time: number, deltaTimeMs: number) => {
      if (disposed || document.hidden) return;

      const deltaMs = deltaTimeMs > 0 && deltaTimeMs < 250 ? deltaTimeMs : 16.67;
      perfMonitor.recordFrameMs(deltaMs);
      const dt = Math.min(0.08, Math.max(0.001, deltaMs / 1000));
      const birthAvailable = birthRenderer.isAvailable() && !webglFallbackRef.current;

      if (canvas && ctx) {
        const viewW = Math.max(1, window.innerWidth);
        const viewH = Math.max(1, window.innerHeight);
        ctx.clearRect(0, 0, viewW, viewH);

        particles.stepAndRender(
          ctx,
          dt,
          {
            reveal: revealRef.current,
            breath: breathRef.current,
            threadAwakening: threadAwakeningRef.current,
            convergeProgress: convergeProgressRef.current,
            ackProgress: ackProgressRef.current,
            starAProgress: starAProgressRef.current,
            starBProgress: starBProgressRef.current,
            weaveProgress: weaveProgressRef.current,
            recognitionPulse: recognitionPulseRef.current,
            mergeProgress: mergeProgressRef.current,
            bloomIntensity: bloomRef.current,
            collapseProgress: collapseRef.current,
            pinpointFade: pinpointFadeRef.current,
          },
          birthAvailable
        );

        const touchFade = Math.max(
          collapseRef.current,
          Math.min(1, Math.max(0, (starAProgressRef.current - 0.18) / 0.25))
        );
        ripple.stepAndRender(ctx, dt, touchFade);
      }

      if (birthAvailable) {
        birthRenderer.render(
          dt,
          mergeProgressRef.current,
          bloomRef.current,
          collapseRef.current,
          pinpointFadeRef.current
        );
      }

      const nowMs = performance.now();
      if (nowMs - lastPerfPublishMs >= 250 && typeof window !== "undefined") {
        lastPerfPublishMs = nowMs;
        const activeContexts = webglFallbackRef.current ? 0 : birthAvailable ? 3 : 2;
        (window as CosmicPerfWindow).__COSMIC_PERF__ = perfMonitor.getSnapshot(
          budgetRef.current,
          window.innerWidth,
          window.innerHeight,
          activeContexts
        );
      }
    };

    const handleVisibility = () => {
      if (!document.hidden && typeof window !== "undefined") {
        const viewW = Math.max(1, window.innerWidth);
        const viewH = Math.max(1, window.innerHeight);
        const activeContexts = webglFallbackRef.current
          ? 0
          : birthRenderer.isAvailable()
            ? 3
            : 2;
        (window as CosmicPerfWindow).__COSMIC_PERF__ = perfMonitor.getSnapshot(
          budgetRef.current,
          viewW,
          viewH,
          activeContexts
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    gsap.ticker.add(tick);

    return () => {
      disposed = true;
      gsap.ticker.remove(tick);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", resize);
      if (typeof window !== "undefined") {
        const activeContexts = webglFallbackRef.current
          ? 0
          : birthRenderer.isAvailable()
            ? 3
            : 2;
        (window as CosmicPerfWindow).__COSMIC_PERF__ = perfMonitor.getSnapshot(
          budgetRef.current,
          window.innerWidth,
          window.innerHeight,
          activeContexts
        );
      }
      timeline.stop();
      ripple.reset();
      particles.reset();
      birthRenderer.dispose();
      onCosmicCleanupRef.current?.();
      stellarBirthRef.current = null;
      particlesRef.current = null;
      rippleRef.current = null;
      timelineRef.current = null;
    };
  }, [reducedMotion]);

  const startConvergenceAt = useCallback(
    (clientX: number, clientY: number) => {
      if (activatedRef.current || completedRef.current) return;
      activatedRef.current = true;

      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = null;
      }
      setHintVisible(false);

      const viewW = Math.max(1, window.innerWidth);
      const viewH = Math.max(1, window.innerHeight);

      // 0. Synchronize initial activation chime & ambient space bed from user touch
      onCosmicSequenceStartRef.current?.();

      // 1. Act I exact touch-origin disturbance + universe reaction
      rippleRef.current?.trigger(clientX, clientY, viewW, viewH, reducedMotion);

      // 2. Coordinated Seven-Act GSAP Ritual (18.00s full motion)
      timelineRef.current?.playConvergence(
        {
          reveal: revealRef,
          breath: breathRef,
          threadAwakening: threadAwakeningRef,
          convergeProgress: convergeProgressRef,
          ackProgress: ackProgressRef,
          starAProgress: starAProgressRef,
          starBProgress: starBProgressRef,
          weaveProgress: weaveProgressRef,
          recognitionPulse: recognitionPulseRef,
          mergeProgress: mergeProgressRef,
          bloom: bloomRef,
          collapse: collapseRef,
          pinpointFade: pinpointFadeRef,
          galaxyOpacityMul: galaxyOpacityMulRef,
          orbOpacityMul: orbOpacityMulRef,
          orbSizeMul: orbSizeMulRef,
        },
        reducedMotion,
        {
          onAckWave: () => {
            orbRef.current?.triggerPulse(0.4);
            galaxyRef.current?.triggerWarp(0.26);
          },
          onWeaveStart: () => {
            galaxyRef.current?.triggerWarp(0.18);
          },
          onMidpointCheckpoint: () => {
            onMidpointCheckpointRef.current?.();
          },
          onBloomPeak: () => {
            onCosmicImpactRef.current?.();
            orbRef.current?.triggerPulse(0.75);
            galaxyRef.current?.triggerWarp(0.36);
            stellarBirthRef.current?.triggerSpinBirth();
            particlesRef.current?.triggerConvergenceBloom();
          },
          onSilenceStart: () => {
            onCosmicSilenceFadeRef.current?.();
          },
          onComplete: () => {
            if (completedRef.current) return;
            completedRef.current = true;
            onCosmicCleanupRef.current?.();
            onCompleteRef.current();
          },
        }
      );
    },
    [reducedMotion]
  );

  const attemptSyncAudioUnlock = useCallback(
    (
      eventType: string,
      pointerType: string,
      isTrusted: boolean,
      isPrimary: boolean,
      clientX: number,
      clientY: number
    ) => {
      if (!isTrusted || completedRef.current) return;
      if (activatedRef.current && isAudioUnlocked?.()) return;
      onTrustedUnlock?.({
        triggerSource: "cosmic-prelude",
        eventType,
        pointerType,
        isTrusted,
        isPrimary,
        clientX,
        clientY,
        targetElement: "button[data-cosmic-prelude]",
      });
    },
    [isAudioUnlocked, onTrustedUnlock]
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!isValidPreludePointerActivation(event)) return;

      const clientX = Math.round(event.clientX);
      const clientY = Math.round(event.clientY);

      // Invoke audio unlock synchronously BEFORE starting any GSAP timeline or visual work
      attemptSyncAudioUnlock(
        event.type,
        event.pointerType || "touch",
        event.isTrusted,
        event.isPrimary,
        clientX,
        clientY
      );

      if (activatedRef.current) return;
      suppressClickUntilRef.current = performance.now() + 520;
      startConvergenceAt(clientX, clientY);
    },
    [attemptSyncAudioUnlock, startConvergenceAt]
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!isValidPreludePointerActivation(event)) return;
      const clientX = Math.round(event.clientX);
      const clientY = Math.round(event.clientY);

      // Mobile Safari / Chrome tap-disambiguation often requires pointerup/touchend/click for audio unlock
      attemptSyncAudioUnlock(
        event.type,
        event.pointerType || "touch",
        event.isTrusted,
        event.isPrimary,
        clientX,
        clientY
      );

      if (!activatedRef.current) {
        suppressClickUntilRef.current = performance.now() + 520;
        startConvergenceAt(clientX, clientY);
      }
    },
    [attemptSyncAudioUnlock, startConvergenceAt]
  );

  const handleTouchEnd = useCallback(
    (event: React.TouchEvent<HTMLButtonElement>) => {
      if (!event.isTrusted) return;
      const touch = event.changedTouches?.[0];
      const clientX = touch
        ? Math.round(touch.clientX)
        : Math.round(window.innerWidth * 0.5);
      const clientY = touch
        ? Math.round(touch.clientY)
        : Math.round(window.innerHeight * 0.5);

      attemptSyncAudioUnlock(
        event.type,
        "touch",
        event.isTrusted,
        true,
        clientX,
        clientY
      );

      if (!activatedRef.current) {
        suppressClickUntilRef.current = performance.now() + 520;
        startConvergenceAt(clientX, clientY);
      }
    },
    [attemptSyncAudioUnlock, startConvergenceAt]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!isValidPreludeKeyboardActivation(event)) return;

      event.preventDefault();
      const cx = Math.round(window.innerWidth * 0.5);
      const cy = Math.round(window.innerHeight * 0.5);

      attemptSyncAudioUnlock(
        event.type,
        "keyboard",
        event.isTrusted,
        true,
        cx,
        cy
      );

      if (activatedRef.current) return;
      suppressClickUntilRef.current = performance.now() + 520;
      startConvergenceAt(cx, cy);
    },
    [attemptSyncAudioUnlock, startConvergenceAt]
  );

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!event.isTrusted) return;

      const cx =
        event.clientX > 0
          ? Math.round(event.clientX)
          : Math.round(window.innerWidth * 0.5);
      const cy =
        event.clientY > 0
          ? Math.round(event.clientY)
          : Math.round(window.innerHeight * 0.5);

      // Even if pointerdown started visuals, allow synthetic click phase of physical tap to finalize unlock if still suspended
      attemptSyncAudioUnlock(
        event.type,
        event.detail === 0 ? "keyboard" : "mouse",
        event.isTrusted,
        true,
        cx,
        cy
      );

      if (activatedRef.current) return;
      if (performance.now() <= suppressClickUntilRef.current) return;
      startConvergenceAt(cx, cy);
    },
    [attemptSyncAudioUnlock, startConvergenceAt]
  );

  return (
    <section
      data-cosmic-prelude="true"
      aria-label="Cosmic prelude"
      className="fixed inset-0 z-40 h-story w-full select-none overflow-hidden bg-[#050505] touch-manipulation"
    >
      {/* Layer 1 — Original Galaxy deep-space WebGL2 backdrop */}
      {!webglFallback && (
        <div className="pointer-events-none absolute inset-0 z-0">
          <Galaxy
            focal={[0.5, 0.5]}
            starSpeed={0.12}
            density={0.92}
            hueShift={0}
            speed={0.22}
            glowIntensity={0.14}
            saturation={0.28}
            mouseInteraction={false}
            twinkleIntensity={0.28}
            rotationSpeed={0.014}
            starColors={COSMIC_STAR_COLORS}
            layers={budget.galaxyLayers}
            dpr={budget.galaxyDpr}
            starSize={0.58}
            flareIntensity={0.22}
            clickWarp={true}
            listenWindowPointer={false}
            transparent={true}
            backgroundColor="#050505"
            opacity={0.78}
            disableAnimation={reducedMotion}
            controlRef={galaxyRef}
            opacityMulRef={galaxyOpacityMulRef}
            onShaderCompiled={handleShaderCompiled}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 2 — Bounded 220x220 Orb central gravitational core (~97% pixel reduction on mobile) */}
      {!webglFallback && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-[220px] w-[220px] lg:h-[256px] lg:w-[256px] -translate-x-1/2 -translate-y-1/2 mix-blend-screen"
        >
          <Orb
            colors={COSMIC_STAR_COLORS}
            backgroundColor="#050505"
            size={0.22}
            glow={2.6}
            bleed={4.2}
            wobble={0.95}
            highlight={0.1}
            trail={0}
            speed={0.22}
            hoverIntensity={0}
            rotateOnHover={false}
            followCursor={false}
            clickPulse={false}
            listenWindowPointer={false}
            intro={false}
            opacity={0.12}
            dpr={budget.orbDpr}
            paused={reducedMotion}
            controlRef={orbRef}
            opacityMulRef={orbOpacityMulRef}
            sizeMulRef={orbSizeMulRef}
            breathRef={breathRef}
            onShaderCompiled={handleShaderCompiled}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 3 — Protagonist stars, asymmetric LightTunnel trails, touch ribbon & diffraction needles */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 block h-full w-full"
      />

      {/* Layer 4 — Bounded GPU-driven WebGL2 Stellar Birth corona & 3D curl-swirl particle core (Acts VI-VII) */}
      {!webglFallback && (
        <canvas
          ref={birthCanvasRef}
          aria-hidden="true"
          style={{
            width: `${budget.birthCanvasSizePx}px`,
            height: `${budget.birthCanvasSizePx}px`,
          }}
          className="pointer-events-none absolute left-1/2 top-1/2 z-[25] block -translate-x-1/2 -translate-y-1/2 mix-blend-screen"
        />
      )}

      {/* Fullscreen interaction surface */}
      <button
        type="button"
        data-cosmic-prelude="true"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onTouchEnd={handleTouchEnd}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
        aria-label="Begin the story"
        className="absolute inset-0 z-30 h-full w-full cursor-pointer border-0 bg-transparent p-0 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#E8D3B4]/35"
      />

      {/* Delayed lower-viewport interaction hint (~1.5s after scene entry if still untouched) */}
      <div
        data-cosmic-hint="true"
        aria-hidden={!hintVisible}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[35] flex justify-center px-7 pb-[max(3.25rem,calc(env(safe-area-inset-bottom)+2.5rem))] text-center"
        style={{
          opacity: hintVisible ? 1 : 0,
          transform:
            reducedMotion || hintVisible
              ? "translateY(0)"
              : "translateY(6px)",
          transition: reducedMotion
            ? "opacity 350ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "opacity 1000ms cubic-bezier(0.22, 1, 0.36, 1), transform 1000ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <p className="story-subtitle-typography m-0 max-w-[32ch] text-[#F5EDE4]/70 sm:max-w-[38ch] lg:max-w-[44rem]">
          A little touch, and the stars will find each other.
        </p>
      </div>
    </section>
  );
}
