/**
 * Single-context WebGL awakening effects renderer.
 *
 * Inspired selectively by:
 * - React Bits GlowCursor (https://reactbits.dev/animations/glow-cursor):
 *   pointer-driven luminous emission, smooth trailing light accumulation and dissipation.
 * - React Bits SplashCursor (https://reactbits.dev/animations/splash-cursor):
 *   localised fluid-like soft ripple response around touch coordinates.
 *
 * Adapted into a restrained champagne-pink botanical layer inside the existing
 * WebGL context with zero additional WebGL contexts or competing animation loops.
 */

import {
  AwakeningStateController,
  MAX_TRANSIENT_MOTES,
  computeEnergyCurveControl,
  evaluateQuadBezier,
} from "./awakeningState";

const QUAD_VS = `
attribute vec2 aQuad;
varying vec2 vNdc;

void main() {
  vNdc = aQuad;
  gl_Position = vec4(aQuad, 0.0, 1.0);
}
`;

const QUAD_FS = `
precision mediump float;
varying vec2 vNdc;

uniform float uAsp;
uniform vec2 uTouchPos;
uniform float uTouchAlpha;
uniform float uHoldProgress;
uniform float uRippleTime;

void main() {
  vec3 total = vec3(0.0);
  float outAlpha = 0.0;

  vec2 p = vec2(vNdc.x * uAsp, vNdc.y);

  // Touch imprint: warm ivory/champagne core, soft rose outer halo & radial light wave
  if (uTouchAlpha > 0.001) {
    vec2 tp = vec2(uTouchPos.x * uAsp, uTouchPos.y);
    float d = length(p - tp);

    vec3 champagne = vec3(1.0, 0.90, 0.83);
    vec3 rosePink = vec3(0.91, 0.54, 0.66);

    float coreGlow = exp(-d * d * (98.0 - 34.0 * uHoldProgress)) * (0.30 + 0.24 * uHoldProgress);
    float outerHalo = exp(-d * d * 14.0) * (0.11 + 0.12 * uHoldProgress);

    // Subtle SplashCursor-inspired fluid ripple expanding softly without forming a sharp ring outline
    float wavePhase = d * 38.0 - uRippleTime * 4.2;
    float rippleEnv = exp(-d * 18.0) * smoothstep(0.004, 0.04, d);
    float rippleWave = pow(max(0.0, sin(wavePhase)), 2.0) * rippleEnv * (0.08 + 0.06 * uHoldProgress);

    vec3 touchCol = mix(rosePink, champagne, clamp(coreGlow * 2.4, 0.0, 1.0));
    float touchIntensity = (coreGlow + outerHalo + rippleWave) * uTouchAlpha;

    total += touchCol * touchIntensity;
    outAlpha += touchIntensity;
  }

  if (outAlpha <= 0.001) {
    discard;
  }

  gl_FragColor = vec4(total, clamp(outAlpha, 0.0, 1.0));
}
`;

const PARTICLE_VS = `
attribute vec2 aPPos;
attribute vec3 aPCol;
attribute vec2 aPSizeAlpha; // x: point size (px), y: alpha

varying vec3 vPCol;
varying float vPAlpha;

void main() {
  vPCol = aPCol;
  vPAlpha = aPSizeAlpha.y;
  gl_Position = vec4(aPPos, 0.0, 1.0);
  gl_PointSize = aPSizeAlpha.x;
}
`;

const PARTICLE_FS = `
precision mediump float;
varying vec3 vPCol;
varying float vPAlpha;

void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) discard;
  float glow = exp(-r2 * 4.2);
  gl_FragColor = vec4(vPCol, vPAlpha * glow);
}
`;

export interface AwakeningRenderParams {
  aspect: number;
  dpr: number;
  time: number;
  pollenVisibility: number;
  flowerTargetNdc: readonly [number, number];
  state: AwakeningStateController;
  reducedMotion: boolean;
}

interface PollenSeed {
  angle: number;
  radius: number;
  speed: number;
  bobPhase: number;
  size: number;
  pinkMix: number;
}

const MAX_PARTICLES = 220;
const FLOATS_PER_PARTICLE = 7; // x, y, r, g, b, size, alpha

function compile(
  gl: WebGLRenderingContext,
  type: number,
  src: string
): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error("Unable to allocate awakening shader.");
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s) || "Awakening shader compile error";
    gl.deleteShader(s);
    throw new Error(log);
  }
  return s;
}

function link(
  gl: WebGLRenderingContext,
  vs: WebGLShader,
  fs: WebGLShader
): WebGLProgram {
  const prog = gl.createProgram();
  if (!prog) throw new Error("Unable to allocate awakening program.");
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || "Awakening link error");
  }
  return prog;
}

export class AwakeningRenderer {
  private gl: WebGLRenderingContext;
  private quadProgram: WebGLProgram;
  private quadVs: WebGLShader;
  private quadFs: WebGLShader;
  private quadBuffer: WebGLBuffer;
  private quadAttrib: number;
  private quadUniforms: {
    uAsp: WebGLUniformLocation | null;
    uTouchPos: WebGLUniformLocation | null;
    uTouchAlpha: WebGLUniformLocation | null;
    uHoldProgress: WebGLUniformLocation | null;
    uRippleTime: WebGLUniformLocation | null;
  };

  private ptProgram: WebGLProgram;
  private ptVs: WebGLShader;
  private ptFs: WebGLShader;
  private ptBuffer: WebGLBuffer;
  private ptData = new Float32Array(MAX_PARTICLES * FLOATS_PER_PARTICLE);
  private ptAttribs: {
    aPPos: number;
    aPCol: number;
    aPSizeAlpha: number;
  };

  private pollenSeeds: PollenSeed[];

  constructor(gl: WebGLRenderingContext) {
    this.gl = gl;

    this.quadVs = compile(gl, gl.VERTEX_SHADER, QUAD_VS);
    this.quadFs = compile(gl, gl.FRAGMENT_SHADER, QUAD_FS);
    this.quadProgram = link(gl, this.quadVs, this.quadFs);
    this.quadAttrib = gl.getAttribLocation(this.quadProgram, "aQuad");
    this.quadUniforms = {
      uAsp: gl.getUniformLocation(this.quadProgram, "uAsp"),
      uTouchPos: gl.getUniformLocation(this.quadProgram, "uTouchPos"),
      uTouchAlpha: gl.getUniformLocation(this.quadProgram, "uTouchAlpha"),
      uHoldProgress: gl.getUniformLocation(this.quadProgram, "uHoldProgress"),
      uRippleTime: gl.getUniformLocation(this.quadProgram, "uRippleTime"),
    };

    const qb = gl.createBuffer();
    if (!qb) throw new Error("Unable to allocate quad buffer.");
    this.quadBuffer = qb;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    this.ptVs = compile(gl, gl.VERTEX_SHADER, PARTICLE_VS);
    this.ptFs = compile(gl, gl.FRAGMENT_SHADER, PARTICLE_FS);
    this.ptProgram = link(gl, this.ptVs, this.ptFs);
    this.ptAttribs = {
      aPPos: gl.getAttribLocation(this.ptProgram, "aPPos"),
      aPCol: gl.getAttribLocation(this.ptProgram, "aPCol"),
      aPSizeAlpha: gl.getAttribLocation(this.ptProgram, "aPSizeAlpha"),
    };

    const pb = gl.createBuffer();
    if (!pb) throw new Error("Unable to allocate awakening particle buffer.");
    this.ptBuffer = pb;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.ptData.byteLength, gl.DYNAMIC_DRAW);

    // Deterministic subtle glowing pollen seeds (16 motes)
    let seed = 104729;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    this.pollenSeeds = Array.from({ length: 16 }, () => ({
      angle: nextRand() * Math.PI * 2,
      radius: 0.16 + nextRand() * 0.28,
      speed: (nextRand() < 0.5 ? -1 : 1) * (0.08 + nextRand() * 0.12),
      bobPhase: nextRand() * Math.PI * 2,
      size: 4.5 + nextRand() * 4.5,
      pinkMix: nextRand(),
    }));
  }

  private pushParticle(
    count: number,
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
    size: number,
    alpha: number
  ): number {
    if (count >= MAX_PARTICLES) return count;
    const base = count * FLOATS_PER_PARTICLE;
    this.ptData[base] = x;
    this.ptData[base + 1] = y;
    this.ptData[base + 2] = r;
    this.ptData[base + 3] = g;
    this.ptData[base + 4] = b;
    this.ptData[base + 5] = size;
    this.ptData[base + 6] = alpha;
    return count + 1;
  }

  render(params: AwakeningRenderParams, maxFlowerAttribs = 5): void {
    const gl = this.gl;
    const {
      aspect,
      dpr,
      time,
      pollenVisibility,
      flowerTargetNdc,
      state,
      reducedMotion,
    } = params;

    const {
      touchNdcX,
      touchNdcY,
      touchAlpha,
      holdProgress,
      rippleTime,
      streamFade: streamActive,
      streamHead,
      streamTail,
    } = state;

    const hasQuad = touchAlpha > 0.001;
    let ptCount = 0;

    // A. Ambient glowing pollen around the solitary flower
    if (pollenVisibility > 0.01 && !reducedMotion) {
      for (let i = 0; i < this.pollenSeeds.length; i++) {
        const p = this.pollenSeeds[i];
        const ang = p.angle + time * p.speed;
        const rx = p.radius / Math.max(0.45, Math.min(1.4, aspect));
        const ry = p.radius * 0.85;
        const x =
          Math.cos(ang) * rx + 0.025 * Math.sin(time * 0.45 + p.bobPhase);
        const y =
          Math.sin(ang) * ry + 0.03 * Math.cos(time * 0.38 + p.bobPhase);
        const twinkle =
          0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 1.1 + p.bobPhase));
        const r = 1.0 - 0.08 * p.pinkMix;
        const g = 0.88 - 0.34 * p.pinkMix;
        const b = 0.81 - 0.12 * p.pinkMix;

        ptCount = this.pushParticle(
          ptCount,
          x,
          y,
          r,
          g,
          b,
          p.size * dpr,
          0.36 * twinkle * pollenVisibility
        );
      }
    }

    // B. Phase Zero: subtle wandering champagne spark + delicate curved light strand + soft dissolve
    if (!reducedMotion && state.sparkActive && state.sparkAlpha > 0.002) {
      const sa = state.sparkAlpha;
      const trailSpan = state.sparkTrailEnd - state.sparkTrailStart;
      if (trailSpan > 0.01) {
        const strandSamples = 20;
        for (let i = 0; i < strandSamples; i++) {
          const frac = i / (strandSamples - 1);
          const u = state.sparkTrailStart + frac * trailSpan;
          const [sx, sy] = evaluateQuadBezier(
            state.sparkStartX,
            state.sparkStartY,
            state.sparkCtrlX,
            state.sparkCtrlY,
            state.sparkEndX,
            state.sparkEndY,
            u
          );
          const taper = Math.pow(frac, 1.35) * (1 - 0.15 * frac);
          ptCount = this.pushParticle(
            ptCount,
            sx,
            sy,
            0.96,
            0.84,
            0.73,
            (2.8 + 2.6 * frac) * dpr,
            0.28 * taper * sa
          );
        }
      }

      // Outer warm champagne aura + crisp inner spark head
      ptCount = this.pushParticle(
        ptCount,
        state.sparkPosX,
        state.sparkPosY,
        0.93,
        0.82,
        0.7,
        12.5 * dpr,
        0.38 * sa
      );
      ptCount = this.pushParticle(
        ptCount,
        state.sparkPosX,
        state.sparkPosY,
        0.99,
        0.95,
        0.9,
        5.8 * dpr,
        0.82 * sa
      );

      // Dissolve into a few slow drifting motes after brushing the flower
      if (state.sparkDissolveAlpha > 0.005) {
        for (let i = 0; i < 6; i++) {
          const angle = i * 1.05 + state.sparkCycleIndex * 0.8;
          const drift = state.sparkDissolveProgress * (0.045 + (i % 3) * 0.018);
          ptCount = this.pushParticle(
            ptCount,
            state.sparkEndX + Math.cos(angle) * drift,
            state.sparkEndY + Math.sin(angle) * drift,
            0.94,
            0.81,
            0.71,
            3.6 * dpr,
            0.44 * state.sparkDissolveAlpha
          );
        }
      }
    }

    // C. Touch gathering motes + curved Bezier energy filament & travelling light motes
    if (touchAlpha > 0.002) {
      const gatherCount = reducedMotion ? 0 : 12;
      for (let i = 0; i < gatherCount; i++) {
        const phase = (i / gatherCount) * Math.PI * 2;
        const cycle = (time * 0.85 + i * 0.19) % 1;
        const radius = (1 - cycle) * (0.14 - 0.04 * holdProgress);
        const ang = phase + cycle * 2.4;
        const gx = touchNdcX + (Math.cos(ang) * radius) / Math.max(0.5, aspect);
        const gy = touchNdcY + Math.sin(ang) * radius;
        const fade = Math.sin(cycle * Math.PI) * touchAlpha;
        ptCount = this.pushParticle(
          ptCount,
          gx,
          gy,
          1.0,
          0.85,
          0.79,
          (4.0 + 2.8 * holdProgress) * dpr,
          0.52 * fade
        );
      }
    }

    if (streamActive > 0.002 && streamHead > streamTail + 0.005) {
      const [ctrlX, ctrlY] = computeEnergyCurveControl(
        touchNdcX,
        touchNdcY,
        flowerTargetNdc[0],
        flowerTargetNdc[1],
        time
      );

      // Soft tapered luminous filament made of overlapping Gaussian point-sprites
      const filamentSteps = 72;
      for (let i = 0; i < filamentSteps; i++) {
        const u = streamTail + (i / (filamentSteps - 1)) * (streamHead - streamTail);
        const [bx, by] = evaluateQuadBezier(
          touchNdcX,
          touchNdcY,
          ctrlX,
          ctrlY,
          flowerTargetNdc[0],
          flowerTargetNdc[1],
          u
        );
        const edgeSoftness = Math.sin(
          ((u - streamTail) / Math.max(0.01, streamHead - streamTail)) * Math.PI
        );
        const size = (4.0 + 3.4 * edgeSoftness + 2.2 * holdProgress) * dpr;
        const alpha = (0.075 + 0.135 * holdProgress) * edgeSoftness * streamActive;
        ptCount = this.pushParticle(
          ptCount,
          bx,
          by,
          0.99,
          0.86 - 0.16 * u,
          0.78 - 0.06 * u,
          size,
          alpha
        );
      }

      // Subtle leading light bead at the frontier of the stream
      const [hx, hy] = evaluateQuadBezier(
        touchNdcX,
        touchNdcY,
        ctrlX,
        ctrlY,
        flowerTargetNdc[0],
        flowerTargetNdc[1],
        streamHead
      );
      ptCount = this.pushParticle(
        ptCount,
        hx,
        hy,
        0.99,
        0.94,
        0.88,
        (7.5 + 3.5 * holdProgress) * dpr,
        (0.55 + 0.3 * holdProgress) * streamActive
      );

      // Travelling luminous motes riding along the curved stream towards the flower
      if (!reducedMotion) {
        const travelerCount = 18;
        for (let i = 0; i < travelerCount; i++) {
          const offset = i / travelerCount;
          const rawT = (time * (0.65 + 0.35 * holdProgress) + offset) % 1;
          if (rawT < streamTail || rawT > streamHead) continue;
          const [tx, ty] = evaluateQuadBezier(
            touchNdcX,
            touchNdcY,
            ctrlX,
            ctrlY,
            flowerTargetNdc[0],
            flowerTargetNdc[1],
            rawT
          );
          const spanFade = Math.sin(
            ((rawT - streamTail) / Math.max(0.01, streamHead - streamTail)) *
              Math.PI
          );
          ptCount = this.pushParticle(
            ptCount,
            tx,
            ty,
            1.0,
            0.89,
            0.81,
            (4.8 + 3.0 * spanFade) * dpr,
            0.6 * spanFade * streamActive
          );
        }
      }
    }

    // D. Early-release dissolve motes + Stage 5 completion outward sparkle
    for (let i = 0; i < MAX_TRANSIENT_MOTES; i++) {
      if (state.moteActive[i] === 0) continue;
      const life = state.moteLife[i];
      if (life <= 0) continue;
      const frac = state.moteAge[i] / life;
      if (frac >= 1) continue;
      const alpha = Math.sin(frac * Math.PI) * (state.moteActive[i] === 2 ? 0.78 : 0.62);
      const tone = state.moteTone[i];
      const r = 0.98 - 0.1 * tone;
      const g = 0.88 - 0.32 * tone;
      const b = 0.8 - 0.24 * tone;
      ptCount = this.pushParticle(
        ptCount,
        state.moteX[i],
        state.moteY[i],
        r,
        g,
        b,
        state.moteSize[i] * dpr * (1 - frac * 0.35),
        alpha
      );
    }

    if (!hasQuad && ptCount === 0) {
      return;
    }

    // Disable flower attribute slots temporarily before switching programs
    for (let i = 0; i < maxFlowerAttribs; i++) {
      gl.disableVertexAttribArray(i);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    if (hasQuad) {
      gl.useProgram(this.quadProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
      gl.enableVertexAttribArray(this.quadAttrib);
      gl.vertexAttribPointer(this.quadAttrib, 2, gl.FLOAT, false, 8, 0);

      gl.uniform1f(this.quadUniforms.uAsp, aspect);
      gl.uniform2f(this.quadUniforms.uTouchPos, touchNdcX, touchNdcY);
      gl.uniform1f(this.quadUniforms.uTouchAlpha, touchAlpha);
      gl.uniform1f(this.quadUniforms.uHoldProgress, holdProgress);
      gl.uniform1f(this.quadUniforms.uRippleTime, rippleTime);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disableVertexAttribArray(this.quadAttrib);
    }

    if (ptCount > 0) {
      gl.useProgram(this.ptProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.ptData.subarray(0, ptCount * FLOATS_PER_PARTICLE)
      );

      const stride = FLOATS_PER_PARTICLE * 4;
      gl.enableVertexAttribArray(this.ptAttribs.aPPos);
      gl.vertexAttribPointer(this.ptAttribs.aPPos, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.ptAttribs.aPCol);
      gl.vertexAttribPointer(this.ptAttribs.aPCol, 3, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(this.ptAttribs.aPSizeAlpha);
      gl.vertexAttribPointer(
        this.ptAttribs.aPSizeAlpha,
        2,
        gl.FLOAT,
        false,
        stride,
        20
      );

      gl.drawArrays(gl.POINTS, 0, ptCount);

      gl.disableVertexAttribArray(this.ptAttribs.aPPos);
      gl.disableVertexAttribArray(this.ptAttribs.aPCol);
      gl.disableVertexAttribArray(this.ptAttribs.aPSizeAlpha);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteBuffer(this.ptBuffer);
    gl.deleteProgram(this.quadProgram);
    gl.deleteShader(this.quadVs);
    gl.deleteShader(this.quadFs);
    gl.deleteProgram(this.ptProgram);
    gl.deleteShader(this.ptVs);
    gl.deleteShader(this.ptFs);
  }
}
