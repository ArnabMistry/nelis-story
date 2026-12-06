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
uniform vec2 uDemoPos;
uniform float uDemoRingAlpha;
uniform float uDemoFill;

void main() {
  vec3 total = vec3(0.0);
  float outAlpha = 0.0;

  vec2 p = vec2(vNdc.x * uAsp, vNdc.y);

  // 1. Touch imprint: champagne/pink glow + soft expanding ripple + gathering field
  if (uTouchAlpha > 0.001) {
    vec2 tp = vec2(uTouchPos.x * uAsp, uTouchPos.y);
    float d = length(p - tp);

    vec3 champagne = vec3(1.0, 0.89, 0.82);
    vec3 rosePink = vec3(0.94, 0.56, 0.69);

    float coreGlow = exp(-d * d * (95.0 - 30.0 * uHoldProgress)) * (0.28 + 0.24 * uHoldProgress);
    float outerHalo = exp(-d * d * 14.0) * (0.09 + 0.12 * uHoldProgress);

    // Subtle SplashCursor-inspired fluid water-of-light ripples expanding outward
    float wavePhase = d * 52.0 - uRippleTime * 5.0;
    float rippleEnv = exp(-d * 13.0) * smoothstep(0.004, 0.035, d);
    float rippleWave = pow(max(0.0, sin(wavePhase)), 4.0) * rippleEnv * (0.22 + 0.18 * uHoldProgress);

    // Delicate tightening energy-field hairline
    float fieldRadius = mix(0.072, 0.036, uHoldProgress);
    float fieldRing = exp(-pow((d - fieldRadius) * 210.0, 2.0)) * (0.22 + 0.30 * uHoldProgress);

    vec3 touchCol = mix(rosePink, champagne, clamp(coreGlow * 2.2 + fieldRing, 0.0, 1.0));
    float touchIntensity = (coreGlow + outerHalo + rippleWave + fieldRing) * uTouchAlpha;

    total += touchCol * touchIntensity;
    outAlpha += touchIntensity;
  }

  // 2. One-time invitation demonstration ring & gradual fill
  if (uDemoRingAlpha > 0.001) {
    vec2 dp = vec2(uDemoPos.x * uAsp, uDemoPos.y);
    vec2 diff = p - dp;
    float d = length(diff);

    vec3 champagne = vec3(1.0, 0.85, 0.80);
    vec3 softPink = vec3(0.95, 0.60, 0.72);

    float ringR = 0.036;
    float baseRing = exp(-pow((d - ringR) * 130.0, 2.0)) * 0.13;

    // Clockwise angular fill from 12 o'clock (0..1)
    float angle = atan(diff.x, diff.y); // -PI..PI, 0 at top
    float normAngle = mod(angle + 6.2831853, 6.2831853) / 6.2831853;
    float fillEdge = uDemoFill * 1.04 - 0.02;
    float arcMask = 1.0 - smoothstep(fillEdge - 0.025, fillEdge + 0.025, normAngle);
    float fillArc = exp(-pow((d - ringR) * 115.0, 2.0)) * arcMask * step(0.005, uDemoFill) * 0.34;

    float centerPulse = exp(-d * d * 280.0) * (0.20 + 0.18 * uDemoFill);
    float innerFillGlow = exp(-d * d * 68.0) * (0.04 + 0.09 * uDemoFill);

    float demoIntensity = (baseRing + fillArc + centerPulse + innerFillGlow) * uDemoRingAlpha;
    vec3 demoCol = mix(softPink, champagne, 0.45 + 0.40 * uDemoFill);

    total += demoCol * demoIntensity;
    outAlpha += demoIntensity;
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
  touchNdc: readonly [number, number];
  touchAlpha: number;
  holdProgress: number;
  rippleTime: number;
  streamActive: number;
  streamHead: number;
  streamTail: number;
  flowerTargetNdc: readonly [number, number];
  demoPosNdc: readonly [number, number];
  demoParticleAlpha: number;
  demoRingAlpha: number;
  demoFill: number;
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

const MAX_PARTICLES = 160;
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

function quadBezier(
  p0: readonly [number, number],
  ctrl: readonly [number, number],
  p1: readonly [number, number],
  t: number
): [number, number] {
  const m = 1 - t;
  return [
    m * m * p0[0] + 2 * m * t * ctrl[0] + t * t * p1[0],
    m * m * p0[1] + 2 * m * t * ctrl[1] + t * t * p1[1],
  ];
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
    uDemoPos: WebGLUniformLocation | null;
    uDemoRingAlpha: WebGLUniformLocation | null;
    uDemoFill: WebGLUniformLocation | null;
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
      uDemoPos: gl.getUniformLocation(this.quadProgram, "uDemoPos"),
      uDemoRingAlpha: gl.getUniformLocation(this.quadProgram, "uDemoRingAlpha"),
      uDemoFill: gl.getUniformLocation(this.quadProgram, "uDemoFill"),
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
      touchNdc,
      touchAlpha,
      holdProgress,
      rippleTime,
      streamActive,
      streamHead,
      streamTail,
      flowerTargetNdc,
      demoPosNdc,
      demoParticleAlpha,
      demoRingAlpha,
      demoFill,
      reducedMotion,
    } = params;

    const hasQuad = touchAlpha > 0.001 || demoRingAlpha > 0.001;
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
          0.38 * twinkle * pollenVisibility
        );
      }
    }

    // B. One-time demonstration particle
    if (demoParticleAlpha > 0.002) {
      const pulse = 1 + 0.2 * Math.sin(time * 2.8);
      ptCount = this.pushParticle(
        ptCount,
        demoPosNdc[0],
        demoPosNdc[1],
        1.0,
        0.84,
        0.79,
        10.5 * dpr * pulse,
        0.72 * demoParticleAlpha
      );
    }

    // C. Touch gathering motes + curved Bezier energy filament & travelling light motes
    if (touchAlpha > 0.002) {
      const gatherCount = reducedMotion ? 0 : 14;
      for (let i = 0; i < gatherCount; i++) {
        const phase = (i / gatherCount) * Math.PI * 2;
        const cycle = (time * 0.85 + i * 0.19) % 1;
        const radius = (1 - cycle) * (0.14 - 0.04 * holdProgress);
        const ang = phase + cycle * 2.4;
        const gx = touchNdc[0] + (Math.cos(ang) * radius) / Math.max(0.5, aspect);
        const gy = touchNdc[1] + Math.sin(ang) * radius;
        const fade = Math.sin(cycle * Math.PI) * touchAlpha;
        ptCount = this.pushParticle(
          ptCount,
          gx,
          gy,
          1.0,
          0.82,
          0.78,
          (4.2 + 3.0 * holdProgress) * dpr,
          0.55 * fade
        );
      }
    }

    if (streamActive > 0.002 && streamHead > streamTail + 0.005) {
      const dx = flowerTargetNdc[0] - touchNdc[0];
      const dy = flowerTargetNdc[1] - touchNdc[1];
      const dist = Math.hypot(dx, dy);

      // Natural curved quadratic Bezier trajectory (never a straight laser beam)
      const invLen = dist > 0.001 ? 1 / dist : 1;
      const nx = -dy * invLen;
      const ny = dx * invLen;
      const arcSign = touchNdc[0] >= 0 ? 1 : -1;
      const curveOffset = Math.max(0.14, dist * 0.3) * arcSign;
      const ctrl: [number, number] = [
        (touchNdc[0] + flowerTargetNdc[0]) * 0.5 +
          nx * curveOffset +
          0.02 * Math.sin(time * 1.4),
        (touchNdc[1] + flowerTargetNdc[1]) * 0.5 +
          ny * curveOffset +
          0.02 * Math.cos(time * 1.1),
      ];

      // Soft tapered luminous filament made of overlapping Gaussian point-sprites
      const filamentSteps = 76;
      for (let i = 0; i < filamentSteps; i++) {
        const u = streamTail + (i / (filamentSteps - 1)) * (streamHead - streamTail);
        const [bx, by] = quadBezier(touchNdc, ctrl, flowerTargetNdc, u);
        const edgeSoftness = Math.sin(
          ((u - streamTail) / Math.max(0.01, streamHead - streamTail)) * Math.PI
        );
        const size = (4.5 + 4.0 * edgeSoftness + 2.5 * holdProgress) * dpr;
        const alpha = (0.08 + 0.14 * holdProgress) * edgeSoftness * streamActive;
        ptCount = this.pushParticle(
          ptCount,
          bx,
          by,
          1.0,
          0.83 - 0.18 * u,
          0.8 - 0.08 * u,
          size,
          alpha
        );
      }

      // Travelling luminous motes riding along the curved stream towards the flower
      if (!reducedMotion) {
        const travelerCount = 20;
        for (let i = 0; i < travelerCount; i++) {
          const offset = i / travelerCount;
          const rawT = (time * (0.65 + 0.35 * holdProgress) + offset) % 1;
          if (rawT < streamTail || rawT > streamHead) continue;
          const [tx, ty] = quadBezier(touchNdc, ctrl, flowerTargetNdc, rawT);
          const spanFade = Math.sin(
            ((rawT - streamTail) / Math.max(0.01, streamHead - streamTail)) *
              Math.PI
          );
          ptCount = this.pushParticle(
            ptCount,
            tx,
            ty,
            1.0,
            0.88,
            0.82,
            (5.0 + 3.5 * spanFade) * dpr,
            0.62 * spanFade * streamActive
          );
        }
      }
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
      gl.uniform2f(this.quadUniforms.uTouchPos, touchNdc[0], touchNdc[1]);
      gl.uniform1f(this.quadUniforms.uTouchAlpha, touchAlpha);
      gl.uniform1f(this.quadUniforms.uHoldProgress, holdProgress);
      gl.uniform1f(this.quadUniforms.uRippleTime, rippleTime);
      gl.uniform2f(this.quadUniforms.uDemoPos, demoPosNdc[0], demoPosNdc[1]);
      gl.uniform1f(this.quadUniforms.uDemoRingAlpha, demoRingAlpha);
      gl.uniform1f(this.quadUniforms.uDemoFill, demoFill);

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
