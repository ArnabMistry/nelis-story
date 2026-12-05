export type StoryPhase =
  | "blackout"
  | "narrative"
  | "transition"
  | "flower";

export interface StoryLine {
  id: string;
  text: string;
  /** Characters revealed per second during typewriter animation. */
  charsPerSecond?: number;
  /** Duration in ms to hold the full sentence before fading out. */
  holdMs?: number;
  /** Fade transition duration in ms. */
  fadeMs?: number;
}

export interface StoryConfig {
  lines: readonly StoryLine[];
  initialDelayMs: number;
  defaultCharsPerSecond: number;
  defaultHoldMs: number;
  defaultFadeMs: number;
  betweenLinesDelayMs: number;
  preRevealDarknessMs: number;
}
