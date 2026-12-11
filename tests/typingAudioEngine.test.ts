import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  TypingAudioEngine,
  computeWritingProgressGain,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioDiagnosticEntry,
  type AudioParamLike,
  type GainNodeLike,
} from "../src/lib/audio/typingAudioEngine";
import {
  readStoredSoundEnabled,
  writeStoredSoundEnabled,
} from "../src/lib/audio/useSoundPreference";
import { findSafeNonInteractiveTarget } from "../src/lib/interaction/useAutomaticMockTouches";

function createFakeAudioParam(initial = 1): AudioParamLike & {
  ramps: Array<{ target: number; time: number }>;
  values: Array<{ value: number; time: number }>;
} {
  return {
    value: initial,
    ramps: [],
    values: [],
    setValueAtTime(value: number, time: number) {
      this.value = value;
      this.values.push({ value, time });
    },
    linearRampToValueAtTime(target: number, time: number) {
      this.value = target;
      this.ramps.push({ target, time });
    },
    exponentialRampToValueAtTime(target: number, time: number) {
      this.value = target;
      this.ramps.push({ target, time });
    },
    setTargetAtTime(target: number) {
      this.value = target;
    },
    cancelScheduledValues() {},
  };
}

class MockBuffer implements AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  private readonly channel: Float32Array;

  constructor(length = 44100, sampleRate = 44100, peakSample = 0.25) {
    this.sampleRate = sampleRate;
    this.length = length;
    this.duration = length / sampleRate;
    this.channel = new Float32Array(length);
    if (length > 10) {
      this.channel[5] = peakSample;
    }
  }

  getChannelData(channel = 0): Float32Array {
    void channel;
    return this.channel;
  }
}

class MockAudioBufferSource implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  loopStart?: number;
  loopEnd?: number;
  playbackRate = { value: 1 };
  onended: ((ev?: unknown) => void) | null = null;
  startedCalls: Array<{ when?: number; offset?: number; duration?: number }> = [];
  stoppedCalls: Array<number | undefined> = [];

  connect() {}
  disconnect() {}

  start(when?: number, offset?: number, duration?: number) {
    this.startedCalls.push({ when, offset, duration });
  }

  stop(when?: number) {
    this.stoppedCalls.push(when);
  }
}

class MockAudioContext implements AudioContextLike {
  state: "suspended" | "running" | "closed" | "interrupted" = "suspended";
  currentTime = 0;
  sampleRate = 44100;
  destination = {};
  masterGainNode: (GainNodeLike & { gain: ReturnType<typeof createFakeAudioParam> }) | null = null;
  gains: Array<GainNodeLike & { gain: ReturnType<typeof createFakeAudioParam> }> = [];
  sources: MockAudioBufferSource[] = [];
  resumeCalls = 0;
  private listeners = new Map<string, Set<() => void>>();
  private pendingResolve: (() => void) | null = null;
  private pendingReject: ((err: unknown) => void) | null = null;
  private autoResolve: boolean;

  constructor(autoResolve = false) {
    this.autoResolve = autoResolve;
  }

  addEventListener(type: string, cb: () => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }

  removeEventListener(type: string, cb: () => void) {
    this.listeners.get(type)?.delete(cb);
  }

  emitStateChange(nextState: MockAudioContext["state"]) {
    this.state = nextState;
    this.listeners.get("statechange")?.forEach((fn) => fn());
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.autoResolve) {
      this.state = "running";
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
    });
  }

  resolveResume() {
    this.state = "running";
    const r = this.pendingResolve;
    this.pendingResolve = null;
    this.pendingReject = null;
    r?.();
  }

  rejectResume(err = new Error("autoplay blocked")) {
    this.state = "suspended";
    const rej = this.pendingReject;
    this.pendingResolve = null;
    this.pendingReject = null;
    rej?.(err);
  }

  close() {
    this.state = "closed";
    return Promise.resolve();
  }

  createGain() {
    const node = {
      gain: createFakeAudioParam(1),
      connect() {},
      disconnect() {},
    };
    if (!this.masterGainNode) {
      this.masterGainNode = node;
    }
    this.gains.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    void channels;
    return new MockBuffer(length, sampleRate, 0);
  }

  createBufferSource() {
    const src = new MockAudioBufferSource();
    this.sources.push(src);
    return src;
  }

  async decodeAudioData(data: ArrayBuffer) {
    // Use byteLength hint: larger mock array -> 5s awakening buffer, small -> typing buffer
    if (data.byteLength > 1000) {
      return new MockBuffer(44100 * 5, 44100, 0.25);
    }
    return new MockBuffer(8820, 44100, 0.3);
  }
}

function createMockFetch() {
  return async (url: string) => ({
    ok: true,
    async arrayBuffer() {
      return new ArrayBuffer(url.includes("energy-transfer") ? 2048 : 256);
    },
  });
}

async function flushMicrotasks(ticks = 12) {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

test("first touch-and-hold on suspended AudioContext unlocks synchronously and preserves awakening clip without a second tap", async () => {
  let contextCount = 0;
  const mockCtx = new MockAudioContext(false);

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => {
      contextCount++;
      return mockCtx;
    },
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  assert.equal(contextCount, 1);
  assert.equal(engine.getContextState(), "suspended");
  assert.equal(engine.isAudioUnlocked(), false);

  // First touch down on the Stargazer while context is still suspended
  engine.beginAwakeningHoldFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
  });

  // Synchronous resume() + silent prime must happen immediately inside the gesture stack
  assert.equal(mockCtx.resumeCalls, 1);
  const primeSources = mockCtx.sources.filter(
    (s) => s.buffer?.length === 1 && s.startedCalls.length === 1
  );
  assert.equal(primeSources.length, 1);
  assert.equal(primeSources[0].buffer?.getChannelData(0)[0], 0);

  // Awakening source must NOT start while context is still suspended
  const audibleBeforeResume = mockCtx.sources.filter(
    (s) => (s.buffer?.length ?? 0) > 1 && s.startedCalls.length > 0
  );
  assert.equal(audibleBeforeResume.length, 0);

  // Now resolve the suspended resume() promise (no second tap!)
  mockCtx.resolveResume();
  await flushMicrotasks();

  assert.equal(engine.isAudioUnlocked(), true);
  assert.equal(contextCount, 1);

  const awakeningSources = mockCtx.sources.filter(
    (s) => s.buffer && s.buffer.duration >= 4.5 && s.startedCalls.length === 1
  );
  assert.equal(awakeningSources.length, 1);
  assert.equal(awakeningSources[0].loop, false);
  assert.equal(awakeningSources[0].playbackRate.value, 1);

  // Commit hold -> lifting finger afterwards MUST NOT cancel playback
  engine.commitAwakeningPlayback();
  engine.cancelAwakeningHold();
  assert.equal(awakeningSources[0].stoppedCalls.length, 0);
  assert.equal(engine.getAwakeningState(), "committed");

  engine.dispose();
});

test("early release before resume resolves cancels preserved awakening sound so it does not play late", async () => {
  const mockCtx = new MockAudioContext(false);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  engine.beginAwakeningHoldFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
  });

  // Visitor lifts finger early while resume() is still pending
  engine.cancelAwakeningHold();
  assert.equal(engine.getAwakeningState(), "idle");

  mockCtx.resolveResume();
  await flushMicrotasks();

  const awakeningSources = mockCtx.sources.filter(
    (s) => s.buffer && s.buffer.duration >= 4.5 && s.startedCalls.length > 0
  );
  assert.equal(awakeningSources.length, 0);

  engine.dispose();
});

test("pending typing sound is preserved across suspended unlock without bursting stale events", async () => {
  const mockCtx = new MockAudioContext(false);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  // First interaction triggers synchronous resume + character arrives right while suspended
  void engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "mouse",
    isTrusted: true,
  });

  engine.playKeyPress({ eventId: 2 });
  engine.playKeyPress({ eventId: 3 });

  mockCtx.resolveResume();
  await flushMicrotasks();

  const typingSources = mockCtx.sources.filter(
    (s) =>
      s.buffer &&
      s.buffer.length > 1 &&
      s.buffer.duration < 1 &&
      s.startedCalls.length === 1
  );
  assert.equal(typingSources.length, 1);

  engine.dispose();
});

test("rejected resume leaves unlocked false and permits clean retry on subsequent trusted gesture without duplicate context", async () => {
  let contexts = 0;
  const mockCtx = new MockAudioContext(false);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => {
      contexts++;
      return mockCtx;
    },
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  void engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
  });
  mockCtx.rejectResume();
  await flushMicrotasks();

  assert.equal(engine.isAudioUnlocked(), false);
  assert.equal(contexts, 1);

  // Next genuine user event retries cleanly on the same AudioContext
  void engine.unlockSyncFromGesture({
    eventId: 2,
    eventType: "pointerup",
    pointerType: "touch",
    isTrusted: true,
  });
  assert.equal(mockCtx.resumeCalls, 2);
  assert.equal(contexts, 1);

  mockCtx.resolveResume();
  await flushMicrotasks();
  assert.equal(engine.isAudioUnlocked(), true);

  engine.dispose();
});

test("explicit mute stops all active voices immediately and blocks later unlocks until unmuted", async () => {
  const mockCtx = new MockAudioContext(true);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();
  await engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "mouse",
    isTrusted: true,
  });

  engine.beginAwakeningHoldFromGesture({
    eventId: 2,
    eventType: "pointerdown",
    pointerType: "mouse",
    isTrusted: true,
  });
  await flushMicrotasks();

  const startedAwakening = mockCtx.sources.filter(
    (s) => s.buffer && s.buffer.duration >= 4.5 && s.startedCalls.length === 1
  );
  assert.equal(startedAwakening.length, 1);

  // Muting immediately stops awakening audio and zeros master gain
  await engine.setEnabledFromGesture(false);
  assert.equal(startedAwakening[0].stoppedCalls.length, 1);
  assert.equal(mockCtx.masterGainNode?.gain.value, 0);
  assert.equal(engine.isMuted(), true);

  // Subsequent unlocks / typing requests must NOT override explicit mute
  await engine.unlockSyncFromGesture({
    eventId: 3,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
  });
  engine.playKeyPress({ eventId: 4 });
  assert.equal(engine.isMuted(), true);

  // Replay resets voices cleanly without changing sound preference
  engine.resetForReplay();
  assert.equal(engine.isMuted(), true);

  engine.dispose();
});

test("mock-touch dispatch with isTrusted=false attempts unlock cleanly without falsely reporting unlocked while suspended", async () => {
  const mockCtx = new MockAudioContext(false);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  // Simulated touch 1/2 (browser keeps context suspended because isTrusted is false)
  const p1 = engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: false,
    mockTouchStep: "1/2",
    clientX: 195,
    clientY: 422,
    targetElement: "section",
  });

  // Simulated browser behavior: resume resolves, yet policy left ctx.state === "suspended"
  mockCtx.rejectResume(new Error("NotAllowedError: user gesture required"));
  const unlocked1 = await p1;
  assert.equal(mockCtx.resumeCalls, 1);
  assert.equal(unlocked1, false);
  assert.equal(engine.isAudioUnlocked(), false);

  // Simulated touch 2/2 follows ~250ms later
  const p2 = engine.unlockSyncFromGesture({
    eventId: 2,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: false,
    mockTouchStep: "2/2",
    clientX: 195,
    clientY: 422,
    targetElement: "section",
  });

  mockCtx.rejectResume(new Error("NotAllowedError: user gesture required"));
  const unlocked2 = await p2;
  assert.equal(mockCtx.resumeCalls, 2);
  assert.equal(unlocked2, false);
  assert.equal(engine.isAudioUnlocked(), false);

  engine.dispose();
});

test("findSafeNonInteractiveTarget redirects interactive button hits to a safe container or document.body", () => {
  const body = { matches: () => false } as unknown as Element;
  const safeSection = {
    matches: () => false,
  } as unknown as Element;
  const buttonEl = {
    closest(selector: string) {
      if (selector.includes("button")) return buttonEl;
      if (selector.includes("section")) return safeSection;
      return null;
    },
  } as unknown as Element;
  const paragraphEl = {
    closest() {
      return null;
    },
  } as unknown as Element;

  const fakeDoc = { body } as unknown as Document;

  assert.equal(findSafeNonInteractiveTarget(buttonEl, fakeDoc), safeSection);
  assert.equal(findSafeNonInteractiveTarget(paragraphEl, fakeDoc), paragraphEl);
  assert.equal(findSafeNonInteractiveTarget(null, fakeDoc), body);
});

test("repeated playKeyPress calls create fresh AudioBufferSourceNodes and clean up onended", async () => {
  const mockCtx = new MockAudioContext(true);
  const diag: AudioDiagnosticEntry[] = [];
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  await engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "mouse",
    isTrusted: true,
  });
  await flushMicrotasks();

  engine.playKeyPress({ eventId: 10 });
  engine.playKeyPress({ eventId: 11 });
  engine.playKeyPress({ eventId: 12 });

  const keySources = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && (s.buffer?.length ?? 0) === 8820
  );
  assert.equal(keySources.length, 3);
  assert.notEqual(keySources[0], keySources[1]);
  assert.notEqual(keySources[1], keySources[2]);
  assert.equal(engine.getMasterGainValue(), 1);

  keySources.forEach((src) => src.onended?.());
  const endedDiags = diag.filter((d) => d.sourceLifecycle === "ended");
  assert.equal(endedDiags.length, 3);
  assert.equal(endedDiags[0].outcome, "completed");

  engine.dispose();
});

test("stalled untrusted mock-touch resume does not block subsequent trusted gesture from calling ctx.resume()", async () => {
  const mockCtx = new MockAudioContext(false);
  const diag: AudioDiagnosticEntry[] = [];
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  // Untrusted mock touch leaves resume() pending without settling yet
  void engine.unlockSyncFromGesture({
    eventId: 1,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: false,
    mockTouchStep: "1/2",
  });
  assert.equal(mockCtx.resumeCalls, 1);
  assert.equal(engine.isAudioUnlocked(), false);

  // Real trusted user tap arrives before mock resume settles and MUST call ctx.resume() synchronously
  const trustedUnlockPromise = engine.unlockSyncFromGesture({
    eventId: 2,
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
  });
  assert.equal(mockCtx.resumeCalls, 2);

  engine.playKeyPress({ eventId: 3 });
  mockCtx.resolveResume();
  const unlocked = await trustedUnlockPromise;
  await flushMicrotasks();

  assert.equal(unlocked, true);
  assert.equal(engine.isAudioUnlocked(), true);
  const playedKeys = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && (s.buffer?.length ?? 0) === 8820
  );
  assert.equal(playedKeys.length, 1);
  assert.ok(
    diag.some((d) => d.triggerSource === "touch" && d.isTrusted && d.resumeCalled)
  );

  engine.dispose();
});

test("transient fetch and decode failures recover cleanly on subsequent retries without locking fallback", async () => {
  const mockCtx = new MockAudioContext(true);
  let typingFetchAttempts = 0;
  let typingDecodeAttempts = 0;

  mockCtx.decodeAudioData = async (data: ArrayBuffer) => {
    if (data.byteLength <= 1000) {
      typingDecodeAttempts++;
      if (typingDecodeAttempts === 1) {
        throw new Error("transient decode failure");
      }
      return new MockBuffer(8820, 44100, 0.25);
    }
    return new MockBuffer(44100 * 5, 44100, 0.25);
  };

  const flakyFetch = async (url: string) => {
    if (url.includes("typing-key")) {
      typingFetchAttempts++;
      if (typingFetchAttempts === 1) {
        return {
          ok: false,
          async arrayBuffer() {
            return new ArrayBuffer(0);
          },
        };
      }
    }
    return {
      ok: true,
      async arrayBuffer() {
        return new ArrayBuffer(url.includes("energy-transfer") ? 2048 : 256);
      },
    };
  };

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    audioContextFactory: () => mockCtx,
    fetchImpl: flakyFetch,
  });

  // First unlock attempt hits HTTP !res.ok; buffer stays undecoded
  await engine.unlockSyncFromGesture({ eventId: 1, isTrusted: true });
  await flushMicrotasks();
  assert.equal(typingFetchAttempts, 1);

  // Second playKeyPress retries fetch, hits decode error #1, should NOT permanently lock fallback
  engine.playKeyPress({ eventId: 2 });
  await flushMicrotasks();
  assert.equal(typingFetchAttempts, 2);
  assert.equal(typingDecodeAttempts, 1);

  // Third playKeyPress retries decode and succeeds with a real AudioBufferSourceNode
  engine.playKeyPress({ eventId: 3 });
  await flushMicrotasks();
  assert.equal(typingDecodeAttempts, 2);

  const startedKeys = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && (s.buffer?.length ?? 0) === 8820
  );
  assert.equal(startedKeys.length, 1);

  engine.dispose();
});

test("interrupted/suspended statechange and visibilitychange restore unlock, clear silent prime, restore masterGain, and prevent duplicate awakening sources", async () => {
  const mockCtx = new MockAudioContext(false);
  const diag: AudioDiagnosticEntry[] = [];
  const awakeningFetchControl: {
    resolve?: (res: { ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }) => void;
  } = {};

  const controlledFetch = async (url: string) => {
    if (url.includes("energy-transfer")) {
      return new Promise<{ ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }>(
        (resolve) => {
          awakeningFetchControl.resolve = resolve;
        }
      );
    }
    return {
      ok: true,
      async arrayBuffer() {
        return new ArrayBuffer(256);
      },
    };
  };

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => mockCtx,
    fetchImpl: controlledFetch,
  });

  // First unlock runs cleanly
  const unlock1 = engine.unlockSyncFromGesture({ eventId: 1, isTrusted: true });
  mockCtx.resolveResume();
  await unlock1;
  await flushMicrotasks();
  assert.equal(engine.isAudioUnlocked(), true);

  // Simulate OS interruption followed by visibility backgrounding & return while suspended
  mockCtx.emitStateChange("interrupted");
  assert.equal(engine.isAudioUnlocked(), false);
  engine.handleVisibilityChange(true);
  mockCtx.state = "suspended";
  engine.handleVisibilityChange(false);
  assert.equal(engine.isAudioUnlocked(), false);

  // Second gesture unlocks again, re-primes, and starts awakening hold while awakening fetch is still pending
  const unlock2 = engine.unlockSyncFromGesture({ eventId: 2, isTrusted: true });
  mockCtx.resolveResume();
  await unlock2;
  assert.equal(engine.isAudioUnlocked(), true);
  assert.equal(engine.getMasterGainValue(), 1);

  engine.beginAwakeningHoldFromGesture({
    eventId: 3,
    pointerType: "touch",
    triggerSource: "touch",
    isTrusted: true,
  });
  // Simulated statechange:running while awakening decode is pending must not spawn duplicate nodes
  mockCtx.emitStateChange("running");
  assert.ok(awakeningFetchControl.resolve);
  awakeningFetchControl.resolve({
    ok: true,
    async arrayBuffer() {
      return new ArrayBuffer(2048);
    },
  });
  await flushMicrotasks();

  const awakeningSources = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && (s.buffer?.duration ?? 0) >= 4.9
  );
  assert.equal(awakeningSources.length, 1);
  assert.ok(diag.some((d) => d.lifecycleEvent === "statechange:interrupted"));
  assert.ok(diag.some((d) => d.lifecycleEvent === "visibilitychange:hidden"));
  assert.ok(diag.some((d) => d.lifecycleEvent === "visibilitychange:visible"));

  // Replay cleans up cleanly
  engine.resetForReplay();
  assert.equal(awakeningSources[0].stoppedCalls.length, 1);

  engine.dispose();
});

test("stale queued typing requests expire instead of bursting and sound preference defaults ON with explicit mute persistence", async () => {
  const mockCtx = new MockAudioContext(false);
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    minIntervalMs: 0,
    audioContextFactory: () => mockCtx,
    fetchImpl: createMockFetch(),
  });

  // Mock performance.now progression cleanly without real sleep timers
  const originalNow = performance.now.bind(performance);
  let fakeNow = 1000;
  performance.now = () => fakeNow;

  try {
    engine.playKeyPress({ eventId: 1 });
    // Advance > 220ms before unlock completes
    fakeNow = 1400;
    const unlockPromise = engine.unlockSyncFromGesture({
      eventId: 2,
      isTrusted: true,
    });
    mockCtx.resolveResume();
    await unlockPromise;
    await flushMicrotasks();

    const playedKeys = mockCtx.sources.filter(
      (s) => s.startedCalls.length === 1 && (s.buffer?.length ?? 0) === 8820
    );
    assert.equal(playedKeys.length, 0);
  } finally {
    performance.now = originalNow;
    engine.dispose();
  }

  // Test sound preference defaults ON and persists explicit mute across visits
  const store = new Map<string, string>();
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    },
    dispatchEvent: () => true,
  };

  try {
    assert.equal(readStoredSoundEnabled(), true);
    writeStoredSoundEnabled(false);
    assert.equal(readStoredSoundEnabled(), false);
    writeStoredSoundEnabled(true);
    assert.equal(readStoredSoundEnabled(), true);
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test("cinematic SFX cues preload once, sustain loopable bouquet shimmer through completion, reuse same buffer at lower gain for letter, and clean up nodes", async () => {
  const fetchCounts = new Map<string, number>();
  const decodeCounts = { shimmer: 0 };
  const mockCtx = new MockAudioContext(true);
  mockCtx.decodeAudioData = async (data: ArrayBuffer) => {
    if (data.byteLength === 4096) {
      decodeCounts.shimmer++;
      // Match our ~8.88s seamless loopable bouquet shimmer asset
      return new MockBuffer(Math.round(44100 * 8.88), 44100, 0.25);
    }
    if (data.byteLength === 1536) {
      // Burst buffer with ~20ms leading silence before transient
      const buf = new MockBuffer(Math.round(44100 * 1.44), 44100, 0);
      const ch = buf.getChannelData(0);
      ch[Math.round(44100 * 0.02)] = 0.25;
      return buf;
    }
    if (data.byteLength === 1280) {
      return new MockBuffer(Math.round(44100 * 1.33), 44100, 0.25);
    }
    if (data.byteLength > 1000) {
      return new MockBuffer(44100 * 5, 44100, 0.25);
    }
    return new MockBuffer(8820, 44100, 0.3);
  };

  const countingFetch = async (url: string) => {
    fetchCounts.set(url, (fetchCounts.get(url) ?? 0) + 1);
    const size = url.includes("bouquet-message-reveal")
      ? 4096
      : url.includes("heart-firework-burst")
        ? 1536
        : url.includes("heart-firework-launch")
          ? 1280
          : url.includes("energy-transfer")
            ? 2048
            : 256;
    return {
      ok: true,
      async arrayBuffer() {
        return new ArrayBuffer(size);
      },
    };
  };

  const diag: AudioDiagnosticEntry[] = [];
  const engine = new TypingAudioEngine({
    initialEnabled: true,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => mockCtx,
    fetchImpl: countingFetch,
  });

  await engine.unlockSyncFromGesture({ eventId: 1, isTrusted: true });
  engine.preloadSfxCues(["bouquet-reveal", "heart-launch", "heart-burst"]);
  await flushMicrotasks();

  // 1. Bouquet message reveal plays once with seamless interior looping so it sustains through Signature
  engine.playSfxCue("bouquet-reveal", { dedupKey: "run-0" });
  engine.playSfxCue("bouquet-reveal", { dedupKey: "run-0" }); // StrictMode/duplicate prevented
  const bouquetSources = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 8.88) < 0.05
  );
  assert.equal(bouquetSources.length, 1);
  assert.equal(bouquetSources[0].loop, true);
  assert.equal(bouquetSources[0].loopStart, 3.525);
  assert.equal(bouquetSources[0].loopEnd, 8.325);
  assert.equal(bouquetSources[0].startedCalls[0]?.duration, undefined);

  // Graceful fade-out on actual bouquet completion (~680ms)
  engine.fadeOutSfxCue("bouquet-reveal", 0.68);
  assert.equal(bouquetSources[0].stoppedCalls.length, 1);
  assert.ok((bouquetSources[0].stoppedCalls[0] ?? 0) >= 0.68);
  bouquetSources[0].onended?.();
  assert.ok(
    diag.some(
      (d) =>
        d.assetName === "bouquet-message-reveal.mp3" &&
        d.sourceLifecycle === "ended"
    )
  );

  // 2. Heart activation triggers launch once; firework burst aligns past encoder padding
  engine.stopSfxCue("bouquet-reveal");
  engine.playSfxCue("heart-launch", {
    triggerSource: "pointer",
    isTrusted: true,
    dedupKey: "run-0",
  });
  engine.playSfxCue("heart-launch", {
    triggerSource: "pointer",
    isTrusted: true,
    dedupKey: "run-0",
  });
  const launchSources = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 1.33) < 0.02
  );
  assert.equal(launchSources.length, 1);

  engine.playSfxCue("heart-burst", {
    triggerSource: "lifecycle",
    dedupKey: "run-0",
  });
  const burstSources = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 1.44) < 0.02
  );
  assert.equal(burstSources.length, 1);
  assert.ok((burstSources[0].startedCalls[0]?.offset ?? 0) >= 0.015);
  assert.ok((burstSources[0].startedCalls[0]?.offset ?? 0) <= 0.032);

  // 3. Anniversary letter reuses EXACT same decoded buffer at 50-65% lower gain & stops cleanly on completion
  engine.playSfxCue("letter-reveal", { dedupKey: "run-0" });
  engine.playSfxCue("letter-reveal", { dedupKey: "run-0" }); // No duplicate on scroll/remount
  const allShimmerSourcesAfterLetter = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 8.88) < 0.05
  );
  assert.equal(allShimmerSourcesAfterLetter.length, 2);
  assert.equal(allShimmerSourcesAfterLetter[1].buffer, bouquetSources[0].buffer);
  assert.equal(allShimmerSourcesAfterLetter[1].loop, true);

  const bouquetStartDiag = diag.find(
    (d) =>
      d.detail?.cueId === "bouquet-reveal" && d.sourceLifecycle === "started"
  );
  const letterStartDiag = diag.find(
    (d) => d.detail?.cueId === "letter-reveal" && d.sourceLifecycle === "started"
  );
  assert.ok(bouquetStartDiag?.individualGain && letterStartDiag?.individualGain);
  const ratio =
    (letterStartDiag.individualGain ?? 0) /
    (bouquetStartDiag.individualGain ?? 1);
  assert.ok(ratio >= 0.5 && ratio <= 0.65, `letter/bouquet ratio=${ratio}`);

  engine.fadeOutSfxCue("letter-reveal", 0.72);
  assert.equal(allShimmerSourcesAfterLetter[1].stoppedCalls.length, 1);

  // 4. Replay stops lingering voices, allows fresh run-1 cues, and NEVER re-fetches or re-decodes cached assets
  engine.resetForReplay();
  assert.equal(launchSources[0].stoppedCalls.length, 1);
  assert.equal(burstSources[0].stoppedCalls.length, 1);
  engine.preloadSfxCues(["bouquet-reveal", "heart-launch", "heart-burst"]);
  await flushMicrotasks();

  assert.equal(fetchCounts.get("/audio/sfx/bouquet-message-reveal.mp3"), 1);
  assert.equal(decodeCounts.shimmer, 1);
  assert.equal(fetchCounts.get("/audio/sfx/heart-firework-launch.mp3"), 1);
  assert.equal(fetchCounts.get("/audio/sfx/heart-firework-burst.mp3"), 1);

  engine.playSfxCue("bouquet-reveal", { dedupKey: "run-1" });
  const shimmersAfterReplay = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 8.88) < 0.05
  );
  assert.equal(shimmersAfterReplay.length, 3);

  engine.dispose();
});

test("cinematic SFX cues honor mute/unmute, stop immediately on visibility/mute, and flush non-stale cues on resume", async () => {
  const mockCtx = new MockAudioContext(false);
  mockCtx.decodeAudioData = async (data: ArrayBuffer) => {
    if (data.byteLength === 4096) {
      return new MockBuffer(Math.round(44100 * 8.88), 44100, 0.25);
    }
    if (data.byteLength === 1536) {
      return new MockBuffer(Math.round(44100 * 1.44), 44100, 0.25);
    }
    if (data.byteLength === 1280) {
      return new MockBuffer(Math.round(44100 * 1.33), 44100, 0.25);
    }
    return new MockBuffer(8820, 44100, 0.3);
  };

  const cinematicFetch = async (url: string) => ({
    ok: true,
    async arrayBuffer() {
      const len = url.includes("bouquet-message-reveal")
        ? 4096
        : url.includes("heart-firework-burst")
          ? 1536
          : url.includes("heart-firework-launch")
            ? 1280
            : 256;
      return new ArrayBuffer(len);
    },
  });

  const engine = new TypingAudioEngine({
    initialEnabled: false,
    audioContextFactory: () => mockCtx,
    fetchImpl: cinematicFetch,
  });

  // When muted, NO cinematic SFX may queue or play
  engine.playSfxCue("bouquet-reveal", { dedupKey: "muted-run" });
  engine.playSfxCue("heart-launch", { dedupKey: "muted-run" });
  engine.playSfxCue("heart-burst", { dedupKey: "muted-run" });
  await flushMicrotasks();
  assert.equal(mockCtx.sources.length, 0);

  // Unmute via gesture unlocks and permits subsequent cues
  const unmutePromise = engine.setEnabledFromGesture(true, {
    eventId: 10,
    isTrusted: true,
  });
  mockCtx.resolveResume();
  await unmutePromise;
  engine.preloadSfxCues(["bouquet-reveal", "heart-launch", "heart-burst"]);
  await flushMicrotasks();

  engine.playSfxCue("bouquet-reveal", { dedupKey: "unmuted-run" });
  const activeBouquet = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 8.88) < 0.05
  );
  assert.equal(activeBouquet.length, 1);
  assert.equal(engine.getMasterGainValue(), 1);

  // Transitioning straight to letter-reveal stops bouquet-reveal cleanly without overlap
  engine.playSfxCue("letter-reveal", { dedupKey: "unmuted-run" });
  assert.equal(activeBouquet[0].stoppedCalls.length, 1);
  const activeLetter = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 8.88) < 0.05
  );
  assert.equal(activeLetter.length, 2);

  // Muting mid-playback stops active looping SFX immediately and zeros master gain
  await engine.setEnabledFromGesture(false, { eventId: 11, isTrusted: true });
  assert.equal(activeLetter[1].stoppedCalls.length, 1);
  assert.equal(engine.getMasterGainValue(), 0);

  // Unmute & simulate context recovery (suspended -> running) flushing queued heart-launch
  const unmuteAgain = engine.setEnabledFromGesture(true, {
    eventId: 12,
    isTrusted: true,
  });
  mockCtx.resolveResume();
  await unmuteAgain;

  mockCtx.emitStateChange("suspended");
  assert.equal(engine.isAudioUnlocked(), false);

  engine.playSfxCue("heart-launch", {
    triggerSource: "pointer",
    isTrusted: true,
    dedupKey: "recover-run",
  });
  const unlockRecover = engine.unlockSyncFromGesture({
    eventId: 13,
    isTrusted: true,
  });
  mockCtx.resolveResume();
  await unlockRecover;
  await flushMicrotasks();

  const recoveredLaunches = mockCtx.sources.filter(
    (s) =>
      s.startedCalls.length === 1 &&
      Math.abs((s.buffer?.duration ?? 0) - 1.33) < 0.02
  );
  assert.equal(recoveredLaunches.length, 1);

  // Going background stops active SFX cleanly without leaving dangling sources
  engine.handleVisibilityChange(true);
  assert.equal(recoveredLaunches[0].stoppedCalls.length, 1);

  engine.dispose();
});

test("optimized SFX assets exist as valid compact MP3s in public/audio/sfx with originals preserved", () => {
  const repoRoot = process.cwd();
  const expectedFiles = [
    "bouquet-message-reveal.mp3",
    "heart-firework-launch.mp3",
    "heart-firework-burst.mp3",
  ];

  for (const name of expectedFiles) {
    const publicPath = path.join(repoRoot, "public", "audio", "sfx", name);
    const origPath = path.join(repoRoot, "assets", "audio-originals", name);

    assert.equal(fs.existsSync(publicPath), true, `${name} must exist in public/audio/sfx`);
    assert.equal(fs.existsSync(origPath), true, `${name} original must be preserved in assets/audio-originals`);

    const stat = fs.statSync(publicPath);
    assert.ok(stat.size > 10_000, `${name} should not be empty (${stat.size}B)`);
    assert.ok(stat.size < 250_000, `${name} should remain optimized and compact (${stat.size}B)`);

    // Must not start with RIFF WAV header in public/audio/sfx
    const header = fs.readFileSync(publicPath).subarray(0, 4).toString("ascii");
    assert.notEqual(header, "RIFF", `${name} in public/audio/sfx must be MP3, not RIFF WAV`);
  }
});

test("follow-up pointerup/touchend/click phases retry ctx.resume() synchronously when pointerdown stays suspended, persisting through cosmic handoff to playKeyPress", async () => {
  const mockCtx = new MockAudioContext(false);
  const diag: AudioDiagnosticEntry[] = [];
  let contextCount = 0;

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    diagnosticsEnabled: true,
    onDiagnostic: (entry) => diag.push(entry),
    audioContextFactory: () => {
      contextCount++;
      return mockCtx;
    },
    fetchImpl: createMockFetch(),
  });

  engine.preload();
  await flushMicrotasks();

  // Phase 1: pointerdown starts resume() synchronously (stays pending / suspended)
  void engine.unlockSyncFromGesture({
    eventId: 101,
    triggerSource: "cosmic-prelude",
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
    isPrimary: true,
  });
  assert.equal(mockCtx.resumeCalls, 1);
  assert.equal(engine.isAudioUnlocked(), false);

  // Phase 2: pointerup arrives while first resume is still pending -> must NOT be skipped!
  const unlockPromise = engine.unlockSyncFromGesture({
    eventId: 102,
    triggerSource: "cosmic-prelude",
    eventType: "pointerup",
    pointerType: "touch",
    isTrusted: true,
    isPrimary: true,
  });
  assert.equal(mockCtx.resumeCalls, 2);
  mockCtx.resolveResume();
  const unlocked = await unlockPromise;

  assert.equal(unlocked, true);
  assert.equal(contextCount, 1);
  assert.equal(engine.isAudioUnlocked(), true);

  const snap = engine.getDiagnosticSnapshot();
  assert.equal(snap.contextIdentity, 1);
  assert.equal(snap.lastResumeEventType, "pointerup");
  assert.equal(snap.masterGainValue, 1);

  engine.logLifecycleCheckpoint("cosmic-prelude:handoff");
  engine.playKeyPress({ triggerSource: "typewriter" });
  await flushMicrotasks();

  const keyDiag = diag.find(
    (d) => d.assetName === "typing-key.mp3" && d.outcome === "accepted" && d.sourceStarted
  );
  assert.ok(keyDiag, "expected accepted typing-key diagnostic after 18s cosmic handoff");
  assert.equal(keyDiag.bufferDecoded, true);
  assert.equal(keyDiag.freshSourceCreated, true);
  assert.equal(keyDiag.sourceStarted, true);
  assert.equal(keyDiag.masterGain, 1);
  engine.dispose();
});

test("rejected resume on first trusted gesture leaves context locked and allows same-context retry recovery", async () => {
  const mockCtx = new MockAudioContext(false);
  let contextCount = 0;

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => {
      contextCount++;
      return mockCtx;
    },
    fetchImpl: createMockFetch(),
  });

  const firstAttempt = engine.unlockSyncFromGesture({
    eventId: 201,
    triggerSource: "cosmic-prelude",
    eventType: "pointerdown",
    pointerType: "touch",
    isTrusted: true,
    isPrimary: true,
  });
  mockCtx.rejectResume(new Error("NotAllowedError: gesture expired"));
  assert.equal(await firstAttempt, false);
  assert.equal(engine.isAudioUnlocked(), false);

  const secondPromise = engine.unlockSyncFromGesture({
    eventId: 202,
    triggerSource: "cosmic-prelude",
    eventType: "click",
    pointerType: "mouse",
    isTrusted: true,
    isPrimary: true,
  });
  mockCtx.resolveResume();
  const secondAttempt = await secondPromise;
  assert.equal(secondAttempt, true);
  assert.equal(engine.isAudioUnlocked(), true);
  assert.equal(contextCount, 1);
  engine.dispose();
});

test("letter-reveal writing audio attenuates smoothly with progress, stops at 100%, respects mute, and resets on replay", async () => {
  // 1. Pure attenuation curve monotonically softens and hits 0 at completion
  const g0 = computeWritingProgressGain(0.15, 0);
  const g20 = computeWritingProgressGain(0.15, 0.2);
  const g40 = computeWritingProgressGain(0.15, 0.4);
  const g60 = computeWritingProgressGain(0.15, 0.6);
  const g80 = computeWritingProgressGain(0.15, 0.8);
  const g95 = computeWritingProgressGain(0.15, 0.95);
  const g100 = computeWritingProgressGain(0.15, 1);
  assert.equal(g0, 0.15);
  assert.ok(g20 < g0 && g40 < g20 && g60 < g40 && g80 < g60 && g95 < g80);
  assert.ok(g95 < 0.005);
  assert.equal(g100, 0);

  // 2. Engine updates GainNode smoothly via setSfxCueProgress and restores on replay
  const mockCtx = new MockAudioContext(true);
  mockCtx.decodeAudioData = async () =>
    new MockBuffer(Math.round(44100 * 8.88), 44100, 0.25);

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => mockCtx,
    fetchImpl: async () => ({
      ok: true,
      async arrayBuffer() {
        return new ArrayBuffer(4096);
      },
    }),
  });

  await engine.unlockSyncFromGesture({ eventId: 301, isTrusted: true });
  engine.preloadSfxCues(["letter-reveal"]);
  await flushMicrotasks();

  engine.playSfxCue("letter-reveal", {
    triggerSource: "lifecycle",
    dedupKey: "letter-reveal-0-0",
    progress: 0,
  });

  assert.equal(mockCtx.gains.length >= 2, true);
  const voiceGain = mockCtx.gains[mockCtx.gains.length - 1];
  const voiceSource = mockCtx.sources[mockCtx.sources.length - 1];
  assert.equal(voiceSource.startedCalls.length, 1);

  mockCtx.currentTime = 0.5;
  engine.setSfxCueProgress("letter-reveal", 0.4);
  const midGain = voiceGain.gain.value;
  assert.ok(Math.abs(midGain - g40) < 0.002);

  engine.setSfxCueProgress("letter-reveal", 0.85);
  const lateGain = voiceGain.gain.value;
  assert.ok(lateGain < midGain);

  // Reaching 1.0 fades smoothly to silence and stops the source
  engine.setSfxCueProgress("letter-reveal", 1);
  assert.equal(voiceSource.stoppedCalls.length, 1);
  assert.equal(voiceGain.gain.value <= 0.0002, true);

  // Replay clears previous cue and starts a fresh source back at initial 0% volume
  engine.resetForReplay();
  mockCtx.currentTime = 1.2;
  engine.playSfxCue("letter-reveal", {
    triggerSource: "lifecycle",
    dedupKey: "letter-reveal-0-1",
    progress: 0,
  });
  const replayGain = mockCtx.gains[mockCtx.gains.length - 1];
  const replaySource = mockCtx.sources[mockCtx.sources.length - 1];
  assert.notEqual(replaySource, voiceSource);
  assert.equal(replaySource.startedCalls.length, 1);
  assert.ok(Math.abs(replayGain.gain.value - 0.15) < 0.002);

  // Explicit mute silences immediately and progress updates never unmute
  await engine.setEnabledFromGesture(false, { isTrusted: true });
  engine.setSfxCueProgress("letter-reveal", 0.1);
  assert.equal(engine.isEnabled(), false);
  assert.equal(engine.getMasterGainValue(), 0);

  engine.dispose();
});

test("cosmic prelude audio assets exist as compact MP3s with originals untouched, and cues synchronize without duplication or leak", async () => {
  const repoRoot = process.cwd();
  const pairs = [
    { out: "cosmic-activation.mp3", orig: "activation_sound_space.mp3", maxBytes: 80_000 },
    { out: "cosmic-impact.mp3", orig: "space_impact.mp3", maxBytes: 150_000 },
    { out: "cosmic-ambience.mp3", orig: "space_sound.mp3", maxBytes: 600_000 },
  ];

  for (const p of pairs) {
    const pubPath = path.join(repoRoot, "public", "audio", "sfx", p.out);
    const origPath = path.join(repoRoot, "assets", "audio-originals", p.orig);
    assert.equal(fs.existsSync(pubPath), true, `${p.out} must exist in public/audio/sfx`);
    assert.equal(fs.existsSync(origPath), true, `${p.orig} original must be preserved`);

    const stat = fs.statSync(pubPath);
    assert.ok(stat.size > 10_000 && stat.size < p.maxBytes, `${p.out} size=${stat.size}`);
    const header = fs.readFileSync(pubPath).subarray(0, 4).toString("ascii");
    assert.notEqual(header, "RIFF", `${p.out} must be encoded as MP3`);
  }

  // Confirm updated Stargazer hold copy & Cosmic delayed hint copy
  const storySrc = fs.readFileSync(path.join(repoRoot, "src", "config", "story.ts"), "utf8");
  assert.ok(storySrc.includes("Hold for a moment, and watch something beautiful bloom."));
  const preludeSrc = fs.readFileSync(path.join(repoRoot, "src", "components", "storytelling", "CosmicPrelude.tsx"), "utf8");
  assert.ok(preludeSrc.includes("A little touch, and the stars will find each other."));

  // Audio playback lifecycle on single interaction -> impact ducking -> silence fadeout -> clean stop
  const mockCtx = new MockAudioContext(false);
  mockCtx.decodeAudioData = async (data: ArrayBuffer) => {
    if (data.byteLength === 512) return new MockBuffer(Math.round(44100 * 0.86), 44100, 0.25);
    if (data.byteLength === 4096) return new MockBuffer(Math.round(44100 * 18.5), 44100, 0.25);
    if (data.byteLength === 1024) return new MockBuffer(Math.round(44100 * 2.9), 44100, 0.25);
    return new MockBuffer(8820, 44100, 0.3);
  };

  const engine = new TypingAudioEngine({
    initialEnabled: true,
    audioContextFactory: () => mockCtx,
    fetchImpl: async (url: string) => ({
      ok: true,
      async arrayBuffer() {
        const len = url.includes("cosmic-activation")
          ? 512
          : url.includes("cosmic-ambience")
            ? 4096
            : url.includes("cosmic-impact")
              ? 1024
              : 256;
        return new ArrayBuffer(len);
      },
    }),
  });

  engine.preloadSfxCues(["cosmic-activation", "cosmic-ambience", "cosmic-impact"]);
  const unlockPromise = engine.unlockSyncFromGesture({
    eventId: 501,
    triggerSource: "cosmic-prelude",
    isTrusted: true,
    isPrimary: true,
    eventType: "pointerdown",
    pointerType: "touch",
  });
  engine.preloadSfxCues(["cosmic-activation", "cosmic-ambience", "cosmic-impact"]);

  // Requested synchronously right on activation while context was still suspended
  engine.playSfxCue("cosmic-activation", {
    triggerSource: "cosmic-prelude",
    isTrusted: true,
    dedupKey: "cosmic-run-0",
  });
  engine.playSfxCue("cosmic-ambience", {
    triggerSource: "cosmic-prelude",
    isTrusted: true,
    dedupKey: "cosmic-run-0",
  });
  // Rapid duplicate tap prevented
  engine.playSfxCue("cosmic-activation", {
    triggerSource: "cosmic-prelude",
    isTrusted: true,
    dedupKey: "cosmic-run-0",
  });

  mockCtx.resolveResume();
  await unlockPromise;
  await flushMicrotasks();

  const actSources = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && Math.abs((s.buffer?.duration ?? 0) - 0.86) < 0.05
  );
  const ambSources = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && Math.abs((s.buffer?.duration ?? 0) - 18.5) < 0.1
  );
  assert.equal(actSources.length, 1);
  assert.equal(ambSources.length, 1);
  assert.equal(ambSources[0].loop, false);

  // Impact triggers once and schedules ducking ramp on ambience gain cleanly
  engine.duckSfxCue("cosmic-ambience", 0.42, 0.16, 0.9, 0.8);
  engine.playSfxCue("cosmic-impact", {
    triggerSource: "lifecycle",
    dedupKey: "cosmic-run-0",
  });
  const impSources = mockCtx.sources.filter(
    (s) => s.startedCalls.length === 1 && Math.abs((s.buffer?.duration ?? 0) - 2.9) < 0.05
  );
  assert.equal(impSources.length, 1);
  const duckedRamp = mockCtx.gains.some((g) =>
    g.gain.ramps.some((r) => Math.abs(r.target - 0.14 * 0.42) < 0.002)
  );
  assert.equal(duckedRamp, true);

  // Act VII Silence fade-out stops ambience smoothly before handoff
  engine.fadeOutSfxCue("cosmic-ambience", 1.15);
  assert.equal(ambSources[0].stoppedCalls.length, 1);

  engine.dispose();
});
