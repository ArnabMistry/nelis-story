"use client";

interface TypewriterTextProps {
  text: string;
  revealedCount: number;
  visible: boolean;
  fadeInMs?: number;
  fadeMs: number;
  showCursor: boolean;
  reducedMotion: boolean;
}

interface SegmentToken {
  text: string;
  start: number;
  end: number;
  isWhitespace: boolean;
}

function tokenizeLine(line: string, lineOffset: number): SegmentToken[] {
  const tokens: SegmentToken[] = [];
  const regex = /(\S+|\s+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    const tokenText = match[0];
    const start = lineOffset + match.index;
    tokens.push({
      text: tokenText,
      start,
      end: start + tokenText.length,
      isWhitespace: /^\s+$/.test(tokenText),
    });
  }

  return tokens;
}

interface ParsedLine {
  key: string;
  startOffset: number;
  endOffset: number;
  tokens: SegmentToken[];
}

function parseTextLines(text: string): ParsedLine[] {
  const rawLines = text.split("\n");
  const result: ParsedLine[] = [];
  let runningOffset = 0;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const line = rawLines[idx];
    const startOffset = runningOffset;
    const endOffset = startOffset + line.length;
    result.push({
      key: `${idx}-${startOffset}`,
      startOffset,
      endOffset,
      tokens: tokenizeLine(line, startOffset),
    });
    runningOffset = endOffset + 1; // +1 for the "\n" separator
  }

  return result;
}

export function TypewriterText({
  text,
  revealedCount,
  visible,
  fadeInMs,
  fadeMs,
  showCursor,
  reducedMotion,
}: TypewriterTextProps) {
  const safeCount = Math.max(0, Math.min(revealedCount, text.length));

  const transitionMs = visible
    ? reducedMotion
      ? 450
      : (fadeInMs ?? 220)
    : reducedMotion
      ? Math.min(fadeMs, 350)
      : fadeMs;

  // Support optional intentional line breaks via "\n"
  const parsedLines = parseTextLines(text);

  // Find which intentional line currently holds the cursor
  const activeLineIndex = parsedLines.findIndex(
    (line, idx) =>
      safeCount <= line.endOffset || idx === parsedLines.length - 1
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
        {/* Screen-reader friendly full sentence without character-by-character chatter */}
        <span className="sr-only">{visible ? text.replace(/\n/g, " ") : ""}</span>

        <span aria-hidden="true">
          {parsedLines.map((line, lineIdx) => {
            // Do not render subsequent intentional lines before typing reaches them
            if (lineIdx > 0 && safeCount <= line.startOffset) {
              return null;
            }

            const showLineCursor =
              showCursor && !reducedMotion && lineIdx === activeLineIndex;
            const hasActiveWord = line.tokens.some((token) => {
              if (token.isWhitespace || safeCount <= token.start) return false;
              const localRevealed = Math.min(
                token.text.length,
                safeCount - token.start
              );
              return localRevealed > 0 && localRevealed < token.text.length;
            });

            return (
              <span key={line.key} className="block">
                {line.tokens.map((token) => {
                  if (safeCount <= token.start) {
                    return null;
                  }

                  const localRevealed = Math.min(
                    token.text.length,
                    safeCount - token.start
                  );
                  const typedPart = token.text.slice(0, localRevealed);
                  const untypedPart = token.text.slice(localRevealed);
                  const isActiveWord =
                    !token.isWhitespace &&
                    localRevealed > 0 &&
                    localRevealed < token.text.length;

                  if (isActiveWord) {
                    /*
                     * Reserve only the currently typing word's full width inside a
                     * non-breaking span so partially typed words never jump between
                     * lines mid-word, while keeping already-typed text centered.
                     */
                    return (
                      <span
                        key={token.start}
                        className="whitespace-nowrap inline"
                      >
                        <span>{typedPart}</span>
                        {showLineCursor && (
                          <span className="relative inline-block w-0 align-baseline">
                            <span className="story-cursor absolute left-[0.06em] -top-[0.82em]" />
                          </span>
                        )}
                        <span className="opacity-0">{untypedPart}</span>
                      </span>
                    );
                  }

                  return <span key={token.start}>{typedPart}</span>;
                })}

                {showLineCursor && !hasActiveWord && (
                  <span className="relative inline-block w-0 align-baseline">
                    <span className="story-cursor absolute left-[0.12em] -top-[0.82em]" />
                  </span>
                )}
              </span>
            );
          })}
        </span>
      </p>
    </div>
  );
}
