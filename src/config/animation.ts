export const ANIMATION_TIMING = {
  /** Initial uninterrupted midnight-black pause before text begins. */
  initialBlackoutMs: 750,
  /** Base typing cadence in milliseconds per character. */
  baseCharIntervalMs: 44,
  /** Extra natural pauses after punctuation marks. */
  commaPauseMs: 190,
  periodPauseMs: 280,
  ellipsisDotPauseMs: 140,
  /** Default time a completed sentence remains visible before fading out. */
  defaultHoldMs: 1850,
  /** Duration of the sentence fade-in / fade-out transition. */
  defaultFadeMs: 750,
  /** Brief breath of darkness between consecutive sentences. */
  betweenLinesDarknessMs: 420,
  /** Near-total darkness pause after final sentence before the glow & flower reveal. */
  preRevealDarknessMs: 900,
  /** Duration of the subtle pink radial glow build-up before flower materializes. */
  glowFadeInMs: 1100,
  /** Duration of the flower materialization fade/bloom transition. */
  flowerRevealMs: 2200,
  /** Delay before the discreet skip-intro hint becomes faintly visible. */
  skipButtonDelayMs: 1400,
} as const;
