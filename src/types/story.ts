export type StoryPhase =
  | "blackout"
  | "narrative"
  | "transition"
  | "flower";

export type FlowerInteractionState =
  | "single"
  | "expanding"
  | "bouquet"
  | "collapsing";

export type AwakeningStage =
  | "single-flower-idle"
  | "invitation"
  | "ready"
  | "touch-charging"
  | "energy-transfer"
  | "flower-awakening"
  | "bouquet-transforming"
  | "bouquet-complete";

export type OpeningState =
  | "cosmic-prelude"
  | "opening"
  | "sentence-01"
  | "sentence-02"
  | "sentence-03"
  | "name-reveal"
  | "name-retention"
  | "flower-intro"
  | "flower-interactive"
  | "bouquet-transforming"
  | "bouquet-complete"
  | "bouquet-message"
  | "heart-ready"
  | "heart-journey"
  | "firework"
  | "anniversary-letter";

export interface ScreenOrigin {
  x: number;
  y: number;
}

export interface OpeningBeat {
  id: string;
  state: Extract<
    OpeningState,
    "sentence-01" | "sentence-02" | "sentence-03" | "name-reveal"
  >;
  text: string;
  /** Optional prefix / highlight / suffix split for layout-preserving word retention. */
  highlight?: {
    prefix: string;
    word: string;
    suffix: string;
  };
  fadeInMs?: number;
  holdMs?: number;
  fadeOutMs?: number;
}

export interface BouquetMessageLineConfig {
  id: string;
  text: string;
  variant: "primary" | "body" | "signature";
  /** Optional inline Muted Rose emphasis. */
  roseHighlight?: {
    prefix: string;
    word: string;
    suffix: string;
  };
  writeDurationMs: number;
  pauseAfterMs: number;
}

export interface OpeningTitleConfig {
  title: string;
  subtitle: string;
}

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
