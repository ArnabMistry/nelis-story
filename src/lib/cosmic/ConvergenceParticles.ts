const TRAIL_CAPACITY = 64;
const FILAMENT_POINTS = 42;
const AMBIENT_MOTES_CAPACITY = 26;
const BLOOM_SCATTER_CAPACITY = 84;
const FALLBACK_STARS_COUNT = 84;

export interface ConvergenceTimelineState {
  /** Phase 0 universe entrance visibility [0..1]. */
  reveal: number;
  /** Subtle central breath pulse [0..1]. */
  breath: number;
  /** Visibility / awakening of the gravitational thread connecting the two stars [0..1]. */
  threadAwakening: number;
  /** Interaction-driven convergence progress [0..1]. */
  convergeProgress: number;
  /** Phase 6 central stellar bloom intensity [0..1]. */
  bloomIntensity: number;
  /** Phase 7 inward contraction & background fade [0..1]. */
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

/**
 * Renders the narrative protagonists of The First Convergence:
 * - Two unmistakable distant celestial stars positioned diagonally (mobile-first)
 *   with layered optical glow, rotating 4-point diffraction rays, and flowing silky trails.
 * - A ghostly curved gravitational connection thread between them — barely perceptible
 *   before touch (illuminated locally near each star and by whisper dust glints), then
 *   brightening smoothly as their trajectories transform into an opposing spiral merge.
 * - Multi-layered warm champagne & restrained rose stellar birth bloom + inward contraction.
 */
export class ConvergenceParticles {
  private width = 0;
  private height = 0;
  private reducedMotion = false;
  private useFallbackBackdrop = false;

  private simTime = 0;
  private bloomSpawned = false;

  // Star A & Star B current coordinates + continuous convergence tracking
  private starAx = 0;
  private starAy = 0;
  private starBx = 0;
  private starBy = 0;
  private lastConv = 0;

  // Tapered smooth ribbon trail buffers
  private trailAx = new Float32Array(TRAIL_CAPACITY);
  private trailAy = new Float32Array(TRAIL_CAPACITY);
  private trailAAlpha = new Float32Array(TRAIL_CAPACITY);
  private trailAHead = 0;
  private trailACount = 0;

  private trailBx = new Float32Array(TRAIL_CAPACITY);
  private trailBy = new Float32Array(TRAIL_CAPACITY);
  private trailBAlpha = new Float32Array(TRAIL_CAPACITY);
  private trailBHead = 0;
  private trailBCount = 0;
  private trailSampleAccum = 0;

  // Pre-allocated S-curve gravitational filament vertices
  private filX = new Float32Array(FILAMENT_POINTS);
  private filY = new Float32Array(FILAMENT_POINTS);

  // Ambient stardust attracted gently along trajectories / toward the gravitational thread
  private ambAngle = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambDist = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambSize = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambLife = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambAge = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambTone = new Uint8Array(AMBIENT_MOTES_CAPACITY); // 0=ivory, 1=champagne, 2=rose

  // Phase 6 luminous stardust bloom -> Phase 7 inward contraction
  private bloomX = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomY = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVx = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVy = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomSize = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomTone = new Uint8Array(BLOOM_SCATTER_CAPACITY);

  // WebGL2 fallback starfield
  private fbX = new Float32Array(FALLBACK_STARS_COUNT);
  private fbY = new Float32Array(FALLBACK_STARS_COUNT);
  private fbSize = new Float32Array(FALLBACK_STARS_COUNT);
  private fbPhase = new Float32Array(FALLBACK_STARS_COUNT);
  private fbTone = new Uint8Array(FALLBACK_STARS_COUNT);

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
    this.ambDist[index] = 0.14 + Math.random() * 0.28;
    this.ambSize[index] = 0.65 + Math.random() * 0.95;
    this.ambLife[index] = 4.0 + Math.random() * 4.2;
    this.ambAge[index] = this.ambLife[index] * initialFraction;
    const roll = Math.random();
    this.ambTone[index] = roll < 0.52 ? 0 : roll < 0.86 ? 1 : 2;
  }

  private pushTrailPoint(star: "A" | "B", x: number, y: number): void {
    if (star === "A") {
      this.trailAx[this.trailAHead] = x;
      this.trailAy[this.trailAHead] = y;
      this.trailAAlpha[this.trailAHead] = 1;
      this.trailAHead = (this.trailAHead + 1) % TRAIL_CAPACITY;
      if (this.trailACount < TRAIL_CAPACITY) this.trailACount++;
    } else {
      this.trailBx[this.trailBHead] = x;
      this.trailBy[this.trailBHead] = y;
      this.trailBAlpha[this.trailBHead] = 1;
      this.trailBHead = (this.trailBHead + 1) % TRAIL_CAPACITY;
      if (this.trailBCount < TRAIL_CAPACITY) this.trailBCount++;
    }
  }

  /**
   * Computes non-identical, organic diagonal opposing trajectories optimized for mobile
   * portrait as well as widescreen viewports. Periodic gravitational pulls bring the two
   * stars subtly closer along opposing curves before gently drifting back — never converging
   * automatically.
   */
  private computeIdleStarPosition(star: "A" | "B", timeSec: number): [number, number] {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const isPortrait = this.height > this.width;

    // Wide diagonal separation across mobile vertical sky (~23%, ~24%) <-> (~77%, ~76%)
    const anchorOffsetX = isPortrait ? this.width * 0.265 : Math.min(this.width * 0.27, 340);
    const anchorOffsetY = isPortrait ? this.height * 0.255 : Math.min(this.height * 0.22, 195);

    const driftX = isPortrait ? this.width * 0.085 : Math.min(this.width * 0.065, 88);
    const driftY = isPortrait ? this.height * 0.058 : Math.min(this.height * 0.072, 72);

    // Subtle organic periodic approach toward central gravitational presence (never meets)
    const tugWave = 0.5 - 0.5 * Math.cos(timeSec * 0.62);
    const partialApproach = Math.pow(tugWave, 2.4) * (this.reducedMotion ? 0.12 : 0.24);

    // Smooth clockwise sweeping elliptical orbits aligned with spiral rotation -> zero hairpin corners on touch
    if (star === "A") {
      const homeX = cx - anchorOffsetX;
      const homeY = cy - anchorOffsetY;
      const t = timeSec * 0.34;
      const ox = Math.cos(t) * driftX + Math.sin(t * 0.5) * (driftX * 0.22);
      const oy = Math.sin(t) * driftY - Math.cos(t * 0.65) * (driftY * 0.18);
      const ix = homeX + ox;
      const iy = homeY + oy;
      return [
        lerp(ix, cx - anchorOffsetX * 0.44, partialApproach),
        lerp(iy, cy - anchorOffsetY * 0.36, partialApproach),
      ];
    }

    const homeX = cx + anchorOffsetX;
    const homeY = cy + anchorOffsetY;
    const t = timeSec * 0.28 + Math.PI; // opposite phase sweeping clockwise
    const ox = Math.cos(t) * (driftX * 0.94) - Math.sin(t * 0.55) * (driftX * 0.2);
    const oy = Math.sin(t) * (driftY * 1.02) + Math.cos(t * 0.62) * (driftY * 0.18);
    const ix = homeX + ox;
    const iy = homeY + oy;
    return [
      lerp(ix, cx + anchorOffsetX * 0.44, partialApproach),
      lerp(iy, cy + anchorOffsetY * 0.36, partialApproach),
    ];
  }

  private computeConvergedPair(
    conv: number,
    simTime: number,
    cx: number,
    cy: number,
    minDim: number
  ): [number, number, number, number] {
    const [idleAx, idleAy] = this.computeIdleStarPosition("A", simTime);
    const [idleBx, idleBy] = this.computeIdleStarPosition("B", simTime);
    if (conv <= 0.0001) {
      return [idleAx, idleAy, idleBx, idleBy];
    }

    // Smooth C1 blend out of idle velocity into opposing golden spiral convergence
    const spiralBlend = conv * conv * (3 - 2 * conv);
    const radialEase = Math.pow(1 - Math.pow(conv, 1.45), 1.28);
    const spiralWind = Math.pow(conv, 1.55) * Math.PI * (this.reducedMotion ? 0.9 : 1.75);
    const crossWeave =
      Math.sin(conv * Math.PI * 2.0) *
      Math.sin(conv * Math.PI) *
      (this.reducedMotion ? 0 : minDim * 0.042);

    const dxA = idleAx - cx;
    const dyA = idleAy - cy;
    const distA = Math.hypot(dxA, dyA) * radialEase;
    const angA = Math.atan2(dyA, dxA) + spiralWind;
    const spAx = cx + Math.cos(angA) * distA - Math.sin(angA) * crossWeave;
    const spAy = cy + Math.sin(angA) * distA + Math.cos(angA) * crossWeave;

    const dxB = idleBx - cx;
    const dyB = idleBy - cy;
    const distB = Math.hypot(dxB, dyB) * radialEase;
    const angB = Math.atan2(dyB, dxB) + spiralWind;
    const spBx = cx + Math.cos(angB) * distB + Math.sin(angB) * crossWeave;
    const spBy = cy + Math.sin(angB) * distB - Math.cos(angB) * crossWeave;

    return [
      lerp(idleAx, spAx, spiralBlend),
      lerp(idleAy, spAy, spiralBlend),
      lerp(idleBx, spBx, spiralBlend),
      lerp(idleBy, spBy, spiralBlend),
    ];
  }

  public triggerConvergenceBloom(): void {
    if (this.bloomSpawned) return;
    this.bloomSpawned = true;

    const minDim = Math.min(this.width, this.height);
    const maxDim = Math.max(this.width, this.height);
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const count = this.reducedMotion ? 24 : BLOOM_SCATTER_CAPACITY;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.52;
      const layerTier = i % 3;
      const baseSpd = layerTier === 0 ? 0.14 : layerTier === 1 ? 0.25 : 0.36;
      const speed =
        (this.reducedMotion ? 26 : 42) +
        Math.random() * lerp(minDim, maxDim, 0.35) * baseSpd;
      this.bloomX[i] = cx + Math.cos(ang) * 4;
      this.bloomY[i] = cy + Math.sin(ang) * 4;
      this.bloomVx[i] = Math.cos(ang) * speed;
      this.bloomVy[i] = Math.sin(ang) * speed;
      this.bloomSize[i] = layerTier === 2 ? 0.6 + Math.random() * 0.7 : 0.8 + Math.random() * 1.1;
      const roll = Math.random();
      this.bloomTone[i] = roll < 0.54 ? 0 : roll < 0.86 ? 1 : 2;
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

    // 0. Canvas 2D fallback deep-space backdrop ONLY when WebGL2 is unavailable
    if (this.useFallbackBackdrop) {
      this.renderFallbackBackdrop(ctx, cx, cy, minDim, state);
    }

    // 1. Compute Star A & Star B positions (idle diagonal curves -> C1-continuous spiral convergence)
    const conv = clamp01(state.convergeProgress);
    const [nextAx, nextAy, nextBx, nextBy] = this.computeConvergedPair(
      conv,
      this.simTime,
      cx,
      cy,
      minDim
    );
    this.starAx = nextAx;
    this.starAy = nextAy;
    this.starBx = nextBx;
    this.starBy = nextBy;

    // 2. Flowing curved gravitational light thread connecting the two stars' worlds
    const filamentVis =
      state.reveal *
      (1 - clamp01((conv - 0.88) / 0.12)) *
      (1 - state.collapseProgress) *
      fadeOutFinal;
    if (filamentVis > 0.005) {
      this.renderGravitationalFilament(
        ctx,
        cx,
        cy,
        minDim,
        state.threadAwakening,
        conv,
        filamentVis
      );
    }

    // 3. Faint ambient stardust responding softly near the stars and central pull
    if (state.collapseProgress < 0.7 && state.reveal > 0.3) {
      const moteCount = this.reducedMotion ? 10 : AMBIENT_MOTES_CAPACITY;
      const moteVis =
        state.reveal *
        (1 - clamp01(conv * 1.1)) *
        (1 - state.collapseProgress) *
        fadeOutFinal;

      for (let i = 0; i < moteCount; i++) {
        this.ambAge[i] += dt;
        if (this.ambAge[i] >= this.ambLife[i]) {
          this.resetAmbientMote(i, 0);
        }
        const t = this.ambAge[i] / this.ambLife[i];
        const radialPx = minDim * this.ambDist[i] * (1.0 - t * 0.72);
        const angle = this.ambAngle[i] + t * (this.reducedMotion ? 0.14 : 0.42);
        const mx = cx + Math.cos(angle) * radialPx;
        const my = cy + Math.sin(angle) * radialPx;
        const alpha =
          Math.sin(t * Math.PI) *
          (0.24 + state.threadAwakening * 0.25) *
          moteVis;
        if (alpha <= 0.006) continue;

        const r = this.ambSize[i] * (1 - t * 0.35);
        ctx.fillStyle =
          this.ambTone[i] === 0
            ? `rgba(245, 237, 228, ${alpha})`
            : this.ambTone[i] === 1
              ? `rgba(232, 211, 180, ${alpha})`
              : `rgba(178, 31, 59, ${alpha * 0.8})`;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Flowing comet ribbons + Protagonist Star A & Star B
    if (state.reveal > 0.08 && state.collapseProgress < 0.6) {
      const collapseFadeMul = 1 - clamp01(state.collapseProgress * 2.2);
      const starVis =
        clamp01((state.reveal - 0.12) / 0.88) *
        (1 - clamp01((conv - 0.94) / 0.06)) *
        collapseFadeMul *
        fadeOutFinal;

      if (starVis > 0.005) {
        if (conv > 0.0001 && conv - this.lastConv > 0.015) {
          // Subsample analytically between slow/dropped frames so spiral trails stay silky without kinks
          const steps = Math.min(20, Math.ceil((conv - this.lastConv) / 0.015));
          for (let s = 1; s <= steps; s++) {
            const subConv = lerp(this.lastConv, conv, s / steps);
            const [sax, say, sbx, sby] = this.computeConvergedPair(
              subConv,
              this.simTime,
              cx,
              cy,
              minDim
            );
            this.pushTrailPoint("A", sax, say);
            this.pushTrailPoint("B", sbx, sby);
          }
          this.trailSampleAccum = 0;
        } else {
          this.trailSampleAccum += dt;
          const sampleInterval = conv > 0 ? 0.01 : 0.022;
          if (this.trailSampleAccum >= sampleInterval) {
            this.trailSampleAccum = 0;
            this.pushTrailPoint("A", this.starAx, this.starAy);
            this.pushTrailPoint("B", this.starBx, this.starBy);
          }
        }
        this.lastConv = conv;

        const trailDecay = (conv > 0 ? 0.95 : 0.65) * dt;
        for (let i = 0; i < TRAIL_CAPACITY; i++) {
          if (this.trailAAlpha[i] > 0) this.trailAAlpha[i] = Math.max(0, this.trailAAlpha[i] - trailDecay);
          if (this.trailBAlpha[i] > 0) this.trailBAlpha[i] = Math.max(0, this.trailBAlpha[i] - trailDecay);
        }

        const intensityScale = 1 + state.threadAwakening * 0.24 + conv * 0.58;
        this.renderSilkyTrail(ctx, "A", starVis, conv);
        this.renderSilkyTrail(ctx, "B", starVis, conv);

        // Star A: Commanding warm ivory star with soft champagne glow & 4-ray diffraction
        this.renderProtagonistStar(
          ctx,
          this.starAx,
          this.starAy,
          "245, 237, 228",
          "232, 211, 180",
          starVis,
          intensityScale,
          this.simTime * 0.14
        );

        // Star B: Distinct rose-champagne counterpart with complementary warm shimmer
        this.renderProtagonistStar(
          ctx,
          this.starBx,
          this.starBy,
          "232, 211, 180",
          "216, 138, 155",
          starVis,
          intensityScale * 0.97,
          -this.simTime * 0.11 + 0.78
        );
      }
    }

    // 5. Phase 6 Luminous Stellar Birth Bloom -> Phase 7 Inward Contraction
    if (this.bloomSpawned) {
      this.renderStellarBloomAndCollapse(ctx, dt, cx, cy, minDim, state, fadeOutFinal);
    }

    // 6. Final single centered star point resting briefly in near-blackness before fading
    if (state.collapseProgress > 0.35) {
      const pointBuild = clamp01((state.collapseProgress - 0.35) / 0.55);
      const alpha = pointBuild * fadeOutFinal;
      if (alpha > 0.004) {
        const radius = lerp(12, 2.4, state.collapseProgress);
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 4.8);
        grad.addColorStop(0, `rgba(255, 252, 248, ${alpha})`);
        grad.addColorStop(0.25, `rgba(245, 237, 228, ${alpha * 0.75})`);
        grad.addColorStop(0.58, `rgba(232, 211, 180, ${alpha * 0.25})`);
        grad.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 4.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /**
   * Renders the ghostly undulating S-curve filament linking Star A & Star B across center.
   * Before touch: invisible along most of its span, whispering softly only near each star
   * and beneath traveling subtle light packets. On touch & convergence: illuminates gracefully.
   */
  private renderGravitationalFilament(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    awakening: number,
    conv: number,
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

    // Gentle breathing wave amplitude across the invisible thread
    const waveAmp = lerp(minDim * 0.085, minDim * 0.03, conv) * (1 - conv * 0.65);
    const wavePhase = this.simTime * 0.55;

    for (let i = 0; i < FILAMENT_POINTS; i++) {
      const u = i / (FILAMENT_POINTS - 1);
      // Cubic Hermite S-curve passing cleanly through center with organic sway
      const baseX = lerp(ax, bx, u);
      const baseY = lerp(ay, by, u);
      const sBend = Math.sin(u * Math.PI * 2 + Math.sin(wavePhase) * 0.35) * waveAmp;
      // Gently gravitate middle toward screen center (cx, cy)
      const centerPull = Math.sin(u * Math.PI) * 0.42;
      this.filX[i] = lerp(baseX, cx, centerPull) + nx * sBend;
      this.filY[i] = lerp(baseY, cy, centerPull) + ny * sBend;
    }

    // Whisper packet phase moving softly along the thread before convergence
    const packetU1 = (this.simTime * 0.14) % 1;
    const packetU2 = 1 - ((this.simTime * 0.11 + 0.45) % 1);

    ctx.save();
    ctx.lineCap = "round";

    for (let i = 1; i < FILAMENT_POINTS; i++) {
      const u = i / (FILAMENT_POINTS - 1);
      const proximityA = Math.exp(-Math.pow(u / 0.19, 2));
      const proximityB = Math.exp(-Math.pow((1 - u) / 0.19, 2));
      const packetGlow =
        Math.exp(-Math.pow((u - packetU1) / 0.075, 2)) * 0.65 +
        Math.exp(-Math.pow((u - packetU2) / 0.075, 2)) * 0.55;

      // Ambient stays ghostly & partial; awakens smoothly across full thread on touch
      const ambientWeight = Math.min(1, proximityA * 0.56 + proximityB * 0.56 + packetGlow * 0.48);
      const awakeWeight = Math.max(ambientWeight, clamp01(awakening * 0.88 + conv * 0.62));
      const segAlpha = awakeWeight * (0.18 + awakening * 0.28 + conv * 0.36) * vis;

      if (segAlpha <= 0.008) continue;

      const x0 = this.filX[i - 1];
      const y0 = this.filY[i - 1];
      const x1 = this.filX[i];
      const y1 = this.filY[i];

      // Subtle gradient blend ivory (A) -> champagne (mid) -> warm rose-champagne (B)
      const r = Math.round(lerp(245, 216, u * 0.85));
      const g = Math.round(lerp(237, 165, u * 0.85));
      const b = Math.round(lerp(228, 175, u * 0.85));

      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${segAlpha * 0.45})`;
      ctx.lineWidth = 2.6 + awakening * 2.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      ctx.strokeStyle = `rgba(245, 237, 228, ${segAlpha * 0.85})`;
      ctx.lineWidth = 0.75 + awakening * 0.65;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderSilkyTrail(
    ctx: CanvasRenderingContext2D,
    star: "A" | "B",
    vis: number,
    conv: number
  ): void {
    const xs = star === "A" ? this.trailAx : this.trailBx;
    const ys = star === "A" ? this.trailAy : this.trailBy;
    const alphas = star === "A" ? this.trailAAlpha : this.trailBAlpha;
    const count = star === "A" ? this.trailACount : this.trailBCount;
    const head = star === "A" ? this.trailAHead : this.trailBHead;
    if (count < 3) return;

    const haloRgb = star === "A" ? "232, 211, 180" : "216, 138, 155";
    const coreRgb = star === "A" ? "245, 237, 228" : "232, 211, 180";
    const oldestIdx = count < TRAIL_CAPACITY ? 0 : head;
    const headIdx = (oldestIdx + count - 1) % TRAIL_CAPACITY;
    const maxJump = Math.max(this.width, this.height) * 0.4;
    const wScale = 1 + conv * 0.45;
    const headAlpha = alphas[headIdx];
    if (headAlpha <= 0.02) return;

    const tailX = xs[oldestIdx];
    const tailY = ys[oldestIdx];
    const headX = xs[headIdx];
    const headY = ys[headIdx];

    const traceSpline = () => {
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      for (let step = 1; step < count - 1; step++) {
        const i0 = (oldestIdx + step - 1) % TRAIL_CAPACITY;
        const i1 = (oldestIdx + step) % TRAIL_CAPACITY;
        const i2 = (oldestIdx + step + 1) % TRAIL_CAPACITY;
        if (
          Math.hypot(xs[i1] - xs[i0], ys[i1] - ys[i0]) > maxJump ||
          Math.hypot(xs[i2] - xs[i1], ys[i2] - ys[i1]) > maxJump
        ) {
          ctx.moveTo((xs[i1] + xs[i2]) * 0.5, (ys[i1] + ys[i2]) * 0.5);
          continue;
        }
        const mx1 = (xs[i1] + xs[i2]) * 0.5;
        const my1 = (ys[i1] + ys[i2]) * 0.5;
        ctx.quadraticCurveTo(xs[i1], ys[i1], mx1, my1);
      }
      ctx.lineTo(headX, headY);
    };

    const haloGrad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    haloGrad.addColorStop(0, `rgba(${haloRgb}, 0)`);
    haloGrad.addColorStop(0.4, `rgba(${haloRgb}, ${headAlpha * (0.1 + conv * 0.12) * vis})`);
    haloGrad.addColorStop(1, `rgba(${haloRgb}, ${headAlpha * (0.28 + conv * 0.24) * vis})`);

    const coreGrad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    coreGrad.addColorStop(0, `rgba(${coreRgb}, 0)`);
    coreGrad.addColorStop(0.45, `rgba(${coreRgb}, ${headAlpha * (0.22 + conv * 0.2) * vis})`);
    coreGrad.addColorStop(1, `rgba(${coreRgb}, ${headAlpha * (0.68 + conv * 0.26) * vis})`);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = 3.2 * wScale;
    traceSpline();
    ctx.stroke();

    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = 1.15 * wScale;
    traceSpline();
    ctx.stroke();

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
    ctx.arc(x, y, 2.7 * Math.min(1.5, scale), 0, Math.PI * 2);
    ctx.fill();
  }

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

    // 1. Dominant layered star-birth corona & cross starlight flares (atmospheric newborn star)
    if (bloom > 0.01 && collapse < 0.94) {
      const outerR = minDim * (0.16 + bloom * 0.42) * (1 - collapse * 0.74);
      const a = bloom * 0.92 * (1 - collapse * 0.84) * fadeOutFinal;
      if (a > 0.005) {
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR);
        grad.addColorStop(0, `rgba(255, 252, 246, ${Math.min(1, a)})`);
        grad.addColorStop(0.14, `rgba(245, 237, 228, ${a * 0.78})`);
        grad.addColorStop(0.38, `rgba(232, 211, 180, ${a * 0.38})`);
        grad.addColorStop(0.68, `rgba(178, 31, 59, ${a * 0.16})`);
        grad.addColorStop(1, "rgba(178, 31, 59, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.fill();

        // Luminous newborn star diffraction rays tapering smoothly inside corona aura
        const flareLen = outerR * 0.72;
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 4);
          const isDiag = i % 2 === 1;
          const armLen = isDiag ? flareLen * 0.52 : flareLen;
          const armAlpha = a * (isDiag ? 0.32 : 0.62);
          const lg = ctx.createLinearGradient(-armLen, 0, armLen, 0);
          lg.addColorStop(0, "rgba(232, 211, 180, 0)");
          lg.addColorStop(0.24, `rgba(232, 211, 180, ${armAlpha * 0.22})`);
          lg.addColorStop(0.5, `rgba(255, 251, 244, ${armAlpha})`);
          lg.addColorStop(0.76, `rgba(232, 211, 180, ${armAlpha * 0.22})`);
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
      }
    }

    // 2. Pinpoint luminous stardust motes drifting outward -> curling smoothly inward on contraction
    const count = this.reducedMotion ? 24 : BLOOM_SCATTER_CAPACITY;
    for (let i = 0; i < count; i++) {
      if (collapse <= 0.06) {
        const drag = Math.exp(-1.55 * dt);
        this.bloomVx[i] *= drag;
        this.bloomVy[i] *= drag;
        this.bloomX[i] += this.bloomVx[i] * dt;
        this.bloomY[i] += this.bloomVy[i] * dt;
      } else {
        const pull = (2.6 + collapse * 5.6) * dt;
        this.bloomX[i] = lerp(this.bloomX[i], cx, Math.min(1, pull));
        this.bloomY[i] = lerp(this.bloomY[i], cy, Math.min(1, pull));
      }

      const particleVis = (1 - Math.pow(collapse, 1.45)) * fadeOutFinal;
      const alpha = (0.76 - bloom * 0.14) * particleVis;
      if (alpha <= 0.008) continue;

      const r = Math.max(0.28, this.bloomSize[i] * 0.62 * (1 - collapse * 0.6));
      const haloR = r * 2.3;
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
    state: ConvergenceTimelineState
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
        const alpha = tw * 0.52 * galaxyVis;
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
      minDim * 0.09,
      state.bloomIntensity
    );
    const coreVis =
      state.reveal *
      (0.5 + 0.25 * state.breath + state.bloomIntensity * 0.7) *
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
    this.lastConv = 0;
    this.trailACount = 0;
    this.trailAHead = 0;
    this.trailBCount = 0;
    this.trailBHead = 0;
  }
}
