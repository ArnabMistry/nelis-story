export interface TextTargetPoint {
  /** X coordinate relative to the target HTML element's left edge. */
  lx: number;
  /** Y coordinate relative to the target HTML element's top edge. */
  ly: number;
  /** Normalized 0..1 progressive reveal order (top-to-bottom, left-to-right). */
  progress: number;
  /** Visual tint inherited from inline span / element styling. */
  tone: "ivory" | "champagne" | "rose" | "crimson";
}

export interface SampledTextSection {
  sectionId: string;
  width: number;
  height: number;
  targets: TextTargetPoint[];
}

interface CachedSection {
  key: string;
  data: SampledTextSection;
}

const sectionCache = new Map<string, CachedSection>();
let sharedCanvas: HTMLCanvasElement | null = null;
let sharedCtx: CanvasRenderingContext2D | null = null;

function getOffscreenContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement("canvas");
  }
  if (!sharedCtx) {
    sharedCtx = sharedCanvas.getContext("2d", { willReadFrequently: true });
  }
  return sharedCtx;
}

function classifyElementTone(el: Element | null): TextTargetPoint["tone"] {
  if (!el) return "champagne";
  const color = window.getComputedStyle(el).color;
  if (!color) return "champagne";
  // Match Stargazer Crimson (#B21F3B -> rgb(178, 31, 59))
  if (color.includes("178, 31, 59")) return "crimson";
  // Match Muted Rose (#D88A9B -> rgb(216, 138, 155))
  if (color.includes("216, 138, 155")) return "rose";
  return Math.random() < 0.45 ? "champagne" : "ivory";
}

function buildFontString(style: CSSStyleDeclaration): string {
  const fontStyle = style.fontStyle || "normal";
  const fontWeight = style.fontWeight || "400";
  const fontSize = style.fontSize || "18px";
  const fontFamily =
    style.fontFamily || 'Georgia, "Times New Roman", serif';
  return `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
}

export function clearTextTargetCache(): void {
  sectionCache.clear();
}

/**
 * Rasterises a rendered HTML text element onto an offscreen canvas using its exact
 * wrapped DOM word positions and computed Cormorant Garamond typography, then samples
 * glyph pixel coordinates with adaptive stride.
 */
export function sampleElementTextTargets(
  sectionId: string,
  element: HTMLElement,
  maxTargets: number
): SampledTextSection | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  const rect = element.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(rect.width));
  const height = Math.max(1, Math.ceil(rect.height));

  if (width <= 2 || height <= 2) {
    return null;
  }

  const cacheKey = `${sectionId}:${width}x${height}:${maxTargets}`;
  const cached = sectionCache.get(sectionId);
  if (cached && cached.key === cacheKey) {
    return cached.data;
  }

  const ctx = getOffscreenContext();
  if (!ctx || !sharedCanvas) return null;

  // Render at 1x CSS pixels for crisp, predictable sampling stride on both 1x and 3x devices
  sharedCanvas.width = width;
  sharedCanvas.height = height;
  ctx.clearRect(0, 0, width, height);

  // Also track colored bounding rects from accented child spans so particles mirror accent tones
  const toneBoxes: Array<{
    left: number;
    top: number;
    right: number;
    bottom: number;
    tone: TextTargetPoint["tone"];
  }> = [];

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();

  let currentNode = walker.nextNode();
  while (currentNode) {
    const textContent = currentNode.textContent || "";
    const parentEl = currentNode.parentElement;
    if (parentEl && !parentEl.classList.contains("sr-only") && textContent.trim().length > 0) {
      const style = window.getComputedStyle(parentEl);
      const tone = classifyElementTone(parentEl);
      ctx.font = buildFontString(style);
      ctx.textBaseline = "top";
      ctx.fillStyle = "#FFFFFF";

      // Split into contiguous tokens (words and spaces preserved)
      const tokenRegex = /\S+/g;
      let match: RegExpExecArray | null;
      while ((match = tokenRegex.exec(textContent)) !== null) {
        const startOffset = match.index;
        const endOffset = startOffset + match[0].length;
        range.setStart(currentNode, startOffset);
        range.setEnd(currentNode, endOffset);
        const tokenRects = range.getClientRects();

        if (tokenRects.length > 0) {
          const wr = tokenRects[0];
          const lx = wr.left - rect.left;
          const ly = wr.top - rect.top;

          if (tone === "rose" || tone === "crimson") {
            toneBoxes.push({
              left: lx - 2,
              top: ly - 2,
              right: lx + wr.width + 2,
              bottom: ly + wr.height + 2,
              tone,
            });
          }

          ctx.fillText(match[0], lx, ly);
        }
      }
    }
    currentNode = walker.nextNode();
  }

  range.detach();

  const imageData = ctx.getImageData(0, 0, width, height).data;
  const rawPoints: Array<{ x: number; y: number }> = [];

  // Sample densely on pass 1 with coarse 2px grid, then adaptively thin to `maxTargets`
  const coarseStep = width < 380 ? 2 : 2;
  for (let y = 0; y < height; y += coarseStep) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += coarseStep) {
      const alpha = imageData[rowOffset + x * 4 + 3];
      if (alpha >= 88) {
        rawPoints.push({ x, y });
      }
    }
  }

  if (rawPoints.length === 0) {
    return null;
  }

  const targetCount = Math.min(maxTargets, rawPoints.length);
  const stride = rawPoints.length / targetCount;
  const lineBandHeight = Math.max(
    18,
    parseFloat(window.getComputedStyle(element).lineHeight) || 26
  );

  const sampled: TextTargetPoint[] = [];
  for (let i = 0; i < targetCount; i++) {
    const pickIdx = Math.min(
      rawPoints.length - 1,
      Math.floor(i * stride + (i % 2) * 0.25)
    );
    const pt = rawPoints[pickIdx];

    let tone: TextTargetPoint["tone"] =
      Math.random() < 0.58 ? "champagne" : "ivory";
    for (let b = 0; b < toneBoxes.length; b++) {
      const box = toneBoxes[b];
      if (
        pt.x >= box.left &&
        pt.x <= box.right &&
        pt.y >= box.top &&
        pt.y <= box.bottom
      ) {
        tone = box.tone;
        break;
      }
    }

    // Order primarily line-by-line, and left-to-right within each line
    const lineIndex = Math.floor(pt.y / lineBandHeight);
    const lineOrder = lineIndex + pt.x / Math.max(1, width);
    sampled.push({
      lx: pt.x + (Math.random() - 0.5) * 0.85,
      ly: pt.y + (Math.random() - 0.5) * 0.85,
      progress: lineOrder,
      tone,
    });
  }

  // Normalize progress strictly to 0..1 for progressive left-to-right letter sweeps
  let minProg = Infinity;
  let maxProg = -Infinity;
  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i].progress;
    if (p < minProg) minProg = p;
    if (p > maxProg) maxProg = p;
  }
  const progSpan = Math.max(0.001, maxProg - minProg);
  for (let i = 0; i < sampled.length; i++) {
    sampled[i].progress = (sampled[i].progress - minProg) / progSpan;
  }

  // Sort by normalized progress so lower-index slots animate earlier words cleanly
  sampled.sort((a, b) => a.progress - b.progress);

  const result: SampledTextSection = {
    sectionId,
    width,
    height,
    targets: sampled,
  };
  sectionCache.set(sectionId, { key: cacheKey, data: result });
  return result;
}
