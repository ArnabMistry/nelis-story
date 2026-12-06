import type {
  BouquetMessageLineConfig,
  OpeningBeat,
  OpeningTitleConfig,
  StoryConfig,
} from "@/types/story";
import { ANIMATION_TIMING } from "./animation";

export const OPENING_SCRIPT: readonly OpeningBeat[] = [
  {
    id: "scene-01",
    state: "sentence-01",
    text: "Perhaps some things are written long before they happen.",
    holdMs: 2500,
  },
  {
    id: "scene-02",
    state: "sentence-02",
    text: "Perhaps God was working quietly, behind the scenes.",
    holdMs: 2500,
  },
  {
    id: "scene-03",
    state: "sentence-03",
    text: "Bringing two distant worlds closer, one moment at a time.",
    holdMs: 2600,
  },
  {
    id: "scene-04",
    state: "name-reveal",
    text: "Until one October, the universe led me to Neli.",
    highlight: {
      prefix: "Until one October, the universe led me to ",
      word: "Neli",
      suffix: ".",
    },
    holdMs: 2400,
  },
];

export const OPENING_INVITATION_LINE =
  "A little touch from you, and something beautiful will bloom.";

export const BOUQUET_MESSAGE: readonly BouquetMessageLineConfig[] = [
  {
    id: "bouquet-line-1",
    text: "For my Nelicat.",
    variant: "primary",
    roseHighlight: {
      prefix: "For my ",
      word: "Nelicat",
      suffix: ".",
    },
    writeDurationMs: ANIMATION_TIMING.messageLine1WriteMs,
    pauseAfterMs: ANIMATION_TIMING.messageLinePauseMs,
  },
  {
    id: "bouquet-line-2",
    text: "I wish I could place these in your hands myself.",
    variant: "body",
    writeDurationMs: ANIMATION_TIMING.messageLine2WriteMs,
    pauseAfterMs: ANIMATION_TIMING.messageLinePauseMs,
  },
  {
    id: "bouquet-line-3",
    text: "With love, Arnab.",
    variant: "signature",
    writeDurationMs: ANIMATION_TIMING.messageLine3WriteMs,
    pauseAfterMs: ANIMATION_TIMING.preHeartPauseMs,
  },
];

export const OPENING_TITLE: OpeningTitleConfig = {
  title: "Strangers Until October",
  subtitle: "A love letter in a flower garden at midnight.",
};

export const ANNIVERSARY_LETTER_META = {
  eyebrow: "Two Months",
  title: "The Two-Month Anniversary Letter",
} as const;

/** Preserved chapter typewriter configuration defaults. */
export const STORY_CONFIG: StoryConfig = {
  initialDelayMs: ANIMATION_TIMING.initialBlackoutMs,
  defaultCharsPerSecond: Math.round(1000 / ANIMATION_TIMING.baseCharIntervalMs),
  defaultHoldMs: ANIMATION_TIMING.defaultHoldMs,
  defaultFadeMs: ANIMATION_TIMING.defaultFadeMs,
  betweenLinesDelayMs: ANIMATION_TIMING.betweenLinesDarknessMs,
  preRevealDarknessMs: ANIMATION_TIMING.preRevealDarknessMs,
  lines: OPENING_SCRIPT.map((beat) => ({
    id: beat.id,
    text: beat.text,
    holdMs: beat.holdMs,
  })),
};
