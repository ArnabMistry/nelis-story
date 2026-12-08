"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Galaxy, type GalaxyHandle } from "@/components/cosmic/Galaxy";
import { Orb, type OrbHandle } from "@/components/cosmic/Orb";
import { ConvergenceParticles } from "@/lib/cosmic/ConvergenceParticles";
import { CosmicTimeline } from "@/lib/cosmic/CosmicTimeline";
import { TouchRipple } from "@/lib/cosmic/TouchRipple";
import {
  isValidPreludeKeyboardActivation,
  isValidPreludePointerActivation,
} from "@/lib/cosmic/preludeInput";

export interface PreludeGestureUnlockMeta {
  triggerSource: "cosmic-prelude";
  eventType: string;
  pointerType: string;
  isTrusted: boolean;
  clientX: number;
  clientY: number;
  targetElement: string;
}

interface CosmicPreludeProps {
  reducedMotion: boolean;
  onTrustedUnlock?: (meta: PreludeGestureUnlockMeta) => void;
  onComplete: () => void;
}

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
  onComplete,
}: CosmicPreludeProps) {
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const galaxyRef = useRef<GalaxyHandle | null>(null);
  const orbRef = useRef<OrbHandle | null>(null);

  const [webglFallback, setWebglFallback] = useState(false);
  const webglFallbackRef = useRef(false);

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
  const activatedRef = useRef(false);
  const completedRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const handleContextUnavailable = useCallback(() => {
    webglFallbackRef.current = true;
    particlesRef.current?.setFallbackBackdrop(true);
    setWebglFallback(true);
  }, []);

  // Coordinated RAF + GSAP lifecycle (paused when hidden, disposed completely on completion)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    const width = typeof window !== "undefined" ? window.innerWidth : 390;
    const height = typeof window !== "undefined" ? window.innerHeight : 844;

    const particles = new ConvergenceParticles(width, height, reducedMotion);
    particles.setFallbackBackdrop(webglFallbackRef.current);
    particlesRef.current = particles;

    const ripple = new TouchRipple();
    rippleRef.current = ripple;

    const timeline = new CosmicTimeline();
    timelineRef.current = timeline;

    const resize = () => {
      if (!canvas || !ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles.resize(w, h);
    };
    resize();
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

    let disposed = false;
    let rafId = 0;
    let lastNow = performance.now();

    const frame = (now: number) => {
      if (disposed || document.hidden) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.12, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (canvas && ctx) {
        const viewW = window.innerWidth;
        const viewH = window.innerHeight;
        ctx.clearRect(0, 0, viewW, viewH);

        particles.stepAndRender(ctx, dt, {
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
        });

        const touchFade = Math.max(
          collapseRef.current,
          Math.min(1, Math.max(0, (starAProgressRef.current - 0.18) / 0.25))
        );
        ripple.stepAndRender(ctx, dt, touchFade);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    const ensureLoop = () => {
      if (!disposed && !rafId && !document.hidden) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(frame);
      }
    };

    const handleVisibility = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!document.hidden) {
        ensureLoop();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    ensureLoop();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", resize);
      timeline.stop();
      ripple.reset();
      particles.reset();
      particlesRef.current = null;
      rippleRef.current = null;
      timelineRef.current = null;
    };
  }, [reducedMotion]);

  const startConvergenceAt = useCallback(
    (clientX: number, clientY: number) => {
      if (activatedRef.current || completedRef.current) return;
      activatedRef.current = true;

      const viewW = Math.max(1, window.innerWidth);
      const viewH = Math.max(1, window.innerHeight);

      // 1. Act I exact touch-origin disturbance + universe reaction
      rippleRef.current?.trigger(clientX, clientY, viewW, viewH, reducedMotion);

      // 2. Coordinated Seven-Act GSAP Ritual (~16.2s full motion)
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
          onBloomPeak: () => {
            orbRef.current?.triggerPulse(0.75);
            galaxyRef.current?.triggerWarp(0.36);
            particlesRef.current?.triggerConvergenceBloom();
          },
          onComplete: () => {
            if (completedRef.current) return;
            completedRef.current = true;
            onCompleteRef.current();
          },
        }
      );
    },
    [reducedMotion]
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (activatedRef.current) return;
      if (!isValidPreludePointerActivation(event)) return;

      suppressClickUntilRef.current = performance.now() + 520;
      const clientX = Math.round(event.clientX);
      const clientY = Math.round(event.clientY);

      onTrustedUnlock?.({
        triggerSource: "cosmic-prelude",
        eventType: event.type,
        pointerType: event.pointerType || "touch",
        isTrusted: event.isTrusted,
        clientX,
        clientY,
        targetElement: "button[data-cosmic-prelude]",
      });

      startConvergenceAt(clientX, clientY);
    },
    [onTrustedUnlock, startConvergenceAt]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (activatedRef.current) return;
      if (!isValidPreludeKeyboardActivation(event)) return;

      event.preventDefault();
      suppressClickUntilRef.current = performance.now() + 520;
      const cx = Math.round(window.innerWidth * 0.5);
      const cy = Math.round(window.innerHeight * 0.5);

      onTrustedUnlock?.({
        triggerSource: "cosmic-prelude",
        eventType: event.type,
        pointerType: "keyboard",
        isTrusted: event.isTrusted,
        clientX: cx,
        clientY: cy,
        targetElement: "button[data-cosmic-prelude]",
      });

      startConvergenceAt(cx, cy);
    },
    [onTrustedUnlock, startConvergenceAt]
  );

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (activatedRef.current) return;
      if (!event.isTrusted) return;
      if (performance.now() <= suppressClickUntilRef.current) return;

      const cx =
        event.clientX > 0
          ? Math.round(event.clientX)
          : Math.round(window.innerWidth * 0.5);
      const cy =
        event.clientY > 0
          ? Math.round(event.clientY)
          : Math.round(window.innerHeight * 0.5);

      onTrustedUnlock?.({
        triggerSource: "cosmic-prelude",
        eventType: event.type,
        pointerType: event.detail === 0 ? "keyboard" : "mouse",
        isTrusted: event.isTrusted,
        clientX: cx,
        clientY: cy,
        targetElement: "button[data-cosmic-prelude]",
      });

      startConvergenceAt(cx, cy);
    },
    [onTrustedUnlock, startConvergenceAt]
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
            layers={4}
            starSize={0.58}
            flareIntensity={0.22}
            clickWarp={true}
            transparent={true}
            backgroundColor="#050505"
            opacity={0.78}
            disableAnimation={reducedMotion}
            controlRef={galaxyRef}
            opacityMulRef={galaxyOpacityMulRef}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 2 — Original Orb restrained central gravitational core */}
      {!webglFallback && (
        <div className="pointer-events-none absolute inset-0 z-10 mix-blend-screen">
          <Orb
            colors={COSMIC_STAR_COLORS}
            backgroundColor="#050505"
            size={0.045}
            glow={2.6}
            bleed={5.5}
            wobble={0.95}
            highlight={0.1}
            trail={0}
            speed={0.22}
            hoverIntensity={0}
            rotateOnHover={false}
            followCursor={false}
            clickPulse={false}
            intro={false}
            opacity={0.12}
            paused={reducedMotion}
            controlRef={orbRef}
            opacityMulRef={orbOpacityMulRef}
            sizeMulRef={orbSizeMulRef}
            breathRef={breathRef}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 3 — Protagonist stars, ghostly gravitational filament, touch energy ribbon & convergence */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 block h-full w-full"
      />

      {/* Invisible fullscreen interaction surface (zero visible buttons, text, or hints) */}
      <button
        type="button"
        data-cosmic-prelude="true"
        onPointerDown={handlePointerDown}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
        aria-label="Begin the story"
        className="absolute inset-0 z-30 h-full w-full cursor-pointer border-0 bg-transparent p-0 touch-manipulation focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#E8D3B4]/35"
      />
    </section>
  );
}
