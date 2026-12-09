/**
 * GLSL shaders adapted from divyashrma18/lily (https://github.com/divyashrma18/lily/).
 * Extended with continuous 1-to-4 bouquet transformation, stem growth, bud-to-bloom
 * petal unfurling, pointer parallax, and reduced-motion control.
 */

export const STARGAZER_VERTEX_SHADER = `
attribute vec3 aPos, aCol, aVec;
attribute vec2 aSF;
attribute vec4 aMeta; // x: partId (0..3 flowers, 10..13 stems), y: uParam, z: role, w: variation

uniform mat3 uR;
uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uMotion;
uniform float uBouquetShift, uTouchPulse, uYOffset, uAwaken, uAwakenWave, uPetalHoldOpen, uEnergyArrival, uAmbientSpark;
uniform float uLetterMode, uLetterVisibility, uBloomProgress, uPetalOpen, uPetalSpread, uFlowerScale, uFlowerBrightness, uStamenReveal;
uniform vec2 uPan;
uniform vec3 uAnchorShift;
uniform vec3 uCenter0, uCenter1, uCenter2, uCenter3;
uniform vec3 uAxis0, uAxis1, uAxis2, uAxis3;
uniform vec4 uFlowerReveal, uFlowerOpen, uStemGrowth;

varying vec4 vC;

vec3 flow(vec3 p, float t) {
  return vec3(
    sin(p.y * 1.9 + t * 0.55) + 0.6 * sin(p.z * 3.1 + p.x * 1.3 + t * 0.37),
    sin(p.x * 2.2 + t * 0.47 + 1.7) + 0.6 * sin(p.z * 2.7 - t * 0.41 + p.y * 0.9),
    sin(p.x * 2.9 + p.y * 1.1 + t * 0.43) + 0.6 * sin(p.y * 2.5 - t * 0.52)
  );
}

void main() {
  float partId = aMeta.x;
  float uParam = aMeta.y;
  float role = aMeta.z;
  float s = aSF.x;
  float tip = aSF.y;

  float reveal = 0.0;
  vec3 p = aPos;

  if (role > 1.5) {
    // Stems (partId 10..13)
    vec4 stemMask = vec4(
      1.0 - step(0.5, abs(partId - 10.0)),
      1.0 - step(0.5, abs(partId - 11.0)),
      1.0 - step(0.5, abs(partId - 12.0)),
      1.0 - step(0.5, abs(partId - 13.0))
    );
    float stemProg = dot(uStemGrowth, stemMask);

    // Keep Stem 0 attached to Flower 0 while Flower 0 drifts to bouquet crown
    p -= stemMask.x * (1.0 - uBouquetShift) * uAnchorShift * uParam;

    if (uLetterMode > 0.5) {
      // Scale stem elongation organically downward from flower receptacle and follow flower scale
      vec3 stemRel = p - uCenter0;
      stemRel.y *= stemProg;
      stemRel.xz *= mix(0.82, 1.0, stemProg);
      p = uCenter0 + stemRel * uFlowerScale;
      float rootFade = smoothstep(0.0, 0.22, uParam);
      reveal = stemMask.x * rootFade;
    } else {
      float tipMask = 1.0 - smoothstep(stemProg - 0.07, stemProg + 0.02, uParam);
      float startMask = smoothstep(0.0, 0.05, stemProg);
      float rootFade = smoothstep(0.0, 0.24, uParam);
      reveal = tipMask * startMask * rootFade;
    }
  } else {
    // Flowers (partId 0..3)
    vec4 fMask = vec4(
      1.0 - step(0.5, abs(partId - 0.0)),
      1.0 - step(0.5, abs(partId - 1.0)),
      1.0 - step(0.5, abs(partId - 2.0)),
      1.0 - step(0.5, abs(partId - 3.0))
    );

    float flowerRev = dot(uFlowerReveal, fMask);
    float flowerOpen = dot(uFlowerOpen, fMask);
    reveal = flowerRev;

    vec3 fCenter = uCenter0 * fMask.x + uCenter1 * fMask.y + uCenter2 * fMask.z + uCenter3 * fMask.w;
    vec3 fAxis = uAxis0 * fMask.x + uAxis1 * fMask.y + uAxis2 * fMask.z + uAxis3 * fMask.w;

    vec3 rel = p - fCenter;
    vec3 rad = rel - fAxis * dot(rel, fAxis);

    if (fMask.x > 0.5) {
      if (uLetterMode > 0.5) {
        if (role > 0.5) {
          // Stamens emerge gradually as petals unfurl
          reveal = flowerRev * clamp(uStamenReveal, 0.08, 1.0);
          p = fCenter + (p - fCenter) * (0.45 + 0.55 * uPetalOpen) * uFlowerScale;
        } else {
          // Petals transition from gathered bud (uPetalOpen ~ 0.15) to lush curved bloom (1.0)
          float closed = clamp(1.0 - uPetalOpen, 0.0, 1.0);
          p -= rad * (0.64 * closed * (0.28 + 0.72 * uParam));
          p += fAxis * (0.26 * closed * uParam);
          p += rad * (0.14 * uPetalSpread * uParam * uParam);
          p -= fAxis * (0.045 * uPetalSpread * uParam);
          p = fCenter + (p - fCenter) * uFlowerScale;
        }
      } else {
        // Original solitary flower: blooms progressively during hold & transforms into bouquet
        float petalMask = 1.0 - step(0.5, role);
        float holdOpen = clamp(uPetalHoldOpen, 0.0, 1.0) * (1.0 - smoothstep(0.0, 0.35, flowerOpen));
        float combinedOpen = flowerOpen + holdOpen * 0.65 * petalMask;
        float openAmt = (combinedOpen + 0.14 * uAwaken * petalMask) * uParam;
        p += rad * (0.115 * openAmt + 0.04 * uTouchPulse * uParam);
        p -= fAxis * (0.055 * openAmt + 0.025 * holdOpen * petalMask * uParam * uParam);
        p = fCenter + (p - fCenter) * (1.0 + 0.055 * flowerOpen + 0.018 * uEnergyArrival + 0.02 * uTouchPulse);

        // Gentle inward settle during initial emergence
        float invReveal = 1.0 - flowerRev;
        p += normalize(p + vec3(0.0, 0.0, 0.001)) * (invReveal * 0.055);

        // Smoothly lift & anchor Flower 0 into the bouquet crown
        p += uAnchorShift * uBouquetShift;
      }
    } else {
      // Companion flowers 1..3: unfold organically from compact buds
      float bud = 1.0 - flowerOpen;
      float budScale = 0.36 + 0.64 * smoothstep(0.0, 0.85, flowerRev);
      vec3 unfoldedRel = rel - rad * (0.8 * bud) + fAxis * (0.24 * bud * uParam);
      p = fCenter + unfoldedRel * budScale;
    }
  }

  // Discard invisible geometry before rasterization so hidden flowers never occlude active ones
  if (reveal <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vC = vec4(0.0);
    return;
  }

  // Gentle organic breathing wobble & surface ripple (disabled when uMotion == 0)
  float swayScale = role > 1.5 ? 0.55 : 1.0;
  p += uMotion * swayScale * 0.036 * flow(p, uT);
  p += uMotion * swayScale * 0.01 * flow(p * 3.7 + 4.0, uT * 1.9);
  p += uMotion * 0.0028 * vec3(
    sin(uT * 2.3 + s * 90.0),
    cos(uT * 2.9 + s * 70.0),
    sin(uT * 1.7 + s * 50.0)
  );

  vec3 hv = aVec * uHair * (0.7 + 0.5 * sin(uT * 1.4 * uMotion + s * 40.0));
  hv += uMotion * length(aVec) * 0.35 * vec3(
    sin(uT * 2.1 + s * 61.0),
    cos(uT * 1.7 + s * 47.0),
    sin(uT * 1.3 + s * 29.0)
  );
  p += tip * hv;

  vec3 q = uR * p;
  q.x += uPan.x;
  q.y += uPan.y + uYOffset;
  float w = 6.0 - q.z;

  gl_Position = vec4(
    q.x * uF / uAsp,
    q.y * uF,
    (-q.z * 0.15 - uBias) * w,
    w
  );
  gl_PointSize = uPs * 6.0 / w;

  float alpha = uAlpha * (1.0 - 0.45 * tip) * reveal;
  // Blend points toward #08080C Midnight (0.0314, 0.0314, 0.0471) during fade-in so emergence is seamless
  vec3 bgBase = vec3(0.0314, 0.0314, 0.0471);
  vec3 litCol = aCol;

  // Phase Three awakening illumination on the hero flower & central stem
  if (uLetterMode > 0.5) {
    // Dim moody twilight botanical illumination rising smoothly with scroll progress
    vec3 roseTint = vec3(0.847, 0.541, 0.608); // #D88A9B muted rose
    if (role > 0.5 && role < 1.5) {
      litCol = mix(litCol, vec3(0.957, 0.863, 0.796), 0.28 * uStamenReveal);
    } else if (role < 0.5) {
      litCol = mix(litCol * 0.86, mix(litCol, roseTint, 0.18), uBloomProgress);
    }
    float dimFactor = (0.32 + 0.68 * uBloomProgress) * clamp(uLetterVisibility, 0.0, 1.0);
    litCol = mix(bgBase, litCol * uFlowerBrightness, dimFactor);
    reveal *= clamp(uLetterVisibility, 0.0, 1.0);
  } else if (uAwaken > 0.001 || uAmbientSpark > 0.001) {
    vec3 champagne = vec3(1.0, 0.88, 0.80);
    vec3 goldenPink = vec3(1.0, 0.78, 0.72);
    float totalWarmth = clamp(uAwaken + uAmbientSpark * 0.42, 0.0, 1.0);
    if (partId < 0.5) {
      float centerGlow = (1.0 - smoothstep(0.0, 0.38, uParam)) * (0.44 * uAwaken + 0.28 * uAmbientSpark);
      float stamenGlow = (role > 0.5 && role < 1.5)
        ? (0.54 * uAwaken + 0.34 * uAmbientSpark + 0.18 * uEnergyArrival)
        : 0.0;
      float waveDist = abs(uParam - uAwakenWave);
      float petalWave = (role < 0.5)
        ? (1.0 - smoothstep(0.0, 0.28, waveDist)) * 0.32 * uAwaken
        : 0.0;
      litCol = mix(litCol, champagne, clamp(centerGlow + petalWave + 0.08 * totalWarmth, 0.0, 0.62));
      litCol = mix(litCol, goldenPink, clamp(stamenGlow, 0.0, 0.64));
    } else if (abs(partId - 10.0) < 0.5 && uAwaken > 0.001) {
      float stemPulsePos = 1.0 - uAwakenWave;
      float stemPulse = (1.0 - smoothstep(0.0, 0.25, abs(uParam - stemPulsePos))) * 0.48 * uAwaken;
      litCol = mix(litCol, champagne, stemPulse);
    }
  }

  vec3 outCol = mix(bgBase, litCol, reveal);
  vC = vec4(outCol, alpha);
}
`;

export const STARGAZER_FRAGMENT_SHADER = `
precision mediump float;
varying vec4 vC;

void main() {
  gl_FragColor = vC;
}
`;
