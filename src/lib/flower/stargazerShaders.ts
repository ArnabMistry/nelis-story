/**
 * GLSL shaders adapted from divyashrma18/lily (https://github.com/divyashrma18/lily/).
 * Extended with uReveal (gradual materialization) and uMotion (reduced-motion control).
 */

export const STARGAZER_VERTEX_SHADER = `
attribute vec3 aPos, aCol, aVec;
attribute vec2 aSF;

uniform mat3 uR;
uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uReveal, uMotion;

varying vec4 vC;

vec3 flow(vec3 p, float t) {
  return vec3(
    sin(p.y * 1.9 + t * 0.55) + 0.6 * sin(p.z * 3.1 + p.x * 1.3 + t * 0.37),
    sin(p.x * 2.2 + t * 0.47 + 1.7) + 0.6 * sin(p.z * 2.7 - t * 0.41 + p.y * 0.9),
    sin(p.x * 2.9 + p.y * 1.1 + t * 0.43) + 0.6 * sin(p.y * 2.5 - t * 0.52)
  );
}

void main() {
  float s = aSF.x;
  float tip = aSF.y;
  vec3 p = aPos;

  // Gentle breathing wobble and micro-shimmer (disabled when uMotion == 0)
  p += uMotion * 0.042 * flow(p, uT);
  p += uMotion * 0.011 * flow(p * 3.7 + 4.0, uT * 1.9);
  p += uMotion * 0.0032 * vec3(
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

  // Delicate inward settle during the reveal transition
  float invReveal = 1.0 - uReveal;
  p += normalize(aPos + vec3(0.0, 0.0, 0.001)) * (invReveal * 0.065);

  vec3 q = uR * p;
  float w = 6.0 - q.z;

  gl_Position = vec4(
    q.x * uF / uAsp,
    q.y * uF,
    (-q.z * 0.15 - uBias) * w,
    w
  );
  gl_PointSize = uPs * 6.0 / w;

  float alpha = uAlpha * (1.0 - 0.45 * tip) * uReveal;
  vC = vec4(aCol * uReveal, alpha);
}
`;

export const STARGAZER_FRAGMENT_SHADER = `
precision mediump float;
varying vec4 vC;

void main() {
  gl_FragColor = vC;
}
`;
