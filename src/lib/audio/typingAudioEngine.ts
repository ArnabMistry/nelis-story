import { readStoredSoundEnabled } from "./useSoundPreference";

export interface GestureDiagnosticsContext {
  eventId: number;
  eventType: string;
  pointerType: string;
  isTrusted: boolean;
  mockTouchStep?: "1/2" | "2/2";
  clientX?: number;
  clientY?: number;
  targetElement?: string;
  internalHandlerReceived?: boolean;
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
  baseVolume?: number;
  awakeningVolume?: number;
  minIntervalMs?: number;
  maxTransientSec?: number;
  initialEnabled?: boolean;
  audioContextFactory?: () => AudioContextLike | null;
  fetchImpl?: (input: string) => Promise<{
    ok: boolean;
    arrayBuffer(): Promise<ArrayBuffer>;
  }>;
}

export type AwakeningPlaybackState = "idle" | "holding" | "committed";

const DEFAULT_SRC = "/audio/sfx/typing-key.mp3";
const DEFAULT_AWAKENING_SRC = "/audio/sfx/energy-transfer.mp3";
const DEFAULT_BASE_VOLUME = 0.12;
const DEFAULT_AWAKENING_VOLUME = 0.28;
const DEFAULT_MIN_INTERVAL_MS = 32;
const DEFAULT_MAX_TRANSIENT_SEC = 0.14;
const MAX_CONCURRENT_VOICES = 3;
const EARLY_CANCEL_FADE_SEC = 0.16;
const MAX_PENDING_TYPING_AGE_MS = 220;
const RESUME_STUCK_TIMEOUT_MS = 700;

const IS_DEV =
  typeof process !== "undefined" && process.env.NODE_ENV === "development";

function logAudioDebug(
  payload: Record<string, unknown>,
  mockTouchStep?: "1/2" | "2/2"
): void {
  if (!IS_DEV) return;
  const tag = mockTouchStep
    ? `[AUTO MOCK TOUCH ${mockTouchStep}]`
    : "[nelis-audio]";
  console.debug(tag, payload);
}

function getDefaultAudioContextFactory(): (() => AudioContextLike | null) | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & {
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = (window.AudioContext as unknown as new () => AudioContextLike) ??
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
 * Shared Web Audio API sound-effects manager (with HTMLAudio fallback) supporting:
 * - Single shared AudioContext across all story scenes
 * - Synchronous resume() + silent buffer prime within the original user gesture
 * - Bounded pending playback preservation so the first interaction never drops its sound
 * - Recovery across suspended/interrupted states, stuck resume promises, and background tabs
 */
export class TypingAudioEngine {
  private readonly src: string;
  private readonly awakeningSrc: string;
  private readonly baseVolume: number;
  private readonly awakeningVolume: number;
  private readonly minIntervalMs: number;
  private readonly maxTransientSec: number;
  private readonly contextFactory: (() => AudioContextLike | null) | null;
  private readonly fetchFn:
    | ((input: string) => Promise<{
        ok: boolean;
        arrayBuffer(): Promise<ArrayBuffer>;
      }>)
    | null;

  private audioCtx: AudioContextLike | null = null;
  private masterGain: GainNodeLike | null = null;
  private silentPrimeDone = false;

  // Resume promise tracking + recovery for stuck promises
  private resumePromise: Promise<void> | null = null;
  private resumeStartedAtMs = 0;
  private lastCorrelatedEventId = 0;

  // Bounded pending playback requests preserved while context wakes from suspended
  private pendingTypingRequest: {
    requestedAtMs: number;
    eventId: number;
  } | null = null;
  private pendingAwakeningRequest: {
    sessionId: number;
    startedAtMs: number;
    eventId: number;
  } | null = null;

  // Typing key buffer & voices
  private decodedBuffer: AudioBufferLike | null = null;
  private transientOffsetSec = 0;
  private rawFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodePromise: Promise<AudioBufferLike | null> | null = null;
  private activeVoices: Array<{
    source: AudioBufferSourceNodeLike;
    gain: GainNodeLike;
  }> = [];

  // Combined 5s Stargazer awakening buffer & continuous playback state
  private awakeningBuffer: AudioBufferLike | null = null;
  private rawAwakeningFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodeAwakeningPromise: Promise<AudioBufferLike | null> | null = null;
  private awakeningVoice: {
    source: AudioBufferSourceNodeLike;
    gain: GainNodeLike;
  } | null = null;
  private awakeningFallbackEl: HTMLAudioElement | null = null;
  private awakeningCancelTimer: number | null = null;
  private awakeningState: AwakeningPlaybackState = "idle";
  private awakeningSessionId = 0;

  // Fallback HTMLAudio pool if Web Audio API cannot initialize/decode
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
    this.contextFactory =
      options.audioContextFactory ?? getDefaultAudioContextFactory();
    this.fetchFn =
      options.fetchImpl ??
      (typeof window !== "undefined" && typeof window.fetch === "function"
        ? (input: string) => window.fetch(input)
        : null);
    this.enabled = options.initialEnabled ?? readStoredSoundEnabled();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isMuted(): boolean {
    return !this.enabled;
  }

  public isAudioUnlocked(): boolean {
    return this.unlocked && this.audioCtx?.state === "running";
  }

  public getContextState(): string {
    return this.audioCtx?.state ?? "uninitialized";
  }

  public getAwakeningState(): AwakeningPlaybackState {
    return this.awakeningState;
  }

  /** Preloads both SFX resources once in the background without autoplay. */
  public preload(): void {
    if (this.disposed) return;
    if (this.fetchFn) {
      if (!this.rawFetchPromise) {
        this.rawFetchPromise = this.fetchFn(this.src)
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .catch(() => null);
      }
      if (!this.rawAwakeningFetchPromise) {
        this.rawAwakeningFetchPromise = this.fetchFn(this.awakeningSrc)
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .catch(() => null);
      }
    }

    // Warm AudioContext allocation & decoding in background (never fakes unlock state)
    if (this.enabled && !this.audioCtx && this.contextFactory) {
      try {
        if (this.ensureAudioContextInitialized()) {
          const ctx = this.audioCtx as AudioContextLike | null;
          if (ctx && ctx.state === "running") {
            this.unlocked = true;
          }
          if (!this.decodePromise) {
            this.decodePromise = this.loadAndDecodeTypingBuffer();
          }
          if (!this.decodeAwakeningPromise) {
            this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
          }
        }
      } catch {
        // Ignore restrictions before user gesture
      }
    }
  }

  private handleContextStateChange = (): void => {
    if (this.disposed || !this.audioCtx) return;
    const state = this.audioCtx.state;
    this.unlocked = state === "running";
    if (state === "running") {
      this.flushPendingRequests("statechange");
    }
  };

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
   * Fires a genuinely silent 1-sample buffer source synchronously inside the trusted
   * user-gesture call stack to satisfy strict WebKit/iOS Safari priming rules.
   */
  private triggerSilentPrimeSync(ctx: AudioContextLike): void {
    if (this.silentPrimeDone || !this.masterGain) return;
    try {
      const primeBuffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      primeBuffer.getChannelData(0)[0] = 0;
      const src = ctx.createBufferSource();
      src.buffer = primeBuffer;
      const zeroGain = ctx.createGain();
      zeroGain.gain.setValueAtTime(0, ctx.currentTime);
      src.connect(zeroGain);
      zeroGain.connect(this.masterGain);
      src.onended = () => {
        try {
          src.disconnect();
          zeroGain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      src.start(0);
      this.silentPrimeDone = true;
    } catch {
      // Non-fatal if priming fails while suspended
    }
  }

  /**
   * Must be called synchronously inside a trusted user gesture (`pointerdown`,
   * `pointerup`, `click`, `touchstart`, `keydown`). Initiates `resume()` and
   * silent priming synchronously without any preceding `await`.
   */
  public unlockSyncFromGesture(
    meta: Partial<GestureDiagnosticsContext> = {}
  ): Promise<boolean> {
    const eventId = meta.eventId ?? ++this.lastCorrelatedEventId;
    const mockStep = meta.mockTouchStep;
    const baseDiag: Record<string, unknown> = {
      eventId,
      eventType: meta.eventType ?? "unknown",
      pointerType: meta.pointerType ?? "unknown",
      isTrusted: meta.isTrusted ?? false,
      internalHandlerReceived: meta.internalHandlerReceived ?? true,
      preferenceEnabled: this.enabled,
    };
    if (meta.clientX !== undefined && meta.clientY !== undefined) {
      baseDiag.coordinates = { x: meta.clientX, y: meta.clientY };
    }
    if (meta.targetElement) {
      baseDiag.targetElement = meta.targetElement;
    }

    if (this.disposed || !this.enabled) {
      logAudioDebug(
        {
          ...baseDiag,
          resumeAttempted: false,
          audiblePlaybackPermitted: false,
          skippedReason: "disabled-or-disposed",
        },
        mockStep
      );
      return Promise.resolve(false);
    }

    this.preload();

    const hasWebAudio = this.ensureAudioContextInitialized();
    if (!hasWebAudio || !this.audioCtx) {
      this.unlocked = true;
      this.flushPendingRequests("fallback-unlock");
      logAudioDebug(
        {
          ...baseDiag,
          contextStateBefore: "fallback",
          contextStateAfter: "fallback",
          resumeAttempted: false,
          audiblePlaybackPermitted: true,
        },
        mockStep
      );
      return Promise.resolve(true);
    }

    const ctx = this.audioCtx;
    const stateBefore = ctx.state;

    // Reset stuck resume promise if previous resume stalled past threshold
    if (
      this.resumePromise &&
      performance.now() - this.resumeStartedAtMs > RESUME_STUCK_TIMEOUT_MS
    ) {
      this.resumePromise = null;
    }

    // Synchronously prime + call resume() inside this user-gesture call stack
    this.triggerSilentPrimeSync(ctx);
    let resumeCalledSync = false;

    if (ctx.state === "running") {
      this.unlocked = true;
      this.syncMasterGain(1);
      if (!this.decodePromise) {
        this.decodePromise = this.loadAndDecodeTypingBuffer();
      }
      if (!this.decodeAwakeningPromise) {
        this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
      }
      this.flushPendingRequests("already-running");
      logAudioDebug(
        {
          ...baseDiag,
          contextStateBefore: stateBefore,
          contextStateAfter: ctx.state,
          resumeAttempted: false,
          audiblePlaybackPermitted: true,
        },
        mockStep
      );
      return Promise.resolve(true);
    }

    if (!this.resumePromise) {
      this.resumeStartedAtMs = performance.now();
      resumeCalledSync = true;
      try {
        this.resumePromise = ctx
          .resume()
          .then(() => {
            this.resumePromise = null;
            if (this.disposed) return;
            const runningNow = ctx.state === "running";
            this.unlocked = runningNow;
            logAudioDebug(
              {
                ...baseDiag,
                contextStateBefore: stateBefore,
                contextStateAfter: ctx.state,
                resumeAttempted: true,
                resumeOutcome: "resolved",
                audiblePlaybackPermitted: runningNow,
              },
              mockStep
            );
            if (runningNow && this.enabled) {
              this.syncMasterGain(1);
              this.flushPendingRequests("resume-resolved");
            }
          })
          .catch(() => {
            this.resumePromise = null;
            this.unlocked = false;
            logAudioDebug(
              {
                ...baseDiag,
                contextStateBefore: stateBefore,
                contextStateAfter: ctx.state,
                resumeAttempted: true,
                resumeOutcome: "rejected",
                audiblePlaybackPermitted: false,
              },
              mockStep
            );
          });
      } catch {
        this.resumePromise = null;
        this.unlocked = false;
      }
    }

    if (!this.decodePromise) {
      this.decodePromise = this.loadAndDecodeTypingBuffer();
    }
    if (!this.decodeAwakeningPromise) {
      this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
    }

    logAudioDebug(
      {
        ...baseDiag,
        contextStateBefore: stateBefore,
        contextStateAfter: ctx.state,
        resumeAttempted: true,
        resumeCalledSync,
        audiblePlaybackPermitted: (ctx.state as string) === "running",
      },
      mockStep
    );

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
      // Ignore gain error
    }
  }

  private flushPendingRequests(reason: string): void {
    if (this.disposed || !this.enabled) return;
    const ctx = this.audioCtx;
    if (!this.useFallback && (!ctx || ctx.state !== "running")) {
      return;
    }

    // 1. Flush preserved awakening hold first so first touch never drops its 5s clip
    if (this.pendingAwakeningRequest) {
      const req = this.pendingAwakeningRequest;
      this.pendingAwakeningRequest = null;

      if (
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
              req.eventId
            );
            logAudioDebug({
              eventId: req.eventId,
              pendingConsumed: "awakening",
              reason,
            });
          } else {
            this.awakeningState = "idle";
          }
        } else {
          // Wait for awakening decode to resolve, then play at elapsed offset
          this.waitForAwakeningDecodeAndPlay(req.startedAtMs, req.sessionId, req.eventId);
        }
      }
    }

    // 2. Flush only a fresh single pending typing keypress (never burst stale chars)
    if (this.pendingTypingRequest) {
      const req = this.pendingTypingRequest;
      this.pendingTypingRequest = null;
      const ageMs = performance.now() - req.requestedAtMs;
      if (ageMs <= MAX_PENDING_TYPING_AGE_MS && this.decodedBuffer) {
        this.startTypingKeySource(this.decodedBuffer, req.eventId);
        logAudioDebug({
          eventId: req.eventId,
          pendingConsumed: "typing",
          reason,
        });
      }
    }
  }

  /**
   * Toggles global audio preference synchronously inside a user gesture.
   * Muting stops all active sounds and clears any queued playback immediately.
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
      this.syncMasterGain(0);
      return Promise.resolve(false);
    }

    return this.unlockSyncFromGesture(meta);
  }

  private async loadAndDecodeTypingBuffer(): Promise<AudioBufferLike | null> {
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
      // If a fresh keypress was queued right before decode finished on running ctx, consume it
      this.flushPendingRequests("typing-decoded");
      return decoded;
    } catch {
      this.initFallbackPool();
      this.useFallback = true;
      return null;
    }
  }

  private async loadAndDecodeAwakeningBuffer(): Promise<AudioBufferLike | null> {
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
        rate >= 1 ? 0.965 + Math.random() * 0.02 : 1.015 + Math.random() * 0.025;
    }
    this.lastRate = rate;
    return rate;
  }

  /**
   * Plays a delicate key click synchronized with a revealed visible character,
   * or holds at most one fresh pending request while context is waking up.
   */
  public playKeyPress(meta: Partial<GestureDiagnosticsContext> = {}): void {
    if (this.disposed || !this.enabled) return;

    const nowMs = performance.now();
    if (nowMs - this.lastPlayedAtMs < this.minIntervalMs) {
      return;
    }
    this.lastPlayedAtMs = nowMs;
    const eventId = meta.eventId ?? ++this.lastCorrelatedEventId;

    if (this.useFallback) {
      if (!this.unlocked) return;
      this.playFallbackVoice();
      return;
    }

    const ctx = this.audioCtx;
    const buffer = this.decodedBuffer;

    // Preserve at most ONE fresh pending typing sound if context/buffer is waking
    if (!ctx || ctx.state !== "running" || !buffer) {
      this.pendingTypingRequest = {
        requestedAtMs: nowMs,
        eventId,
      };
      return;
    }

    this.startTypingKeySource(buffer, eventId);
  }

  private startTypingKeySource(buffer: AudioBufferLike, eventId: number): void {
    const ctx = this.audioCtx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== "running" || !this.enabled) return;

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

      const entry = { source, gain: voiceGain };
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
      };

      source.start(now, this.transientOffsetSec, playSec + 0.01);
      logAudioDebug({ eventId, sourceStarted: "typing-key" });
    } catch {
      // Never allow audio failures to interrupt storytelling
    }
  }

  /**
   * Starts the continuous 5-second combined energy-transfer & bouquet chime recording
   * from time zero on touch-and-hold / keyboard activation. Preserves the request cleanly
   * if AudioContext is still resuming on this first tap.
   */
  public beginAwakeningHoldFromGesture(
    meta: Partial<GestureDiagnosticsContext> = {}
  ): void {
    const eventId = meta.eventId ?? ++this.lastCorrelatedEventId;
    if (this.disposed || !this.enabled) {
      return;
    }

    if (this.awakeningState !== "idle") {
      logAudioDebug({ eventId, duplicateIgnored: "awakening-already-active" });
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

    // Unlock/prime synchronously inside this exact user gesture stack
    void this.unlockSyncFromGesture({
      eventId,
      eventType: meta.eventType ?? "awakening-pointerdown",
      pointerType: meta.pointerType ?? "unknown",
      isTrusted: meta.isTrusted ?? true,
    });

    if (this.useFallback) {
      this.playAwakeningFallback();
      return;
    }

    const ctx = this.audioCtx;
    if (!ctx || ctx.state !== "running") {
      // Context is still waking asynchronously; retain request cleanly so it starts once running
      this.pendingAwakeningRequest = { sessionId, startedAtMs, eventId };
      return;
    }

    if (this.awakeningBuffer) {
      this.startAwakeningBufferSource(this.awakeningBuffer, 0, sessionId, eventId);
      return;
    }

    this.waitForAwakeningDecodeAndPlay(startedAtMs, sessionId, eventId);
  }

  private waitForAwakeningDecodeAndPlay(
    startedAtMs: number,
    sessionId: number,
    eventId: number
  ): void {
    if (!this.decodeAwakeningPromise) {
      this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
    }

    void this.decodeAwakeningPromise.then((buffer) => {
      if (
        this.disposed ||
        !this.enabled ||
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
        // Still waiting for context resume -> re-queue cleanly
        this.pendingAwakeningRequest = { sessionId, startedAtMs, eventId };
        return;
      }

      const elapsedSec = Math.max(0, (performance.now() - startedAtMs) / 1000);
      if (elapsedSec >= buffer.duration - 0.05) {
        this.awakeningState = "idle";
        return;
      }

      this.startAwakeningBufferSource(buffer, elapsedSec, sessionId, eventId);
    });
  }

  private startAwakeningBufferSource(
    buffer: AudioBufferLike,
    offsetSec: number,
    sessionId: number,
    eventId: number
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

      this.awakeningVoice = { source, gain: voiceGain };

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
      };

      source.start(now, Math.max(0, offsetSec));
      logAudioDebug({
        eventId,
        sourceStarted: "energy-transfer",
        offsetSec: Number(offsetSec.toFixed(3)),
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

  /**
   * Commits the awakening interaction once the hold threshold completes.
   * After this call, pointer release MUST NOT cancel the remaining continuous playback.
   */
  public commitAwakeningPlayback(): void {
    if (this.disposed) return;
    if (this.awakeningState === "holding") {
      this.awakeningState = "committed";
    }
  }

  /**
   * Cancels awakening audio smoothly over ~160ms if pointer is released before activation
   * succeeds (including cancelling any not-yet-flushed pending awakening request).
   */
  public cancelAwakeningHold(): void {
    if (this.disposed || this.awakeningState !== "holding") {
      return;
    }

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

  /** Clears transient typing and awakening audio on replay while preserving preference. */
  public resetForReplay(): void {
    this.stopActiveVoices();
    this.stopAwakeningImmediate();
  }

  public dispose(): void {
    this.disposed = true;
    this.stopActiveVoices();
    this.stopAwakeningImmediate();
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
    this.fallbackPool = null;
    this.awakeningFallbackEl = null;
  }
}
