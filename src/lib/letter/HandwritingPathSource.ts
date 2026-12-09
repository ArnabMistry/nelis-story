import emsAllureBundle from "tegaki/fonts/ems-allure";

export interface StrokePoint2D {
  x: number;
  y: number;
  /** Cumulative polyline length in px from the start of this stroke. */
  cumLen: number;
}

export interface CompiledStroke {
  points: StrokePoint2D[];
  length: number;
  widthHint: number;
  /** Lower values (e.g. 0) execute before higher post-strokes (e.g. dots on i/j/?). */
  priority: number;
}

export interface CharacterStrokeUnit {
  charIndex: number;
  char: string;
  strokes: CompiledStroke[];
  /** Approximate visual center X for clean left-to-right head assignment. */
  centerX: number;
  centerY: number;
  /** Natural extra pause after this character (spaces, commas, sentence endings). */
  pauseAfterMs: number;
}

export interface CompiledSectionStrokes {
  sectionId: string;
  units: CharacterStrokeUnit[];
  totalLength: number;
}

interface RawTegakiStroke {
  readonly p: ReadonlyArray<ReadonlyArray<number>>;
  readonly d: number;
  readonly a: number;
  readonly r?: number;
}

interface RawTegakiGlyph {
  readonly w: number;
  readonly t: number;
  readonly s: ReadonlyArray<RawTegakiStroke>;
}

const RAW_GLYPHS = emsAllureBundle.glyphData as Record<string, RawTegakiGlyph>;
const UNITS_PER_EM = emsAllureBundle.unitsPerEm || 1000;

/**
 * Custom delicate 2-stroke cursive heart matching the prompt's `♡` glyph in ems-allure coordinates
 * (`y` baseline = 0, x-height ~ -380, advance width ~ 680).
 */
const HEART_GLYPH: RawTegakiGlyph = {
  w: 680,
  t: 0.65,
  s: [
    {
      d: 0,
      a: 0.34,
      p: [
        [340, -110, 48],
        [312, -238, 48],
        [246, -346, 48],
        [156, -372, 48],
        [86, -326, 48],
        [72, -230, 48],
        [114, -124, 48],
        [208, -32, 48],
        [340, 62, 48],
      ],
    },
    {
      d: 0.34,
      a: 0.31,
      p: [
        [340, -110, 48],
        [374, -240, 48],
        [446, -346, 48],
        [534, -366, 48],
        [598, -314, 48],
        [606, -214, 48],
        [558, -108, 48],
        [462, -24, 48],
        [340, 62, 48],
      ],
    },
  ],
};

function getPauseAfterChar(ch: string): number {
  if (ch === "." || ch === "?") return 95;
  if (ch === "," || ch === ";") return 55;
  if (ch === " ") return 40;
  return 0;
}

function getRawGlyph(ch: string): RawTegakiGlyph | null {
  if (ch === "♡" || ch === "\u2665") return HEART_GLYPH;
  if (ch === "’" || ch === "‘") return RAW_GLYPHS["'"] ?? null;
  if (ch === "“" || ch === "”") return RAW_GLYPHS['"'] ?? null;
  return RAW_GLYPHS[ch] ?? null;
}

function measureWordAdvanceEm(word: string): number {
  let adv = 0;
  for (const ch of word) {
    if (ch === " ") {
      adv += 280;
    } else {
      const g = getRawGlyph(ch);
      adv += g ? g.w : 340;
    }
  }
  return adv;
}

interface WordDomRun {
  word: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSizePx: number;
}

/**
 * Walks an already laid-out (invisible) HTML element to read the exact document-coordinate
 * word boxes produced by Cormorant Garamond responsive wrapping, without mutating layout.
 */
function extractWordDomRuns(
  element: HTMLElement,
  scrollContainer?: HTMLElement | null
): WordDomRun[] {
  const runs: WordDomRun[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const containerRect = scrollContainer?.getBoundingClientRect();
  const scrollX = scrollContainer
    ? scrollContainer.scrollLeft - (containerRect?.left ?? 0)
    : window.scrollX;
  const scrollY = scrollContainer
    ? scrollContainer.scrollTop - (containerRect?.top ?? 0)
    : window.scrollY;

  let current = walker.nextNode();
  while (current) {
    const content = current.textContent || "";
    const parentEl = current.parentElement;
    if (
      parentEl &&
      !parentEl.classList.contains("sr-only") &&
      content.trim().length > 0
    ) {
      const fontSizePx =
        parseFloat(window.getComputedStyle(parentEl).fontSize) || 18;
      const wordRegex = /\S+/g;
      let match: RegExpExecArray | null;
      while ((match = wordRegex.exec(content)) !== null) {
        range.setStart(current, match.index);
        range.setEnd(current, match.index + match[0].length);
        const rects = range.getClientRects();
        if (rects.length > 0) {
          const wr = rects[0];
          runs.push({
            word: match[0],
            left: wr.left + scrollX,
            top: wr.top + scrollY,
            width: wr.width,
            height: wr.height,
            fontSizePx,
          });
        }
      }
    }
    current = walker.nextNode();
  }

  range.detach();
  return runs;
}

/**
 * Converts a section's wrapped DOM layout into ordered, single-line cursive handwriting strokes
 * using Tegaki's `ems-allure` stroke dataset, preserving genuine stroke order and word alignment.
 */
export function compileSectionHandwritingStrokes(
  sectionId: string,
  element: HTMLElement,
  scrollContainer?: HTMLElement | null
): CompiledSectionStrokes | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  const runs = extractWordDomRuns(element, scrollContainer);
  if (runs.length === 0) return null;

  const units: CharacterStrokeUnit[] = [];
  let charCursor = 0;
  let totalSectionLen = 0;

  for (let rIdx = 0; rIdx < runs.length; rIdx++) {
    const run = runs[rIdx];
    const wordAdvanceEm = Math.max(1, measureWordAdvanceEm(run.word));

    // Scale height naturally to Cormorant Garamond font size, and fit width cleanly to DOM word box
    const nominalScale = (run.fontSizePx * 1.14) / UNITS_PER_EM;
    const widthFitScale =
      run.width > 4 ? (run.width * 1.02) / wordAdvanceEm : nominalScale;
    const scaleX = Math.min(nominalScale * 1.12, Math.max(nominalScale * 0.72, widthFitScale));
    const scaleY = nominalScale;

    // Position stroke baseline so cursive bodies sit right over the future serif text line
    const baselineY = run.top + run.height * 0.71;
    let penCursorX = run.left;

    const chars = Array.from(run.word);
    for (let cIdx = 0; cIdx < chars.length; cIdx++) {
      const ch = chars[cIdx];
      const rawGlyph = getRawGlyph(ch);
      if (!rawGlyph || rawGlyph.s.length === 0) {
        penCursorX += 320 * scaleX;
        charCursor++;
        continue;
      }

      // Maintain strict stroke order within the glyph (primary strokes priority 0 before dots/accents)
      const orderedRawStrokes = [...rawGlyph.s].sort(
        (a, b) => (a.r ?? 0) - (b.r ?? 0)
      );

      const compiledStrokes: CompiledStroke[] = [];
      let sumX = 0;
      let sumY = 0;
      let ptCounter = 0;

      for (let sIdx = 0; sIdx < orderedRawStrokes.length; sIdx++) {
        const rs = orderedRawStrokes[sIdx];
        if (rs.p.length === 0) continue;

        const strokePts: StrokePoint2D[] = [];
        let cumLen = 0;

        for (let pIdx = 0; pIdx < rs.p.length; pIdx++) {
          const tuple = rs.p[pIdx];
          const px = penCursorX + tuple[0] * scaleX;
          const py = baselineY + tuple[1] * scaleY;

          if (pIdx > 0) {
            const prev = strokePts[pIdx - 1];
            cumLen += Math.hypot(px - prev.x, py - prev.y);
          }

          strokePts.push({ x: px, y: py, cumLen });
          sumX += px;
          sumY += py;
          ptCounter++;
        }

        // Handle tiny single-point dots (e.g. '.') cleanly as a 2px crisp dot stroke
        if (strokePts.length === 1 || cumLen < 1.2) {
          const origin = strokePts[0];
          strokePts.push({ x: origin.x + 1.4, y: origin.y + 0.8, cumLen: 1.6 });
          cumLen = 1.6;
        }

        totalSectionLen += cumLen;
        compiledStrokes.push({
          points: strokePts,
          length: cumLen,
          widthHint: Math.max(1.1, Math.min(2.6, run.fontSizePx * 0.085)),
          priority: rs.r ?? 0,
        });
      }

      if (compiledStrokes.length > 0) {
        const isWordEnd = cIdx === chars.length - 1;
        units.push({
          charIndex: charCursor,
          char: ch,
          strokes: compiledStrokes,
          centerX: ptCounter > 0 ? sumX / ptCounter : penCursorX,
          centerY: ptCounter > 0 ? sumY / ptCounter : baselineY,
          pauseAfterMs: getPauseAfterChar(ch) + (isWordEnd ? 28 : 0),
        });
      }

      penCursorX += rawGlyph.w * scaleX;
      charCursor++;
    }
  }

  if (units.length === 0) return null;

  return {
    sectionId,
    units,
    totalLength: totalSectionLen,
  };
}

/**
 * Samples a compiled stroke polyline at cumulative distance `distPx` [0..stroke.length].
 */
export function sampleStrokeAtDistance(
  stroke: CompiledStroke,
  distPx: number,
  out: { x: number; y: number }
): void {
  const pts = stroke.points;
  const n = pts.length;
  if (n === 0) return;
  if (distPx <= 0 || n === 1) {
    out.x = pts[0].x;
    out.y = pts[0].y;
    return;
  }
  if (distPx >= stroke.length) {
    out.x = pts[n - 1].x;
    out.y = pts[n - 1].y;
    return;
  }

  for (let i = 1; i < n; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    if (distPx <= curr.cumLen) {
      const segLen = Math.max(0.0001, curr.cumLen - prev.cumLen);
      const t = (distPx - prev.cumLen) / segLen;
      out.x = prev.x + (curr.x - prev.x) * t;
      out.y = prev.y + (curr.y - prev.y) * t;
      return;
    }
  }

  out.x = pts[n - 1].x;
  out.y = pts[n - 1].y;
}
