import gsap from "gsap";
import { ANIMATION_TIMING } from "@/config/animation";
import type { ScreenOrigin } from "@/types/story";
import type { HeadTrailEmitter, WritingTone } from "./WritingHead";

export const FIREWORK_RAY_COUNT = ANIMATION_TIMING.fireworkRayCount; // 8
export const FIREWORK_BASE_ANGLE = ANIMATION_TIMING.fireworkBaseAngleDeg; // 24°
export const FIREWORK_ANGLE_STEP = ANIMATION_TIMING.fireworkAngleStepDeg; // 45°

const RAY_HISTORY_LEN = 16;

export interface RaySnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tone: WritingTone;
  historyX: Float32Array;
  historyY: Float32Array;
  historyCount: number;
}

interface RayStream {
  angleRad: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  swirl: number;
  drag: number;
  gravity: number;
  tone: WritingTone;
  brightness: number;
  alpha: number;
  historyX: Float32Array;
  historyY: Float32Array;
  historyCount: number;
  emitAccum: number;
}

const RAY_TONES: WritingTone[] = [
  "champagne",
  "rose",
  "champagne",
  "crimson",
  "ivory",
  "rose",
  "champagne",
  "crimson",
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Owns Phase 1 (vertical crimson-champagne launch spark) and Phase 2
 * (eight-ray celestial Stargazer firework burst at configurable 24° base + 45° steps).
 */
export class FireworkRaySystem {
  public sparkState = {
    x: 0,
    y: 0,
    alpha: 0,
    scale: 1,
    trailGlow: 0,
  };
  public sparkHistory: Array<{ x: number; y: number }> = [];

  public flashState = {
    x: 0,
    y: 0,
    radius: 80,
    alpha: 0,
  };

  public ringState = {
    x: 0,
    y: 0,
    radius: 0,
    maxRadius: 180,
    alpha: 0,
  };

  public rays: RayStream[] = [];
  public raysActive = false;

  private timeline: gsap.core.Timeline | null = null;
  private apexX = 0;
  private apexY = 0;
  private sparkleSeedAccum = 0;

  public launchAndExplode(
    origin: ScreenOrigin,
    width: number,
    height: number,
    reducedMotion: boolean,
    callbacks: {
      onExplosionStart?: () => void;
      onPeakHandoff?: (snapshots: RaySnapshot[]) => void;
    }
  ): void {
    this.timeline?.kill();
    this.rays = [];
    this.raysActive = false;
    this.sparkHistory = [];

    const startX = clamp(origin.x, 24, Math.max(24, width - 24));
    const startY = clamp(origin.y, 40, Math.max(40, height - 24));
    this.apexX = width * 0.5;
    this.apexY = clamp(height * 0.25, 88, 220);

    if (reducedMotion) {
      this.flashState = {
        x: this.apexX,
        y: this.apexY,
        radius: 48,
        alpha: 0,
      };
      this.ringState = {
        x: this.apexX,
        y: this.apexY,
        radius: 8,
        maxRadius: Math.min(width, height) * 0.18,
        alpha: 0,
      };

      const tl = gsap.timeline();
      this.timeline = tl;

      tl.to(this.flashState, {
        alpha: 0.32,
        duration: 0.22,
        ease: "power2.out",
      })
        .to(
          this.ringState,
          {
            radius: this.ringState.maxRadius,
            alpha: 0.22,
            duration: 0.34,
            ease: "power2.out",
          },
          "<"
        )
        .call(() => callbacks.onExplosionStart?.(), [], 0.1)
        .to([this.flashState, this.ringState], {
          alpha: 0,
          duration: 0.24,
          ease: "power2.inOut",
        })
        .call(() => {
          this.clearAllVisuals();
          callbacks.onPeakHandoff?.([]);
        });
      return;
    }

    const launchSec = ANIMATION_TIMING.sparkLaunchMs / 1000;
    const pauseSec = ANIMATION_TIMING.fireworkAnticipationMs / 1000;
    const rayExpandSec = ANIMATION_TIMING.fireworkRayExpandMs / 1000;

    this.sparkState = {
      x: startX,
      y: startY,
      alpha: 0,
      scale: 0.9,
      trailGlow: 0.35,
    };

    const proxy = { t: 0 };
    const ctrlX = lerp(startX, this.apexX, 0.5) + clamp(width * 0.035, 8, 24);
    const ctrlY = lerp(startY, this.apexY, 0.48);

    const tl = gsap.timeline();
    this.timeline = tl;

    // Phase 1: Vertical spark ascent from heart viewport center
    tl.to(this.sparkState, {
      alpha: 1,
      scale: 1.15,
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
          const nx = m * m * startX + 2 * m * p * ctrlX + p * p * this.apexX;
          const ny = m * m * startY + 2 * m * p * ctrlY + p * p * this.apexY;
          this.sparkState.x = nx;
          this.sparkState.y = ny;

          this.sparkHistory.push({ x: nx, y: ny });
          if (this.sparkHistory.length > 26) {
            this.sparkHistory.shift();
          }
        },
      },
      0
    );

    // Brief apex anticipation pause
    tl.to(this.sparkState, {
      scale: 0.78,
      alpha: 0.92,
      duration: pauseSec,
      ease: "sine.inOut",
    });

    // Phase 2: Eight-ray radial burst
    tl.call(() => {
      this.sparkState.alpha = 0;
      this.sparkHistory.length = 0;
      this.spawnEightRays(width, height);
      callbacks.onExplosionStart?.();
    });

    tl.to(
      this.flashState,
      {
        alpha: 0,
        radius: Math.min(78, Math.min(width, height) * 0.16),
        duration: 0.28,
        ease: "power3.out",
      },
      ">0"
    );

    tl.to(
      this.ringState,
      {
        radius: this.ringState.maxRadius,
        duration: Math.max(0.55, rayExpandSec * 0.78),
        ease: "power2.out",
      },
      "<"
    );

    tl.to(
      this.ringState,
      {
        alpha: 0,
        duration: 0.38,
        ease: "power2.in",
      },
      "<0.18"
    );

    // Peak radial reach -> clear firework flash/ring cleanly and hand all 8 streams to writing heads
    tl.call(
      () => {
        const snapshots: RaySnapshot[] = this.rays.map((ray) => ({
          x: ray.x,
          y: ray.y,
          vx: ray.vx,
          vy: ray.vy,
          tone: ray.tone,
          historyX: new Float32Array(ray.historyX),
          historyY: new Float32Array(ray.historyY),
          historyCount: ray.historyCount,
        }));
        this.clearAllVisuals();
        callbacks.onPeakHandoff?.(snapshots);
      },
      [],
      `>${Math.max(0.24, rayExpandSec - 0.52)}`
    );
  }

  private spawnEightRays(width: number, height: number): void {
    const ox = this.apexX;
    const oy = this.apexY;

    // Fit radial burst gracefully inside screen bounds across 320px..1440px widths
    const maxSafeRadius = Math.min(width * 0.41, height * 0.25, 250);
    const baseSpeed = Math.max(155, maxSafeRadius * 1.48);

    this.flashState = {
      x: ox,
      y: oy,
      radius: 26,
      alpha: 0.68,
    };

    this.ringState = {
      x: ox,
      y: oy,
      radius: 8,
      maxRadius: maxSafeRadius * 0.92,
      alpha: 0.52,
    };

    this.rays = [];
    for (let k = 0; k < FIREWORK_RAY_COUNT; k++) {
      const deg = FIREWORK_BASE_ANGLE + k * FIREWORK_ANGLE_STEP;
      const angleRad = (deg * Math.PI) / 180;
      const speedJitter = 0.92 + ((k % 3) - 1) * 0.065;
      const speed = baseSpeed * speedJitter;

      const hx = new Float32Array(RAY_HISTORY_LEN);
      const hy = new Float32Array(RAY_HISTORY_LEN);
      hx[0] = ox;
      hy[0] = oy;

      this.rays.push({
        angleRad,
        x: ox,
        y: oy,
        vx: Math.cos(angleRad) * speed,
        vy: Math.sin(angleRad) * speed,
        swirl: (k % 2 === 0 ? 1 : -1) * (0.16 + (k % 3) * 0.05),
        drag: 0.92 + (k % 2) * 0.14,
        gravity: 22 + (k % 3) * 6,
        tone: RAY_TONES[k % RAY_TONES.length],
        brightness: 0.88 + (k % 3) * 0.05,
        alpha: 1,
        historyX: hx,
        historyY: hy,
        historyCount: 1,
        emitAccum: 0,
      });
    }

    this.raysActive = true;
  }

  public step(dt: number, emitTrailer: HeadTrailEmitter): boolean {
    if (this.sparkState.alpha > 0.01 && this.raysActive === false) {
      this.sparkleSeedAccum += dt;
      if (this.sparkleSeedAccum >= 0.032) {
        this.sparkleSeedAccum = 0;
        emitTrailer(
          this.sparkState.x,
          this.sparkState.y,
          (Math.random() - 0.5) * 24,
          24 + Math.random() * 28,
          Math.random() < 0.35 ? "crimson" : "champagne"
        );
      }
    }

    if (this.raysActive && this.rays.length > 0) {
      for (let i = 0; i < this.rays.length; i++) {
        const ray = this.rays[i];
        // Push history for continuous curved streamer rendering
        for (let j = RAY_HISTORY_LEN - 1; j > 0; j--) {
          ray.historyX[j] = ray.historyX[j - 1];
          ray.historyY[j] = ray.historyY[j - 1];
        }
        ray.historyX[0] = ray.x;
        ray.historyY[0] = ray.y;
        if (ray.historyCount < RAY_HISTORY_LEN) {
          ray.historyCount++;
        }

        // Gentle organic arc curvature + aerodynamic deceleration
        const svx = -ray.vy * ray.swirl * dt;
        const svy = ray.vx * ray.swirl * dt;
        ray.vx += svx;
        ray.vy += svy;

        const dragFactor = Math.exp(-ray.drag * dt);
        ray.vx *= dragFactor;
        ray.vy = (ray.vy + ray.gravity * dt) * dragFactor;

        ray.x += ray.vx * dt;
        ray.y += ray.vy * dt;

        ray.emitAccum += dt;
        if (ray.emitAccum >= 0.022) {
          ray.emitAccum = 0;
          emitTrailer(
            ray.x + (Math.random() - 0.5) * 3,
            ray.y + (Math.random() - 0.5) * 3,
            -ray.vx * 0.08 + (Math.random() - 0.5) * 16,
            -ray.vy * 0.08 + (Math.random() - 0.5) * 16,
            ray.tone
          );
        }
      }
    }

    return (
      this.raysActive ||
      this.sparkState.alpha > 0.01 ||
      this.flashState.alpha > 0.005 ||
      this.ringState.alpha > 0.005
    );
  }

  public pause(): void {
    this.timeline?.pause();
  }

  public resume(): void {
    this.timeline?.resume();
  }

  public clearAllVisuals(): void {
    this.raysActive = false;
    this.rays = [];
    this.sparkState.alpha = 0;
    this.sparkHistory.length = 0;
    this.flashState.alpha = 0;
    this.ringState.alpha = 0;
  }

  public stop(): void {
    this.timeline?.kill();
    this.timeline = null;
    this.clearAllVisuals();
  }
}
