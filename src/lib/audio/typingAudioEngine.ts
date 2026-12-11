import { readStoredSoundEnabled } from "./useSoundPreference";

export type TriggerSource =
  | "page-load"
  | "cosmic-prelude"
  | "pointer"
  | "touch"
  | "keyboard"
  | "replay"
  | "toggle"
  | "typewriter"
  | "mock-touch"
  | "lifecycle"
  | "other";

export interface GestureDiagnosticsContext {
  eventId: number;
  eventType: string;
  pointerType: string;
  triggerSource: TriggerSource;
  isTrusted: boolean;
  isPrimary?: boolean;
  mockTouchStep?: "1/2" | "2/2";
  clientX?: number;
  clientY?: number;
  targetElement?: string;
  internalHandlerReceived?: boolean;
}

export interface AudioDiagnosticEntry {
  requestId: number;
  timestamp: number;
  assetName: string;
  triggerSource: TriggerSource;
  isTrusted: boolean;
  outcome:
    | "accepted"
    | "queued"
    | "rejected"
    | "cancelled"
    | "completed"
    | "lifecycle";
  contextStateBefore: string;
  contextStateAfter: string;
  resumeCalled: boolean;
  resumeOutcome?: "pending" | "resolved" | "rejected" | "none";
  bufferDecoded: boolean;
  freshSourceCreated: boolean;
  sourceStarted: boolean;
  individualGain: number | null;
  masterGain: number | null;
  sourceLifecycle?: "started" | "cancelled" | "stopped" | "disconnected" | "ended";
  lifecycleEvent?: string;
  mockTouchStep?: "1/2" | "2/2";
  detail?: Record<string, unknown>;
}

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): unknown;
  cancelScheduledValues(cancelTime: number): unknown;
  cancelAndHoldAtTime?(cancelTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: unknown): unknown;
  disconnect(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  loopStart?: number;
  loopEnd?: number;
  readonly playbackRate: { value: number };
  onended: ((ev?: unknown) => void) | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly state: "suspended" | "running" | "closed" | "interrupted";
  readonly currentTime: number;
  readonly sampleRate?: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  close?(): Promise<void>;
  createGain(): GainNodeLike;
  createBuffer(
    numOfChannels: number,
    length: number,
    sampleRate: number
  ): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike>;
  addEventListener?(
    type: string,
    listener: () => void
  ): void;
  removeEventListener?(
    type: string,
    listener: () => void
  ): void;
}

export interface TypingAudioOptions {
  src?: string;
  awakeningSrc?: string;
  cosmicActivationSrc?: string;
  cosmicAmbienceSrc?: string;
  cosmicImpactSrc?: string;
  bouquetRevealSrc?: string;
  heartLaunchSrc?: string;
  heartBurstSrc?: string;
  baseVolume?: number;
  awakeningVolume?: number;
  minIntervalMs?: number;
  maxTransientSec?: number;
  initialEnabled?: boolean;
  diagnosticsEnabled?: boolean;
  onDiagnostic?: (entry: AudioDiagnosticEntry) => void;
  audioContextFactory?: () => AudioContextLike | null;
  fetchImpl?: (input: string) => Promise<{
    ok: boolean;
    arrayBuffer(): Promise<ArrayBuffer>;
  }>;
}

export type AwakeningPlaybackState = "idle" | "holding" | "committed";

export type CinematicSfxId =
  | "cosmic-activation"
  | "cosmic-ambience"
  | "cosmic-impact"
  | "bouquet-reveal"
  | "letter-reveal"
  | "heart-launch"
  | "heart-burst";

export interface CinematicSfxPlayOptions {
  triggerSource?: TriggerSource;
  isTrusted?: boolean;
  dedupKey?: string;
  volume?: number;
  offsetSec?: number;
  maxDurationSec?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  loop?: boolean;
  loopStartSec?: number;
  loopEndSec?: number;
  /** Initial normalized [0..1] progress for progress-attenuated cues such as letter-reveal. */
  progress?: number;
}

/**
 * Computes a smooth, perceptually gradual attenuation curve for sustained writing audio.
 * Starts at `baseGain` at 0%, fades softly across mid-letter writing, becomes a bare whisper
 * near the end (~95%), and reaches complete silence (0) at 100% completion.
 */
export function computeWritingProgressGain(
  baseGain: number,
  progress: number
): number {
  const safeBase = Number.isFinite(baseGain)
    ? Math.max(0, Math.min(1, baseGain))
    : 0;
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  if (p >= 1) return 0;
  return safeBase * Math.pow(1 - p, 1.55);
}

const DEFAULT_SRC = "/audio/sfx/typing-key.mp3";
const DEFAULT_AWAKENING_SRC = "/audio/sfx/energy-transfer.mp3";
const DEFAULT_COSMIC_ACTIVATION_SRC = "/audio/sfx/cosmic-activation.mp3";
const DEFAULT_COSMIC_AMBIENCE_SRC = "/audio/sfx/cosmic-ambience.mp3";
const DEFAULT_COSMIC_IMPACT_SRC = "/audio/sfx/cosmic-impact.mp3";
const DEFAULT_BOUQUET_REVEAL_SRC = "/audio/sfx/bouquet-message-reveal.mp3";
const DEFAULT_HEART_LAUNCH_SRC = "/audio/sfx/heart-firework-launch.mp3";
const DEFAULT_HEART_BURST_SRC = "/audio/sfx/heart-firework-burst.mp3";
const DEFAULT_BASE_VOLUME = 0.12;
const DEFAULT_AWAKENING_VOLUME = 0.28;
const DEFAULT_MIN_INTERVAL_MS = 32;
const DEFAULT_MAX_TRANSIENT_SEC = 0.14;
const MAX_CONCURRENT_VOICES = 3;
const EARLY_CANCEL_FADE_SEC = 0.16;
const MAX_PENDING_TYPING_AGE_MS = 220;
const RESUME_STUCK_TIMEOUT_MS = 700;
const SFX_DEBOUNCE_WINDOW_MS = 320;
// Calibrated sample-aligned seamless loop points inside bouquet-message-reveal.mp3 (~8.88s)
const SHIMMER_LOOP_START_SEC = 3.525;
const SHIMMER_LOOP_END_SEC = 8.325;
const ALL_SFX_CUE_IDS: readonly CinematicSfxId[] = [
  "cosmic-activation",
  "cosmic-ambience",
  "cosmic-impact",
  "bouquet-reveal",
  "letter-reveal",
  "heart-launch",
  "heart-burst",
];

type SfxAssetKey =
  | "cosmic-activation"
  | "cosmic-ambience"
  | "cosmic-impact"
  | "shimmer-reveal"
  | "heart-launch"
  | "heart-burst";

interface SfxAssetCache {
  key: SfxAssetKey;
  src: string;
  rawFetchPromise: Promise<ArrayBuffer | null> | null;
  decodePromise: Promise<AudioBufferLike | null> | null;
  decodedBuffer: AudioBufferLike | null;
}

interface SfxCuePreset {
  assetKey: SfxAssetKey;
  assetName: string;
  defaultVolume: number;
  fadeInSec: number;
  fadeOutSec: number;
  loop?: boolean;
  loopStartSec?: number;
  loopEndSec?: number;
  maxDurationSec?: number;
  maxPendingAgeMs: number;
  trimLeadingSilenceSec: number;
}

interface SfxCueState {
  id: CinematicSfxId;
  preset: SfxCuePreset;
  pendingRequest: {
    requestedAtMs: number;
    requestId: number;
    triggerSource: TriggerSource;
    isTrusted: boolean;
    options: CinematicSfxPlayOptions;
  } | null;
  activeVoice: {
    requestId: number;
    source: AudioBufferSourceNodeLike;
    gain: GainNodeLike;
    baseGain: number;
    individualGain: number;
    fadeInEndTime: number;
    progress: number;
    fadingOut: boolean;
  } | null;
  fallbackEl: HTMLAudioElement | null;
  fallbackFadeTimer: number | null;
  fallbackEndTimer: number | null;
}

function detectCueOnsetTrimSec(
  buffer: AudioBufferLike,
  maxTrimSec: number
): number {
  if (maxTrimSec <= 0) return 0;
  const sampleRate = buffer.sampleRate || 44100;
  const channel = buffer.getChannelData(0);
  const scanLimit = Math.min(channel.length, Math.floor(sampleRate * maxTrimSec));
  const threshold = 0.003;

  for (let i = 0; i < scanLimit; i++) {
    if (Math.abs(channel[i]) >= threshold) {
      return Math.max(0, i / sampleRate - 0.002);
    }
  }
  return 0;
}

const DEFAULT_DIAGNOSTICS_ENABLED =
  typeof process !== "undefined" && process.env.NODE_ENV === "development";

function getDefaultAudioContextFactory(): (() => AudioContextLike | null) | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & {
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor =
    (window.AudioContext as unknown as new () => AudioContextLike) ??
    win.webkitAudioContext ??
    null;
  if (!Ctor) return null;
  return () => new Ctor();
}

/**
 * Finds the start of the actual audible keypress transient so any encoder
 * leading silence does not delay sound relative to visible character reveal.
 */
function detectTransientOffsetSec(buffer: AudioBufferLike): number {
  const sampleRate = buffer.sampleRate || 44100;
  const channel = buffer.getChannelData(0);
  const scanLimit = Math.min(channel.length, Math.floor(sampleRate * 0.2));
  const threshold = 0.012;

  for (let i = 0; i < scanLimit; i++) {
    if (Math.abs(channel[i]) >= threshold) {
      return Math.max(0, i / sampleRate - 0.003);
    }
  }
  return 0;
}

/**
 * Shared Web Audio API sound-effects manager handling opening typing keys and
 * the combined 5-second Stargazer awakening sequence over one shared AudioContext:
 * - Never allows untrusted events to poison trusted resume() or silent priming
 * - Retries transient fetch or decodeAudioData failures cleanly without permanent cache poisoning
 * - Guarantees masterGain & single-use AudioBufferSourceNode hygiene across replays & tabs
 */
export class TypingAudioEngine {
  private readonly src: string;
  private readonly awakeningSrc: string;
  private readonly baseVolume: number;
  private readonly awakeningVolume: number;
  private readonly minIntervalMs: number;
  private readonly maxTransientSec: number;
  private readonly diagnosticsEnabled: boolean;
  private readonly onDiagnostic?: (entry: AudioDiagnosticEntry) => void;
  private readonly contextFactory: (() => AudioContextLike | null) | null;
  private readonly fetchFn:
    | ((input: string) => Promise<{
        ok: boolean;
        arrayBuffer(): Promise<ArrayBuffer>;
      }>)
    | null;

  private audioCtx: AudioContextLike | null = null;
  private contextIdentity = 0;
  private masterGain: GainNodeLike | null = null;
  private silentPrimeDone = false;

  // Resume promise tracking isolated by trust level + recovery for stalled promises
  private resumePromise: Promise<void> | null = null;
  private resumeStartedAtMs = 0;
  private resumeFromTrusted = false;
  private lastResumeEventType = "";
  private nextRequestId = 1;
  private rawTypingFetchStatus: "idle" | "pending" | "ok" | "error" = "idle";

  // Bounded pending playback requests preserved while context wakes from suspended
  private pendingTypingRequest: {
    requestedAtMs: number;
    requestId: number;
    triggerSource: TriggerSource;
  } | null = null;
  private pendingAwakeningRequest: {
    sessionId: number;
    startedAtMs: number;
    requestId: number;
    isTrusted: boolean;
  } | null = null;

  // Typing key buffer & voices (rawBytes cached only when fetch succeeded)
  private decodedBuffer: AudioBufferLike | null = null;
  private transientOffsetSec = 0;
  private rawFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodePromise: Promise<AudioBufferLike | null> | null = null;
  private activeVoices: Array<{
    requestId: number;
    source: AudioBufferSourceNodeLike;
    gain: GainNodeLike;
    individualGain: number;
  }> = [];

  // Combined 5s Stargazer awakening buffer & continuous playback state
  private awakeningBuffer: AudioBufferLike | null = null;
  private rawAwakeningFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodeAwakeningPromise: Promise<AudioBufferLike | null> | null = null;
  private awakeningVoice: {
    requestId: number;
    source: AudioBufferSourceNodeLike;
    gain: GainNodeLike;
    individualGain: number;
  } | null = null;
  private awakeningFallbackEl: HTMLAudioElement | null = null;
  private awakeningCancelTimer: number | null = null;
  private awakeningState: AwakeningPlaybackState = "idle";
  private awakeningSessionId = 0;

  // Shared asset caches & cue playback state for Chapter 2/3 cues
  private readonly sfxAssetCaches: Record<SfxAssetKey, SfxAssetCache>;
  private readonly sfxStates: Record<CinematicSfxId, SfxCueState>;
  private playedSfxKeys = new Set<string>();
  private lastSfxTriggeredAtMs: Partial<Record<CinematicSfxId, number>> = {};

  // Fallback HTMLAudio pool ONLY when Web Audio AudioContext API is completely unavailable
  private fallbackPool: HTMLAudioElement[] | null = null;
  private fallbackCursor = 0;
  private useFallback = false;

  private enabled: boolean;
  private unlocked = false;
  private lastPlayedAtMs = 0;
  private lastRate = 1.0;
  private disposed = false;

  constructor(options: TypingAudioOptions = {}) {
    this.src = options.src ?? DEFAULT_SRC;
    this.awakeningSrc = options.awakeningSrc ?? DEFAULT_AWAKENING_SRC;
    this.baseVolume = options.baseVolume ?? DEFAULT_BASE_VOLUME;
    this.awakeningVolume = options.awakeningVolume ?? DEFAULT_AWAKENING_VOLUME;
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.maxTransientSec = options.maxTransientSec ?? DEFAULT_MAX_TRANSIENT_SEC;
    this.diagnosticsEnabled =
      options.diagnosticsEnabled ?? DEFAULT_DIAGNOSTICS_ENABLED;
    this.onDiagnostic = options.onDiagnostic;
    this.contextFactory =
      options.audioContextFactory ?? getDefaultAudioContextFactory();
    this.fetchFn =
      options.fetchImpl ??
      (typeof window !== "undefined" && typeof window.fetch === "function"
        ? (input: string) => window.fetch(input)
        : null);
    this.enabled = options.initialEnabled ?? readStoredSoundEnabled();

    const makeAssetCache = (key: SfxAssetKey, src: string): SfxAssetCache => ({
      key,
      src,
      rawFetchPromise: null,
      decodePromise: null,
      decodedBuffer: null,
    });

    this.sfxAssetCaches = {
      "cosmic-activation": makeAssetCache(
        "cosmic-activation",
        options.cosmicActivationSrc ?? DEFAULT_COSMIC_ACTIVATION_SRC
      ),
      "cosmic-ambience": makeAssetCache(
        "cosmic-ambience",
        options.cosmicAmbienceSrc ?? DEFAULT_COSMIC_AMBIENCE_SRC
      ),
      "cosmic-impact": makeAssetCache(
        "cosmic-impact",
        options.cosmicImpactSrc ?? DEFAULT_COSMIC_IMPACT_SRC
      ),
      "shimmer-reveal": makeAssetCache(
        "shimmer-reveal",
        options.bouquetRevealSrc ?? DEFAULT_BOUQUET_REVEAL_SRC
      ),
      "heart-launch": makeAssetCache(
        "heart-launch",
        options.heartLaunchSrc ?? DEFAULT_HEART_LAUNCH_SRC
      ),
      "heart-burst": makeAssetCache(
        "heart-burst",
        options.heartBurstSrc ?? DEFAULT_HEART_BURST_SRC
      ),
    };

    const makeCueState = (
      id: CinematicSfxId,
      preset: SfxCuePreset
    ): SfxCueState => ({
      id,
      preset,
      pendingRequest: null,
      activeVoice: null,
      fallbackEl: null,
      fallbackFadeTimer: null,
      fallbackEndTimer: null,
    });

    this.sfxStates = {
      "cosmic-activation": makeCueState("cosmic-activation", {
        assetKey: "cosmic-activation",
        assetName: "cosmic-activation.mp3",
        defaultVolume: 0.23,
        fadeInSec: 0.008,
        fadeOutSec: 0.14,
        maxPendingAgeMs: 1800,
        trimLeadingSilenceSec: 0.14,
      }),
      "cosmic-ambience": makeCueState("cosmic-ambience", {
        assetKey: "cosmic-ambience",
        assetName: "cosmic-ambience.mp3",
        defaultVolume: 0.14,
        fadeInSec: 1.2,
        fadeOutSec: 1.15,
        loop: false,
        maxPendingAgeMs: 2500,
        trimLeadingSilenceSec: 0,
      }),
      "cosmic-impact": makeCueState("cosmic-impact", {
        assetKey: "cosmic-impact",
        assetName: "cosmic-impact.mp3",
        defaultVolume: 0.24,
        fadeInSec: 0.006,
        fadeOutSec: 0.22,
        maxPendingAgeMs: 1200,
        trimLeadingSilenceSec: 0.02,
      }),
      "bouquet-reveal": makeCueState("bouquet-reveal", {
        assetKey: "shimmer-reveal",
        assetName: "bouquet-message-reveal.mp3",
        defaultVolume: 0.26,
        fadeInSec: 0.30,
        fadeOutSec: 0.68,
        loop: true,
        loopStartSec: SHIMMER_LOOP_START_SEC,
        loopEndSec: SHIMMER_LOOP_END_SEC,
        maxPendingAgeMs: 1200,
        trimLeadingSilenceSec: 0,
      }),
      // Reuses the exact same decoded buffer at ~58% gain (0.15 vs 0.26) for subtle letter atmosphere
      "letter-reveal": makeCueState("letter-reveal", {
        assetKey: "shimmer-reveal",
        assetName: "bouquet-message-reveal.mp3",
        defaultVolume: 0.15,
        fadeInSec: 0.35,
        fadeOutSec: 0.72,
        loop: true,
        loopStartSec: SHIMMER_LOOP_START_SEC,
        loopEndSec: SHIMMER_LOOP_END_SEC,
        maxPendingAgeMs: 1200,
        trimLeadingSilenceSec: 0,
      }),
      "heart-launch": makeCueState("heart-launch", {
        assetKey: "heart-launch",
        assetName: "heart-firework-launch.mp3",
        defaultVolume: 0.24,
        fadeInSec: 0.015,
        fadeOutSec: 0.16,
        maxPendingAgeMs: 450,
        trimLeadingSilenceSec: 0.025,
      }),
      "heart-burst": makeCueState("heart-burst", {
        assetKey: "heart-burst",
        assetName: "heart-firework-burst.mp3",
        defaultVolume: 0.23,
        fadeInSec: 0.008,
        fadeOutSec: 0.22,
        maxPendingAgeMs: 450,
        trimLeadingSilenceSec: 0.032,
      }),
    };

    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "engine",
      triggerSource: "page-load",
      isTrusted: false,
      outcome: "lifecycle",
      contextStateBefore: "uninitialized",
      contextStateAfter: "uninitialized",
      resumeCalled: false,
      bufferDecoded: false,
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: null,
      lifecycleEvent: "init",
      detail: { enabled: this.enabled },
    });
  }

  private emitDiag(
    partial: Omit<AudioDiagnosticEntry, "timestamp"> & { timestamp?: number }
  ): void {
    const entry: AudioDiagnosticEntry = {
      timestamp: partial.timestamp ?? Date.now(),
      ...partial,
    };
    this.onDiagnostic?.(entry);
    if (!this.diagnosticsEnabled) return;

    const prefix = entry.mockTouchStep
      ? `[AUDIO-DIAG] [AUTO MOCK TOUCH ${entry.mockTouchStep}]`
      : "[AUDIO-DIAG]";
    console.debug(prefix, entry);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isMuted(): boolean {
    return !this.enabled;
  }

  public isAudioUnlocked(): boolean {
    return this.useFallback
      ? this.unlocked
      : this.unlocked && this.audioCtx?.state === "running";
  }

  public getContextState(): string {
    return this.audioCtx?.state ?? (this.useFallback ? "fallback" : "uninitialized");
  }

  public getAwakeningState(): AwakeningPlaybackState {
    return this.awakeningState;
  }

  public getMasterGainValue(): number | null {
    return this.masterGain ? this.masterGain.gain.value : null;
  }

  public getDiagnosticSnapshot(): Record<string, unknown> {
    return {
      contextIdentity: this.contextIdentity,
      contextState: this.getContextState(),
      currentTime: this.audioCtx?.currentTime ?? 0,
      unlocked: this.unlocked,
      isAudioUnlocked: this.isAudioUnlocked(),
      soundEnabled: this.enabled,
      isMuted: !this.enabled,
      masterGainValue: this.getMasterGainValue(),
      lastResumeEventType: this.lastResumeEventType,
      assetFetchStatus: this.rawTypingFetchStatus,
      assetDecoded: Boolean(this.decodedBuffer),
    };
  }

  public logLifecycleCheckpoint(checkpoint: string): void {
    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "lifecycle",
      triggerSource: "lifecycle",
      isTrusted: false,
      outcome: "lifecycle",
      contextStateBefore: this.getContextState(),
      contextStateAfter: this.getContextState(),
      resumeCalled: false,
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      lifecycleEvent: checkpoint,
      detail: this.getDiagnosticSnapshot(),
    });
  }

  /** Preloads both SFX assets cleanly; clears failed fetch promises so later retries succeed. */
  public preload(): void {
    if (this.disposed) return;

    if (this.fetchFn) {
      if (!this.rawFetchPromise) {
        this.rawTypingFetchStatus = "pending";
        const fetchTask = this.fetchFn(this.src)
          .then((res) => {
            if (!res.ok) {
              this.rawTypingFetchStatus = "error";
              if (this.rawFetchPromise === fetchTask) {
                this.rawFetchPromise = null;
              }
              return null;
            }
            this.rawTypingFetchStatus = "ok";
            return res.arrayBuffer();
          })
          .catch(() => {
            this.rawTypingFetchStatus = "error";
            if (this.rawFetchPromise === fetchTask) {
              this.rawFetchPromise = null;
            }
            return null;
          });
        this.rawFetchPromise = fetchTask;
      }

      if (!this.rawAwakeningFetchPromise) {
        const awakeTask = this.fetchFn(this.awakeningSrc)
          .then((res) => {
            if (!res.ok) {
              if (this.rawAwakeningFetchPromise === awakeTask) {
                this.rawAwakeningFetchPromise = null;
              }
              return null;
            }
            return res.arrayBuffer();
          })
          .catch(() => {
            if (this.rawAwakeningFetchPromise === awakeTask) {
              this.rawAwakeningFetchPromise = null;
            }
            return null;
          });
        this.rawAwakeningFetchPromise = awakeTask;
      }
    }

    if (this.enabled && !this.audioCtx && this.contextFactory) {
      try {
        if (this.ensureAudioContextInitialized()) {
          const ctx = this.audioCtx as AudioContextLike | null;
          if (ctx && ctx.state === "running") {
            this.unlocked = true;
          }
          if (!this.decodedBuffer && !this.decodePromise) {
            this.decodePromise = this.loadAndDecodeTypingBuffer();
          }
          if (!this.awakeningBuffer && !this.decodeAwakeningPromise) {
            this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
          }
        }
      } catch {
        // Ignore browser autoplay restrictions prior to gesture
      }
    }
  }

  private handleContextStateChange = (): void => {
    if (this.disposed || !this.audioCtx) return;
    const state = this.audioCtx.state;
    const prevUnlocked = this.unlocked;
    this.unlocked = state === "running";

    // When suspended or interrupted (lock-screen/tab switch), allow fresh priming on next tap
    if (state === "suspended" || state === "interrupted") {
      this.silentPrimeDone = false;
    }

    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "context",
      triggerSource: "lifecycle",
      isTrusted: false,
      outcome: "lifecycle",
      contextStateBefore: prevUnlocked ? "running" : "non-running",
      contextStateAfter: state,
      resumeCalled: false,
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      lifecycleEvent: `statechange:${state}`,
    });

    if (state === "running" && this.enabled) {
      this.syncMasterGain(1);
      this.flushPendingRequests("statechange");
    }
  };

  /** Syncs context unlock status when returning from a background tab without faking autoplay. */
  public handleVisibilityChange(hidden: boolean): void {
    if (this.disposed) return;

    const ctxState = this.getContextState();
    if (hidden) {
      this.stopActiveVoices();
      this.stopAllSfx();
      this.emitDiag({
        requestId: this.nextRequestId++,
        assetName: "lifecycle",
        triggerSource: "lifecycle",
        isTrusted: false,
        outcome: "lifecycle",
        contextStateBefore: ctxState,
        contextStateAfter: ctxState,
        resumeCalled: false,
        bufferDecoded: Boolean(this.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        lifecycleEvent: "visibilitychange:hidden",
      });
      return;
    }

    if (this.audioCtx) {
      this.unlocked = this.audioCtx.state === "running";
      if (!this.unlocked) {
        this.silentPrimeDone = false;
      }
    }
    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "lifecycle",
      triggerSource: "lifecycle",
      isTrusted: false,
      outcome: "lifecycle",
      contextStateBefore: ctxState,
      contextStateAfter: this.getContextState(),
      resumeCalled: false,
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      lifecycleEvent: "visibilitychange:visible",
    });
  }

  private ensureAudioContextInitialized(): boolean {
    if (this.useFallback) return false;
    if (!this.contextFactory) {
      this.initFallbackPool();
      this.useFallback = true;
      return false;
    }

    if (!this.audioCtx) {
      const created = this.contextFactory();
      if (!created) {
        this.initFallbackPool();
        this.useFallback = true;
        return false;
      }
      this.audioCtx = created;
      this.contextIdentity += 1;
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.enabled ? 1 : 0,
        this.audioCtx.currentTime
      );
      this.masterGain.connect(this.audioCtx.destination);
      this.audioCtx.addEventListener?.(
        "statechange",
        this.handleContextStateChange
      );
    }
    return true;
  }

  /**
   * Fires a genuinely silent 1-sample digital-zero PCM prime inside a gesture stack.
   * Uses gain=1.0 on a zeroed sample buffer so WebKit/Chromium do not elide the node graph
   * while producing literally 0.0 audio output.
   */
  private triggerSilentPrimeSync(
    ctx: AudioContextLike,
    isTrusted: boolean
  ): void {
    if ((this.silentPrimeDone && ctx.state === "running") || !this.masterGain) {
      return;
    }
    if (!isTrusted && ctx.state !== "running") {
      // Do not consume silentPrimeDone during an untrusted diagnostic dispatch
      return;
    }

    try {
      const primeBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      primeBuffer.getChannelData(0)[0] = 0;
      const src = ctx.createBufferSource();
      src.buffer = primeBuffer;
      const unityPass = ctx.createGain();
      unityPass.gain.setValueAtTime(1, ctx.currentTime);
      src.connect(unityPass);
      unityPass.connect(this.masterGain);
      src.onended = () => {
        try {
          src.disconnect();
          unityPass.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      src.start(0);
      if (isTrusted && ctx.state === "running") {
        this.silentPrimeDone = true;
      }
    } catch {
      // Non-fatal if browser blocks node start while suspended
    }
  }

  /**
   * Synchronously attempts AudioContext resume + silent prime within a gesture handler.
   * Trusted real-user gestures (`isTrusted === true`) are never blocked by an earlier
   * untrusted mock `resume()` promise.
   */
  public unlockSyncFromGesture(
    meta: Partial<GestureDiagnosticsContext> = {}
  ): Promise<boolean> {
    const requestId = meta.eventId ?? this.nextRequestId++;
    const isTrusted = meta.isTrusted ?? false;
    const triggerSource: TriggerSource =
      meta.triggerSource ??
      (meta.mockTouchStep
        ? "mock-touch"
        : meta.pointerType === "touch"
          ? "touch"
          : meta.pointerType === "keyboard"
            ? "keyboard"
            : "pointer");

    if (this.disposed || !this.enabled) {
      this.emitDiag({
        requestId,
        assetName: "unlock",
        triggerSource,
        isTrusted,
        outcome: "rejected",
        contextStateBefore: this.getContextState(),
        contextStateAfter: this.getContextState(),
        resumeCalled: false,
        resumeOutcome: "none",
        bufferDecoded: Boolean(this.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        mockTouchStep: meta.mockTouchStep,
        detail: { reason: "disabled-or-disposed" },
      });
      return Promise.resolve(false);
    }

    this.preload();

    const hasWebAudio = this.ensureAudioContextInitialized();
    if (!hasWebAudio || !this.audioCtx) {
      this.unlocked = isTrusted;
      if (this.unlocked) {
        this.flushPendingRequests("fallback-unlock");
      }
      this.emitDiag({
        requestId,
        assetName: "unlock",
        triggerSource,
        isTrusted,
        outcome: this.unlocked ? "accepted" : "rejected",
        contextStateBefore: "fallback",
        contextStateAfter: "fallback",
        resumeCalled: false,
        resumeOutcome: "none",
        bufferDecoded: false,
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: null,
        mockTouchStep: meta.mockTouchStep,
      });
      return Promise.resolve(this.unlocked);
    }

    const ctx = this.audioCtx;
    const stateBefore = ctx.state;

    // Ensure decode retries if a prior preload decode failed cleanly
    if (!this.decodedBuffer && !this.decodePromise) {
      this.decodePromise = this.loadAndDecodeTypingBuffer();
    }
    if (!this.awakeningBuffer && !this.decodeAwakeningPromise) {
      this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
    }

    // Re-trigger decode if any pending cinematic SFX arrived while context existed without buffer
    for (let i = 0; i < ALL_SFX_CUE_IDS.length; i++) {
      const cue = this.sfxStates[ALL_SFX_CUE_IDS[i]];
      const cache = this.sfxAssetCaches[cue.preset.assetKey];
      if (cue.pendingRequest && !cache.decodedBuffer && !cache.decodePromise) {
        cache.decodePromise = this.loadAndDecodeSfxAsset(cache);
      }
    }

    // Clear stalled resume OR supersede an earlier untrusted mock resume when a real trusted gesture arrives.
    // Crucially: on mobile browsers where pointerdown does not unlock user activation, allow a follow-up
    // release/activation phase (pointerup / touchend / click / keydown) from the SAME tap to retry resume()
    // synchronously without waiting 700ms.
    const eventType = meta.eventType ?? "";
    const isReleaseActivation =
      eventType === "pointerup" ||
      eventType === "touchend" ||
      eventType === "click" ||
      eventType === "keydown";
    const isStaleResume =
      this.resumePromise !== null &&
      performance.now() - this.resumeStartedAtMs > RESUME_STUCK_TIMEOUT_MS;
    const supersededByTrusted =
      this.resumePromise !== null && isTrusted && !this.resumeFromTrusted;
    const followUpPhaseRetry =
      this.resumePromise !== null &&
      isTrusted &&
      isReleaseActivation &&
      this.lastResumeEventType !== eventType;

    if (isStaleResume || supersededByTrusted || followUpPhaseRetry) {
      this.resumePromise = null;
    }

    this.triggerSilentPrimeSync(ctx, isTrusted);

    if (ctx.state === "running") {
      this.unlocked = true;
      this.syncMasterGain(1);
      this.flushPendingRequests("already-running");
      this.emitDiag({
        requestId,
        assetName: "unlock",
        triggerSource,
        isTrusted,
        outcome: "accepted",
        contextStateBefore: stateBefore,
        contextStateAfter: ctx.state,
        resumeCalled: false,
        resumeOutcome: "none",
        bufferDecoded: Boolean(this.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        mockTouchStep: meta.mockTouchStep,
        detail: {
          interactionReceived: true,
          eventType,
          pointerType: meta.pointerType,
          isPrimary: meta.isPrimary ?? true,
          contextIdentity: this.contextIdentity,
          resumeCalledSynchronously: false,
          resumePromiseResolved: true,
          soundEnabled: this.enabled,
          isMuted: !this.enabled,
          masterGainValue: this.getMasterGainValue(),
          currentTime: ctx.currentTime,
          coordinates:
            meta.clientX !== undefined && meta.clientY !== undefined
              ? { x: meta.clientX, y: meta.clientY }
              : undefined,
          targetElement: meta.targetElement,
        },
      });
      return Promise.resolve(true);
    }

    let resumeCalledNow = false;
    if (!this.resumePromise) {
      this.resumeStartedAtMs = performance.now();
      this.resumeFromTrusted = isTrusted;
      this.lastResumeEventType = eventType;
      resumeCalledNow = true;
      try {
        const currentAttempt = ctx
          .resume()
          .then(() => {
            if (this.resumePromise === currentAttempt) {
              this.resumePromise = null;
            }
            if (this.disposed) return;

            // Reflect actual browser AudioContext state (never assume running)
            const runningNow = ctx.state === "running";
            this.unlocked = runningNow;

            if (runningNow && this.enabled) {
              this.syncMasterGain(1);
              if (isTrusted) {
                this.silentPrimeDone = true;
              }
              this.flushPendingRequests("resume-resolved");
            }

            this.emitDiag({
              requestId,
              assetName: "unlock",
              triggerSource,
              isTrusted,
              outcome: runningNow ? "accepted" : "rejected",
              contextStateBefore: stateBefore,
              contextStateAfter: ctx.state,
              resumeCalled: true,
              resumeOutcome: "resolved",
              bufferDecoded: Boolean(this.decodedBuffer),
              freshSourceCreated: false,
              sourceStarted: false,
              individualGain: null,
              masterGain: this.getMasterGainValue(),
              mockTouchStep: meta.mockTouchStep,
              detail: {
                interactionReceived: true,
                eventType,
                pointerType: meta.pointerType,
                isPrimary: meta.isPrimary ?? true,
                contextIdentity: this.contextIdentity,
                resumeCalledSynchronously: true,
                resumePromiseResolved: true,
                soundEnabled: this.enabled,
                isMuted: !this.enabled,
                masterGainValue: this.getMasterGainValue(),
                currentTime: ctx.currentTime,
              },
            });
          })
          .catch(() => {
            if (this.resumePromise === currentAttempt) {
              this.resumePromise = null;
            }
            this.unlocked = ctx.state === "running";
            this.emitDiag({
              requestId,
              assetName: "unlock",
              triggerSource,
              isTrusted,
              outcome: "rejected",
              contextStateBefore: stateBefore,
              contextStateAfter: ctx.state,
              resumeCalled: true,
              resumeOutcome: "rejected",
              bufferDecoded: Boolean(this.decodedBuffer),
              freshSourceCreated: false,
              sourceStarted: false,
              individualGain: null,
              masterGain: this.getMasterGainValue(),
              mockTouchStep: meta.mockTouchStep,
              detail: {
                interactionReceived: true,
                eventType,
                pointerType: meta.pointerType,
                contextIdentity: this.contextIdentity,
                resumeCalledSynchronously: true,
                resumePromiseResolved: false,
                soundEnabled: this.enabled,
                isMuted: !this.enabled,
                masterGainValue: this.getMasterGainValue(),
              },
            });
          });
        this.resumePromise = currentAttempt;
      } catch {
        this.resumePromise = null;
        this.unlocked = false;
      }
    }

    this.emitDiag({
      requestId,
      assetName: "unlock",
      triggerSource,
      isTrusted,
      outcome: resumeCalledNow ? "queued" : "accepted",
      contextStateBefore: stateBefore,
      contextStateAfter: ctx.state,
      resumeCalled: resumeCalledNow,
      resumeOutcome: "pending",
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      mockTouchStep: meta.mockTouchStep,
      detail: {
        interactionReceived: true,
        eventType,
        pointerType: meta.pointerType,
        isPrimary: meta.isPrimary ?? true,
        contextIdentity: this.contextIdentity,
        resumeCalledSynchronously: resumeCalledNow,
        soundEnabled: this.enabled,
        isMuted: !this.enabled,
        masterGainValue: this.getMasterGainValue(),
        currentTime: ctx.currentTime,
      },
    });

    if (this.resumePromise) {
      return this.resumePromise.then(() => this.isAudioUnlocked());
    }
    return Promise.resolve(this.isAudioUnlocked());
  }

  private syncMasterGain(target: number): void {
    if (!this.audioCtx || !this.masterGain) return;
    try {
      const now = this.audioCtx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(target, now);
    } catch {
      // Ignore gain scheduling error
    }
  }

  private flushPendingRequests(reason: string): void {
    if (this.disposed || !this.enabled) return;
    const ctx = this.audioCtx;
    if (!this.useFallback && (!ctx || ctx.state !== "running")) {
      return;
    }

    this.syncMasterGain(1);

    // 1. Flush preserved awakening hold once (never double-start if voice already created)
    if (this.pendingAwakeningRequest) {
      const req = this.pendingAwakeningRequest;
      this.pendingAwakeningRequest = null;

      if (
        !this.awakeningVoice &&
        this.awakeningState !== "idle" &&
        this.awakeningSessionId === req.sessionId
      ) {
        if (this.awakeningBuffer) {
          const elapsedSec = Math.max(
            0,
            (performance.now() - req.startedAtMs) / 1000
          );
          if (elapsedSec < this.awakeningBuffer.duration - 0.05) {
            this.startAwakeningBufferSource(
              this.awakeningBuffer,
              elapsedSec,
              req.sessionId,
              req.requestId,
              reason
            );
          } else {
            this.awakeningState = "idle";
          }
        } else {
          this.waitForAwakeningDecodeAndPlay(
            req.startedAtMs,
            req.sessionId,
            req.requestId
          );
        }
      }
    }

    // 2. Flush only at most one fresh pending typing sound (discard stale chars >220ms)
    if (this.pendingTypingRequest) {
      const req = this.pendingTypingRequest;
      this.pendingTypingRequest = null;
      const ageMs = performance.now() - req.requestedAtMs;
      if (ageMs <= MAX_PENDING_TYPING_AGE_MS && this.decodedBuffer) {
        this.startTypingKeySource(
          this.decodedBuffer,
          req.requestId,
          req.triggerSource,
          reason
        );
      }
    }

    // 3. Flush fresh pending cinematic SFX cues if context unlocked cleanly in time
    for (let i = 0; i < ALL_SFX_CUE_IDS.length; i++) {
      const cue = this.sfxStates[ALL_SFX_CUE_IDS[i]];
      if (!cue.pendingRequest) continue;
      const req = cue.pendingRequest;
      const ageMs = performance.now() - req.requestedAtMs;
      if (ageMs > cue.preset.maxPendingAgeMs) {
        cue.pendingRequest = null;
        continue;
      }
      const cache = this.sfxAssetCaches[cue.preset.assetKey];
      if (cache.decodedBuffer) {
        cue.pendingRequest = null;
        this.startSfxBufferSource(
          cue,
          cache.decodedBuffer,
          req.requestId,
          req.triggerSource,
          req.options,
          reason
        );
      }
    }
  }

  /**
   * Toggles global audio preference synchronously inside a user gesture.
   * Muting stops all active voices immediately and zeros masterGain.
   */
  public setEnabledFromGesture(
    shouldEnable: boolean,
    meta: Partial<GestureDiagnosticsContext> = {}
  ): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);

    this.enabled = shouldEnable;

    if (!shouldEnable) {
      this.pendingTypingRequest = null;
      this.pendingAwakeningRequest = null;
      this.stopActiveVoices();
      this.stopAwakeningImmediate();
      this.stopAllSfx();
      this.syncMasterGain(0);
      this.emitDiag({
        requestId: meta.eventId ?? this.nextRequestId++,
        assetName: "toggle",
        triggerSource: "toggle",
        isTrusted: meta.isTrusted ?? true,
        outcome: "lifecycle",
        contextStateBefore: this.getContextState(),
        contextStateAfter: this.getContextState(),
        resumeCalled: false,
        bufferDecoded: Boolean(this.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        lifecycleEvent: "mute:on",
      });
      return Promise.resolve(false);
    }

    this.syncMasterGain(1);
    return this.unlockSyncFromGesture({
      ...meta,
      triggerSource: meta.triggerSource ?? "toggle",
    });
  }

  private async loadAndDecodeTypingBuffer(): Promise<AudioBufferLike | null> {
    const task = (async (): Promise<AudioBufferLike | null> => {
      try {
        this.preload();
        const raw = await this.rawFetchPromise;
        if (!raw || !this.audioCtx || this.disposed) {
          return null;
        }
        const decoded = await this.audioCtx.decodeAudioData(raw.slice(0));
        if (this.disposed) return null;
        this.decodedBuffer = decoded;
        this.transientOffsetSec = detectTransientOffsetSec(decoded);
        this.flushPendingRequests("typing-decoded");
        return decoded;
      } catch {
        return null;
      }
    })();

    const result = await task;
    // Never poison decode cache if fetch or decode failed transiently
    if (!result && this.decodePromise) {
      this.decodePromise = null;
    }
    return result;
  }

  private async loadAndDecodeAwakeningBuffer(): Promise<AudioBufferLike | null> {
    const task = (async (): Promise<AudioBufferLike | null> => {
      try {
        this.preload();
        const raw = await this.rawAwakeningFetchPromise;
        if (!raw || !this.audioCtx || this.disposed) {
          return null;
        }
        const decoded = await this.audioCtx.decodeAudioData(raw.slice(0));
        if (this.disposed) return null;
        this.awakeningBuffer = decoded;
        this.flushPendingRequests("awakening-decoded");
        return decoded;
      } catch {
        return null;
      }
    })();

    const result = await task;
    if (!result && this.decodeAwakeningPromise) {
      this.decodeAwakeningPromise = null;
    }
    return result;
  }

  private initFallbackPool(): void {
    if (this.fallbackPool || typeof Audio === "undefined") return;
    try {
      this.fallbackPool = Array.from({ length: MAX_CONCURRENT_VOICES }, () => {
        const el = new Audio(this.src);
        el.preload = "auto";
        el.volume = this.baseVolume;
        return el;
      });
    } catch {
      this.fallbackPool = null;
    }
  }

  private pickVariedRate(): number {
    let rate = 0.96 + Math.random() * 0.08;
    if (Math.abs(rate - this.lastRate) < 0.015) {
      rate =
        rate >= 1
          ? 0.965 + Math.random() * 0.02
          : 1.015 + Math.random() * 0.025;
    }
    this.lastRate = rate;
    return rate;
  }

  /**
   * Plays a fresh single-use key sound when a character becomes visible,
   * preserving at most one fresh request if context or decode is momentarily pending.
   */
  public playKeyPress(meta: Partial<GestureDiagnosticsContext> = {}): void {
    if (this.disposed || !this.enabled) return;

    const nowMs = performance.now();
    if (nowMs - this.lastPlayedAtMs < this.minIntervalMs) {
      return;
    }
    this.lastPlayedAtMs = nowMs;
    const requestId = meta.eventId ?? this.nextRequestId++;
    const triggerSource = meta.triggerSource ?? "typewriter";

    if (this.useFallback) {
      if (!this.unlocked) return;
      this.playFallbackVoice();
      return;
    }

    const ctx = this.audioCtx;
    const buffer = this.decodedBuffer;

    if (ctx && !buffer && !this.decodePromise) {
      this.decodePromise = this.loadAndDecodeTypingBuffer();
    }

    if (!ctx || ctx.state !== "running" || !buffer) {
      this.pendingTypingRequest = {
        requestedAtMs: nowMs,
        requestId,
        triggerSource,
      };
      this.emitDiag({
        requestId,
        assetName: "typing-key.mp3",
        triggerSource,
        isTrusted: false,
        outcome: "queued",
        contextStateBefore: ctx?.state ?? "uninitialized",
        contextStateAfter: ctx?.state ?? "uninitialized",
        resumeCalled: false,
        bufferDecoded: Boolean(buffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        detail: {
          typingPlaybackRequested: true,
          assetFetchStatus: this.rawTypingFetchStatus,
          assetDecoded: Boolean(buffer),
          contextIdentity: this.contextIdentity,
          contextStateAtPlayback: ctx?.state ?? "uninitialized",
          sourceCreated: false,
          sourceStartCalled: false,
          sourceConnected: false,
          sourceEnded: false,
        },
      });
      return;
    }

    this.startTypingKeySource(buffer, requestId, triggerSource, "immediate");
  }

  private startTypingKeySource(
    buffer: AudioBufferLike,
    requestId: number,
    triggerSource: TriggerSource,
    detailReason: string
  ): void {
    const ctx = this.audioCtx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== "running" || !this.enabled) return;

    this.syncMasterGain(1);

    try {
      while (this.activeVoices.length >= MAX_CONCURRENT_VOICES) {
        const oldest = this.activeVoices.shift();
        if (oldest) {
          this.stopVoiceCleanly(oldest.source, oldest.gain, ctx.currentTime);
        }
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this.pickVariedRate();

      const voiceGain = ctx.createGain();
      const now = ctx.currentTime;
      const volumeJitter = 0.88 + Math.random() * 0.24;
      const peakGain = this.baseVolume * volumeJitter;

      const availableSec = Math.max(
        0.02,
        buffer.duration - this.transientOffsetSec
      );
      const playSec = Math.min(availableSec, this.maxTransientSec);
      const fadeOutStart = Math.max(0.008, playSec - 0.018);

      voiceGain.gain.setValueAtTime(0.001, now);
      voiceGain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
      voiceGain.gain.setValueAtTime(peakGain, now + fadeOutStart);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + playSec);

      source.connect(voiceGain);
      voiceGain.connect(master);

      const entry = {
        requestId,
        source,
        gain: voiceGain,
        individualGain: peakGain,
      };
      this.activeVoices.push(entry);

      source.onended = () => {
        const idx = this.activeVoices.indexOf(entry);
        if (idx !== -1) {
          this.activeVoices.splice(idx, 1);
        }
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // Ignore cleanup errors on already-disconnected nodes
        }
        this.emitDiag({
          requestId,
          assetName: "typing-key.mp3",
          triggerSource,
          isTrusted: false,
          outcome: "completed",
          contextStateBefore: ctx.state,
          contextStateAfter: ctx.state,
          resumeCalled: false,
          bufferDecoded: true,
          freshSourceCreated: false,
          sourceStarted: true,
          individualGain: peakGain,
          masterGain: this.getMasterGainValue(),
          sourceLifecycle: "ended",
          detail: {
            sourceEnded: true,
            contextIdentity: this.contextIdentity,
            contextStateAtPlayback: ctx.state,
          },
        });
      };

      source.start(now, this.transientOffsetSec, playSec + 0.01);

      this.emitDiag({
        requestId,
        assetName: "typing-key.mp3",
        triggerSource,
        isTrusted: false,
        outcome: "accepted",
        contextStateBefore: ctx.state,
        contextStateAfter: ctx.state,
        resumeCalled: false,
        bufferDecoded: true,
        freshSourceCreated: true,
        sourceStarted: true,
        individualGain: peakGain,
        masterGain: this.getMasterGainValue(),
        sourceLifecycle: "started",
        detail: {
          reason: detailReason,
          typingPlaybackRequested: true,
          assetFetchStatus: this.rawTypingFetchStatus,
          assetDecoded: true,
          contextIdentity: this.contextIdentity,
          contextStateAtPlayback: ctx.state,
          sourceCreated: true,
          sourceStartCalled: true,
          sourceConnected: true,
          sourceEnded: false,
          currentTime: ctx.currentTime,
        },
      });
    } catch {
      // Never allow audio failures to interrupt storytelling
    }
  }

  /**
   * Starts the continuous 5-second combined energy-transfer & bouquet chime recording
   * on a genuine hold/keyboard gesture. Preserves playback smoothly if context resumes asynchronously.
   */
  public beginAwakeningHoldFromGesture(
    meta: Partial<GestureDiagnosticsContext> = {}
  ): void {
    const requestId = meta.eventId ?? this.nextRequestId++;
    const isTrusted = meta.isTrusted ?? true;
    const triggerSource: TriggerSource =
      meta.triggerSource ??
      (meta.pointerType === "touch"
        ? "touch"
        : meta.pointerType === "keyboard"
          ? "keyboard"
          : "pointer");

    if (this.disposed || !this.enabled) {
      return;
    }

    if (this.awakeningState !== "idle") {
      this.emitDiag({
        requestId,
        assetName: "energy-transfer.mp3",
        triggerSource,
        isTrusted,
        outcome: "rejected",
        contextStateBefore: this.getContextState(),
        contextStateAfter: this.getContextState(),
        resumeCalled: false,
        bufferDecoded: Boolean(this.awakeningBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        detail: { reason: "awakening-already-active" },
      });
      return;
    }

    this.awakeningState = "holding";
    this.awakeningSessionId += 1;
    const sessionId = this.awakeningSessionId;
    const startedAtMs = performance.now();

    if (this.awakeningCancelTimer !== null) {
      window.clearTimeout(this.awakeningCancelTimer);
      this.awakeningCancelTimer = null;
    }

    void this.unlockSyncFromGesture({
      eventId: requestId,
      eventType: meta.eventType ?? "awakening-pointerdown",
      pointerType: meta.pointerType ?? "unknown",
      triggerSource,
      isTrusted,
    });

    if (this.useFallback) {
      this.playAwakeningFallback();
      return;
    }

    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== "running") {
      this.pendingAwakeningRequest = {
        sessionId,
        startedAtMs,
        requestId,
        isTrusted,
      };
      this.emitDiag({
        requestId,
        assetName: "energy-transfer.mp3",
        triggerSource,
        isTrusted,
        outcome: "queued",
        contextStateBefore: ctx?.state ?? "uninitialized",
        contextStateAfter: ctx?.state ?? "uninitialized",
        resumeCalled: true,
        bufferDecoded: Boolean(this.awakeningBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
      });
      return;
    }

    if (this.awakeningBuffer) {
      this.startAwakeningBufferSource(
        this.awakeningBuffer,
        0,
        sessionId,
        requestId,
        "immediate"
      );
      return;
    }

    this.waitForAwakeningDecodeAndPlay(startedAtMs, sessionId, requestId);
  }

  private waitForAwakeningDecodeAndPlay(
    startedAtMs: number,
    sessionId: number,
    requestId: number
  ): void {
    if (!this.decodeAwakeningPromise) {
      this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
    }

    void this.decodeAwakeningPromise.then((buffer) => {
      if (
        this.disposed ||
        !this.enabled ||
        this.awakeningVoice ||
        this.awakeningSessionId !== sessionId ||
        this.awakeningState === "idle"
      ) {
        return;
      }

      if (!buffer) {
        this.playAwakeningFallback();
        return;
      }

      const ctx = this.audioCtx;
      if (!ctx || ctx.state !== "running") {
        this.pendingAwakeningRequest = {
          sessionId,
          startedAtMs,
          requestId,
          isTrusted: true,
        };
        return;
      }

      const elapsedSec = Math.max(0, (performance.now() - startedAtMs) / 1000);
      if (elapsedSec >= buffer.duration - 0.05) {
        this.awakeningState = "idle";
        return;
      }

      this.startAwakeningBufferSource(
        buffer,
        elapsedSec,
        sessionId,
        requestId,
        "post-decode"
      );
    });
  }

  private startAwakeningBufferSource(
    buffer: AudioBufferLike,
    offsetSec: number,
    sessionId: number,
    requestId: number,
    detailReason: string
  ): void {
    const ctx = this.audioCtx;
    const master = this.masterGain;
    if (
      !ctx ||
      !master ||
      ctx.state !== "running" ||
      this.disposed ||
      !this.enabled
    ) {
      return;
    }

    this.syncMasterGain(1);
    this.stopAwakeningNodesOnly();

    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = false;
      source.playbackRate.value = 1.0;

      const voiceGain = ctx.createGain();
      const now = ctx.currentTime;
      voiceGain.gain.setValueAtTime(0.001, now);
      voiceGain.gain.linearRampToValueAtTime(this.awakeningVolume, now + 0.025);

      source.connect(voiceGain);
      voiceGain.connect(master);

      this.awakeningVoice = {
        requestId,
        source,
        gain: voiceGain,
        individualGain: this.awakeningVolume,
      };

      source.onended = () => {
        if (this.awakeningSessionId === sessionId) {
          this.awakeningState = "idle";
        }
        if (this.awakeningVoice?.source === source) {
          this.awakeningVoice = null;
        }
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // Ignore cleanup errors
        }
        this.emitDiag({
          requestId,
          assetName: "energy-transfer.mp3",
          triggerSource: "touch",
          isTrusted: true,
          outcome: "completed",
          contextStateBefore: ctx.state,
          contextStateAfter: ctx.state,
          resumeCalled: false,
          bufferDecoded: true,
          freshSourceCreated: false,
          sourceStarted: true,
          individualGain: this.awakeningVolume,
          masterGain: this.getMasterGainValue(),
          sourceLifecycle: "ended",
        });
      };

      source.start(now, Math.max(0, offsetSec));

      this.emitDiag({
        requestId,
        assetName: "energy-transfer.mp3",
        triggerSource: "touch",
        isTrusted: true,
        outcome: "accepted",
        contextStateBefore: ctx.state,
        contextStateAfter: ctx.state,
        resumeCalled: false,
        bufferDecoded: true,
        freshSourceCreated: true,
        sourceStarted: true,
        individualGain: this.awakeningVolume,
        masterGain: this.getMasterGainValue(),
        sourceLifecycle: "started",
        detail: { reason: detailReason, offsetSec: Number(offsetSec.toFixed(3)) },
      });
    } catch {
      this.playAwakeningFallback();
    }
  }

  private playAwakeningFallback(): void {
    if (typeof Audio === "undefined" || !this.enabled) return;
    try {
      if (!this.awakeningFallbackEl) {
        this.awakeningFallbackEl = new Audio(this.awakeningSrc);
        this.awakeningFallbackEl.preload = "auto";
        this.awakeningFallbackEl.loop = false;
      }
      const el = this.awakeningFallbackEl;
      el.pause();
      el.currentTime = 0;
      el.playbackRate = 1.0;
      el.volume = this.awakeningVolume;
      el.onended = () => {
        this.awakeningState = "idle";
      };
      void el.play().catch(() => {
        this.awakeningState = "idle";
      });
    } catch {
      this.awakeningState = "idle";
    }
  }

  /** Commits awakening playback so finger lift after threshold does not cancel the 5s clip. */
  public commitAwakeningPlayback(): void {
    if (this.disposed) return;
    if (this.awakeningState === "holding") {
      this.awakeningState = "committed";
    }
  }

  /** Smoothly fades out & stops awakening audio if pointer is released early before threshold. */
  public cancelAwakeningHold(): void {
    if (this.disposed || this.awakeningState !== "holding") {
      return;
    }

    const cancelledReqId = this.awakeningVoice?.requestId ?? this.nextRequestId++;
    this.awakeningState = "idle";
    this.awakeningSessionId += 1;
    this.pendingAwakeningRequest = null;

    if (this.awakeningVoice && this.audioCtx) {
      const { source, gain } = this.awakeningVoice;
      this.awakeningVoice = null;
      const now = this.audioCtx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(0.0001, now + EARLY_CANCEL_FADE_SEC);
        source.stop(now + EARLY_CANCEL_FADE_SEC + 0.02);
      } catch {
        // Ignore already-stopped source
      }
      this.emitDiag({
        requestId: cancelledReqId,
        assetName: "energy-transfer.mp3",
        triggerSource: "touch",
        isTrusted: true,
        outcome: "cancelled",
        contextStateBefore: this.audioCtx.state,
        contextStateAfter: this.audioCtx.state,
        resumeCalled: false,
        bufferDecoded: Boolean(this.awakeningBuffer),
        freshSourceCreated: false,
        sourceStarted: true,
        individualGain: 0.0001,
        masterGain: this.getMasterGainValue(),
        sourceLifecycle: "cancelled",
      });
      return;
    }

    if (this.awakeningFallbackEl) {
      const el = this.awakeningFallbackEl;
      if (this.awakeningCancelTimer !== null) {
        window.clearTimeout(this.awakeningCancelTimer);
      }
      const startVol = el.volume;
      const steps = 6;
      let step = 0;
      const stepFade = () => {
        step++;
        const frac = Math.max(0, 1 - step / steps);
        el.volume = startVol * frac;
        if (step < steps) {
          this.awakeningCancelTimer = window.setTimeout(
            stepFade,
            Math.round((EARLY_CANCEL_FADE_SEC * 1000) / steps)
          );
        } else {
          el.pause();
          el.currentTime = 0;
          el.volume = this.awakeningVolume;
          this.awakeningCancelTimer = null;
        }
      };
      stepFade();
    }
  }

  private stopAwakeningNodesOnly(): void {
    if (this.awakeningVoice && this.audioCtx) {
      const { source, gain } = this.awakeningVoice;
      this.awakeningVoice = null;
      this.stopVoiceCleanly(source, gain, this.audioCtx.currentTime);
    }
    if (this.awakeningCancelTimer !== null) {
      window.clearTimeout(this.awakeningCancelTimer);
      this.awakeningCancelTimer = null;
    }
    if (this.awakeningFallbackEl) {
      try {
        this.awakeningFallbackEl.pause();
        this.awakeningFallbackEl.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  }

  public stopAwakeningImmediate(): void {
    this.awakeningState = "idle";
    this.awakeningSessionId += 1;
    this.pendingAwakeningRequest = null;
    this.stopAwakeningNodesOnly();
  }

  private playFallbackVoice(): void {
    const pool = this.fallbackPool;
    if (!pool || pool.length === 0) return;
    try {
      const el = pool[this.fallbackCursor];
      this.fallbackCursor = (this.fallbackCursor + 1) % pool.length;
      el.pause();
      el.currentTime = 0;
      el.volume = this.baseVolume * (0.9 + Math.random() * 0.2);
      el.playbackRate = this.pickVariedRate();
      void el.play().catch(() => {});
    } catch {
      // Ignore autoplay or playback failure
    }
  }

  private stopVoiceCleanly(
    source: AudioBufferSourceNodeLike,
    gain: GainNodeLike,
    now: number
  ): void {
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.006);
      source.stop(now + 0.02);
    } catch {
      // Ignore already-stopped nodes
    }
  }

  /** Immediately silences active key clicks and clears stale queued keypresses. */
  public stopActiveVoices(): void {
    this.lastPlayedAtMs = 0;
    this.pendingTypingRequest = null;

    if (this.audioCtx) {
      const now = this.audioCtx.currentTime;
      for (let i = 0; i < this.activeVoices.length; i++) {
        const v = this.activeVoices[i];
        this.stopVoiceCleanly(v.source, v.gain, now);
      }
      this.activeVoices = [];
    }

    if (this.fallbackPool) {
      for (let i = 0; i < this.fallbackPool.length; i++) {
        try {
          this.fallbackPool[i].pause();
          this.fallbackPool[i].currentTime = 0;
        } catch {
          // Ignore
        }
      }
    }
  }

  /** Clears transient typing, awakening, and cinematic SFX on replay while keeping decoded caches & preference. */
  public resetForReplay(): void {
    this.stopActiveVoices();
    this.stopAwakeningImmediate();
    this.stopAllSfx();
    this.playedSfxKeys.clear();
    this.lastSfxTriggeredAtMs = {};
    if (this.enabled) {
      this.syncMasterGain(1);
    }
    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "lifecycle",
      triggerSource: "replay",
      isTrusted: true,
      outcome: "lifecycle",
      contextStateBefore: this.getContextState(),
      contextStateAfter: this.getContextState(),
      resumeCalled: false,
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      lifecycleEvent: "replay",
    });
  }

  /**
   * Preloads Chapter 2/3 cinematic SFX buffers lazily without blocking the opening story.
   * Reuses shared raw & decoded caches across cues and replays.
   */
  public preloadSfxCues(
    cueIds: CinematicSfxId[] = ["bouquet-reveal", "heart-launch", "heart-burst"]
  ): void {
    if (this.disposed) return;

    for (let i = 0; i < cueIds.length; i++) {
      const cue = this.sfxStates[cueIds[i]];
      if (!cue) continue;
      const cache = this.sfxAssetCaches[cue.preset.assetKey];
      this.fetchSfxAssetBytes(cache);
      if (this.audioCtx && !cache.decodedBuffer && !cache.decodePromise) {
        cache.decodePromise = this.loadAndDecodeSfxAsset(cache);
      }
    }
  }

  private fetchSfxAssetBytes(cache: SfxAssetCache): Promise<ArrayBuffer | null> | null {
    if (!this.fetchFn) return null;
    if (!cache.rawFetchPromise) {
      const task = this.fetchFn(cache.src)
        .then((res) => {
          if (!res.ok) {
            if (cache.rawFetchPromise === task) {
              cache.rawFetchPromise = null;
            }
            return null;
          }
          return res.arrayBuffer();
        })
        .catch(() => {
          if (cache.rawFetchPromise === task) {
            cache.rawFetchPromise = null;
          }
          return null;
        });
      cache.rawFetchPromise = task;
    }
    return cache.rawFetchPromise;
  }

  private async loadAndDecodeSfxAsset(
    cache: SfxAssetCache
  ): Promise<AudioBufferLike | null> {
    const task = (async (): Promise<AudioBufferLike | null> => {
      try {
        const rawPromise = this.fetchSfxAssetBytes(cache);
        const raw = rawPromise ? await rawPromise : null;
        if (!raw || !this.audioCtx || this.disposed) {
          return null;
        }
        const decoded = await this.audioCtx.decodeAudioData(raw.slice(0));
        if (this.disposed) return null;
        cache.decodedBuffer = decoded;

        if (this.enabled && this.audioCtx.state === "running") {
          for (let i = 0; i < ALL_SFX_CUE_IDS.length; i++) {
            const cue = this.sfxStates[ALL_SFX_CUE_IDS[i]];
            if (cue.preset.assetKey !== cache.key || !cue.pendingRequest) continue;
            const req = cue.pendingRequest;
            cue.pendingRequest = null;
            const ageMs = performance.now() - req.requestedAtMs;
            if (ageMs <= cue.preset.maxPendingAgeMs) {
              this.startSfxBufferSource(
                cue,
                decoded,
                req.requestId,
                req.triggerSource,
                req.options,
                "sfx-decoded"
              );
            }
          }
        }
        return decoded;
      } catch {
        return null;
      }
    })();

    const result = await task;
    if (!result && cache.decodePromise) {
      cache.decodePromise = null;
    }
    return result;
  }

  /**
   * Plays a preloaded/decoded cinematic SFX once per deduplication key on the shared AudioContext.
   * Respects mute, supports seamless sample-aligned looping, creates a fresh single-use
   * AudioBufferSourceNode + individual GainNode, and disconnects cleanly when finished.
   */
  public playSfxCue(
    cueId: CinematicSfxId,
    options: CinematicSfxPlayOptions = {}
  ): void {
    const cue = this.sfxStates[cueId];
    if (!cue) return;
    const cache = this.sfxAssetCaches[cue.preset.assetKey];

    const requestId = this.nextRequestId++;
    const triggerSource = options.triggerSource ?? "lifecycle";
    const isTrusted = options.isTrusted ?? false;
    const dedupToken = options.dedupKey ? `${cueId}:${options.dedupKey}` : null;

    if (this.disposed || !this.enabled) {
      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource,
        isTrusted,
        outcome: "rejected",
        contextStateBefore: this.getContextState(),
        contextStateAfter: this.getContextState(),
        resumeCalled: false,
        bufferDecoded: Boolean(cache.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        detail: { reason: "disabled-or-disposed", cueId },
      });
      return;
    }

    const nowMs = performance.now();
    const lastAt = this.lastSfxTriggeredAtMs[cueId] ?? 0;
    if (
      (dedupToken && this.playedSfxKeys.has(dedupToken)) ||
      (lastAt > 0 && nowMs - lastAt < SFX_DEBOUNCE_WINDOW_MS)
    ) {
      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource,
        isTrusted,
        outcome: "rejected",
        contextStateBefore: this.getContextState(),
        contextStateAfter: this.getContextState(),
        resumeCalled: false,
        bufferDecoded: Boolean(cache.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        detail: { reason: "duplicate-prevented", cueId, dedupToken },
      });
      return;
    }

    // Never allow bouquet & letter shimmers to overlap across a fast scene transition
    if (cueId === "letter-reveal") {
      this.stopSfxCue("bouquet-reveal");
    } else if (cueId === "bouquet-reveal") {
      this.stopSfxCue("letter-reveal");
    }

    this.lastSfxTriggeredAtMs[cueId] = nowMs;
    if (dedupToken) {
      this.playedSfxKeys.add(dedupToken);
    }

    if (this.useFallback) {
      if (!this.unlocked) return;
      this.playSfxFallback(cue, cache, options, requestId, triggerSource, isTrusted);
      return;
    }

    if (!this.audioCtx) {
      this.ensureAudioContextInitialized();
    }
    const ctx = this.audioCtx;
    if (ctx && !cache.decodedBuffer && !cache.decodePromise) {
      cache.decodePromise = this.loadAndDecodeSfxAsset(cache);
    }

    if (!ctx || ctx.state !== "running" || !cache.decodedBuffer) {
      cue.pendingRequest = {
        requestedAtMs: nowMs,
        requestId,
        triggerSource,
        isTrusted,
        options,
      };
      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource,
        isTrusted,
        outcome: "queued",
        contextStateBefore: ctx?.state ?? "uninitialized",
        contextStateAfter: ctx?.state ?? "uninitialized",
        resumeCalled: false,
        bufferDecoded: Boolean(cache.decodedBuffer),
        freshSourceCreated: false,
        sourceStarted: false,
        individualGain: null,
        masterGain: this.getMasterGainValue(),
        detail: { cueId },
      });
      return;
    }

    this.startSfxBufferSource(
      cue,
      cache.decodedBuffer,
      requestId,
      triggerSource,
      options,
      "immediate"
    );
  }

  private startSfxBufferSource(
    cue: SfxCueState,
    buffer: AudioBufferLike,
    requestId: number,
    triggerSource: TriggerSource,
    options: CinematicSfxPlayOptions,
    detailReason: string
  ): void {
    const ctx = this.audioCtx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== "running" || this.disposed || !this.enabled) {
      return;
    }

    this.syncMasterGain(1);

    if (cue.activeVoice) {
      const prev = cue.activeVoice;
      cue.activeVoice = null;
      this.stopVoiceCleanly(prev.source, prev.gain, ctx.currentTime);
    }

    try {
      const baseOffset =
        options.offsetSec ?? detectCueOnsetTrimSec(buffer, cue.preset.trimLeadingSilenceSec);
      const startOffset = Math.max(0, Math.min(baseOffset, Math.max(0, buffer.duration - 0.05)));
      const remainingDur = Math.max(0.05, buffer.duration - startOffset);
      const isLooping = options.loop ?? Boolean(cue.preset.loop);
      const capSec = options.maxDurationSec ?? cue.preset.maxDurationSec;
      const playSec =
        !isLooping && capSec !== undefined
          ? Math.min(remainingDur, Math.max(0.05, capSec))
          : remainingDur;

      const baseGain = Math.max(
        0,
        Math.min(1, options.volume ?? cue.preset.defaultVolume)
      );
      const initialProgress = Math.max(0, Math.min(1, options.progress ?? 0));
      const peakGain =
        initialProgress > 0
          ? Math.max(0.0001, computeWritingProgressGain(baseGain, initialProgress))
          : baseGain;
      const fadeInSec = Math.min(options.fadeInSec ?? cue.preset.fadeInSec, playSec * 0.35);
      const fadeOutSec = isLooping
        ? 0
        : Math.min(
            options.fadeOutSec ?? cue.preset.fadeOutSec,
            Math.max(0, playSec - fadeInSec - 0.02)
          );

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = isLooping;
      let resolvedLoopStart: number | undefined;
      let resolvedLoopEnd: number | undefined;
      if (isLooping && buffer.duration > 0.4) {
        const rawStart = options.loopStartSec ?? cue.preset.loopStartSec ?? 0;
        const rawEnd = options.loopEndSec ?? cue.preset.loopEndSec ?? buffer.duration;
        if (buffer.duration > rawStart + 0.25) {
          resolvedLoopStart = Math.max(0, rawStart);
          resolvedLoopEnd = Math.min(rawEnd, buffer.duration - 0.02);
        } else {
          // Safely loop interior steady portion for short/mocked buffers
          resolvedLoopStart = Math.min(buffer.duration * 0.35, buffer.duration - 0.15);
          resolvedLoopEnd = buffer.duration - 0.02;
        }
        source.loopStart = resolvedLoopStart;
        source.loopEnd = resolvedLoopEnd;
      }

      const voiceGain = ctx.createGain();
      const now = ctx.currentTime;
      if (fadeInSec > 0) {
        voiceGain.gain.setValueAtTime(0.0001, now);
        voiceGain.gain.linearRampToValueAtTime(peakGain, now + fadeInSec);
      } else {
        voiceGain.gain.setValueAtTime(peakGain, now);
      }

      if (fadeOutSec > 0) {
        const fadeStart = now + Math.max(fadeInSec, playSec - fadeOutSec);
        voiceGain.gain.setValueAtTime(peakGain, fadeStart);
        voiceGain.gain.linearRampToValueAtTime(0.0001, now + playSec);
      }

      source.connect(voiceGain);
      voiceGain.connect(master);

      const voiceEntry = {
        requestId,
        source,
        gain: voiceGain,
        baseGain,
        individualGain: peakGain,
        fadeInEndTime: now + fadeInSec,
        progress: initialProgress,
        fadingOut: false,
      };
      cue.activeVoice = voiceEntry;

      source.onended = () => {
        if (cue.activeVoice === voiceEntry) {
          cue.activeVoice = null;
        }
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // Ignore cleanup errors on already-disconnected nodes
        }
        this.emitDiag({
          requestId,
          assetName: cue.preset.assetName,
          triggerSource,
          isTrusted: options.isTrusted ?? false,
          outcome: "completed",
          contextStateBefore: ctx.state,
          contextStateAfter: ctx.state,
          resumeCalled: false,
          bufferDecoded: true,
          freshSourceCreated: false,
          sourceStarted: true,
          individualGain: peakGain,
          masterGain: this.getMasterGainValue(),
          sourceLifecycle: "ended",
          detail: { cueId: cue.id },
        });
      };

      if (isLooping) {
        source.start(now, startOffset);
      } else {
        source.start(now, startOffset, playSec);
      }

      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource,
        isTrusted: options.isTrusted ?? false,
        outcome: "accepted",
        contextStateBefore: ctx.state,
        contextStateAfter: ctx.state,
        resumeCalled: false,
        bufferDecoded: true,
        freshSourceCreated: true,
        sourceStarted: true,
        individualGain: peakGain,
        masterGain: this.getMasterGainValue(),
        sourceLifecycle: "started",
        detail: {
          cueId: cue.id,
          reason: detailReason,
          offsetSec: Number(startOffset.toFixed(4)),
          durationSec: isLooping ? undefined : Number(playSec.toFixed(4)),
          loop: isLooping,
          loopStartSec:
            resolvedLoopStart !== undefined
              ? Number(resolvedLoopStart.toFixed(4))
              : undefined,
          loopEndSec:
            resolvedLoopEnd !== undefined
              ? Number(resolvedLoopEnd.toFixed(4))
              : undefined,
        },
      });
    } catch {
      // Non-fatal fallback guard
    }
  }

  private playSfxFallback(
    cue: SfxCueState,
    cache: SfxAssetCache,
    options: CinematicSfxPlayOptions,
    requestId: number,
    triggerSource: TriggerSource,
    isTrusted: boolean
  ): void {
    if (typeof Audio === "undefined") return;
    try {
      this.stopSfxCue(cue.id);
      const el = cue.fallbackEl ?? new Audio(cache.src);
      el.preload = "auto";
      cue.fallbackEl = el;
      const startOffset = options.offsetSec ?? 0;
      const isLooping = options.loop ?? Boolean(cue.preset.loop);
      const capSec = options.maxDurationSec ?? cue.preset.maxDurationSec;
      const volume = Math.max(0, Math.min(1, options.volume ?? cue.preset.defaultVolume));
      el.loop = isLooping;
      el.volume = volume;
      el.currentTime = startOffset;
      void el.play().catch(() => {});

      if (!isLooping && capSec !== undefined && typeof window !== "undefined") {
        cue.fallbackEndTimer = window.setTimeout(() => {
          cue.fallbackEndTimer = null;
          try {
            el.pause();
            el.currentTime = 0;
          } catch {
            // Ignore
          }
        }, Math.round(capSec * 1000));
      }

      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource,
        isTrusted,
        outcome: "accepted",
        contextStateBefore: "fallback",
        contextStateAfter: "fallback",
        resumeCalled: false,
        bufferDecoded: false,
        freshSourceCreated: false,
        sourceStarted: true,
        individualGain: volume,
        masterGain: null,
        sourceLifecycle: "started",
        detail: { cueId: cue.id, fallback: true, loop: isLooping },
      });
    } catch {
      // Ignore fallback error
    }
  }

  /**
   * Temporarily attenuates an active ambient SFX cue (e.g. ducking cosmic-ambience cleanly
   * underneath cosmic-impact) and gently restores it if the scene continues past the hit.
   */
  public duckSfxCue(
    cueId: CinematicSfxId,
    duckMultiplier = 0.42,
    attackSec = 0.16,
    holdSec = 0.85,
    recoverSec = 0.9
  ): void {
    const cue = this.sfxStates[cueId];
    if (!cue || this.disposed || !this.enabled) return;

    const clampedMul = Math.max(0.05, Math.min(1, duckMultiplier));
    const voice = cue.activeVoice;
    if (voice && !voice.fadingOut && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      const base = Math.max(0.0001, voice.baseGain);
      const duckedGain = Math.max(0.0001, base * clampedMul);
      const recoverGain = Math.max(0.0001, base * 0.72);
      const duckEnd = now + Math.max(0.02, attackSec);
      const holdEnd = duckEnd + Math.max(0, holdSec);
      const recoverEnd = holdEnd + Math.max(0.05, recoverSec);

      voice.individualGain = duckedGain;
      try {
        if (typeof voice.gain.gain.cancelAndHoldAtTime === "function") {
          voice.gain.gain.cancelAndHoldAtTime(now);
        } else {
          voice.gain.gain.cancelScheduledValues(now);
          voice.gain.gain.setValueAtTime(
            Math.max(0.0001, voice.gain.gain.value || base),
            now
          );
        }
        voice.gain.gain.linearRampToValueAtTime(duckedGain, duckEnd);
        voice.gain.gain.setValueAtTime(duckedGain, holdEnd);
        voice.gain.gain.linearRampToValueAtTime(recoverGain, recoverEnd);
      } catch {
        // Ignore automation error on stopped nodes
      }
      return;
    }

    if (cue.fallbackEl && !cue.fallbackEl.paused) {
      try {
        cue.fallbackEl.volume = Math.max(
          0,
          Math.min(1, cue.preset.defaultVolume * clampedMul)
        );
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Smoothly attenuates an active (or pending) cinematic SFX cue in continuous sync with
   * normalized visual progress `[0..1]`, reaching complete silence cleanly at `1`.
   */
  public setSfxCueProgress(cueId: CinematicSfxId, progress: number): void {
    const cue = this.sfxStates[cueId];
    if (!cue || this.disposed || !this.enabled) return;

    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;

    if (cue.pendingRequest) {
      cue.pendingRequest.options = {
        ...cue.pendingRequest.options,
        progress: p,
      };
    }

    if (p >= 1) {
      this.fadeOutSfxCue(cueId, 0.45);
      return;
    }

    if (cue.activeVoice && this.audioCtx) {
      const voice = cue.activeVoice;
      if (voice.fadingOut) return;
      const targetGain = Math.max(
        0.0001,
        computeWritingProgressGain(voice.baseGain, p)
      );
      voice.progress = p;
      voice.individualGain = targetGain;
      try {
        const now = this.audioCtx.currentTime;
        const scheduleAt = Math.max(now, voice.fadeInEndTime);
        if (typeof voice.gain.gain.setTargetAtTime === "function") {
          voice.gain.gain.setTargetAtTime(targetGain, scheduleAt, 0.14);
        } else {
          voice.gain.gain.linearRampToValueAtTime(targetGain, scheduleAt + 0.16);
        }
      } catch {
        // Ignore gain automation error on closed or stopped context
      }
      return;
    }

    if (cue.fallbackEl && !cue.fallbackEl.paused) {
      try {
        cue.fallbackEl.volume = computeWritingProgressGain(
          cue.preset.defaultVolume,
          p
        );
      } catch {
        // Ignore fallback volume adjustments
      }
    }
  }

  /**
   * Gracefully fades out an active (or cancels a pending) cinematic SFX cue at the
   * exact visual animation completion event without abrupt cuts or clicks.
   */
  public fadeOutSfxCue(cueId: CinematicSfxId, fadeDurationSec?: number): void {
    const cue = this.sfxStates[cueId];
    if (!cue) return;
    cue.pendingRequest = null;

    const fadeSec = Math.max(0.08, fadeDurationSec ?? cue.preset.fadeOutSec);

    if (cue.activeVoice && this.audioCtx) {
      const voice = cue.activeVoice;
      if (voice.fadingOut) return;
      voice.fadingOut = true;

      const now = this.audioCtx.currentTime;
      const { source, gain, individualGain, requestId } = voice;
      try {
        if (typeof gain.gain.cancelAndHoldAtTime === "function") {
          gain.gain.cancelAndHoldAtTime(now);
        } else {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(
            Math.max(0.0001, gain.gain.value || individualGain),
            now
          );
        }
        gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        source.stop(now + fadeSec + 0.02);
      } catch {
        // Ignore already-stopped nodes
      }

      this.emitDiag({
        requestId,
        assetName: cue.preset.assetName,
        triggerSource: "lifecycle",
        isTrusted: false,
        outcome: "completed",
        contextStateBefore: this.audioCtx.state,
        contextStateAfter: this.audioCtx.state,
        resumeCalled: false,
        bufferDecoded: true,
        freshSourceCreated: false,
        sourceStarted: true,
        individualGain: 0.0001,
        masterGain: this.getMasterGainValue(),
        sourceLifecycle: "stopped",
        detail: {
          cueId,
          reason: "graceful-fade-out",
          fadeDurationSec: Number(fadeSec.toFixed(3)),
        },
      });
      return;
    }

    if (cue.fallbackEl && typeof window !== "undefined") {
      const el = cue.fallbackEl;
      if (cue.fallbackFadeTimer !== null) {
        window.clearTimeout(cue.fallbackFadeTimer);
        cue.fallbackFadeTimer = null;
      }
      const startVol = el.volume;
      const steps = 8;
      let step = 0;
      const stepFade = () => {
        step++;
        el.volume = Math.max(0, startVol * (1 - step / steps));
        if (step < steps) {
          cue.fallbackFadeTimer = window.setTimeout(
            stepFade,
            Math.round((fadeSec * 1000) / steps)
          );
        } else {
          el.pause();
          el.currentTime = 0;
          el.volume = cue.preset.defaultVolume;
          cue.fallbackFadeTimer = null;
        }
      };
      stepFade();
    }
  }

  /** Stops a single active or queued cinematic SFX cue cleanly. */
  public stopSfxCue(cueId: CinematicSfxId): void {
    const cue = this.sfxStates[cueId];
    if (!cue) return;
    cue.pendingRequest = null;

    if (cue.activeVoice && this.audioCtx) {
      const { source, gain } = cue.activeVoice;
      cue.activeVoice = null;
      this.stopVoiceCleanly(source, gain, this.audioCtx.currentTime);
    }
    if (cue.fallbackFadeTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(cue.fallbackFadeTimer);
      cue.fallbackFadeTimer = null;
    }
    if (cue.fallbackEndTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(cue.fallbackEndTimer);
      cue.fallbackEndTimer = null;
    }
    if (cue.fallbackEl) {
      try {
        cue.fallbackEl.pause();
        cue.fallbackEl.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  }

  /** Stops all active or queued cinematic SFX cues cleanly. */
  public stopAllSfx(): void {
    for (let i = 0; i < ALL_SFX_CUE_IDS.length; i++) {
      this.stopSfxCue(ALL_SFX_CUE_IDS[i]);
    }
  }

  public dispose(): void {
    this.emitDiag({
      requestId: this.nextRequestId++,
      assetName: "engine",
      triggerSource: "lifecycle",
      isTrusted: false,
      outcome: "lifecycle",
      contextStateBefore: this.getContextState(),
      contextStateAfter: "closed",
      resumeCalled: false,
      bufferDecoded: Boolean(this.decodedBuffer),
      freshSourceCreated: false,
      sourceStarted: false,
      individualGain: null,
      masterGain: this.getMasterGainValue(),
      lifecycleEvent: "dispose",
    });
    this.disposed = true;
    this.stopActiveVoices();
    this.stopAwakeningImmediate();
    this.stopAllSfx();
    try {
      this.audioCtx?.removeEventListener?.(
        "statechange",
        this.handleContextStateChange
      );
      this.masterGain?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        void this.audioCtx.close?.()?.catch(() => {});
      }
    } catch {
      // Ignore close failures
    }
    this.audioCtx = null;
    this.masterGain = null;
    this.decodedBuffer = null;
    this.awakeningBuffer = null;
    this.rawFetchPromise = null;
    this.rawAwakeningFetchPromise = null;
    this.decodePromise = null;
    this.decodeAwakeningPromise = null;
    this.fallbackPool = null;
    this.awakeningFallbackEl = null;
    const cacheKeys: SfxAssetKey[] = [
      "cosmic-activation",
      "cosmic-ambience",
      "cosmic-impact",
      "shimmer-reveal",
      "heart-launch",
      "heart-burst",
    ];
    for (let i = 0; i < cacheKeys.length; i++) {
      const cache = this.sfxAssetCaches[cacheKeys[i]];
      cache.decodedBuffer = null;
      cache.rawFetchPromise = null;
      cache.decodePromise = null;
    }
    for (let i = 0; i < ALL_SFX_CUE_IDS.length; i++) {
      const cue = this.sfxStates[ALL_SFX_CUE_IDS[i]];
      cue.pendingRequest = null;
      cue.activeVoice = null;
      cue.fallbackFadeTimer = null;
      cue.fallbackEndTimer = null;
      cue.fallbackEl = null;
    }
    this.playedSfxKeys.clear();
  }
}
