import {
  detectStargazerDensity,
  getCachedStargazerBouquetBuffers,
} from "./stargazerGeometry";

export interface StargazerPerfMetrics {
  moduleImportStartMs: number | null;
  moduleImportCompleteMs: number | null;
  rendererInitStartMs: number | null;
  rendererInitCompleteMs: number | null;
  shaderCompileCompleteMs: number | null;
  geometryUploadCompleteMs: number | null;
  firstValidFrameMs: number | null;
  sceneVisibleMs: number | null;
  visibleToFirstFrameDelayMs: number | null;
  parallelShaderCompileSupported: boolean;
  rendererInitialized: boolean;
  shadersReady: boolean;
  flowerGeometryReady: boolean;
  firstValidFrame: boolean;
  webglContextCount: number;
  reusedSameCanvasAndRenderer: boolean;
  webglUnavailable: boolean;
}

type PerfWindow = Window & {
  __STARGAZER_PERF__?: StargazerPerfMetrics;
};

const metrics: StargazerPerfMetrics = {
  moduleImportStartMs: null,
  moduleImportCompleteMs: null,
  rendererInitStartMs: null,
  rendererInitCompleteMs: null,
  shaderCompileCompleteMs: null,
  geometryUploadCompleteMs: null,
  firstValidFrameMs: null,
  sceneVisibleMs: null,
  visibleToFirstFrameDelayMs: null,
  parallelShaderCompileSupported: false,
  rendererInitialized: false,
  shadersReady: false,
  flowerGeometryReady: false,
  firstValidFrame: false,
  webglContextCount: 0,
  reusedSameCanvasAndRenderer: false,
  webglUnavailable: false,
};

let moduleImportPromise: Promise<unknown> | null = null;
let geometryPrewarmDone = false;

function publishPerf(): void {
  if (typeof window !== "undefined") {
    (window as PerfWindow).__STARGAZER_PERF__ = { ...metrics };
  }
}

export function getStargazerPerfMetrics(): StargazerPerfMetrics {
  return { ...metrics };
}

export function resetStargazerPerfForReplay(): void {
  metrics.sceneVisibleMs = null;
  metrics.visibleToFirstFrameDelayMs = null;
  publishPerf();
}

export function recordStargazerPerfPatch(
  patch: Partial<StargazerPerfMetrics>
): void {
  Object.assign(metrics, patch);
  if (
    metrics.firstValidFrameMs !== null &&
    metrics.sceneVisibleMs !== null
  ) {
    metrics.visibleToFirstFrameDelayMs = Math.max(
      0,
      Math.round(metrics.firstValidFrameMs - metrics.sceneVisibleMs)
    );
  }
  publishPerf();
}

export function markStargazerSceneVisible(): void {
  if (metrics.sceneVisibleMs === null) {
    metrics.sceneVisibleMs = performance.now();
  }
  if (metrics.firstValidFrame && metrics.firstValidFrameMs !== null) {
    metrics.visibleToFirstFrameDelayMs = Math.max(
      0,
      Math.round(metrics.firstValidFrameMs - metrics.sceneVisibleMs)
    );
  }
  publishPerf();
}

export function preloadStargazerSceneModule(
  loader: () => Promise<unknown>
): Promise<unknown> {
  if (!moduleImportPromise) {
    recordStargazerPerfPatch({
      moduleImportStartMs: performance.now(),
    });
    moduleImportPromise = loader()
      .then((mod) => {
        recordStargazerPerfPatch({
          moduleImportCompleteMs: performance.now(),
        });
        return mod;
      })
      .catch((err) => {
        moduleImportPromise = null;
        throw err;
      });
  }
  return moduleImportPromise;
}

export function prewarmStargazerGeometryCpu(): void {
  if (geometryPrewarmDone) return;
  geometryPrewarmDone = true;
  const density = detectStargazerDensity();
  getCachedStargazerBouquetBuffers(density);
  recordStargazerPerfPatch({
    flowerGeometryReady: true,
  });
}
