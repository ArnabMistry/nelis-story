import { ANIMATION_TIMING } from "@/config/animation";

/**
 * Segments text into user-perceived grapheme clusters using Intl.Segmenter
 * when available, falling back to Unicode code-point iteration.
 */
export function segmentGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    });
    return Array.from(segmenter.segment(text), (entry) => entry.segment);
  }
  return Array.from(text);
}

/**
 * Computes the natural delay (in ms) before revealing the next grapheme,
 * adding subtle pauses after punctuation and intentional line breaks.
 */
export function getNextCharDelayMs(
  graphemes: readonly string[],
  revealedCount: number,
  charsPerSecond: number
): number {
  const baseMs = Math.max(18, Math.round(1000 / charsPerSecond));
  if (revealedCount <= 0) {
    // Brief beat with cursor visible before the first character appears
    return Math.min(220, baseMs * 3);
  }
  if (revealedCount >= graphemes.length) {
    return baseMs;
  }

  const prevChar = graphemes[revealedCount - 1];
  const nextChar = graphemes[revealedCount];

  if (prevChar === "\n") {
    return baseMs + ANIMATION_TIMING.periodPauseMs;
  }

  if (prevChar === "." && nextChar === ".") {
    return baseMs + ANIMATION_TIMING.ellipsisDotPauseMs;
  }

  if (prevChar === "." || prevChar === "!" || prevChar === "?") {
    return baseMs + ANIMATION_TIMING.periodPauseMs;
  }

  if (prevChar === "," || prevChar === ";" || prevChar === ":") {
    return baseMs + ANIMATION_TIMING.commaPauseMs;
  }

  // Slight natural rhythm variation based on grapheme index (deterministic)
  const microVariance = ((revealedCount * 7) % 13) - 6;
  return Math.max(16, baseMs + microVariance);
}
