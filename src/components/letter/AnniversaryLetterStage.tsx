"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ANNIVERSARY_LETTER_META } from "@/config/story";
import { usePrefersReducedMotion } from "@/lib/animation/usePrefersReducedMotion";

interface AnniversaryLetterStageProps {
  /** Reusable destination slot for the future Two-Month Anniversary Letter. */
  children?: ReactNode;
  onReplay: () => void;
}

export function AnniversaryLetterStage({
  children,
  onReplay,
}: AnniversaryLetterStageProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setEntered(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, []);

  return (
    <section
      className="relative flex min-h-story w-full flex-col items-center justify-center bg-[#08080C] story-safe-area"
      aria-label={ANNIVERSARY_LETTER_META.title}
    >
      <div
        className="w-full max-w-[34ch] sm:max-w-[44ch] mx-auto text-center"
        style={{
          opacity: entered ? 1 : 0,
          transform:
            reducedMotion || entered ? "translateY(0)" : "translateY(10px)",
          transition: reducedMotion
            ? "opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "opacity 1200ms cubic-bezier(0.22, 1, 0.36, 1), transform 1200ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <p className="story-meta-label m-0">
          {ANNIVERSARY_LETTER_META.eyebrow}
        </p>
        <h1 className="story-title-typography text-[#F5EDE4] mt-3 mb-0">
          {ANNIVERSARY_LETTER_META.title}
        </h1>
        {children}
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={onReplay}
          className="pointer-events-auto min-h-[44px] min-w-[44px] px-4 py-2 font-sans text-[10px] tracking-[0.24em] uppercase text-[#f5ede4]/38 transition-opacity duration-700 hover:text-[#f5ede4]/80 active:text-[#f5ede4]/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e88ca5]/60 rounded-full"
          aria-label="Replay story from the beginning"
        >
          Replay
        </button>
      </div>
    </section>
  );
}
