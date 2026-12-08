const MAX_RIPPLE_MOTES = 10;

/**
 * Renders the touch-origin light disturbance anchored strictly at the user's
 * real tap/click coordinates (`clientX`, `clientY`), combining a warm-white center,
 * restrained champagne sweep ring, soft bloom, and short-lived curved trail particles.
 */
export class TouchRipple {
  private active = false;
  private x = 0;
  private y = 0;
  private elapsed = 0;
  private duration = 1.35;
  private maxRadius = 150;
  private reducedMotion = false;

  // Flat pre-allocated typed arrays for touch burst motes (zero per-frame allocations)
  private moteX = new Float32Array(MAX_RIPPLE_MOTES);
  private moteY = new Float32Array(MAX_RIPPLE_MOTES);
  private moteVx = new Float32Array(MAX_RIPPLE_MOTES);
  private moteVy = new Float32Array(MAX_RIPPLE_MOTES);
  private moteAge = new Float32Array(MAX_RIPPLE_MOTES);
  private moteLife = new Float32Array(MAX_RIPPLE_MOTES);
  private moteSize = new Float32Array(MAX_RIPPLE_MOTES);
  private moteCount = 0;

  public trigger(
    clientX: number,
    clientY: number,
    viewportWidth: number,
    viewportHeight: number,
    reducedMotion: boolean
  ): void {
    this.active = true;
    this.x = clientX;
    this.y = clientY;
    this.elapsed = 0;
    this.reducedMotion = reducedMotion;
    this.duration = reducedMotion ? 0.75 : 1.35;
    this.maxRadius = Math.min(Math.min(viewportWidth, viewportHeight) * 0.28, 165);

    this.moteCount = reducedMotion ? 4 : MAX_RIPPLE_MOTES;
    for (let i = 0; i < this.moteCount; i++) {
      const baseAngle = (i / this.moteCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const speed = (reducedMotion ? 26 : 44) + Math.random() * 78;
      this.moteX[i] = clientX + Math.cos(baseAngle) * 4;
      this.moteY[i] = clientY + Math.sin(baseAngle) * 4;
      this.moteVx[i] = Math.cos(baseAngle) * speed;
      this.moteVy[i] = Math.sin(baseAngle) * speed;
      this.moteAge[i] = 0;
      this.moteLife[i] = 0.45 + Math.random() * 0.52;
      this.moteSize[i] = 0.45 + Math.random() * 0.55;
    }
  }

  public stepAndRender(
    ctx: CanvasRenderingContext2D,
    dt: number,
    collapseFade = 0
  ): boolean {
    if (!this.active) return false;

    this.elapsed += dt;
    const progress = Math.min(1, this.elapsed / this.duration);
    const fadeMul = Math.max(0, 1 - collapseFade);

    // 1. Central warm-white micro-pinpoint flash & restrained radial bloom
    const flashAlpha = Math.exp(-progress * 5.4) * 0.85 * fadeMul;
    if (flashAlpha > 0.005) {
      const flashR = 18 + progress * 24;
      const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, flashR);
      grad.addColorStop(0, `rgba(245, 237, 228, ${flashAlpha})`);
      grad.addColorStop(0.32, `rgba(232, 211, 180, ${flashAlpha * 0.48})`);
      grad.addColorStop(0.68, `rgba(178, 31, 59, ${flashAlpha * 0.14})`);
      grad.addColorStop(1, "rgba(178, 31, 59, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(this.x, this.y, flashR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Thin champagne expanding optical ring (smooth cubic ease-out, feathered softness)
    const easeOut = 1 - Math.pow(1 - progress, 3);
    const ringRadius = 6 + easeOut * this.maxRadius;
    const ringAlpha = Math.sin(progress * Math.PI) * (1 - progress * 0.55) * 0.3 * fadeMul;
    if (ringAlpha > 0.004) {
      ctx.save();
      ctx.strokeStyle = `rgba(232, 211, 180, ${ringAlpha})`;
      ctx.lineWidth = this.reducedMotion ? 0.8 : 0.95 - progress * 0.45;
      ctx.beginPath();
      ctx.arc(this.x, this.y, ringRadius, 0, Math.PI * 2);
      ctx.stroke();

      // Secondary inner soft echo
      if (progress > 0.12 && !this.reducedMotion) {
        const innerR = ringRadius * 0.68;
        ctx.strokeStyle = `rgba(245, 237, 228, ${ringAlpha * 0.34})`;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.arc(this.x, this.y, innerR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Delicate curved touch-point motes
    let anyAlive = progress < 1;
    for (let i = 0; i < this.moteCount; i++) {
      this.moteAge[i] += dt;
      const life = this.moteLife[i];
      if (this.moteAge[i] >= life) continue;

      anyAlive = true;
      const t = this.moteAge[i] / life;
      // Subtle swirl + soft drag for organic liquid grace
      const swirlX = -this.moteVy[i] * 0.55 * dt;
      const swirlY = this.moteVx[i] * 0.55 * dt;
      this.moteVx[i] = (this.moteVx[i] + swirlX) * Math.exp(-2.1 * dt);
      this.moteVy[i] = (this.moteVy[i] + swirlY) * Math.exp(-2.1 * dt);
      this.moteX[i] += this.moteVx[i] * dt;
      this.moteY[i] += this.moteVy[i] * dt;

      const alpha = Math.sin(t * Math.PI) * 0.62 * fadeMul;
      if (alpha <= 0.01) continue;

      const radius = this.moteSize[i] * (1 - t * 0.3);
      const glow = ctx.createRadialGradient(
        this.moteX[i],
        this.moteY[i],
        0,
        this.moteX[i],
        this.moteY[i],
        radius * 2.4
      );
      glow.addColorStop(0, `rgba(245, 237, 228, ${alpha * 0.72})`);
      glow.addColorStop(0.45, `rgba(232, 211, 180, ${alpha * 0.32})`);
      glow.addColorStop(1, "rgba(232, 211, 180, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.moteX[i], this.moteY[i], radius * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!anyAlive) {
      this.active = false;
    }
    return this.active;
  }

  public reset(): void {
    this.active = false;
    this.elapsed = 0;
    this.moteCount = 0;
  }
}
