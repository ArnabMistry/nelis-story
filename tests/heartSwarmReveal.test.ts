import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  HeartSwarmReveal,
  MAX_SWARM_PARTICLES,
  SWARM_REDUCED_DURATION_SEC,
  SWARM_TOTAL_DURATION_SEC,
  computeBouquetStamenOrigin,
  evaluateHeartOutlinePixel,
  evaluateSwarmJourneyPoint,
  sampleHeartPerimeterNormalized,
} from "../src/lib/bouquet/heartSwarmReveal";

function createMockCanvasCtx() {
  const strokes: number[] = [];
  const gradientCalls = { linear: 0, radial: 0 };

  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    stroke() {
      strokes.push(1);
    },
    drawImage() {},
    createLinearGradient() {
      gradientCalls.linear += 1;
      return { addColorStop() {} };
    },
    createRadialGradient() {
      gradientCalls.radial += 1;
      return { addColorStop() {} };
    },
    lineCap: "round",
    lineJoin: "round",
    lineWidth: 1,
    strokeStyle: "",
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;

  return { ctx, strokes, gradientCalls };
}

test("computeBouquetStamenOrigin locates the hero Stargazer stamen across viewports", () => {
  const m390 = computeBouquetStamenOrigin(390, 844);
  assert.ok(m390.x > 160 && m390.x < 240);
  assert.ok(m390.y > 240 && m390.y < 380);

  const m360 = computeBouquetStamenOrigin(360, 800);
  assert.ok(m360.x > 140 && m360.x < 220);
  assert.ok(m360.y > 220 && m360.y < 360);

  const desk = computeBouquetStamenOrigin(1280, 800);
  assert.ok(desk.x > 580 && desk.x < 720);
  assert.ok(desk.y > 160 && desk.y < 300);
});

test("sampleHeartPerimeterNormalized and evaluateHeartOutlinePixel trace the actual HandDrawnHeart silhouette", () => {
  const topCleft = sampleHeartPerimeterNormalized(0);
  const midBottom = sampleHeartPerimeterNormalized(0.5);
  const endCleft = sampleHeartPerimeterNormalized(1);

  // Top cleft sits near center X (24/48=0.5), upper-middle Y (~13.6/44=0.31)
  assert.ok(Math.abs(topCleft.x - 24.4 / 48) < 0.03);
  assert.ok(Math.abs(topCleft.y - 13.6 / 44) < 0.03);
  // Bottom apex reaches lowest point near (24.8/48=0.517, 38.7/44=0.88)
  assert.ok(midBottom.y > 0.78);
  // Final stroke closes back to the center cleft (23.0/48=0.479, 14.4/44=0.327)
  assert.ok(Math.abs(endCleft.x - 23.0 / 48) < 0.04);
  assert.ok(Math.abs(endCleft.y - 14.4 / 44) < 0.04);

  // Pixel mapping scales dynamically (`38x35` mobile vs `42x39` desktop) around heartCenter
  const mobPt = evaluateHeartOutlinePixel({ x: 195, y: 740 }, 390, 0.5);
  assert.ok(Math.abs(mobPt.x - 195) < 5);
  assert.ok(mobPt.y > 748);

  const deskPt = evaluateHeartOutlinePixel({ x: 640, y: 700 }, 1280, 0.25);
  assert.ok(deskPt.x < 640); // Left lobe around u=0.25
});

test("evaluateSwarmJourneyPoint bends gracefully instead of taking a straight vertical laser line", () => {
  const origin = { x: 202, y: 310 };
  const entry = { x: 195, y: 730 };
  const midQuarter = evaluateSwarmJourneyPoint(origin, entry, 0.28, 390);
  const midThreeQuarter = evaluateSwarmJourneyPoint(origin, entry, 0.72, 390);

  // Opposite horizontal curvatures prove gentle organic S-arc rather than straight line
  assert.ok(midQuarter.x > origin.x + 15);
  assert.ok(midThreeQuarter.x < entry.x - 15);
});

test("HeartSwarmReveal orchestrates Acts 1..5 in ~4.65s, fires handoff once, prevents duplicate starts, and clears on reset", () => {
  const swarm = new HeartSwarmReveal();
  const heartCenter = { x: 195, y: 742 };

  swarm.start(390, 844, heartCenter, false);
  // Calling start() a second time while active must NOT restart the sequence
  swarm.step(0.5);
  swarm.start(390, 844, heartCenter, false);
  assert.ok(swarm.getSnapshot().elapsedSec >= 0.49);

  const phasesSeen = new Set<string>();
  let nativeTriggerCount = 0;

  // Step through remaining duration in 30ms ticks
  for (let i = 0; i < 160; i++) {
    phasesSeen.add(swarm.getPhase());
    if (swarm.step(0.03)) {
      nativeTriggerCount += 1;
    }
  }

  assert.equal(nativeTriggerCount, 1);
  assert.equal(swarm.hasTriggeredNativeHeart(), true);
  assert.equal(swarm.isCompleted(), true);
  assert.equal(swarm.isActive(), false);
  assert.equal(SWARM_TOTAL_DURATION_SEC, 4.65);

  for (const expectedPhase of ["awakening", "journey", "forming", "handoff"]) {
    assert.ok(phasesSeen.has(expectedPhase), `missing swarm phase: ${expectedPhase}`);
  }

  // Rendering after start uses ribbon strokes cleanly without crashing in headless Canvas mock
  const { ctx, strokes } = createMockCanvasCtx();
  swarm.reset();
  swarm.start(390, 844, heartCenter, false);
  for (let i = 0; i < 70; i++) {
    swarm.step(0.045); // ~3.15s: mid heart outline formation + ribbon stroke
  }
  swarm.render(ctx);
  assert.ok(strokes.length >= 2, "expected flowing light ribbon & heart outline strokes");

  // Reset returns completely idle
  swarm.reset();
  assert.equal(swarm.isActive(), false);
  assert.equal(swarm.isCompleted(), false);
  assert.equal(swarm.hasTriggeredNativeHeart(), false);
  assert.equal(MAX_SWARM_PARTICLES, 56);
});

test("HeartSwarmReveal supports reducedMotion with a gentle condensed ~1.05s reveal", () => {
  const swarm = new HeartSwarmReveal();
  swarm.start(390, 844, { x: 195, y: 742 }, true);

  let triggers = 0;
  for (let i = 0; i < 40; i++) {
    if (swarm.step(0.035)) triggers += 1;
  }

  assert.equal(triggers, 1);
  assert.equal(swarm.isCompleted(), true);
  assert.ok(swarm.getSnapshot().elapsedSec <= SWARM_REDUCED_DURATION_SEC + 0.001);
});

test("BouquetMessageOverlay canvas stays pointer-events-none so HandDrawnHeart hitbox remains completely unobstructed", () => {
  const overlaySrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/bouquet/BouquetMessageOverlay.tsx"),
    "utf8"
  );
  assert.ok(
    overlaySrc.includes('className="pointer-events-none fixed inset-0 z-30 h-full w-full"'),
    "overlay particle canvas must remain pointer-events-none"
  );

  const heartSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/bouquet/HandDrawnHeart.tsx"),
    "utf8"
  );
  assert.ok(heartSrc.includes("min-h-[72px] min-w-[72px]"));
  assert.ok(heartSrc.includes('stroke="#B21F3B"'));
});
