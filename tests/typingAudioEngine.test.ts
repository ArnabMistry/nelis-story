import test from "node:test";
import assert from "node:assert/strict";
import {
  TypingAudioEngine,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioParamLike,
  type GainNodeLike,
} from "../src/lib/audio/typingAudioEngine";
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

  getChannelData(): Float32Array {
    return this.channel;
  }
}

class MockAudioBufferSource implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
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

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) {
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
