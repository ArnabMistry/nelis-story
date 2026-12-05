import { ANIMATION_TIMING } from "@/config/animation";

/**
 * Computes the natural delay (in ms) before revealing the next character,
 * adding subtle pauses after punctuation and intentional line breaks.
 */
export function getNextCharDelayMs(
  text: string,
  revealedCount: number,
  charsPerSecond: number
): number {
  const baseMs = Math.max(18, Math.round(1000 / charsPerSecond));
  if (revealedCount <= 0 || revealedCount >= text.length) {
    return baseMs;
  }

  const prevChar = text[revealedCount - 1];
  const nextChar = text[revealedCount];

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

  // Slight natural rhythm variation based on character position (deterministic)
  const microVariance = ((revealedCount * 7) % 13) - 6;
  return Math.max(16, baseMs + microVariance);
}
