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
 * Coordinates assignment of ordered handwriting tasks across the 8 persistent writing heads
 * in reading order (left-to-right, top-to-bottom) without two heads overlapping the same character.
 */
export class WritingTaskScheduler {
  private readonly headCount: number;

  constructor(headCount = 8) {
    this.headCount = Math.max(1, headCount);
  }

  /**
   * Splits a compiled section into reading-ordered batches so body paragraphs advance smoothly
   * line-by-line (never jumping straight to bottom lines prematurely), and partitions each batch
   * cleanly across up to 8 non-overlapping spatial bands.
   */
  public buildSectionBatches(
    compiled: CompiledSectionStrokes,
    targetDurationSec: number,
    isTitleOrHero: boolean
  ): WritingTask[][] {
    const units = compiled.units;
    if (units.length === 0) return [];

    // Group units into reading batches (~22-30 glyphs for multi-line paragraphs so the 8 pens
    // sweep down paragraphs in cohesive visual waves rather than scattering top-to-bottom all at once)
    const maxUnitsPerBatch = isTitleOrHero ? units.length : 28;
    const rawBatches: CharacterStrokeUnit[][] = [];

    for (let i = 0; i < units.length; i += maxUnitsPerBatch) {
      rawBatches.push(units.slice(i, i + maxUnitsPerBatch));
    }

    const totalUnits = units.length;
    const batches: WritingTask[][] = [];

    for (let bIdx = 0; bIdx < rawBatches.length; bIdx++) {
      const batchUnits = rawBatches[bIdx];
      const activeHeadCount = Math.min(this.headCount, batchUnits.length);

      const batchTotalLen = batchUnits.reduce(
        (acc, u) => acc + u.strokes.reduce((sAcc, s) => sAcc + s.length, 0),
        0
      );
      const batchShareRatio = batchUnits.length / Math.max(1, totalUnits);
      const batchDurationSec = Math.max(
        isTitleOrHero ? 0.85 : 0.42,
        targetDurationSec * batchShareRatio
      );

      // Partition batchUnits contiguously into `activeHeadCount` slices along reading order
      const tasks: WritingTask[] = [];
      let cursor = 0;
      const baseChunkSize = Math.floor(batchUnits.length / activeHeadCount);
      const remainder = batchUnits.length % activeHeadCount;

      for (let h = 0; h < activeHeadCount; h++) {
        const count = baseChunkSize + (h < remainder ? 1 : 0);
        if (count <= 0) continue;

        const slice = batchUnits.slice(cursor, cursor + count);
        cursor += count;

        const firstUnit = slice[0];
        const firstPt = firstUnit.strokes[0]?.points[0] ?? {
          x: firstUnit.centerX,
          y: firstUnit.centerY,
        };

        const sliceLen = slice.reduce(
          (acc, u) => acc + u.strokes.reduce((sAcc, s) => sAcc + s.length, 0),
          0
        );
        const pauseTotalSec =
          slice.reduce((acc, u) => acc + u.pauseAfterMs, 0) / 1000;

        // Reserve subtle left-to-right stagger so the opening wave reads naturally left to right
        const staggerStep = isTitleOrHero ? 0.045 : 0.02;
        const startDelaySec = h * staggerStep;
        const availableDrawSec = Math.max(
          0.22,
          batchDurationSec - startDelaySec - pauseTotalSec * 0.65
        );

        // Fallback proportional speed ensures all 8 slices finish within harmonious cadence
        const avgSliceLen = Math.max(18, batchTotalLen / activeHeadCount);
        const naturalLen = Math.max(18, sliceLen);
        const speedPxPerSec = Math.max(
          38,
          Math.min(520, Math.max(naturalLen, avgSliceLen * 0.72) / availableDrawSec)
        );

        tasks.push({
          sectionId: compiled.sectionId,
          units: slice,
          startAnchorX: firstPt.x,
          startAnchorY: firstPt.y,
          startDelaySec,
          targetSpeedPxPerSec: speedPxPerSec,
        });
      }

      if (tasks.length > 0) {
        batches.push(tasks);
      }
    }

    return batches;
  }

  /**
   * Matches 8 live firework ray tips `(x, y)` to up to `tasks.length` starting glyph anchors
   * while minimizing total crossing / travel distance (simple non-crossing angular + greedy match).
   */
  public matchRaysToTasks(
    rayTips: ReadonlyArray<{ x: number; y: number }>,
    tasks: ReadonlyArray<WritingTask>,
    scrollY: number
  ): number[] {
    // Returns mapping: rayIndex -> taskIndex (-1 if ray rests / follows behind as companion trail)
    const assignment = new Array<number>(rayTips.length).fill(-1);
    if (tasks.length === 0 || rayTips.length === 0) return assignment;

    // Sort ray indices horizontally left-to-right, and task indices left-to-right
    // so leftmost rays flow naturally to leftmost strokes with minimal path crossing!
    const rayOrder = rayTips
      .map((pt, idx) => ({ idx, score: pt.x + pt.y * 0.15 }))
      .sort((a, b) => a.score - b.score);

    const taskOrder = tasks
      .map((t, idx) => ({
        idx,
        score: t.startAnchorX + (t.startAnchorY - scrollY) * 0.15,
      }))
      .sort((a, b) => a.score - b.score);

    const assignCount = Math.min(rayOrder.length, taskOrder.length);
    for (let k = 0; k < assignCount; k++) {
      assignment[rayOrder[k].idx] = taskOrder[k].idx;
    }

    return assignment;
  }
}
