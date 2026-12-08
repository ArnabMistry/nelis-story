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

const COSMIC_STAR_COLORS: [string, string, string] = [
  "#F5EDE4",
  "#E8D3B4",
  "#B21F3B",
];

/**
 * Scene 0 — The First Convergence:
 * Two independent celestial stars orbit quietly around a softly breathing central
 * core until the visitor's first genuine touch/click/keypress triggers synchronous
 * audio unlock, an exact touch-origin light disturbance, opposing spiral convergence,
 * star-birth bloom, and a serene collapse to a single warm-white point before fading
 * seamlessly into the existing opening typewriter story.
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

  // Timeline progress refs mutated at 60Hz by GSAP (zero per-frame React re-renders)
  const revealRef = useRef(0);
  const breathRef = useRef(0.22);
  const convergeProgressRef = useRef(0);
  const bloomRef = useRef(0);
  const collapseRef = useRef(0);
  const pinpointFadeRef = useRef(0);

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

  // Main coordinated RAF & GSAP lifecycle (paused when hidden, fully disposed on completion)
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
        convergeProgress: convergeProgressRef,
        bloom: bloomRef,
        collapse: collapseRef,
        pinpointFade: pinpointFadeRef,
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

      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (canvas && ctx) {
        const viewW = window.innerWidth;
        const viewH = window.innerHeight;
        ctx.clearRect(0, 0, viewW, viewH);

        particles.stepAndRender(ctx, dt, {
          reveal: revealRef.current,
          breath: breathRef.current,
          convergeProgress: convergeProgressRef.current,
          bloomIntensity: bloomRef.current,
          collapseProgress: collapseRef.current,
          pinpointFade: pinpointFadeRef.current,
        });

        ripple.stepAndRender(ctx, dt, collapseRef.current);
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

      // 1. Touch-origin optical disturbance & immediate celestial core response
      rippleRef.current?.trigger(clientX, clientY, viewW, viewH, reducedMotion);
      orbRef.current?.triggerPulse();
      galaxyRef.current?.triggerWarp(clientX / viewW, clientY / viewH);

      // 2. GSAP convergence -> bloom -> collapse to centered pinpoint -> complete
      timelineRef.current?.playConvergence(
        {
          reveal: revealRef,
          breath: breathRef,
          convergeProgress: convergeProgressRef,
          bloom: bloomRef,
          collapse: collapseRef,
          pinpointFade: pinpointFadeRef,
        },
        reducedMotion,
        {
          onBloomPeak: () => {
            orbRef.current?.triggerPulse();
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

      // Unlock shared audio synchronously inside the genuine trusted user gesture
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
      {/* Layer 1 — Restrained WebGL2 deep-space starfield */}
      {!webglFallback && (
        <div className="pointer-events-none absolute inset-0 z-0">
          <Galaxy
            ref={galaxyRef}
            focal={[0.5, 0.5]}
            starSpeed={0.25}
            density={0.75}
            hueShift={0}
            speed={0.35}
            glowIntensity={0.18}
            saturation={0.25}
            mouseInteraction={false}
            twinkleIntensity={0.28}
            rotationSpeed={0.025}
            starColors={COSMIC_STAR_COLORS}
            layers={4}
            starSize={0.8}
            flareIntensity={0.55}
            clickWarp={true}
            transparent={true}
            backgroundColor="#050505"
            opacity={0.82}
            disableAnimation={reducedMotion}
            revealRef={revealRef}
            collapseRef={collapseRef}
            fadeOutRef={pinpointFadeRef}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 2 — Central breathing celestial Orb core (screen blend prevents darkening Galaxy underneath) */}
      {!webglFallback && (
        <div className="pointer-events-none absolute inset-0 z-10 mix-blend-screen">
          <Orb
            ref={orbRef}
            colors={COSMIC_STAR_COLORS}
            backgroundColor="#050505"
            size={0.48}
            glow={1.25}
            bleed={0.25}
            wobble={0.12}
            highlight={0.65}
            trail={0.18}
            speed={0.3}
            hoverIntensity={0}
            rotateOnHover={false}
            followCursor={false}
            clickPulse={true}
            intro={true}
            opacity={0.74}
            paused={reducedMotion}
            revealRef={revealRef}
            breathRef={breathRef}
            bloomRef={bloomRef}
            collapseRef={collapseRef}
            pinpointRef={pinpointFadeRef}
            onContextUnavailable={handleContextUnavailable}
          />
        </div>
      )}

      {/* Layer 3 — Two orbiting stars, trails, ambient gravitational rings, touch ripple & collapse */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 block h-full w-full"
      />

      {/* Fullscreen invisible interactive activation surface (no visible CTA or buttons) */}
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
