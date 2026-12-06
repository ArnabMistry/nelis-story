import gsap from "gsap";
import { ANIMATION_TIMING } from "@/config/animation";
import type { ScreenOrigin } from "@/types/story";
import type { TextTargetPoint } from "./TextTargetSampler";

export type EngineStage =
  | "idle"
  | "launching"
  | "anticipation"
  | "firework"
  | "letter-active"
  | "resting";

export interface AnchorBox {
  docLeft: number;
  docTop: number;
}

export interface TextWaveRequest {
  sectionId: string;
  targets: TextTargetPoint[];
  anchor: AnchorBox;
  durationMs: number;
  maxAssigned?: number;
  onFormationPeak?: () => void;
  onWaveComplete?: () => void;
}

type Tone = TextTargetPoint["tone"];
type ParticleRole = "free" | "firework" | "forming" | "ambient";

interface ColorRgb {
  r: number;
  g: number;
  b: number;
}

const PALETTE: Record<Tone, ColorRgb> = {
  champagne: { r: 244, g: 220, b: 203 }, // #F4DCCB Champagne Light
  ivory: { r: 245, g: 237, b: 228 },     // #F5EDE4 Warm Ivory
  rose: { r: 216, g: 138, b: 155 },      // #D88A9B Muted Rose
  crimson: { r: 178, g: 31, b: 59 },     // #B21F3B Stargazer Crimson
};

const TRAIL_LEN = 5;

interface PooledParticle {
  role: ParticleRole;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  drag: number;
  swirl: number;
  age: number;
  life: number;
  size: number;
  alpha: number;
  baseAlpha: number;
  tone: Tone;
  longTrail: boolean;
  sparkle: boolean;
  twinklePhase: number;
  // Trailing ribbon points stored in preallocated arrays (no per-frame allocation)
  trailX: Float32Array;
  trailY: Float32Array;
  trailCount: number;
  // Target-formation fields (valid when role === "forming")
  sectionId: string;
  targetLx: number;
  targetLy: number;
  startX: number;
  startY: number;
  ctrlX: number;
  ctrlY: number;
  formDelay: number;
  formDuration: number;
  formElapsed: number;
  settled: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - Math.pow(1 - k, 3);
}

function easeInOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

export function computeAdaptiveParticleBudget(): number {
  if (typeof window === "undefined") return 320;
  const width = window.innerWidth;
  const dpr = window.devicePixelRatio || 1;
  const cores =
    typeof navigator !== "undefined" && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;

  if (width < 768) {
    if (cores <= 4 || dpr <= 1.25 || width <= 340) {
      return 190; // Low-end mobile budget (120–220)
    }
    return 360; // Standard mobile budget (250–450)
  }

  return 580; // Desktop budget (450–700)
}

function createPooledParticle(): PooledParticle {
  return {
    role: "free",
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ax: 0,
    ay: 0,
    drag: 1.5,
    swirl: 0,
    age: 0,
    life: 1,
    size: 1.5,
    alpha: 0,
    baseAlpha: 0.85,
    tone: "champagne",
    longTrail: false,
    sparkle: false,
    twinklePhase: Math.random() * Math.PI * 2,
    trailX: new Float32Array(TRAIL_LEN),
    trailY: new Float32Array(TRAIL_LEN),
    trailCount: 0,
    sectionId: "",
    targetLx: 0,
    targetLy: 0,
    startX: 0,
    startY: 0,
    ctrlX: 0,
    ctrlY: 0,
    formDelay: 0,
    formDuration: 0.7,
    formElapsed: 0,
    settled: false,
  };
}

export class ParticleEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pool: PooledParticle[];
  private budget: number;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private scrollY = 0;

  private stage: EngineStage = "idle";
  private reducedMotion = false;

  // Spark & firework state driven smoothly by GSAP tweens
  private sparkState = {
    x: 0,
    y: 0,
    alpha: 0,
    scale: 1,
    trailGlow: 0,
  };
  private sparkHistory: Array<{ x: number; y: number }> = [];
  private ringState = {
    x: 0,
    y: 0,
    radius: 0,
    maxRadius: 180,
    alpha: 0,
  };
  private flashState = {
    x: 0,
    y: 0,
    radius: 140,
    alpha: 0,
  };

  private sectionAnchors = new Map<string, AnchorBox>();
  private activeWave: {
    sectionId: string;
    durationSec: number;
    elapsedSec: number;
    peakFired: boolean;
    completeFired: boolean;
    onFormationPeak?: () => void;
    onWaveComplete?: () => void;
  } | null = null;

  private timeline: gsap.core.Timeline | null = null;
  private rafId = 0;
  private lastNow = 0;
  private totalTime = 0;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable for ParticleEngine");
    }

    this.canvas = canvas;
    this.ctx = ctx;
    this.reducedMotion = reducedMotion;
    this.budget = computeAdaptiveParticleBudget();
    this.pool = Array.from({ length: this.budget }, createPooledParticle);

    this.handleResize();
    this.scrollY = typeof window !== "undefined" ? window.scrollY : 0;

    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.handleResize, { passive: true });
      window.addEventListener("scroll", this.handleScroll, { passive: true });
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public getPoolSize(): number {
    return this.budget;
  }

  public getViewportSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  public updateSectionAnchor(sectionId: string, anchor: AnchorBox): void {
    this.sectionAnchors.set(sectionId, anchor);
  }

  private handleScroll = (): void => {
    this.scrollY = window.scrollY;
  };

  private handleResize = (): void => {
    if (typeof window === "undefined") return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  };

  private handleVisibility = (): void => {
    if (this.destroyed) return;
    if (document.hidden) {
      if (this.rafId) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      this.timeline?.pause();
    } else {
      this.timeline?.resume();
      this.ensureLoop();
    }
  };

  private ensureLoop(): void {
    if (this.destroyed || this.rafId || (typeof document !== "undefined" && document.hidden)) {
      return;
    }
    this.lastNow = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  /**
   * Launches the luminous spark from the exact SVG heart center, executes
   * the anticipation pause, erupts into the celestial Stargazer firework, and notifies
   * when firework expansion reaches the moment to transition into letter formation.
   */
  public launchHeartFirework(
    origin: ScreenOrigin,
    callbacks: {
      onLaunchPeak?: () => void;
      onExplosionStart?: () => void;
      onReadyForLetter?: () => void;
    }
  ): void {
    if (this.destroyed) return;
    this.timeline?.kill();

    const startX = clamp(origin.x, 24, Math.max(24, this.width - 24));
    const startY = clamp(origin.y, 40, Math.max(40, this.height - 24));
    const apexX = this.width * 0.5;
    const apexY = clamp(this.height * 0.27, 96, 235);

    this.sparkHistory = [];
    this.resetPool();

    if (this.reducedMotion) {
      this.stage = "firework";
      this.flashState = { x: apexX, y: apexY, radius: 75, alpha: 0 };
      this.ringState = {
        x: apexX,
        y: apexY,
        radius: 10,
        maxRadius: Math.min(this.width, this.height) * 0.24,
        alpha: 0,
      };

      const tl = gsap.timeline();
      this.timeline = tl;

      tl.to(this.flashState, {
        alpha: 0.42,
        duration: 0.28,
        ease: "power2.out",
      })
        .to(
          this.ringState,
          {
            radius: this.ringState.maxRadius,
            alpha: 0.28,
            duration: 0.5,
            ease: "power2.out",
          },
          "<"
        )
        .call(() => callbacks.onExplosionStart?.(), [], 0.15)
        .call(() => callbacks.onReadyForLetter?.(), [], 0.36)
        .to([this.flashState, this.ringState], {
          alpha: 0,
          duration: 0.38,
          ease: "power2.inOut",
        });

      this.ensureLoop();
      return;
    }

    const launchSec = ANIMATION_TIMING.sparkLaunchMs / 1000;
    const pauseSec = ANIMATION_TIMING.fireworkAnticipationMs / 1000;
    const readyDelaySec =
      (ANIMATION_TIMING.fireworkExplosionMs * 0.72) / 1000;

    this.stage = "launching";
    this.sparkState = {
      x: startX,
      y: startY,
      alpha: 0,
      scale: 0.9,
      trailGlow: 0.4,
    };

    const proxy = { t: 0 };
    const ctrlX = lerp(startX, apexX, 0.5) + clamp(this.width * 0.04, 10, 26);
    const ctrlY = lerp(startY, apexY, 0.48);

    const tl = gsap.timeline();
    this.timeline = tl;

    // Stage 1: Spark emergence & elegant curved ascent
    tl.to(this.sparkState, {
      alpha: 1,
      scale: 1.12,
      trailGlow: 1,
      duration: Math.min(0.24, launchSec * 0.3),
      ease: "power2.out",
    });

    tl.to(
      proxy,
      {
        t: 1,
        duration: launchSec,
        ease: "power2.in",
        onUpdate: () => {
          const p = proxy.t;
          const m = 1 - p;
          const nx = m * m * startX + 2 * m * p * ctrlX + p * p * apexX;
          const ny = m * m * startY + 2 * m * p * ctrlY + p * p * apexY;
          this.sparkState.x = nx;
          this.sparkState.y = ny;

          this.sparkHistory.push({ x: nx, y: ny });
          if (this.sparkHistory.length > 26) {
            this.sparkHistory.shift();
          }

          if (p > 0.08 && Math.random() < 0.72) {
            this.spawnLaunchEmber(nx, ny);
          }
        },
      },
      0
    );

    // Stage 2: Brief anticipation pause at upper sky
    tl.call(() => {
      this.stage = "anticipation";
      callbacks.onLaunchPeak?.();
    });
    tl.to(this.sparkState, {
      scale: 0.78,
      alpha: 0.92,
      duration: pauseSec,
      ease: "sine.inOut",
    });

    // Stage 3: Big Stargazer Firework Explosion
    tl.call(() => {
      this.stage = "firework";
      this.sparkState.alpha = 0;
      this.sparkHistory.length = 0;
      this.triggerFireworkExplosion(apexX, apexY);
      callbacks.onExplosionStart?.();
    });

    tl.to(
      this.flashState,
      {
        alpha: 0,
        radius: Math.min(this.width, this.height) * 0.34,
        duration: 0.62,
        ease: "power3.out",
      },
      ">0"
    );

    tl.to(
      this.ringState,
      {
        radius: this.ringState.maxRadius,
        duration: 0.88,
        ease: "power2.out",
      },
      "<"
    );

    tl.to(
      this.ringState,
      {
        alpha: 0,
        duration: 0.56,
        ease: "power2.in",
      },
      "<0.24"
    );

    // Stage 4 Signal: Begin flowing particles into the Title while explosion trails shimmer
    tl.call(
      () => {
        this.stage = "letter-active";
        callbacks.onReadyForLetter?.();
      },
      [],
      `>-${Math.max(0.15, 0.88 - readyDelaySec)}`
    );

    this.ensureLoop();
  }

  private triggerFireworkExplosion(ox: number, oy: number): void {
    const spreadScale = clamp(Math.min(this.width, this.height) / 420, 0.72, 1.35);

    this.flashState = {
      x: ox,
      y: oy,
      radius: 56 * spreadScale,
      alpha: 0.94,
    };

    this.ringState = {
      x: ox,
      y: oy,
      radius: 8,
      maxRadius: Math.min(this.width * 0.44, this.height * 0.32),
      alpha: 0.58,
    };

    // Keep particle spread safely within the visible viewport
    const maxHorizReach = Math.max(120, this.width * 0.46);
    const maxSpeedLimit = maxHorizReach * 1.65;

    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      p.role = "firework";
      p.x = ox + (Math.random() - 0.5) * 4;
      p.y = oy + (Math.random() - 0.5) * 4;
      p.trailCount = 0;

      // Blend concentric crown + inner bouquet burst (avoid uniform spoke lines)
      const angle = Math.random() * Math.PI * 2;
      const layerRoll = Math.random();
      const baseSpeed =
        layerRoll < 0.25
          ? 52 + Math.random() * 88 // Delicate inner heart core
          : layerRoll < 0.78
            ? 128 + Math.random() * 145 // Main luminous Stargazer petals
            : 230 + Math.random() * 115; // Distant graceful streamers

      const speed = Math.min(maxSpeedLimit, baseSpeed * spreadScale);
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 18;
      p.ax = (Math.random() - 0.5) * 14;
      p.ay = 26 + Math.random() * 28; // Restrained midnight gravity
      p.drag = 1.15 + Math.random() * 0.85;
      p.swirl = (Math.random() < 0.5 ? 1 : -1) * (0.25 + Math.random() * 0.85);

      p.age = 0;
      p.life = 1.85 + Math.random() * 1.45;
      p.size = layerRoll < 0.2 ? 0.95 + Math.random() * 0.7 : 1.15 + Math.random() * 1.45;
      p.baseAlpha = 0.72 + Math.random() * 0.28;
      p.alpha = p.baseAlpha;
      p.longTrail = layerRoll >= 0.76 && i % 2 === 0;
      p.sparkle = i % 5 === 0;

      const colorRoll = Math.random();
      if (colorRoll < 0.42) {
        p.tone = "champagne";
      } else if (colorRoll < 0.68) {
        p.tone = "ivory";
      } else if (colorRoll < 0.9) {
        p.tone = "rose";
      } else {
        p.tone = "crimson";
      }
    }
  }

  private spawnLaunchEmber(x: number, y: number): void {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.role === "free") {
        p.role = "ambient";
        p.x = x + (Math.random() - 0.5) * 5;
        p.y = y + (Math.random() - 0.5) * 5;
        p.vx = (Math.random() - 0.5) * 26;
        p.vy = 22 + Math.random() * 34;
        p.ax = 0;
        p.ay = 14;
        p.drag = 1.4;
        p.swirl = 0;
        p.age = 0;
        p.life = 0.45 + Math.random() * 0.45;
        p.size = 0.9 + Math.random() * 1.1;
        p.baseAlpha = 0.65;
        p.alpha = p.baseAlpha;
        p.tone = Math.random() < 0.35 ? "crimson" : "champagne";
        p.longTrail = false;
        p.sparkle = false;
        p.trailCount = 0;
        return;
      }
    }
  }

  /**
   * Transitions live firework / ambient particles smoothly into a wave forming the
   * requested letter section's glyph coordinates, recycling pool slots without allocation.
   */
  public startTextWave(request: TextWaveRequest): void {
    if (this.destroyed || this.reducedMotion) {
      request.onFormationPeak?.();
      request.onWaveComplete?.();
      return;
    }

    const { sectionId, targets, anchor, durationMs } = request;
    this.sectionAnchors.set(sectionId, anchor);

    if (targets.length === 0) {
      request.onFormationPeak?.();
      request.onWaveComplete?.();
      return;
    }

    const maxAssigned = Math.min(
      targets.length,
      request.maxAssigned ?? Math.floor(this.pool.length * 0.86)
    );
    const waveSec = Math.max(0.45, durationMs / 1000);

    // Gather reusable candidate indices: prefer active firework/ambient particles first, then free slots, then settled previous waves
    const candidateIndices: number[] = [];
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].role === "firework") candidateIndices.push(i);
    }
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].role === "ambient") candidateIndices.push(i);
    }
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].role === "free") candidateIndices.push(i);
    }
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].role === "forming" && this.pool[i].settled) {
        candidateIndices.push(i);
      }
    }

    const assignCount = Math.min(maxAssigned, candidateIndices.length);
    const targetStride = targets.length / assignCount;
    const isInitialTitleWave = this.activeWave === null && sectionId === "letter-title";

    for (let k = 0; k < assignCount; k++) {
      const p = this.pool[candidateIndices[k]];
      const target =
        targets[Math.min(targets.length - 1, Math.floor(k * targetStride))];

      const destX = anchor.docLeft + target.lx;
      const destY = anchor.docTop - this.scrollY + target.ly;

      // If this slot had no visible on-screen motion yet (recycled free/old settled slot),
      // seed it gracefully right above/around the target word field rather than snapping from (0,0)
      if (p.role === "free" || p.alpha < 0.08) {
        p.x = destX + (Math.random() - 0.5) * Math.min(120, this.width * 0.28);
        p.y =
          destY -
          (28 + Math.random() * 68) +
          (Math.random() - 0.5) * 26;
        p.alpha = 0.04;
      }

      p.role = "forming";
      p.sectionId = sectionId;
      p.targetLx = target.lx;
      p.targetLy = target.ly;
      p.startX = p.x;
      p.startY = p.y;

      // Smooth arc control point avoids chaotic straight line crossings
      const dx = destX - p.startX;
      const dy = destY - p.startY;
      const archBias = (k % 2 === 0 ? 1 : -1) * Math.min(34, Math.hypot(dx, dy) * 0.14);
      p.ctrlX = (p.startX + destX) * 0.5 - dy * 0.08 + archBias * 0.35;
      p.ctrlY = (p.startY + destY) * 0.5 - Math.abs(dx) * 0.06 - 14;

      const staggerWindow = isInitialTitleWave ? waveSec * 0.42 : waveSec * 0.46;
      p.formDelay = target.progress * staggerWindow;
      p.formDuration = waveSec - p.formDelay;
      p.formElapsed = 0;
      p.settled = false;
      p.tone = target.tone;
      p.baseAlpha = 0.88;
      p.size = isInitialTitleWave ? 1.3 + Math.random() * 0.85 : 1.15 + Math.random() * 0.7;
      p.longTrail = false;
      p.sparkle = false;
      p.trailCount = 0;
    }

    // Any remaining firework particles drift slowly away like distant midnight fireflies
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.role === "firework") {
        p.role = "ambient";
        p.vx *= 0.28;
        p.vy = -8 - Math.random() * 14;
        p.ay = 4;
        p.drag = 0.8;
        p.age = 0;
        p.life = 1.4 + Math.random() * 1.1;
      }
    }

    this.stage = "letter-active";
    this.activeWave = {
      sectionId,
      durationSec: waveSec,
      elapsedSec: 0,
      peakFired: false,
      completeFired: false,
      onFormationPeak: request.onFormationPeak,
      onWaveComplete: request.onWaveComplete,
    };

    this.ensureLoop();
  }

  /** Gently dissolves all active particle formations when reader skips remaining animations. */
  public disperseQuietly(): void {
    this.timeline?.kill();
    this.activeWave = null;
    this.sparkState.alpha = 0;
    this.ringState.alpha = 0;
    this.flashState.alpha = 0;

    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.role !== "free") {
        p.role = "ambient";
        p.vx = (Math.random() - 0.5) * 18;
        p.vy = -12 - Math.random() * 18;
        p.ay = 0;
        p.drag = 1.1;
        p.age = 0;
        p.life = 0.55 + Math.random() * 0.45;
      }
    }
    this.stage = "resting";
  }

  private resetPool(): void {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].role = "free";
      this.pool[i].alpha = 0;
      this.pool[i].trailCount = 0;
    }
  }

  private tick = (now: number): void => {
    if (this.destroyed || document.hidden) {
      this.rafId = 0;
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.totalTime += dt;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Render Spark Trail & Core (Scene 1 + Anticipation)
    if (this.sparkState.alpha > 0.01) {
      this.renderSpark(ctx);
    }

    // 2. Render Central Flash & Expanding Luminous Ring (Scene 2)
    if (this.flashState.alpha > 0.005) {
      this.renderCentralFlash(ctx);
    }
    if (this.ringState.alpha > 0.005) {
      this.renderLuminousRing(ctx);
    }

    // 3. Advance active text-wave progress & fire peak/completion callbacks cleanly
    if (this.activeWave) {
      this.activeWave.elapsedSec += dt;
      const ratio = this.activeWave.elapsedSec / this.activeWave.durationSec;

      if (!this.activeWave.peakFired && ratio >= 0.74) {
        this.activeWave.peakFired = true;
        this.activeWave.onFormationPeak?.();
      }
      if (!this.activeWave.completeFired && ratio >= 1.04) {
        this.activeWave.completeFired = true;
        const doneCb = this.activeWave.onWaveComplete;
        this.activeWave = null;
        doneCb?.();
      }
    }

    // 4. Update & render bounded particle pool
    let activeCount = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.role === "free") continue;

      if (p.role === "firework" || p.role === "ambient") {
        p.age += dt;
        if (p.age >= p.life) {
          p.role = "free";
          p.alpha = 0;
          continue;
        }

        // Store trail history before stepping position
        this.pushTrailPoint(p, p.x, p.y);

        // Curved swirl impulse perpendicular to velocity
        if (p.swirl !== 0) {
          const svx = -p.vy * p.swirl * dt * 0.45;
          const svy = p.vx * p.swirl * dt * 0.45;
          p.vx += svx;
          p.vy += svy;
          p.swirl *= Math.exp(-0.9 * dt);
        }

        const dragFactor = Math.exp(-p.drag * dt);
        p.vx = (p.vx + p.ax * dt) * dragFactor;
        p.vy = (p.vy + p.ay * dt) * dragFactor;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const lifeNorm = p.age / p.life;
        let fade = 1 - Math.pow(lifeNorm, 1.85);
        if (p.role === "ambient") {
          fade = Math.sin(lifeNorm * Math.PI) * 0.65;
        } else if (p.sparkle) {
          fade *=
            0.55 + 0.45 * Math.sin(this.totalTime * 16 + p.twinklePhase);
        }

        p.alpha = clamp(p.baseAlpha * fade, 0, 1);
        if (p.alpha > 0.012) {
          this.drawParticle(ctx, p);
        }
        activeCount++;
      } else if (p.role === "forming") {
        p.formElapsed += dt;
        const anchor = this.sectionAnchors.get(p.sectionId);
        if (!anchor) {
          p.role = "free";
          continue;
        }

        const targetX = anchor.docLeft + p.targetLx;
        const targetY = anchor.docTop - this.scrollY + p.targetLy;

        if (p.formElapsed < p.formDelay) {
          // Gently shimmer while awaiting left-to-right sweep turn
          p.x += Math.sin(this.totalTime * 2.2 + p.twinklePhase) * 0.14;
          p.y += Math.cos(this.totalTime * 1.9 + p.twinklePhase) * 0.12;
          p.alpha = lerp(p.alpha, 0.34, dt * 4);
        } else {
          const moveT = clamp(
            (p.formElapsed - p.formDelay) / Math.max(0.24, p.formDuration * 0.72),
            0,
            1
          );
          const eased = easeInOutCubic(moveT);
          const m = 1 - eased;

          this.pushTrailPoint(p, p.x, p.y);

          p.x = m * m * p.startX + 2 * m * eased * p.ctrlX + eased * eased * targetX;
          p.y = m * m * p.startY + 2 * m * eased * p.ctrlY + eased * eased * targetY;

          if (moveT >= 1) {
            p.settled = true;
            // Dissolve particles out gracefully right as crisp Cormorant Garamond HTML takes over
            const postSettle = p.formElapsed - p.formDelay - p.formDuration * 0.72;
            const settleFade = 1 - clamp(postSettle / 0.48, 0, 1);
            p.alpha = p.baseAlpha * settleFade;
            if (settleFade <= 0.02) {
              p.role = "free";
              p.alpha = 0;
              continue;
            }
          } else {
            p.alpha = lerp(p.alpha, p.baseAlpha, dt * 8);
          }
        }

        if (p.alpha > 0.012) {
          this.drawParticle(ctx, p, p.settled ? 0.55 : 0.85);
        }
        activeCount++;
      }
    }

    const stillRunning =
      activeCount > 0 ||
      this.activeWave !== null ||
      this.sparkState.alpha > 0.01 ||
      this.flashState.alpha > 0.005 ||
      this.ringState.alpha > 0.005 ||
      this.stage === "launching" ||
      this.stage === "anticipation";

    if (stillRunning) {
      this.rafId = window.requestAnimationFrame(this.tick);
    } else {
      this.rafId = 0;
      if (this.stage === "resting" || this.stage === "letter-active") {
        this.stage = "idle";
      }
    }
  };

  private pushTrailPoint(p: PooledParticle, x: number, y: number): void {
    for (let i = TRAIL_LEN - 1; i > 0; i--) {
      p.trailX[i] = p.trailX[i - 1];
      p.trailY[i] = p.trailY[i - 1];
    }
    p.trailX[0] = x;
    p.trailY[0] = y;
    if (p.trailCount < TRAIL_LEN) {
      p.trailCount++;
    }
  }

  private renderSpark(ctx: CanvasRenderingContext2D): void {
    const { x, y, alpha, scale, trailGlow } = this.sparkState;

    // Fine luminous crimson-rose launch ribbon behind spark
    const histLen = this.sparkHistory.length;
    if (histLen > 1) {
      for (let i = 1; i < histLen; i++) {
        const prev = this.sparkHistory[i - 1];
        const curr = this.sparkHistory[i];
        const frac = i / histLen;
        ctx.strokeStyle = `rgba(244, 220, 203, ${0.42 * frac * trailGlow * alpha})`;
        ctx.lineWidth = Math.max(0.8, 2.3 * frac);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();

        if (i % 2 === 0) {
          ctx.strokeStyle = `rgba(178, 31, 59, ${0.28 * frac * trailGlow * alpha})`;
          ctx.lineWidth = Math.max(1.2, 4.8 * frac);
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
      }
    }

    // Crimson-pink outer glow + bright champagne-white core
    const outerRadius = 22 * scale;
    const outerGrad = ctx.createRadialGradient(x, y, 0, x, y, outerRadius);
    outerGrad.addColorStop(0, `rgba(255, 250, 245, ${0.98 * alpha})`);
    outerGrad.addColorStop(0.2, `rgba(244, 220, 203, ${0.84 * alpha})`);
    outerGrad.addColorStop(0.48, `rgba(216, 138, 155, ${0.44 * alpha})`);
    outerGrad.addColorStop(0.75, `rgba(178, 31, 59, ${0.24 * alpha})`);
    outerGrad.addColorStop(1, "rgba(178, 31, 59, 0)");

    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(x, y, outerRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderCentralFlash(ctx: CanvasRenderingContext2D): void {
    const { x, y, radius, alpha } = this.flashState;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(255, 250, 246, ${0.92 * alpha})`);
    g.addColorStop(0.24, `rgba(244, 220, 203, ${0.56 * alpha})`);
    g.addColorStop(0.56, `rgba(216, 138, 155, ${0.22 * alpha})`);
    g.addColorStop(1, "rgba(178, 31, 59, 0)");

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderLuminousRing(ctx: CanvasRenderingContext2D): void {
    const { x, y, radius, alpha } = this.ringState;
    ctx.save();
    ctx.strokeStyle = `rgba(244, 220, 203, ${alpha * 0.72})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(216, 138, 155, ${alpha * 0.42})`;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, radius - 1.5), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawParticle(
    ctx: CanvasRenderingContext2D,
    p: PooledParticle,
    trailScale = 1
  ): void {
    const c = PALETTE[p.tone];
    const alpha = p.alpha;

    // Render smooth trail during firework expansion and curved particle flight
    if (p.trailCount > 1 && trailScale > 0.15) {
      const steps = p.longTrail ? p.trailCount : Math.min(3, p.trailCount);
      for (let i = 0; i < steps - 1; i++) {
        const x0 = i === 0 ? p.x : p.trailX[i - 1];
        const y0 = i === 0 ? p.y : p.trailY[i - 1];
        const x1 = p.trailX[i];
        const y1 = p.trailY[i];
        const segAlpha =
          alpha * (1 - i / steps) * (p.longTrail ? 0.56 : 0.34) * trailScale;
        if (segAlpha <= 0.01) continue;

        ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${segAlpha})`;
        ctx.lineWidth = Math.max(0.55, p.size * (1 - i / steps) * 0.92);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }

    // Soft luminous halo
    const haloRadius = p.size * (p.role === "forming" ? 2.4 : 2.9);
    ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha * 0.24})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Bright core point
    ctx.fillStyle = `rgba(${Math.min(255, c.r + 14)}, ${Math.min(
      255,
      c.g + 14
    )}, ${Math.min(255, c.b + 14)}, ${Math.min(1, alpha * 0.95)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.65, p.size * 0.72), 0, Math.PI * 2);
    ctx.fill();
  }

  public destroy(): void {
    this.destroyed = true;
    this.timeline?.kill();
    this.timeline = null;
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.handleResize);
      window.removeEventListener("scroll", this.handleScroll);
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
  }
}

export { easeOutCubic };
