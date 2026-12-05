export type StoryPhase =
  | "blackout"
  | "narrative"
  | "transition"
  | "flower";

export interface StoryLine {
  id: string;
  /** Narrative text; supports optional `\n` for intentional line breaks. */
  text: string;
  /** Characters revealed per second during typewriter animation. */
  charsPerSecond?: number;
  /** Optional pause in ms before this beat begins typing. */
  delayBeforeMs?: number;
  /** Duration in ms to hold the full sentence before fading out. */
  holdMs?: number;
  /** Fade-in transition duration in ms. */
  fadeInMs?: number;
  /** Fade-out transition duration in ms. */
  fadeMs?: number;
}

export type StoryBeat = StoryLine;

export interface StoryConfig {
  lines: readonly StoryLine[];
  initialDelayMs: number;
  defaultCharsPerSecond: number;
  defaultHoldMs: number;
  defaultFadeMs: number;
  betweenLinesDelayMs: number;
  preRevealDarknessMs: number;
}
