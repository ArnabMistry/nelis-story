import { drawGlowSprite, type GlowTone } from "../cosmic/glowSprites";

export interface Point2D {
  x: number;
  y: number;
}

export type HeartSwarmPhase =
  | "idle"
  | "source"
  | "awakening"
  | "journey"
  | "forming"
  | "handoff"
  | "complete";

export interface HeartSwarmDebugSnapshot {
  phase: HeartSwarmPhase;
  elapsedSec: number;
  progress: number;
  sourceOrigin: Point2D;
  heartCenter: Point2D;
  ribbonHead: number;
  nativeHeartTriggered: boolean;
  activeParticles: number;
  completed: boolean;
}

export const SWARM_TOTAL_DURATION_SEC = 4.65;
export const SWARM_REDUCED_DURATION_SEC = 1.05;
export const MAX_SWARM_PARTICLES = 56;
const OUTLINE_SAMPLES = 96;
const JOURNEY_RIBBON_POINTS = 36;
const HEART_RIBBON_POINTS = 56;

// Exact 6 cubic Bezier segments from HandDrawnHeart's PRIMARY_SKETCH_PATH (48x44 viewBox)
const HEART_SEGMENTS: ReadonlyArray<
  readonly [number, number, number, number, number, number, number, number]
> = [
  [24.4, 13.6, 22.6, 8.2, 16.2, 4.8, 10.6, 7.3],
  [10.6, 7.3, 5.0, 9.8, 4.4, 17.2, 8.7, 23.1],
  [8.7, 23.1, 13.0, 29.0, 20.6, 34.4, 24.8, 38.7],
  [24.8, 38.7, 28.6, 34.0, 36.8, 27.6, 40.3, 20.6],
  [40.3, 20.6, 43.3, 14.6, 40.0, 7.4, 33.6, 6.4],
  [33.6, 6.4, 28.4, 5.6, 24.2, 9.2, 23.0, 14.4],
];

const HEART_VIEWBOX_W = 48;
const HEART_VIEWBOX_H = 44;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function windowRange(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function cubicAt(p0: number, c1: number, c2: number, p1: number, t: number): number {
  const m = 1 - t;
  return (
    m * m * m * p0 +
    3 * m * m * t * c1 +
    3 * m * t * t * c2 +
    t * t * t * p1
  );
}

function sampleRawHeartViewBox(u: number): Point2D {
  const total = HEART_SEGMENTS.length;
  const scaled = clamp01(u) * total;
  const segIdx = Math.min(total - 1, Math.floor(scaled));
  const localT = scaled - segIdx;
  const seg = HEART_SEGMENTS[segIdx];
  return {
    x: cubicAt(seg[0], seg[2], seg[4], seg[6], localT),
    y: cubicAt(seg[1], seg[3], seg[5], seg[7], localT),
  };
}

// Precompute uniform arc-length parameterization in normalized [0..1] viewBox space
const ARC_LOOKUP_N = 120;
const arcNormX = new Float32Array(ARC_LOOKUP_N);
const arcNormY = new Float32Array(ARC_LOOKUP_N);
(() => {
  const rawX = new Float32Array(ARC_LOOKUP_N);
  const rawY = new Float32Array(ARC_LOOKUP_N);
  const cumLen = new Float32Array(ARC_LOOKUP_N);
  let totalLen = 0;
  for (let i = 0; i < ARC_LOOKUP_N; i++) {
    const pt = sampleRawHeartViewBox(i / (ARC_LOOKUP_N - 1));
    rawX[i] = pt.x;
    rawY[i] = pt.y;
    if (i > 0) {
      totalLen += Math.hypot(rawX[i] - rawX[i - 1], rawY[i] - rawY[i - 1]);
    }
    cumLen[i] = totalLen;
  }

  let cursor = 0;
  for (let i = 0; i < ARC_LOOKUP_N; i++) {
    const targetDist = (i / (ARC_LOOKUP_N - 1)) * totalLen;
    while (cursor < ARC_LOOKUP_N - 2 && cumLen[cursor + 1] < targetDist) {
      cursor++;
    }
    const segLen = Math.max(1e-6, cumLen[cursor + 1] - cumLen[cursor]);
    const frac = clamp01((targetDist - cumLen[cursor]) / segLen);
    arcNormX[i] = lerp(rawX[cursor], rawX[cursor + 1], frac) / HEART_VIEWBOX_W;
    arcNormY[i] = lerp(rawY[cursor], rawY[cursor + 1], frac) / HEART_VIEWBOX_H;
  }
})();

export function sampleHeartPerimeterNormalized(u: number): Point2D {
  const idxFloat = clamp01(u) * (ARC_LOOKUP_N - 1);
  const i0 = Math.floor(idxFloat);
  const i1 = Math.min(ARC_LOOKUP_N - 1, i0 + 1);
  const f = idxFloat - i0;
  return {
    x: lerp(arcNormX[i0], arcNormX[i1], f),
    y: lerp(arcNormY[i0], arcNormY[i1], f),
  };
}

/**
 * Maps HandDrawnHeart's exact pixel SVG bounds for the viewport (`w-[38px] h-[35px]` mobile,
 * `w-[42px] h-[39px]` >=640px) around `heartCenter` and returns the perimeter point at `u in [0..1]`.
 */
export function evaluateHeartOutlinePixel(
  heartCenter: Point2D,
  viewportWidth: number,
  u: number
): Point2D {
  const svgW = viewportWidth >= 640 ? 42 : 38;
  const svgH = viewportWidth >= 640 ? 39 : 35;
  const norm = sampleHeartPerimeterNormalized(u);
  return {
    x: heartCenter.x - svgW * 0.5 + norm.x * svgW,
    y: heartCenter.y - svgH * 0.5 + norm.y * svgH,
  };
}

/**
 * Matches StargazerScene's bouquet-settled projection of Hero Flower 0's golden stamen cluster
 * (world anchorShift [0.02, 0.56, 0.22] + axis stamen tip offset) onto 2D viewport coordinates.
 */
export function computeBouquetStamenOrigin(
  viewportWidth: number,
  viewportHeight: number
): Point2D {
  const safeW = Math.max(1, viewportWidth);
  const safeH = Math.max(1, viewportHeight);
  const asp = safeW / safeH;
  const focalBouquet = Math.min(6 / 2.15, (6 * asp) / 1.9);
  const targetLift = asp > 1 ? 0.32 : 0.44;

  // Stamen tip center of crown Flower 0 in bouquet mode
  const wx = 0.075;
  const wy = 0.585 + targetLift;
  const wz = 0.58;
  const w = 6.0 - wz;

  const ndcX = (wx * focalBouquet) / Math.max(0.25, asp) / w;
  const ndcY = (wy * focalBouquet) / w;

  return {
    x: (ndcX * 0.5 + 0.5) * safeW,
    y: (0.5 - ndcY * 0.5) * safeH,
  };
}

/**
 * Evaluates a graceful organic S-curved path from the Stargazer stamen origin down to the
 * top cleft of the target HandDrawnHeart (`u = 0` on the heart outline).
 */
export function evaluateSwarmJourneyPoint(
  origin: Point2D,
  targetEntry: Point2D,
  u: number,
  viewportWidth: number
): Point2D {
  const t = clamp01(u);
  const dx = targetEntry.x - origin.x;
  const dy = targetEntry.y - origin.y;
  const swayScale = Math.min(viewportWidth * 0.28, 118);

  // Graceful sweeping arc flowing rightward from the stamen around the dedication prose to the heart
  const c1x = origin.x + swayScale * 1.12;
  const c1y = lerp(origin.y, targetEntry.y, 0.26);
  const c2x = targetEntry.x - swayScale * 0.92 + dx * 0.1;
  const c2y = lerp(origin.y, targetEntry.y, 0.72) - dy * 0.04;

  return {
    x: cubicAt(origin.x, c1x, c2x, targetEntry.x, t),
    y: cubicAt(origin.y, c1y, c2y, targetEntry.y, t),
  };
}

/**
 * Self-contained preallocated controller + Canvas 2D renderer for
 * "The Little Messengers" — emerging from a Stargazer stamen, swirling
 * along a fluid champagne light ribbon, assembling into HandDrawnHeart's exact
 * outline, and transferring luminosity into the native crimson heart.
 */
export class HeartSwarmReveal {
  private started = false;
  private completed = false;
  private nativeHeartTriggered = false;
  private elapsedSec = 0;
  private totalDurationSec = SWARM_TOTAL_DURATION_SEC;
  private reducedMotion = false;
  private particleCount = MAX_SWARM_PARTICLES;

  private viewportWidth = 390;
  private viewportHeight = 844;
  private origin: Point2D = { x: 200, y: 310 };
  private heartCenter: Point2D = { x: 195, y: 740 };
  private heartEntry: Point2D = { x: 195, y: 732 };

  // Preallocated per-particle static traits (seeded deterministically)
  private readonly pTargetU = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pReleaseDelay = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pSpeedMul = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pTurbulenceAmp = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pTurbulenceFreq = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pPhase = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pWanderOutlier = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pSize = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pTone = new Uint8Array(MAX_SWARM_PARTICLES); // 0=champagne, 1=ivory, 2=rose
  private readonly pCloudAngle = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly pCloudDist = new Float32Array(MAX_SWARM_PARTICLES);

  // Preallocated scratch buffers (zero heap allocation per frame)
  private readonly curX = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly curY = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly curAlpha = new Float32Array(MAX_SWARM_PARTICLES);
  private readonly outlineX = new Float32Array(OUTLINE_SAMPLES);
  private readonly outlineY = new Float32Array(OUTLINE_SAMPLES);
  private readonly jRibbonX = new Float32Array(JOURNEY_RIBBON_POINTS);
  private readonly jRibbonY = new Float32Array(JOURNEY_RIBBON_POINTS);
  private readonly hRibbonX = new Float32Array(HEART_RIBBON_POINTS);
  private readonly hRibbonY = new Float32Array(HEART_RIBBON_POINTS);

  private activeParticleRenderCount = 0;

  constructor() {
    let seed = 4192837;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < MAX_SWARM_PARTICLES; i++) {
      // Distribute evenly around heart perimeter with tiny organic jitter
      this.pTargetU[i] = clamp01((i + 0.15 + rand() * 0.7) / MAX_SWARM_PARTICLES);
      this.pReleaseDelay[i] = Math.pow(i / MAX_SWARM_PARTICLES, 0.85) * 0.24;
      this.pSpeedMul[i] = 0.88 + rand() * 0.26;
      this.pTurbulenceAmp[i] = 10 + rand() * 18;
      this.pTurbulenceFreq[i] = 2.1 + rand() * 2.2;
      this.pPhase[i] = rand() * Math.PI * 2;
      // 15% of messengers wander slightly outward mid-flight before rejoining
      this.pWanderOutlier[i] = i % 7 === 0 ? 18 + rand() * 16 : 0;
      this.pSize[i] = 1.05 + rand() * 1.15;
      const roll = rand();
      this.pTone[i] = roll < 0.56 ? 0 : roll < 0.86 ? 1 : 2;
      this.pCloudAngle[i] = rand() * Math.PI * 2;
      this.pCloudDist[i] = 14 + rand() * 24;
    }
  }

  public start(
    viewportWidth: number,
    viewportHeight: number,
    heartCenter: Point2D,
    reducedMotion: boolean
  ): void {
    if (this.started) return;
    this.started = true;
    this.completed = false;
    this.nativeHeartTriggered = false;
    this.elapsedSec = 0;
    this.reducedMotion = reducedMotion;
    this.totalDurationSec = reducedMotion
      ? SWARM_REDUCED_DURATION_SEC
      : SWARM_TOTAL_DURATION_SEC;
    this.particleCount =
      reducedMotion
        ? 24
        : viewportWidth < 500
          ? 48
          : MAX_SWARM_PARTICLES;
    this.updateTargets(viewportWidth, viewportHeight, heartCenter);
  }

  public updateTargets(
    viewportWidth: number,
    viewportHeight: number,
    heartCenter: Point2D
  ): void {
    this.viewportWidth = Math.max(1, viewportWidth);
    this.viewportHeight = Math.max(1, viewportHeight);
    this.heartCenter = { x: heartCenter.x, y: heartCenter.y };
    this.origin = computeBouquetStamenOrigin(this.viewportWidth, this.viewportHeight);
    this.heartEntry = evaluateHeartOutlinePixel(this.heartCenter, this.viewportWidth, 0);

    for (let i = 0; i < MAX_SWARM_PARTICLES; i++) {
      const pt = evaluateHeartOutlinePixel(
        this.heartCenter,
        this.viewportWidth,
        this.pTargetU[i]
      );
      this.outlineX[i] = pt.x;
      this.outlineY[i] = pt.y;
    }
  }

  public isActive(): boolean {
    return this.started && !this.completed;
  }

  public isCompleted(): boolean {
    return this.completed;
  }

  public hasTriggeredNativeHeart(): boolean {
    return this.nativeHeartTriggered;
  }

  public getPhase(): HeartSwarmPhase {
    if (!this.started) return "idle";
    if (this.completed) return "complete";
    const p = this.elapsedSec / this.totalDurationSec;
    if (p < 0.12) return "source";
    if (p < 0.28) return "awakening";
    if (p < 0.53) return "journey";
    if (p < 0.84) return "forming";
    return "handoff";
  }

  public getSnapshot(): HeartSwarmDebugSnapshot {
    const p = clamp01(this.elapsedSec / this.totalDurationSec);
    return {
      phase: this.getPhase(),
      elapsedSec: this.elapsedSec,
      progress: p,
      sourceOrigin: { ...this.origin },
      heartCenter: { ...this.heartCenter },
      ribbonHead: this.reducedMotion ? p : easeInOutCubic(windowRange(p, 0.5, 0.84)),
      nativeHeartTriggered: this.nativeHeartTriggered,
      activeParticles: this.activeParticleRenderCount,
      completed: this.completed,
    };
  }

  /**
   * Advances simulation by `dtSec` and returns `true` on the exact frame where
   * HandDrawnHeart should transition into view (Act 5 handoff).
   */
  public step(dtSec: number): boolean {
    if (!this.started || this.completed) return false;
    this.elapsedSec = Math.min(this.totalDurationSec, this.elapsedSec + Math.max(0, dtSec));

    const p = clamp01(this.elapsedSec / this.totalDurationSec);
    const shouldTriggerHeart =
      !this.nativeHeartTriggered && (this.reducedMotion ? p >= 0.45 : p >= 0.82);

    let triggerNow = false;
    if (shouldTriggerHeart) {
      this.nativeHeartTriggered = true;
      triggerNow = true;
    }

    if (this.reducedMotion) {
      const fade = Math.sin(p * Math.PI);
      let activeCount = 0;
      for (let i = 0; i < this.particleCount; i++) {
        this.curX[i] = this.outlineX[i];
        this.curY[i] = this.outlineY[i];
        this.curAlpha[i] = fade * 0.72;
        if (fade > 0.01) activeCount++;
      }
      this.activeParticleRenderCount = activeCount;
      if (this.elapsedSec >= this.totalDurationSec) {
        this.completed = true;
      }
      return triggerNow;
    }

    // Continuous Act 1..5 normalized timeline (4.65s):
    // Act 1 Source:     0.00 -> 0.12 (0..550ms)
    // Act 2 Awakening:  0.10 -> 0.28 (465..1300ms)
    // Act 3 Journey:    0.24 -> 0.53 (1115..2460ms)
    // Act 4 Forming:    0.50 -> 0.84 (2325..3900ms)
    // Act 5 Handoff:    0.82 -> 1.00 (3815..4650ms)
    const swarmOutFade = 1 - easeInOutCubic(windowRange(p, 0.86, 1.0));
    const formProgress = easeInOutCubic(windowRange(p, 0.52, 0.84));
    const outlinePulse = Math.sin(windowRange(p, 0.78, 0.9) * Math.PI);

    let visibleParticles = 0;

    for (let i = 0; i < this.particleCount; i++) {
      const releaseP = clamp01(p - this.pReleaseDelay[i]);
      if (releaseP <= 0.005) {
        this.curAlpha[i] = 0;
        continue;
      }

      // 1. Flight along curved path (staggered speeds across Acts 2..3 -> converges at heart entry)
      const flightWindow = windowRange(p, 0.1 + this.pReleaseDelay[i] * 0.45, 0.58);
      const flightT = easeInOutCubic(clamp01(flightWindow * this.pSpeedMul[i]));
      const jPt = evaluateSwarmJourneyPoint(
        this.origin,
        this.heartEntry,
        flightT,
        this.viewportWidth
      );

      // Soft breeze turbulence during awakening & journey -> settles smoothly to zero on heart outline
      const turbEnvelope =
        Math.sin(clamp01(windowRange(p, 0.08, 0.72)) * Math.PI) * (1 - formProgress);
      const swayX =
        Math.sin(this.elapsedSec * this.pTurbulenceFreq[i] + this.pPhase[i]) *
        this.pTurbulenceAmp[i] *
        turbEnvelope;
      const swayY =
        Math.cos(this.elapsedSec * this.pTurbulenceFreq[i] * 0.82 + this.pPhase[i] * 1.3) *
        this.pTurbulenceAmp[i] *
        0.75 *
        turbEnvelope;
      const outlierBoost =
        Math.sin(clamp01(windowRange(p, 0.16, 0.62)) * Math.PI) * this.pWanderOutlier[i];

      // 2. Act 4: Soft heart cloud gather -> crisp HandDrawnHeart perimeter assembly
      const cloudFade = Math.sin(clamp01(windowRange(p, 0.46, 0.74)) * Math.PI);
      const gatherX =
        this.heartCenter.x +
        Math.cos(this.pCloudAngle[i] + this.elapsedSec * 0.55) * this.pCloudDist[i] * cloudFade;
      const gatherY =
        this.heartCenter.y +
        Math.sin(this.pCloudAngle[i] + this.elapsedSec * 0.55) * this.pCloudDist[i] * 0.85 * cloudFade;

      const preFormX = lerp(jPt.x + swayX + outlierBoost * Math.cos(this.pPhase[i]), gatherX, windowRange(p, 0.46, 0.62) * 0.65);
      const preFormY = lerp(jPt.y + swayY + outlierBoost * Math.sin(this.pPhase[i]), gatherY, windowRange(p, 0.46, 0.62) * 0.65);

      this.curX[i] = lerp(preFormX, this.outlineX[i], formProgress);
      this.curY[i] = lerp(preFormY, this.outlineY[i], formProgress);

      const entryAlpha = easeOutCubic(windowRange(releaseP, 0, 0.09));
      const twinkle = 0.68 + 0.32 * Math.sin(this.elapsedSec * 4.2 + this.pPhase[i]);
      const baseAlpha =
        entryAlpha *
        twinkle *
        (0.65 + 0.35 * formProgress + 0.25 * outlinePulse) *
        swarmOutFade;

      this.curAlpha[i] = clamp01(baseAlpha);
      if (this.curAlpha[i] > 0.01) visibleParticles++;
    }

    this.activeParticleRenderCount = visibleParticles;
    if (this.elapsedSec >= this.totalDurationSec) {
      this.completed = true;
    }

    return triggerNow;
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.started || this.completed) return;

    const p = clamp01(this.elapsedSec / this.totalDurationSec);
    const overallFade = 1 - easeInOutCubic(windowRange(p, 0.85, 1.0));
    if (overallFade <= 0.004) return;

    if (!this.reducedMotion) {
      // 1. Act 1 Source Spark glowing at the actual hero Stargazer stamen
      const sourceWave = Math.sin(windowRange(p, 0.0, 0.26) * Math.PI);
      const sourceAlpha = sourceWave * 0.96 * overallFade;
      if (sourceAlpha > 0.01) {
        const sparkR = lerp(9, 24, sourceWave);
        drawGlowSprite(ctx, "pinpoint", this.origin.x, this.origin.y, sparkR, sourceAlpha);
      }

      // 2. Flowing Champagne Light Ribbon along Journey curve (Acts 2..4)
      const jHead = easeInOutCubic(windowRange(p, 0.14, 0.56));
      const jTail = easeInOutCubic(windowRange(p, 0.48, 0.78));
      const jRibbonVis = (1 - jTail) * smoothAlpha(p, 0.14, 0.24) * overallFade;

      if (jHead > jTail + 0.02 && jRibbonVis > 0.01) {
        for (let s = 0; s < JOURNEY_RIBBON_POINTS; s++) {
          const u = lerp(jTail, jHead, s / (JOURNEY_RIBBON_POINTS - 1));
          const pt = evaluateSwarmJourneyPoint(
            this.origin,
            this.heartEntry,
            u,
            this.viewportWidth
          );
          this.jRibbonX[s] = pt.x;
          this.jRibbonY[s] = pt.y;
        }
        this.strokeChampagneRibbon(
          ctx,
          this.jRibbonX,
          this.jRibbonY,
          JOURNEY_RIBBON_POINTS,
          0.52 * jRibbonVis
        );
      }

      // 3. Flowing Light Ribbon tracing the HandDrawnHeart perimeter (Act 4 -> Handoff)
      const hHead = easeInOutCubic(windowRange(p, 0.52, 0.83));
      const hTail = easeInOutCubic(windowRange(p, 0.82, 0.97));
      const hVis = (0.58 + 0.42 * Math.sin(windowRange(p, 0.76, 0.9) * Math.PI)) * overallFade;

      if (hHead > hTail + 0.01 && hVis > 0.01) {
        for (let s = 0; s < HEART_RIBBON_POINTS; s++) {
          const u = lerp(hTail, hHead, s / (HEART_RIBBON_POINTS - 1));
          const pt = evaluateHeartOutlinePixel(
            this.heartCenter,
            this.viewportWidth,
            u
          );
          this.hRibbonX[s] = pt.x;
          this.hRibbonY[s] = pt.y;
        }
        // Shift warm champagne gently toward rose-crimson during Act 5 crimson handoff
        const crimsonMix = clamp01(windowRange(p, 0.8, 0.96));
        this.strokeHeartOutlineRibbon(
          ctx,
          this.hRibbonX,
          this.hRibbonY,
          HEART_RIBBON_POINTS,
          0.56 * hVis,
          crimsonMix
        );
      }
    }

    // 4. Individual Messenger Particles (champagne, warm white & subtle rose)
    const crimsonShift = clamp01(windowRange(p, 0.8, 0.96));
    for (let i = 0; i < this.particleCount; i++) {
      const a = this.curAlpha[i];
      if (a <= 0.01) continue;
      const tone: GlowTone =
        crimsonShift > 0.45 && this.pTone[i] !== 1
          ? "rose"
          : this.pTone[i] === 0
            ? "champagne"
            : this.pTone[i] === 1
              ? "ivory"
              : "rose";
      const radius = this.pSize[i] * (this.pTone[i] === 1 ? 3.2 : 3.6);
      drawGlowSprite(ctx, tone, this.curX[i], this.curY[i], radius, a);
    }
  }

  private strokeChampagneRibbon(
    ctx: CanvasRenderingContext2D,
    xs: Float32Array,
    ys: Float32Array,
    count: number,
    alpha: number
  ): void {
    const tailX = xs[0];
    const tailY = ys[0];
    const headX = xs[count - 1];
    const headY = ys[count - 1];

    const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    grad.addColorStop(0, `rgba(232, 211, 180, ${alpha * 0.08})`);
    grad.addColorStop(0.65, `rgba(232, 211, 180, ${alpha * 0.62})`);
    grad.addColorStop(1, `rgba(245, 237, 228, ${alpha})`);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    for (let i = 1; i < count - 1; i++) {
      ctx.quadraticCurveTo(
        xs[i],
        ys[i],
        (xs[i] + xs[i + 1]) * 0.5,
        (ys[i] + ys[i + 1]) * 0.5
      );
    }
    ctx.lineTo(headX, headY);

    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 250, 244, ${alpha * 0.55})`;
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.restore();
  }

  private strokeHeartOutlineRibbon(
    ctx: CanvasRenderingContext2D,
    xs: Float32Array,
    ys: Float32Array,
    count: number,
    alpha: number,
    crimsonMix: number
  ): void {
    const rOuter = Math.round(lerp(232, 178, crimsonMix));
    const gOuter = Math.round(lerp(211, 31, crimsonMix));
    const bOuter = Math.round(lerp(180, 59, crimsonMix));

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < count - 1; i++) {
      ctx.quadraticCurveTo(
        xs[i],
        ys[i],
        (xs[i] + xs[i + 1]) * 0.5,
        (ys[i] + ys[i + 1]) * 0.5
      );
    }
    ctx.lineTo(xs[count - 1], ys[count - 1]);

    ctx.strokeStyle = `rgba(${rOuter}, ${gOuter}, ${bOuter}, ${alpha * 0.45})`;
    ctx.lineWidth = 3.0;
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 244, 232, ${alpha * (0.72 - 0.35 * crimsonMix)})`;
    ctx.lineWidth = 1.05;
    ctx.stroke();
    ctx.restore();
  }

  public reset(): void {
    this.started = false;
    this.completed = false;
    this.nativeHeartTriggered = false;
    this.elapsedSec = 0;
    this.activeParticleRenderCount = 0;
  }
}

function smoothAlpha(x: number, edge0: number, edge1: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
