"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import { AwakeningRenderer } from "@/lib/flower/awakeningRenderer";
import { AwakeningStateController } from "@/lib/flower/awakeningState";
import {
  generateStargazerBouquetBuffers,
  type StargazerDensity,
} from "@/lib/flower/stargazerGeometry";
import {
  STARGAZER_FRAGMENT_SHADER,
  STARGAZER_VERTEX_SHADER,
} from "@/lib/flower/stargazerShaders";
import type { FlowerInteractionState } from "@/types/story";
import { FlowerFallback } from "./FlowerFallback";

export interface AwakeningPointerInput {
  isHolding: boolean;
  clientX: number;
  clientY: number;
  keyboardTriggerCount: number;
}

export type StargazerSceneMode =
  | "interactive"
  | "dissolving"
  | "letter-background";

interface StargazerAwakeningDebugState {
  sparkActive: boolean;
  sparkAlpha: number;
  ambientSparkGlow: number;
  holdProgress: number;
  petalHoldOpen: number;
  awakenIntensity: number;
  awakenWave: number;
  energyArrival: number;
  streamHead: number;
  streamFade: number;
  touchNdc: [number, number];
  committed: boolean;
  energyTransferProgress: number;
  transformProgress: number;
}

type AwakeningDebugWindow = Window & {
  __STARGAZER_AWAKENING__?: StargazerAwakeningDebugState;
};

interface StargazerSceneProps {
  /** Reveals the initial solitary Stargazer lily from darkness. */
  active: boolean;
  /** Desired composition state; transitions smoothly in both directions. */
  targetMode: "single" | "bouquet";
  /** Whether the scene is awaiting the initial touch-and-hold awakening. */
  awaitingAwakening: boolean;
  /** Shared pointer state ref (updated at 60Hz without React re-renders). */
  pointerInputRef: MutableRefObject<AwakeningPointerInput>;
  /** Controls ownership handoff between interactive bouquet and dim letter background. */
  sceneMode?: StargazerSceneMode;
  /** Normalized scroll-driven bloom target (0..1) read smoothly when in letter-background mode. */
  letterBloomRef?: MutableRefObject<number>;
  /** Fired once when the initial solitary Stargazer has fully materialized. */
  onInitialReady?: () => void;
  /** Fired when the one-time invitation demonstration finishes. */
  onInvitationComplete?: () => void;
  /** Fired the moment the touch-and-hold threshold commits awakening. */
  onHoldCommitted?: () => void;
  /** Fired when holding energy completes and light enters the flower. */
  onAwakeningTriggered?: () => void;
  /** Fired when charging starts or is released prematurely. */
  onChargingChange?: (charging: boolean) => void;
  /** Fired whenever the bidirectional flower state settles or transitions. */
  onInteractionStateChange?: (state: FlowerInteractionState) => void;
}

const STRIDE_BYTES = 60; // 15 floats * 4 bytes

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function windowRange(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}

function easeOutCubic(x: number): number {
  const t = clamp01(x);
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("Unable to allocate WebGL shader.");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || "Shader compilation failed";
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function createBuffer(
  gl: WebGLRenderingContext,
  data: Float32Array,
  count: number
): { buffer: WebGLBuffer; count: number } {
  const buffer = gl.createBuffer();
  if (!buffer) {
    throw new Error("Unable to allocate WebGL buffer.");
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return { buffer, count };
}

export function StargazerScene({
  active,
  targetMode,
  awaitingAwakening,
  pointerInputRef,
  sceneMode = "interactive",
  letterBloomRef,
  onInitialReady,
  onInvitationComplete,
  onHoldCommitted,
  onAwakeningTriggered,
  onChargingChange,
  onInteractionStateChange,
}: StargazerSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  const targetModeRef = useRef(targetMode);
  const awaitingAwakeningRef = useRef(awaitingAwakening);
  const sceneModeRef = useRef<StargazerSceneMode>(sceneMode);
  const letterBloomPropRef = useRef(letterBloomRef);
  const touchImpulseRef = useRef(0);

  const onInitialReadyRef = useRef(onInitialReady);
  const onInvitationCompleteRef = useRef(onInvitationComplete);
  const onHoldCommittedRef = useRef(onHoldCommitted);
  const onAwakeningTriggeredRef = useRef(onAwakeningTriggered);
  const onChargingChangeRef = useRef(onChargingChange);
  const onInteractionStateChangeRef = useRef(onInteractionStateChange);

  const reducedMotion = usePrefersReducedMotion();
  const reducedMotionRef = useRef(reducedMotion);
  const [webglFailed, setWebglFailed] = useState(false);

  const scheduleRedrawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    activeRef.current = active;
    scheduleRedrawRef.current?.();
  }, [active]);

  useEffect(() => {
    if (targetModeRef.current !== targetMode) {
      targetModeRef.current = targetMode;
      touchImpulseRef.current = 1;
      scheduleRedrawRef.current?.();
    }
  }, [targetMode]);

  useEffect(() => {
    awaitingAwakeningRef.current = awaitingAwakening;
  }, [awaitingAwakening]);

  useEffect(() => {
    sceneModeRef.current = sceneMode;
    scheduleRedrawRef.current?.();
  }, [sceneMode]);

  useEffect(() => {
    letterBloomPropRef.current = letterBloomRef;
  }, [letterBloomRef]);

  useEffect(() => {
    onInitialReadyRef.current = onInitialReady;
  }, [onInitialReady]);

  useEffect(() => {
    onInvitationCompleteRef.current = onInvitationComplete;
  }, [onInvitationComplete]);

  useEffect(() => {
    onHoldCommittedRef.current = onHoldCommitted;
  }, [onHoldCommitted]);

  useEffect(() => {
    onAwakeningTriggeredRef.current = onAwakeningTriggered;
  }, [onAwakeningTriggered]);

  useEffect(() => {
    onChargingChangeRef.current = onChargingChange;
  }, [onChargingChange]);

  useEffect(() => {
    onInteractionStateChangeRef.current = onInteractionStateChange;
  }, [onInteractionStateChange]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    scheduleRedrawRef.current?.();
  }, [reducedMotion]);

  // Fallback lifecycle handling when WebGL is unavailable
  useEffect(() => {
    if (!webglFailed || !active) return;
    const readyTimer = window.setTimeout(
      () => onInitialReadyRef.current?.(),
      reducedMotion ? 350 : ANIMATION_TIMING.flowerRevealMs
    );
    return () => window.clearTimeout(readyTimer);
  }, [active, reducedMotion, webglFailed]);

  useEffect(() => {
    if (!webglFailed || !awaitingAwakening) return;

    let holdTimer = 0;
    const startHold = () => {
      if (holdTimer) return;
      onChargingChangeRef.current?.(true);
      holdTimer = window.setTimeout(
        () => {
          holdTimer = 0;
          onHoldCommittedRef.current?.();
          onInvitationCompleteRef.current?.();
          onAwakeningTriggeredRef.current?.();
        },
        reducedMotion ? 450 : ANIMATION_TIMING.touchHoldDurationMs
      );
    };

    const cancelHold = () => {
      if (holdTimer) {
        window.clearTimeout(holdTimer);
        holdTimer = 0;
        onChargingChangeRef.current?.(false);
      }
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        onHoldCommittedRef.current?.();
        onInvitationCompleteRef.current?.();
        onAwakeningTriggeredRef.current?.();
      }
    };

    window.addEventListener("pointerdown", startHold, { passive: true });
    window.addEventListener("pointerup", cancelHold, { passive: true });
    window.addEventListener("pointercancel", cancelHold, { passive: true });
    window.addEventListener("keydown", handleKey);

    return () => {
      if (holdTimer) window.clearTimeout(holdTimer);
      window.removeEventListener("pointerdown", startHold);
      window.removeEventListener("pointerup", cancelHold);
      window.removeEventListener("pointercancel", cancelHold);
      window.removeEventListener("keydown", handleKey);
    };
  }, [awaitingAwakening, reducedMotion, webglFailed]);

  useEffect(() => {
    if (!webglFailed || awaitingAwakening) return;
    if (targetMode === "bouquet") {
      const t = window.setTimeout(
        () => onInteractionStateChangeRef.current?.("bouquet"),
        reducedMotion ? 400 : 3000
      );
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(
      () => onInteractionStateChangeRef.current?.("single"),
      reducedMotion ? 350 : 2100
    );
    return () => window.clearTimeout(t);
  }, [awaitingAwakening, reducedMotion, targetMode, webglFailed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const targetCanvas: HTMLCanvasElement = canvas;

    let gl: WebGLRenderingContext | null = null;
    try {
      gl =
        targetCanvas.getContext("webgl", {
          antialias: true,
          alpha: false,
          depth: true,
          powerPreference: "high-performance",
        }) ||
        (targetCanvas.getContext("experimental-webgl", {
          antialias: true,
          alpha: false,
          depth: true,
        }) as WebGLRenderingContext | null);
    } catch {
      gl = null;
    }

    if (!gl) {
      const id = window.setTimeout(() => setWebglFailed(true), 0);
      return () => window.clearTimeout(id);
    }

    const context = gl;
    let rafId = 0;
    let disposed = false;

    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let program: WebGLProgram | null = null;
    let ptsBuf: { buffer: WebGLBuffer; count: number } | null = null;
    let hairBuf: { buffer: WebGLBuffer; count: number } | null = null;
    let connBuf: { buffer: WebGLBuffer; count: number } | null = null;
    let awakeningRenderer: AwakeningRenderer | null = null;

    const cleanupResources = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      scheduleRedrawRef.current = null;
      awakeningRenderer?.dispose();
      awakeningRenderer = null;
      if (ptsBuf) context.deleteBuffer(ptsBuf.buffer);
      if (hairBuf) context.deleteBuffer(hairBuf.buffer);
      if (connBuf) context.deleteBuffer(connBuf.buffer);
      if (program) context.deleteProgram(program);
      if (vs) context.deleteShader(vs);
      if (fs) context.deleteShader(fs);
    };

    try {
      vs = compileShader(
        context,
        context.VERTEX_SHADER,
        STARGAZER_VERTEX_SHADER
      );
      fs = compileShader(
        context,
        context.FRAGMENT_SHADER,
        STARGAZER_FRAGMENT_SHADER
      );

      program = context.createProgram();
      if (!program) {
        throw new Error("Unable to allocate WebGL program.");
      }
      context.attachShader(program, vs);
      context.attachShader(program, fs);
      context.linkProgram(program);

      if (!context.getProgramParameter(program, context.LINK_STATUS)) {
        throw new Error(
          context.getProgramInfoLog(program) || "Program link failed"
        );
      }

      const flowerProgram = program;
      context.useProgram(flowerProgram);

      const attribs = {
        aPos: context.getAttribLocation(flowerProgram, "aPos"),
        aCol: context.getAttribLocation(flowerProgram, "aCol"),
        aVec: context.getAttribLocation(flowerProgram, "aVec"),
        aSF: context.getAttribLocation(flowerProgram, "aSF"),
        aMeta: context.getAttribLocation(flowerProgram, "aMeta"),
      };

      const uniforms = {
        uR: context.getUniformLocation(flowerProgram, "uR"),
        uT: context.getUniformLocation(flowerProgram, "uT"),
        uF: context.getUniformLocation(flowerProgram, "uF"),
        uAsp: context.getUniformLocation(flowerProgram, "uAsp"),
        uPs: context.getUniformLocation(flowerProgram, "uPs"),
        uAlpha: context.getUniformLocation(flowerProgram, "uAlpha"),
        uBias: context.getUniformLocation(flowerProgram, "uBias"),
        uHair: context.getUniformLocation(flowerProgram, "uHair"),
        uMotion: context.getUniformLocation(flowerProgram, "uMotion"),
        uBouquetShift: context.getUniformLocation(
          flowerProgram,
          "uBouquetShift"
        ),
        uTouchPulse: context.getUniformLocation(flowerProgram, "uTouchPulse"),
        uYOffset: context.getUniformLocation(flowerProgram, "uYOffset"),
        uAwaken: context.getUniformLocation(flowerProgram, "uAwaken"),
        uAwakenWave: context.getUniformLocation(flowerProgram, "uAwakenWave"),
        uPetalHoldOpen: context.getUniformLocation(
          flowerProgram,
          "uPetalHoldOpen"
        ),
        uEnergyArrival: context.getUniformLocation(
          flowerProgram,
          "uEnergyArrival"
        ),
        uAmbientSpark: context.getUniformLocation(
          flowerProgram,
          "uAmbientSpark"
        ),
        uLetterMode: context.getUniformLocation(flowerProgram, "uLetterMode"),
        uLetterVisibility: context.getUniformLocation(
          flowerProgram,
          "uLetterVisibility"
        ),
        uBloomProgress: context.getUniformLocation(
          flowerProgram,
          "uBloomProgress"
        ),
        uPetalOpen: context.getUniformLocation(flowerProgram, "uPetalOpen"),
        uPetalSpread: context.getUniformLocation(flowerProgram, "uPetalSpread"),
        uFlowerScale: context.getUniformLocation(flowerProgram, "uFlowerScale"),
        uFlowerBrightness: context.getUniformLocation(
          flowerProgram,
          "uFlowerBrightness"
        ),
        uStamenReveal: context.getUniformLocation(
          flowerProgram,
          "uStamenReveal"
        ),
        uPan: context.getUniformLocation(flowerProgram, "uPan"),
        uAnchorShift: context.getUniformLocation(flowerProgram, "uAnchorShift"),
        uCenter0: context.getUniformLocation(flowerProgram, "uCenter0"),
        uCenter1: context.getUniformLocation(flowerProgram, "uCenter1"),
        uCenter2: context.getUniformLocation(flowerProgram, "uCenter2"),
        uCenter3: context.getUniformLocation(flowerProgram, "uCenter3"),
        uAxis0: context.getUniformLocation(flowerProgram, "uAxis0"),
        uAxis1: context.getUniformLocation(flowerProgram, "uAxis1"),
        uAxis2: context.getUniformLocation(flowerProgram, "uAxis2"),
        uAxis3: context.getUniformLocation(flowerProgram, "uAxis3"),
        uFlowerReveal: context.getUniformLocation(
          flowerProgram,
          "uFlowerReveal"
        ),
        uFlowerOpen: context.getUniformLocation(flowerProgram, "uFlowerOpen"),
        uStemGrowth: context.getUniformLocation(flowerProgram, "uStemGrowth"),
      };

      const isCompactDevice =
        window.innerWidth < 520 ||
        (typeof navigator.hardwareConcurrency === "number" &&
          navigator.hardwareConcurrency <= 4);
      const density: StargazerDensity = isCompactDevice
        ? "compact"
        : "standard";

      const geometry = generateStargazerBouquetBuffers(density);
      ptsBuf = createBuffer(context, geometry.points, geometry.pointCount);
      hairBuf = createBuffer(context, geometry.hairs, geometry.hairCount);
      connBuf = createBuffer(
        context,
        geometry.connections,
        geometry.connectionCount
      );

      // Upload static flower descriptors once
      context.uniform3fv(uniforms.uAnchorShift, geometry.anchorShift);
      context.uniform3fv(uniforms.uCenter0, geometry.flowers[0].center);
      context.uniform3fv(uniforms.uCenter1, geometry.flowers[1].center);
      context.uniform3fv(uniforms.uCenter2, geometry.flowers[2].center);
      context.uniform3fv(uniforms.uCenter3, geometry.flowers[3].center);
      context.uniform3fv(uniforms.uAxis0, geometry.flowers[0].axis);
      context.uniform3fv(uniforms.uAxis1, geometry.flowers[1].axis);
      context.uniform3fv(uniforms.uAxis2, geometry.flowers[2].axis);
      context.uniform3fv(uniforms.uAxis3, geometry.flowers[3].axis);

      awakeningRenderer = new AwakeningRenderer(context);

      const bindAttributes = (buffer: WebGLBuffer) => {
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        context.enableVertexAttribArray(attribs.aPos);
        context.vertexAttribPointer(
          attribs.aPos,
          3,
          context.FLOAT,
          false,
          STRIDE_BYTES,
          0
        );
        context.enableVertexAttribArray(attribs.aCol);
        context.vertexAttribPointer(
          attribs.aCol,
          3,
          context.FLOAT,
          false,
          STRIDE_BYTES,
          12
        );
        context.enableVertexAttribArray(attribs.aVec);
        context.vertexAttribPointer(
          attribs.aVec,
          3,
          context.FLOAT,
          false,
          STRIDE_BYTES,
          24
        );
        context.enableVertexAttribArray(attribs.aSF);
        context.vertexAttribPointer(
          attribs.aSF,
          2,
          context.FLOAT,
          false,
          STRIDE_BYTES,
          36
        );
        context.enableVertexAttribArray(attribs.aMeta);
        context.vertexAttribPointer(
          attribs.aMeta,
          4,
          context.FLOAT,
          false,
          STRIDE_BYTES,
          44
        );
      };

      let width = 1;
      let height = 1;
      let dpr = 1;
      let t = 0;
      let revealProgress = 0;
      let transformProgress = 0;
      let reportedInitialReady = false;
      let lastReportedInteraction: FlowerInteractionState = "single";
      let letterTransitionBlend = 0;
      let smoothedLetterBloom = 0;

      // Awakening choreography state machine (preallocated, zero per-frame allocations)
      const awakeningState = new AwakeningStateController();
      let touchNdcX = 0.22;
      let touchNdcY = -0.32;
      let lastChargingState = false;
      let seenKeyboardTrigger = pointerInputRef.current.keyboardTriggerCount;
      let lastTelemetryAtMs = 0;

      let lastNow = performance.now();

      const scheduleDraw = () => {
        if (!disposed && !rafId && !document.hidden) {
          lastNow = performance.now();
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };
      scheduleRedrawRef.current = scheduleDraw;

      const handleResize = () => {
        if (disposed) return;
        const maxDpr = isCompactDevice ? 1.75 : 2;
        dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        width = Math.max(1, targetCanvas.clientWidth || window.innerWidth);
        height = Math.max(1, targetCanvas.clientHeight || window.innerHeight);
        targetCanvas.width = Math.round(width * dpr);
        targetCanvas.height = Math.round(height * dpr);
        context.viewport(0, 0, targetCanvas.width, targetCanvas.height);
        scheduleDraw();
      };

      const resizeObserver =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(handleResize)
          : null;
      resizeObserver?.observe(targetCanvas);

      const pointer = { x: 0, y: 0, tx: 0, ty: 0, active: false };
      const updatePointerFromEvent = (e: PointerEvent) => {
        if (e.type === "pointerdown") {
          scheduleDraw();
        }
        if (reducedMotionRef.current) return;
        const rect = targetCanvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        pointer.tx = Math.max(-1, Math.min(1, nx));
        pointer.ty = Math.max(-1, Math.min(1, ny));
        pointer.active = true;
      };

      const handlePointerLeave = () => {
        pointer.active = false;
      };

      window.addEventListener("pointermove", updatePointerFromEvent, {
        passive: true,
      });
      window.addEventListener("pointerdown", updatePointerFromEvent, {
        passive: true,
      });
      window.addEventListener("pointerup", handlePointerLeave, {
        passive: true,
      });
      window.addEventListener("pointercancel", handlePointerLeave, {
        passive: true,
      });
      document.addEventListener("pointerleave", handlePointerLeave, {
        passive: true,
      });

      const handleContextLost = (event: Event) => {
        event.preventDefault();
        cleanupResources();
        if (!disposed) {
          setWebglFailed(true);
        }
      };
      targetCanvas.addEventListener("webglcontextlost", handleContextLost);

      function renderFrame(now: number) {
        if (disposed) return;

        if (document.hidden) {
          rafId = 0;
          return;
        }

        const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        lastNow = now;

        const isReduced = reducedMotionRef.current;
        const currentSceneMode = sceneModeRef.current;
        const isLetterBg = currentSceneMode === "letter-background";

        if (isLetterBg) {
          letterTransitionBlend = isReduced
            ? 1
            : Math.min(1, letterTransitionBlend + dt * 1.4);
          const targetBloom = clamp01(letterBloomPropRef.current?.current ?? 0);
          smoothedLetterBloom = isReduced
            ? targetBloom
            : smoothedLetterBloom +
              (targetBloom - smoothedLetterBloom) * Math.min(1, dt * 6.5);
        } else {
          letterTransitionBlend = 0;
          smoothedLetterBloom = 0;
        }

        if (activeRef.current) {
          if (isReduced) {
            revealProgress = 1;
          } else {
            revealProgress = Math.min(
              1,
              revealProgress + (dt * 1000) / ANIMATION_TIMING.flowerRevealMs
            );
          }
        }

        if (!isLetterBg && revealProgress >= 1 && !reportedInitialReady) {
          reportedInitialReady = true;
          onInitialReadyRef.current?.();
        }

        const motion = isReduced ? 0 : 1;
        const input = pointerInputRef.current;
        const asp = targetCanvas.width / Math.max(1, targetCanvas.height);

        const focalSingle = Math.min(6 / 1.72, (6 * asp) / 1.52);
        const flowerCenterNdcX = (motion * pointer.x * 0.045 * focalSingle) / Math.max(0.2, asp) / 6;
        const flowerCenterNdcY = (motion * -pointer.y * 0.035 * focalSingle) / 6;

        // 1. Update exact pointer NDC when holding
        if (awaitingAwakeningRef.current && !awakeningState.committed && input.isHolding) {
          const rect = targetCanvas.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const targetX = clamp01((input.clientX - rect.left) / rect.width) * 2 - 1;
            const targetY = 1 - clamp01((input.clientY - rect.top) / rect.height) * 2;
            const follow = awakeningState.touchAlpha < 0.05 ? 1 : 0.24;
            touchNdcX += (targetX - touchNdcX) * follow;
            touchNdcY += (targetY - touchNdcY) * follow;
          }
        }

        // 2. Keyboard activation preserves accessible immediate commit
        if (input.keyboardTriggerCount !== seenKeyboardTrigger) {
          seenKeyboardTrigger = input.keyboardTriggerCount;
          if (awaitingAwakeningRef.current && !awakeningState.committed) {
            touchNdcX = (0.56 * focalSingle) / Math.max(0.2, asp) / 6;
            touchNdcY = (-0.96 * focalSingle) / 6;
            awakeningState.touchNdcX = touchNdcX;
            awakeningState.touchNdcY = touchNdcY;
            awakeningState.commitImmediate(flowerCenterNdcX, flowerCenterNdcY);
          }
        }

        // 3. Step unified Wandering Spark + 5-Stage Progressive Hold + Early Release dissolution
        awakeningState.step({
          dtSec: dt,
          timeSec: t,
          aspect: asp,
          isReady: reportedInitialReady,
          awaitingAwakening: awaitingAwakeningRef.current,
          isLetterBg,
          reducedMotion: isReduced,
          isHolding: input.isHolding,
          touchNdcX,
          touchNdcY,
          flowerX: flowerCenterNdcX,
          flowerY: flowerCenterNdcY,
        });

        if (awakeningState.chargingActive !== lastChargingState) {
          lastChargingState = awakeningState.chargingActive;
          onChargingChangeRef.current?.(awakeningState.chargingActive);
        }
        if (awakeningState.justCommitted) {
          onHoldCommittedRef.current?.();
          onInvitationCompleteRef.current?.();
        }
        if (awakeningState.justSignaledBouquet) {
          onAwakeningTriggeredRef.current?.();
        }

        const awakenIntensity = awakeningState.awakenIntensity;
        const awakenWave = awakeningState.awakenWave;
        const petalHoldOpen = awakeningState.petalHoldOpen;
        const energyArrival = awakeningState.energyArrival;
        const ambientSparkGlow = awakeningState.ambientSparkGlow;

        // 4. Reversible bouquet state progress (resets to solitary flower in letter-background mode)
        const desiredTarget = isLetterBg
          ? 0
          : targetModeRef.current === "bouquet"
            ? 1
            : 0;

        if (isLetterBg) {
          transformProgress = 0;
          touchImpulseRef.current = 0;
        } else if (isReduced) {
          transformProgress = desiredTarget;
          touchImpulseRef.current = 0;
        } else {
          if (desiredTarget === 1 && transformProgress < 1) {
            transformProgress = Math.min(
              1,
              transformProgress +
              (dt * 1000) / ANIMATION_TIMING.bouquetTransformMs
            );
          } else if (desiredTarget === 0 && transformProgress > 0) {
            transformProgress = Math.max(
              0,
              transformProgress -
              (dt * 1000) / ANIMATION_TIMING.bouquetCollapseMs
            );
          }
          if (touchImpulseRef.current > 0) {
            touchImpulseRef.current = Math.max(
              0,
              touchImpulseRef.current - dt * 1.25
            );
          }
        }

        const nextInteractionState: FlowerInteractionState =
          desiredTarget === 1
            ? transformProgress >= 1
              ? "bouquet"
              : "expanding"
            : transformProgress <= 0
              ? "single"
              : "collapsing";

        if (
          reportedInitialReady &&
          !awaitingAwakeningRef.current &&
          nextInteractionState !== lastReportedInteraction
        ) {
          lastReportedInteraction = nextInteractionState;
          onInteractionStateChangeRef.current?.(nextInteractionState);
        }

        const reveal0 = easeOutCubic(revealProgress);
        const tp = transformProgress;

        const touchPulse = Math.sin(touchImpulseRef.current * Math.PI);
        const touchSwayCalm = 1 - 0.55 * touchPulse;

        const open0 = easeOutCubic(windowRange(tp, 0.06, 0.44));
        const bouquetShift = easeInOutCubic(windowRange(tp, 0.08, 0.78));

        const stem0 = easeOutCubic(windowRange(tp, 0.12, 0.42));
        const stem1 = easeOutCubic(windowRange(tp, 0.22, 0.54));
        const stem2 = easeOutCubic(windowRange(tp, 0.32, 0.64));
        const stem3 = easeOutCubic(windowRange(tp, 0.42, 0.74));

        const rev1 = easeOutCubic(windowRange(tp, 0.18, 0.48));
        const open1 = easeInOutCubic(windowRange(tp, 0.24, 0.62));

        const rev2 = easeOutCubic(windowRange(tp, 0.34, 0.64));
        const open2 = easeInOutCubic(windowRange(tp, 0.4, 0.78));

        const rev3 = easeOutCubic(windowRange(tp, 0.5, 0.8));
        const open3 = easeInOutCubic(windowRange(tp, 0.56, 0.94));

        if (!isReduced) {
          t += dt * touchSwayCalm;
          if (!pointer.active) {
            const decay = Math.pow(0.96, dt * 60);
            pointer.tx *= decay;
            pointer.ty *= decay;
          }
          pointer.x += (pointer.tx - pointer.x) * 0.055;
          pointer.y += (pointer.ty - pointer.y) * 0.055;
        } else {
          pointer.x = 0;
          pointer.y = 0;
        }

        const rotScale = 1 - 0.25 * bouquetShift;
        const ay =
          motion *
          (Math.sin(t * 0.23) * 0.08 * rotScale + pointer.x * 0.18 * rotScale);
        const ax =
          motion *
          (Math.sin(t * 0.17 + 1) * 0.035 * rotScale +
            pointer.y * 0.11 * rotScale);

        const cy = Math.cos(ay);
        const sy = Math.sin(ay);
        const cx = Math.cos(ax);
        const sx = Math.sin(ax);
        const R = new Float32Array([
          cy,
          sx * sy,
          -cx * sy,
          0,
          cx,
          sx,
          sy,
          -sx * cy,
          cx * cy,
        ]);

        const bouquetFocal = Math.min(6 / 2.15, (6 * asp) / 1.9);
        const focal =
          focalSingle + (bouquetFocal - focalSingle) * bouquetShift;

        const targetLift = asp > 1 ? 0.32 : 0.44;
        const bloom = smoothedLetterBloom;
        const petalOpen = isLetterBg ? 0.28 + 0.72 * easeInOutCubic(bloom) : 1.0;
        const petalSpread = isLetterBg ? 0.22 + 0.78 * easeOutCubic(windowRange(bloom, 0.12, 1.0)) : 0.0;
        // Keep scale, stem, and vertical offset stationary relative to viewport so the backdrop never moves with scroll
        const flowerScale = isLetterBg ? 0.88 : 1.0;
        const flowerBrightness = isLetterBg ? 0.36 + 0.34 * easeOutCubic(bloom) : 1.0;
        const stamenReveal = isLetterBg ? 0.16 + 0.84 * easeOutCubic(windowRange(bloom, 0.22, 0.88)) : 1.0;
        const letterStemGrowth = isLetterBg ? 1.0 : stem0;
        const letterYOffset = isLetterBg ? -0.02 : targetLift * bouquetShift;

        const yOffset = letterYOffset;

        const basePtSize = Math.max(
          1.7,
          (Math.min(targetCanvas.height, targetCanvas.width * 1.15) / 900) *
          (2.5 - 0.18 * bouquetShift)
        );
        const ptSize = isCompactDevice ? basePtSize * 1.12 : basePtSize;

        const panX = isLetterBg ? 0 : motion * pointer.x * 0.045;
        const panY = isLetterBg ? 0 : motion * -pointer.y * 0.035;

        context.useProgram(flowerProgram);
        context.depthMask(true);
        // #08080C = (8/255, 8/255, 12/255)
        context.clearColor(0.0314, 0.0314, 0.0471, 1);
        context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
        context.enable(context.DEPTH_TEST);
        context.depthFunc(context.LEQUAL);

        context.uniformMatrix3fv(uniforms.uR, false, R);
        context.uniform1f(uniforms.uT, t);
        context.uniform1f(uniforms.uAsp, asp);
        context.uniform1f(uniforms.uF, focal);
        context.uniform1f(uniforms.uPs, ptSize);
        context.uniform1f(
          uniforms.uHair,
          isReduced ? 0.78 : 0.78 + 0.22 * Math.sin(t * 0.55)
        );
        context.uniform1f(uniforms.uMotion, motion);
        context.uniform1f(uniforms.uBouquetShift, bouquetShift);
        context.uniform1f(uniforms.uTouchPulse, touchPulse);
        context.uniform1f(uniforms.uYOffset, yOffset);
        context.uniform1f(uniforms.uAwaken, awakenIntensity);
        context.uniform1f(uniforms.uAwakenWave, awakenWave);
        context.uniform1f(uniforms.uPetalHoldOpen, petalHoldOpen);
        context.uniform1f(uniforms.uEnergyArrival, energyArrival);
        context.uniform1f(uniforms.uAmbientSpark, ambientSparkGlow);
        context.uniform1f(uniforms.uLetterMode, isLetterBg ? 1.0 : 0.0);
        context.uniform1f(
          uniforms.uLetterVisibility,
          isLetterBg ? letterTransitionBlend : 1.0
        );
        context.uniform1f(uniforms.uBloomProgress, bloom);
        context.uniform1f(uniforms.uPetalOpen, petalOpen);
        context.uniform1f(uniforms.uPetalSpread, petalSpread);
        context.uniform1f(uniforms.uFlowerScale, flowerScale);
        context.uniform1f(uniforms.uFlowerBrightness, flowerBrightness);
        context.uniform1f(uniforms.uStamenReveal, stamenReveal);
        context.uniform2f(uniforms.uPan, panX, panY);

        context.uniform4f(uniforms.uFlowerReveal, reveal0, rev1, rev2, rev3);
        context.uniform4f(uniforms.uFlowerOpen, open0, open1, open2, open3);
        context.uniform4f(
          uniforms.uStemGrowth,
          isLetterBg ? letterStemGrowth : stem0,
          stem1,
          stem2,
          stem3
        );

        if (reveal0 > 0.002 && ptsBuf && connBuf && hairBuf) {
          const isBouquetVisible = !isLetterBg && tp > 0.001;
          const ptsDrawCount = isLetterBg
            ? geometry.heroWithStemPointCount
            : isBouquetVisible
              ? ptsBuf.count
              : geometry.solitaryPointCount;
          const connDrawCount = isBouquetVisible
            ? connBuf.count
            : geometry.solitaryConnectionCount;
          const hairDrawCount = isBouquetVisible
            ? hairBuf.count
            : geometry.solitaryHairCount;

          const letterPointAlpha =
            (0.14 + 0.16 * easeOutCubic(bloom)) * letterTransitionBlend;
          const letterConnAlpha =
            (0.025 + 0.035 * easeOutCubic(bloom)) * letterTransitionBlend;
          const letterHairAlpha =
            (0.06 + 0.12 * easeOutCubic(bloom)) * letterTransitionBlend;

          context.disable(context.BLEND);
          context.depthMask(true);
          context.uniform1f(
            uniforms.uAlpha,
            isLetterBg ? letterPointAlpha : 1.0
          );
          context.uniform1f(uniforms.uBias, 0.0);
          bindAttributes(ptsBuf.buffer);
          context.drawArrays(context.POINTS, 0, ptsDrawCount);

          context.enable(context.BLEND);
          context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);
          context.depthMask(false);

          context.uniform1f(
            uniforms.uAlpha,
            isLetterBg ? letterConnAlpha : 0.09
          );
          bindAttributes(connBuf.buffer);
          context.drawArrays(context.LINES, 0, connDrawCount);

          context.uniform1f(
            uniforms.uAlpha,
            isLetterBg ? letterHairAlpha : 0.36
          );
          context.uniform1f(uniforms.uBias, 0.004);
          bindAttributes(hairBuf.buffer);
          context.drawArrays(context.LINES, 0, hairDrawCount);
        }

        // Render ambient pollen, wandering spark, touch light & progressive stream only outside letter background
        if (!isLetterBg) {
          awakeningRenderer?.render({
            aspect: asp,
            dpr,
            time: t,
            pollenVisibility: reveal0 * (1 - 0.8 * bouquetShift),
            flowerTargetNdc: [flowerCenterNdcX, flowerCenterNdcY],
            state: awakeningState,
            reducedMotion: isReduced,
          });
        }

        if (typeof window !== "undefined" && (now - lastTelemetryAtMs >= 40 || awakeningState.justCommitted)) {
          lastTelemetryAtMs = now;
          (window as AwakeningDebugWindow).__STARGAZER_AWAKENING__ = {
            sparkActive: awakeningState.sparkActive,
            sparkAlpha: awakeningState.sparkAlpha,
            ambientSparkGlow,
            holdProgress: awakeningState.holdProgress,
            petalHoldOpen,
            awakenIntensity,
            awakenWave,
            energyArrival,
            streamHead: awakeningState.streamHead,
            streamFade: awakeningState.streamFade,
            touchNdc: [awakeningState.touchNdcX, awakeningState.touchNdcY],
            committed: awakeningState.committed,
            energyTransferProgress: awakeningState.energyTransferProgress,
            transformProgress,
          };
        }

        const settledReduced =
          isReduced &&
          activeRef.current &&
          revealProgress >= 1 &&
          !input.isHolding &&
          !awakeningState.committed &&
          transformProgress === desiredTarget &&
          (!isLetterBg ||
            (letterTransitionBlend >= 1 &&
              Math.abs(
                smoothedLetterBloom -
                  clamp01(letterBloomPropRef.current?.current ?? 0)
              ) < 0.001));

        if (settledReduced) {
          rafId = 0;
          return;
        }

        rafId = window.requestAnimationFrame(renderFrame);
      }

      handleResize();
      window.addEventListener("resize", handleResize);

      const handleVisibilityChange = () => {
        if (!document.hidden) {
          scheduleDraw();
        }
      };
      document.addEventListener("visibilitychange", handleVisibilityChange);

      const handleLetterScrollRedraw = () => {
        if (sceneModeRef.current === "letter-background") {
          scheduleDraw();
        }
      };
      window.addEventListener("scroll", handleLetterScrollRedraw, {
        passive: true,
      });
      window.addEventListener("nelis:letter-scroll", handleLetterScrollRedraw);

      scheduleDraw();

      return () => {
        disposed = true;
        window.removeEventListener("resize", handleResize);
        window.removeEventListener("scroll", handleLetterScrollRedraw);
        window.removeEventListener("nelis:letter-scroll", handleLetterScrollRedraw);
        window.removeEventListener("pointermove", updatePointerFromEvent);
        window.removeEventListener("pointerdown", updatePointerFromEvent);
        window.removeEventListener("pointerup", handlePointerLeave);
        window.removeEventListener("pointercancel", handlePointerLeave);
        document.removeEventListener("pointerleave", handlePointerLeave);
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        targetCanvas.removeEventListener("webglcontextlost", handleContextLost);
        resizeObserver?.disconnect();
        cleanupResources();
      };
    } catch {
      cleanupResources();
      const id = window.setTimeout(() => setWebglFailed(true), 0);
      return () => {
        disposed = true;
        window.clearTimeout(id);
      };
    }
  }, [pointerInputRef]);

  if (webglFailed) {
    const isFallbackLetterBg = sceneMode === "letter-background";
    return (
      <div
        className="flex h-full w-full items-center justify-center transition-opacity duration-700"
        style={{ opacity: isFallbackLetterBg ? 0.16 : 1 }}
      >
        <FlowerFallback
          visible={active}
          targetMode={isFallbackLetterBg ? "single" : targetMode}
          interactionState={
            isFallbackLetterBg
              ? "single"
              : targetMode === "bouquet"
                ? "bouquet"
                : "single"
          }
          revealMs={ANIMATION_TIMING.flowerRevealMs}
        />
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-manipulation"
      aria-label={
        targetMode === "bouquet"
          ? "Procedural 3D bouquet of four pink Stargazer lilies"
          : "Procedural 3D pink Stargazer lily"
      }
      role="img"
    />
  );
}
