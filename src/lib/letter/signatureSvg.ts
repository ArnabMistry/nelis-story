export const SIGNATURE_SVG_PATH = "/animation/arnab-signature.svg";

export interface SignatureInkStroke {
  id: string;
  d: string;
  strokeWidth: number;
  startFrac: number;
  endFrac: number;
}

export interface SignatureTracerFrame {
  frac: number;
  opacity: number;
  dashVisible: number;
  dashGap: number;
  dashOffset: number;
}

export interface SignatureTracerStroke {
  id: string;
  d: string;
  stroke: string;
  strokeWidth: number;
  frames: SignatureTracerFrame[];
}

export interface ParsedSignatureSvg {
  viewBox: string;
  width: number;
  height: number;
  durationMs: number;
  inkStroke: string;
  inkPaths: SignatureInkStroke[];
  tracerPaths: SignatureTracerStroke[];
}

let cachedSignature: ParsedSignatureSvg | null = null;
let inFlightSignaturePromise: Promise<ParsedSignatureSvg> | null = null;

function readAttr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? match[1] : null;
}

function parseInkKeyframeWindow(body: string): {
  startFrac: number;
  endFrac: number;
} {
  // Expected shape:
  // 0%,6.2013%{stroke-dashoffset:1;opacity:0}6.2023%{opacity:1}6.2148%,100%{stroke-dashoffset:0;opacity:1}
  const hiddenMatch = body.match(/0%\s*,\s*([\d.]+)%\s*\{[^}]*opacity\s*:\s*0/);
  const visibleMatch = body.match(
    /([\d.]+)%\s*,\s*100%\s*\{[^}]*stroke-dashoffset\s*:\s*0/
  );
  const startFrac = hiddenMatch ? Number(hiddenMatch[1]) / 100 : 0;
  const endFrac = visibleMatch ? Number(visibleMatch[1]) / 100 : 1;
  return {
    startFrac: Number.isFinite(startFrac) ? startFrac : 0,
    endFrac: Number.isFinite(endFrac)
      ? Math.max(startFrac + 0.0001, endFrac)
      : 1,
  };
}

function parseTracerKeyframeFrames(body: string): SignatureTracerFrame[] {
  const frames: SignatureTracerFrame[] = [];
  const blockRe = /([^@{}]+)\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(body)) !== null) {
    const selectors = match[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const decls = match[2];

    const opMatch = decls.match(/opacity\s*:\s*([\d.]+)/);
    const dashMatch = decls.match(
      /stroke-dasharray\s*:\s*([\d.]+)\s+([\d.]+)/
    );
    const offMatch = decls.match(/stroke-dashoffset\s*:\s*([\d.]+)/);

    const opacity = opMatch ? Number(opMatch[1]) : 0;
    const dashVisible = dashMatch ? Number(dashMatch[1]) : 0;
    const dashGap = dashMatch ? Number(dashMatch[2]) : 0;
    const dashOffset = offMatch ? Number(offMatch[1]) : 0;

    for (let i = 0; i < selectors.length; i++) {
      const pct = Number(selectors[i].replace("%", ""));
      if (!Number.isFinite(pct)) continue;
      frames.push({
        frac: Math.max(0, Math.min(1, pct / 100)),
        opacity: Number.isFinite(opacity) ? opacity : 0,
        dashVisible: Number.isFinite(dashVisible) ? dashVisible : 0,
        dashGap: Number.isFinite(dashGap) ? dashGap : 0,
        dashOffset: Number.isFinite(dashOffset) ? dashOffset : 0,
      });
    }
  }

  frames.sort((a, b) => a.frac - b.frac);
  return frames;
}

/**
 * Parses `/animation/arnab-signature.svg` into exact geometry & animation windows so
 * playback works deterministically inside inline `<svg>` across mobile WebViews.
 */
export function parseSignatureSvg(svgText: string): ParsedSignatureSvg {
  const svgOpen = svgText.match(/<svg\b[^>]*>/)?.[0] ?? "";
  const viewBox = readAttr(svgOpen, "viewBox") || "0 0 1125 671";
  const vbParts = viewBox.trim().split(/\s+/).map(Number);
  const width =
    Number(readAttr(svgOpen, "width")) ||
    (Number.isFinite(vbParts[2]) ? vbParts[2] : 1125);
  const height =
    Number(readAttr(svgOpen, "height")) ||
    (Number.isFinite(vbParts[3]) ? vbParts[3] : 671);

  const styleBlock =
    svgText.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] ?? "";
  const durMatch = styleBlock.match(/animation-duration\s*:\s*([\d.]+)s/);
  const durationMs = durMatch ? Number(durMatch[1]) * 1000 : 7108.9;

  const inkGroupMatch = svgText.match(/<g\b[^>]*\bstroke="([^"]+)"[^>]*>/);
  const inkStroke = inkGroupMatch ? inkGroupMatch[1] : "#FFFFFF";

  const inkKeyframes = new Map<
    string,
    { startFrac: number; endFrac: number }
  >();
  const tracerKeyframes = new Map<string, SignatureTracerFrame[]>();

  const kfRe = /@keyframes\s+([kh]\d+)\s*\{((?:[^{}]*|\{[^{}]*\})*)\}/g;
  let kfMatch: RegExpExecArray | null;
  while ((kfMatch = kfRe.exec(styleBlock)) !== null) {
    const name = kfMatch[1];
    const body = kfMatch[2];
    if (name.startsWith("k")) {
      inkKeyframes.set(name, parseInkKeyframeWindow(body));
    } else if (name.startsWith("h")) {
      tracerKeyframes.set(name, parseTracerKeyframeFrames(body));
    }
  }

  const inkPaths: SignatureInkStroke[] = [];
  const tracerPaths: SignatureTracerStroke[] = [];

  const pathRe = /<path\b[^>]*\/?>/g;
  let pathMatch: RegExpExecArray | null;
  while ((pathMatch = pathRe.exec(svgText)) !== null) {
    const tag = pathMatch[0];
    const cls = readAttr(tag, "class");
    const d = readAttr(tag, "d");
    if (!d) continue;

    const strokeWidth = Number(readAttr(tag, "stroke-width")) || 2;
    const styleAttr = readAttr(tag, "style") ?? "";
    const animMatch = styleAttr.match(/animation-name\s*:\s*([a-zA-Z0-9_-]+)/);
    const animName = animMatch ? animMatch[1] : "";

    if (cls === "k") {
      const win = inkKeyframes.get(animName) ?? { startFrac: 0, endFrac: 1 };
      inkPaths.push({
        id: animName || `k${inkPaths.length}`,
        d,
        strokeWidth,
        startFrac: win.startFrac,
        endFrac: win.endFrac,
      });
    } else if (cls === "h") {
      const frames = tracerKeyframes.get(animName) ?? [];
      tracerPaths.push({
        id: animName || `h${tracerPaths.length}`,
        d,
        stroke: readAttr(tag, "stroke") || "#43CAD4",
        strokeWidth,
        frames,
      });
    }
  }

  if (inkPaths.length === 0) {
    throw new Error("Signature SVG contains no ink strokes");
  }

  return {
    viewBox,
    width,
    height,
    durationMs,
    inkStroke,
    inkPaths,
    tracerPaths,
  };
}

/**
 * Evaluates a tracer stroke's interpolated visual state at normalized progress `t` in [0, 1].
 */
export function evaluateTracerFrame(
  frames: readonly SignatureTracerFrame[],
  t: number
): { opacity: number; dashVisible: number; dashGap: number; dashOffset: number } {
  if (frames.length === 0) {
    return { opacity: 0, dashVisible: 0, dashGap: 0, dashOffset: 0 };
  }
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (t <= first.frac) {
    return {
      opacity: first.opacity,
      dashVisible: first.dashVisible,
      dashGap: first.dashGap,
      dashOffset: first.dashOffset,
    };
  }
  if (t >= last.frac) {
    return {
      opacity: last.opacity,
      dashVisible: last.dashVisible,
      dashGap: last.dashGap,
      dashOffset: last.dashOffset,
    };
  }

  // Binary / linear scan over ~20 keyframes
  let prev = first;
  for (let i = 1; i < frames.length; i++) {
    const cur = frames[i];
    if (t <= cur.frac) {
      const span = Math.max(1e-6, cur.frac - prev.frac);
      const u = (t - prev.frac) / span;
      return {
        opacity: prev.opacity + (cur.opacity - prev.opacity) * u,
        dashVisible:
          prev.dashVisible + (cur.dashVisible - prev.dashVisible) * u,
        dashGap: prev.dashGap + (cur.dashGap - prev.dashGap) * u,
        dashOffset: prev.dashOffset + (cur.dashOffset - prev.dashOffset) * u,
      };
    }
    prev = cur;
  }

  return {
    opacity: last.opacity,
    dashVisible: last.dashVisible,
    dashGap: last.dashGap,
    dashOffset: last.dashOffset,
  };
}

export function getCachedParsedSignature(): ParsedSignatureSvg | null {
  return cachedSignature;
}

export async function loadSignatureSvg(
  src: string = SIGNATURE_SVG_PATH
): Promise<ParsedSignatureSvg> {
  if (cachedSignature) {
    return cachedSignature;
  }
  if (inFlightSignaturePromise) {
    return inFlightSignaturePromise;
  }

  inFlightSignaturePromise = fetch(src, {
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading signature SVG`);
      }
      const text = await res.text();
      const parsed = parseSignatureSvg(text);
      cachedSignature = parsed;
      return parsed;
    })
    .finally(() => {
      inFlightSignaturePromise = null;
    });

  return inFlightSignaturePromise;
}

export function clearSignatureSvgCacheForTest(): void {
  cachedSignature = null;
  inFlightSignaturePromise = null;
}
