import type { StoryPhase } from "@/types/story";

/**
 * Architectural contract for Phase Three sound design.
 * Audio remains silent by default and must only unlock after explicit user gesture.
 */
export type AudioCueId =
  | "silence"
  | "scene-transition"
  | "stargazer-reveal"
  | "ambient-chapter";

export interface AudioState {
  isUnlocked: boolean;
  isMuted: boolean;
  activeCue: AudioCueId;
}

export interface AudioControllerContract {
  state: AudioState;
  unlockFromGesture: () => Promise<void>;
  toggleMute: () => void;
  syncPhase: (phase: StoryPhase) => void;
  dispose: () => void;
}
