import gsap from "gsap";
import { ANIMATION_TIMING } from "../../config/animation";

export interface CosmicTimelineRefs {
  reveal: { current: number };
  breath: { current: number };
  threadAwakening: { current: number };
  convergeProgress: { current: number };
  bloom: { current: number };
  collapse: { current: number };
  pinpointFade: { current: number };
  galaxyOpacityMul: { current: number };
  orbOpacityMul: { current: number };
  orbSizeMul: { current: number };
}

/**
 * Coordinates GSAP timelines for the cosmic prelude:
 * - Phase 0..2: Gradual cosmic wake-up + heartbeat-like central breathing loop (waits indefinitely)
 * - Phase 4..7: Filament awakening -> graceful opposing spiral convergence -> star-birth bloom ->
 *   inward contraction into a single centered light point -> smooth fade to black.
 */
export class CosmicTimeline {
  private wakeTween: gsap.core.Tween | null = null;
  private breathTimeline: gsap.core.Timeline | null = null;
  private convergenceTimeline: gsap.core.Timeline | null = null;

  public startAmbient(refs: CosmicTimelineRefs, reducedMotion: boolean): void {
    this.stop();

    refs.reveal.current = 0;
    refs.breath.current = 0.22;
    refs.threadAwakening.current = 0;
    refs.convergeProgress.current = 0;
    refs.bloom.current = 0;
    refs.collapse.current = 0;
    refs.pinpointFade.current = 0;
    refs.galaxyOpacityMul.current = 0.08;
    refs.orbOpacityMul.current = 0.05;
    refs.orbSizeMul.current = 1;

    this.wakeTween = gsap.to(
      [refs.reveal, refs.galaxyOpacityMul, refs.orbOpacityMul],
      {
        current: 1,
        duration: reducedMotion ? 0.65 : ANIMATION_TIMING.cosmicWakeMs / 1000,
        ease: "power2.out",
      }
    );

    if (reducedMotion) return;

    const cycleSec = ANIMATION_TIMING.cosmicBreathCycleMs / 1000;
    const tl = gsap.timeline({ repeat: -1 });
    this.breathTimeline = tl;

    tl.to(refs.breath, {
      current: 1.0,
      duration: cycleSec * 0.36,
      ease: "sine.inOut",
    })
      .to(refs.breath, {
        current: 1.0,
        duration: cycleSec * 0.14,
      })
      .to(refs.breath, {
        current: 0.18,
        duration: cycleSec * 0.5,
        ease: "sine.inOut",
      });
  }

  public playConvergence(
    refs: CosmicTimelineRefs,
    reducedMotion: boolean,
    callbacks: {
      onBloomPeak?: () => void;
      onComplete: () => void;
    }
  ): void {
    this.wakeTween?.kill();
    this.wakeTween = null;
    this.breathTimeline?.kill();
    this.breathTimeline = null;
    this.convergenceTimeline?.kill();

    refs.reveal.current = 1;
    refs.galaxyOpacityMul.current = 1;
    refs.orbOpacityMul.current = 1;

    const tl = gsap.timeline({
      onComplete: () => {
        callbacks.onComplete();
      },
    });
    this.convergenceTimeline = tl;

    if (reducedMotion) {
      tl.to(refs.threadAwakening, {
        current: 1,
        duration: 0.35,
        ease: "power2.out",
      })
        .to(
          refs.convergeProgress,
          {
            current: 1,
            duration: 0.85,
            ease: "power2.inOut",
          },
          0.1
        )
        .to(
          refs.bloom,
          {
            current: 0.72,
            duration: 0.45,
            ease: "sine.out",
            onStart: () => callbacks.onBloomPeak?.(),
          },
          "-=0.15"
        )
        .to(refs.collapse, {
          current: 1,
          duration: 0.65,
          ease: "power2.inOut",
        })
        .to(
          [refs.galaxyOpacityMul, refs.orbOpacityMul],
          {
            current: 0,
            duration: 0.55,
            ease: "power2.inOut",
          },
          "<"
        )
        .to(
          refs.bloom,
          {
            current: 0,
            duration: 0.45,
            ease: "sine.inOut",
          },
          "<"
        )
        .to(refs.pinpointFade, {
          current: 1,
          duration: 0.35,
          delay: 0.22,
          ease: "power2.inOut",
        });
      return;
    }

    const convergeSec = ANIMATION_TIMING.cosmicConvergenceMs / 1000;
    const bloomSec = ANIMATION_TIMING.cosmicBloomMs / 1000;
    const collapseSec = ANIMATION_TIMING.cosmicCollapseMs / 1000;
    const holdSec = ANIMATION_TIMING.cosmicPinpointHoldMs / 1000;
    const fadeSec = ANIMATION_TIMING.cosmicFinalBlackFadeMs / 1000;

    // 1. Immediate awakening of the invisible connecting filament & Orb pulse reaction
    tl.to(
      refs.threadAwakening,
      {
        current: 1,
        duration: 0.65,
        ease: "power2.out",
      },
      0
    )
      .to(
        refs.orbSizeMul,
        {
          current: 1.24,
          duration: 0.45,
          ease: "power2.out",
        },
        0
      )
      // 2. Two stars transform paths into opposing spiral convergence
      .to(
        refs.convergeProgress,
        {
          current: 1,
          duration: convergeSec,
          ease: "power2.inOut",
        },
        0.08
      )
      .to(
        refs.bloom,
        {
          current: 0.44,
          duration: convergeSec * 0.72,
          ease: "power2.in",
        },
        0.4
      )
      // 3. Peak stellar birth bloom when Star A and Star B fuse at center
      .call(() => callbacks.onBloomPeak?.())
      .to(refs.bloom, {
        current: 1.0,
        duration: bloomSec * 0.34,
        ease: "power2.out",
      })
      .to(
        refs.orbSizeMul,
        {
          current: 1.58,
          duration: bloomSec * 0.36,
          ease: "power2.out",
        },
        "<"
      )
      .to(refs.bloom, {
        current: 0.36,
        duration: bloomSec * 0.66,
        ease: "sine.inOut",
      })
      // 4. Galaxy dims, Orb contracts inward, particles return to one centered star point
      .to(refs.collapse, {
        current: 1,
        duration: collapseSec,
        ease: "power2.inOut",
      })
      .to(
        refs.galaxyOpacityMul,
        {
          current: 0,
          duration: collapseSec * 0.78,
          ease: "power2.inOut",
        },
        "<"
      )
      .to(
        refs.orbSizeMul,
        {
          current: 0.16,
          duration: collapseSec * 0.85,
          ease: "power2.inOut",
        },
        "<"
      )
      .to(
        refs.orbOpacityMul,
        {
          current: 0,
          duration: collapseSec * 0.88,
          ease: "power2.in",
        },
        "<0.12"
      )
      .to(
        refs.bloom,
        {
          current: 0,
          duration: collapseSec * 0.75,
          ease: "power2.inOut",
        },
        "<"
      )
      // 5. Hold single warm-white star pinpoint briefly, then fade cleanly to black
      .to(refs.pinpointFade, {
        current: 1,
        duration: fadeSec,
        delay: holdSec,
        ease: "power2.inOut",
      });
  }

  public stop(): void {
    this.wakeTween?.kill();
    this.wakeTween = null;
    this.breathTimeline?.kill();
    this.breathTimeline = null;
    this.convergenceTimeline?.kill();
    this.convergenceTimeline = null;
  }
}
