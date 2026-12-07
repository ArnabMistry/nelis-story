"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { ANNIVERSARY_LETTER } from "@/config/anniversaryLetter";
import { compileSectionHandwritingStrokes } from "@/lib/letter/HandwritingPathSource";
import { ParticleEngine } from "@/lib/letter/ParticleEngine";
import { useSingleTapActivation } from "@/lib/interaction/useSingleTapActivation";
import type { ScreenOrigin } from "@/types/story";
import { ParticleTextReveal } from "./ParticleTextReveal";

interface AnniversaryLetterSceneProps {
  heartOrigin: ScreenOrigin | null;
  reducedMotion: boolean;
  letterBloomRef?: MutableRefObject<number>;
  onFireworkStart?: () => void;
  onWritingStart?: () => void;
  onWritingComplete?: () => void;
  onLetterEntered?: () => void;
  onReplay: () => void;
}

export function AnniversaryLetterScene({
  heartOrigin,
  reducedMotion,
  letterBloomRef,
  onFireworkStart,
  onWritingStart,
  onWritingComplete,
  onLetterEntered,
  onReplay,
}: AnniversaryLetterSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ParticleEngine | null>(null);
  const speedUpBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastSpeedUpAtRef = useRef<number>(0);
  const sectionNodesRef = useRef<Record<string, HTMLElement | null>>({});

  const [letterMounted, setLetterMounted] = useState(false);
  const [writingStarted, setWritingStarted] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [progressiveReady, setProgressiveReady] = useState(false);
  const [revealSkipped, setRevealSkipped] = useState(false);
  const [headCount, setHeadCount] = useState<number>(
    ANIMATION_TIMING.initialWritingHeads
  );

  const onFireworkStartRef = useRef(onFireworkStart);
  const onWritingStartRef = useRef(onWritingStart);
  const onWritingCompleteRef = useRef(onWritingComplete);
  const onLetterEnteredRef = useRef(onLetterEntered);

  useEffect(() => {
    onFireworkStartRef.current = onFireworkStart;
  }, [onFireworkStart]);

  useEffect(() => {
    onWritingStartRef.current = onWritingStart;
  }, [onWritingStart]);

  useEffect(() => {
    onWritingCompleteRef.current = onWritingComplete;
  }, [onWritingComplete]);

  useEffect(() => {
    onLetterEnteredRef.current = onLetterEntered;
  }, [onLetterEntered]);

  // Monotonic progression tracking refs
  const queuedUpToIndexRef = useRef<number>(2); // 0=title, 1=salutation, 2=opening
  const activeAnimatingIdxRef = useRef<number>(-1);
  const revealedSetRef = useRef<Set<string>>(new Set());
  const skippedRef = useRef(false);
  const pendingTimerRef = useRef<number | null>(null);
  const destroyedRef = useRef(false);
  const writingAudioStartedRef = useRef(false);
  const writingAudioEndedRef = useRef(false);

  const sections = ANNIVERSARY_LETTER.sections;
  const totalSections = sections.length;

  const allRevealed = useMemo(() => {
    return revealSkipped || revealedIds.size >= totalSections;
  }, [revealSkipped, revealedIds, totalSections]);

  const registerNode = useCallback(
    (sectionId: string, node: HTMLElement | null) => {
      sectionNodesRef.current[sectionId] = node;
    },
    []
  );

  const markRevealed = useCallback(
    (sectionId: string) => {
      if (destroyedRef.current || revealedSetRef.current.has(sectionId)) return;
      revealedSetRef.current.add(sectionId);
      if (
        revealedSetRef.current.size >= totalSections &&
        writingAudioStartedRef.current &&
        !writingAudioEndedRef.current
      ) {
        writingAudioEndedRef.current = true;
        onWritingCompleteRef.current?.();
      }
      setRevealedIds((prev) => {
        if (prev.has(sectionId)) return prev;
        const next = new Set(prev);
        next.add(sectionId);
        return next;
      });
    },
    [totalSections]
  );

  const revealSectionAt = useCallback(
    (index: number, onDone?: () => void) => {
      if (destroyedRef.current || skippedRef.current) return;
      if (index < 0 || index >= sections.length) {
        onDone?.();
        return;
      }

      const section = sections[index];
      if (revealedSetRef.current.has(section.id)) {
        onDone?.();
        return;
      }

      const engine = engineRef.current;
      const el = sectionNodesRef.current[section.id];

      if (!engine || !el || reducedMotion) {
        markRevealed(section.id);
        onDone?.();
        return;
      }

      const compiled = compileSectionHandwritingStrokes(section.id, el);
      if (!compiled || compiled.units.length === 0) {
        markRevealed(section.id);
        onDone?.();
        return;
      }

      const isHero = section.kind === "title" || section.kind === "salutation" || section.kind === "opening";
      const targetDurationMs =
        section.kind === "title"
          ? ANIMATION_TIMING.titleFormationMs
          : section.kind === "salutation"
            ? ANIMATION_TIMING.salutationFormationMs
            : section.kind === "opening"
              ? ANIMATION_TIMING.openingFormationMs
              : section.kind === "signoff"
                ? ANIMATION_TIMING.signoffFormationMs
                : Math.min(3400, Math.max(1500, section.text.length * 9));

      const holdBeforeSettleMs = isHero
        ? ANIMATION_TIMING.handwritingSettleHoldMs
        : 160;

      engine.writeSectionWithEightHeads({
        compiled,
        targetDurationMs,
        holdBeforeSettleMs,
        isTitleOrHero: isHero,
        onWritingComplete: () => {
          if (destroyedRef.current || skippedRef.current) return;
          // Settle crisp Cormorant Garamond text underneath right as luminous pen ink softens
          markRevealed(section.id);
          engine.fadeOutSectionInk(section.id);
          onDone?.();
        },
      });
    },
    [sections, reducedMotion, markRevealed]
  );

  // Processes queued body paragraphs & sign-off sequentially without conflicting waves
  const pumpQueueRef = useRef<() => void>(() => {});

  const pumpProgressiveQueue = useCallback(() => {
    if (
      destroyedRef.current ||
      skippedRef.current ||
      activeAnimatingIdxRef.current !== -1
    ) {
      return;
    }

    let nextIdx = -1;
    for (
      let i = 3;
      i <= Math.min(queuedUpToIndexRef.current, sections.length - 1);
      i++
    ) {
      if (!revealedSetRef.current.has(sections[i].id)) {
        nextIdx = i;
        break;
      }
    }

    if (nextIdx === -1) return;

    activeAnimatingIdxRef.current = nextIdx;
    revealSectionAt(nextIdx, () => {
      activeAnimatingIdxRef.current = -1;
      if (!destroyedRef.current && !skippedRef.current) {
        pumpQueueRef.current();
      }
    });
  }, [sections, revealSectionAt]);

  useEffect(() => {
    pumpQueueRef.current = pumpProgressiveQueue;
  }, [pumpProgressiveQueue]);

  // Primary lifecycle: Vertical Launch -> 8-Ray Firework -> 8 Writing Heads -> Title -> Salutation -> Opening
  useEffect(() => {
    if (!heartOrigin) return;

    destroyedRef.current = false;
    skippedRef.current = false;
    revealedSetRef.current = new Set();
    queuedUpToIndexRef.current = 2;
    activeAnimatingIdxRef.current = -1;
    writingAudioStartedRef.current = false;
    writingAudioEndedRef.current = false;

    const canvas = canvasRef.current;
    if (!canvas) {
      const fallbackTimer = window.setTimeout(() => {
        setLetterMounted(true);
        setRevealSkipped(true);
        sections.forEach((s) => revealedSetRef.current.add(s.id));
        setRevealedIds(new Set(sections.map((s) => s.id)));
        onLetterEnteredRef.current?.();
      }, 200);
      return () => window.clearTimeout(fallbackTimer);
    }

    let engine: ParticleEngine;
    try {
      engine = new ParticleEngine(canvas, reducedMotion);
    } catch {
      const fallbackTimer = window.setTimeout(() => {
        setLetterMounted(true);
        setRevealSkipped(true);
        sections.forEach((s) => revealedSetRef.current.add(s.id));
        setRevealedIds(new Set(sections.map((s) => s.id)));
        onLetterEnteredRef.current?.();
      }, 200);
      return () => window.clearTimeout(fallbackTimer);
    }

    engineRef.current = engine;

    const startHandwrittenLetterSequence = async () => {
      if (typeof document !== "undefined" && document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // Proceed with computed fallback metrics
        }
      }
      if (destroyedRef.current || skippedRef.current) return;

      if (reducedMotion) {
        sections.forEach((s) => markRevealed(s.id));
        setRevealSkipped(true);
        onLetterEnteredRef.current?.();
        return;
      }

      onLetterEnteredRef.current?.();
      setWritingStarted(true);
      if (!writingAudioStartedRef.current) {
        writingAudioStartedRef.current = true;
        onWritingStartRef.current?.();
      }

      // 1. Title: "two months of us ♡"
      revealSectionAt(0, () => {
        if (destroyedRef.current || skippedRef.current) return;
        // 2. Salutation: "to my babee,"
        revealSectionAt(1, () => {
          if (destroyedRef.current || skippedRef.current) return;
          // 3. Opening: "happy two months, my love."
          revealSectionAt(2, () => {
            if (destroyedRef.current || skippedRef.current) return;
            // Brief emotional beat before writing Paragraph 2 and enabling scroll queue
            pendingTimerRef.current = window.setTimeout(() => {
              if (destroyedRef.current || skippedRef.current) return;
              queuedUpToIndexRef.current = Math.max(
                queuedUpToIndexRef.current,
                3
              );
              setProgressiveReady(true);
              pumpQueueRef.current();
            }, 260);
          });
        });
      });
    };

    engine.launchEightRayFirework(heartOrigin, {
      onExplosionStart: () => {
        if (destroyedRef.current) return;
        setLetterMounted(true);
        onFireworkStartRef.current?.();
      },
      onRaysReadyForWriting: () => {
        void startHandwrittenLetterSequence();
      },
    });

    return () => {
      destroyedRef.current = true;
      if (writingAudioStartedRef.current && !writingAudioEndedRef.current) {
        writingAudioEndedRef.current = true;
        onWritingCompleteRef.current?.();
      }
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      engine.destroy();
      engineRef.current = null;
    };
  }, [heartOrigin, reducedMotion, sections, markRevealed, revealSectionAt]);

  // Scroll-driven normalized Stargazer bloom progress [0..1] via ref (no per-scroll React re-renders)
  useEffect(() => {
    if (!letterMounted || !letterBloomRef) return;

    const updateBloomProgress = () => {
      const docEl = document.documentElement;
      const maxScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);
      if (maxScroll <= 1) {
        letterBloomRef.current = 0;
        return;
      }
      const raw = window.scrollY / maxScroll;
      letterBloomRef.current = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    };

    updateBloomProgress();
    window.addEventListener("scroll", updateBloomProgress, { passive: true });
    window.addEventListener("resize", updateBloomProgress, { passive: true });

    return () => {
      window.removeEventListener("scroll", updateBloomProgress);
      window.removeEventListener("resize", updateBloomProgress);
    };
  }, [letterMounted, letterBloomRef]);

  // Progressive natural-scroll reveal queue (never hijacks scrolling)
  useEffect(() => {
    if (
      !letterMounted ||
      !progressiveReady ||
      reducedMotion ||
      revealSkipped
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (destroyedRef.current || skippedRef.current) return;
        let maxEnteredIdx = queuedUpToIndexRef.current;

        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const secId = entry.target.getAttribute("data-section-id");
          if (!secId) continue;

          const idx = sections.findIndex((s) => s.id === secId);
          if (idx === -1) continue;

          if (
            entry.isIntersecting ||
            entry.boundingClientRect.top < window.innerHeight * 0.96
          ) {
            if (idx > maxEnteredIdx) {
              maxEnteredIdx = idx;
            }
          }
        }

        if (maxEnteredIdx > queuedUpToIndexRef.current) {
          queuedUpToIndexRef.current = maxEnteredIdx;
          pumpQueueRef.current();
        }
      },
      {
        rootMargin: "90px 0px -6% 0px",
        threshold: 0.01,
      }
    );

    for (let i = 3; i < sections.length; i++) {
      const node = sectionNodesRef.current[sections[i].id];
      if (node) observer.observe(node);
    }

    return () => {
      observer.disconnect();
    };
  }, [letterMounted, progressiveReady, reducedMotion, revealSkipped, sections]);

  const isMaxHeads = headCount >= ANIMATION_TIMING.maxWritingHeads;

  const handleSpeedUp = useCallback(() => {
    if (allRevealed || isMaxHeads) return;
    const now = performance.now();
    if (now - lastSpeedUpAtRef.current < ANIMATION_TIMING.speedUpCooldownMs) {
      return;
    }

    const engine = engineRef.current;
    if (!engine) return;

    lastSpeedUpAtRef.current = now;
    const rect = speedUpBtnRef.current?.getBoundingClientRect();
    const origin: ScreenOrigin = rect
      ? { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 }
      : { x: window.innerWidth * 0.72, y: 36 };

    const nextCount = engine.addWritingHeadsFromOrigin(origin);
    setHeadCount(nextCount);
  }, [allRevealed, isMaxHeads]);

  const handleSkipReveal = useCallback(() => {
    if (skippedRef.current) return;
    skippedRef.current = true;
    setRevealSkipped(true);
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    engineRef.current?.skipAllWriting();

    const allIds = sections.map((s) => s.id);
    allIds.forEach((id) => revealedSetRef.current.add(id));
    if (writingAudioStartedRef.current && !writingAudioEndedRef.current) {
      writingAudioEndedRef.current = true;
      onWritingCompleteRef.current?.();
    }
    setRevealedIds(new Set(allIds));
    onLetterEnteredRef.current?.();
  }, [sections]);

  const speedUpTapHandlers = useSingleTapActivation(handleSpeedUp, {
    disabled: allRevealed || isMaxHeads,
  });
  const revealTapHandlers = useSingleTapActivation(handleSkipReveal, {
    disabled: allRevealed || reducedMotion,
  });
  const replayTapHandlers = useSingleTapActivation(onReplay);

  if (!heartOrigin) {
    return null;
  }

  return (
    <div
      className={
        letterMounted
          ? "relative min-h-story w-full bg-transparent text-[#F5EDE4]"
          : "pointer-events-none fixed inset-0 z-30"
      }
    >
      {/* Single continuous Canvas 2D layer for spark -> 8-ray firework -> 8 moving writing heads */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
        aria-hidden="true"
      />

      {/* Fixed understated safe-area micro-controls (always reachable while reading/scrolling) */}
      {letterMounted && (writingStarted || allRevealed) && (
        <nav
          aria-label="Letter controls"
          className="pointer-events-none fixed inset-x-0 top-0 z-40"
          style={{
            background:
              "linear-gradient(to bottom, rgba(8, 8, 12, 0.84) 0%, rgba(8, 8, 12, 0.36) 65%, rgba(8, 8, 12, 0) 100%)",
          }}
        >
          <div className="mx-auto flex w-full max-w-[38rem] items-center justify-end gap-2.5 px-5 pt-[max(0.85rem,env(safe-area-inset-top))] pb-3 sm:gap-3.5 sm:px-10">
            {!allRevealed && (
              <button
                ref={speedUpBtnRef}
                type="button"
                onPointerDown={speedUpTapHandlers.onPointerDown}
                onPointerUp={speedUpTapHandlers.onPointerUp}
                onPointerCancel={speedUpTapHandlers.onPointerCancel}
                onClick={speedUpTapHandlers.onClick}
                aria-disabled={isMaxHeads}
                tabIndex={isMaxHeads ? -1 : 0}
                className={`pointer-events-auto min-h-[36px] touch-manipulation px-1 py-1 font-sans text-[9.5px] uppercase tracking-[0.16em] transition-opacity duration-500 sm:text-[10px] sm:tracking-[0.2em] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#D88A9B]/60 ${
                  isMaxHeads
                    ? "cursor-default text-[#A994A5]/30"
                    : "story-hover-ivory cursor-pointer text-[#A994A5]/80 active:text-[#F4DCCB]"
                }`}
                aria-label={
                  isMaxHeads
                    ? "Maximum handwriting streams active"
                    : "Add eight more handwriting light streams"
                }
              >
                SPEED UP
              </button>
            )}

            {!allRevealed && !reducedMotion && (
              <>
                <span
                  aria-hidden="true"
                  className="select-none font-sans text-[10px] text-[#A994A5]/35"
                >
                  ·
                </span>
                <button
                  type="button"
                  onPointerDown={revealTapHandlers.onPointerDown}
                  onPointerUp={revealTapHandlers.onPointerUp}
                  onPointerCancel={revealTapHandlers.onPointerCancel}
                  onClick={revealTapHandlers.onClick}
                  className="story-hover-ivory pointer-events-auto min-h-[36px] touch-manipulation cursor-pointer px-1 py-1 font-sans text-[9.5px] uppercase tracking-[0.16em] text-[#A994A5]/75 sm:text-[10px] sm:tracking-[0.2em] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#D88A9B]/60"
                  aria-label="Reveal full letter immediately"
                >
                  REVEAL LETTER
                </button>
              </>
            )}

            {!allRevealed && (
              <span
                aria-hidden="true"
                className="select-none font-sans text-[10px] text-[#A994A5]/35"
              >
                ·
              </span>
            )}
            <button
              type="button"
              onPointerDown={replayTapHandlers.onPointerDown}
              onPointerUp={replayTapHandlers.onPointerUp}
              onPointerCancel={replayTapHandlers.onPointerCancel}
              onClick={replayTapHandlers.onClick}
              className="story-hover-ivory pointer-events-auto min-h-[36px] touch-manipulation cursor-pointer px-1 py-1 font-sans text-[9.5px] uppercase tracking-[0.16em] text-[#A994A5]/75 sm:text-[10px] sm:tracking-[0.2em] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#D88A9B]/60"
            >
              REPLAY
            </button>
          </div>
        </nav>
      )}

      {/* Scrollable midnight anniversary letter */}
      {letterMounted && (
        <main className="relative z-20 mx-auto flex w-full max-w-[38rem] flex-col px-6 pt-[clamp(4.75rem,20svh,9.5rem)] pb-[max(4.5rem,calc(env(safe-area-inset-bottom)+3rem))] sm:px-10">
          {/* Editorial letter dateline above the title */}
          <div className="mb-4 flex items-center justify-between gap-4">
            <span
              className="story-meta-label transition-opacity duration-700"
              style={{
                opacity:
                  revealedIds.has("letter-title") || revealSkipped ? 0.88 : 0,
              }}
            >
              {ANNIVERSARY_LETTER.metaLabel}
            </span>
          </div>

          <article aria-label="Two-month anniversary letter">
            {sections.map((section) => (
              <ParticleTextReveal
                key={section.id}
                section={section}
                revealed={
                  revealSkipped ||
                  reducedMotion ||
                  revealedIds.has(section.id)
                }
                reducedMotion={reducedMotion}
                registerNode={registerNode}
              />
            ))}
          </article>

          {/* Quiet Replay control once the sign-off settles */}
          <div
            className="mt-14 transition-opacity duration-700"
            style={{
              opacity: allRevealed ? 1 : 0,
              pointerEvents: allRevealed ? "auto" : "none",
            }}
          >
            <button
              type="button"
              onClick={onReplay}
              className="font-sans text-[11px] uppercase tracking-[0.22em] text-[#A994A5] transition-colors hover:text-[#F5EDE4] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#D88A9B]/60"
            >
              Replay
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
