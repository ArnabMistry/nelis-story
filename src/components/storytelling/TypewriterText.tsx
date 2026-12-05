"use client";

interface TypewriterTextProps {
  text: string;
  revealedCount: number;
  visible: boolean;
  fadeMs: number;
  showCursor: boolean;
  reducedMotion: boolean;
}

export function TypewriterText({
  text,
  revealedCount,
  visible,
  fadeMs,
  showCursor,
  reducedMotion,
}: TypewriterTextProps) {
  const safeCount = Math.max(0, Math.min(revealedCount, text.length));
  const visibleSlice = text.slice(0, safeCount);

  const transitionMs = visible
    ? reducedMotion
      ? 450
      : 220
    : reducedMotion
      ? Math.min(fadeMs, 350)
      : fadeMs;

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
        <span className="sr-only">{visible ? text : ""}</span>

        <span aria-hidden="true">
          {visibleSlice}
          {showCursor && !reducedMotion && (
            <span className="relative inline-block w-0 align-baseline">
              <span className="story-cursor absolute left-[0.12em] -top-[0.82em]" />
            </span>
          )}
        </span>
      </p>
    </div>
  );
}
