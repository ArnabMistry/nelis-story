import { ANIMATION_TIMING } from "../../config/animation";

export const SPARK_DURATION_SEC = 3.55;
export const MAX_TRANSIENT_MOTES = 16;

const SPARK_REST_GAPS_SEC = [4.9, 6.2, 5.1, 6.5, 5.4, 5.9] as const;

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function windowRange(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

export function easeOutCubic(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

export function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function evaluateQuadBezier(
  p0x: number,
  p0y: number,
  cx: number,
  cy: number,
  p1x: number,
  p1y: number,
  t: number
): [number, number] {
  const m = 1 - t;
  return [
    m * m * p0x + 2 * m * t * cx + t * t * p1x,
    m * m * p0y + 2 * m * t * cy + t * t * p1y,
  ];
}

export function computeEnergyCurveControl(
  touchX: number,
  touchY: number,
  flowerX: number,
  flowerY: number,
  time: number
): [number, number] {
  const dx = flowerX - touchX;
  const dy = flowerY - touchY;
  const dist = Math.hypot(dx, dy);
  const invLen = dist > 0.001 ? 1 / dist : 1;
  const nx = -dy * invLen;
  const ny = dx * invLen;
  const arcSign = touchX >= 0 ? 1 : -1;
  const curveOffset = Math.max(0.14, dist * 0.3) * arcSign;
  return [
    (touchX + flowerX) * 0.5 + nx * curveOffset + 0.018 * Math.sin(time * 1.4),
    (touchY + flowerY) * 0.5 + ny * curveOffset + 0.018 * Math.cos(time * 1.1),
  ];
}

/**
 * Pure, allocation-free state machine driving:
 * - Phase Zero: intermittent warm-champagne wandering spark + subtle flower response.
 * - 1700ms 5-stage progressive touch-and-hold awakening + curved energy transfer.
 * - Smooth early-release particle dissolution & return to idle.
 */
export class AwakeningStateController {
  // Touch & hold timing
  public holdElapsedMs = 0;
  public holdProgress = 0;
  public petalHoldOpen = 0;
  public touchAlpha = 0;
  public streamFade = 0;
  public rippleTime = 0;
  public touchNdcX = 0.22;
  public touchNdcY = -0.32;
  public streamHead = 0;
  public streamTail = 0;

  // Flower illumination outputs
  public awakenIntensity = 0;
  public awakenWave = 0;
  public energyArrival = 0;
  public ambientSparkGlow = 0;

  // Post-commit 1700ms transfer
  public committed = false;
  public energyTransferElapsedMs = 0;
  public energyTransferProgress = 0;
  public bouquetSignaled = false;
  public justCommitted = false;
  public justSignaledBouquet = false;
  public chargingActive = false;

  private wasHolding = false;

  // Phase Zero Wandering Spark state (never triggers commitment or bouquet)
  public sparkActive = false;
  public sparkCycleIndex = 0;
  public sparkElapsed = 0;
  public sparkIdleElapsed = 0;
  public nextSparkGapSec = 1.1;
  public sparkFadeMul = 1;
  public sparkAlpha = 0;
  public sparkPosX = 0;
  public sparkPosY = 0;
  public sparkStartX = 0.45;
  public sparkStartY = -0.22;
  public sparkCtrlX = 0.24;
  public sparkCtrlY = -0.05;
  public sparkEndX = 0.05;
  public sparkEndY = 0.02;
  public sparkTrailStart = 0;
  public sparkTrailEnd = 0;
  public sparkDissolveAlpha = 0;
  public sparkDissolveProgress = 0;

  // Preallocated transient motes for early-release dissolution & commit burst
  public readonly moteActive = new Uint8Array(MAX_TRANSIENT_MOTES);
  public readonly moteX = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteY = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteVx = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteVy = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteAge = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteLife = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteSize = new Float32Array(MAX_TRANSIENT_MOTES);
  public readonly moteTone = new Float32Array(MAX_TRANSIENT_MOTES); // 0=champagne, 1=rose

  public reset(): void {
    this.holdElapsedMs = 0;
    this.holdProgress = 0;
    this.petalHoldOpen = 0;
    this.touchAlpha = 0;
    this.streamFade = 0;
    this.rippleTime = 0;
    this.streamHead = 0;
    this.streamTail = 0;
    this.awakenIntensity = 0;
    this.awakenWave = 0;
    this.energyArrival = 0;
    this.ambientSparkGlow = 0;
    this.committed = false;
    this.energyTransferElapsedMs = 0;
    this.energyTransferProgress = 0;
    this.bouquetSignaled = false;
    this.justCommitted = false;
    this.justSignaledBouquet = false;
    this.chargingActive = false;
    this.wasHolding = false;
    this.sparkActive = false;
    this.sparkElapsed = 0;
    this.sparkIdleElapsed = 0;
    this.nextSparkGapSec = 1.1;
    this.sparkFadeMul = 1;
    this.sparkAlpha = 0;
    this.sparkDissolveAlpha = 0;
    this.moteActive.fill(0);
  }

  private configureSparkTrajectory(
    cycleIndex: number,
    flowerX: number,
    flowerY: number,
    aspect: number
  ): void {
    // Seeded calm distribution around negative space (avoids text bottom strip)
    const invAspect = 1 / Math.max(0.65, Math.min(1.45, aspect));
    const seedAngle = ((cycleIndex * 2.399963) % (Math.PI * 2));
    const radius = 0.48 + ((cycleIndex * 37) % 10) * 0.018;
    const rawX = Math.cos(seedAngle) * radius * invAspect;
    // Favor upper & mid-side negative space so spark never hides behind bottom text
    const rawY = Math.sin(seedAngle) * radius * 0.62 + 0.06;

    this.sparkStartX = Math.max(-0.82, Math.min(0.82, rawX));
    this.sparkStartY = Math.max(-0.46, Math.min(0.68, rawY));

    // Approach delicately near the Stargazer stamens & petals rather than hard-colliding
    const settleAngle = seedAngle + Math.PI * 0.85;
    this.sparkEndX = flowerX + Math.cos(settleAngle) * 0.055 * invAspect;
    this.sparkEndY = flowerY + Math.sin(settleAngle) * 0.055 + 0.02;

    const dx = this.sparkEndX - this.sparkStartX;
    const dy = this.sparkEndY - this.sparkStartY;
    const nx = -dy;
    const ny = dx;
    const bendSide = cycleIndex % 2 === 0 ? 1 : -1;
    this.sparkCtrlX = (this.sparkStartX + this.sparkEndX) * 0.5 + nx * 0.34 * bendSide;
    this.sparkCtrlY = (this.sparkStartY + this.sparkEndY) * 0.5 + ny * 0.34 * bendSide + 0.08;
  }

  private spawnEarlyReleaseMotes(
    flowerX: number,
    flowerY: number,
    time: number
  ): void {
    const [cx, cy] = computeEnergyCurveControl(
      this.touchNdcX,
      this.touchNdcY,
      flowerX,
      flowerY,
      time
    );
    const maxU = Math.max(0.12, this.streamHead);
    const count = 12;
    for (let i = 0; i < MAX_TRANSIENT_MOTES; i++) {
      if (i >= count) {
        this.moteActive[i] = 0;
        continue;
      }
      const u = (i / Math.max(1, count - 1)) * maxU;
      const [px, py] = evaluateQuadBezier(
        this.touchNdcX,
        this.touchNdcY,
        cx,
        cy,
        flowerX,
        flowerY,
        u
      );
      const scatterAngle = i * 2.1 + u * 5.0;
      const speed = 0.06 + (i % 4) * 0.022;
      this.moteActive[i] = 1;
      this.moteX[i] = px;
      this.moteY[i] = py;
      this.moteVx[i] = Math.cos(scatterAngle) * speed;
      this.moteVy[i] = Math.sin(scatterAngle) * speed + 0.03;
      this.moteAge[i] = 0;
      this.moteLife[i] = 0.52 + (i % 5) * 0.075;
      this.moteSize[i] = 4.0 + (i % 3) * 1.4;
      this.moteTone[i] = i % 3 === 0 ? 1 : 0.25;
    }
  }

  private spawnCommitBurstMotes(flowerX: number, flowerY: number): void {
    for (let i = 0; i < MAX_TRANSIENT_MOTES; i++) {
      const angle = (i / MAX_TRANSIENT_MOTES) * Math.PI * 2 + 0.18;
      const speed = 0.16 + (i % 4) * 0.045;
      this.moteActive[i] = 2;
      this.moteX[i] = flowerX + Math.cos(angle) * 0.015;
      this.moteY[i] = flowerY + Math.sin(angle) * 0.015;
      this.moteVx[i] = Math.cos(angle) * speed;
      this.moteVy[i] = Math.sin(angle) * speed;
      this.moteAge[i] = 0;
      this.moteLife[i] = 0.65 + (i % 4) * 0.11;
      this.moteSize[i] = 5.2 + (i % 3) * 1.8;
      this.moteTone[i] = i % 4 === 0 ? 0.9 : 0.15;
    }
  }

  public commitImmediate(flowerX: number, flowerY: number): void {
    if (this.committed) return;
    this.holdElapsedMs = ANIMATION_TIMING.touchHoldDurationMs;
    this.holdProgress = 1;
    this.petalHoldOpen = 1;
    this.touchAlpha = 1;
    this.streamFade = 1;
    this.streamHead = 1;
    this.committed = true;
    this.justCommitted = true;
    this.chargingActive = false;
    this.spawnCommitBurstMotes(flowerX, flowerY);
  }

  public step(options: {
    dtSec: number;
    timeSec: number;
    aspect: number;
    isReady: boolean;
    awaitingAwakening: boolean;
    isLetterBg: boolean;
    reducedMotion: boolean;
    isHolding: boolean;
    touchNdcX: number;
    touchNdcY: number;
    flowerX: number;
    flowerY: number;
  }): void {
    const {
      dtSec,
      timeSec,
      aspect,
      isReady,
      awaitingAwakening,
      isLetterBg,
      reducedMotion,
      isHolding,
      touchNdcX,
      touchNdcY,
      flowerX,
      flowerY,
    } = options;

    this.justCommitted = false;
    this.justSignaledBouquet = false;

    // 1. Update Phase Zero Wandering Spark (never active during hold or after commit)
    const allowSparkCycle =
      !isLetterBg &&
      isReady &&
      awaitingAwakening &&
      !this.committed &&
      !reducedMotion &&
      !isHolding &&
      this.touchAlpha < 0.04;

    if (this.sparkActive) {
      const fadeDir = isHolding || this.committed || isLetterBg ? -3.8 : 2.5;
      this.sparkFadeMul = clamp01(this.sparkFadeMul + dtSec * fadeDir);
      this.sparkElapsed += dtSec;
      const p = clamp01(this.sparkElapsed / SPARK_DURATION_SEC);

      const moveT = easeInOutCubic(windowRange(p, 0.08, 0.62));
      const [sx, sy] = evaluateQuadBezier(
        this.sparkStartX,
        this.sparkStartY,
        this.sparkCtrlX,
        this.sparkCtrlY,
        this.sparkEndX,
        this.sparkEndY,
        moveT
      );
      this.sparkPosX = sx;
      this.sparkPosY = sy;

      const fadeIn = easeOutCubic(windowRange(p, 0.0, 0.16));
      const fadeOut = 1 - easeOutCubic(windowRange(p, 0.58, 0.88));
      this.sparkAlpha = fadeIn * fadeOut * this.sparkFadeMul;
      this.sparkTrailEnd = moveT;
      this.sparkTrailStart = Math.max(0, moveT - 0.34);

      // Subtle flower center & stamen glow when spark draws close (never triggers bloom!)
      const glowIn = easeOutCubic(windowRange(p, 0.46, 0.62));
      const glowOut = 1 - easeInOutCubic(windowRange(p, 0.68, 0.96));
      this.ambientSparkGlow = glowIn * glowOut * 0.68 * this.sparkFadeMul;

      this.sparkDissolveAlpha =
        Math.sin(windowRange(p, 0.62, 1.0) * Math.PI) * 0.72 * this.sparkFadeMul;
      this.sparkDissolveProgress = windowRange(p, 0.62, 1.0);

      if (p >= 1 || this.sparkFadeMul <= 0.002) {
        this.sparkActive = false;
        this.sparkElapsed = 0;
        this.sparkIdleElapsed = 0;
        this.sparkAlpha = 0;
        this.sparkDissolveAlpha = 0;
        this.ambientSparkGlow = 0;
        this.sparkCycleIndex += 1;
        this.nextSparkGapSec =
          SPARK_REST_GAPS_SEC[this.sparkCycleIndex % SPARK_REST_GAPS_SEC.length];
      }
    } else if (allowSparkCycle) {
      this.sparkAlpha = 0;
      this.sparkDissolveAlpha = 0;
      this.ambientSparkGlow = Math.max(0, this.ambientSparkGlow - dtSec * 1.4);
      this.sparkIdleElapsed += dtSec;
      if (this.sparkIdleElapsed >= this.nextSparkGapSec) {
        this.sparkActive = true;
        this.sparkElapsed = 0;
        this.sparkFadeMul = 1;
        this.configureSparkTrajectory(this.sparkCycleIndex, flowerX, flowerY, aspect);
      }
    } else {
      this.sparkAlpha = 0;
      this.sparkDissolveAlpha = 0;
      this.ambientSparkGlow = Math.max(0, this.ambientSparkGlow - dtSec * 2.4);
    }

    // 2. Step preallocated transient dissolve / burst motes
    for (let i = 0; i < MAX_TRANSIENT_MOTES; i++) {
      if (this.moteActive[i] === 0) continue;
      this.moteAge[i] += dtSec;
      if (this.moteAge[i] >= this.moteLife[i]) {
        this.moteActive[i] = 0;
        continue;
      }
      const drag = Math.exp(-1.8 * dtSec);
      this.moteVx[i] *= drag;
      this.moteVy[i] *= drag;
      this.moteX[i] += this.moteVx[i] * dtSec;
      this.moteY[i] += this.moteVy[i] * dtSec;
    }

    // 3. Touch-and-hold 5-stage progressive awakening
    const holdDurationMs = reducedMotion ? 450 : ANIMATION_TIMING.touchHoldDurationMs;

    if (awaitingAwakening && !this.committed) {
      if (isHolding) {
        this.touchNdcX = touchNdcX;
        this.touchNdcY = touchNdcY;
        this.touchAlpha = Math.min(1, this.touchAlpha + dtSec * 5.2);
        this.streamFade = Math.min(1, this.streamFade + dtSec * 3.8);
        this.rippleTime += dtSec;
        this.chargingActive = true;

        this.holdElapsedMs = Math.min(holdDurationMs, this.holdElapsedMs + dtSec * 1000);
        this.holdProgress = clamp01(this.holdElapsedMs / holdDurationMs);

        if (this.holdProgress >= 1) {
          this.committed = true;
          this.justCommitted = true;
          this.chargingActive = false;
          this.spawnCommitBurstMotes(flowerX, flowerY);
        }
      } else {
        if (this.wasHolding && this.holdProgress > 0.03) {
          this.spawnEarlyReleaseMotes(flowerX, flowerY, timeSec);
        }
        this.chargingActive = false;

        const fadeRate = 1000 / ANIMATION_TIMING.touchReleaseFadeMs;
        this.touchAlpha = Math.max(0, this.touchAlpha - dtSec * fadeRate);
        this.streamFade = Math.max(0, this.streamFade - dtSec * fadeRate * 1.15);
        this.holdElapsedMs = Math.max(0, this.holdElapsedMs - dtSec * fadeRate * holdDurationMs);
        this.holdProgress = clamp01(this.holdElapsedMs / holdDurationMs);
        this.rippleTime += dtSec * 0.45;
      }
    }
    this.wasHolding = isHolding;

    // 4. Compute unified shader & stream curve outputs across Stages 1..5
    const h = this.holdProgress;
    this.petalHoldOpen = easeInOutCubic(windowRange(h, 0.46, 0.96));
    this.energyArrival = easeInOutCubic(windowRange(h, 0.72, 1.0));

    if (!this.committed) {
      // Stage 1..4 continuous bridge: emerges gently in Stage 1 (~16%), gathers across Stage 2 (~58%),
      // arrives at center near Stage 4 (~1530ms) leaving a brief anticipation beat before 1700ms commit.
      const sx = windowRange(h, 0.02, 0.9);
      this.streamHead = clamp01(0.55 * sx + 0.45 * easeInOutCubic(sx));
      this.streamTail = 0;

      const stage1 = windowRange(h, 0.0, 0.235) * 0.16;
      const stage2 = windowRange(h, 0.235, 0.5) * 0.18;
      const stage3 = windowRange(h, 0.5, 0.765) * 0.24;
      const stage4 = windowRange(h, 0.765, 1.0) * 0.16;
      this.awakenIntensity = (stage1 + stage2 + stage3 + stage4) * Math.max(this.streamFade, h > 0 ? 0.55 : 0);
      this.awakenWave = easeInOutCubic(windowRange(h, 0.22, 0.96)) * 0.72;
    } else {
      this.energyTransferElapsedMs = reducedMotion
        ? ANIMATION_TIMING.energyTransferMs
        : Math.min(
            ANIMATION_TIMING.energyTransferMs,
            this.energyTransferElapsedMs + dtSec * 1000
          );
      this.energyTransferProgress = clamp01(
        this.energyTransferElapsedMs / ANIMATION_TIMING.energyTransferMs
      );
      const et = this.energyTransferProgress;

      this.streamHead = 1;
      this.streamTail = easeOutCubic(windowRange(et, 0.0, 0.52));
      this.touchAlpha = 1 - easeOutCubic(windowRange(et, 0.0, 0.35));
      this.streamFade = 1 - easeOutCubic(windowRange(et, 0.38, 0.65));

      this.petalHoldOpen = 1;
      this.awakenWave = 0.72 + 0.28 * easeInOutCubic(windowRange(et, 0.12, 0.92));
      const bell = Math.sin(clamp01(windowRange(et, 0.04, 1.0)) * Math.PI);
      this.awakenIntensity = Math.max(0.74 * (1 - et * 0.5), bell * 0.98);
      this.energyArrival = Math.max(this.energyArrival, bell);

      if (et >= 0.55 && !this.bouquetSignaled) {
        this.bouquetSignaled = true;
        this.justSignaledBouquet = true;
      }
    }

    if (isLetterBg) {
      this.awakenIntensity = 0;
      this.awakenWave = 0;
      this.petalHoldOpen = 0;
      this.energyArrival = 0;
      this.ambientSparkGlow = 0;
    }
  }
}
