"use client";

import { useEffect, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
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

interface StargazerSceneProps {
  /** Reveals the initial solitary Stargazer lily from darkness. */
  active: boolean;
  /** Desired composition state; transitions smoothly in both directions. */
  targetMode: "single" | "bouquet";
  /** Fired once when the initial solitary Stargazer has fully materialized. */
  onInitialReady?: () => void;
  /** Fired whenever the bidirectional flower state settles or begins transitioning. */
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
  onInitialReady,
  onInteractionStateChange,
}: StargazerSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  const targetModeRef = useRef(targetMode);
  const touchImpulseRef = useRef(0);
  const onInitialReadyRef = useRef(onInitialReady);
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
    onInitialReadyRef.current = onInitialReady;
  }, [onInitialReady]);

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
    if (!webglFailed) return;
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
  }, [reducedMotion, targetMode, webglFailed]);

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

    const cleanupResources = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      scheduleRedrawRef.current = null;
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

      context.useProgram(program);

      const attribs = {
        aPos: context.getAttribLocation(program, "aPos"),
        aCol: context.getAttribLocation(program, "aCol"),
        aVec: context.getAttribLocation(program, "aVec"),
        aSF: context.getAttribLocation(program, "aSF"),
        aMeta: context.getAttribLocation(program, "aMeta"),
      };

      const uniforms = {
        uR: context.getUniformLocation(program, "uR"),
        uT: context.getUniformLocation(program, "uT"),
        uF: context.getUniformLocation(program, "uF"),
        uAsp: context.getUniformLocation(program, "uAsp"),
        uPs: context.getUniformLocation(program, "uPs"),
        uAlpha: context.getUniformLocation(program, "uAlpha"),
        uBias: context.getUniformLocation(program, "uBias"),
        uHair: context.getUniformLocation(program, "uHair"),
        uMotion: context.getUniformLocation(program, "uMotion"),
        uBouquetShift: context.getUniformLocation(program, "uBouquetShift"),
        uTouchPulse: context.getUniformLocation(program, "uTouchPulse"),
        uYOffset: context.getUniformLocation(program, "uYOffset"),
        uPan: context.getUniformLocation(program, "uPan"),
        uAnchorShift: context.getUniformLocation(program, "uAnchorShift"),
        uCenter0: context.getUniformLocation(program, "uCenter0"),
        uCenter1: context.getUniformLocation(program, "uCenter1"),
        uCenter2: context.getUniformLocation(program, "uCenter2"),
        uCenter3: context.getUniformLocation(program, "uCenter3"),
        uAxis0: context.getUniformLocation(program, "uAxis0"),
        uAxis1: context.getUniformLocation(program, "uAxis1"),
        uAxis2: context.getUniformLocation(program, "uAxis2"),
        uAxis3: context.getUniformLocation(program, "uAxis3"),
        uFlowerReveal: context.getUniformLocation(program, "uFlowerReveal"),
        uFlowerOpen: context.getUniformLocation(program, "uFlowerOpen"),
        uStemGrowth: context.getUniformLocation(program, "uStemGrowth"),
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
      let t = 0;
      let revealProgress = 0;
      let transformProgress = 0;
      let reportedInitialReady = false;
      let lastReportedInteraction: FlowerInteractionState = "single";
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
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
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

        if (revealProgress >= 1 && !reportedInitialReady) {
          reportedInitialReady = true;
          onInitialReadyRef.current?.();
        }

        const desiredTarget = targetModeRef.current === "bouquet" ? 1 : 0;

        if (isReduced) {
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
          nextInteractionState !== lastReportedInteraction
        ) {
          lastReportedInteraction = nextInteractionState;
          onInteractionStateChangeRef.current?.(nextInteractionState);
        }

        const reveal0 = easeOutCubic(revealProgress);
        const tp = transformProgress;

        // Smooth decaying organic impulse triggered on touch in either direction
        const touchPulse = Math.sin(touchImpulseRef.current * Math.PI);
        const touchSwayCalm = 1 - 0.55 * touchPulse;

        // Phase 02: Original flower opens & glides gently into crown position
        const open0 = easeOutCubic(windowRange(tp, 0.06, 0.44));
        const bouquetShift = easeInOutCubic(windowRange(tp, 0.08, 0.78));

        // Phase 03: Stems develop upward (central stem first, then companions)
        const stem0 = easeOutCubic(windowRange(tp, 0.12, 0.42));
        const stem1 = easeOutCubic(windowRange(tp, 0.22, 0.54));
        const stem2 = easeOutCubic(windowRange(tp, 0.32, 0.64));
        const stem3 = easeOutCubic(windowRange(tp, 0.42, 0.74));

        // Phase 04: Three companion Stargazers emerge & bloom in staggered sequence
        const rev1 = easeOutCubic(windowRange(tp, 0.36, 0.62));
        const open1 = easeInOutCubic(windowRange(tp, 0.42, 0.76));

        const rev2 = easeOutCubic(windowRange(tp, 0.48, 0.74));
        const open2 = easeInOutCubic(windowRange(tp, 0.54, 0.88));

        const rev3 = easeOutCubic(windowRange(tp, 0.6, 0.86));
        const open3 = easeInOutCubic(windowRange(tp, 0.66, 1.0));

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

        const motion = isReduced ? 0 : 1;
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

        const asp = targetCanvas.width / Math.max(1, targetCanvas.height);

        // Smooth camera pull-back from solitary flower framing to enlarged (~15-17% larger) 4-flower bouquet framing
        const focalSingle = Math.min(6 / 1.72, (6 * asp) / 1.52);
        const focalBouquet = Math.min(6 / 1.98, (6 * asp) / 1.84);
        const focal =
          focalSingle + (focalBouquet - focalSingle) * bouquetShift;

        // Balanced upward lift in bouquet state so the enlarged bouquet sits cleanly above the bottom title
        const targetLift = asp > 1 ? 0.2 : 0.22;
        const yOffset = targetLift * bouquetShift;

        const basePtSize = Math.max(
          1.7,
          (Math.min(targetCanvas.height, targetCanvas.width * 1.15) / 900) *
            (2.5 - 0.18 * bouquetShift)
        );
        const ptSize = isCompactDevice ? basePtSize * 1.12 : basePtSize;

        context.depthMask(true);
        // #050505 = (5/255, 5/255, 5/255)
        context.clearColor(0.0196, 0.0196, 0.0196, 1);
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
        context.uniform2f(
          uniforms.uPan,
          motion * pointer.x * 0.045,
          motion * -pointer.y * 0.035
        );

        context.uniform4f(uniforms.uFlowerReveal, reveal0, rev1, rev2, rev3);
        context.uniform4f(uniforms.uFlowerOpen, open0, open1, open2, open3);
        context.uniform4f(uniforms.uStemGrowth, stem0, stem1, stem2, stem3);

        if (reveal0 > 0.002 && ptsBuf && connBuf && hairBuf) {
          const isBouquetVisible = tp > 0.001;
          const ptsDrawCount = isBouquetVisible
            ? ptsBuf.count
            : geometry.solitaryPointCount;
          const connDrawCount = isBouquetVisible
            ? connBuf.count
            : geometry.solitaryConnectionCount;
          const hairDrawCount = isBouquetVisible
            ? hairBuf.count
            : geometry.solitaryHairCount;

          context.disable(context.BLEND);
          context.depthMask(true);
          context.uniform1f(uniforms.uAlpha, 1.0);
          context.uniform1f(uniforms.uBias, 0.0);
          bindAttributes(ptsBuf.buffer);
          context.drawArrays(context.POINTS, 0, ptsDrawCount);

          context.enable(context.BLEND);
          context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);
          context.depthMask(false);

          context.uniform1f(uniforms.uAlpha, 0.09);
          bindAttributes(connBuf.buffer);
          context.drawArrays(context.LINES, 0, connDrawCount);

          context.uniform1f(uniforms.uAlpha, 0.36);
          context.uniform1f(uniforms.uBias, 0.004);
          bindAttributes(hairBuf.buffer);
          context.drawArrays(context.LINES, 0, hairDrawCount);
        }

        // In reduced-motion mode, stop scheduling frames once the current target state settles
        const settledReduced =
          isReduced &&
          activeRef.current &&
          revealProgress >= 1 &&
          transformProgress === desiredTarget;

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

      scheduleDraw();

      return () => {
        disposed = true;
        window.removeEventListener("resize", handleResize);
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
  }, []);

  if (webglFailed) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <FlowerFallback
          visible={active}
          targetMode={targetMode}
          interactionState={targetMode === "bouquet" ? "bouquet" : "single"}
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
