const IDLE_TRAIL_CAPACITY = 44;
const JOURNEY_CAPACITY = 240;
const TRAJ_DUST_CAPACITY = 140;
const FILAMENT_POINTS = 42;
const AMBIENT_MOTES_CAPACITY = 30;
const BLOOM_SCATTER_CAPACITY = 96;
const FALLBACK_STARS_COUNT = 88;

export interface ConvergenceTimelineState {
  /** Phase 0 universe entrance visibility [0..1]. */
  reveal: number;
  /** Subtle central breath pulse [0..1]. */
  breath: number;
  /** Visibility / awakening of the gravitational thread connecting the two stars [0..1]. */
  threadAwakening: number;
  /** Overall normalized convergence progression [0..1]. */
  convergeProgress: number;
  /** Act I — Universe acknowledgement & idle pause [0..1]. */
  ackProgress?: number;
  /** Act II — Star A independent sweeping journey [0..1]. */
  starAProgress?: number;
  /** Act III — Star B asymmetrical answering journey [0..1]. */
  starBProgress?: number;
  /** Act IV — Controlled asymmetrical intertwining orbit around center [0..1]. */
  weaveProgress?: number;
  /** Act V — Recognition pause & luminous surge along both woven trails [0..1]. */
  recognitionPulse?: number;
  /** Act VI — Final glide of both stars into fusion point [0..1]. */
  mergeProgress?: number;
  /** Act VI central layered stellar bloom intensity [0..1]. */
  bloomIntensity: number;
  /** Act VII inward contraction & background fade [0..1]. */
  collapseProgress: number;
  /** Final centered single point of light dimming to black [0..1]. */
  pinpointFade: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function cubicBezier1D(p0: number, c1: number, c2: number, p1: number, t: number): number {
  const m = 1 - t;
  return (
    m * m * m * p0 +
    3 * m * m * t * c1 +
    3 * m * t * t * c2 +
    t * t * t * p1
  );
}

/**
 * Orchestrates The First Convergence — The Weaving of Two Worlds across 7 Acts:
 * - Pre-touch Idle: Two unmistakable distant stars drifting gracefully with a whisper filament.
 * - Act I (Acknowledgement): Touch stillness beat; ambient cosmos & Orb respond.
 * - Act II (The First Journey): Star A explores a wide upper sweeping curve, leaving persistent light & dust.
 * - Act III (The Answer): Star B answers along an asymmetrical lower-left crescent toward Star A's wake.
 * - Act IV (The Weaving): Both paths illuminate from behind & weave once around a tilted gravitational center.
 * - Act V (The Recognition): Both stars pause close across center while twin light waves surge down both paths to meet.
 * - Act VI (Something New Is Born): Crisp 5-layer stellar birth (sharp ivory core, champagne corona, pinpoint sparks, rose halo, pressure whisper).
 * - Act VII (Silence): Calm inward drift, trail fade, lone centered warm-ivory star point -> black.
 */
export class ConvergenceParticles {
  private width = 0;
  private height = 0;
  private reducedMotion = false;
  private useFallbackBackdrop = false;

  private simTime = 0;
  private idleTime = 0;
  private bloomSpawned = false;
  private shockwaveRadius = 0;
  private shockwaveActive = false;

  // Star A & Star B current coordinates + anchored Act II/III origins
  private starAx = 0;
  private starAy = 0;
  private starBx = 0;
  private starBy = 0;

  private startAnchorCapturedA = false;
  private startAnchorAx = 0;
  private startAnchorAy = 0;
  private startAnchorCapturedB = false;
  private startAnchorBx = 0;
  private startAnchorBy = 0;

  // Analytical substep tracking so trails are always smooth splines regardless of frame rate
  private lastU = 0;
  private lastV = 0;
  private lastW = 0;
  private lastM = 0;

  // Short fading idle wake buffers (used before post-touch journeys begin)
  private idleAx = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleAy = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleAAlpha = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleAHead = 0;
  private idleACount = 0;

  private idleBx = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleBy = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleBAlpha = new Float32Array(IDLE_TRAIL_CAPACITY);
  private idleBHead = 0;
  private idleBCount = 0;
  private idleSampleAccum = 0;

  // Persistent ritual journey buffers spanning Acts II -> VI (tail glows & carries recognition wave!)
  private journeyAx = new Float32Array(JOURNEY_CAPACITY);
  private journeyAy = new Float32Array(JOURNEY_CAPACITY);
  private journeyACount = 0;

  private journeyBx = new Float32Array(JOURNEY_CAPACITY);
  private journeyBy = new Float32Array(JOURNEY_CAPACITY);
  private journeyBCount = 0;

  // Fine individual stardust breadcrumbs shed gently along Star A & Star B journeys
  private dustX = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustY = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustVx = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustVy = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustAge = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustLife = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustSize = new Float32Array(TRAJ_DUST_CAPACITY);
  private dustTone = new Uint8Array(TRAJ_DUST_CAPACITY); // 0=ivory, 1=champagne, 2=rose
  private dustHead = 0;
  private dustAccum = 0;

  // Pre-allocated S-curve gravitational filament vertices
  private filX = new Float32Array(FILAMENT_POINTS);
  private filY = new Float32Array(FILAMENT_POINTS);

  // Ambient stardust responding to touch & Star A/B passing wake
  private ambAngle = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambDist = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambSize = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambLife = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambAge = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambTone = new Uint8Array(AMBIENT_MOTES_CAPACITY);

  // Act VI luminous stardust bloom -> Act VII inward contraction
  private bloomX = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomY = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVx = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVy = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomSize = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomTone = new Uint8Array(BLOOM_SCATTER_CAPACITY);

  // WebGL2 fallback starfield (illuminates softly near Star A/B wakes and Act I wave)
  private fbX = new Float32Array(FALLBACK_STARS_COUNT);
  private fbY = new Float32Array(FALLBACK_STARS_COUNT);
  private fbSize = new Float32Array(FALLBACK_STARS_COUNT);
  private fbPhase = new Float32Array(FALLBACK_STARS_COUNT);
  private fbTone = new Uint8Array(FALLBACK_STARS_COUNT);

  // Scalar scratch output for zero-allocation path evaluation
  private evalOutAx = 0;
  private evalOutAy = 0;
  private evalOutBx = 0;
  private evalOutBy = 0;

  constructor(width: number, height: number, reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    this.resize(width, height);
    this.seedAmbientMotes();
    this.seedFallbackStars();
  }

  public setFallbackBackdrop(enabled: boolean): void {
    this.useFallbackBackdrop = enabled;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  private seedFallbackStars(): void {
    for (let i = 0; i < FALLBACK_STARS_COUNT; i++) {
      this.fbX[i] = Math.random();
      this.fbY[i] = Math.random();
      this.fbSize[i] = 0.65 + Math.random() * 1.25;
      this.fbPhase[i] = Math.random() * Math.PI * 2;
      const roll = Math.random();
      this.fbTone[i] = roll < 0.56 ? 0 : roll < 0.9 ? 1 : 2;
    }
  }

  private seedAmbientMotes(): void {
    const count = this.reducedMotion ? 10 : AMBIENT_MOTES_CAPACITY;
    for (let i = 0; i < count; i++) {
      this.resetAmbientMote(i, Math.random());
    }
  }

  private resetAmbientMote(index: number, initialFraction = 0): void {
    this.ambAngle[index] = Math.random() * Math.PI * 2;
    this.ambDist[index] = 0.14 + Math.random() * 0.34;
    this.ambSize[index] = 0.65 + Math.random() * 0.9;
    this.ambLife[index] = 4.2 + Math.random() * 4.2;
    this.ambAge[index] = this.ambLife[index] * initialFraction;
    const roll = Math.random();
    this.ambTone[index] = roll < 0.52 ? 0 : roll < 0.86 ? 1 : 2;
  }

  private pushIdlePoint(star: "A" | "B", x: number, y: number): void {
    if (star === "A") {
      this.idleAx[this.idleAHead] = x;
      this.idleAy[this.idleAHead] = y;
      this.idleAAlpha[this.idleAHead] = 1;
      this.idleAHead = (this.idleAHead + 1) % IDLE_TRAIL_CAPACITY;
      if (this.idleACount < IDLE_TRAIL_CAPACITY) this.idleACount++;
    } else {
      this.idleBx[this.idleBHead] = x;
      this.idleBy[this.idleBHead] = y;
      this.idleBAlpha[this.idleBHead] = 1;
      this.idleBHead = (this.idleBHead + 1) % IDLE_TRAIL_CAPACITY;
      if (this.idleBCount < IDLE_TRAIL_CAPACITY) this.idleBCount++;
    }
  }

  private pushJourneyPoint(star: "A" | "B", x: number, y: number): void {
    if (star === "A") {
      if (this.journeyACount === 0) {
        this.journeyAx[0] = x;
        this.journeyAy[0] = y;
        this.journeyACount = 1;
        return;
      }
      const prevX = this.journeyAx[this.journeyACount - 1];
      const prevY = this.journeyAy[this.journeyACount - 1];
      if (Math.hypot(x - prevX, y - prevY) < 2.2) return;
      if (this.journeyACount < JOURNEY_CAPACITY) {
        this.journeyAx[this.journeyACount] = x;
        this.journeyAy[this.journeyACount] = y;
        this.journeyACount++;
      } else {
        // Compress tail slots smoothly in-place without allocation if buffer fills
        this.journeyAx[JOURNEY_CAPACITY - 1] = x;
        this.journeyAy[JOURNEY_CAPACITY - 1] = y;
      }
    } else {
      if (this.journeyBCount === 0) {
        this.journeyBx[0] = x;
        this.journeyBy[0] = y;
        this.journeyBCount = 1;
        return;
      }
      const prevX = this.journeyBx[this.journeyBCount - 1];
      const prevY = this.journeyBy[this.journeyBCount - 1];
      if (Math.hypot(x - prevX, y - prevY) < 2.2) return;
      if (this.journeyBCount < JOURNEY_CAPACITY) {
        this.journeyBx[this.journeyBCount] = x;
        this.journeyBy[this.journeyBCount] = y;
        this.journeyBCount++;
      } else {
        this.journeyBx[JOURNEY_CAPACITY - 1] = x;
        this.journeyBy[JOURNEY_CAPACITY - 1] = y;
      }
    }
  }

  private spawnJourneyDust(x: number, y: number, star: "A" | "B"): void {
    const idx = this.dustHead;
    this.dustHead = (this.dustHead + 1) % TRAJ_DUST_CAPACITY;
    const ang = Math.random() * Math.PI * 2;
    const spd = 4 + Math.random() * 11;
    this.dustX[idx] = x + (Math.random() - 0.5) * 4;
    this.dustY[idx] = y + (Math.random() - 0.5) * 4;
    this.dustVx[idx] = Math.cos(ang) * spd;
    this.dustVy[idx] = Math.sin(ang) * spd;
    this.dustAge[idx] = 0;
    this.dustLife[idx] = 1.9 + Math.random() * 1.9;
    this.dustSize[idx] = 0.55 + Math.random() * 0.75;
    this.dustTone[idx] = star === "A" ? (Math.random() < 0.65 ? 0 : 1) : Math.random() < 0.55 ? 2 : 1;
  }

  private computeIdleStarPosition(star: "A" | "B", timeSec: number): [number, number] {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const isPortrait = this.height > this.width;

    const anchorOffsetX = isPortrait ? this.width * 0.265 : Math.min(this.width * 0.27, 340);
    const anchorOffsetY = isPortrait ? this.height * 0.265 : Math.min(this.height * 0.22, 195);

    const driftX = isPortrait ? this.width * 0.068 : Math.min(this.width * 0.055, 76);
    const driftY = isPortrait ? this.height * 0.048 : Math.min(this.height * 0.06, 62);

    const tugWave = 0.5 - 0.5 * Math.cos(timeSec * 0.58);
    const partialApproach = Math.pow(tugWave, 2.4) * (this.reducedMotion ? 0.08 : 0.14);

    if (star === "A") {
      const homeX = cx - anchorOffsetX;
      const homeY = cy - anchorOffsetY;
      const t = timeSec * 0.32;
      const ox = Math.cos(t) * driftX + Math.sin(t * 0.5) * (driftX * 0.2);
      const oy = Math.sin(t) * driftY - Math.cos(t * 0.65) * (driftY * 0.18);
      return [
        lerp(homeX + ox, cx - anchorOffsetX * 0.52, partialApproach),
        lerp(homeY + oy, cy - anchorOffsetY * 0.44, partialApproach),
      ];
    }

    const homeX = cx + anchorOffsetX;
    const homeY = cy + anchorOffsetY;
    const t = timeSec * 0.27 + Math.PI;
    const ox = Math.cos(t) * (driftX * 0.94) - Math.sin(t * 0.55) * (driftX * 0.18);
    const oy = Math.sin(t) * (driftY * 1.02) + Math.cos(t * 0.62) * (driftY * 0.18);
    return [
      lerp(homeX + ox, cx + anchorOffsetX * 0.52, partialApproach),
      lerp(homeY + oy, cy + anchorOffsetY * 0.44, partialApproach),
    ];
  }

  /**
   * Evaluates Star A's independent sweeping trajectory (Act II: u in [0, 1]) into
   * scratch fields `(evalOutAx, evalOutAy)`. Two C1-stitched cubic Beziers carry
   * Star A across the upper-right sky before curling calmly toward the central threshold.
   */
  private evalStarAAct2(u: number): [number, number] {
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const isPortrait = h > w;

    const p0x = this.startAnchorCapturedA ? this.startAnchorAx : cx - w * 0.265;
    const p0y = this.startAnchorCapturedA ? this.startAnchorAy : cy - h * 0.265;

    const swingW = isPortrait ? w * 0.3 : Math.min(w * 0.25, 310);
    const upperY = isPortrait ? h * 0.15 : Math.max(h * 0.15, cy - 235);
    const midRightX = cx + swingW;
    const midRightY = isPortrait ? h * 0.33 : Math.max(h * 0.28, cy - 110);

    // Arrival at 4:30 o'clock moving down-left (exact clockwise weave tangent!)
    const spreadX = isPortrait ? w * 0.16 : Math.min(w * 0.11, 130);
    const spreadY = isPortrait ? h * 0.04 : Math.min(h * 0.055, 44);
    const endX = cx + spreadX;
    const endY = cy + spreadY;

    // Monotone smooth Segment 1 (u: 0 -> 0.58) & Segment 2 (u: 0.58 -> 1.0)
    const c1x = lerp(p0x, cx + swingW * 0.42, 0.72);
    const c1y = upperY * 0.94;
    const c2x = midRightX * 0.99;
    const c2y = lerp(upperY, midRightY, 0.42);
    const p1x = midRightX;
    const p1y = midRightY;

    // Exact C1 tangent reflection from Segment 1 into Segment 2
    const k = 0.42 / 0.58;
    const c3x = p1x + (p1x - c2x) * k;
    const c3y = p1y + (p1y - c2y) * k;
    const c4x = endX + (isPortrait ? w * 0.068 : Math.min(w * 0.045, 52));
    const c4y = endY - (isPortrait ? h * 0.042 : Math.min(h * 0.05, 38));

    const cu = clamp01(u);
    if (cu <= 0.58) {
      const t = cu / 0.58;
      return [
        cubicBezier1D(p0x, c1x, c2x, p1x, t),
        cubicBezier1D(p0y, c1y, c2y, p1y, t),
      ];
    }
    const t = (cu - 0.58) / 0.42;
    return [
      cubicBezier1D(p1x, c3x, c4x, endX, t),
      cubicBezier1D(p1y, c3y, c4y, endY, t),
    ];
  }

  /**
   * Evaluates Star B's asymmetrical answering trajectory (Act III: v in [0, 1]).
   * Sweeps across the lower sky toward the left twilight meridian, rising smoothly
   * opposite Star A's settlement threshold.
   */
  private evalStarBAct3(v: number): [number, number] {
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const isPortrait = h > w;

    const p0x = this.startAnchorCapturedB ? this.startAnchorBx : cx + w * 0.265;
    const p0y = this.startAnchorCapturedB ? this.startAnchorBy : cy + h * 0.265;

    const swingW = isPortrait ? w * 0.275 : Math.min(w * 0.23, 290);
    const lowY = isPortrait ? h * 0.83 : Math.min(h * 0.85, cy + 240);
    const midLeftX = cx - swingW;
    const midLeftY = isPortrait ? h * 0.62 : Math.min(h * 0.68, cy + 95);

    // Arrival at 10:30 o'clock moving up-right (exact opposing clockwise weave tangent!)
    const spreadX = isPortrait ? w * 0.16 : Math.min(w * 0.11, 130);
    const spreadY = isPortrait ? h * 0.04 : Math.min(h * 0.055, 44);
    const endX = cx - spreadX;
    const endY = cy - spreadY;

    const c1x = lerp(p0x, cx - swingW * 0.28, 0.65);
    const c1y = lowY * 1.0;
    const c2x = midLeftX * 0.96;
    const c2y = lerp(lowY, midLeftY, 0.55);
    const p1x = midLeftX;
    const p1y = midLeftY;

    const k = 0.44 / 0.56;
    const c3x = p1x + (p1x - c2x) * k;
    const c3y = p1y + (p1y - c2y) * k;
    const c4x = endX - (isPortrait ? w * 0.062 : Math.min(w * 0.042, 48));
    const c4y = endY + (isPortrait ? h * 0.036 : Math.min(h * 0.045, 34));

    const cv = clamp01(v);
    if (cv <= 0.56) {
      const t = cv / 0.56;
      return [
        cubicBezier1D(p0x, c1x, c2x, p1x, t),
        cubicBezier1D(p0y, c1y, c2y, p1y, t),
      ];
    }
    const t = (cv - 0.56) / 0.44;
    return [
      cubicBezier1D(p1x, c3x, c4x, endX, t),
      cubicBezier1D(p1y, c3y, c4y, endY, t),
    ];
  }

  /**
   * Computes exact Star A & Star B coordinates across Acts I..VI into `evalOut*` fields
   * without allocating heap arrays.
   */
  private evalRitualCoordinates(
    u: number,
    v: number,
    w: number,
    m: number,
    cx: number,
    cy: number,
    minDim: number
  ): void {
    const [a2x, a2y] = this.evalStarAAct2(u);
    const [b3x, b3y] = this.evalStarBAct3(v);

    if (w <= 0.0001 && m <= 0.0001) {
      this.evalOutAx = a2x;
      this.evalOutAy = a2y;
      this.evalOutBx = b3x;
      this.evalOutBy = b3y;
      return;
    }

    // End points of Act II & Act III define the weave's opening opposing vector
    const [aEndX, aEndY] = this.evalStarAAct2(1);
    const [bEndX, bEndY] = this.evalStarBAct3(1);
    const baseDx = aEndX - cx;
    const baseDy = aEndY - cy;
    const baseR = Math.max(12, Math.hypot(baseDx, baseDy));
    const baseThetaA = Math.atan2(baseDy, baseDx);
    const baseThetaB = Math.atan2(bEndY - cy, bEndX - cx);

    // One tilted, asymmetrical, organically tightening weave (~210 deg) leaving both stars clearly separate at w=1
    const cw = clamp01(w);
    const cm = clamp01(m);
    const smoothW = cw * cw * (3 - 2 * cw);
    const recogGapR = Math.max(22, minDim * 0.088);
    const weaveR = lerp(baseR, recogGapR, smoothW) * (1 - cm);

    // Subtle organic breathing & smooth inward logarithmic curl into fusion
    const sweepAng =
      cw * Math.PI * (this.reducedMotion ? 0.65 : 1.16) +
      cm * Math.PI * (this.reducedMotion ? 0.28 : 0.72);
    const asymA = Math.sin(cw * Math.PI * 2) * 0.14;
    const asymB = Math.sin(cw * Math.PI * 2 + 0.7) * 0.11;

    // Subtle elliptical tilt only once moving smoothly away from (aEnd, bEnd)
    const tiltMulA = lerp(1.0, 1.15 - 0.18 * Math.sin(cw * Math.PI), smoothW);
    const tiltMulB = lerp(1.0, 0.88 + 0.16 * Math.sin(cw * Math.PI), smoothW);

    const angA = baseThetaA + sweepAng + asymA;
    const angB = baseThetaB + sweepAng - asymB;

    const wxA = cx + Math.cos(angA) * weaveR * tiltMulA;
    const wyA = cy + Math.sin(angA) * weaveR * (2 - tiltMulA);
    const wxB = cx + Math.cos(angB) * weaveR * tiltMulB;
    const wyB = cy + Math.sin(angB) * weaveR * (2 - tiltMulB);

    this.evalOutAx = u < 0.999 ? a2x : wxA;
    this.evalOutAy = u < 0.999 ? a2y : wyA;
    this.evalOutBx = v < 0.999 ? b3x : wxB;
    this.evalOutBy = v < 0.999 ? b3y : wyB;
  }

  public triggerConvergenceBloom(): void {
    if (this.bloomSpawned) return;
    this.bloomSpawned = true;
    this.shockwaveActive = true;
    this.shockwaveRadius = 6;

    const minDim = Math.min(this.width, this.height);
    const maxDim = Math.max(this.width, this.height);
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const count = this.reducedMotion ? 28 : BLOOM_SCATTER_CAPACITY;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const layerTier = i % 3;
      const baseSpd = layerTier === 0 ? 0.12 : layerTier === 1 ? 0.22 : 0.34;
      const speed =
        (this.reducedMotion ? 22 : 36) +
        Math.random() * lerp(minDim, maxDim, 0.32) * baseSpd;
      this.bloomX[i] = cx + Math.cos(ang) * 3;
      this.bloomY[i] = cy + Math.sin(ang) * 3;
      this.bloomVx[i] = Math.cos(ang) * speed;
      this.bloomVy[i] = Math.sin(ang) * speed;
      this.bloomSize[i] = layerTier === 2 ? 0.5 + Math.random() * 0.6 : 0.7 + Math.random() * 0.95;
      const roll = Math.random();
      this.bloomTone[i] = roll < 0.56 ? 0 : roll < 0.88 ? 1 : 2;
    }
  }

  public stepAndRender(
    ctx: CanvasRenderingContext2D,
    dt: number,
    state: ConvergenceTimelineState
  ): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const minDim = Math.min(this.width, this.height);
    const fadeOutFinal = 1 - state.pinpointFade;

    this.simTime += dt * (this.reducedMotion ? 0.28 : 1.0);

    const ack = clamp01(state.ackProgress ?? 0);
    const hasRitualDriver =
      state.ackProgress !== undefined ||
      state.starAProgress !== undefined ||
      state.starBProgress !== undefined;

    // Effective act drivers (supports backward-compatible callers passing only convergeProgress)
    let u = clamp01(state.starAProgress ?? 0);
    let v = clamp01(state.starBProgress ?? 0);
    let w = clamp01(state.weaveProgress ?? 0);
    let recog = clamp01(state.recognitionPulse ?? 0);
    let m = clamp01(state.mergeProgress ?? 0);
    const conv = clamp01(state.convergeProgress);

    if (!hasRitualDriver && conv > 0.0001) {
      u = clamp01(conv / 0.28);
      v = clamp01((conv - 0.22) / 0.28);
      w = clamp01((conv - 0.45) / 0.32);
      recog = clamp01((conv - 0.72) / 0.18);
      m = clamp01((conv - 0.86) / 0.14);
    }

    // Idle deceleration on touch (Act I): both protagonist stars pause their ambient drift
    const pauseFactor = Math.max(
      0,
      1 - Math.max(ack * 2.2, conv > 0 ? 1 : 0, u > 0 ? 1 : 0, v > 0 ? 1 : 0)
    );
    this.idleTime += dt * (this.reducedMotion ? 0.28 : 1.0) * pauseFactor;

    const [idleAx, idleAy] = this.computeIdleStarPosition("A", this.idleTime);
    const [idleBx, idleBy] = this.computeIdleStarPosition("B", this.idleTime);

    // 1. Capture exact paused coordinates at Act II / Act III launch & evaluate positions
    if (u <= 0.0001 && w <= 0.0001 && m <= 0.0001) {
      this.starAx = idleAx;
      this.starAy = idleAy;
      if (ack > 0) {
        this.startAnchorCapturedA = true;
        this.startAnchorAx = idleAx;
        this.startAnchorAy = idleAy;
      }
    } else {
      if (!this.startAnchorCapturedA) {
        this.startAnchorCapturedA = true;
        this.startAnchorAx = idleAx;
        this.startAnchorAy = idleAy;
      }
    }

    if (v <= 0.0001 && w <= 0.0001 && m <= 0.0001) {
      this.starBx = idleBx;
      this.starBy = idleBy;
      if (ack > 0 || u > 0) {
        this.startAnchorCapturedB = true;
        this.startAnchorBx = idleBx;
        this.startAnchorBy = idleBy;
      }
    } else {
      if (!this.startAnchorCapturedB) {
        this.startAnchorCapturedB = true;
        this.startAnchorBx = idleBx;
        this.startAnchorBy = idleBy;
      }
    }

    if (u > 0.0001 || v > 0.0001 || w > 0.0001 || m > 0.0001) {
      this.evalRitualCoordinates(u, v, w, m, cx, cy, minDim);
      if (u > 0.0001) {
        this.starAx = this.evalOutAx;
        this.starAy = this.evalOutAy;
      }
      if (v > 0.0001) {
        this.starBx = this.evalOutBx;
        this.starBy = this.evalOutBy;
      }
    }

    // 2. Canvas 2D fallback starfield backdrop (only when WebGL2 is unavailable)
    if (this.useFallbackBackdrop) {
      this.renderFallbackBackdrop(ctx, cx, cy, minDim, state, ack);
    }

    // 3. Subtle S-curve gravitational filament connecting the two stars before & during weave
    const filamentVis =
      state.reveal *
      (1 - clamp01((m - 0.45) / 0.55)) *
      (1 - state.collapseProgress) *
      fadeOutFinal;
    if (filamentVis > 0.005) {
      this.renderGravitationalFilament(
        ctx,
        cx,
        cy,
        minDim,
        state.threadAwakening,
        Math.max(w * 0.65, m),
        filamentVis
      );
    }

    // 4. Ambient stardust responding to Act I wave & Star A / B passing wakes
    if (state.collapseProgress < 0.72 && state.reveal > 0.25) {
      const moteCount = this.reducedMotion ? 12 : AMBIENT_MOTES_CAPACITY;
      const moteVis =
        state.reveal *
        (1 - clamp01(m * 0.85)) *
        (1 - state.collapseProgress) *
        fadeOutFinal;

      for (let i = 0; i < moteCount; i++) {
        this.ambAge[i] += dt;
        if (this.ambAge[i] >= this.ambLife[i]) {
          this.resetAmbientMote(i, 0);
        }
        const t = this.ambAge[i] / this.ambLife[i];
        const radialPx = minDim * this.ambDist[i] * (1.0 - t * 0.58);
        const angle = this.ambAngle[i] + t * (this.reducedMotion ? 0.14 : 0.36);
        const mx = cx + Math.cos(angle) * radialPx;
        const my = cy + Math.sin(angle) * radialPx;

        // Proximity excitation when Star A or Star B passes nearby in the starfield
        const dA = Math.hypot(mx - this.starAx, my - this.starAy);
        const dB = Math.hypot(mx - this.starBx, my - this.starBy);
        const nearGlow =
          clamp01(1 - dA / 110) * 0.42 +
          clamp01(1 - dB / 110) * 0.42;

        const alpha =
          Math.sin(t * Math.PI) *
          (0.22 + ack * 0.14 + state.threadAwakening * 0.2 + nearGlow) *
          moteVis;
        if (alpha <= 0.006) continue;

        const r = this.ambSize[i] * (1 - t * 0.3) * (1 + nearGlow * 0.55);
        ctx.fillStyle =
          this.ambTone[i] === 0
            ? `rgba(245, 237, 228, ${alpha})`
            : this.ambTone[i] === 1
              ? `rgba(232, 211, 180, ${alpha})`
              : `rgba(178, 31, 59, ${alpha * 0.82})`;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Record idle trails (before journey) & analytical substepped persistent journey trails (Acts II..VI)
    const collapseFadeMul = 1 - clamp01(state.collapseProgress * 1.45);
    const trailsVis = clamp01((state.reveal - 0.12) / 0.88) * collapseFadeMul * fadeOutFinal;

    if (trailsVis > 0.005) {
      // Sample idle wakes smoothly when idle
      if (u <= 0.0001 || v <= 0.0001) {
        this.idleSampleAccum += dt;
        if (this.idleSampleAccum >= 0.025) {
          this.idleSampleAccum = 0;
          if (u <= 0.0001) this.pushIdlePoint("A", this.starAx, this.starAy);
          if (v <= 0.0001) this.pushIdlePoint("B", this.starBx, this.starBy);
        }
      }

      const idleDecayRate = (u > 0 ? 1.3 : 0.55) * dt;
      for (let i = 0; i < IDLE_TRAIL_CAPACITY; i++) {
        if (this.idleAAlpha[i] > 0) this.idleAAlpha[i] = Math.max(0, this.idleAAlpha[i] - idleDecayRate);
        if (this.idleBAlpha[i] > 0) this.idleBAlpha[i] = Math.max(0, this.idleBAlpha[i] - (v > 0 ? 1.3 : 0.55) * dt);
      }

      // Analytical substep recording for Star A & Star B across Acts II..VI (independent triggers!)
      if (u > this.lastU || w > this.lastW || m > this.lastM) {
        const deltaA = Math.max(u - this.lastU, w - this.lastW, m - this.lastM);
        const stepsA = Math.min(24, Math.max(1, Math.ceil(deltaA / 0.014)));
        for (let s = 1; s <= stepsA; s++) {
          const frac = s / stepsA;
          this.evalRitualCoordinates(
            lerp(this.lastU, u, frac),
            this.lastV,
            lerp(this.lastW, w, frac),
            lerp(this.lastM, m, frac),
            cx,
            cy,
            minDim
          );
          if (u > 0.0001) this.pushJourneyPoint("A", this.evalOutAx, this.evalOutAy);
        }
      }

      if (v > this.lastV || w > this.lastW || m > this.lastM) {
        const deltaB = Math.max(v - this.lastV, w - this.lastW, m - this.lastM);
        const stepsB = Math.min(24, Math.max(1, Math.ceil(deltaB / 0.014)));
        for (let s = 1; s <= stepsB; s++) {
          const frac = s / stepsB;
          this.evalRitualCoordinates(
            u,
            lerp(this.lastV, v, frac),
            lerp(this.lastW, w, frac),
            lerp(this.lastM, m, frac),
            cx,
            cy,
            minDim
          );
          if (v > 0.0001) this.pushJourneyPoint("B", this.evalOutBx, this.evalOutBy);
        }
      }
      if (!this.reducedMotion && (u > 0.02 && u < 0.99 || v > 0.02 && v < 0.99 || w > 0.02 && w < 0.99)) {
        this.dustAccum += dt;
        if (this.dustAccum >= 0.075) {
          this.dustAccum = 0;
          if ((u > 0.02 && u < 0.99) || (w > 0.02 && w < 0.99)) {
            this.spawnJourneyDust(this.starAx, this.starAy, "A");
          }
          if ((v > 0.02 && v < 0.99) || (w > 0.02 && w < 0.99)) {
            this.spawnJourneyDust(this.starBx, this.starBy, "B");
          }
        }
      }

      this.lastU = u;
      this.lastV = v;
      this.lastW = w;
      this.lastM = m;

      // Render fading pre-journey idle trails
      this.renderIdleTrail(ctx, "A", trailsVis * (1 - clamp01(u * 2.4)));
      this.renderIdleTrail(ctx, "B", trailsVis * (1 - clamp01(v * 2.4)));

      // Render persistent Act II..V woven journeys with travelling recognition light pulse!
      const backGlow = clamp01(w * 0.85 + recog);
      this.renderPersistentJourney(
        ctx,
        "A",
        trailsVis,
        backGlow,
        recog
      );
      this.renderPersistentJourney(
        ctx,
        "B",
        trailsVis,
        backGlow * (v > 0.2 ? 1 : 0.65),
        recog
      );
    }

    // 6. Trajectory stardust breadcrumb particles floating gently along woven wakes
    if (state.collapseProgress < 0.9 && trailsVis > 0.01) {
      for (let i = 0; i < TRAJ_DUST_CAPACITY; i++) {
        const life = this.dustLife[i];
        if (life <= 0 || this.dustAge[i] >= life) continue;
        this.dustAge[i] += dt;
        const t = this.dustAge[i] / life;
        if (t >= 1) continue;

        this.dustVx[i] *= Math.exp(-0.9 * dt);
        this.dustVy[i] *= Math.exp(-0.9 * dt);
        this.dustX[i] += this.dustVx[i] * dt;
        this.dustY[i] += this.dustVy[i] * dt;

        const alpha = Math.sin(t * Math.PI) * 0.58 * trailsVis;
        if (alpha <= 0.008) continue;

        const rgb =
          this.dustTone[i] === 0
            ? "245, 237, 228"
            : this.dustTone[i] === 1
              ? "232, 211, 180"
              : "216, 138, 155";
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(this.dustX[i], this.dustY[i], this.dustSize[i] * (1 - t * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 7. Protagonist Star A & Star B cores (stay visibly separate until Act VI merger!)
    const starCoreVis =
      clamp01((state.reveal - 0.1) / 0.9) *
      (1 - clamp01((m - 0.88) / 0.12)) *
      (1 - clamp01(state.collapseProgress * 2.2)) *
      fadeOutFinal;

    if (starCoreVis > 0.005) {
      const scaleA =
        1 +
        clamp01(u * 0.4) * 0.18 +
        w * 0.18 +
        recog * 0.16 +
        m * 0.55;
      const scaleB =
        1 +
        clamp01(v * 0.6) * 0.22 +
        w * 0.18 +
        recog * 0.16 +
        m * 0.55;

      // Star A: Warm ivory core with subtle champagne aura
      this.renderProtagonistStar(
        ctx,
        this.starAx,
        this.starAy,
        "245, 237, 228",
        "232, 211, 180",
        starCoreVis,
        scaleA,
        this.simTime * 0.12
      );

      // Star B: Champagne-ivory core with delicate restrained rose-crimson aura
      this.renderProtagonistStar(
        ctx,
        this.starBx,
        this.starBy,
        "232, 211, 180",
        "216, 138, 155",
        starCoreVis * (0.94 + clamp01(v * 2) * 0.06),
        scaleB,
        -this.simTime * 0.1 + 0.78
      );
    }

    // 8. Act V Instant of Recognition Spark (small radiant pinpoint light where both streams meet)
    if (recog > 0.52 && m < 0.7 && state.collapseProgress < 0.2) {
      const meetFade =
        clamp01((recog - 0.52) / 0.22) *
        (1 - clamp01((m - 0.25) / 0.45)) *
        fadeOutFinal;
      if (meetFade > 0.01) {
        const sparkR = 16 + Math.sin(this.simTime * 3.5) * 2.5;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, sparkR);
        g.addColorStop(0, `rgba(255, 252, 248, ${meetFade * 0.95})`);
        g.addColorStop(0.28, `rgba(245, 237, 228, ${meetFade * 0.65})`);
        g.addColorStop(0.65, `rgba(232, 211, 180, ${meetFade * 0.2})`);
        g.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, sparkR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 9. Act VI 5-Layer Stellar Birth Bloom -> Act VII Inward Contraction
    if (this.bloomSpawned) {
      this.renderStellarBloomAndCollapse(ctx, dt, cx, cy, minDim, state, fadeOutFinal);
    }

    // 10. Act VII Final Solitary Warm-Ivory Point resting briefly in stillness -> black
    if (state.collapseProgress > 0.35) {
      const pointBuild = clamp01((state.collapseProgress - 0.35) / 0.55);
      const alpha = pointBuild * fadeOutFinal;
      if (alpha > 0.004) {
        const radius = lerp(11, 2.2, state.collapseProgress);
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 4.6);
        grad.addColorStop(0, `rgba(255, 252, 248, ${alpha})`);
        grad.addColorStop(0.24, `rgba(245, 237, 228, ${alpha * 0.72})`);
        grad.addColorStop(0.58, `rgba(232, 211, 180, ${alpha * 0.22})`);
        grad.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 4.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private renderGravitationalFilament(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    awakening: number,
    weaveBlend: number,
    vis: number
  ): void {
    const ax = this.starAx;
    const ay = this.starAy;
    const bx = this.starBx;
    const by = this.starBy;

    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;

    const waveAmp = lerp(minDim * 0.08, minDim * 0.025, weaveBlend) * (1 - weaveBlend * 0.55);
    const wavePhase = this.simTime * 0.52;

    for (let i = 0; i < FILAMENT_POINTS; i++) {
      const u = i / (FILAMENT_POINTS - 1);
      const baseX = lerp(ax, bx, u);
      const baseY = lerp(ay, by, u);
      const sBend = Math.sin(u * Math.PI * 2 + Math.sin(wavePhase) * 0.35) * waveAmp;
      const centerPull = Math.sin(u * Math.PI) * 0.4;
      this.filX[i] = lerp(baseX, cx, centerPull) + nx * sBend;
      this.filY[i] = lerp(baseY, cy, centerPull) + ny * sBend;
    }

    const packetU1 = (this.simTime * 0.13) % 1;
    const packetU2 = 1 - ((this.simTime * 0.1 + 0.45) % 1);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const traceFilament = () => {
      ctx.beginPath();
      ctx.moveTo(this.filX[0], this.filY[0]);
      for (let i = 1; i < FILAMENT_POINTS - 1; i++) {
        const mx = (this.filX[i] + this.filX[i + 1]) * 0.5;
        const my = (this.filY[i] + this.filY[i + 1]) * 0.5;
        ctx.quadraticCurveTo(this.filX[i], this.filY[i], mx, my);
      }
      ctx.lineTo(this.filX[FILAMENT_POINTS - 1], this.filY[FILAMENT_POINTS - 1]);
    };

    const awakeLevel = clamp01(awakening * 0.75 + weaveBlend * 0.45);
    const baseOpacity = (0.14 + awakening * 0.2 + weaveBlend * 0.22) * vis;
    const midOpacity = lerp(0.06, 0.78, awakeLevel) * baseOpacity;
    const endOpacity = Math.max(0.45, awakeLevel) * baseOpacity;

    const haloGrad = ctx.createLinearGradient(ax, ay, bx, by);
    haloGrad.addColorStop(0, `rgba(245, 237, 228, ${endOpacity * 0.48})`);
    haloGrad.addColorStop(0.5, `rgba(232, 211, 180, ${midOpacity * 0.42})`);
    haloGrad.addColorStop(1, `rgba(216, 138, 155, ${endOpacity * 0.48})`);

    const coreGrad = ctx.createLinearGradient(ax, ay, bx, by);
    coreGrad.addColorStop(0, `rgba(245, 237, 228, ${endOpacity * 0.85})`);
    coreGrad.addColorStop(0.5, `rgba(245, 237, 228, ${midOpacity * 0.72})`);
    coreGrad.addColorStop(1, `rgba(232, 211, 180, ${endOpacity * 0.85})`);

    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = 2.0 + awakening * 1.3;
    traceFilament();
    ctx.stroke();

    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = 0.65 + awakening * 0.45;
    traceFilament();
    ctx.stroke();

    // Travelling whisper light glints along the continuous thread
    if (vis > 0.04) {
      const p1 = Math.floor(packetU1 * (FILAMENT_POINTS - 1));
      const p2 = Math.floor(packetU2 * (FILAMENT_POINTS - 1));
      const packets = [p1, p2];
      for (let p = 0; p < 2; p++) {
        const idx = packets[p];
        const px = this.filX[idx];
        const py = this.filY[idx];
        const pAlpha = (0.28 + awakeLevel * 0.36) * vis;
        const pg = ctx.createRadialGradient(px, py, 0, px, py, 6);
        pg.addColorStop(0, `rgba(255, 250, 244, ${pAlpha})`);
        pg.addColorStop(0.5, `rgba(232, 211, 180, ${pAlpha * 0.35})`);
        pg.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private renderIdleTrail(ctx: CanvasRenderingContext2D, star: "A" | "B", vis: number): void {
    if (vis <= 0.01) return;
    const xs = star === "A" ? this.idleAx : this.idleBx;
    const ys = star === "A" ? this.idleAy : this.idleBy;
    const alphas = star === "A" ? this.idleAAlpha : this.idleBAlpha;
    const count = star === "A" ? this.idleACount : this.idleBCount;
    const head = star === "A" ? this.idleAHead : this.idleBHead;
    if (count < 3) return;

    const rgb = star === "A" ? "245, 237, 228" : "232, 211, 180";
    const oldest = count < IDLE_TRAIL_CAPACITY ? 0 : head;
    const newest = (oldest + count - 1) % IDLE_TRAIL_CAPACITY;
    const aHead = alphas[newest];
    if (aHead <= 0.02) return;

    const grad = ctx.createLinearGradient(xs[oldest], ys[oldest], xs[newest], ys[newest]);
    grad.addColorStop(0, `rgba(${rgb}, 0)`);
    grad.addColorStop(1, `rgba(${rgb}, ${aHead * 0.42 * vis})`);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(xs[oldest], ys[oldest]);
    for (let s = 1; s < count - 1; s++) {
      const i1 = (oldest + s) % IDLE_TRAIL_CAPACITY;
      const i2 = (oldest + s + 1) % IDLE_TRAIL_CAPACITY;
      const mx = (xs[i1] + xs[i2]) * 0.5;
      const my = (ys[i1] + ys[i2]) * 0.5;
      ctx.quadraticCurveTo(xs[i1], ys[i1], mx, my);
    }
    ctx.lineTo(xs[newest], ys[newest]);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Renders the persistent Act II..V paths of Star A & Star B using continuous
   * quadratic splines, controlled thickness, warm glow from behind during weaving,
   * and traveling light pulses converging forward in Act V (The Recognition).
   */
  private renderPersistentJourney(
    ctx: CanvasRenderingContext2D,
    star: "A" | "B",
    vis: number,
    backGlow: number,
    recognitionPulse: number
  ): void {
    const xs = star === "A" ? this.journeyAx : this.journeyBx;
    const ys = star === "A" ? this.journeyAy : this.journeyBy;
    const count = star === "A" ? this.journeyACount : this.journeyBCount;
    if (count < 3 || vis <= 0.01) return;

    const tailX = xs[0];
    const tailY = ys[0];
    const headX = xs[count - 1];
    const headY = ys[count - 1];

    const haloRgb = star === "A" ? "232, 211, 180" : "216, 138, 155";
    const coreRgb = star === "A" ? "245, 237, 228" : "232, 211, 180";

    const tracePath = () => {
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      for (let i = 1; i < count - 1; i++) {
        const mx = (xs[i] + xs[i + 1]) * 0.5;
        const my = (ys[i] + ys[i + 1]) * 0.5;
        ctx.quadraticCurveTo(xs[i], ys[i], mx, my);
      }
      ctx.lineTo(headX, headY);
    };

    const haloAlpha = (0.16 + backGlow * 0.14 + recognitionPulse * 0.16) * vis;
    const coreAlpha = (0.42 + backGlow * 0.24 + recognitionPulse * 0.28) * vis;

    const haloGrad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    haloGrad.addColorStop(0, `rgba(${haloRgb}, ${haloAlpha * 0.12})`);
    haloGrad.addColorStop(0.55, `rgba(${haloRgb}, ${haloAlpha * 0.72})`);
    haloGrad.addColorStop(1, `rgba(${haloRgb}, ${haloAlpha})`);

    const coreGrad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    coreGrad.addColorStop(0, `rgba(${coreRgb}, ${coreAlpha * 0.1})`);
    coreGrad.addColorStop(0.55, `rgba(${coreRgb}, ${coreAlpha * 0.65})`);
    coreGrad.addColorStop(1, `rgba(${coreRgb}, ${coreAlpha})`);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Atmospheric trail veil (controlled thickness — delicate silk ribbon, not metallic tube)
    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = 2.8 + backGlow * 0.8 + recognitionPulse * 0.9;
    tracePath();
    ctx.stroke();

    // Inner bright starlight core spine
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = 0.95 + backGlow * 0.35 + recognitionPulse * 0.45;
    tracePath();
    ctx.stroke();

    // Travelling subtle weaving glint during Act IV
    if (backGlow > 0.08 && recognitionPulse < 0.2 && count >= 8) {
      const glintU = ((this.simTime * (star === "A" ? 0.38 : 0.33) + (star === "A" ? 0 : 0.45)) % 1);
      const gi = Math.min(count - 1, Math.floor(glintU * (count - 1)));
      const gx = xs[gi];
      const gy = ys[gi];
      const gAlpha = (1 - recognitionPulse * 4) * Math.min(1, backGlow) * 0.62 * vis;
      if (gAlpha > 0.01) {
        const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, 7.5);
        gg.addColorStop(0, `rgba(255, 251, 245, ${gAlpha})`);
        gg.addColorStop(0.45, `rgba(${coreRgb}, ${gAlpha * 0.4})`);
        gg.addColorStop(1, `rgba(${coreRgb}, 0)`);
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(gx, gy, 7.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Act V — Travelling luminous pulse racing along each path from origin toward center
    if (recognitionPulse > 0.01 && count >= 6) {
      const headFrac = clamp01(recognitionPulse / 0.72);
      const centerIdx = Math.floor(headFrac * (count - 1));
      const span = Math.max(4, Math.floor(count * 0.22));
      const iStart = Math.max(0, centerIdx - span);
      const iEnd = Math.min(count - 1, centerIdx + 2);
      const pulseFade = Math.sin(clamp01(recognitionPulse / 0.95) * Math.PI);

      if (iEnd > iStart + 1 && pulseFade > 0.01) {
        const pGrad = ctx.createLinearGradient(
          xs[iStart],
          ys[iStart],
          xs[iEnd],
          ys[iEnd]
        );
        pGrad.addColorStop(0, `rgba(${coreRgb}, 0)`);
        pGrad.addColorStop(0.65, `rgba(255, 251, 244, ${pulseFade * 0.88 * vis})`);
        pGrad.addColorStop(1, `rgba(255, 253, 248, ${pulseFade * 0.96 * vis})`);

        ctx.strokeStyle = pGrad;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(xs[iStart], ys[iStart]);
        for (let k = iStart + 1; k < iEnd; k++) {
          const mx = (xs[k] + xs[k + 1]) * 0.5;
          const my = (ys[k] + ys[k + 1]) * 0.5;
          ctx.quadraticCurveTo(xs[k], ys[k], mx, my);
        }
        ctx.lineTo(xs[iEnd], ys[iEnd]);
        ctx.stroke();

        // Crisp luminous surge head moving into the meeting point
        const px = xs[Math.min(count - 1, centerIdx)];
        const py = ys[Math.min(count - 1, centerIdx)];
        const pg = ctx.createRadialGradient(px, py, 0, px, py, 10);
        pg.addColorStop(0, `rgba(255, 253, 248, ${pulseFade * 0.95 * vis})`);
        pg.addColorStop(0.38, `rgba(${coreRgb}, ${pulseFade * 0.5 * vis})`);
        pg.addColorStop(1, `rgba(${coreRgb}, 0)`);
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private renderProtagonistStar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    coreRgb: string,
    haloRgb: string,
    vis: number,
    scale: number,
    rayAngle: number
  ): void {
    const outerRadius = 38 * scale;
    const outer = ctx.createRadialGradient(x, y, 0, x, y, outerRadius);
    outer.addColorStop(0, `rgba(255, 251, 246, ${Math.min(1, 0.98 * vis)})`);
    outer.addColorStop(0.11, `rgba(${coreRgb}, ${Math.min(1, 0.72 * vis)})`);
    outer.addColorStop(0.32, `rgba(${haloRgb}, ${Math.min(1, 0.25 * vis)})`);
    outer.addColorStop(0.64, `rgba(${haloRgb}, ${Math.min(1, 0.07 * vis)})`);
    outer.addColorStop(1, `rgba(${haloRgb}, 0)`);
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(x, y, outerRadius, 0, Math.PI * 2);
    ctx.fill();

    // Slender optical 4-point star diffraction flares
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rayAngle);
    const rayLen = 24 * scale;
    for (let arm = 0; arm < 2; arm++) {
      ctx.save();
      if (arm === 1) ctx.rotate(Math.PI * 0.5);
      const rg = ctx.createLinearGradient(-rayLen, 0, rayLen, 0);
      rg.addColorStop(0, `rgba(${haloRgb}, 0)`);
      rg.addColorStop(0.5, `rgba(255, 250, 244, ${Math.min(1, 0.72 * vis)})`);
      rg.addColorStop(1, `rgba(${haloRgb}, 0)`);
      ctx.strokeStyle = rg;
      ctx.lineWidth = 1.05 * scale;
      ctx.beginPath();
      ctx.moveTo(-rayLen, 0);
      ctx.lineTo(rayLen, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Intense luminous star core
    ctx.fillStyle = `rgba(255, 253, 250, ${Math.min(1, vis)})`;
    ctx.beginPath();
    ctx.arc(x, y, 2.75 * Math.min(1.5, scale), 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Act VI — Distinct 5-Layer Stellar Birth Bloom (avoids generic foggy white cloud):
   * 1. Sharp intense warm-white core.
   * 2. Compact champagne corona & optical diffraction needles.
   * 3. Individual fine champagne/ivory/rose stardust sparks.
   * 4. Restrained deep-rose outer atmospheric halo.
   * 5. Delicate expanding luminous gravitational wave.
   */
  private renderStellarBloomAndCollapse(
    ctx: CanvasRenderingContext2D,
    dt: number,
    cx: number,
    cy: number,
    minDim: number,
    state: ConvergenceTimelineState,
    fadeOutFinal: number
  ): void {
    const collapse = clamp01(state.collapseProgress);
    const bloom = clamp01(state.bloomIntensity);

    if (bloom > 0.01 && collapse < 0.94) {
      const a = bloom * (1 - collapse * 0.86) * fadeOutFinal;

      // Layer 4: Restrained rose-crimson outer atmospheric halo (keeps space midnight dark)
      const outerHaloR = minDim * (0.2 + bloom * 0.24) * (1 - collapse * 0.72);
      if (a > 0.005) {
        const haloGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerHaloR);
        haloGrad.addColorStop(0, `rgba(232, 211, 180, ${a * 0.22})`);
        haloGrad.addColorStop(0.45, `rgba(178, 31, 59, ${a * 0.16})`);
        haloGrad.addColorStop(0.78, `rgba(178, 31, 59, ${a * 0.05})`);
        haloGrad.addColorStop(1, "rgba(178, 31, 59, 0)");
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, outerHaloR, 0, Math.PI * 2);
        ctx.fill();

        // Layer 2: Compact luminous champagne corona (clearly layered inside the rose rim)
        const coronaR = minDim * (0.09 + bloom * 0.14) * (1 - collapse * 0.74);
        const coronaGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coronaR);
        coronaGrad.addColorStop(0, `rgba(255, 253, 248, ${Math.min(1, a * 0.96)})`);
        coronaGrad.addColorStop(0.28, `rgba(245, 237, 228, ${a * 0.76})`);
        coronaGrad.addColorStop(0.62, `rgba(232, 211, 180, ${a * 0.34})`);
        coronaGrad.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = coronaGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coronaR, 0, Math.PI * 2);
        ctx.fill();

        // Delicate 4-ray diffraction needles tapering inside corona
        const flareLen = coronaR * 1.48;
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 4);
          const isDiag = i % 2 === 1;
          const armLen = isDiag ? flareLen * 0.55 : flareLen;
          const armAlpha = a * (isDiag ? 0.36 : 0.7);
          const lg = ctx.createLinearGradient(-armLen, 0, armLen, 0);
          lg.addColorStop(0, "rgba(232, 211, 180, 0)");
          lg.addColorStop(0.26, `rgba(232, 211, 180, ${armAlpha * 0.24})`);
          lg.addColorStop(0.5, `rgba(255, 252, 246, ${armAlpha})`);
          lg.addColorStop(0.74, `rgba(232, 211, 180, ${armAlpha * 0.24})`);
          lg.addColorStop(1, "rgba(232, 211, 180, 0)");
          ctx.strokeStyle = lg;
          ctx.lineWidth = isDiag ? 0.85 : 1.45;
          ctx.beginPath();
          ctx.moveTo(-armLen, 0);
          ctx.lineTo(armLen, 0);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        // Layer 1: Sharp recognizable warm-white newborn star core
        ctx.fillStyle = `rgba(255, 253, 250, ${Math.min(1, a * 1.05)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, lerp(3.5, 6.2, bloom) * (1 - collapse * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Layer 5: One delicate feathered expanding luminous wave on stellar birth
    if (this.shockwaveActive && !this.reducedMotion && collapse < 0.5) {
      this.shockwaveRadius += minDim * 0.34 * dt;
      const maxWave = minDim * 0.52;
      const waveFrac = clamp01(this.shockwaveRadius / maxWave);
      if (waveFrac >= 1) {
        this.shockwaveActive = false;
      } else {
        const wAlpha = Math.sin(waveFrac * Math.PI) * (1 - waveFrac) * 0.15 * fadeOutFinal;
        if (wAlpha > 0.004) {
          const inner = Math.max(0, this.shockwaveRadius - 26);
          const outer = this.shockwaveRadius + 26;
          const wg = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
          wg.addColorStop(0, "rgba(232, 211, 180, 0)");
          wg.addColorStop(0.5, `rgba(245, 237, 228, ${wAlpha})`);
          wg.addColorStop(1, "rgba(232, 211, 180, 0)");
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.arc(cx, cy, outer, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Layer 3: Individual fine champagne, ivory & rose stardust motes -> drift back inward in Act VII
    const count = this.reducedMotion ? 28 : BLOOM_SCATTER_CAPACITY;
    for (let i = 0; i < count; i++) {
      if (collapse <= 0.05) {
        const drag = Math.exp(-1.6 * dt);
        this.bloomVx[i] *= drag;
        this.bloomVy[i] *= drag;
        this.bloomX[i] += this.bloomVx[i] * dt;
        this.bloomY[i] += this.bloomVy[i] * dt;
      } else {
        const pull = (2.4 + collapse * 5.8) * dt;
        this.bloomX[i] = lerp(this.bloomX[i], cx, Math.min(1, pull));
        this.bloomY[i] = lerp(this.bloomY[i], cy, Math.min(1, pull));
      }

      const particleVis = (1 - Math.pow(collapse, 1.45)) * fadeOutFinal;
      const alpha = (0.82 - bloom * 0.12) * particleVis;
      if (alpha <= 0.008) continue;

      const r = Math.max(0.28, this.bloomSize[i] * 0.6 * (1 - collapse * 0.6));
      const haloR = r * 2.2;
      const toneRgb =
        this.bloomTone[i] === 0
          ? "245, 237, 228"
          : this.bloomTone[i] === 1
            ? "232, 211, 180"
            : "216, 138, 155";
      const glow = ctx.createRadialGradient(
        this.bloomX[i],
        this.bloomY[i],
        0,
        this.bloomX[i],
        this.bloomY[i],
        haloR
      );
      glow.addColorStop(0, `rgba(255, 252, 248, ${alpha})`);
      glow.addColorStop(0.35, `rgba(${toneRgb}, ${alpha * 0.42})`);
      glow.addColorStop(1, `rgba(${toneRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.bloomX[i], this.bloomY[i], haloR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderFallbackBackdrop(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    state: ConvergenceTimelineState,
    ack: number
  ): void {
    const galaxyVis =
      state.reveal *
      (1 - clamp01(state.collapseProgress * 1.1)) *
      (1 - state.pinpointFade);
    if (galaxyVis > 0.005) {
      for (let i = 0; i < FALLBACK_STARS_COUNT; i++) {
        const sx = lerp(this.fbX[i] * this.width, cx, state.collapseProgress * 0.55);
        const sy = lerp(this.fbY[i] * this.height, cy, state.collapseProgress * 0.55);
        const tw = 0.65 + 0.35 * Math.sin(this.simTime * 1.4 + this.fbPhase[i]);
        const starProx = Math.max(
          clamp01(1 - Math.hypot(sx - this.starAx, sy - this.starAy) / 95),
          clamp01(1 - Math.hypot(sx - this.starBx, sy - this.starBy) / 95)
        );
        const alpha = (tw * 0.5 + ack * 0.14 + starProx * 0.32) * galaxyVis;
        ctx.fillStyle =
          this.fbTone[i] === 0
            ? `rgba(245, 237, 228, ${alpha})`
            : this.fbTone[i] === 1
              ? `rgba(232, 211, 180, ${alpha})`
              : `rgba(178, 31, 59, ${alpha * 0.72})`;
        ctx.beginPath();
        ctx.arc(sx, sy, this.fbSize[i], 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const coreScale = lerp(
      minDim * 0.045,
      minDim * 0.1,
      Math.max(state.bloomIntensity, ack * 0.45)
    );
    const coreVis =
      state.reveal *
      (0.5 + 0.25 * state.breath + ack * 0.22 + state.bloomIntensity * 0.7) *
      (1 - state.pinpointFade);
    if (coreVis > 0.005) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreScale);
      g.addColorStop(0, `rgba(245, 237, 228, ${Math.min(1, coreVis * 0.72)})`);
      g.addColorStop(0.4, `rgba(232, 211, 180, ${Math.min(1, coreVis * 0.32)})`);
      g.addColorStop(0.78, `rgba(178, 31, 59, ${Math.min(1, coreVis * 0.1)})`);
      g.addColorStop(1, "rgba(5, 5, 5, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, coreScale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  public reset(): void {
    this.bloomSpawned = false;
    this.shockwaveActive = false;
    this.shockwaveRadius = 0;
    this.startAnchorCapturedA = false;
    this.startAnchorCapturedB = false;
    this.lastU = 0;
    this.lastV = 0;
    this.lastW = 0;
    this.lastM = 0;
    this.idleACount = 0;
    this.idleAHead = 0;
    this.idleBCount = 0;
    this.idleBHead = 0;
    this.journeyACount = 0;
    this.journeyBCount = 0;
    this.dustHead = 0;
    for (let i = 0; i < TRAJ_DUST_CAPACITY; i++) {
      this.dustLife[i] = 0;
    }
  }
}
