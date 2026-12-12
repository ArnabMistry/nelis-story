/**
 * Procedural Stargazer lily and 4-flower bouquet geometry generator.
 *
 * Adapted from the original WebGL lily implementation by divyashrma18:
 * https://github.com/divyashrma18/lily/
 * Used and modified with explicit permission from the author.
 *
 * Modifications for Neli's Story ("Strangers Until October"):
 * - Generates a solitary hero Stargazer lily (Flower 0) plus three staggered
 *   bouquet Stargazers (Flowers 1–3) and four shared quadratic Bezier stems.
 * - Packs per-vertex botanical metadata (partId, uParam, role, variation) so a
 *   single WebGL context and buffer set continuously animates the 1-to-4
 *   transformation (flower blooming, stem growth, bud unfurling, camera pullback)
 *   without duplicate contexts or buffer re-uploads.
 */

const TAU = Math.PI * 2;

export type Vec3 = [number, number, number];

export type StargazerDensity = "standard" | "compact";

export interface FlowerDescriptor {
  id: number;
  center: Vec3;
  axis: Vec3;
  length: number;
  baseAzimuth: number;
}

export interface StargazerBouquetBuffers {
  points: Float32Array;
  pointCount: number;
  solitaryPointCount: number;
  heroWithStemPointCount: number;
  hairs: Float32Array;
  hairCount: number;
  solitaryHairCount: number;
  connections: Float32Array;
  connectionCount: number;
  solitaryConnectionCount: number;
  /** Offset applied to Flower 0 when transitioning from solitary center to bouquet crown. */
  anchorShift: Vec3;
  flowers: readonly [
    FlowerDescriptor,
    FlowerDescriptor,
    FlowerDescriptor,
    FlowerDescriptor,
  ];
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

/**
 * Vertex layout (15 floats = 60 bytes):
 * aPos(3), aCol(3), aVec(3), aSF(2), aMeta(4: partId, uParam, role, variation)
 */
function putVertex(
  arr: number[],
  p: Vec3,
  c: Vec3,
  v: Vec3,
  seed: number,
  flag: number,
  partId: number,
  uParam: number,
  role: number,
  variation: number
): void {
  arr.push(
    p[0],
    p[1],
    p[2],
    c[0],
    c[1],
    c[2],
    v[0],
    v[1],
    v[2],
    seed,
    flag,
    partId,
    uParam,
    role,
    variation
  );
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

export function generateStargazerBouquetBuffers(
  density: StargazerDensity = "standard"
): StargazerBouquetBuffers {
  const { rand, rnd } = createRng(20261110);

  const pts: number[] = [];
  const hair: number[] = [];
  const conn: number[] = [];

  const anchorShift: Vec3 = [0.02, 0.56, 0.22];
  const sharedRoot: Vec3 = [0.0, -1.72, -0.28];

  // Flower 0 starts at [0, 0, 0] for solitary display and translates by anchorShift into the bouquet crown.
  const flowers: [
    FlowerDescriptor,
    FlowerDescriptor,
    FlowerDescriptor,
    FlowerDescriptor,
  ] = [
    {
      id: 0,
      center: [0, 0, 0],
      axis: norm([0.14, 0.06, 0.98]),
      length: 1.16,
      baseAzimuth: 0.52,
    },
    {
      id: 1,
      center: [-0.86, 0.26, -0.06],
      axis: norm([-0.46, 0.2, 0.87]),
      length: 0.96,
      baseAzimuth: 1.05,
    },
    {
      id: 2,
      center: [0.88, 0.14, 0.06],
      axis: norm([0.48, 0.08, 0.87]),
      length: 0.94,
      baseAzimuth: 2.18,
    },
    {
      id: 3,
      center: [-0.34, -0.46, 0.28],
      axis: norm([-0.22, -0.22, 0.95]),
      length: 0.92,
      baseAzimuth: 3.62,
    },
  ];

  function addPetal(
    partId: number,
    fr: LocalFrame,
    o: PetalOptions,
    nPts: number,
    nHair: number,
    surfSamples: Vec3[],
    sampleMeta: Array<{ u: number; variation: number }>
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
    const petalVar = rand();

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
      putVertex(pts, W, shaded, [0, 0, 0], rand(), 0, partId, u, 0, petalVar);
      if (i % 14 === 0) {
        surfSamples.push(W);
        sampleMeta.push({ u, variation: petalVar });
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
      putVertex(hair, W, base, V, seed, 0, partId, u, 0, petalVar);
      putVertex(hair, W, tip, V, seed, 1, partId, u, 0, petalVar);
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

  function addStamens(
    partId: number,
    fr: LocalFrame,
    L: number,
    stamenSteps: number,
    antherSteps: number
  ): void {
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
          0,
          partId,
          t * 0.75,
          1,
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
        putVertex(pts, fr.pt(p), c, [0, 0, 0], rand(), 0, partId, 0.78, 1, 0);
      }
    }
  }

  function addFlowerConnections(
    partId: number,
    surfSamples: Vec3[],
    sampleMeta: Array<{ u: number; variation: number }>,
    maxConnections: number
  ): void {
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
      guard++ < 36000 &&
      surfSamples.length > 0
    ) {
      const idxA = (rand() * surfSamples.length) | 0;
      const a = surfSamples[idxA];
      const row = bins.get(Math.floor(a[1] / bh) + ((rand() * 3) | 0) - 1);
      if (!row || row.length === 0) continue;
      const idxB = row[(rand() * row.length) | 0];
      const b = surfSamples[idxB];
      const dx = Math.abs(a[0] - b[0]);
      if (dx < 0.16 || dx > 0.64) continue;

      const z = Math.min(a[2], b[2]) - rnd(0.12, 0.3);
      const g = rnd(0.22, 0.5);
      const col: Vec3 = [g * 0.82, g * 0.45, g * 0.58];
      const metaA = sampleMeta[idxA];
      const metaB = sampleMeta[idxB];
      putVertex(
        conn,
        [a[0], a[1], z],
        col,
        [0, 0, 0],
        rand(),
        0,
        partId,
        metaA.u,
        0,
        metaA.variation
      );
      putVertex(
        conn,
        [b[0], b[1], z],
        col,
        [0, 0, 0],
        rand(),
        0,
        partId,
        metaB.u,
        0,
        metaB.variation
      );
      made++;
    }
  }

  function addStem(
    stemPartId: number,
    flowerCenter: Vec3,
    flowerAxis: Vec3,
    root: Vec3,
    rad: number,
    stemPoints: number
  ): void {
    const ax = norm(flowerAxis);
    const ctrl: Vec3 = [
      flowerCenter[0] - ax[0] * 0.65,
      flowerCenter[1] - ax[1] * 0.65 - 0.35,
      flowerCenter[2] - ax[2] * 0.65 - 0.12,
    ];

    for (let i = 0; i < stemPoints; i++) {
      // uParam: 0 at shared lower root -> 1 at flower receptacle
      const uParam = rand();
      const t = 1 - uParam; // Bezier runs from flowerCenter (t=0) to root (t=1)
      const m = 1 - t;
      const th = rnd(0, TAU);
      const c: Vec3 = [
        m * m * flowerCenter[0] + 2 * m * t * ctrl[0] + t * t * root[0],
        m * m * flowerCenter[1] + 2 * m * t * ctrl[1] + t * t * root[1],
        m * m * flowerCenter[2] + 2 * m * t * ctrl[2] + t * t * root[2],
      ];
      const n: Vec3 = [Math.cos(th), 0, Math.sin(th)];
      const p: Vec3 = [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad];
      const sh =
        (0.26 +
          0.74 *
            Math.max(0, n[0] * LIGHT[0] + Math.abs(n[2]) * LIGHT[2])) *
        rnd(0.82, 1.12);
      const col: Vec3 = [0.22 * sh, 0.44 * sh, 0.15 * sh];
      putVertex(pts, p, col, [0, 0, 0], rand(), 0, stemPartId, uParam, 2, 0);
    }
  }

  function buildFlowerHead(
    desc: FlowerDescriptor,
    innerPts: number,
    hairPerPetal: number,
    stamenSteps: number,
    antherSteps: number,
    maxConn: number
  ): void {
    const fr = createFrame(desc.center, desc.axis);
    const surfSamples: Vec3[] = [];
    const sampleMeta: Array<{ u: number; variation: number }> = [];

    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 3; i++) {
        const az =
          desc.baseAzimuth +
          (i * TAU) / 3 +
          (k ? TAU / 6 : 0) +
          rnd(-0.08, 0.08);
        addPetal(
          desc.id,
          fr,
          petalOpts(desc.length, az, k === 1),
          k ? innerPts : Math.floor(innerPts * 0.8),
          hairPerPetal,
          surfSamples,
          sampleMeta
        );
      }
    }
    addStamens(desc.id, fr, desc.length, stamenSteps, antherSteps);
    addFlowerConnections(desc.id, surfSamples, sampleMeta, maxConn);
  }

  // 1. Build Flower 0 first so solitary rendering draws strictly its contiguous buffer slice
  const heroInnerPts = density === "compact" ? 10500 : 14500;
  const heroHair = density === "compact" ? 90 : 140;
  const heroStamen = density === "compact" ? 400 : 560;
  const heroAnther = density === "compact" ? 300 : 440;
  const heroConn = density === "compact" ? 110 : 200;

  buildFlowerHead(
    flowers[0],
    heroInnerPts,
    heroHair,
    heroStamen,
    heroAnther,
    heroConn
  );

  const solitaryPointCount = pts.length / 15;
  const solitaryHairCount = hair.length / 15;
  const solitaryConnectionCount = conn.length / 15;

  // 2. Build Flowers 1..3 and Stems 0..3 into the remainder of the shared buffers
  const companionInnerPts = density === "compact" ? 6400 : 9200;
  const companionHair = density === "compact" ? 60 : 95;
  const companionStamen = density === "compact" ? 280 : 380;
  const companionAnther = density === "compact" ? 210 : 300;
  const companionConn = density === "compact" ? 70 : 120;
  const stemPoints = density === "compact" ? 1400 : 2100;

  // Stem 0 targets Flower 0's bouquet position (offset smoothly back to [0,0,0] while uBouquetShift < 1)
  const flower0BouquetCenter: Vec3 = [
    flowers[0].center[0] + anchorShift[0],
    flowers[0].center[1] + anchorShift[1],
    flowers[0].center[2] + anchorShift[2],
  ];
  addStem(
    10,
    flower0BouquetCenter,
    flowers[0].axis,
    sharedRoot,
    0.032,
    stemPoints
  );

  const heroWithStemPointCount = pts.length / 15;

  for (let idx = 1; idx <= 3; idx++) {
    const f = flowers[idx];
    addStem(10 + idx, f.center, f.axis, sharedRoot, 0.029, stemPoints);
    buildFlowerHead(
      f,
      companionInnerPts,
      companionHair,
      companionStamen,
      companionAnther,
      companionConn
    );
  }

  return {
    points: new Float32Array(pts),
    pointCount: pts.length / 15,
    solitaryPointCount,
    heroWithStemPointCount,
    hairs: new Float32Array(hair),
    hairCount: hair.length / 15,
    solitaryHairCount,
    connections: new Float32Array(conn),
    connectionCount: conn.length / 15,
    solitaryConnectionCount,
    anchorShift,
    flowers,
  };
}

const cachedGeometryByDensity: Partial<
  Record<StargazerDensity, StargazerBouquetBuffers>
> = {};

/**
 * Returns cached procedural Stargazer buffers for `density`, computing them once
 * during prewarm so scene mount never stalls rebuilding identical vertices.
 */
export function getCachedStargazerBouquetBuffers(
  density: StargazerDensity = "standard"
): StargazerBouquetBuffers {
  const existing = cachedGeometryByDensity[density];
  if (existing) {
    return existing;
  }
  const built = generateStargazerBouquetBuffers(density);
  cachedGeometryByDensity[density] = built;
  return built;
}

export function detectStargazerDensity(): StargazerDensity {
  if (typeof window === "undefined") return "standard";
  const isCompactDevice =
    window.innerWidth < 520 ||
    (typeof navigator !== "undefined" &&
      typeof navigator.hardwareConcurrency === "number" &&
      navigator.hardwareConcurrency <= 4);
  return isCompactDevice ? "compact" : "standard";
}

export function clearCachedStargazerBouquetBuffers(): void {
  delete cachedGeometryByDensity.compact;
  delete cachedGeometryByDensity.standard;
}
