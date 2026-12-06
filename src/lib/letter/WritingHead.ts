import {
  type CompiledStroke,
  sampleStrokeAtDistance,
} from "./HandwritingPathSource";
import type { WritingTask } from "./WritingTaskScheduler";

export type WritingTone = "champagne" | "ivory" | "rose" | "crimson";

export interface HeadTrailEmitter {
  (x: number, y: number, vx: number, vy: number, tone: WritingTone): void;
}

export interface StrokeDrawCommit {
  sectionId: string;
  stroke: CompiledStroke;
  drawnDistance: number;
  completed: boolean;
  tone: WritingTone;
}

export type WritingHeadState =
  | "idle"
  | "launching"
  | "gliding"
  | "waiting-delay"
  | "writing"
  | "paused";

const TIP_HISTORY_LEN = 16;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function easeInOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

/**
 * One of the 8 persistent luminous writing heads. Handles curved arrivals from firework rays,
 * smooth inter-character pen lifts, ordered stroke traversal with slight curvature speed variation,
 * and continuous nib trail buffering.
 */
export class WritingHead {
  public readonly id: number;
  public tone: WritingTone;
  public state: WritingHeadState = "idle";

  /** Live viewport coordinates of the moving pen tip. */
  public x = 0;
  public y = 0;
  public vx = 0;
  public vy = 0;
  public alpha = 0;

  /** Preallocated viewport history ribbon behind this moving pen tip. */
  public readonly historyX = new Float32Array(TIP_HISTORY_LEN);
  public readonly historyY = new Float32Array(TIP_HISTORY_LEN);
  public historyCount = 0;

  private task: WritingTask | null = null;
  private unitIdx = 0;
  private strokeIdx = 0;
  private strokeDist = 0;
  private waitDelaySec = 0;
  private pauseTimerSec = 0;
  private sampleOut = { x: 0, y: 0 };
  private prevSampleOut = { x: 0, y: 0 };

  // Bezier glide state (used between firework -> first stroke, and between separate pen strokes)
  private glideStartX = 0;
  private glideStartY = 0;
  private glideCtrl1X = 0;
  private glideCtrl1Y = 0;
  private glideCtrl2X = 0;
  private glideCtrl2Y = 0;
  private glideTargetDocX = 0;
  private glideTargetDocY = 0;
  private glideElapsed = 0;
  private glideDuration = 0.25;
  private afterGlideState: "waiting-delay" | "writing" = "writing";

  // Brief outward fan arc when newly spawned from SPEED UP control
  private launchElapsed = 0;
  private launchDuration = 0.22;
  private pendingJoinCallback: (() => void) | null = null;

  private activeStrokeCommit: StrokeDrawCommit | null = null;
  private trailEmitAccum = 0;

  constructor(id: number, tone: WritingTone) {
    this.id = id;
    this.tone = tone;
  }

  public seedFromRay(
    x: number,
    y: number,
    vx: number,
    vy: number,
    tone: WritingTone,
    prevX?: Float32Array,
    prevY?: Float32Array,
    prevCount = 0
  ): void {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.tone = tone;
    this.alpha = 1;
    this.historyCount = Math.min(prevCount, TIP_HISTORY_LEN);
    if (prevX && prevY) {
      for (let i = 0; i < this.historyCount; i++) {
        this.historyX[i] = prevX[i];
        this.historyY[i] = prevY[i];
      }
    } else {
      this.historyCount = 0;
    }
  }

  /**
   * Assigns a non-overlapping stroke task to this head and schedules a curved glide
   * from its current live viewport position to the first pen point.
   */
  public assignTask(
    task: WritingTask,
    glideDurationSec: number,
    scrollY: number,
    createCommit: (
      sectionId: string,
      stroke: CompiledStroke,
      tone: WritingTone
    ) => StrokeDrawCommit
  ): void {
    this.task = task;
    this.unitIdx = 0;
    this.strokeIdx = 0;
    this.strokeDist = 0;
    this.waitDelaySec = task.startDelaySec;
    this.pauseTimerSec = 0;
    this.activeStrokeCommit = null;

    const firstUnit = task.units[0];
    const firstStroke = firstUnit?.strokes[0];
    if (!firstUnit || !firstStroke || firstStroke.points.length === 0) {
      this.state = "idle";
      this.task = null;
      return;
    }

    const destPt = firstStroke.points[0];
    this.beginBezierGlide(
      destPt.x,
      destPt.y,
      glideDurationSec,
      scrollY,
      task.startDelaySec > 0.005 ? "waiting-delay" : "writing",
      true
    );

    if (this.afterGlideState === "writing") {
      this.activeStrokeCommit = createCommit(
        task.sectionId,
        firstStroke,
        this.tone
      );
    }
  }

  /**
   * Emits this newly summoned writing head from the exact viewport center of SPEED UP
   * with a gentle outward fan before invoking `onReadyToJoin()` to claim handwriting work.
   */
  public launchFromControl(
    originX: number,
    originY: number,
    fanVx: number,
    fanVy: number,
    tone: WritingTone,
    onReadyToJoin?: () => void
  ): void {
    this.task = null;
    this.activeStrokeCommit = null;
    this.x = originX;
    this.y = originY;
    this.vx = fanVx;
    this.vy = fanVy;
    this.tone = tone;
    this.alpha = 0.95;
    this.historyCount = 1;
    this.historyX[0] = originX;
    this.historyY[0] = originY;
    this.launchElapsed = 0;
    this.launchDuration = 0.2;
    this.pendingJoinCallback = onReadyToJoin ?? null;
    this.state = "launching";
  }

  public isDone(): boolean {
    return this.state === "idle" && this.task === null;
  }

  public isAvailable(): boolean {
    return this.state === "idle" && this.task === null;
  }

  public parkQuietly(): void {
    this.task = null;
    this.activeStrokeCommit = null;
    this.pendingJoinCallback = null;
    this.state = "idle";
  }

  private beginBezierGlide(
    targetDocX: number,
    targetDocY: number,
    durationSec: number,
    scrollY: number,
    nextState: "waiting-delay" | "writing",
    fromFireworkVelocity = false
  ): void {
    const destViewportY = targetDocY - scrollY;
    this.glideStartX = this.x;
    this.glideStartY = this.y;
    this.glideTargetDocX = targetDocX;
    this.glideTargetDocY = targetDocY;
    this.glideElapsed = 0;
    this.glideDuration = Math.max(0.045, durationSec);
    this.afterGlideState = nextState;

    const dx = targetDocX - this.x;
    const dy = destViewportY - this.y;

    if (fromFireworkVelocity) {
      // Tangent-continuous sweep out of radial velocity into letter coordinates
      this.glideCtrl1X = this.x + this.vx * 0.24;
      this.glideCtrl1Y = this.y + this.vy * 0.24;
      this.glideCtrl2X = targetDocX - dx * 0.22;
      this.glideCtrl2Y = destViewportY - Math.max(18, Math.abs(dy) * 0.24);
    } else {
      // Subtle graceful pen lift between glyphs/words
      const lift = clamp(Math.hypot(dx, dy) * 0.22, 4, 18);
      this.glideCtrl1X = this.x + dx * 0.32;
      this.glideCtrl1Y = this.y + dy * 0.32 - lift;
      this.glideCtrl2X = this.x + dx * 0.68;
      this.glideCtrl2Y = this.y + dy * 0.68 - lift * 0.7;
    }

    this.state = "gliding";
  }

  private pushHistory(vxPos: number, vyPos: number): void {
    for (let i = TIP_HISTORY_LEN - 1; i > 0; i--) {
      this.historyX[i] = this.historyX[i - 1];
      this.historyY[i] = this.historyY[i - 1];
    }
    this.historyX[0] = vxPos;
    this.historyY[0] = vyPos;
    if (this.historyCount < TIP_HISTORY_LEN) {
      this.historyCount++;
    }
  }

  /**
   * Advances this writing head by `dt` seconds. Returns `true` while active or glowing.
   */
  public step(
    dt: number,
    scrollY: number,
    emitTrailer: HeadTrailEmitter,
    createCommit: (
      sectionId: string,
      stroke: CompiledStroke,
      tone: WritingTone
    ) => StrokeDrawCommit
  ): boolean {
    if (this.state === "idle") {
      this.alpha = Math.max(0, this.alpha - dt * 2.8);
      return this.alpha > 0.01;
    }

    this.alpha = Math.min(1, this.alpha + dt * 5);

    if (this.state === "launching") {
      this.launchElapsed += dt;
      const damp = Math.exp(-3.4 * dt);
      this.vx *= damp;
      this.vy = (this.vy + 110 * dt) * damp;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.pushHistory(this.x, this.y);

      this.trailEmitAccum += dt;
      if (this.trailEmitAccum >= 0.024) {
        this.trailEmitAccum = 0;
        emitTrailer(this.x, this.y, this.vx * 0.16, this.vy * 0.16, this.tone);
      }

      if (this.launchElapsed >= this.launchDuration) {
        const join = this.pendingJoinCallback;
        this.pendingJoinCallback = null;
        this.state = "idle";
        join?.();
      }
      return true;
    }

    if (this.state === "gliding") {
      this.glideElapsed += dt;
      const t = clamp(this.glideElapsed / this.glideDuration, 0, 1);
      const e = easeInOutCubic(t);
      const m = 1 - e;

      const targetVy = this.glideTargetDocY - scrollY;
      const nx =
        m * m * m * this.glideStartX +
        3 * m * m * e * this.glideCtrl1X +
        3 * m * e * e * this.glideCtrl2X +
        e * e * e * this.glideTargetDocX;
      const ny =
        m * m * m * this.glideStartY +
        3 * m * m * e * this.glideCtrl1Y +
        3 * m * e * e * this.glideCtrl2Y +
        e * e * e * targetVy;

      this.vx = (nx - this.x) / Math.max(0.001, dt);
      this.vy = (ny - this.y) / Math.max(0.001, dt);
      this.x = nx;
      this.y = ny;
      this.pushHistory(nx, ny);

      this.trailEmitAccum += dt;
      if (this.trailEmitAccum >= 0.022) {
        this.trailEmitAccum = 0;
        emitTrailer(nx, ny, this.vx * 0.14, this.vy * 0.14, this.tone);
      }

      if (t >= 1) {
        if (this.afterGlideState === "waiting-delay" && this.waitDelaySec > 0.005) {
          this.state = "waiting-delay";
        } else {
          this.state = "writing";
          if (!this.activeStrokeCommit && this.task) {
            const st = this.task.units[this.unitIdx]?.strokes[this.strokeIdx];
            if (st) {
              this.activeStrokeCommit = createCommit(
                this.task.sectionId,
                st,
                this.tone
              );
            }
          }
        }
      }
      return true;
    }

    if (this.state === "waiting-delay") {
      this.waitDelaySec -= dt;
      // Hold quietly over starting pen position until staggered turn arrives
      if (this.task) {
        const st = this.task.units[this.unitIdx]?.strokes[this.strokeIdx];
        if (st && st.points.length > 0) {
          this.x = st.points[0].x;
          this.y = st.points[0].y - scrollY;
          this.pushHistory(this.x, this.y);
        }
      }
      if (this.waitDelaySec <= 0) {
        this.state = "writing";
        if (this.task && !this.activeStrokeCommit) {
          const st = this.task.units[this.unitIdx]?.strokes[this.strokeIdx];
          if (st) {
            this.activeStrokeCommit = createCommit(
              this.task.sectionId,
              st,
              this.tone
            );
          }
        }
      }
      return true;
    }

    if (this.state === "paused") {
      this.pauseTimerSec -= dt;
      if (this.pauseTimerSec <= 0) {
        this.advanceToNextStrokeOrFinish(scrollY, createCommit);
      }
      return true;
    }

    // state === "writing"
    if (!this.task) {
      this.state = "idle";
      return false;
    }

    const unit = this.task.units[this.unitIdx];
    const stroke = unit?.strokes[this.strokeIdx];
    if (!unit || !stroke) {
      this.task = null;
      this.state = "idle";
      return false;
    }

    // Subtly vary pen velocity along curved regions (natural pen deceleration into turns)
    const progressNorm = clamp(this.strokeDist / Math.max(1, stroke.length), 0, 1);
    const localCurveMod =
      stroke.points.length > 8
        ? 0.86 + 0.24 * Math.sin(progressNorm * Math.PI)
        : 1.0;
    const speed = this.task.targetSpeedPxPerSec * localCurveMod;

    this.prevSampleOut.x = this.sampleOut.x;
    this.prevSampleOut.y = this.sampleOut.y;

    this.strokeDist = Math.min(stroke.length, this.strokeDist + speed * dt);
    sampleStrokeAtDistance(stroke, this.strokeDist, this.sampleOut);

    const vxPos = this.sampleOut.x;
    const vyPos = this.sampleOut.y - scrollY;
    this.vx = (vxPos - this.x) / Math.max(0.001, dt);
    this.vy = (vyPos - this.y) / Math.max(0.001, dt);
    this.x = vxPos;
    this.y = vyPos;
    this.pushHistory(vxPos, vyPos);

    if (this.activeStrokeCommit) {
      this.activeStrokeCommit.drawnDistance = this.strokeDist;
    }

    this.trailEmitAccum += dt;
    if (this.trailEmitAccum >= 0.026) {
      this.trailEmitAccum = 0;
      emitTrailer(vxPos, vyPos, this.vx * 0.12, this.vy * 0.12, this.tone);
    }

    if (this.strokeDist >= stroke.length - 0.01) {
      if (this.activeStrokeCommit) {
        this.activeStrokeCommit.drawnDistance = stroke.length;
        this.activeStrokeCommit.completed = true;
      }
      this.activeStrokeCommit = null;

      // Check if another stroke belongs to the same glyph, or if glyph finished
      if (this.strokeIdx + 1 < unit.strokes.length) {
        this.strokeIdx++;
        this.strokeDist = 0;
        const nextSt = unit.strokes[this.strokeIdx];
        const nextStart = nextSt.points[0];
        if (nextStart) {
          const hopDist = Math.hypot(
            nextStart.x - this.x,
            nextStart.y - scrollY - this.y
          );
          if (hopDist > 3.5) {
            this.beginBezierGlide(
              nextStart.x,
              nextStart.y,
              clamp(hopDist / 260, 0.035, 0.09),
              scrollY,
              "writing"
            );
          } else {
            this.activeStrokeCommit = createCommit(
              this.task.sectionId,
              nextSt,
              this.tone
            );
          }
        }
      } else if (unit.pauseAfterMs > 0) {
        this.pauseTimerSec = unit.pauseAfterMs / 1000;
        this.state = "paused";
      } else {
        this.advanceToNextStrokeOrFinish(scrollY, createCommit);
      }
    }

    return true;
  }

  private advanceToNextStrokeOrFinish(
    scrollY: number,
    createCommit: (
      sectionId: string,
      stroke: CompiledStroke,
      tone: WritingTone
    ) => StrokeDrawCommit
  ): void {
    if (!this.task) {
      this.state = "idle";
      return;
    }

    if (this.unitIdx + 1 >= this.task.units.length) {
      this.task = null;
      this.activeStrokeCommit = null;
      this.state = "idle";
      return;
    }

    this.unitIdx++;
    this.strokeIdx = 0;
    this.strokeDist = 0;

    const nextUnit = this.task.units[this.unitIdx];
    const nextSt = nextUnit?.strokes[0];
    if (!nextUnit || !nextSt || nextSt.points.length === 0) {
      this.task = null;
      this.state = "idle";
      return;
    }

    const startPt = nextSt.points[0];
    const dist = Math.hypot(startPt.x - this.x, startPt.y - scrollY - this.y);
    if (dist > 4.5) {
      this.beginBezierGlide(
        startPt.x,
        startPt.y,
        clamp(dist / 320, 0.04, 0.11),
        scrollY,
        "writing"
      );
    } else {
      this.state = "writing";
      this.activeStrokeCommit = createCommit(
        this.task.sectionId,
        nextSt,
        this.tone
      );
    }
  }
}
