import test from "node:test";
import assert from "node:assert/strict";
import {
  TypingAudioEngine,
  type AudioDiagnosticEntry,
} from "../src/lib/audio/typingAudioEngine";
import { ConvergenceParticles } from "../src/lib/cosmic/ConvergenceParticles";
import { CosmicTimeline } from "../src/lib/cosmic/CosmicTimeline";
import {
  isValidPreludeKeyboardActivation,
  isValidPreludePointerActivation,
} from "../src/lib/cosmic/preludeInput";
import { TouchRipple } from "../src/lib/cosmic/TouchRipple";
import { ANIMATION_TIMING } from "../src/config/animation";
import { StellarBirthRenderer } from "../src/lib/cosmic/StellarBirthRenderer";
import {
  CosmicPerfMonitor,
  computeCosmicBudget,
} from "../src/lib/cosmic/cosmicBudget";
import { MOCK_TOUCH_POINTER_IDS } from "../src/lib/interaction/useAutomaticMockTouches";

function createCanvasCtxRecorder() {
  const arcs: Array<{ x: number; y: number; r: number }> = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    clearRect() {},
    arc(x: number, y: number, r: number) {
      arcs.push({ x, y, r });
    },
    createRadialGradient() {
      return {
        addColorStop() {},
      };
    },
    createLinearGradient() {
      return {
        addColorStop() {},
      };
    },
  } as unknown as CanvasRenderingContext2D;

  return { ctx, arcs };
}

test("prelude activation strictly allows primary trusted gestures and rejects mock touches & secondary inputs", () => {
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: true,
      isPrimary: true,
      pointerType: "touch",
      button: 0,
      pointerId: 1,
    }),
    true
  );
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: true,
      isPrimary: true,
      pointerType: "mouse",
      button: 0,
      pointerId: 1,
    }),
    true
  );

  // Reject automatic diagnostic mock touches & untrusted synthetic events
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: false,
      isPrimary: true,
      pointerType: "touch",
      pointerId: MOCK_TOUCH_POINTER_IDS.first,
    }),
    false
  );
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: true,
      isPrimary: true,
      pointerType: "touch",
      pointerId: MOCK_TOUCH_POINTER_IDS.second,
    }),
    false
  );

  // Reject right-clicks and secondary multi-touch pointers
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: true,
      isPrimary: true,
      pointerType: "mouse",
      button: 2,
      pointerId: 1,
    }),
    false
  );
  assert.equal(
    isValidPreludePointerActivation({
      isTrusted: true,
      isPrimary: false,
      pointerType: "touch",
      pointerId: 2,
    }),
    false
  );

  // Keyboard accessibility
  assert.equal(isValidPreludeKeyboardActivation({ isTrusted: true, key: "Enter" }), true);
  assert.equal(isValidPreludeKeyboardActivation({ isTrusted: true, key: " " }), true);
  assert.equal(isValidPreludeKeyboardActivation({ isTrusted: true, key: "Escape" }), false);
  assert.equal(isValidPreludeKeyboardActivation({ isTrusted: false, key: "Enter" }), false);
});

test("cosmic-prelude trusted gesture unlocks shared audio engine synchronously with cosmic-prelude metadata", async () => {
  const diag: AudioDiagnosticEntry[] = [];
  let resumeCount = 0;

  const mockCtx = {
    state: "suspended" as "suspended" | "running",
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    addEventListener() {},
    removeEventListener() {},
    async resume() {
      resumeCount++;
      mockCtx.state = "running";
    },
    async close() {},
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime(v: number) {
            this.value = v;
          },
          linearRampToValueAtTime(v: number) {
            this.value = v;
          },
          exponentialRampToValueAtTime(v: number) {
            this.value = v;
          },
          setTargetAtTime(v: number) {
            this.value = v;
          },
          cancelScheduledValues() {},
        },
        connect() {},
        disconnect() {},
      };
    },
    createBuffer(_c: number, length: number, sampleRate: number) {
      return {
        sampleRate,
        length,
        duration: length / sampleRate,
        getChannelData: () => new Float32Array(length),
      };
    },
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        onended: null,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    },
    async decodeAudioData() {
      return {
        sampleRate: 44100,
        length: 8820,
        duration: 0.2,
        getChannelData: () => new Float32Array(8820),
      };
    },
  };

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => mockCtx,
    fetchImpl: async () => ({
      ok: true,
      async arrayBuffer() {
        return new ArrayBuffer(256);
      },
    }),
  });

  const ok = await engine.unlockSyncFromGesture({
    triggerSource: "cosmic-prelude",
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
    clientX: 112,
    clientY: 640,
    targetElement: "button[data-cosmic-prelude]",
  });

  assert.equal(ok, true);
  assert.equal(resumeCount, 1);
  assert.equal(engine.isAudioUnlocked(), true);
  assert.ok(
    diag.some(
      (d) =>
        d.triggerSource === "cosmic-prelude" &&
        d.isTrusted &&
        d.outcome === "accepted"
    )
  );

  engine.dispose();
});

test("TouchRipple renders centered on exact touch coordinates rather than viewport center", () => {
  const ripple = new TouchRipple();
  const { ctx, arcs } = createCanvasCtxRecorder();

  ripple.trigger(74, 592, 390, 844, false);
  const alive = ripple.stepAndRender(ctx, 0.08, 0);

  assert.equal(alive, true);
  assert.ok(arcs.length > 0);
  // First arcs (flash + champagne ring) must be anchored exactly at (74, 592)
  assert.equal(arcs[0].x, 74);
  assert.equal(arcs[0].y, 592);
});

test("ConvergenceParticles stays non-convergent during idle, steps all seven acts continuously, and collapses cleanly", () => {
  const particles = new ConvergenceParticles(390, 844, false);
  particles.setFallbackBackdrop(true);
  const { ctx, arcs } = createCanvasCtxRecorder();

  // Step idle motion -> stars orbit independently on diagonal, never converge automatically
  for (let i = 0; i < 40; i++) {
    particles.stepAndRender(ctx, 0.2, {
      reveal: 1,
      breath: 0.5,
      threadAwakening: 0,
      convergeProgress: 0,
      ackProgress: 0,
      starAProgress: 0,
      starBProgress: 0,
      weaveProgress: 0,
      recognitionPulse: 0,
      mergeProgress: 0,
      bloomIntensity: 0,
      collapseProgress: 0,
      pinpointFade: 0,
    });
  }
  assert.ok(arcs.length > 0);

  // Step through Acts I -> V cleanly before merger
  particles.stepAndRender(ctx, 0.1, {
    reveal: 1,
    breath: 0.7,
    threadAwakening: 0.3,
    convergeProgress: 0.25,
    ackProgress: 1,
    starAProgress: 1,
    starBProgress: 0.5,
    weaveProgress: 0,
    recognitionPulse: 0,
    mergeProgress: 0,
    bloomIntensity: 0,
    collapseProgress: 0,
    pinpointFade: 0,
  });

  particles.stepAndRender(ctx, 0.1, {
    reveal: 1,
    breath: 0.85,
    threadAwakening: 1,
    convergeProgress: 0.85,
    ackProgress: 1,
    starAProgress: 1,
    starBProgress: 1,
    weaveProgress: 1,
    recognitionPulse: 0.85,
    mergeProgress: 0,
    bloomIntensity: 0,
    collapseProgress: 0,
    pinpointFade: 0,
  });

  // Trigger Act VI bloom + Act VII collapse into centered pinpoint (195, 422)
  particles.triggerConvergenceBloom();
  particles.stepAndRender(ctx, 0.1, {
    reveal: 1,
    breath: 1,
    threadAwakening: 1,
    convergeProgress: 1,
    ackProgress: 1,
    starAProgress: 1,
    starBProgress: 1,
    weaveProgress: 1,
    recognitionPulse: 1,
    mergeProgress: 1,
    bloomIntensity: 0.85,
    collapseProgress: 0.9,
    pinpointFade: 0.1,
  });

  const lastArc = arcs[arcs.length - 1];
  assert.equal(lastArc.x, 195);
  assert.equal(lastArc.y, 422);
});

test("CosmicTimeline keeps convergeProgress at 0 during idle until playConvergence orchestrates all 7 acts to onComplete", async () => {
  const timeline = new CosmicTimeline();
  const refs = {
    reveal: { current: 0 },
    breath: { current: 0.2 },
    threadAwakening: { current: 0 },
    convergeProgress: { current: 0 },
    ackProgress: { current: 0 },
    starAProgress: { current: 0 },
    starBProgress: { current: 0 },
    weaveProgress: { current: 0 },
    recognitionPulse: { current: 0 },
    mergeProgress: { current: 0 },
    bloom: { current: 0 },
    collapse: { current: 0 },
    pinpointFade: { current: 0 },
    galaxyOpacityMul: { current: 1 },
    orbOpacityMul: { current: 1 },
    orbSizeMul: { current: 1 },
  };

  timeline.startAmbient(refs, false);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(refs.convergeProgress.current, 0);
  assert.equal(refs.ackProgress.current, 0);
  assert.equal(refs.starAProgress.current, 0);

  let ackFired = false;
  let recogFired = false;
  let bloomFired = false;
  await new Promise<void>((resolve) => {
    timeline.playConvergence(refs, true, {
      onAckWave: () => {
        ackFired = true;
      },
      onRecognitionPause: () => {
        recogFired = true;
      },
      onBloomPeak: () => {
        bloomFired = true;
      },
      onComplete: () => resolve(),
    });
  });

  assert.equal(ackFired, true);
  assert.equal(recogFired, true);
  assert.equal(bloomFired, true);
  assert.equal(refs.ackProgress.current, 1);
  assert.equal(refs.starAProgress.current, 1);
  assert.equal(refs.starBProgress.current, 1);
  assert.equal(refs.weaveProgress.current, 1);
  assert.equal(refs.recognitionPulse.current, 1);
  assert.equal(refs.mergeProgress.current, 1);
  assert.equal(refs.convergeProgress.current, 1);
  assert.equal(refs.collapse.current, 1);
  assert.equal(refs.pinpointFade.current, 1);

  timeline.stop();
});

test("computeCosmicBudget enforces compact mobile pixel budget and desktop scaling without exceeding caps", () => {
  const mobileBudget = computeCosmicBudget(390, 844, 3, false);
  assert.equal(mobileBudget.isCompactMobile, true);
  assert.equal(mobileBudget.galaxyLayers, 3);
  assert.ok(mobileBudget.galaxyDpr <= 1.15);
  assert.ok(mobileBudget.orbDpr <= 0.85);
  assert.ok(mobileBudget.overlayDpr <= 1.5);
  assert.equal(mobileBudget.birthParticleCount, 920);
  assert.ok(mobileBudget.birthCanvasSizePx >= 260 && mobileBudget.birthCanvasSizePx <= 420);

  const desktopBudget = computeCosmicBudget(1280, 800, 2, false);
  assert.equal(desktopBudget.isCompactMobile, false);
  assert.equal(desktopBudget.galaxyLayers, 4);
  assert.equal(desktopBudget.birthParticleCount, 2100);

  const reducedBudget = computeCosmicBudget(390, 844, 2, true);
  assert.equal(reducedBudget.birthParticleCount, 220);
});

test("CosmicPerfMonitor tracks avg, p50, p95, low 1% FPS, long frames, and shader compile telemetry", () => {
  const monitor = new CosmicPerfMonitor();
  monitor.addShaderCompileMs(12.4);
  monitor.addShaderCompileMs(6.1);

  for (let i = 0; i < 40; i++) {
    monitor.recordFrameMs(i === 10 ? 38.0 : i % 8 === 0 ? 19.5 : 16.0);
  }

  const budget = computeCosmicBudget(390, 844, 2, false);
  const snap = monitor.getSnapshot(budget, 390, 844, 3);

  assert.equal(snap.frameCount, 40);
  assert.equal(snap.activeWebGLContexts, 3);
  assert.equal(snap.longFramesOver16Ms, 6);
  assert.equal(snap.longFramesOver33Ms, 1);
  assert.ok(snap.p50Ms >= 15.9 && snap.p50Ms <= 16.5);
  assert.ok(snap.p95Ms >= 19.4);
  assert.ok(snap.low1PercentFps < snap.fps);
  assert.ok(snap.shaderCompileMs >= 18.4 && snap.shaderCompileMs <= 18.6);
});

test("18-second CosmicTimeline configuration sums to 18000ms and fires onMidpointCheckpoint", async () => {
  const totalMs =
    ANIMATION_TIMING.cosmicAct1AckMs +
    ANIMATION_TIMING.cosmicAct2JourneyMs +
    ANIMATION_TIMING.cosmicAct3AnswerMs +
    ANIMATION_TIMING.cosmicAct4WeavingMs +
    ANIMATION_TIMING.cosmicAct5RecognitionMs +
    ANIMATION_TIMING.cosmicAct6BirthMs +
    ANIMATION_TIMING.cosmicAct7SilenceMs;
  assert.equal(totalMs, 18000);

  const timeline = new CosmicTimeline();
  const refs = {
    reveal: { current: 1 },
    breath: { current: 0.5 },
    threadAwakening: { current: 0 },
    convergeProgress: { current: 0 },
    ackProgress: { current: 0 },
    starAProgress: { current: 0 },
    starBProgress: { current: 0 },
    weaveProgress: { current: 0 },
    recognitionPulse: { current: 0 },
    mergeProgress: { current: 0 },
    bloom: { current: 0 },
    collapse: { current: 0 },
    pinpointFade: { current: 0 },
    galaxyOpacityMul: { current: 1 },
    orbOpacityMul: { current: 1 },
    orbSizeMul: { current: 1 },
  };

  let midpointFired = false;
  const order: string[] = [];
  await new Promise<void>((resolve) => {
    timeline.playConvergence(refs, true, {
      onAckWave: () => order.push("ack"),
      onMidpointCheckpoint: () => {
        midpointFired = true;
        order.push("midpoint");
      },
      onBloomPeak: () => order.push("bloomPeak"),
      onSilenceStart: () => order.push("silence"),
      onComplete: () => {
        order.push("complete");
        resolve();
      },
    });
  });

  assert.equal(midpointFired, true);
  assert.deepEqual(order, ["ack", "midpoint", "bloomPeak", "silence", "complete"]);
  timeline.stop();
});

test("StellarBirthRenderer safely handles unavailable WebGL2 contexts without DOM errors", () => {
  const renderer = new StellarBirthRenderer(null, 920, false);
  assert.equal(renderer.isAvailable(), false);
  renderer.resize(340, 340, 1.2);
  renderer.triggerSpinBirth();
  renderer.render(0.016, 0.9, 0.85, 0.2, 0);
  renderer.reset();
  renderer.dispose();
});
