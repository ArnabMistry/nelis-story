export const ANIMATION_TIMING = {
  /** Scene 0 — The First Convergence: 18s Seven-Act Celestial Ritual timings. */
  cosmicWakeMs: 2100,
  cosmicBreathCycleMs: 3600,
  cosmicAct1AckMs: 1800,
  cosmicAct2JourneyMs: 3200,
  cosmicAct3AnswerMs: 3200,
  cosmicAct4WeavingMs: 3600,
  cosmicAct5RecognitionMs: 2200,
  cosmicAct6BirthMs: 2200,
  cosmicAct7SilenceMs: 1800,
  cosmicPinpointHoldMs: 340,
  cosmicFinalBlackFadeMs: 380,

  /** Initial uninterrupted midnight-black pause before text begins. */
  initialBlackoutMs: 900,
  /** Cinematic sentence fade-in duration. */
  cinematicFadeInMs: 900,
  /** Comfortable reading hold duration per opening beat. */
  cinematicHoldMs: 2500,
  /** Smooth sentence fade-out duration. */
  cinematicFadeOutMs: 700,
  /** Brief dark pause between consecutive opening sentences. */
  betweenBeatsBlackMs: 460,
  /** Duration for surrounding words to dissolve while Neli remains visible. */
  nameRetentionDissolveMs: 950,
  /** Duration Neli remains alone in crimson before fading out. */
  nameRetentionHoldMs: 2700,
  /** Duration for Neli to fade into darkness before the flower reveal. */
  nameFinalFadeMs: 850,
  /** Pure black pause before the solitary Stargazer emerges. */
  preFlowerBlackMs: 700,
  /** Subtle ambient glow build-up duration. */
  glowFadeInMs: 1300,
  /** Initial solitary Stargazer lily materialization duration. */
  flowerRevealMs: 2200,
  /** Brief pause after solitary flower settles before the one-time invitation begins. */
  invitationDelayMs: 900,
  /** Total duration of the one-time visual hold demonstration. */
  invitationDemoMs: 5200,
  /** Touch-and-hold duration required to gather sufficient energy. */
  touchHoldDurationMs: 1700,
  /** Graceful fade-out duration when a touch-and-hold is released early. */
  touchReleaseFadeMs: 550,
  /** Energy wave travelling from stream into the flower heart and petals. */
  energyTransferMs: 950,
  /** Continuous procedural transformation from 1 Stargazer to a 4-flower bouquet. */
  bouquetTransformMs: 4200,
  /** Smooth reverse transformation from 4-flower bouquet back to 1 Stargazer. */
  bouquetCollapseMs: 3200,
  /** Brief settling pause after all four Stargazers have bloomed. */
  bouquetSettleMs: 650,

  /** Scene 5 — Light-writing message timings. */
  messageLine1WriteMs: 1350,
  messageLine2WriteMs: 2150,
  messageLine3WriteMs: 1450,
  messageLinePauseMs: 550,
  preHeartPauseMs: 850,

  /** Scene 6 & 7 — Hand-drawn heart, spark launch, 8-ray firework & handwritten letter. */
  heartDrawMs: 1500,
  heartPostDrawPauseMs: 550,
  heartBeatCycleMs: 2800,
  sparkLaunchMs: 820,
  fireworkAnticipationMs: 140,
  fireworkRayExpandMs: 860,
  fireworkToPensGlideMs: 420,
  fireworkExplosionMs: 960,
  fireworkToLetterTransitionMs: 420,
  titleFormationMs: 1450,
  salutationFormationMs: 1050,
  openingFormationMs: 1450,
  paragraphFormationMs: 2600,
  signoffFormationMs: 1150,
  handwritingSettleHoldMs: 360,
  heartJourneyMs: 2350,
  sceneDissolveMs: 1400,

  /** Radial geometry for the 8-ray celestial firework. */
  fireworkRayCount: 8,
  fireworkBaseAngleDeg: 24,
  fireworkAngleStepDeg: 45,

  /** Expandable handwriting stream pool constants. */
  initialWritingHeads: 8,
  additionalWritingHeads: 8,
  maxWritingHeads: 32,
  speedUpCooldownMs: 420,

  /** Legacy / chapter typewriter cadence constants preserved for StorySequence. */
  baseCharIntervalMs: 44,
  commaPauseMs: 190,
  periodPauseMs: 280,
  ellipsisDotPauseMs: 140,
  defaultHoldMs: 1850,
  defaultFadeMs: 750,
  betweenLinesDarknessMs: 420,
  preRevealDarknessMs: 900,
  skipButtonDelayMs: 1400,
} as const;
