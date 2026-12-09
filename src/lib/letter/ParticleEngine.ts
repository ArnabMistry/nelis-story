import { ANIMATION_TIMING } from "@/config/animation";
import type { ScreenOrigin } from "@/types/story";
import {
  FireworkRaySystem,
  FIREWORK_RAY_COUNT,
  type RaySnapshot,
} from "./FireworkRaySystem";
import type {
  CompiledSectionStrokes,
  CompiledStroke,
} from "./HandwritingPathSource";
import {
  WritingHead,
  type HeadTrailEmitter,
  type StrokeDrawCommit,
  type WritingTone,
} from "./WritingHead";
import {
  type WritingTask,
  WritingTaskScheduler,
} from "./WritingTaskScheduler";

interface ColorRgb {
  r: number;
  g: number;
  b: number;
}

const PALETTE: Record<WritingTone, ColorRgb> = {
  champagne: { r: 244, g: 220, b: 203 }, // #F4DCCB
  ivory: { r: 245, g: 237, b: 228 },     // #F5EDE4
  rose: { r: 216, g: 138, b: 155 },      // #D88A9B
  crimson: { r: 178, g: 31, b: 59 },     // #B21F3B
};

const HEAD_TONES: WritingTone[] = [
  "champagne",
  "rose",
  "champagne",
  "crimson",
  "ivory",
  "rose",
  "champagne",
  "rose",
];

interface TrailingParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  tone: WritingTone;
}

interface SectionInkOverlay {
  sectionId: string;
  strokes: StrokeDrawCommit[];
  alpha: number;
  fadingOut: boolean;
}

export interface SectionWriteRequest {
  compiled: CompiledSectionStrokes;
  targetDurationMs: number;
  holdBeforeSettleMs: number;
  isTitleOrHero: boolean;
  onWritingComplete: () => void;
}

// Bounded trailer pool: ~12 trailing particles per head * 8 heads + headroom = 112 max
const BOUNDED_TRAILER_POOL_SIZE = 112;

function createTrailerSlot(): TrailingParticle {
  return {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 0.45,
    size: 1.1,
    tone: "champagne",
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Single Canvas 2D engine coordinating:
 * 1) Spark launch from heart center -> 2) Eight-ray radial firework ->
 * 3) Seamless transformation of the 8 ray tips into 8 coordinated writing heads ->
 * 4) Real single-line cursive stroke tracing & progressive ink settle into HTML typography.
 */
export class ParticleEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private scrollY = 0;
  private scrollContainer: HTMLElement | null = null;
  private reducedMotion = false;
  private destroyed = false;

  private raySystem = new FireworkRaySystem();
  private scheduler = new WritingTaskScheduler();
  private heads: WritingHead[];
  private trailers: TrailingParticle[];
  private trailerCursor = 0;
  private isCompactDevice = false;

  /** Only active / freshly-settled section strokes live here; dissolved sections are pruned. */
  private inkSections = new Map<string, SectionInkOverlay>();

  private activeSectionRun: {
    sectionId: string;
    queue: WritingTask[];
    cursor: number;
    isTitleOrHero: boolean;
    holdSec: number;
    holdingAfterWrite: boolean;
    holdElapsed: number;
    onWritingComplete: () => void;
  } | null = null;

  private rafId = 0;
  private lastNow = 0;

  constructor(
    canvas: HTMLCanvasElement,
    reducedMotion: boolean,
    scrollContainer?: HTMLElement | null
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable for ParticleEngine");
    }

    this.canvas = canvas;
    this.ctx = ctx;
    this.reducedMotion = reducedMotion;
    this.scrollContainer = scrollContainer ?? null;

    this.heads = Array.from(
      { length: FIREWORK_RAY_COUNT },
      (_, i) => new WritingHead(i, HEAD_TONES[i % HEAD_TONES.length])
    );
    this.trailers = Array.from(
      { length: BOUNDED_TRAILER_POOL_SIZE },
      createTrailerSlot
    );

    this.handleResize();
    this.scrollY = this.scrollContainer
      ? this.scrollContainer.scrollTop
      : typeof window !== "undefined"
        ? window.scrollY
        : 0;
    this.isCompactDevice =
      typeof window !== "undefined" &&
      (window.innerWidth < 520 ||
        (typeof navigator !== "undefined" &&
          typeof navigator.hardwareConcurrency === "number" &&
          navigator.hardwareConcurrency <= 4));

    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.handleResize, { passive: true });
      const scrollTarget: EventTarget = this.scrollContainer ?? window;
      scrollTarget.addEventListener("scroll", this.handleScroll, { passive: true });
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }

  private handleScroll = (): void => {
    this.scrollY = this.scrollContainer
      ? this.scrollContainer.scrollTop
      : window.scrollY;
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
      this.raySystem.pause();
    } else {
      this.raySystem.resume();
      this.ensureLoop();
    }
  };

  private ensureLoop(): void {
    if (
      this.destroyed ||
      this.rafId ||
      (typeof document !== "undefined" && document.hidden)
    ) {
      return;
    }
    this.lastNow = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private emitTrailer: HeadTrailEmitter = (x, y, vx, vy, tone) => {
    // Adaptively thin trailing motes as head count scales 8 -> 32 on mobile to preserve 60fps
    const scaleFactor = this.heads.length > 16 ? 0.45 : this.heads.length > 8 ? 0.68 : 1;
    if (this.isCompactDevice && Math.random() > scaleFactor) {
      return;
    }

    const slot = this.trailers[this.trailerCursor];
    this.trailerCursor = (this.trailerCursor + 1) % this.trailers.length;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.age = 0;
    slot.life = (0.28 + Math.random() * 0.24) * (this.heads.length > 16 ? 0.8 : 1);
    slot.size = 0.8 + Math.random() * 0.85;
    slot.tone = tone;
  };

  public getWritingHeadCount(): number {
    return this.heads.length;
  }

  /**
   * Summons exactly `ADDITIONAL_WRITING_HEADS` (8) new writing heads emerging from the
   * exact viewport position of the SPEED UP control with a soft outward fan, up to MAX (32).
   * Returns the updated active head count.
   */
  public addWritingHeadsFromOrigin(origin: ScreenOrigin): number {
    if (this.destroyed) return this.heads.length;
    if (this.heads.length >= ANIMATION_TIMING.maxWritingHeads) {
      return this.heads.length;
    }

    const spawnCount = Math.min(
      ANIMATION_TIMING.additionalWritingHeads,
      ANIMATION_TIMING.maxWritingHeads - this.heads.length
    );
    const startId = this.heads.length;
    const baseAngle = Math.PI * 0.56; // Gently down-left toward active letter reading zone
    const fanSpan = Math.PI * 0.62;

    for (let i = 0; i < spawnCount; i++) {
      const id = startId + i;
      const frac = spawnCount > 1 ? i / (spawnCount - 1) - 0.5 : 0;
      const angle = baseAngle + frac * fanSpan;
      const speed = 135 + (i % 3) * 28;
      const tone: WritingTone = i % 3 === 0 ? "rose" : "champagne";

      const head = new WritingHead(id, tone);
      head.launchFromControl(
        origin.x,
        origin.y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        tone,
        () => {
          this.dispatchPendingToAvailableHeads(0.2);
        }
      );
      this.heads.push(head);
    }

    this.ensureLoop();
    return this.heads.length;
  }

  private createCommit = (
    sectionId: string,
    stroke: CompiledStroke,
    tone: WritingTone
  ): StrokeDrawCommit => {
    let overlay = this.inkSections.get(sectionId);
    if (!overlay) {
      overlay = {
        sectionId,
        strokes: [],
        alpha: 1,
        fadingOut: false,
      };
      this.inkSections.set(sectionId, overlay);
    }
    const commit: StrokeDrawCommit = {
      sectionId,
      stroke,
      drawnDistance: 0,
      completed: false,
      tone,
    };
    overlay.strokes.push(commit);
    return commit;
  };

  public launchEightRayFirework(
    origin: ScreenOrigin,
    callbacks: {
      onExplosionStart?: () => void;
      onRaysReadyForWriting?: () => void;
    }
  ): void {
    if (this.destroyed) return;
    this.raySystem.launchAndExplode(
      origin,
      this.width,
      this.height,
      this.reducedMotion,
      {
        onExplosionStart: callbacks.onExplosionStart,
        onPeakHandoff: (snapshots: RaySnapshot[]) => {
          for (let i = 0; i < this.heads.length; i++) {
            const snap = snapshots[i];
            if (snap) {
              this.heads[i].seedFromRay(
                snap.x,
                snap.y,
                snap.vx,
                snap.vy,
                snap.tone,
                snap.historyX,
                snap.historyY,
                snap.historyCount
              );
            }
          }
          callbacks.onRaysReadyForWriting?.();
        },
      }
    );
    this.ensureLoop();
  }

  /**
   * Transitions active writing heads cleanly onto the ordered reading queue of a letter section.
   */
  public writeSectionWithEightHeads(request: SectionWriteRequest): void {
    if (this.destroyed || this.reducedMotion) {
      this.raySystem.clearAllVisuals();
      request.onWritingComplete();
      return;
    }

    // Ensure expired firework flash/rings cannot linger once handwriting begins
    this.raySystem.clearAllVisuals();

    const { compiled, targetDurationMs, holdBeforeSettleMs, isTitleOrHero } =
      request;
    const queue = this.scheduler.buildReadingQueue(
      compiled,
      targetDurationMs / 1000,
      isTitleOrHero,
      ANIMATION_TIMING.initialWritingHeads
    );

    if (queue.length === 0) {
      request.onWritingComplete();
      return;
    }

    // Create fresh ink layer for this section
    this.inkSections.set(compiled.sectionId, {
      sectionId: compiled.sectionId,
      strokes: [],
      alpha: 1,
      fadingOut: false,
    });

    this.activeSectionRun = {
      sectionId: compiled.sectionId,
      queue,
      cursor: 0,
      isTitleOrHero,
      holdSec: holdBeforeSettleMs / 1000,
      holdingAfterWrite: false,
      holdElapsed: 0,
      onWritingComplete: request.onWritingComplete,
    };

    this.dispatchPendingToAvailableHeads(isTitleOrHero ? 0.36 : 0.16);
    this.ensureLoop();
  }

  /**
   * Returns normalized intra-section completion progress `[0..1]` for the currently writing section,
   * reflecting live writing-head throughput including Speed Up bursts.
   */
  public getActiveSectionWriteFraction(): {
    sectionId: string;
    fraction: number;
  } | null {
    const run = this.activeSectionRun;
    if (!run) return null;
    if (run.holdingAfterWrite) {
      return { sectionId: run.sectionId, fraction: 1 };
    }
    const total = run.queue.length;
    if (total <= 0) {
      return { sectionId: run.sectionId, fraction: 1 };
    }
    let busyHeads = 0;
    for (let i = 0; i < this.heads.length; i++) {
      if (!this.heads[i].isDone()) busyHeads++;
    }
    const inFlight = Math.min(run.cursor, busyHeads);
    const effectiveDone = Math.max(0, run.cursor - inFlight * 0.5);
    return {
      sectionId: run.sectionId,
      fraction: clamp(effectiveDone / total, 0, 0.99),
    };
  }

  /**
   * Begins softly fading temporary glowing calligraphy strokes once the Cormorant Garamond HTML
   * text has settled cleanly underneath.
   */
  public fadeOutSectionInk(sectionId: string): void {
    const overlay = this.inkSections.get(sectionId);
    if (overlay) {
      overlay.fadingOut = true;
    }
  }

  /**
   * Immediately parks all heads and dissolves temporary ink strokes & trails (used on Skip reveal).
   */
  public skipAllWriting(): void {
    this.raySystem.stop();
    this.activeSectionRun = null;
    for (let i = 0; i < this.heads.length; i++) {
      this.heads[i].parkQuietly();
    }
    this.inkSections.forEach((overlay) => {
      overlay.fadingOut = true;
    });
  }

  private dispatchPendingToAvailableHeads(glideDurationSec: number): void {
    const run = this.activeSectionRun;
    if (!run || run.holdingAfterWrite || run.cursor >= run.queue.length) {
      return;
    }

    const availableHeads: Array<{ index: number; x: number; y: number }> = [];
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      if (h.isAvailable()) {
        availableHeads.push({ index: i, x: h.x, y: h.y });
      }
    }

    if (availableHeads.length === 0) return;

    const remaining = run.queue.length - run.cursor;
    const claimCount = Math.min(availableHeads.length, remaining);
    const claimedTasks = run.queue.slice(run.cursor, run.cursor + claimCount);
    run.cursor += claimCount;

    const pairs = this.scheduler.matchHeadsToTasks(
      availableHeads,
      claimedTasks,
      this.scrollY
    );

    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i];
      this.heads[pair.headIndex].assignTask(
        pair.task,
        glideDurationSec,
        this.scrollY,
        this.createCommit
      );
    }
  }

  private tick = (now: number): void => {
    if (this.destroyed || document.hidden) {
      this.rafId = 0;
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;

    const ctx = this.ctx;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Update Phase 1 & 2 (spark + 8 radial rays)
    const raysRunning = this.raySystem.step(dt, this.emitTrailer);

    // 2. Step all 8 writing heads
    let headsRunning = false;
    let allHeadsIdleForBatch = true;
    for (let i = 0; i < this.heads.length; i++) {
      const head = this.heads[i];
      if (head.step(dt, this.scrollY, this.emitTrailer, this.createCommit)) {
        headsRunning = true;
      }
      if (!head.isDone()) {
        allHeadsIdleForBatch = false;
      }
    }

    // 3. Dynamically feed idle & newly joined writing heads from the reading queue
    if (this.activeSectionRun) {
      if (this.activeSectionRun.holdingAfterWrite) {
        this.activeSectionRun.holdElapsed += dt;
        if (this.activeSectionRun.holdElapsed >= this.activeSectionRun.holdSec) {
          const done = this.activeSectionRun.onWritingComplete;
          this.activeSectionRun = null;
          done();
        }
      } else {
        if (this.activeSectionRun.cursor < this.activeSectionRun.queue.length) {
          this.dispatchPendingToAvailableHeads(0.11);
        }
        const stillInFlight = this.heads.some((h) => !h.isDone());
        if (
          this.activeSectionRun.cursor >= this.activeSectionRun.queue.length &&
          !stillInFlight &&
          allHeadsIdleForBatch
        ) {
          this.activeSectionRun.holdingAfterWrite = true;
          this.activeSectionRun.holdElapsed = 0;
        }
      }
    }

    // 4. Render active handwritten light strokes & prune settled layers
    let inkActive = false;
    this.inkSections.forEach((overlay, id) => {
      if (overlay.fadingOut) {
        overlay.alpha = Math.max(0, overlay.alpha - dt * 1.45);
        if (overlay.alpha <= 0.01) {
          this.inkSections.delete(id);
          return;
        }
      }
      if (overlay.alpha > 0.01) {
        inkActive = true;
        this.renderInkOverlay(ctx, overlay);
      }
    });

    // 5. Render Phase 1 spark & Phase 2 radial flash + ring + 8 radial ray streamers
    this.renderFireworkLayer(ctx);

    // 6. Render 8 luminous writing nibs and their moving trails
    for (let i = 0; i < this.heads.length; i++) {
      const head = this.heads[i];
      if (head.alpha > 0.01) {
        this.renderStreamTipAndHistory(
          ctx,
          head.x,
          head.y,
          head.historyX,
          head.historyY,
          head.historyCount,
          head.tone,
          head.alpha,
          head.state === "writing" ? 1 : 0.92
        );
      }
    }

    // 7. Update & render bounded trailing particles
    let trailersActive = false;
    for (let i = 0; i < this.trailers.length; i++) {
      const tp = this.trailers[i];
      if (!tp.active) continue;
      tp.age += dt;
      if (tp.age >= tp.life) {
        tp.active = false;
        continue;
      }

      trailersActive = true;
      tp.vx *= Math.exp(-2.1 * dt);
      tp.vy = (tp.vy + 14 * dt) * Math.exp(-2.1 * dt);
      tp.x += tp.vx * dt;
      tp.y += tp.vy * dt;

      const fade = 1 - tp.age / tp.life;
      const c = PALETTE[tp.tone];
      const alpha = fade * fade * 0.72;
      if (alpha > 0.012) {
        ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha * 0.35})`;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, tp.size * 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 248, 240, ${alpha * 0.85})`;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, tp.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (
      raysRunning ||
      headsRunning ||
      inkActive ||
      trailersActive ||
      this.activeSectionRun !== null
    ) {
      this.rafId = window.requestAnimationFrame(this.tick);
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, this.width, this.height);
      this.rafId = 0;
    }
  };

  private renderFireworkLayer(ctx: CanvasRenderingContext2D): void {
    // Spark launch
    if (this.raySystem.sparkState.alpha > 0.01) {
      const { x, y, alpha, scale, trailGlow } = this.raySystem.sparkState;
      const hist = this.raySystem.sparkHistory;
      for (let i = 1; i < hist.length; i++) {
        const prev = hist[i - 1];
        const curr = hist[i];
        const frac = i / hist.length;
        ctx.strokeStyle = `rgba(244, 220, 203, ${0.44 * frac * trailGlow * alpha})`;
        ctx.lineWidth = Math.max(0.8, 2.3 * frac);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.stroke();

        if (i % 2 === 0) {
          ctx.strokeStyle = `rgba(178, 31, 59, ${0.28 * frac * trailGlow * alpha})`;
          ctx.lineWidth = Math.max(1.2, 4.6 * frac);
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(curr.x, curr.y);
          ctx.stroke();
        }
      }

      const outerR = 20 * scale;
      const g = ctx.createRadialGradient(x, y, 0, x, y, outerR);
      g.addColorStop(0, `rgba(255, 250, 245, ${0.98 * alpha})`);
      g.addColorStop(0.22, `rgba(244, 220, 203, ${0.84 * alpha})`);
      g.addColorStop(0.5, `rgba(216, 138, 155, ${0.44 * alpha})`);
      g.addColorStop(0.76, `rgba(178, 31, 59, ${0.24 * alpha})`);
      g.addColorStop(1, "rgba(178, 31, 59, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, outerR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central flash (brief subtle champagne burst, never a bright lingering white spot)
    if (this.raySystem.flashState.alpha > 0.005) {
      const { x, y, radius, alpha } = this.raySystem.flashState;
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgba(244, 220, 203, ${0.72 * alpha})`);
      g.addColorStop(0.35, `rgba(216, 138, 155, ${0.38 * alpha})`);
      g.addColorStop(0.7, `rgba(178, 31, 59, ${0.14 * alpha})`);
      g.addColorStop(1, "rgba(178, 31, 59, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Expanding luminous halo ring
    if (this.raySystem.ringState.alpha > 0.005) {
      const { x, y, radius, alpha } = this.raySystem.ringState;
      ctx.save();
      ctx.strokeStyle = `rgba(244, 220, 203, ${alpha * 0.65})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(216, 138, 155, ${alpha * 0.35})`;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0, radius - 1.5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Eight radial firework rays
    if (this.raySystem.raysActive) {
      const rays = this.raySystem.rays;
      for (let i = 0; i < rays.length; i++) {
        const ray = rays[i];
        this.renderStreamTipAndHistory(
          ctx,
          ray.x,
          ray.y,
          ray.historyX,
          ray.historyY,
          ray.historyCount,
          ray.tone,
          ray.alpha * ray.brightness,
          1.22
        );
      }
    }
  }

  private renderStreamTipAndHistory(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    hx: Float32Array,
    hy: Float32Array,
    hCount: number,
    tone: WritingTone,
    alpha: number,
    scale: number
  ): void {
    const c = PALETTE[tone];
    const highConcurrency = this.heads.length > 16;
    const step = highConcurrency && this.isCompactDevice ? 2 : 1;

    // Luminous continuous-looking ribbon trail behind the moving tip
    if (hCount > 1) {
      for (let i = step; i < hCount; i += step) {
        const prevIdx = Math.max(0, i - step);
        const x0 = hx[prevIdx];
        const y0 = hy[prevIdx];
        const x1 = hx[i];
        const y1 = hy[i];
        const frac = 1 - i / hCount;
        const segAlpha = alpha * frac * frac * (highConcurrency ? 0.56 : 0.65);
        if (segAlpha <= 0.01) continue;

        ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${segAlpha * 0.72})`;
        ctx.lineWidth = Math.max(0.7, 2.8 * frac * scale);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        if (!highConcurrency || !this.isCompactDevice) {
          ctx.strokeStyle = `rgba(255, 248, 240, ${segAlpha * 0.45})`;
          ctx.lineWidth = Math.max(0.45, 1.1 * frac * scale);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
    }

    // Use lightweight concentric fills when >16 heads run on compact phones to eliminate gradient allocations
    const glowR = 9.5 * scale;
    if (highConcurrency && this.isCompactDevice) {
      ctx.fillStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${0.24 * alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, glowR * 0.85, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 251, 246, ${0.92 * alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, 2.0 * scale, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const tipGrad = ctx.createRadialGradient(x, y, 0, x, y, glowR);
    tipGrad.addColorStop(0, `rgba(255, 251, 246, ${0.98 * alpha})`);
    tipGrad.addColorStop(0.28, `rgba(${c.r}, ${c.g}, ${c.b}, ${0.72 * alpha})`);
    tipGrad.addColorStop(1, `rgba(${c.r}, ${c.g}, ${c.b}, 0)`);

    ctx.fillStyle = tipGrad;
    ctx.beginPath();
    ctx.arc(x, y, glowR, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderInkOverlay(
    ctx: CanvasRenderingContext2D,
    overlay: SectionInkOverlay
  ): void {
    const baseAlpha = overlay.alpha;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let i = 0; i < overlay.strokes.length; i++) {
      const commit = overlay.strokes[i];
      if (commit.drawnDistance <= 0.05) continue;

      const pts = commit.stroke.points;
      const n = pts.length;
      if (n < 2) continue;

      // Cull strokes completely outside viewport for fast scrolling mobile performance
      const firstY = pts[0].y - this.scrollY;
      if (firstY < -140 || firstY > this.height + 140) continue;

      const c = PALETTE[commit.tone];
      const glowPassAlpha = baseAlpha * 0.24;
      const corePassAlpha = baseAlpha * 0.88;

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y - this.scrollY);

      for (let k = 1; k < n; k++) {
        const curr = pts[k];
        if (commit.completed || curr.cumLen <= commit.drawnDistance) {
          ctx.lineTo(curr.x, curr.y - this.scrollY);
        } else {
          const prev = pts[k - 1];
          const segLen = Math.max(0.0001, curr.cumLen - prev.cumLen);
          const frac = clamp(
            (commit.drawnDistance - prev.cumLen) / segLen,
            0,
            1
          );
          const ix = prev.x + (curr.x - prev.x) * frac;
          const iy = prev.y + (curr.y - prev.y) * frac - this.scrollY;
          ctx.lineTo(ix, iy);
          break;
        }
      }

      // Soft outer pen luminescence
      ctx.strokeStyle = `rgba(${c.r}, ${c.g}, ${c.b}, ${glowPassAlpha})`;
      ctx.lineWidth = commit.stroke.widthHint * 2.4;
      ctx.stroke();

      // Luminous calligraphic stroke core
      ctx.strokeStyle = `rgba(245, 237, 228, ${corePassAlpha})`;
      ctx.lineWidth = commit.stroke.widthHint;
      ctx.stroke();
    }

    ctx.restore();
  }

  public destroy(): void {
    this.destroyed = true;
    this.raySystem.stop();
    this.activeSectionRun = null;
    this.inkSections.clear();
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.globalAlpha = 1;
    this.ctx.clearRect(0, 0, this.width, this.height);
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.handleResize);
      const scrollTarget: EventTarget = this.scrollContainer ?? window;
      scrollTarget.removeEventListener("scroll", this.handleScroll);
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
  }
}
