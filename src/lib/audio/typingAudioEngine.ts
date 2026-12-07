export interface TypingAudioOptions {
  src?: string;
  baseVolume?: number;
  minIntervalMs?: number;
  maxTransientSec?: number;
}

const DEFAULT_SRC = "/audio/sfx/typing-key.mp3";
const DEFAULT_BASE_VOLUME = 0.12;
const DEFAULT_MIN_INTERVAL_MS = 32;
const DEFAULT_MAX_TRANSIENT_SEC = 0.14;
const MAX_CONCURRENT_VOICES = 3;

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
 * Reusable Web Audio API typing sound engine with HTMLAudio fallback.
 * Remains silent until explicitly enabled by a user gesture, preloads and trims
 * the key sample cleanly, rate-limits fast bursts, and never blocks or throws
 * if audio fails or is missing.
 */
export class TypingAudioEngine {
  private readonly src: string;
  private readonly baseVolume: number;
  private readonly minIntervalMs: number;
  private readonly maxTransientSec: number;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private decodedBuffer: AudioBuffer | null = null;
  private transientOffsetSec = 0;
  private rawFetchPromise: Promise<ArrayBuffer | null> | null = null;
  private decodePromise: Promise<AudioBuffer | null> | null = null;

  private activeVoices: Array<{
    source: AudioBufferSourceNode;
    gain: GainNode;
  }> = [];

  // Fallback HTMLAudio pool if Web Audio API cannot initialize/decode
  private fallbackPool: HTMLAudioElement[] | null = null;
  private fallbackCursor = 0;
  private useFallback = false;

  private enabled = false;
  private lastPlayedAtMs = 0;
  private lastRate = 1.0;
  private disposed = false;

  constructor(options: TypingAudioOptions = {}) {
    this.src = options.src ?? DEFAULT_SRC;
    this.baseVolume = options.baseVolume ?? DEFAULT_BASE_VOLUME;
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.maxTransientSec = options.maxTransientSec ?? DEFAULT_MAX_TRANSIENT_SEC;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /** Preloads the typing audio resource once in the background without autoplay. */
  public preload(): void {
    if (this.disposed || typeof window === "undefined") return;
    if (!this.rawFetchPromise) {
      this.rawFetchPromise = fetch(this.src)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
    }
  }

  /**
   * Must be invoked directly inside an interactive user gesture (click/keydown/tap)
   * when toggling sound on. Resumes AudioContext and ensures the buffer is decoded.
   */
  public async setEnabledFromGesture(shouldEnable: boolean): Promise<boolean> {
    if (this.disposed) return false;

    this.enabled = shouldEnable;

    if (!shouldEnable) {
      this.stopActiveVoices();
      return false;
    }

    this.preload();

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      this.initFallbackPool();
      this.useFallback = true;
      return true;
    }

    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.setValueAtTime(1, this.audioCtx.currentTime);
        this.masterGain.connect(this.audioCtx.destination);
      }

      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }

      if (this.masterGain) {
        this.masterGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
        this.masterGain.gain.setValueAtTime(1, this.audioCtx.currentTime);
      }

      if (!this.decodedBuffer && !this.decodePromise) {
        this.decodePromise = this.loadAndDecodeBuffer();
      }
      await this.decodePromise;
    } catch {
      this.initFallbackPool();
      this.useFallback = true;
    }

    return this.enabled;
  }

  private async loadAndDecodeBuffer(): Promise<AudioBuffer | null> {
    try {
      this.preload();
      const raw = await this.rawFetchPromise;
      if (!raw || !this.audioCtx || this.disposed) {
        return null;
      }
      // Clone buffer slice so decodeAudioData can take ownership safely across retries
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
    // Softly jitter playback rate within [0.96, 1.04] without repeating near-identical pitch
    let rate = 0.96 + Math.random() * 0.08;
    if (Math.abs(rate - this.lastRate) < 0.015) {
      rate = rate >= 1 ? 0.965 + Math.random() * 0.02 : 1.015 + Math.random() * 0.025;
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
      // Cap overlapping voices cleanly so fast passages never become loud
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
      const volumeJitter = 0.88 + Math.random() * 0.24; // ~0.105..0.145 around 0.12
      const peakGain = this.baseVolume * volumeJitter;

      const availableSec = Math.max(0.02, buffer.duration - this.transientOffsetSec);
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

  /** Clears transient state on replay while preserving the user's sound preference. */
  public resetForReplay(): void {
    this.stopActiveVoices();
  }

  public dispose(): void {
    this.disposed = true;
    this.enabled = false;
    this.stopActiveVoices();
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
    this.fallbackPool = null;
  }
}
