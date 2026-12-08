"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type MutableRefObject,
} from "react";

export interface GalaxyHandle {
  triggerWarp: (normX?: number, normY?: number) => void;
}

export interface GalaxyProps {
  focal?: [number, number];
  rotation?: [number, number];
  starSpeed?: number;
  density?: number;
  hueShift?: number;
  disableAnimation?: boolean;
  speed?: number;
  mouseInteraction?: boolean;
  glowIntensity?: number;
  saturation?: number;
  mouseRepulsion?: boolean;
  repulsionStrength?: number;
  twinkleIntensity?: number;
  rotationSpeed?: number;
  autoCenterRepulsion?: number;
  transparent?: boolean;
  lightMode?: boolean;
  starColors?: [string, string, string] | string[];
  starSize?: number;
  flareIntensity?: number;
  layers?: number;
  direction?: "forward" | "backward";
  clickWarp?: boolean;
  intro?: boolean;
  backgroundColor?: string;
  opacity?: number;
  dpr?: number;
  className?: string;
  style?: CSSProperties;
  /** Optional continuous progress refs updated by timeline without React re-renders. */
  revealRef?: MutableRefObject<number>;
  collapseRef?: MutableRefObject<number>;
  fadeOutRef?: MutableRefObject<number>;
  onContextUnavailable?: () => void;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0.96, 0.93, 0.89];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uFocal;
uniform float uDensity;
uniform float uStarSpeed;
uniform float uGlow;
uniform float uTwinkle;
uniform float uRotSpeed;
uniform float uStarSize;
uniform float uFlare;
uniform float uLayers;
uniform float uOpacity;
uniform float uReveal;
uniform float uCollapse;
uniform float uWarpBoost;
uniform vec2 uWarpCenter;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.3);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  float h1 = hash21(p);
  float h2 = hash21(p + 19.37);
  return vec2(h1, h2);
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float renderStarCell(vec2 cellUv, vec2 seed, float sizeMul, float flareAmt, float twinklePhase) {
  vec2 offset = (seed - 0.5) * 0.72;
  vec2 delta = cellUv - offset;
  float dist = length(delta);

  float coreRadius = max(0.014, 0.032 * sizeMul);
  float core = smoothstep(coreRadius, 0.0, dist);
  float halo = exp(-dist * dist * 46.0 / max(0.35, sizeMul)) * uGlow * 2.2;

  float crossAxis = exp(-abs(delta.x) * 44.0) * exp(-abs(delta.y) * 9.5)
                  + exp(-abs(delta.y) * 44.0) * exp(-abs(delta.x) * 9.5);
  float glare = crossAxis * 0.28 * flareAmt;

  float twinkle = 1.0 - uTwinkle * (0.5 - 0.5 * sin(uTime * 1.35 + twinklePhase * 6.28318));
  return (core + halo + glare) * twinkle;
}

void main() {
  float minDim = max(1.0, min(uResolution.x, uResolution.y));
  vec2 uv = (gl_FragCoord.xy - uResolution * uFocal) / minDim;

  // Gentle spatial pinch toward touch origin on warp, then slow draw toward center on collapse
  vec2 warpDelta = uv - (uWarpCenter - uFocal) * vec2(uResolution.x / minDim, uResolution.y / minDim);
  float warpDist = length(warpDelta);
  uv -= normalize(warpDelta + vec2(0.0001)) * (exp(-warpDist * 2.6) * uWarpBoost * 0.045);

  float collapseZoom = mix(1.0, 2.35, smoothstep(0.0, 1.0, uCollapse));
  vec2 warpedUv = uv * collapseZoom;

  float rotAngle = uTime * uRotSpeed;
  vec3 acc = vec3(0.0);
  float totalAlpha = 0.0;

  int layerCount = int(clamp(uLayers, 1.0, 4.0));
  for (int i = 0; i < 4; i++) {
    if (i >= layerCount) break;
    float fi = float(i);
    float depth = fract(fi * 0.25 + uTime * uStarSpeed * 0.028);
    float layerScale = mix(8.5, 2.6, depth) * max(0.45, uDensity);
    float depthFade = smoothstep(0.0, 0.22, depth) * smoothstep(1.0, 0.72, depth);

    vec2 p = rot2(rotAngle * (0.6 + fi * 0.22)) * warpedUv * layerScale + vec2(fi * 7.13, fi * 13.71);
    vec2 cellId = floor(p);
    vec2 cellUv = fract(p) - 0.5;

    vec2 rnd = hash22(cellId);
    float presence = step(0.68 - 0.12 * uDensity, rnd.x);
    if (presence > 0.5) {
      float starLum = renderStarCell(
        cellUv,
        rnd,
        uStarSize * mix(0.65, 1.15, rnd.y),
        uFlare * step(0.86, rnd.y),
        rnd.x + rnd.y
      );

      vec3 col = mix(uColorA, uColorB, smoothstep(0.25, 0.85, rnd.y));
      col = mix(col, uColorC, step(0.91, rnd.x) * 0.55);

      float contrib = starLum * depthFade * (0.48 + 0.52 * rnd.y);
      acc += col * contrib;
      totalAlpha = max(totalAlpha, clamp(contrib, 0.0, 1.0));
    }
  }

  // Faint deep-field milky warm haze centered softly away from hard edges
  float radialCenter = length(uv);
  float dustGlow = exp(-radialCenter * radialCenter * 1.85) * 0.045;
  acc += mix(uColorB, uColorC, 0.32) * dustGlow;

  float visibility = clamp(uReveal, 0.0, 1.0) * (1.0 - smoothstep(0.32, 0.96, uCollapse)) * uOpacity;
  vec3 finalCol = clamp(acc * visibility, 0.0, 1.0);
  float finalAlpha = clamp((totalAlpha + dustGlow) * visibility, 0.0, 1.0);

  fragColor = vec4(finalCol, finalAlpha);
}
`;

export const Galaxy = forwardRef<GalaxyHandle, GalaxyProps>(function Galaxy(
  {
    focal = [0.5, 0.5],
    starSpeed = 0.25,
    density = 0.75,
    disableAnimation = false,
    speed = 0.35,
    glowIntensity = 0.18,
    twinkleIntensity = 0.28,
    rotationSpeed = 0.025,
    starColors = ["#F5EDE4", "#E8D3B4", "#B21F3B"],
    starSize = 0.8,
    flareIntensity = 0.55,
    layers = 4,
    clickWarp = true,
    transparent = true,
    backgroundColor = "#050505",
    opacity = 0.8,
    dpr,
    className = "",
    style,
    revealRef,
    collapseRef,
    fadeOutRef,
    onContextUnavailable,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const warpRef = useRef<{ boost: number; nx: number; ny: number }>({
    boost: 0,
    nx: 0.5,
    ny: 0.5,
  });

  const configRef = useRef({
    focal,
    starSpeed,
    density,
    disableAnimation,
    speed,
    glowIntensity,
    twinkleIntensity,
    rotationSpeed,
    starColors,
    starSize,
    flareIntensity,
    layers,
    opacity,
  });

  useEffect(() => {
    configRef.current = {
      focal,
      starSpeed,
      density,
      disableAnimation,
      speed,
      glowIntensity,
      twinkleIntensity,
      rotationSpeed,
      starColors,
      starSize,
      flareIntensity,
      layers,
      opacity,
    };
  });

  useImperativeHandle(
    ref,
    () => ({
      triggerWarp(normX = 0.5, normY = 0.5) {
        if (!clickWarp || disableAnimation) return;
        warpRef.current.nx = normX;
        warpRef.current.ny = normY;
        warpRef.current.boost = 1.0;
      },
    }),
    [clickWarp, disableAnimation]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: transparent,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      premultipliedAlpha: false,
    });

    if (!gl) {
      onContextUnavailable?.();
      return;
    }

    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      onContextUnavailable?.();
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      onContextUnavailable?.();
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      onContextUnavailable?.();
      return;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const locPos = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);

    const uLoc = {
      res: gl.getUniformLocation(program, "uResolution"),
      time: gl.getUniformLocation(program, "uTime"),
      focal: gl.getUniformLocation(program, "uFocal"),
      density: gl.getUniformLocation(program, "uDensity"),
      starSpeed: gl.getUniformLocation(program, "uStarSpeed"),
      glow: gl.getUniformLocation(program, "uGlow"),
      twinkle: gl.getUniformLocation(program, "uTwinkle"),
      rotSpeed: gl.getUniformLocation(program, "uRotSpeed"),
      starSize: gl.getUniformLocation(program, "uStarSize"),
      flare: gl.getUniformLocation(program, "uFlare"),
      layers: gl.getUniformLocation(program, "uLayers"),
      opacity: gl.getUniformLocation(program, "uOpacity"),
      reveal: gl.getUniformLocation(program, "uReveal"),
      collapse: gl.getUniformLocation(program, "uCollapse"),
      warpBoost: gl.getUniformLocation(program, "uWarpBoost"),
      warpCenter: gl.getUniformLocation(program, "uWarpCenter"),
      colorA: gl.getUniformLocation(program, "uColorA"),
      colorB: gl.getUniformLocation(program, "uColorB"),
      colorC: gl.getUniformLocation(program, "uColorC"),
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const targetDpr = Math.min(dpr ?? (window.devicePixelRatio || 1), 2);
      const w = Math.max(1, Math.round(rect.width * targetDpr));
      const h = Math.max(1, Math.round(rect.height * targetDpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };
    resize();
    window.addEventListener("resize", resize);

    let disposed = false;
    let rafId = 0;
    let simTime = 0;
    let lastNow = performance.now();

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      onContextUnavailable?.();
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);

    const renderFrame = (now: number) => {
      if (disposed || document.hidden) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const cfg = configRef.current;

      if (!cfg.disableAnimation) {
        simTime += dt * cfg.speed;
      }
      if (warpRef.current.boost > 0) {
        warpRef.current.boost = Math.max(0, warpRef.current.boost - dt * 1.45);
      }

      gl.useProgram(program);
      gl.bindVertexArray(vao);

      if (transparent) {
        gl.clearColor(0, 0, 0, 0);
      } else {
        const [br, bg, bb] = hexToRgbTuple(backgroundColor);
        gl.clearColor(br, bg, bb, 1);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);

      const fade = fadeOutRef ? Math.max(0, 1 - fadeOutRef.current) : 1;
      const [rA, gA, bA] = hexToRgbTuple(cfg.starColors[0] ?? "#F5EDE4");
      const [rB, gB, bB] = hexToRgbTuple(cfg.starColors[1] ?? "#E8D3B4");
      const [rC, gC, bC] = hexToRgbTuple(cfg.starColors[2] ?? "#B21F3B");

      gl.uniform2f(uLoc.res, canvas.width, canvas.height);
      gl.uniform1f(uLoc.time, simTime);
      gl.uniform2f(uLoc.focal, cfg.focal[0], cfg.focal[1]);
      gl.uniform1f(uLoc.density, cfg.density);
      gl.uniform1f(uLoc.starSpeed, cfg.starSpeed);
      gl.uniform1f(uLoc.glow, cfg.glowIntensity);
      gl.uniform1f(uLoc.twinkle, cfg.twinkleIntensity);
      gl.uniform1f(uLoc.rotSpeed, cfg.rotationSpeed);
      gl.uniform1f(uLoc.starSize, cfg.starSize);
      gl.uniform1f(uLoc.flare, cfg.flareIntensity);
      gl.uniform1f(uLoc.layers, cfg.layers);
      gl.uniform1f(uLoc.opacity, cfg.opacity * fade);
      gl.uniform1f(uLoc.reveal, revealRef ? revealRef.current : 1);
      gl.uniform1f(uLoc.collapse, collapseRef ? collapseRef.current : 0);
      gl.uniform1f(uLoc.warpBoost, warpRef.current.boost);
      gl.uniform2f(uLoc.warpCenter, warpRef.current.nx, 1.0 - warpRef.current.ny);
      gl.uniform3f(uLoc.colorA, rA, gA, bA);
      gl.uniform3f(uLoc.colorB, rB, gB, bB);
      gl.uniform3f(uLoc.colorC, rC, gC, bC);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (!cfg.disableAnimation) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        rafId = 0;
      }
    };

    const startLoop = () => {
      if (!disposed && !rafId && !document.hidden) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const handleVisibility = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!document.hidden) {
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    startLoop();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [backgroundColor, collapseRef, dpr, fadeOutRef, onContextUnavailable, revealRef, transparent]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full ${className}`}
      style={style}
    />
  );
});
