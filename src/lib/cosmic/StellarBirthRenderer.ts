/**
 * GPU-driven WebGL2 Stellar Birth renderer for Acts VI-VII of the Cosmic Prelude.
 *
 * Precompiles a bounded volumetric atmospheric corona program (adapted from
 * NeonGlyphs layered halo & filament glow without raymarching or text) and a
 * spring-stabilized 3D curl-swirl point-sprite system (adapted from
 * CrystalizedBall `swirl(p)`, `spinKick`, and `-k*o - 1.5*sqrt(k)*v` damping).
 * Zero heap allocations per frame and complete WebGL draw skip when inactive.
 */

const CORONA_VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const CORONA_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uBloom;
uniform float uCollapse;
uniform float uPinpointFade;
uniform float uSpin;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r >= 1.0) {
    fragColor = vec4(0.0);
    return;
  }

  float edgeAtten = smoothstep(1.0, 0.58, r);
  float angle = atan(p.y, p.x);

  // Subtle twisted celestial filaments (NeonGlyphs-inspired atmospheric tendrils)
  float swirlAng = angle - uSpin * 0.42 + log(max(r, 0.045)) * 1.15;
  float filamentA = pow(max(0.0, sin(swirlAng * 5.0 + uTime * 1.1)), 3.0);
  float filamentB = pow(max(0.0, cos(swirlAng * 3.0 - uTime * 0.75 + 1.2)), 4.0);
  float rays = (filamentA * 0.55 + filamentB * 0.45) * exp(-r * 3.4) * smoothstep(0.02, 0.22, r);

  // Contraction scales radius inward cleanly toward a bright Act VII pinpoint star
  float scale = mix(1.0, 4.8, pow(clamp(uCollapse, 0.0, 1.0), 1.35));
  float rs = r * scale;

  float coreFlash = exp(-rs * rs * 52.0) * (0.95 + uBloom * 1.35);
  float innerGlow = exp(-rs * 6.2) * (0.48 + uBloom * 0.65);
  float outerCorona = exp(-rs * 2.65) * 0.36;
  float expandingShell = exp(-pow((r - clamp(uBloom * 0.55, 0.05, 0.62)) / 0.14, 2.0))
    * uBloom * (1.0 - clamp(uCollapse, 0.0, 1.0)) * 0.38;

  vec3 ivory = vec3(0.985, 0.96, 0.925);
  vec3 champagne = vec3(0.91, 0.827, 0.706);
  vec3 rose = vec3(0.698, 0.122, 0.231);

  float dither = (hash21(gl_FragCoord.xy + uTime) - 0.5) * 0.008;

  vec3 color = ivory * coreFlash
    + mix(champagne, ivory, 0.38) * (innerGlow + rays * uBloom * 0.55)
    + mix(champagne, rose, 0.52) * (outerCorona + expandingShell);

  float energy = (uBloom * (1.0 - uCollapse * 0.55) + (1.0 - uPinpointFade) * uCollapse * 0.92)
    * (1.0 - clamp(uPinpointFade, 0.0, 1.0));
  float alpha = clamp((coreFlash + innerGlow * 0.82 + outerCorona * 0.65 + rays * 0.52 + expandingShell) * edgeAtten * energy + dither * edgeAtten, 0.0, 1.0);

  fragColor = vec4(color * alpha, alpha);
}
`;

const PARTICLE_VERTEX_SHADER = `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aAttr; // x: size, y: brightness, z: colorMix (0 ivory -> 0.5 champagne -> 1 rose)

uniform float uPixelRatio;
uniform float uBaseScale;
uniform float uAlpha;

out float vBrightness;
out float vColorMix;

void main() {
  float depth = 1.0 / (1.55 + aPos.z * 0.55);
  vec2 ndc = aPos.xy * depth * 0.94;
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = clamp(aAttr.x * depth * uPixelRatio * uBaseScale, 1.2, 42.0);
  vBrightness = aAttr.y * uAlpha;
  vColorMix = aAttr.z;
}
`;

const PARTICLE_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in float vBrightness;
in float vColorMix;
out vec4 fragColor;

void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;

  float halo = exp(-r2 * 4.2);
  float pinpoint = exp(-r2 * 18.0);
  float intensity = clamp((halo * 0.58 + pinpoint * 0.72) * vBrightness, 0.0, 1.0);

  vec3 ivory = vec3(0.985, 0.955, 0.92);
  vec3 champagne = vec3(0.91, 0.827, 0.706);
  vec3 rose = vec3(0.698, 0.122, 0.231);

  vec3 tint = vColorMix < 0.55
    ? mix(ivory, champagne, vColorMix / 0.55)
    : mix(champagne, rose, (vColorMix - 0.55) / 0.45);

  fragColor = vec4(mix(tint, vec3(1.0), pinpoint * 0.35) * intensity, intensity);
}
`;

const FLOATS_PER_PARTICLE = 6;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

/** Deterministic PRNG for reproducible particle filament distribution. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 3D curl-inspired smooth swirl field adapted from CrystalizedBall's `swirl(p)`.
 */
function sampleSwirlForce(
  px: number,
  py: number,
  pz: number,
  time: number,
  out: [number, number, number]
): void {
  const f = 3.1;
  const ax = Math.sin(py * f + time * 1.15) - Math.cos(pz * f - time * 0.85);
  const ay = Math.sin(pz * f + time * 0.95) - Math.cos(px * f + time * 1.05);
  const az = Math.sin(px * f - time * 1.1) - Math.cos(py * f + time * 0.78);
  out[0] = ay - az * 0.55;
  out[1] = az - ax * 0.55;
  out[2] = ax - ay * 0.45;
}

export class StellarBirthRenderer {
  private readonly canvas: HTMLCanvasElement | null;
  private readonly gl: WebGL2RenderingContext | null = null;
  private readonly reducedMotion: boolean;
  private readonly count: number;
  private readonly compileDurationMs: number = 0;

  private coronaProgram: WebGLProgram | null = null;
  private coronaVao: WebGLVertexArrayObject | null = null;
  private coronaVbo: WebGLBuffer | null = null;
  private coronaUniforms: {
    uTime: WebGLUniformLocation | null;
    uBloom: WebGLUniformLocation | null;
    uCollapse: WebGLUniformLocation | null;
    uPinpointFade: WebGLUniformLocation | null;
    uSpin: WebGLUniformLocation | null;
  } | null = null;

  private particleProgram: WebGLProgram | null = null;
  private particleVao: WebGLVertexArrayObject | null = null;
  private particleVbo: WebGLBuffer | null = null;
  private particleUniforms: {
    uPixelRatio: WebGLUniformLocation | null;
    uBaseScale: WebGLUniformLocation | null;
    uAlpha: WebGLUniformLocation | null;
  } | null = null;

  // Preallocated typed buffers (zero per-frame allocations)
  private readonly basePositions: Float32Array;
  private readonly offsets: Float32Array;
  private readonly velocities: Float32Array;
  private readonly gpuBuffer: Float32Array;
  private readonly sizes: Float32Array;
  private readonly colorMixes: Float32Array;
  private readonly radialBiases: Float32Array;
  private readonly swirlTmp: [number, number, number] = [0, 0, 0];

  private dpr = 1;
  private elapsed = 0;
  private spinAngle = 0;
  private spinVelocity = 0;
  private birthTriggered = false;
  private clearedWhenIdle = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement | null, particleCount: number, reducedMotion: boolean) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.count = Math.max(64, Math.round(particleCount));

    this.basePositions = new Float32Array(this.count * 3);
    this.offsets = new Float32Array(this.count * 3);
    this.velocities = new Float32Array(this.count * 3);
    this.gpuBuffer = new Float32Array(this.count * FLOATS_PER_PARTICLE);
    this.sizes = new Float32Array(this.count);
    this.colorMixes = new Float32Array(this.count);
    this.radialBiases = new Float32Array(this.count);

    this.seedParticles();

    if (!canvas || typeof WebGL2RenderingContext === 'undefined') {
      return;
    }

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      return;
    }

    const compileStart = typeof performance !== 'undefined' ? performance.now() : 0;
    const coronaProg = createProgram(gl, CORONA_VERTEX_SHADER, CORONA_FRAGMENT_SHADER);
    const particleProg = createProgram(gl, PARTICLE_VERTEX_SHADER, PARTICLE_FRAGMENT_SHADER);

    if (!coronaProg || !particleProg) {
      if (coronaProg) gl.deleteProgram(coronaProg);
      if (particleProg) gl.deleteProgram(particleProg);
      return;
    }

    this.gl = gl;
    this.coronaProgram = coronaProg;
    this.particleProgram = particleProg;

    this.coronaUniforms = {
      uTime: gl.getUniformLocation(coronaProg, 'uTime'),
      uBloom: gl.getUniformLocation(coronaProg, 'uBloom'),
      uCollapse: gl.getUniformLocation(coronaProg, 'uCollapse'),
      uPinpointFade: gl.getUniformLocation(coronaProg, 'uPinpointFade'),
      uSpin: gl.getUniformLocation(coronaProg, 'uSpin'),
    };
    this.particleUniforms = {
      uPixelRatio: gl.getUniformLocation(particleProg, 'uPixelRatio'),
      uBaseScale: gl.getUniformLocation(particleProg, 'uBaseScale'),
      uAlpha: gl.getUniformLocation(particleProg, 'uAlpha'),
    };

    // Full-quad triangle VAO for bounded corona pass
    this.coronaVao = gl.createVertexArray();
    this.coronaVbo = gl.createBuffer();
    gl.bindVertexArray(this.coronaVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.coronaVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const coronaPosLoc = gl.getAttribLocation(coronaProg, 'aPos');
    gl.enableVertexAttribArray(coronaPosLoc);
    gl.vertexAttribPointer(coronaPosLoc, 2, gl.FLOAT, false, 0, 0);

    // Dynamic point-sprite VAO for 3D damped-spring filament swarm
    this.particleVao = gl.createVertexArray();
    this.particleVbo = gl.createBuffer();
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.gpuBuffer.byteLength, gl.DYNAMIC_DRAW);

    const stride = FLOATS_PER_PARTICLE * 4;
    const pPosLoc = gl.getAttribLocation(particleProg, 'aPos');
    const pAttrLoc = gl.getAttribLocation(particleProg, 'aAttr');
    gl.enableVertexAttribArray(pPosLoc);
    gl.vertexAttribPointer(pPosLoc, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(pAttrLoc);
    gl.vertexAttribPointer(pAttrLoc, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.bindVertexArray(null);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    this.compileDurationMs =
      typeof performance !== 'undefined' ? Math.max(0, performance.now() - compileStart) : 0;
  }

  private seedParticles(): void {
    const rand = mulberry32(20251018);
    for (let i = 0; i < this.count; i += 1) {
      // Cluster into compact structured spiral-shell filaments (NOT uniform sphere soup)
      const arm = i % 3;
      const u = rand();
      const baseTheta = (arm * Math.PI * 2) / 3 + u * 4.4 + (rand() - 0.5) * 0.45;
      const phi = Math.acos(2 * rand() - 1);
      const band = Math.pow(u, 0.72) * 0.74 + 0.08;
      const bx = band * Math.sin(phi) * Math.cos(baseTheta);
      const by = band * Math.sin(phi) * Math.sin(baseTheta);
      const bz = band * Math.cos(phi) * 0.65;

      const idx3 = i * 3;
      this.basePositions[idx3] = bx;
      this.basePositions[idx3 + 1] = by;
      this.basePositions[idx3 + 2] = bz;
      this.offsets[idx3] = 0;
      this.offsets[idx3 + 1] = 0;
      this.offsets[idx3 + 2] = 0;
      this.velocities[idx3] = 0;
      this.velocities[idx3 + 1] = 0;
      this.velocities[idx3 + 2] = 0;

      // Hero filaments brighter and slightly larger; delicate dust smaller
      const tier = rand();
      this.sizes[i] = tier > 0.88 ? 4.4 + rand() * 3.0 : 1.7 + rand() * 2.2;
      this.colorMixes[i] =
        tier > 0.86 ? rand() * 0.25 : tier > 0.35 ? 0.3 + rand() * 0.32 : 0.65 + rand() * 0.35;
      this.radialBiases[i] = 0.75 + rand() * 0.6;
    }
  }

  isAvailable(): boolean {
    return this.gl !== null && !this.disposed;
  }

  getCompileDurationMs(): number {
    return this.compileDurationMs;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    if (!this.gl || !this.canvas || this.disposed) return;
    this.dpr = Math.max(0.5, Math.min(2, dpr));
    const w = Math.max(1, Math.round(cssWidth * this.dpr));
    const h = Math.max(1, Math.round(cssHeight * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  triggerSpinBirth(): void {
    if (this.birthTriggered || this.disposed) return;
    this.birthTriggered = true;
    this.spinVelocity = this.reducedMotion ? 0.6 : 4.6;

    // Outward rotational jolt seeded smoothly on particle velocities (CrystalizedBall spinKick)
    for (let i = 0; i < this.count; i += 1) {
      const idx3 = i * 3;
      const bx = this.basePositions[idx3];
      const by = this.basePositions[idx3 + 1];
      const bz = this.basePositions[idx3 + 2];
      const bias = this.radialBiases[i];
      const radialPush = (this.reducedMotion ? 0.25 : 0.95) * bias;
      const tangPush = (this.reducedMotion ? 0.2 : 1.15) * bias;
      this.velocities[idx3] += bx * radialPush - by * tangPush;
      this.velocities[idx3 + 1] += by * radialPush + bx * tangPush;
      this.velocities[idx3 + 2] += bz * radialPush * 0.75;
    }
  }

  reset(): void {
    this.elapsed = 0;
    this.spinAngle = 0;
    this.spinVelocity = 0;
    this.birthTriggered = false;
    this.clearedWhenIdle = false;
    this.offsets.fill(0);
    this.velocities.fill(0);
    if (this.gl && !this.disposed) {
      this.gl.clearColor(0, 0, 0, 0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    }
  }

  render(
    dt: number,
    mergeProgress: number,
    bloomIntensity: number,
    collapseProgress: number,
    pinpointFade: number
  ): void {
    if (!this.gl || !this.canvas || this.disposed) return;
    const gl = this.gl;

    const inactive = bloomIntensity <= 0.004 && mergeProgress <= 0.01 && collapseProgress <= 0.004;
    if (inactive || pinpointFade >= 0.996) {
      if (!this.clearedWhenIdle) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.clearedWhenIdle = true;
      }
      return;
    }
    this.clearedWhenIdle = false;

    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
    const motion = this.reducedMotion ? 0.25 : 1.0;
    this.elapsed += clampedDt * motion;

    // Spin decay matching CrystalizedBall rotational impulse
    this.spinAngle += this.spinVelocity * clampedDt * motion;
    this.spinVelocity *= Math.exp(-clampedDt * 2.1);

    const cosSpin = Math.cos(this.spinAngle);
    const sinSpin = Math.sin(this.spinAngle);

    // Critically damped spring k=18: a = -k*o - 1.5*sqrt(k)*v
    const k = 18.0;
    const damping = 1.5 * Math.sqrt(k);
    const contractionScale =
      (0.24 + mergeProgress * 0.42 + bloomIntensity * 0.56) * (1 - collapseProgress * 0.94);
    const particleAlpha = Math.max(
      0,
      Math.min(1, (bloomIntensity * 0.95 + mergeProgress * 0.4) * (1 - Math.pow(collapseProgress, 0.85)))
    );

    const swirlScale = (0.38 + bloomIntensity * 0.92) * (1 - collapseProgress * 0.7) * motion;

    for (let i = 0; i < this.count; i += 1) {
      const idx3 = i * 3;
      const bx = this.basePositions[idx3];
      const by = this.basePositions[idx3 + 1];
      const bz = this.basePositions[idx3 + 2];

      const ox = this.offsets[idx3];
      const oy = this.offsets[idx3 + 1];
      const oz = this.offsets[idx3 + 2];

      let vx = this.velocities[idx3];
      let vy = this.velocities[idx3 + 1];
      let vz = this.velocities[idx3 + 2];

      sampleSwirlForce(bx + ox, by + oy, bz + oz, this.elapsed, this.swirlTmp);

      const ax = -k * ox - damping * vx + this.swirlTmp[0] * swirlScale;
      const ay = -k * oy - damping * vy + this.swirlTmp[1] * swirlScale;
      const az = -k * oz - damping * vz + this.swirlTmp[2] * swirlScale;

      vx += ax * clampedDt;
      vy += ay * clampedDt;
      vz += az * clampedDt;

      const nx = ox + vx * clampedDt;
      const ny = oy + vy * clampedDt;
      const nz = oz + vz * clampedDt;

      this.velocities[idx3] = vx;
      this.velocities[idx3 + 1] = vy;
      this.velocities[idx3 + 2] = vz;
      this.offsets[idx3] = nx;
      this.offsets[idx3 + 1] = ny;
      this.offsets[idx3 + 2] = nz;

      const px = (bx + nx) * contractionScale;
      const py = (by + ny) * contractionScale;
      const pz = (bz + nz) * contractionScale;

      const rx = px * cosSpin - py * sinSpin;
      const ry = px * sinSpin + py * cosSpin;

      const gIdx = i * FLOATS_PER_PARTICLE;
      this.gpuBuffer[gIdx] = rx;
      this.gpuBuffer[gIdx + 1] = ry;
      this.gpuBuffer[gIdx + 2] = pz;
      this.gpuBuffer[gIdx + 3] = this.sizes[i];
      this.gpuBuffer[gIdx + 4] = 0.42 + bloomIntensity * 0.58;
      this.gpuBuffer[gIdx + 5] = this.colorMixes[i];
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Pass 1: Bounded layered atmospheric corona & rays
    if (this.coronaProgram && this.coronaVao && this.coronaUniforms) {
      gl.useProgram(this.coronaProgram);
      gl.bindVertexArray(this.coronaVao);
      gl.uniform1f(this.coronaUniforms.uTime, this.elapsed);
      gl.uniform1f(this.coronaUniforms.uBloom, bloomIntensity);
      gl.uniform1f(this.coronaUniforms.uCollapse, collapseProgress);
      gl.uniform1f(this.coronaUniforms.uPinpointFade, pinpointFade);
      gl.uniform1f(this.coronaUniforms.uSpin, this.spinAngle);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Pass 2: 3D curl-swirl spring point sprites
    if (particleAlpha > 0.01 && this.particleProgram && this.particleVao && this.particleVbo && this.particleUniforms) {
      gl.useProgram(this.particleProgram);
      gl.bindVertexArray(this.particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.gpuBuffer);
      gl.uniform1f(this.particleUniforms.uPixelRatio, this.dpr);
      gl.uniform1f(this.particleUniforms.uBaseScale, 1.0 + bloomIntensity * 0.45);
      gl.uniform1f(this.particleUniforms.uAlpha, particleAlpha);
      gl.drawArrays(gl.POINTS, 0, this.count);
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if (!gl) return;
    if (this.coronaProgram) gl.deleteProgram(this.coronaProgram);
    if (this.particleProgram) gl.deleteProgram(this.particleProgram);
    if (this.coronaVbo) gl.deleteBuffer(this.coronaVbo);
    if (this.particleVbo) gl.deleteBuffer(this.particleVbo);
    if (this.coronaVao) gl.deleteVertexArray(this.coronaVao);
    if (this.particleVao) gl.deleteVertexArray(this.particleVao);
    if (this.canvas && !this.canvas.isConnected) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
