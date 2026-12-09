export interface CosmicRenderBudget {
  isCompactMobile: boolean;
  pixelRatioRaw: number;
  galaxyDpr: number;
  galaxyLayers: number;
  orbDpr: number;
  overlayDpr: number;
  birthDpr: number;
  birthParticleCount: number;
  birthCanvasSizePx: number;
}

export interface CosmicPerfSnapshot {
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
  galaxyDpr: number;
  galaxyLayers: number;
  orbDpr: number;
  overlayDpr: number;
  birthDpr: number;
  birthParticles: number;
  activeWebGLContexts: number;
  frameCount: number;
  avgMs: number;
  fps: number;
  p50Ms: number;
  p95Ms: number;
  low1PercentFps: number;
  longFramesOver16Ms: number;
  longFramesOver33Ms: number;
  shaderCompileMs: number;
}

const COSMIC_PIXEL_BUDGET = 4.5e6;

/**
 * Computes device-aware GPU & Canvas DPR limits adapted from CrystalizedBall's pixel budget.
 * Keeps total active mobile pixels ~70% lower than unthrottled DPR=2 multi-canvas stacking
 * while preserving crisp vector trails and sharp star cores.
 */
export function computeCosmicBudget(
  width: number,
  height: number,
  rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  reducedMotion = false
): CosmicRenderBudget {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const area = safeW * safeH;
  const minDim = Math.min(safeW, safeH);
  const isCompactMobile = minDim < 700;

  const galaxyBudget = isCompactMobile ? 1.05e6 : 2.3e6;
  const overlayBudget = isCompactMobile ? 2.1e6 : COSMIC_PIXEL_BUDGET;

  const galaxyDpr = Math.max(
    0.75,
    Math.min(rawDpr, isCompactMobile ? 1.15 : 1.5, Math.sqrt(galaxyBudget / area))
  );
  const orbDpr = Math.max(0.7, Math.min(rawDpr, isCompactMobile ? 0.85 : 1.1));
  const overlayDpr = Math.max(
    1,
    Math.min(rawDpr, isCompactMobile ? 1.5 : 2, Math.sqrt(overlayBudget / area))
  );

  const birthCanvasSizePx = Math.round(
    Math.min(Math.max(240, minDim * 0.78), 460)
  );
  const birthDpr = Math.max(
    0.85,
    Math.min(
      rawDpr,
      isCompactMobile ? 1.25 : 1.75,
      Math.sqrt(COSMIC_PIXEL_BUDGET / (birthCanvasSizePx * birthCanvasSizePx))
    )
  );

  const birthParticleCount = reducedMotion
    ? 220
    : isCompactMobile
      ? 920
      : 2100;

  return {
    isCompactMobile,
    pixelRatioRaw: rawDpr,
    galaxyDpr,
    galaxyLayers: isCompactMobile ? 3 : 4,
    orbDpr,
    overlayDpr,
    birthDpr,
    birthParticleCount,
    birthCanvasSizePx,
  };
}

/**
 * Bounded rolling frame-time recorder (zero per-frame allocations) exposing percentile
 * metrics cleanly for dev profiling and Playwright performance verification.
 */
export class CosmicPerfMonitor {
  private readonly samples = new Float32Array(240);
  private sampleCount = 0;
  private sampleHead = 0;
  private totalFrames = 0;
  private totalMs = 0;
  private long16 = 0;
  private long33 = 0;
  private shaderCompileMs = 0;

  public addShaderCompileMs(ms: number): void {
    this.shaderCompileMs += Math.max(0, ms);
  }

  public recordFrameMs(deltaMs: number): void {
    if (deltaMs <= 0 || deltaMs > 500) return;
    this.totalFrames++;
    this.totalMs += deltaMs;
    if (deltaMs > 16.7) this.long16++;
    if (deltaMs > 33.3) this.long33++;

    this.samples[this.sampleHead] = deltaMs;
    this.sampleHead = (this.sampleHead + 1) % this.samples.length;
    if (this.sampleCount < this.samples.length) this.sampleCount++;
  }

  public getSnapshot(
    budget: CosmicRenderBudget,
    width: number,
    height: number,
    activeWebGLContexts: number
  ): CosmicPerfSnapshot {
    const count = this.sampleCount;
    let p50 = 0;
    let p95 = 0;
    let low1Fps = 0;

    if (count > 0) {
      const sorted = Array.from(this.samples.subarray(0, count)).sort((a, b) => a - b);
      p50 = sorted[Math.floor((count - 1) * 0.5)];
      p95 = sorted[Math.floor((count - 1) * 0.95)];
      const p99 = sorted[Math.floor((count - 1) * 0.99)];
      low1Fps = p99 > 0 ? Math.round((1000 / p99) * 10) / 10 : 0;
    }

    const avgMs = this.totalFrames > 0 ? this.totalMs / this.totalFrames : 0;
    const fps = avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0;

    return {
      viewportWidth: width,
      viewportHeight: height,
      devicePixelRatio: budget.pixelRatioRaw,
      galaxyDpr: Number(budget.galaxyDpr.toFixed(2)),
      galaxyLayers: budget.galaxyLayers,
      orbDpr: Number(budget.orbDpr.toFixed(2)),
      overlayDpr: Number(budget.overlayDpr.toFixed(2)),
      birthDpr: Number(budget.birthDpr.toFixed(2)),
      birthParticles: budget.birthParticleCount,
      activeWebGLContexts,
      frameCount: this.totalFrames,
      avgMs: Number(avgMs.toFixed(2)),
      fps,
      p50Ms: Number(p50.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      low1PercentFps: low1Fps,
      longFramesOver16Ms: this.long16,
      longFramesOver33Ms: this.long33,
      shaderCompileMs: Number(this.shaderCompileMs.toFixed(2)),
    };
  }
}
