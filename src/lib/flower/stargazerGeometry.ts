/**
 * Procedural Stargazer lily geometry generator.
 *
 * Adapted from the original WebGL lily implementation by divyashrma18:
 * https://github.com/divyashrma18/lily/
 * Used and modified with explicit permission from the author.
 *
 * Modifications for Neli's Story:
 * - Isolated a single central Stargazer lily (Option A composition).
 * - Removed additional flowers, wilted flower, bud, stems, and leaves.
 * - Tuned camera-facing orientation, petal proportions, and mobile density profiles.
 */

const TAU = Math.PI * 2;

type Vec3 = [number, number, number];

export type StargazerDensity = "standard" | "compact";

export interface StargazerBuffers {
  points: Float32Array;
  pointCount: number;
  hairs: Float32Array;
  hairCount: number;
  connections: Float32Array;
  connectionCount: number;
}

interface PetalOptions {
  L: number;
  W: number;
  az: number;
  phi0: number;
  a1: number;
  a2: number;
  tw: number;
  bend: number;
  k: number;
  ruf: number;
  fr: number;
  ph: number;
}

interface LocalFrame {
  pt: (p: Vec3) => Vec3;
  dir: (p: Vec3) => Vec3;
}

const COLORS = {
  crimson: [0.82, 0.07, 0.27] as Vec3,
  pink: [0.95, 0.33, 0.52] as Vec3,
  pale: [1.0, 0.86, 0.91] as Vec3,
  deep: [0.46, 0.01, 0.14] as Vec3,
  nectar: [0.9, 0.82, 0.22] as Vec3,
  backPink: [0.8, 0.42, 0.55] as Vec3,
  backGreen: [0.66, 0.7, 0.34] as Vec3,
};

function clamp(x: number, a = 0, b = 1): number {
  return x < a ? a : x > b ? b : x;
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function norm(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

const LIGHT = norm([-0.35, 0.55, 0.78]);

function createRng(seed = 20261110) {
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const rnd = (a: number, b: number): number => a + rand() * (b - a);
  return { rand, rnd };
}

function putVertex(
  arr: number[],
  p: Vec3,
  c: Vec3,
  v: Vec3,
  seed: number,
  flag: number
): void {
  arr.push(p[0], p[1], p[2], c[0], c[1], c[2], v[0], v[1], v[2], seed, flag);
}

function createFrame(center: Vec3, axis: Vec3): LocalFrame {
  const Z = norm(axis);
  let X = cross([0, 1, 0], Z);
  if (Math.hypot(X[0], X[1], X[2]) < 1e-3) {
    X = [1, 0, 0];
  }
  X = norm(X);
  const Y = cross(Z, X);

  return {
    pt: (p: Vec3): Vec3 => [
      center[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      center[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      center[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
    dir: (p: Vec3): Vec3 => [
      X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
  };
}

function createPetalSurface(o: PetalOptions) {
  const N = 140;
  const R = new Float32Array(N + 1);
  const Zt = new Float32Array(N + 1);
  const PH = new Float32Array(N + 1);

  let r = 0.03 * o.L;
  let z = 0;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const ph = o.phi0 + o.a1 * u + o.a2 * u * u * u;
    R[i] = r;
    Zt[i] = z;
    PH[i] = ph;
    r += (Math.sin(ph) * o.L) / N;
    z += (Math.cos(ph) * o.L) / N;
  }

  const ca = Math.cos(o.az);
  const sa = Math.sin(o.az);
  const width = (u: number): number =>
    o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), 0.78)), 0.72);

  function pos(u: number, v: number): Vec3 {
    const uc = clamp(u, 0, 1);
    const f = uc * N;
    const i = Math.min(N - 1, f | 0);
    const t = f - i;
    const rr = R[i] + (R[i + 1] - R[i]) * t;
    const zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t;
    const ph = PH[i] + (PH[i + 1] - PH[i]) * t;
    const w = width(uc);
    const nr = -Math.cos(ph);
    const nz = Math.sin(ph);
    const tw = o.tw * uc;
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    const off =
      w *
      (-o.k * v * v +
        o.ruf *
          Math.sin(uc * o.fr + o.ph + v * 1.3) *
          v *
          v *
          smooth(0.15, 0.6, uc) +
        o.ruf *
          0.5 *
          Math.sin(uc * o.fr * 2.3 + o.ph * 2 - v * 2.0) *
          Math.abs(v) *
          v *
          v *
          uc -
        0.1 * Math.exp(-(v * v) / 0.02));

    const sv = v * w;
    const sideAmt = sv * ct - off * st;
    const nAmt = sv * st + off * ct;
    const rad = rr + nr * nAmt;
    const zloc = zz + nz * nAmt;
    const tang = sideAmt + o.bend * uc * uc * o.L;

    return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
  }

  function inner(u: number): Vec3 {
    const i = Math.round(clamp(u, 0, 1) * N);
    const ph = PH[i];
    return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
  }

  return { pos, width, inner };
}

export function generateStargazerBuffers(
  density: StargazerDensity = "standard"
): StargazerBuffers {
  const { rand, rnd } = createRng(20261110);

  const pts: number[] = [];
  const hair: number[] = [];
  const conn: number[] = [];
  const surfSamples: Vec3[] = [];

  const innerPetalPts = density === "compact" ? 12500 : 18000;
  const hairPerPetal = density === "compact" ? 95 : 150;
  const stamenSteps = density === "compact" ? 440 : 620;
  const antherSteps = density === "compact" ? 340 : 500;
  const maxConnections = density === "compact" ? 120 : 220;

  function addPetal(
    fr: LocalFrame,
    o: PetalOptions,
    nPts: number,
    nHair: number
  ): void {
    const S = createPetalSurface(o);
    const spots: Array<[number, number, number]> = [];
    for (let i = 0; i < 110; i++) {
      spots.push([
        0.07 + 0.62 * Math.pow(rand(), 1.25),
        rnd(-0.8, 0.8),
        rnd(0.004, 0.011) * o.L,
      ]);
    }

    for (let i = 0; i < nPts; i++) {
      const u = Math.pow(rand(), 0.85);
      const v = rnd(-1, 1);
      const av = Math.abs(v);
      const P = S.pos(u, v);
      const e = 0.004;
      const Pu = S.pos(u + e, v);
      const Pv = S.pos(u, v + e);
      let nl = norm(
        cross(
          [Pu[0] - P[0], Pu[1] - P[1], Pu[2] - P[2]],
          [Pv[0] - P[0], Pv[1] - P[1], Pv[2] - P[2]]
        )
      );
      const ni = S.inner(u);
      if (nl[0] * ni[0] + nl[1] * ni[1] + nl[2] * ni[2] < 0) {
        nl = [-nl[0], -nl[1], -nl[2]];
      }

      let n = fr.dir(nl);
      const W = fr.pt(P);
      const front = n[2] > 0;
      if (!front) {
        n = [-n[0], -n[1], -n[2]];
      }

      let c: Vec3;
      if (front) {
        c = mix3(COLORS.crimson, COLORS.pink, smooth(0.3, 0.85, av));
        if (av < 0.12 && u > 0.25) {
          c = mix3(c, COLORS.deep, 0.35 * (1 - av / 0.12));
        }
        c = mix3(
          c,
          COLORS.pale,
          Math.max(smooth(0.8, 1.0, av), smooth(0.86, 1, u) * 0.6)
        );
        const nect =
          (1 - smooth(0.12, 0.5, u)) *
          (1 - smooth(0.08, 0.3 + 0.2 * (1 - u), av));
        c = mix3(c, COLORS.nectar, nect);
      } else {
        c = mix3(
          COLORS.backPink,
          COLORS.backGreen,
          (1 - smooth(0.0, 0.35, av)) * 0.75
        );
        c = mix3(c, COLORS.pale, smooth(0.8, 1, av) * 0.7);
      }

      if (front) {
        const w = S.width(u);
        for (let s = 0; s < spots.length; s++) {
          const sp = spots[s];
          const du = (u - sp[0]) * o.L;
          const dv = (v - sp[1]) * w;
          if (du * du * 0.5 + dv * dv < sp[2] * sp[2]) {
            c = mix3(c, COLORS.deep, 0.9);
            break;
          }
        }
      }

      const diff = Math.max(
        0,
        n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]
      );
      let sh =
        (0.36 + 0.78 * diff) *
        (0.6 + 0.4 * smooth(0, 0.28, u)) *
        (0.88 + 0.22 * rand());
      if (rand() < 0.015) {
        sh *= 1.25;
      }

      const shaded: Vec3 = [
        Math.min(1, c[0] * sh),
        Math.min(1, c[1] * sh),
        Math.min(1, c[2] * sh),
      ];
      putVertex(pts, W, shaded, [0, 0, 0], rand(), 0);
      if (i % 14 === 0) {
        surfSamples.push(W);
      }
    }

    for (let i = 0; i < nHair; i++) {
      const u = 0.1 + 0.88 * Math.pow(rand(), 0.85);
      const v = rand() < 0.5 ? -1 : 1;
      const P = S.pos(u, v);
      const Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * 1.18);
      let d = norm([Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]]);
      d = norm([
        d[0] + rnd(-0.22, 0.22),
        d[1] + rnd(-0.22, 0.22),
        d[2] + rnd(-0.22, 0.22),
      ]);
      const len = o.L * rnd(0.012, 0.032);
      const W = fr.pt(P);
      const dirScaled = fr.dir(d);
      const V: Vec3 = [
        dirScaled[0] * len,
        dirScaled[1] * len,
        dirScaled[2] * len,
      ];
      const base: Vec3 = [0.88, 0.48, 0.62];
      const tip: Vec3 = [0.98, 0.82, 0.88];
      const seed = rand();
      putVertex(hair, W, base, V, seed, 0);
      putVertex(hair, W, tip, V, seed, 1);
    }
  }

  function petalOpts(L: number, az: number, inner: boolean): PetalOptions {
    return {
      L: L * rnd(0.92, 1.05),
      W: L * (inner ? rnd(0.205, 0.238) : rnd(0.155, 0.185)),
      az,
      phi0: rnd(0.7, 0.9),
      a1: rnd(0.9, 1.25),
      a2: rnd(1.2, 2.3),
      tw: rnd(-0.85, 0.85),
      bend: rnd(-0.15, 0.15),
      k: rnd(0.22, 0.4),
      ruf: rnd(0.16, 0.3),
      fr: rnd(16, 26),
      ph: rnd(0, TAU),
    };
  }

  function addStamens(fr: LocalFrame, L: number): void {
    const base = rnd(0, TAU);
    for (let i = 0; i < 7; i++) {
      const pist = i === 6;
      const a = pist
        ? rnd(0, TAU)
        : base + (i * TAU) / 6 + rnd(-0.25, 0.25);
      const len = L * (pist ? 0.78 : rnd(0.55, 0.68));
      const spread = pist ? 0.12 : rnd(0.28, 0.42);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const at = (t: number): Vec3 => {
        const r = spread * len * t * t;
        const z = len * t * (1 - 0.15 * t);
        return [ca * r, sa * r, z];
      };

      for (let k = 0; k < stamenSteps; k++) {
        const t = rand();
        const p = at(t);
        const j = 0.005 * L;
        const c = pist
          ? mix3([0.58, 0.72, 0.34], [0.76, 0.84, 0.48], t)
          : mix3([0.64, 0.76, 0.34], [0.96, 0.86, 0.62], t);
        const sh = rnd(0.78, 1.12);
        putVertex(
          pts,
          fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]),
          [
            Math.min(1, c[0] * sh),
            Math.min(1, c[1] * sh),
            Math.min(1, c[2] * sh),
          ],
          [0, 0, 0],
          rand(),
          0
        );
      }

      const tip = at(1);
      const t0 = at(0.96);
      const ax = norm([tip[0] - t0[0], tip[1] - t0[1], tip[2] - t0[2]]);
      const side = norm(cross(ax, [ca, sa, 0.3]));
      const count = pist ? Math.round(antherSteps * 0.38) : antherSteps;

      for (let k = 0; k < count; k++) {
        const s = rnd(-1, 1);
        const th = rnd(0, TAU);
        const rr = (pist ? 0.022 : 0.02) * L * Math.sqrt(1 - s * s);
        const along = pist ? ax : side;
        const o2 = cross(along, pist ? side : ax);
        const hl = (pist ? 0.02 : 0.075) * L;
        const p: Vec3 = [
          tip[0] +
            along[0] * s * hl +
            (o2[0] * Math.cos(th) + (pist ? side[0] : ax[0]) * Math.sin(th)) *
              rr,
          tip[1] +
            along[1] * s * hl +
            (o2[1] * Math.cos(th) + (pist ? side[1] : ax[1]) * Math.sin(th)) *
              rr,
          tip[2] +
            along[2] * s * hl +
            (o2[2] * Math.cos(th) + (pist ? side[2] : ax[2]) * Math.sin(th)) *
              rr,
        ];
        const c = pist
          ? mix3([0.48, 0.62, 0.24], [0.68, 0.8, 0.4], rand())
          : mix3([0.52, 0.16, 0.04], [0.88, 0.44, 0.12], rand());
        putVertex(pts, fr.pt(p), c, [0, 0, 0], rand(), 0);
      }
    }
  }

  // Single central Stargazer lily facing gently toward the viewer
  const flowerCenter: Vec3 = [0, -0.02, 0];
  const flowerAxis: Vec3 = [0.16, 0.07, 0.98];
  const L = 1.26;
  const fr = createFrame(flowerCenter, flowerAxis);
  const baseAzimuth = 0.52;

  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 3; i++) {
      const az =
        baseAzimuth + (i * TAU) / 3 + (k ? TAU / 6 : 0) + rnd(-0.08, 0.08);
      addPetal(
        fr,
        petalOpts(L, az, k === 1),
        k ? innerPetalPts : Math.floor(innerPetalPts * 0.8),
        hairPerPetal
      );
    }
  }
  addStamens(fr, L);

  // Subtle gossamer connective lines across petals (scaled for single flower)
  const bins = new Map<number, number[]>();
  const bh = 0.022;
  surfSamples.forEach((p, i) => {
    const k = Math.floor(p[1] / bh);
    let bucket = bins.get(k);
    if (!bucket) {
      bucket = [];
      bins.set(k, bucket);
    }
    bucket.push(i);
  });

  let made = 0;
  let guard = 0;
  while (
    made < maxConnections &&
    guard++ < 80000 &&
    surfSamples.length > 0
  ) {
    const a = surfSamples[(rand() * surfSamples.length) | 0];
    const row = bins.get(Math.floor(a[1] / bh) + ((rand() * 3) | 0) - 1);
    if (!row || row.length === 0) continue;
    const b = surfSamples[row[(rand() * row.length) | 0]];
    const dx = Math.abs(a[0] - b[0]);
    if (dx < 0.18 || dx > 0.68) continue;

    const z = Math.min(a[2], b[2]) - rnd(0.14, 0.34);
    const g = rnd(0.22, 0.52);
    const col: Vec3 = [g * 0.82, g * 0.45, g * 0.58];
    putVertex(conn, [a[0], a[1], z], col, [0, 0, 0], rand(), 0);
    putVertex(conn, [b[0], b[1], z], col, [0, 0, 0], rand(), 0);
    made++;
  }

  return {
    points: new Float32Array(pts),
    pointCount: pts.length / 11,
    hairs: new Float32Array(hair),
    hairCount: hair.length / 11,
    connections: new Float32Array(conn),
    connectionCount: conn.length / 11,
  };
}
