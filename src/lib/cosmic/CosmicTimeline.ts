import gsap from "gsap";
import { ANIMATION_TIMING } from "../../config/animation";

export interface CosmicTimelineRefs {
  reveal: { current: number };
  breath: { current: number };
  convergeProgress: { current: number };
  bloom: { current: number };
  collapse: { current: number };
  pinpointFade: { current: number };
}

/**
 * Coordinates GSAP timelines for the cosmic prelude:
 * - Phase 0..2: Gradual cosmic wake-up + heartbeat-like central breathing loop (waits indefinitely)
 * - Phase 5..7: Graceful convergence -> star-birth bloom -> collapse into centered point -> fade to black
 */
export class CosmicTimeline {
  private wakeTween: gsap.core.Tween | null = null;
  private breathTimeline: gsap.core.Timeline | null = null;
  private convergenceTimeline: gsap.core.Timeline | null = null;

  public startAmbient(refs: CosmicTimelineRefs, reducedMotion: boolean): void {
    this.stop();

    refs.reveal.current = 0;
    refs.breath.current = 0.22;
    refs.convergeProgress.current = 0;
    refs.bloom.current = 0;
    refs.collapse.current = 0;
    refs.pinpointFade.current = 0;

    // Phase 0: Gradual universe wake-up from near darkness
    this.wakeTween = gsap.to(refs.reveal, {
      current: 1,
      duration: reducedMotion ? 0.65 : ANIMATION_TIMING.cosmicWakeMs / 1000,
      ease: "power2.out",
    });

    if (reducedMotion) return;

    // Phase 2A: Heartbeat-like breathing cycle (swell -> brief hold -> soft release)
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

    const tl = gsap.timeline({
      onComplete: () => {
        callbacks.onComplete();
      },
    });
    this.convergenceTimeline = tl;

    if (reducedMotion) {
      tl.to(refs.convergeProgress, {
        current: 1,
        duration: 0.85,
        ease: "power2.inOut",
      })
        .to(
          refs.bloom,
          {
            current: 0.65,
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

    // Phase 5: Two distant stars accelerate, spiral gently, and merge at center
    tl.to(refs.convergeProgress, {
      current: 1,
      duration: convergeSec,
      ease: "power2.inOut",
    })
      .to(
        refs.bloom,
        {
          current: 0.42,
          duration: convergeSec * 0.72,
          ease: "power2.in",
        },
        0.35
      )
      // Phase 6: Restrained star-birth luminous pulse when they meet
      .call(() => callbacks.onBloomPeak?.())
      .to(refs.bloom, {
        current: 1.0,
        duration: bloomSec * 0.34,
        ease: "power2.out",
      })
      .to(refs.bloom, {
        current: 0.34,
        duration: bloomSec * 0.66,
        ease: "sine.inOut",
      })
      // Phase 7: Galaxy fades, scattered particles draw inward, leaving one centered light point
      .to(refs.collapse, {
        current: 1,
        duration: collapseSec,
        ease: "power2.inOut",
      })
      .to(
        refs.bloom,
        {
          current: 0,
          duration: collapseSec * 0.78,
          ease: "power2.inOut",
        },
        "<"
      )
      // Hold pinpoint briefly (~420ms) then smoothly dim into total darkness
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
