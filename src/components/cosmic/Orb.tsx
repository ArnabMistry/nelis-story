"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type MutableRefObject,
} from "react";

export interface OrbHandle {
  triggerPulse: () => void;
}

export interface OrbProps {
  colors?: [string, string, string] | string[];
  hue?: number;
  backgroundColor?: string;
  size?: number;
  glow?: number;
  bleed?: number;
  wobble?: number;
  highlight?: number;
  trail?: number;
  tiltX?: number;
  tiltY?: number;
  speed?: number;
  hoverIntensity?: number;
  rotateOnHover?: boolean;
  forceHoverState?: boolean;
  followCursor?: boolean;
  clickPulse?: boolean;
  intro?: boolean;
  opacity?: number;
  paused?: boolean;
  dpr?: number;
  className?: string;
  style?: CSSProperties;
  /** Timeline-driven breathing, convergence bloom, and final pinpoint collapse refs. */
  revealRef?: MutableRefObject<number>;
  breathRef?: MutableRefObject<number>;
  bloomRef?: MutableRefObject<number>;
  collapseRef?: MutableRefObject<number>;
  pinpointRef?: MutableRefObject<number>;
  onContextUnavailable?: () => void;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0.96, 0.93, 0.89];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

const ORB_VERTEX_SRC = `#version 300 es
precision highp float;
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const ORB_FRAGMENT_SRC = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
uniform float uSize;
uniform float uGlow;
uniform float uBleed;
uniform float uWobble;
uniform float uHighlight;
uniform float uOpacity;
uniform float uReveal;
uniform float uBreath;
uniform float uKick;
uniform float uBloom;
uniform float uCollapse;
uniform float uPinpoint;
uniform vec3 uColorIvory;
uniform vec3 uColorChampagne;
uniform vec3 uColorRose;

out vec4 fragColor;

void main() {
  float minDim = max(1.0, min(uResolution.x, uResolution.y));
  vec2 centered = (gl_FragCoord.xy - uResolution * 0.5) / minDim;

  // Shrink cleanly toward exact single point during collapse phase
  float radiusScale = mix(uSize * 0.22, uSize * 0.34, clamp(uBloom, 0.0, 1.0));
  radiusScale = mix(radiusScale, 0.018, smoothstep(0.0, 1.0, uCollapse));

  float dist = length(centered);
  float angle = atan(centered.y, centered.x);

  // Subtle slow celestial atmospheric micro-shimmer (kept serene, never loud)
  float atmWave = 1.0 + uWobble * 0.08 * sin(angle * 3.0 + uTime * 1.4) * cos(angle * 2.0 - uTime * 0.9);
  float normDist = (dist / max(0.008, radiusScale)) * atmWave;

  // Central star nucleus + champagne inner glow + ultra-subtle muted-rose outer atmosphere
  float coreFalloff = exp(-normDist * normDist * mix(28.0, 14.0, clamp(uBloom, 0.0, 1.0)));
  float innerGlow = exp(-normDist * 4.4) * 0.36 * uGlow;
  float roseAtmosphere = exp(-normDist * 2.15) * 0.16 * uBleed;

  // Restrained touch-response surface echo wave
  float pulseRingRadius = mix(0.25, 2.8, clamp(1.0 - uKick, 0.0, 1.0));
  float pulseWave = exp(-pow((normDist - pulseRingRadius) * 4.2, 2.0)) * uKick * 0.38;

  // Breathing & convergence amplification
  float breathFactor = 0.82 + 0.32 * clamp(uBreath, 0.0, 1.0);
  float bloomIntensity = 1.0 + uBloom * 1.35;

  // Collapsing into final centered pinpoint that fades out serenely into darkness
  float pinpointMask = 1.0 - smoothstep(0.0, 1.0, uPinpoint);
  float collapseFade = mix(1.0, 0.72, smoothstep(0.25, 0.85, uCollapse)) * pinpointMask;

  vec3 col = uColorIvory * (coreFalloff * (0.95 + 0.35 * uHighlight) + pulseWave) * breathFactor * bloomIntensity;
  col += uColorChampagne * (innerGlow * breathFactor + pulseWave * 0.55) * mix(1.0, 1.25, uBloom);
  col += uColorRose * roseAtmosphere * (0.85 + uBloom * 0.9) * (1.0 - smoothstep(0.4, 0.95, uCollapse));

  float alpha = clamp((coreFalloff + innerGlow + roseAtmosphere + pulseWave) * uOpacity * uReveal * collapseFade, 0.0, 1.0);
  col *= uReveal * uOpacity * collapseFade;

  fragColor = vec4(clamp(col, 0.0, 1.0), alpha);
}
`;

export const Orb = forwardRef<OrbHandle, OrbProps>(function Orb(
  {
    colors = ["#F5EDE4", "#E8D3B4", "#B21F3B"],
    size = 0.48,
    glow = 1.25,
    bleed = 0.25,
    wobble = 0.12,
    highlight = 0.65,
    speed = 0.3,
    clickPulse = true,
    opacity = 0.72,
    paused = false,
    dpr,
    className = "",
    style,
    revealRef,
    breathRef,
    bloomRef,
    collapseRef,
    pinpointRef,
    onContextUnavailable,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const kickRef = useRef(0);

  const cfgRef = useRef({
    colors,
    size,
    glow,
    bleed,
    wobble,
    highlight,
    speed,
    opacity,
    paused,
  });

  useEffect(() => {
    cfgRef.current = {
      colors,
      size,
      glow,
      bleed,
      wobble,
      highlight,
      speed,
      opacity,
      paused,
    };
  });

  useImperativeHandle(
    ref,
    () => ({
      triggerPulse() {
        if (!clickPulse || cfgRef.current.paused) return;
        kickRef.current = 1.0;
      },
    }),
    [clickPulse]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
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

    const vs = compile(gl.VERTEX_SHADER, ORB_VERTEX_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, ORB_FRAGMENT_SRC);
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
      size: gl.getUniformLocation(program, "uSize"),
      glow: gl.getUniformLocation(program, "uGlow"),
      bleed: gl.getUniformLocation(program, "uBleed"),
      wobble: gl.getUniformLocation(program, "uWobble"),
      highlight: gl.getUniformLocation(program, "uHighlight"),
      opacity: gl.getUniformLocation(program, "uOpacity"),
      reveal: gl.getUniformLocation(program, "uReveal"),
      breath: gl.getUniformLocation(program, "uBreath"),
      kick: gl.getUniformLocation(program, "uKick"),
      bloom: gl.getUniformLocation(program, "uBloom"),
      collapse: gl.getUniformLocation(program, "uCollapse"),
      pinpoint: gl.getUniformLocation(program, "uPinpoint"),
      cIvory: gl.getUniformLocation(program, "uColorIvory"),
      cChampagne: gl.getUniformLocation(program, "uColorChampagne"),
      cRose: gl.getUniformLocation(program, "uColorRose"),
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
      const cfg = cfgRef.current;

      if (!cfg.paused) {
        simTime += dt * cfg.speed;
      }
      if (kickRef.current > 0) {
        kickRef.current = Math.max(0, kickRef.current - dt * 1.15);
      }

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const [rI, gI, bI] = hexToRgbTuple(cfg.colors[0] ?? "#F5EDE4");
      const [rC, gC, bC] = hexToRgbTuple(cfg.colors[1] ?? "#E8D3B4");
      const [rR, gR, bR] = hexToRgbTuple(cfg.colors[2] ?? "#B21F3B");

      gl.uniform2f(uLoc.res, canvas.width, canvas.height);
      gl.uniform1f(uLoc.time, simTime);
      gl.uniform1f(uLoc.size, cfg.size);
      gl.uniform1f(uLoc.glow, cfg.glow);
      gl.uniform1f(uLoc.bleed, cfg.bleed);
      gl.uniform1f(uLoc.wobble, cfg.wobble);
      gl.uniform1f(uLoc.highlight, cfg.highlight);
      gl.uniform1f(uLoc.opacity, cfg.opacity);
      gl.uniform1f(uLoc.reveal, revealRef ? revealRef.current : 1);
      gl.uniform1f(uLoc.breath, breathRef ? breathRef.current : 0.5);
      gl.uniform1f(uLoc.kick, kickRef.current);
      gl.uniform1f(uLoc.bloom, bloomRef ? bloomRef.current : 0);
      gl.uniform1f(uLoc.collapse, collapseRef ? collapseRef.current : 0);
      gl.uniform1f(uLoc.pinpoint, pinpointRef ? pinpointRef.current : 0);
      gl.uniform3f(uLoc.cIvory, rI, gI, bI);
      gl.uniform3f(uLoc.cChampagne, rC, gC, bC);
      gl.uniform3f(uLoc.cRose, rR, gR, bR);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (!cfg.paused) {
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
  }, [bloomRef, breathRef, collapseRef, dpr, onContextUnavailable, pinpointRef, revealRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full ${className}`}
      style={style}
    />
  );
});
