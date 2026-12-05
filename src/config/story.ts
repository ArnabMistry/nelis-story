import type { StoryConfig } from "@/types/story";
import { ANIMATION_TIMING } from "./animation";

export const STORY_CONFIG: StoryConfig = {
  initialDelayMs: ANIMATION_TIMING.initialBlackoutMs,
  defaultCharsPerSecond: Math.round(1000 / ANIMATION_TIMING.baseCharIntervalMs),
  defaultHoldMs: ANIMATION_TIMING.defaultHoldMs,
  defaultFadeMs: ANIMATION_TIMING.defaultFadeMs,
  betweenLinesDelayMs: ANIMATION_TIMING.betweenLinesDarknessMs,
  preRevealDarknessMs: ANIMATION_TIMING.preRevealDarknessMs,
  lines: [
    {
      id: "opening-simple",
      text: "It started with something so simple...",
      holdMs: 1900,
    },
    {
      id: "opening-message",
      text: "A little message. An unexpected conversation.",
      holdMs: 2050,
    },
    {
      id: "opening-began",
      text: "And somehow, a story began.",
      holdMs: 2150,
    },
  ],
};
