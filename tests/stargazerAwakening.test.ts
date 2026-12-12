import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ANIMATION_TIMING } from "../src/config/animation";
import {
  AwakeningStateController,
  MAX_TRANSIENT_MOTES,
  SPARK_DURATION_SEC,
  computeEnergyCurveControl,
} from "../src/lib/flower/awakeningState";
import {
  clearCachedStargazerBouquetBuffers,
  getCachedStargazerBouquetBuffers,
} from "../src/lib/flower/stargazerGeometry";
import {
  getStargazerPerfMetrics,
  markStargazerSceneVisible,
  prewarmStargazerGeometryCpu,
  recordStargazerPerfPatch,
} from "../src/lib/flower/stargazerPrewarm";
import { STARGAZER_VERTEX_SHADER } from "../src/lib/flower/stargazerShaders";

test("Phase Zero wandering spark cycles intermittently with subtle flower glow and never triggers awakening", () => {
  const ctrl = new AwakeningStateController();
  let t = 0;
  let sawSpark = false;
  let maxAmbientGlow = 0;

  // Step 12 seconds idle in solitary state
  for (let i = 0; i < 600; i++) {
    t += 0.02;
    ctrl.step({
      dtSec: 0.02,
      timeSec: t,
      aspect: 390 / 844,
      isReady: true,
      awaitingAwakening: true,
      isLetterBg: false,
      reducedMotion: false,
      isHolding: false,
      touchNdcX: 0,
      touchNdcY: 0,
      flowerX: 0,
      flowerY: 0,
    });

    if (ctrl.sparkActive && ctrl.sparkAlpha > 0.1) {
      sawSpark = true;
    }
    maxAmbientGlow = Math.max(maxAmbientGlow, ctrl.ambientSparkGlow);
    assert.equal(ctrl.committed, false);
    assert.equal(ctrl.bouquetSignaled, false);
    assert.equal(ctrl.holdProgress, 0);
  }

  assert.equal(sawSpark, true);
  assert.ok(maxAmbientGlow > 0.25 && maxAmbientGlow < 0.75);
});

test("1700ms hold advances smoothly through all 5 stages, preserves touch origin, opens petals, and commits exactly once", () => {
  const ctrl = new AwakeningStateController();
  const originX = -0.58;
  const originY = -0.64;

  // Verify Bezier control originates gently from exact touch coordinate toward center
  const [cx, cy] = computeEnergyCurveControl(originX, originY, 0, 0, 1.0);
  assert.ok(Math.hypot(cx - originX * 0.5, cy - originY * 0.5) > 0.1);

  const sampleAtMs = (elapsedMs: number) => {
    const steps = Math.round(elapsedMs / 20);
    ctrl.reset();
    let t = 0;
    let commits = 0;
    for (let i = 0; i < steps; i++) {
      t += 0.02;
      ctrl.step({
        dtSec: 0.02,
        timeSec: t,
        aspect: 390 / 844,
        isReady: true,
        awaitingAwakening: true,
        isLetterBg: false,
        reducedMotion: false,
        isHolding: true,
        touchNdcX: originX,
        touchNdcY: originY,
        flowerX: 0,
        flowerY: 0,
      });
      if (ctrl.justCommitted) commits++;
    }
    return {
      holdProgress: ctrl.holdProgress,
      touchNdcX: ctrl.touchNdcX,
      touchNdcY: ctrl.touchNdcY,
      streamHead: ctrl.streamHead,
      awakenIntensity: ctrl.awakenIntensity,
      petalHoldOpen: ctrl.petalHoldOpen,
      awakenWave: ctrl.awakenWave,
      committed: ctrl.committed,
      commits,
    };
  };

  // Stage 1 (400ms): touch origin glows & stream starts forming; petals still calm
  const s400 = sampleAtMs(400);
  assert.ok(Math.abs(s400.holdProgress - 400 / 1700) < 0.03);
  assert.equal(s400.touchNdcX, originX);
  assert.equal(s400.touchNdcY, originY);
  assert.ok(s400.streamHead > 0.1 && s400.streamHead < 0.5);
  assert.ok(s400.awakenIntensity > 0.05);
  assert.equal(s400.committed, false);

  // Stage 2 (850ms): energy halfway across; petals begin gentle stirring
  const s850 = sampleAtMs(850);
  assert.ok(s850.holdProgress > 0.48 && s850.holdProgress < 0.52);
  assert.ok(s850.streamHead > s400.streamHead);
  assert.ok(s850.awakenIntensity > s400.awakenIntensity);
  assert.equal(s850.committed, false);

  // Stage 3 (1300ms): pronounced petal opening and stamen response
  const s1300 = sampleAtMs(1300);
  assert.ok(s1300.petalHoldOpen > 0.45 && s1300.petalHoldOpen < 0.92);
  assert.ok(s1300.awakenWave > s850.awakenWave);
  assert.equal(s1300.committed, false);

  // Stage 5 (1700ms + 20ms settle): committed exactly once + bouquet transition after energy transfer
  ctrl.reset();
  let totalCommits = 0;
  let totalBouquetSignals = 0;
  let simTime = 0;
  for (let i = 0; i < 160; i++) {
    simTime += 0.02;
    // Finger lifted right after 1.72s — committed transfer MUST continue!
    const stillHolding = simTime <= 1.72;
    ctrl.step({
      dtSec: 0.02,
      timeSec: simTime,
      aspect: 390 / 844,
      isReady: true,
      awaitingAwakening: true,
      isLetterBg: false,
      reducedMotion: false,
      isHolding: stillHolding,
      touchNdcX: originX,
      touchNdcY: originY,
      flowerX: 0,
      flowerY: 0,
    });
    if (ctrl.justCommitted) totalCommits++;
    if (ctrl.justSignaledBouquet) totalBouquetSignals++;
  }

  assert.equal(totalCommits, 1);
  assert.equal(totalBouquetSignals, 1);
  assert.equal(ctrl.committed, true);
  assert.equal(ctrl.energyTransferProgress, 1);
  assert.equal(ANIMATION_TIMING.touchHoldDurationMs, 1700);
});

test("early release spawns dissolving motes, relaxes petals cleanly to idle, and allows fresh hold from zero", () => {
  const ctrl = new AwakeningStateController();
  let t = 0;

  // Hold 900ms (< 1700ms)
  for (let i = 0; i < 45; i++) {
    t += 0.02;
    ctrl.step({
      dtSec: 0.02,
      timeSec: t,
      aspect: 1,
      isReady: true,
      awaitingAwakening: true,
      isLetterBg: false,
      reducedMotion: false,
      isHolding: true,
      touchNdcX: 0.3,
      touchNdcY: -0.4,
      flowerX: 0,
      flowerY: 0,
    });
  }
  assert.equal(ctrl.committed, false);
  assert.ok(ctrl.holdProgress > 0.5);

  // Release finger: immediately spawns soft early-release dissolve motes along path
  t += 0.02;
  ctrl.step({
    dtSec: 0.02,
    timeSec: t,
    aspect: 1,
    isReady: true,
    awaitingAwakening: true,
    isLetterBg: false,
    reducedMotion: false,
    isHolding: false,
    touchNdcX: 0.3,
    touchNdcY: -0.4,
    flowerX: 0,
    flowerY: 0,
  });

  let activeReleaseMotes = 0;
  for (let i = 0; i < MAX_TRANSIENT_MOTES; i++) {
    if (ctrl.moteActive[i] === 1) activeReleaseMotes++;
  }
  assert.ok(activeReleaseMotes >= 8, "expected dissolving motes on early release");
  assert.equal(ctrl.committed, false);

  // Let release fade complete (~1.1s)
  for (let i = 0; i < 55; i++) {
    t += 0.02;
    ctrl.step({
      dtSec: 0.02,
      timeSec: t,
      aspect: 1,
      isReady: true,
      awaitingAwakening: true,
      isLetterBg: false,
      reducedMotion: false,
      isHolding: false,
      touchNdcX: 0.3,
      touchNdcY: -0.4,
      flowerX: 0,
      flowerY: 0,
    });
  }

  assert.equal(ctrl.holdProgress, 0);
  assert.equal(ctrl.petalHoldOpen, 0);
  assert.equal(ctrl.streamFade, 0);

  // Second attempt starts cleanly from zero at new touch coordinate
  t += 0.02;
  ctrl.step({
    dtSec: 0.02,
    timeSec: t,
    aspect: 1,
    isReady: true,
    awaitingAwakening: true,
    isLetterBg: false,
    reducedMotion: false,
    isHolding: true,
    touchNdcX: -0.45,
    touchNdcY: -0.5,
    flowerX: 0,
    flowerY: 0,
  });
  assert.ok(ctrl.holdProgress < 0.03);
  assert.equal(ctrl.touchNdcX, -0.45);
});

test("replay reset clears state cleanly, shaders define progressive uniforms, and sound toggle is removed from Stargazer UI", () => {
  const ctrl = new AwakeningStateController();
  ctrl.commitImmediate(0, 0);
  assert.equal(ctrl.committed, true);
  ctrl.reset();
  assert.equal(ctrl.committed, false);
  assert.equal(ctrl.holdProgress, 0);
  assert.equal(ctrl.petalHoldOpen, 0);
  assert.equal(SPARK_DURATION_SEC > 2.5, true);

  // Shaders include progressive petal deformation & ambient spark uniforms
  assert.ok(STARGAZER_VERTEX_SHADER.includes("uPetalHoldOpen"));
  assert.ok(STARGAZER_VERTEX_SHADER.includes("uEnergyArrival"));
  assert.ok(STARGAZER_VERTEX_SHADER.includes("uAmbientSpark"));

  // Sound toggle removed from Stargazer awakening screen while remaining in StoryExperience opening scene
  const storySrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/storytelling/StoryExperience.tsx"),
    "utf8"
  );
  const toggleMatches = storySrc.match(/data-sound-toggle="true"/g) ?? [];
  assert.equal(toggleMatches.length, 1, "Sound toggle should exist only outside Stargazer awakening scene");

  // Old circular progress demo uniform removed cleanly from awakeningRenderer
  const rendererSrc = fs.readFileSync(
    path.join(process.cwd(), "src/lib/flower/awakeningRenderer.ts"),
    "utf8"
  );
  assert.equal(rendererSrc.includes("uDemoRingAlpha"), false);
  assert.equal(rendererSrc.includes("uDemoFill"), false);
});

test("Stargazer prewarm caches deterministic geometry without SVG substitution and computes zero visible-to-first-frame delay", () => {
  clearCachedStargazerBouquetBuffers();
  const firstCompact = getCachedStargazerBouquetBuffers("compact");
  const secondCompact = getCachedStargazerBouquetBuffers("compact");
  assert.equal(firstCompact, secondCompact, "cached geometry reference must be reused cleanly");
  assert.ok(firstCompact.pointCount > 10_000);

  prewarmStargazerGeometryCpu();
  recordStargazerPerfPatch({
    rendererInitialized: true,
    shadersReady: true,
    firstValidFrameMs: 1200,
    firstValidFrame: true,
  });
  markStargazerSceneVisible();
  const snap = getStargazerPerfMetrics();
  assert.equal(snap.rendererInitialized, true);
  assert.equal(snap.shadersReady, true);
  assert.equal(snap.flowerGeometryReady, true);
  assert.equal(snap.firstValidFrame, true);
  assert.equal(snap.visibleToFirstFrameDelayMs, 0);

  // Confirm StargazerScene no longer imports or renders FlowerFallback SVG
  const sceneSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/flower/StargazerScene.tsx"),
    "utf8"
  );
  assert.equal(sceneSrc.includes("FlowerFallback"), false);
  assert.equal(sceneSrc.includes("KHR_parallel_shader_compile"), true);
});
