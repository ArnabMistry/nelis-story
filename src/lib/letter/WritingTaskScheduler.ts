import type {
  CharacterStrokeUnit,
  CompiledSectionStrokes,
} from "./HandwritingPathSource";

export interface WritingTask {
  sectionId: string;
  units: CharacterStrokeUnit[];
  startAnchorX: number;
  startAnchorY: number;
  startDelaySec: number;
  targetSpeedPxPerSec: number;
}

/**
 * Reading-ordered non-overlapping handwriting task queue.
 * Dynamically feeds any number of active heads (8 -> 16 -> 24 -> 32) without two heads
 * colliding on the same glyph or breaking left-to-right, top-to-bottom stroke order.
 */
export class WritingTaskScheduler {
  /**
   * Decomposes a compiled section into small contiguous 1-to-3 glyph chunks ordered strictly
   * in reading order (left-to-right, top-to-bottom). Individual glyphs keep all their strokes
   * together inside one chunk so stroke order (stem before crossbar/dot) is strictly preserved.
   */
  public buildReadingQueue(
    compiled: CompiledSectionStrokes,
    targetDurationSec: number,
    isTitleOrHero: boolean,
    initialHeadCount = 8
  ): WritingTask[] {
    const units = compiled.units;
    if (units.length === 0) return [];

    // Keep chunk granularity small (1-2 chars on hero lines, 2-3 chars on body paragraphs)
    // so adding 8 -> 16 -> 24 -> 32 heads immediately multiplies parallel writing throughput.
    const chunkSize = isTitleOrHero
      ? units.length <= 14
        ? 1
        : 2
      : units.length <= 40
        ? 2
        : 3;

    const totalStrokeLen = Math.max(
      1,
      units.reduce(
        (acc, u) => acc + u.strokes.reduce((sAcc, s) => sAcc + s.length, 0),
        0
      )
    );

    // Calibrate natural handwriting pen velocity for the baseline 8-head team;
    // summoning 16/24/32 heads accelerates section completion naturally via concurrency!
    const effectiveBaselineConcurrency = Math.min(
      Math.max(4, initialHeadCount),
      Math.max(1, Math.ceil(units.length / chunkSize))
    );
    const baselineSpeedPxPerSec = Math.max(
      isTitleOrHero ? 75 : 135,
      Math.min(
        isTitleOrHero ? 210 : 310,
        totalStrokeLen /
          (Math.max(0.45, targetDurationSec) * effectiveBaselineConcurrency * 0.72)
      )
    );

    const queue: WritingTask[] = [];
    for (let i = 0; i < units.length; i += chunkSize) {
      const slice = units.slice(i, i + chunkSize);
      const firstUnit = slice[0];
      const firstPt = firstUnit.strokes[0]?.points[0] ?? {
        x: firstUnit.centerX,
        y: firstUnit.centerY,
      };

      const isInitialWave = queue.length < initialHeadCount;
      const staggerDelay =
        isTitleOrHero && isInitialWave ? queue.length * 0.038 : 0;

      queue.push({
        sectionId: compiled.sectionId,
        units: slice,
        startAnchorX: firstPt.x,
        startAnchorY: firstPt.y,
        startDelaySec: staggerDelay,
        targetSpeedPxPerSec: baselineSpeedPxPerSec,
      });
    }

    return queue;
  }

  /**
   * Computes non-crossing horizontal-band assignment from `heads` onto `tasks`
   * so leftmost tips glide cleanly onto leftmost strokes without chaotic intersecting paths.
   */
  public matchHeadsToTasks(
    heads: ReadonlyArray<{ index: number; x: number; y: number }>,
    tasks: ReadonlyArray<WritingTask>,
    scrollY: number
  ): Array<{ headIndex: number; task: WritingTask }> {
    const count = Math.min(heads.length, tasks.length);
    if (count === 0) return [];

    const sortedHeads = [...heads]
      .sort((a, b) => a.x + a.y * 0.14 - (b.x + b.y * 0.14))
      .slice(0, count);

    const sortedTasks = [...tasks]
      .slice(0, count)
      .sort(
        (a, b) =>
          a.startAnchorX +
          (a.startAnchorY - scrollY) * 0.14 -
          (b.startAnchorX + (b.startAnchorY - scrollY) * 0.14)
      );

    const pairs: Array<{ headIndex: number; task: WritingTask }> = [];
    for (let i = 0; i < count; i++) {
      pairs.push({
        headIndex: sortedHeads[i].index,
        task: sortedTasks[i],
      });
    }
    return pairs;
  }
}
