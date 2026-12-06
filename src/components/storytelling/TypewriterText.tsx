"use client";

import { useMemo } from "react";
import { segmentGraphemes } from "@/lib/animation/typewriter";

interface TypewriterTextProps {
  text: string;
  revealedCount: number;
  visible: boolean;
  fadeInMs?: number;
  fadeMs: number;
  isTyping: boolean;
  reducedMotion: boolean;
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

function buildDisplayLines(text: string): {
  lines: ParsedDisplayLine[];
  graphemes: string[];
  totalGraphemes: number;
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

  return { lines, graphemes, totalGraphemes: graphemes.length };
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

export function TypewriterText({
  text,
  revealedCount,
  visible,
  fadeInMs,
  fadeMs,
  isTyping,
  reducedMotion,
}: TypewriterTextProps) {
  const display = useMemo(() => buildDisplayLines(text), [text]);
  const safeCount = Math.max(0, Math.min(revealedCount, display.totalGraphemes));

  const transitionMs = visible
    ? reducedMotion
      ? 450
      : (fadeInMs ?? 240)
    : reducedMotion
      ? Math.min(fadeMs, 350)
      : fadeMs;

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
      <p className="story-typography text-[#f5ede4] text-center m-0 w-full">
        {/* Screen-reader accessible complete sentence without character-by-character chatter */}
        <span className="sr-only">
          {visible ? text.replace(/\n/g, " ") : ""}
        </span>

        <span aria-hidden="true">
          {display.lines.map((line) => (
            <span key={line.key} className="block">
              {line.cells.length === 0 ? "\u00A0" : null}
              {line.cells.map((cell) => {
                const isRevealed = cell.index < safeCount;
                const hasCursorHere =
                  cursorAnchor !== null && cursorAnchor.index === cell.index;

                return (
                  <span
                    key={cell.index}
                    className="relative"
                    style={{
                      visibility: isRevealed ? "visible" : "hidden",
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
