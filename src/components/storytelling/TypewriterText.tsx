"use client";

import { useEffect, useMemo, useRef } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { segmentGraphemes } from "@/lib/animation/typewriter";

interface TypewriterHighlight {
  prefix: string;
  word: string;
  suffix: string;
}

interface TypewriterTextProps {
  text: string;
  revealedCount: number;
  visible: boolean;
  fadeInMs?: number;
  fadeMs: number;
  isTyping: boolean;
  reducedMotion: boolean;
  /** Optional inline word highlight (e.g., "Neli" in crimson). */
  highlight?: TypewriterHighlight;
  /** When true, fades surrounding text to opacity 0 while preserving the highlighted word in place. */
  dissolveSurrounding?: boolean;
  dissolveMs?: number;
  /** Fired once per newly revealed visible character (excludes whitespace and invisible glyphs). */
  onCharacterTyped?: (char: string, index: number) => void;
}

interface GraphemeCell {
  char: string;
  index: number;
  isWhitespace: boolean;
}

interface ParsedDisplayLine {
  key: string;
  cells: GraphemeCell[];
}

function buildDisplayLines(
  text: string,
  highlight?: TypewriterHighlight
): {
  lines: ParsedDisplayLine[];
  graphemes: string[];
  totalGraphemes: number;
  highlightStart: number;
  highlightEnd: number;
} {
  const graphemes = segmentGraphemes(text);
  const lines: ParsedDisplayLine[] = [];
  let currentCells: GraphemeCell[] = [];
  let lineIdx = 0;

  for (let i = 0; i < graphemes.length; i++) {
    const ch = graphemes[i];
    if (ch === "\n") {
      lines.push({ key: `line-${lineIdx}`, cells: currentCells });
      currentCells = [];
      lineIdx++;
    } else {
      currentCells.push({
        char: ch,
        index: i,
        isWhitespace: /^\s+$/.test(ch),
      });
    }
  }

  lines.push({ key: `line-${lineIdx}`, cells: currentCells });

  let highlightStart = -1;
  let highlightEnd = -1;
  if (highlight) {
    highlightStart = segmentGraphemes(highlight.prefix).length;
    highlightEnd = highlightStart + segmentGraphemes(highlight.word).length;
  }

  return {
    lines,
    graphemes,
    totalGraphemes: graphemes.length,
    highlightStart,
    highlightEnd,
  };
}

function findCursorAnchor(
  lines: readonly ParsedDisplayLine[],
  graphemes: readonly string[],
  safeCount: number,
  reducedMotion: boolean
): { index: number; side: "before" | "after" } | null {
  const totalGraphemes = graphemes.length;
  if (reducedMotion || totalGraphemes === 0) {
    return null;
  }

  if (safeCount === 0) {
    const firstCell = lines.find((line) => line.cells.length > 0)?.cells[0];
    return firstCell ? { index: firstCell.index, side: "before" } : null;
  }

  if (safeCount < totalGraphemes) {
    const prevChar = graphemes[safeCount - 1];
    const nextChar = graphemes[safeCount];
    if (
      (prevChar === "\n" || /^\s+$/.test(prevChar)) &&
      nextChar &&
      nextChar !== "\n"
    ) {
      return { index: safeCount, side: "before" };
    }
    if (prevChar !== "\n") {
      return { index: safeCount - 1, side: "after" };
    }
  }

  for (let i = safeCount - 1; i >= 0; i--) {
    if (graphemes[i] !== "\n") {
      return { index: i, side: "after" };
    }
  }
  return null;
}

function isAudibleCharacter(char: string): boolean {
  if (!char) return false;
  // Exclude spaces, newlines, tabs, and zero-width / format characters
  return !/^[\s\u200B-\u200D\u2060\uFEFF]+$/.test(char);
}

export function TypewriterText({
  text,
  revealedCount,
  visible,
  fadeInMs,
  fadeMs,
  isTyping,
  reducedMotion,
  highlight,
  dissolveSurrounding = false,
  dissolveMs,
  onCharacterTyped,
}: TypewriterTextProps) {
  const display = useMemo(
    () => buildDisplayLines(text, highlight),
    [highlight, text]
  );
  const safeCount = Math.max(0, Math.min(revealedCount, display.totalGraphemes));

  const onCharacterTypedRef = useRef(onCharacterTyped);
  const prevRevealedCountRef = useRef(0);

  useEffect(() => {
    onCharacterTypedRef.current = onCharacterTyped;
  }, [onCharacterTyped]);

  useEffect(() => {
    if (!visible || !isTyping || reducedMotion) {
      prevRevealedCountRef.current = safeCount;
      return;
    }

    if (safeCount > prevRevealedCountRef.current) {
      for (let i = prevRevealedCountRef.current; i < safeCount; i++) {
        const ch = display.graphemes[i];
        if (ch && isAudibleCharacter(ch)) {
          onCharacterTypedRef.current?.(ch, i);
        }
      }
    }
    prevRevealedCountRef.current = safeCount;
  }, [safeCount, visible, isTyping, reducedMotion, display.graphemes]);

  const transitionMs = visible
    ? reducedMotion
      ? 350
      : (fadeInMs ?? 280)
    : reducedMotion
      ? Math.min(fadeMs, 300)
      : fadeMs;

  const surroundingFadeMs = reducedMotion
    ? 350
    : (dissolveMs ?? ANIMATION_TIMING.nameRetentionDissolveMs);

  const cursorAnchor = findCursorAnchor(
    display.lines,
    display.graphemes,
    safeCount,
    reducedMotion
  );

  return (
    <div
      className="w-full text-center select-none"
      style={{
        opacity: visible ? 1 : 0,
        transition: `opacity ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
    >
      <p className="story-typography text-[#F5EDE4] text-center m-0 w-full">
        {/* Screen-reader accessible complete sentence without character-by-character chatter */}
        <span className="sr-only">
          {visible
            ? dissolveSurrounding && highlight
              ? highlight.word
              : text.replace(/\n/g, " ")
            : ""}
        </span>

        <span aria-hidden="true">
          {display.lines.map((line) => (
            <span key={line.key} className="block">
              {line.cells.length === 0 ? "\u00A0" : null}
              {line.cells.map((cell) => {
                const isRevealed = cell.index < safeCount;
                const isHighlighted =
                  display.highlightStart >= 0 &&
                  cell.index >= display.highlightStart &&
                  cell.index < display.highlightEnd;
                const hasCursorHere =
                  cursorAnchor !== null && cursorAnchor.index === cell.index;

                return (
                  <span
                    key={cell.index}
                    className={
                      isHighlighted ? "relative text-[#B21F3B]" : "relative"
                    }
                    style={{
                      visibility: isRevealed ? "visible" : "hidden",
                      opacity:
                        dissolveSurrounding && !isHighlighted ? 0 : 1,
                      transition: highlight
                        ? `opacity ${surroundingFadeMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                        : undefined,
                    }}
                  >
                    {cell.char}
                    {hasCursorHere && (
                      <span
                        aria-hidden="true"
                        className={`story-cursor-mark ${
                          cursorAnchor.side === "before"
                            ? "story-cursor-before"
                            : "story-cursor-after"
                        } ${
                          isTyping
                            ? "story-cursor-mark--active"
                            : "story-cursor-mark--idle"
                        }`}
                        style={{
                          visibility: visible ? "visible" : "hidden",
                        }}
                      />
                    )}
                  </span>
                );
              })}
            </span>
          ))}
        </span>
      </p>
    </div>
  );
}
