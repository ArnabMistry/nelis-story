import { readStoredSoundEnabled } from "./useSoundPreference";

export interface TypingAudioOptions {
  src?: string;
  awakeningSrc?: string;
  baseVolume?: number;
  awakeningVolume?: number;
  minIntervalMs?: number;
  maxTransientSec?: number;
  initialEnabled?: boolean;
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

function getAudioContextConstructor():
  | (new () => AudioContext)
  | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & {
    webkitAudioContext?: new () => AudioContext;
  };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

/**
 * Finds the start of the actual audible keypress transient so any encoder
 * leading silence does not delay sound relative to visible character reveal.
 */
function detectTransientOffsetSec(buffer: AudioBuffer): number {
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
 * Shared Web Audio API sound-effects manager (with HTMLAudio fallback) handling
 * both opening typing clicks and the continuous 5s Stargazer awakening sequence
 * over one single AudioContext and global preference (ON by default).
 */
export class TypingAudioEngine {
  private readonly src: string;
  private readonly awakeningSrc: string;
  private readonly baseVolume: number;
  private readonly awakeningVolume: number;
  private readonly minIntervalMs: number;
  private readonly maxTransientSec: number;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Typing key buffer & voices
  private decodedBuffer: AudioBuffer | null = null;
  private transientOffsetSec = 0;
  private rawFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodePromise: Promise<AudioBuffer | null> | null = null;
  private activeVoices: Array<{
    source: AudioBufferSourceNode;
    gain: GainNode;
  }> = [];

  // Combined 5s Stargazer awakening buffer & continuous playback state
  private awakeningBuffer: AudioBuffer | null = null;
  private rawAwakeningFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodeAwakeningPromise: Promise<AudioBuffer | null> | null = null;
  private awakeningVoice: {
    source: AudioBufferSourceNode;
    gain: GainNode;
  } | null = null;
  private awakeningFallbackEl: HTMLAudioElement | null = null;
  private awakeningCancelTimer: number | null = null;
  private awakeningState: AwakeningPlaybackState = "idle";
  private awakeningSessionId = 0;

  // Fallback HTMLAudio pool for typing keys if Web Audio API cannot initialize/decode
  private fallbackPool: HTMLAudioElement[] | null = null;
  private fallbackCursor = 0;
  private useFallback = false;

  private enabled: boolean;
  private isUnlocked = false;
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
    this.enabled = options.initialEnabled ?? readStoredSoundEnabled();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isMuted(): boolean {
    return !this.enabled;
  }

  public getAwakeningState(): AwakeningPlaybackState {
    return this.awakeningState;
  }

  /**
   * Preloads audio resources and warms Web Audio decoding cleanly if allowed
   * by the browser's autoplay policy, without forcing audible output when muted.
   */
  public preload(): void {
    if (this.disposed || typeof window === "undefined") return;
    if (!this.rawFetchPromise) {
      this.rawFetchPromise = fetch(this.src)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
    }
    if (!this.rawAwakeningFetchPromise) {
      this.rawAwakeningFetchPromise = fetch(this.awakeningSrc)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
    }

    if (this.enabled && !this.audioCtx) {
      try {
        if (this.ensureAudioContextInitialized()) {
          const ctx = this.audioCtx as AudioContext | null;
          if (ctx && ctx.state === "running") {
            this.isUnlocked = true;
          }
          if (!this.decodePromise) {
            this.decodePromise = this.loadAndDecodeTypingBuffer();
          }
          if (!this.decodeAwakeningPromise) {
            this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
          }
        }
      } catch {
        // Ignore browser autoplay restrictions prior to user gesture
      }
    }
  }

  private ensureAudioContextInitialized(): boolean {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      this.initFallbackPool();
      this.useFallback = true;
      return false;
    }

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.enabled ? 1 : 0,
        this.audioCtx.currentTime
      );
      this.masterGain.connect(this.audioCtx.destination);
    }
    return true;
  }

  /**
   * Unlocks and resumes the shared AudioContext inside a valid user interaction
   * (pointer, touch, or keyboard) when sound is globally enabled. Does not override explicit mute.
   */
  public async unlockFromUserGesture(): Promise<void> {
    if (this.disposed || !this.enabled) return;

    this.preload();

    try {
      const hasWebAudio = this.ensureAudioContextInitialized();
      if (!hasWebAudio || !this.audioCtx) {
        this.isUnlocked = true;
        return;
      }

      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }
      if (!this.enabled || this.disposed) return;

      this.isUnlocked = this.audioCtx.state === "running";

      if (this.masterGain) {
        this.masterGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
        this.masterGain.gain.setValueAtTime(1, this.audioCtx.currentTime);
      }

      if (!this.decodedBuffer && !this.decodePromise) {
        this.decodePromise = this.loadAndDecodeTypingBuffer();
      }
      if (!this.awakeningBuffer && !this.decodeAwakeningPromise) {
        this.decodeAwakeningPromise = this.loadAndDecodeAwakeningBuffer();
      }
    } catch {
      this.initFallbackPool();
      this.useFallback = true;
      this.isUnlocked = true;
    }
  }

  /**
   * Toggles the global audio preference inside a user gesture.
   * Muting immediately stops all active sounds and silences master gain.
   */
  public async setEnabledFromGesture(shouldEnable: boolean): Promise<boolean> {
    if (this.disposed) return false;

    this.enabled = shouldEnable;

    if (!shouldEnable) {
      this.stopActiveVoices();
      this.stopAwakeningImmediate();
      if (this.audioCtx && this.masterGain) {
        try {
          const now = this.audioCtx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(0, now);
        } catch {
          // Ignore gain error
        }
      }
      return false;
    }

    await this.unlockFromUserGesture();
    return this.enabled;
  }

  private async loadAndDecodeTypingBuffer(): Promise<AudioBuffer | null> {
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
      return decoded;
    } catch {
      this.initFallbackPool();
      this.useFallback = true;
      return null;
    }
  }

  private async loadAndDecodeAwakeningBuffer(): Promise<AudioBuffer | null> {
    try {
      this.preload();
      const raw = await this.rawAwakeningFetchPromise;
      if (!raw || !this.audioCtx || this.disposed) {
        return null;
      }
      const decoded = await this.audioCtx.decodeAudioData(raw.slice(0));
      if (this.disposed) return null;
      this.awakeningBuffer = decoded;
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
   * Triggers a single delicate key click synchronized with a revealed visible character.
   */
  public playKeyPress(): void {
    if (this.disposed || !this.enabled) return;

    const nowMs = performance.now();
    if (nowMs - this.lastPlayedAtMs < this.minIntervalMs) {
      return;
    }
    this.lastPlayedAtMs = nowMs;

    if (this.useFallback) {
      if (!this.isUnlocked) return;
      this.playFallbackVoice();
      return;
    }

    const ctx = this.audioCtx;
    const master = this.masterGain;
    const buffer = this.decodedBuffer;

    if (!ctx || !master || !buffer || ctx.state !== "running") {
      return;
    }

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
    } catch {
      // Never allow audio failures to interrupt storytelling
    }
  }

  /**
   * Starts the continuous 5-second combined energy-transfer & bouquet chime recording
   * at time zero inside the user's touch-and-hold / keyboard gesture if sound is enabled.
   */
  public beginAwakeningHoldFromGesture(): void {
    if (this.disposed || !this.enabled) {
      return;
    }

    if (this.awakeningState !== "idle") {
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

    this.preload();

    const hasWebAudio = this.ensureAudioContextInitialized();
    if (!hasWebAudio || !this.audioCtx || !this.masterGain) {
      this.isUnlocked = true;
      this.playAwakeningFallback();
      return;
    }

    const ctx = this.audioCtx;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.isUnlocked = true;
    this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
    this.masterGain.gain.setValueAtTime(1, ctx.currentTime);

    if (this.awakeningBuffer) {
      this.startAwakeningBufferSource(this.awakeningBuffer, 0, sessionId);
      return;
    }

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

      const elapsedSec = Math.max(0, (performance.now() - startedAtMs) / 1000);
      if (elapsedSec >= buffer.duration - 0.05) {
        this.awakeningState = "idle";
        return;
      }

      this.startAwakeningBufferSource(buffer, elapsedSec, sessionId);
    });
  }

  private startAwakeningBufferSource(
    buffer: AudioBuffer,
    offsetSec: number,
    sessionId: number
  ): void {
    const ctx = this.audioCtx;
    const master = this.masterGain;
    if (!ctx || !master || this.disposed || !this.enabled) return;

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

      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }

      source.start(now, Math.max(0, offsetSec));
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
   * succeeds. Ignored cleanly if activation has already been committed.
   */
  public cancelAwakeningHold(): void {
    if (this.disposed || this.awakeningState !== "holding") {
      return;
    }

    this.awakeningState = "idle";
    this.awakeningSessionId += 1;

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
    source: AudioBufferSourceNode,
    gain: GainNode,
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

  /** Immediately silences active key clicks (used on mute, skip, or replay reset). */
  public stopActiveVoices(): void {
    this.lastPlayedAtMs = 0;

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
      this.masterGain?.disconnect();
      if (this.audioCtx && this.audioCtx.state !== "closed") {
        void this.audioCtx.close().catch(() => {});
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
