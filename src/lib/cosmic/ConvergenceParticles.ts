const TRAIL_CAPACITY = 36;
const AMBIENT_MOTES_CAPACITY = 20;
const BLOOM_SCATTER_CAPACITY = 44;
const FALLBACK_STARS_COUNT = 78;
const AMBIENT_RINGS_CAPACITY = 2;

export interface ConvergenceTimelineState {
  /** Phase 0 universe entrance visibility [0..1]. */
  reveal: number;
  /** Subtle central breath pulse [0..1]. */
  breath: number;
  /** Interaction-driven convergence progress [0..1]. */
  convergeProgress: number;
  /** Phase 6 central bloom intensity [0..1]. */
  bloomIntensity: number;
  /** Phase 7 inward collapse & galaxy dimming [0..1]. */
  collapseProgress: number;
  /** Final centered single point of light dimming to complete black [0..1]. */
  pinpointFade: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Manages Star A, Star B, curved locally-illuminated orbital arcs, faint central
 * gravitational rings, inward-drifting invitation motes, convergence trails,
 * convergence scatter bloom, inward collapse, and WebGL2-unavailable Canvas 2D fallback.
 * Uses pre-allocated typed arrays to keep per-frame GC allocations near zero.
 */
export class ConvergenceParticles {
  private width = 0;
  private height = 0;
  private reducedMotion = false;
  private useFallbackBackdrop = false;

  private simTime = 0;
  private ringEmitTimer = 1.6;
  private bloomSpawned = false;

  // Star A & Star B current coordinates + captured anchor on touch
  private starAx = 0;
  private starAy = 0;
  private starBx = 0;
  private starBy = 0;
  private anchorCaptured = false;
  private anchorAx = 0;
  private anchorAy = 0;
  private anchorBx = 0;
  private anchorBy = 0;

  // Ring buffers for Star A & Star B particle trails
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

  // Phase 2B periodic expanding gravitational rings
  private ringRadius = new Float32Array(AMBIENT_RINGS_CAPACITY);
  private ringMaxRadius = new Float32Array(AMBIENT_RINGS_CAPACITY);
  private ringAlpha = new Float32Array(AMBIENT_RINGS_CAPACITY);
  private ringActive = new Uint8Array(AMBIENT_RINGS_CAPACITY);

  // Phase 2C occasional faint dust motes drifting inward toward center orb
  private ambAngle = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambDist = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambSpeed = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambSize = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambLife = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambAge = new Float32Array(AMBIENT_MOTES_CAPACITY);
  private ambTone = new Uint8Array(AMBIENT_MOTES_CAPACITY); // 0=ivory, 1=champagne, 2=rose

  // Phase 6 convergence bloom scatter particles -> Phase 7 inward collapse pull
  private bloomX = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomY = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVx = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomVy = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomSize = new Float32Array(BLOOM_SCATTER_CAPACITY);
  private bloomTone = new Uint8Array(BLOOM_SCATTER_CAPACITY);
  private bloomWaveRadius = 0;
  private bloomWaveAlpha = 0;
  private bloomWave2Radius = 0;
  private bloomWave2Alpha = 0;

  // WebGL2 fallback starfield (only painted if WebGL2 Galaxy/Orb unavailable)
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
      this.fbSize[i] = 0.6 + Math.random() * 1.15;
      this.fbPhase[i] = Math.random() * Math.PI * 2;
      const roll = Math.random();
      this.fbTone[i] = roll < 0.56 ? 0 : roll < 0.9 ? 1 : 2;
    }
  }

  private seedAmbientMotes(): void {
    const count = this.reducedMotion ? 8 : AMBIENT_MOTES_CAPACITY;
    for (let i = 0; i < count; i++) {
      this.resetAmbientMote(i, Math.random());
    }
  }

  private resetAmbientMote(index: number, initialFraction = 0): void {
    this.ambAngle[index] = Math.random() * Math.PI * 2;
    this.ambDist[index] = 0.16 + Math.random() * 0.24;
    this.ambSpeed[index] = 0.025 + Math.random() * 0.032;
    this.ambSize[index] = 0.75 + Math.random() * 1.0;
    this.ambLife[index] = 3.6 + Math.random() * 3.8;
    this.ambAge[index] = this.ambLife[index] * initialFraction;
    const roll = Math.random();
    this.ambTone[index] = roll < 0.55 ? 0 : roll < 0.88 ? 1 : 2;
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

  private emitAmbientRing(): void {
    for (let i = 0; i < AMBIENT_RINGS_CAPACITY; i++) {
      if (!this.ringActive[i]) {
        this.ringActive[i] = 1;
        this.ringRadius[i] = Math.min(this.width, this.height) * 0.035;
        this.ringMaxRadius[i] = Math.min(this.width, this.height) * 0.44;
        this.ringAlpha[i] = 1;
        return;
      }
    }
  }

  private computeIdleStarPosition(star: "A" | "B", timeSec: number): [number, number] {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const minDim = Math.min(this.width, this.height);

    // Restrained safe-area horizontal bounds (~20% and ~80% on mobile, proportional on desktop)
    const maxOffsetX = Math.min(this.width * 0.3, minDim * 0.44);
    const orbitRx = maxOffsetX * 0.28;
    const orbitRy = minDim * 0.115;

    // Periodic gentle pull toward central gravitational core that curves away cleanly
    const approachCycle = 0.5 - 0.5 * Math.cos(timeSec * 0.72);
    const partialApproach = Math.pow(approachCycle, 2.2) * (this.reducedMotion ? 0.14 : 0.28);

    if (star === "A") {
      const baseX = cx - maxOffsetX;
      const baseY = cy - minDim * 0.035;
      const ang = timeSec * 0.42;
      const ox =
        Math.cos(ang) * orbitRx +
        Math.sin(ang * 1.63 + 0.7) * (orbitRx * 0.34);
      const oy =
        Math.sin(ang * 0.92) * orbitRy +
        Math.cos(ang * 0.58) * (orbitRy * 0.22);
      const ix = baseX + ox;
      const iy = baseY + oy;
      return [lerp(ix, cx - minDim * 0.09, partialApproach), lerp(iy, cy - minDim * 0.02, partialApproach)];
    }

    const baseX = cx + maxOffsetX;
    const baseY = cy + minDim * 0.035;
    const ang = timeSec * 0.34 + 2.1; // slightly slower complementary cadence
    const ox =
      Math.cos(ang) * (orbitRx * 0.94) -
      Math.sin(ang * 1.48 - 0.4) * (orbitRx * 0.32);
    const oy =
      Math.sin(ang * 0.88 + 0.5) * (orbitRy * 1.05) +
      Math.cos(ang * 0.64) * (orbitRy * 0.2);
    const ix = baseX + ox;
    const iy = baseY + oy;
    return [lerp(ix, cx + minDim * 0.09, partialApproach), lerp(iy, cy + minDim * 0.02, partialApproach)];
  }

  public triggerConvergenceBloom(): void {
    if (this.bloomSpawned) return;
    this.bloomSpawned = true;

    const minDim = Math.min(this.width, this.height);
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const count = this.reducedMotion ? 16 : BLOOM_SCATTER_CAPACITY;

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const speed = (this.reducedMotion ? 36 : 58) + Math.random() * minDim * 0.24;
      this.bloomX[i] = cx + Math.cos(ang) * 3;
      this.bloomY[i] = cy + Math.sin(ang) * 3;
      this.bloomVx[i] = Math.cos(ang) * speed;
      this.bloomVy[i] = Math.sin(ang) * speed;
      this.bloomSize[i] = 0.55 + Math.random() * 0.9;
      const roll = Math.random();
      this.bloomTone[i] = roll < 0.56 ? 0 : roll < 0.88 ? 1 : 2;
    }

    this.bloomWaveRadius = minDim * 0.02;
    this.bloomWaveAlpha = 0.55;
    this.bloomWave2Radius = minDim * 0.01;
    this.bloomWave2Alpha = 0.38;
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

    if (!this.reducedMotion) {
      this.simTime += dt;
    } else {
      this.simTime += dt * 0.28;
    }

    // 0. Canvas 2D fallback starfield & central soft core when WebGL2 is unavailable
    if (this.useFallbackBackdrop) {
      this.renderFallbackBackdrop(ctx, cx, cy, minDim, state);
    }

    // 1. Update Phase 2B periodic expanding faint gravitational rings (idle phase only)
    if (state.convergeProgress < 0.02 && state.reveal > 0.65 && !this.reducedMotion) {
      this.ringEmitTimer += dt;
      if (this.ringEmitTimer >= 4.4) {
        this.ringEmitTimer = 0;
        this.emitAmbientRing();
      }
    }

    for (let i = 0; i < AMBIENT_RINGS_CAPACITY; i++) {
      if (!this.ringActive[i]) continue;
      this.ringRadius[i] += dt * minDim * 0.088;
      const prog = this.ringRadius[i] / this.ringMaxRadius[i];
      if (prog >= 1) {
        this.ringActive[i] = 0;
        continue;
      }
      const alpha =
        Math.sin(prog * Math.PI) *
        0.085 *
        state.reveal *
        (1 - clamp01(state.collapseProgress * 1.5)) *
        fadeOutFinal;
      if (alpha > 0.004) {
        ctx.strokeStyle = `rgba(232, 211, 180, ${alpha})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(cx, cy, this.ringRadius[i], 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 2. Compute Star A & Star B positions (idle vs spiral convergence)
    const conv = clamp01(state.convergeProgress);
    if (conv <= 0.0001) {
      this.anchorCaptured = false;
      const [ax, ay] = this.computeIdleStarPosition("A", this.simTime);
      const [bx, by] = this.computeIdleStarPosition("B", this.simTime);
      this.starAx = ax;
      this.starAy = ay;
      this.starBx = bx;
      this.starBy = by;
    } else {
      if (!this.anchorCaptured) {
        this.anchorCaptured = true;
        this.anchorAx = this.starAx;
        this.anchorAy = this.starAy;
        this.anchorBx = this.starBx;
        this.anchorBy = this.starBy;
      }

      // Opposing spiral inward convergence (zero linear snap)
      const inv = 1 - conv;
      const radiusFactor = Math.pow(inv, 1.35);
      const swirlAngle = conv * Math.PI * (this.reducedMotion ? 1.1 : 2.35);

      const dxA = this.anchorAx - cx;
      const dyA = this.anchorAy - cy;
      const rA = Math.hypot(dxA, dyA) * radiusFactor;
      const a0 = Math.atan2(dyA, dxA) + swirlAngle;
      this.starAx = cx + Math.cos(a0) * rA;
      this.starAy = cy + Math.sin(a0) * rA;

      const dxB = this.anchorBx - cx;
      const dyB = this.anchorBy - cy;
      const rB = Math.hypot(dxB, dyB) * radiusFactor;
      const b0 = Math.atan2(dyB, dxB) + swirlAngle;
      this.starBx = cx + Math.cos(b0) * rB;
      this.starBy = cy + Math.sin(b0) * rB;
    }

    // 3. Render ultra-thin locally illuminated orbital curves during idle & early wake
    if (state.reveal > 0.25 && conv < 0.75) {
      const trackFade =
        state.reveal *
        (1 - clamp01(conv * 1.45)) *
        (1 - state.collapseProgress) *
        fadeOutFinal;
      this.renderLocalOrbitalCurve(ctx, "A", this.starAx, this.starAy, trackFade);
      this.renderLocalOrbitalCurve(ctx, "B", this.starBx, this.starBy, trackFade);
    }

    // 4. Faint coreward invitation dust motes (Phase 2C)
    if (state.collapseProgress < 0.7 && state.reveal > 0.4) {
      const moteCount = this.reducedMotion ? 8 : AMBIENT_MOTES_CAPACITY;
      const moteFade =
        state.reveal *
        (1 - clamp01(conv * 1.25)) *
        (1 - state.collapseProgress) *
        fadeOutFinal;

      for (let i = 0; i < moteCount; i++) {
        this.ambAge[i] += dt;
        if (this.ambAge[i] >= this.ambLife[i]) {
          this.resetAmbientMote(i, 0);
        }
        const t = this.ambAge[i] / this.ambLife[i];
        const radialPx = minDim * this.ambDist[i] * (1 - t * 0.78);
        const angle = this.ambAngle[i] + t * (this.reducedMotion ? 0.15 : 0.45);
        const mx = cx + Math.cos(angle) * radialPx;
        const my = cy + Math.sin(angle) * radialPx;
        const alpha = Math.sin(t * Math.PI) * 0.26 * moteFade;
        if (alpha <= 0.005) continue;

        const r = this.ambSize[i] * (1 - t * 0.35);
        ctx.fillStyle =
          this.ambTone[i] === 0
            ? `rgba(245, 237, 228, ${alpha})`
            : this.ambTone[i] === 1
              ? `rgba(232, 211, 180, ${alpha})`
              : `rgba(178, 31, 59, ${alpha * 0.85})`;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Update & draw Star A + Star B particle trails and star points
    if (state.reveal > 0.08 && state.collapseProgress < 0.55) {
      const starVis =
        clamp01((state.reveal - 0.15) / 0.85) *
        (1 - clamp01((conv - 0.92) / 0.08)) *
        (1 - state.collapseProgress) *
        fadeOutFinal;

      if (starVis > 0.005) {
        this.trailSampleAccum += dt;
        const sampleInterval = conv > 0 ? 0.016 : 0.036;
        if (this.trailSampleAccum >= sampleInterval) {
          this.trailSampleAccum = 0;
          this.pushTrailPoint("A", this.starAx, this.starAy);
          this.pushTrailPoint("B", this.starBx, this.starBy);
        }

        const trailDecay = (conv > 0 ? 1.55 : 0.95) * dt;
        for (let i = 0; i < TRAIL_CAPACITY; i++) {
          if (this.trailAAlpha[i] > 0) this.trailAAlpha[i] = Math.max(0, this.trailAAlpha[i] - trailDecay);
          if (this.trailBAlpha[i] > 0) this.trailBAlpha[i] = Math.max(0, this.trailBAlpha[i] - trailDecay);
        }

        this.renderStarTrail(ctx, "A", starVis, conv);
        this.renderStarTrail(ctx, "B", starVis, conv);

        // Star A: Warm ivory core + champagne halo
        this.renderSpecialStar(
          ctx,
          this.starAx,
          this.starAy,
          "rgba(245, 237, 228,",
          "rgba(232, 211, 180,",
          starVis,
          1.0 + conv * 0.25
        );

        // Star B: Slightly warmer champagne-rose tint
        this.renderSpecialStar(
          ctx,
          this.starBx,
          this.starBy,
          "rgba(232, 211, 180,",
          "rgba(216, 138, 155,",
          starVis,
          0.96 + conv * 0.25
        );
      }
    }

    // 6. Phase 6 Convergence Bloom + Phase 7 Inward Collapse Scatter
    if (this.bloomSpawned) {
      this.renderBloomAndCollapse(ctx, dt, cx, cy, minDim, state, fadeOutFinal);
    }

    // 7. Tiny lingering warm-white centered pinpoint at culmination of Phase 7 collapse
    if (state.collapseProgress > 0.35) {
      const pointBuild = clamp01((state.collapseProgress - 0.35) / 0.55);
      const alpha = pointBuild * fadeOutFinal;
      if (alpha > 0.004) {
        const radius = lerp(8, 2.2, state.collapseProgress);
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 3.8);
        grad.addColorStop(0, `rgba(245, 237, 228, ${alpha})`);
        grad.addColorStop(0.28, `rgba(232, 211, 180, ${alpha * 0.45})`);
        grad.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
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
        const alpha = tw * 0.48 * galaxyVis;
        ctx.fillStyle =
          this.fbTone[i] === 0
            ? `rgba(245, 237, 228, ${alpha})`
            : this.fbTone[i] === 1
              ? `rgba(232, 211, 180, ${alpha})`
              : `rgba(178, 31, 59, ${alpha * 0.7})`;
        ctx.beginPath();
        ctx.arc(sx, sy, this.fbSize[i], 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle fallback central gravitational Orb core
    const coreScale = lerp(
      minDim * 0.04,
      minDim * 0.065,
      state.bloomIntensity
    );
    const coreVis =
      state.reveal *
      (0.7 + 0.25 * state.breath + state.bloomIntensity * 0.6) *
      (1 - state.pinpointFade);
    if (coreVis > 0.005) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreScale);
      g.addColorStop(0, `rgba(245, 237, 228, ${Math.min(1, coreVis * 0.85)})`);
      g.addColorStop(0.35, `rgba(232, 211, 180, ${Math.min(1, coreVis * 0.36)})`);
      g.addColorStop(0.75, `rgba(178, 31, 59, ${Math.min(1, coreVis * 0.12)})`);
      g.addColorStop(1, "rgba(5, 5, 5, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, coreScale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderLocalOrbitalCurve(
    ctx: CanvasRenderingContext2D,
    star: "A" | "B",
    sx: number,
    sy: number,
    fade: number
  ): void {
    if (fade <= 0.01 || this.reducedMotion) return;
    const minDim = Math.min(this.width, this.height);
    const localRadius = minDim * 0.15;

    ctx.save();
    ctx.beginPath();
    const steps = 14;
    for (let i = -steps; i <= steps; i++) {
      const t = this.simTime + i * 0.16;
      const [px, py] = this.computeIdleStarPosition(star, t);
      if (i === -steps) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }

    const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, localRadius);
    const tint = star === "A" ? "245, 237, 228" : "232, 211, 180";
    grad.addColorStop(0, `rgba(${tint}, ${0.095 * fade})`);
    grad.addColorStop(0.6, `rgba(${tint}, ${0.032 * fade})`);
    grad.addColorStop(1, `rgba(${tint}, 0)`);

    ctx.strokeStyle = grad;
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.restore();
  }

  private renderStarTrail(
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
    if (count < 2) return;

    const rgb = star === "A" ? "245, 237, 228" : "232, 211, 180";
    const oldestIdx = count < TRAIL_CAPACITY ? 0 : head;

    ctx.save();
    ctx.lineCap = "round";
    for (let step = 1; step < count; step++) {
      const i0 = (oldestIdx + step - 1) % TRAIL_CAPACITY;
      const i1 = (oldestIdx + step) % TRAIL_CAPACITY;
      const a = Math.min(alphas[i0], alphas[i1]);
      if (a <= 0.02) continue;
      if (Math.hypot(xs[i1] - xs[i0], ys[i1] - ys[i0]) > 64) continue;

      const progress = step / (count - 1);
      const alpha = a * progress * (0.24 + conv * 0.22) * vis;
      ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
      ctx.lineWidth = (0.45 + progress * 0.9) * (1 + conv * 0.2);
      ctx.beginPath();
      ctx.moveTo(xs[i0], ys[i0]);
      ctx.lineTo(xs[i1], ys[i1]);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderSpecialStar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    coreRgbPrefix: string,
    haloRgbPrefix: string,
    vis: number,
    scale: number
  ): void {
    const haloRadius = 11 * scale;
    const halo = ctx.createRadialGradient(x, y, 0, x, y, haloRadius);
    halo.addColorStop(0, `${coreRgbPrefix} ${Math.min(1, 0.95 * vis)})`);
    halo.addColorStop(0.24, `${haloRgbPrefix} ${Math.min(1, 0.44 * vis)})`);
    halo.addColorStop(1, `${haloRgbPrefix} 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Subtle crisp star-point glint
    ctx.fillStyle = `rgba(245, 237, 228, ${Math.min(1, 0.98 * vis)})`;
    ctx.beginPath();
    ctx.arc(x, y, 1.55 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderBloomAndCollapse(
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

    // 1. Outward delicate wave rings (1 & 2)
    if (this.bloomWaveAlpha > 0.004) {
      this.bloomWaveRadius += dt * minDim * 0.24;
      this.bloomWaveAlpha = Math.max(0, this.bloomWaveAlpha - dt * 0.44);
      const a = this.bloomWaveAlpha * (1 - collapse * 0.85) * fadeOutFinal;
      if (a > 0.004) {
        ctx.strokeStyle = `rgba(232, 211, 180, ${a})`;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(cx, cy, this.bloomWaveRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (this.bloomWave2Alpha > 0.004) {
      this.bloomWave2Radius += dt * minDim * 0.16;
      this.bloomWave2Alpha = Math.max(0, this.bloomWave2Alpha - dt * 0.34);
      const a2 = this.bloomWave2Alpha * (1 - collapse * 0.9) * fadeOutFinal;
      if (a2 > 0.004) {
        ctx.strokeStyle = `rgba(216, 138, 155, ${a2})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(cx, cy, this.bloomWave2Radius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 2. Restrained central rose-champagne star-birth halo
    if (bloom > 0.01 && collapse < 0.85) {
      const r = minDim * (0.06 + bloom * 0.11) * (1 - collapse * 0.72);
      const a = bloom * 0.56 * (1 - collapse) * fadeOutFinal;
      if (a > 0.005) {
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, `rgba(245, 237, 228, ${a})`);
        grad.addColorStop(0.32, `rgba(232, 211, 180, ${a * 0.52})`);
        grad.addColorStop(0.7, `rgba(178, 31, 59, ${a * 0.2})`);
        grad.addColorStop(1, "rgba(178, 31, 59, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Restrained scatter particles -> gracefully pull inward to center on Phase 7 collapse
    const count = this.reducedMotion ? 16 : BLOOM_SCATTER_CAPACITY;
    for (let i = 0; i < count; i++) {
      if (collapse <= 0.05) {
        const drag = Math.exp(-1.95 * dt);
        this.bloomVx[i] *= drag;
        this.bloomVy[i] *= drag;
        this.bloomX[i] += this.bloomVx[i] * dt;
        this.bloomY[i] += this.bloomVy[i] * dt;
      } else {
        // Gently pull scattered star motes inward back toward center point
        const pull = (2.8 + collapse * 5.2) * dt;
        this.bloomX[i] = lerp(this.bloomX[i], cx, Math.min(1, pull));
        this.bloomY[i] = lerp(this.bloomY[i], cy, Math.min(1, pull));
      }

      const particleVis = (1 - Math.pow(collapse, 1.35)) * fadeOutFinal;
      const alpha = (0.58 - bloom * 0.12) * particleVis;
      if (alpha <= 0.008) continue;

      const r = Math.max(0.35, this.bloomSize[i] * (1 - collapse * 0.65));
      const haloR = r * 2.9;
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
      glow.addColorStop(0, `rgba(${toneRgb}, ${alpha})`);
      glow.addColorStop(0.42, `rgba(${toneRgb}, ${alpha * 0.35})`);
      glow.addColorStop(1, `rgba(${toneRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.bloomX[i], this.bloomY[i], haloR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  public reset(): void {
    this.bloomSpawned = false;
    this.anchorCaptured = false;
    this.trailACount = 0;
    this.trailAHead = 0;
    this.trailBCount = 0;
    this.trailBHead = 0;
    this.ringActive.fill(0);
    this.bloomWaveAlpha = 0;
    this.bloomWave2Alpha = 0;
  }
}
