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
  // Seven-Act Ritual extensions (optional defaults supported for backward compatibility)
  ackProgress?: { current: number };
  starAProgress?: { current: number };
  starBProgress?: { current: number };
  weaveProgress?: { current: number };
  recognitionPulse?: { current: number };
  mergeProgress?: { current: number };
}

export interface CosmicConvergenceCallbacks {
  onAckWave?: () => void;
  onStarAJourneyStart?: () => void;
  onStarBAnswerStart?: () => void;
  onWeaveStart?: () => void;
  onMidpointCheckpoint?: () => void;
  onRecognitionPause?: () => void;
  onBloomPeak?: () => void;
  onSilenceStart?: () => void;
  onComplete: () => void;
}

/**
 * Coordinates the master GSAP choreography for The First Convergence (~18.00s post-touch):
 * - Ambient: Gentle wake-up + calm breathing orbital drift (waits indefinitely for first touch).
 * - Act I   (0.00 -> 1.80s): The Acknowledgement — universe responds, Orb illuminates, stars pause.
 * - Act II  (1.80 -> 5.00s): The First Journey — Star A sweeps independently along an upper arc.
 * - Act III (5.00 -> 8.20s): The Answer — Star B traces an asymmetrical answering arc below/left.
 * - Act IV  (8.20 -> 11.80s): The Weaving — trails illuminate, stars dance one tilted controlled orbit.
 * - Act V   (11.80 -> 14.00s): The Recognition — slow approach & hold; light surges down both trails.
 * - Act VI  (14.00 -> 16.20s): Something New Is Born — cores fuse into GPU stellar birth bloom.
 * - Act VII (16.20 -> 18.00s): Silence — inward drift, fade to single ivory point, hold, fade to black.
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
    if (refs.ackProgress) refs.ackProgress.current = 0;
    if (refs.starAProgress) refs.starAProgress.current = 0;
    if (refs.starBProgress) refs.starBProgress.current = 0;
    if (refs.weaveProgress) refs.weaveProgress.current = 0;
    if (refs.recognitionPulse) refs.recognitionPulse.current = 0;
    if (refs.mergeProgress) refs.mergeProgress.current = 0;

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
    callbacks: CosmicConvergenceCallbacks
  ): void {
    this.wakeTween?.kill();
    this.wakeTween = null;
    this.breathTimeline?.kill();
    this.breathTimeline = null;
    this.convergenceTimeline?.kill();

    refs.reveal.current = 1;
    refs.galaxyOpacityMul.current = 1;
    refs.orbOpacityMul.current = 1;

    const ackRef = refs.ackProgress ?? { current: 0 };
    const starARef = refs.starAProgress ?? { current: 0 };
    const starBRef = refs.starBProgress ?? { current: 0 };
    const weaveRef = refs.weaveProgress ?? { current: 0 };
    const recogRef = refs.recognitionPulse ?? { current: 0 };
    const mergeRef = refs.mergeProgress ?? { current: 0 };

    const tl = gsap.timeline({
      onComplete: () => {
        callbacks.onComplete();
      },
    });
    this.convergenceTimeline = tl;

    if (reducedMotion) {
      // Calm, accessible condensed sequence preserving all narrative checkpoints
      tl.to(ackRef, {
        current: 1,
        duration: 0.35,
        ease: "power2.out",
        onStart: () => callbacks.onAckWave?.(),
      })
        .to(
          [starARef, starBRef],
          {
            current: 1,
            duration: 0.85,
            ease: "sine.inOut",
            onStart: () => {
              callbacks.onStarAJourneyStart?.();
              callbacks.onStarBAnswerStart?.();
            },
          },
          0.35
        )
        .to(
          [weaveRef, recogRef, refs.threadAwakening],
          {
            current: 1,
            duration: 0.55,
            ease: "sine.inOut",
            onStart: () => {
              callbacks.onMidpointCheckpoint?.();
              callbacks.onRecognitionPause?.();
            },
          },
          1.15
        )
        .to(
          [mergeRef, refs.convergeProgress],
          {
            current: 1,
            duration: 0.3,
            ease: "power2.inOut",
          },
          1.7
        )
        .to(
          refs.bloom,
          {
            current: 0.78,
            duration: 0.45,
            ease: "sine.out",
            onStart: () => callbacks.onBloomPeak?.(),
          },
          1.95
        )
        .to(
          refs.collapse,
          {
            current: 1,
            duration: 0.6,
            ease: "power2.inOut",
            onStart: () => callbacks.onSilenceStart?.(),
          },
          2.45
        )
        .to(
          [refs.galaxyOpacityMul, refs.orbOpacityMul],
          {
            current: 0,
            duration: 0.5,
            ease: "power2.inOut",
          },
          "<"
        )
        .to(
          refs.bloom,
          {
            current: 0,
            duration: 0.42,
            ease: "sine.inOut",
          },
          "<"
        )
        .to(refs.pinpointFade, {
          current: 1,
          duration: 0.3,
          delay: 0.2,
          ease: "power2.inOut",
        });
      return;
    }

    const act1 = ANIMATION_TIMING.cosmicAct1AckMs / 1000; // 1.80s
    const act2 = ANIMATION_TIMING.cosmicAct2JourneyMs / 1000; // 3.20s
    const act3 = ANIMATION_TIMING.cosmicAct3AnswerMs / 1000; // 3.20s
    const act4 = ANIMATION_TIMING.cosmicAct4WeavingMs / 1000; // 3.60s
    const act5 = ANIMATION_TIMING.cosmicAct5RecognitionMs / 1000; // 2.20s
    const act6 = ANIMATION_TIMING.cosmicAct6BirthMs / 1000; // 2.20s
    const act7 = ANIMATION_TIMING.cosmicAct7SilenceMs / 1000; // 1.80s
    const holdSec = ANIMATION_TIMING.cosmicPinpointHoldMs / 1000; // 0.34s
    const fadeSec = ANIMATION_TIMING.cosmicFinalBlackFadeMs / 1000; // 0.38s
    const collapseDur = Math.max(0.55, act7 - holdSec - fadeSec);

    const tAct2 = act1; // 1.80s
    const tAct3 = tAct2 + act2; // 5.00s
    const tAct4 = tAct3 + act3; // 8.20s
    const tAct5 = tAct4 + act4; // 11.80s
    const tAct6 = tAct5 + act5; // 14.00s
    const tBloomPeak = tAct6 + 0.48; // 14.48s
    const tAct7 = tAct6 + act6; // 16.20s
    const tMidpoint = (tAct2 + tAct7) * 0.5; // ~9.00s audio-unlock checkpoint

    // -------------------------------------------------------------------------
    // ACT I — THE ACKNOWLEDGEMENT (0.00s -> 1.80s)
    // Universe absorbs touch, Orb warms from within, stars pause softly in stillness.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onAckWave?.(), undefined, 0)
      .to(
        ackRef,
        {
          current: 1,
          duration: act1 * 0.88,
          ease: "power2.out",
        },
        0
      )
      .to(
        refs.orbOpacityMul,
        {
          current: 1.45,
          duration: act1 * 0.72,
          ease: "sine.inOut",
        },
        0.15
      )
      .to(
        refs.orbSizeMul,
        {
          current: 1.18,
          duration: act1 * 0.78,
          ease: "sine.inOut",
        },
        0.15
      )
      .to(
        refs.threadAwakening,
        {
          current: 0.24,
          duration: act1 * 0.75,
          ease: "sine.out",
        },
        0.25
      )
      // Subtle holding beat before Star A stirs
      .to(
        refs.breath,
        {
          current: 0.72,
          duration: act1,
          ease: "sine.inOut",
        },
        0
      );

    // -------------------------------------------------------------------------
    // ACT II — THE FIRST JOURNEY (1.55s -> 4.65s)
    // Star A moves independently along a graceful upper arc; Star B stays watchful.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onStarAJourneyStart?.(), undefined, tAct2)
      .to(
        starARef,
        {
          current: 0.52,
          duration: act2 * 0.48,
          ease: "power1.inOut",
        },
        tAct2
      )
      .to(
        starARef,
        {
          current: 1,
          duration: act2 * 0.52,
          ease: "sine.inOut",
        },
        tAct2 + act2 * 0.48
      )
      .to(
        refs.convergeProgress,
        {
          current: 0.22,
          duration: act2,
          ease: "sine.inOut",
        },
        tAct2
      );

    // -------------------------------------------------------------------------
    // ACT III — THE ANSWER (4.65s -> 7.75s)
    // Star B responds independently with a distinct asymmetrical arc from below.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onStarBAnswerStart?.(), undefined, tAct3)
      .to(
        starBRef,
        {
          current: 0.5,
          duration: act3 * 0.48,
          ease: "power1.inOut",
        },
        tAct3
      )
      .to(
        starBRef,
        {
          current: 1,
          duration: act3 * 0.52,
          ease: "sine.inOut",
        },
        tAct3 + act3 * 0.48
      )
      .to(
        refs.threadAwakening,
        {
          current: 0.58,
          duration: act3 * 0.75,
          ease: "sine.inOut",
        },
        tAct3 + 0.35
      )
      .to(
        refs.convergeProgress,
        {
          current: 0.48,
          duration: act3,
          ease: "sine.inOut",
        },
        tAct3
      );

    // -------------------------------------------------------------------------
    // ACT IV — THE WEAVING (8.20s -> 11.80s)
    // Both paths cross, trails glow from behind, two separated stars orbit gently once.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onWeaveStart?.(), undefined, tAct4)
      .call(() => callbacks.onMidpointCheckpoint?.(), undefined, tMidpoint)
      .to(
        weaveRef,
        {
          current: 0.88,
          duration: act4 * 0.78,
          ease: "power1.inOut",
        },
        tAct4
      )
      .to(
        weaveRef,
        {
          current: 1,
          duration: act4 * 0.22,
          ease: "power2.out",
        },
        tAct4 + act4 * 0.78
      )
      .to(
        refs.threadAwakening,
        {
          current: 0.88,
          duration: act4 * 0.8,
          ease: "sine.inOut",
        },
        tAct4
      )
      .to(
        refs.orbSizeMul,
        {
          current: 1.28,
          duration: act4 * 0.85,
          ease: "sine.inOut",
        },
        tAct4
      )
      .to(
        refs.convergeProgress,
        {
          current: 0.76,
          duration: act4,
          ease: "sine.inOut",
        },
        tAct4
      );

    // -------------------------------------------------------------------------
    // ACT V — THE RECOGNITION (10.85s -> 12.85s)
    // Still pause facing across center while luminous energy surges down BOTH paths.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onRecognitionPause?.(), undefined, tAct5)
      .to(
        refs.threadAwakening,
        {
          current: 1,
          duration: 0.45,
          ease: "power2.out",
        },
        tAct5
      )
      .to(
        recogRef,
        {
          current: 1,
          duration: act5 * 0.72,
          ease: "power2.inOut",
        },
        tAct5 + 0.14
      )
      // Held instant of recognition (both stars remain visible & calm)
      .to(
        refs.convergeProgress,
        {
          current: 0.88,
          duration: act5,
          ease: "sine.inOut",
        },
        tAct5
      );

    // -------------------------------------------------------------------------
    // ACT VI — SOMETHING NEW IS BORN (14.00s -> 16.20s)
    // Gentle inward draw + decisive concentrated flash + layered stellar birth bloom.
    // -------------------------------------------------------------------------
    tl.to(
      mergeRef,
      {
        current: 1,
        duration: 0.48,
        ease: "power2.in",
      },
      tAct6
    )
      .to(
        refs.convergeProgress,
        {
          current: 1,
          duration: 0.48,
          ease: "power2.in",
        },
        tAct6
      )
      .call(() => callbacks.onBloomPeak?.(), undefined, tBloomPeak)
      .to(
        refs.bloom,
        {
          current: 1.0,
          duration: 0.48,
          ease: "power2.out",
        },
        tBloomPeak
      )
      .to(
        refs.orbSizeMul,
        {
          current: 1.55,
          duration: 0.52,
          ease: "power2.out",
        },
        tBloomPeak
      )
      .to(
        refs.orbOpacityMul,
        {
          current: 1.65,
          duration: 0.45,
          ease: "power2.out",
        },
        tBloomPeak
      )
      .to(
        refs.bloom,
        {
          current: 0.44,
          duration: Math.max(0.4, act6 - 0.92),
          ease: "sine.inOut",
        },
        tBloomPeak + 0.48
      );

    // -------------------------------------------------------------------------
    // ACT VII — SILENCE (14.85s -> 16.20s)
    // Particles return, Galaxy/trails fade, single warm-ivory point rests briefly -> black.
    // -------------------------------------------------------------------------
    tl.call(() => callbacks.onSilenceStart?.(), undefined, tAct7)
      .to(
        refs.collapse,
        {
          current: 1,
          duration: collapseDur,
          ease: "power2.inOut",
        },
        tAct7
      )
      .to(
        refs.galaxyOpacityMul,
        {
          current: 0,
          duration: collapseDur * 0.85,
          ease: "power2.inOut",
        },
        tAct7
      )
      .to(
        refs.orbSizeMul,
        {
          current: 0.14,
          duration: collapseDur * 0.88,
          ease: "power2.inOut",
        },
        tAct7
      )
      .to(
        refs.orbOpacityMul,
        {
          current: 0,
          duration: collapseDur * 0.82,
          ease: "power2.in",
        },
        tAct7 + 0.08
      )
      .to(
        refs.bloom,
        {
          current: 0,
          duration: collapseDur * 0.8,
          ease: "power2.inOut",
        },
        tAct7
      )
      .to(
        refs.pinpointFade,
        {
          current: 1,
          duration: fadeSec,
          delay: holdSec,
          ease: "power2.inOut",
        },
        tAct7 + collapseDur
      );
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
