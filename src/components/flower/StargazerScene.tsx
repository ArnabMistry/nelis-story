"use client";

import { useEffect, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";
import {
  generateStargazerBuffers,
  type StargazerDensity,
} from "@/lib/flower/stargazerGeometry";
import {
  STARGAZER_FRAGMENT_SHADER,
  STARGAZER_VERTEX_SHADER,
} from "@/lib/flower/stargazerShaders";
import { FlowerFallback } from "./FlowerFallback";

interface StargazerSceneProps {
  /** When true, the flower smoothly materializes from 0 to 1. */
  active: boolean;
}

const STRIDE_BYTES = 44; // 11 floats * 4 bytes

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

function easeOutCubic(x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return 1 - Math.pow(1 - t, 3);
}

export function StargazerScene({ active }: StargazerSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  const reducedMotion = usePrefersReducedMotion();
  const reducedMotionRef = useRef(reducedMotion);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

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
        uReveal: context.getUniformLocation(program, "uReveal"),
        uMotion: context.getUniformLocation(program, "uMotion"),
      };

      const isCompactDevice =
        window.innerWidth < 520 ||
        (typeof navigator.hardwareConcurrency === "number" &&
          navigator.hardwareConcurrency <= 4);
      const density: StargazerDensity = isCompactDevice
        ? "compact"
        : "standard";

      const geometry = generateStargazerBuffers(density);
      ptsBuf = createBuffer(context, geometry.points, geometry.pointCount);
      hairBuf = createBuffer(context, geometry.hairs, geometry.hairCount);
      connBuf = createBuffer(
        context,
        geometry.connections,
        geometry.connectionCount
      );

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
      };

      let width = 1;
      let height = 1;

      let t = 0;
      let revealProgress = 0;
      let lastNow = performance.now();

      const scheduleDraw = () => {
        if (!disposed && !rafId && !document.hidden) {
          lastNow = performance.now();
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };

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

      const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
      const handlePointerMove = (e: PointerEvent) => {
        if (reducedMotionRef.current) return;
        const rect = targetCanvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        pointer.tx = Math.max(-1, Math.min(1, nx));
        pointer.ty = Math.max(-1, Math.min(1, ny));
      };
      window.addEventListener("pointermove", handlePointerMove, {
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

        const revealEase = easeOutCubic(revealProgress);

        if (!isReduced) {
          t += dt;
          pointer.x += (pointer.tx - pointer.x) * 0.05;
          pointer.y += (pointer.ty - pointer.y) * 0.05;
        } else {
          pointer.x = 0;
          pointer.y = 0;
        }

        const motion = isReduced ? 0 : 1;
        const ay =
          motion * (Math.sin(t * 0.23) * 0.09 + pointer.x * 0.24);
        const ax =
          motion * (Math.sin(t * 0.17 + 1) * 0.04 + pointer.y * 0.14);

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
        // Tuned projection so a single flower commands mobile portrait & desktop viewports without clipping
        const focal = Math.min(6 / 1.72, (6 * asp) / 1.52);
        const basePtSize = Math.max(
          1.75,
          (Math.min(targetCanvas.height, targetCanvas.width * 1.15) / 900) *
            2.55
        );
        const ptSize = isCompactDevice ? basePtSize * 1.12 : basePtSize;

        context.depthMask(true);
        context.clearColor(0, 0, 0, 1);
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
        context.uniform1f(uniforms.uReveal, revealEase);
        context.uniform1f(uniforms.uMotion, motion);

        if (revealEase > 0.002 && ptsBuf && connBuf && hairBuf) {
          context.disable(context.BLEND);
          context.depthMask(true);
          context.uniform1f(uniforms.uAlpha, 1.0);
          context.uniform1f(uniforms.uBias, 0.0);
          bindAttributes(ptsBuf.buffer);
          context.drawArrays(context.POINTS, 0, ptsBuf.count);

          context.enable(context.BLEND);
          context.blendFunc(context.SRC_ALPHA, context.ONE_MINUS_SRC_ALPHA);
          context.depthMask(false);

          context.uniform1f(uniforms.uAlpha, 0.09);
          bindAttributes(connBuf.buffer);
          context.drawArrays(context.LINES, 0, connBuf.count);

          context.uniform1f(uniforms.uAlpha, 0.36);
          context.uniform1f(uniforms.uBias, 0.004);
          bindAttributes(hairBuf.buffer);
          context.drawArrays(context.LINES, 0, hairBuf.count);
        }

        // In reduced-motion mode once fully revealed, stop scheduling redundant frames
        if (isReduced && activeRef.current && revealProgress >= 1) {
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
        window.removeEventListener("pointermove", handlePointerMove);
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
          revealMs={ANIMATION_TIMING.flowerRevealMs}
        />
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full touch-none"
      aria-label="Procedural 3D Stargazer lily"
      role="img"
    />
  );
}
