const MAX_RIPPLE_MOTES = 16;
const STREAM_HISTORY = 24;

/**
 * Coordinates the exact touch-origin (`clientX`, `clientY`) optical light disturbance
 * for Act I (The Acknowledgement):
 * 1. Immediate pinpoint warm-white bloom at touch coordinates.
 * 2. Low-intensity gravitational light whisper travelling outward across the starfield.
 * 3. Curved single-path flowing energy ribbon into the central Orb core.
 * 4. Delicate swirling stardust motes around the touch origin.
 */
export class TouchRipple {
  private active = false;
  private x = 0;
  private y = 0;
  private targetX = 0;
  private targetY = 0;
  private ctrlX = 0;
  private ctrlY = 0;
  private elapsed = 0;
  private duration = 1.45;
  private waveMaxRadius = 380;
  private reducedMotion = false;

  // Flowing energy head & tapered trail from touch point -> central core
  private headX = 0;
  private headY = 0;
  private trailX = new Float32Array(STREAM_HISTORY);
  private trailY = new Float32Array(STREAM_HISTORY);
  private trailAlpha = new Float32Array(STREAM_HISTORY);
  private trailCount = 0;
  private trailHead = 0;
  private sampleAccum = 0;

  // Delicate stardust motes fanning gently at the touch origin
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
    this.targetX = viewportWidth * 0.5;
    this.targetY = viewportHeight * 0.5;

    // Gentle orthogonal curve arc from fingertip toward central gravitational core
    const dx = this.targetX - clientX;
    const dy = this.targetY - clientY;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 1 ? -dy / dist : 0;
    const ny = dist > 1 ? dx / dist : 1;
    const arcOffset =
      Math.min(96, Math.max(30, dist * 0.28)) * (clientX < this.targetX ? 1 : -1);
    this.ctrlX = (clientX + this.targetX) * 0.5 + nx * arcOffset;
    this.ctrlY = (clientY + this.targetY) * 0.5 + ny * arcOffset;

    this.headX = clientX;
    this.headY = clientY;
    this.trailCount = 0;
    this.trailHead = 0;
    this.sampleAccum = 0;

    this.elapsed = 0;
    this.reducedMotion = reducedMotion;
    this.duration = reducedMotion ? 0.65 : 1.48;
    this.waveMaxRadius = Math.max(viewportWidth, viewportHeight) * 0.72;

    this.moteCount = reducedMotion ? 6 : MAX_RIPPLE_MOTES;
    for (let i = 0; i < this.moteCount; i++) {
      const baseAngle = (i / this.moteCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
      const speed = (reducedMotion ? 18 : 34) + Math.random() * 64;
      this.moteX[i] = clientX;
      this.moteY[i] = clientY;
      this.moteVx[i] = Math.cos(baseAngle) * speed + dx * 0.1;
      this.moteVy[i] = Math.sin(baseAngle) * speed + dy * 0.1;
      this.moteAge[i] = 0;
      this.moteLife[i] = (reducedMotion ? 0.45 : 0.68) + Math.random() * 0.55;
      this.moteSize[i] = 0.5 + Math.random() * 0.65;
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

    // 1. Warm optical bloom right at exact touch coordinates (preserves anchor for telemetry)
    const flashAlpha = Math.exp(-progress * 3.8) * 0.94 * fadeMul;
    if (flashAlpha > 0.005) {
      const flashR = 24 + progress * 38;
      const grad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, flashR);
      grad.addColorStop(0, `rgba(255, 250, 244, ${flashAlpha})`);
      grad.addColorStop(0.22, `rgba(245, 237, 228, ${flashAlpha * 0.68})`);
      grad.addColorStop(0.55, `rgba(232, 211, 180, ${flashAlpha * 0.25})`);
      grad.addColorStop(0.84, `rgba(178, 31, 59, ${flashAlpha * 0.08})`);
      grad.addColorStop(1, "rgba(178, 31, 59, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(this.x, this.y, flashR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Wide, ultra-soft atmospheric gravitational whisper travelling outward through starfield
    if (!this.reducedMotion) {
      const easeWave = 1 - Math.pow(1 - progress, 2.4);
      const waveR = 26 + easeWave * this.waveMaxRadius;
      const bandWidth = Math.max(46, waveR * 0.34);
      const waveAlpha =
        Math.sin(Math.min(1, progress / 0.92) * Math.PI) *
        (1 - progress * 0.65) *
        0.085 *
        fadeMul;
      if (waveAlpha > 0.003) {
        const innerR = Math.max(0, waveR - bandWidth);
        const outerR = waveR + bandWidth * 0.7;
        const wGrad = ctx.createRadialGradient(
          this.x,
          this.y,
          innerR,
          this.x,
          this.y,
          outerR
        );
        wGrad.addColorStop(0, "rgba(232, 211, 180, 0)");
        wGrad.addColorStop(0.52, `rgba(232, 211, 180, ${waveAlpha})`);
        wGrad.addColorStop(0.78, `rgba(216, 138, 155, ${waveAlpha * 0.4})`);
        wGrad.addColorStop(1, "rgba(178, 31, 59, 0)");
        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.arc(this.x, this.y, outerR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Flowing energy stream travelling smoothly from touch point -> central gravitational core
    const streamT = Math.min(1, progress / 0.76);
    if (streamT < 1 && Math.hypot(this.targetX - this.x, this.targetY - this.y) > 22) {
      const easedStream =
        streamT < 0.5
          ? 4 * streamT * streamT * streamT
          : 1 - Math.pow(-2 * streamT + 2, 3) / 2;
      const m = 1 - easedStream;
      this.headX =
        m * m * this.x +
        2 * m * easedStream * this.ctrlX +
        easedStream * easedStream * this.targetX;
      this.headY =
        m * m * this.y +
        2 * m * easedStream * this.ctrlY +
        easedStream * easedStream * this.targetY;

      this.sampleAccum += dt;
      if (this.sampleAccum >= 0.014) {
        this.sampleAccum = 0;
        this.trailX[this.trailHead] = this.headX;
        this.trailY[this.trailHead] = this.headY;
        this.trailAlpha[this.trailHead] = 1;
        this.trailHead = (this.trailHead + 1) % STREAM_HISTORY;
        if (this.trailCount < STREAM_HISTORY) this.trailCount++;
      }

      const headGlowAlpha = Math.sin(streamT * Math.PI) * 0.74 * fadeMul;
      if (headGlowAlpha > 0.01) {
        const g = ctx.createRadialGradient(this.headX, this.headY, 0, this.headX, this.headY, 5.5);
        g.addColorStop(0, `rgba(255, 250, 244, ${headGlowAlpha})`);
        g.addColorStop(0.45, `rgba(232, 211, 180, ${headGlowAlpha * 0.42})`);
        g.addColorStop(1, "rgba(232, 211, 180, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(this.headX, this.headY, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Continuous single-path ribbon stroke (zero overlapping cap beads)
    const decay = dt * 1.45;
    for (let i = 0; i < STREAM_HISTORY; i++) {
      if (this.trailAlpha[i] > 0) this.trailAlpha[i] = Math.max(0, this.trailAlpha[i] - decay);
    }
    if (this.trailCount >= 3 && fadeMul > 0.01) {
      const oldest = this.trailCount < STREAM_HISTORY ? 0 : this.trailHead;
      const tailI = oldest;
      const headI = (oldest + this.trailCount - 1) % STREAM_HISTORY;
      const tailAlpha = this.trailAlpha[tailI] * fadeMul * 0.04;
      const headAlpha = this.trailAlpha[headI] * fadeMul * 0.54;
      const grad = ctx.createLinearGradient(
        this.trailX[tailI],
        this.trailY[tailI],
        this.trailX[headI],
        this.trailY[headI]
      );
      grad.addColorStop(0, `rgba(232, 211, 180, ${tailAlpha})`);
      grad.addColorStop(1, `rgba(245, 237, 228, ${headAlpha})`);

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.moveTo(this.trailX[tailI], this.trailY[tailI]);
      for (let s = 1; s < this.trailCount - 1; s++) {
        const i1 = (oldest + s) % STREAM_HISTORY;
        const i2 = (oldest + s + 1) % STREAM_HISTORY;
        const mx = (this.trailX[i1] + this.trailX[i2]) * 0.5;
        const my = (this.trailY[i1] + this.trailY[i2]) * 0.5;
        ctx.quadraticCurveTo(this.trailX[i1], this.trailY[i1], mx, my);
      }
      ctx.lineTo(this.trailX[headI], this.trailY[headI]);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Delicate curved stardust sparkles at touch point
    let anyAlive = progress < 1;
    for (let i = 0; i < this.moteCount; i++) {
      this.moteAge[i] += dt;
      const life = this.moteLife[i];
      if (this.moteAge[i] >= life) continue;

      anyAlive = true;
      const t = this.moteAge[i] / life;
      const swirlX = -this.moteVy[i] * 0.42 * dt;
      const swirlY = this.moteVx[i] * 0.42 * dt;
      this.moteVx[i] = (this.moteVx[i] + swirlX) * Math.exp(-1.9 * dt);
      this.moteVy[i] = (this.moteVy[i] + swirlY) * Math.exp(-1.9 * dt);
      this.moteX[i] += this.moteVx[i] * dt;
      this.moteY[i] += this.moteVy[i] * dt;

      const alpha = Math.sin(t * Math.PI) * 0.78 * fadeMul;
      if (alpha <= 0.01) continue;

      const radius = this.moteSize[i] * (1 - t * 0.35);
      const glow = ctx.createRadialGradient(
        this.moteX[i],
        this.moteY[i],
        0,
        this.moteX[i],
        this.moteY[i],
        radius * 2.8
      );
      glow.addColorStop(0, `rgba(245, 237, 228, ${alpha})`);
      glow.addColorStop(0.42, `rgba(232, 211, 180, ${alpha * 0.42})`);
      glow.addColorStop(1, "rgba(232, 211, 180, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(this.moteX[i], this.moteY[i], radius * 2.8, 0, Math.PI * 2);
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
    this.trailCount = 0;
  }
}
