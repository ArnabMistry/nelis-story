"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { ANNIVERSARY_LETTER } from "@/config/anniversaryLetter";
import { ParticleEngine } from "@/lib/letter/ParticleEngine";
import {
  clearTextTargetCache,
  sampleElementTextTargets,
} from "@/lib/letter/TextTargetSampler";
import type { ScreenOrigin } from "@/types/story";
import { ParticleTextReveal } from "./ParticleTextReveal";

interface AnniversaryLetterSceneProps {
  heartOrigin: ScreenOrigin | null;
  reducedMotion: boolean;
  onFireworkStart?: () => void;
  onLetterEntered?: () => void;
  onReplay: () => void;
}

export function AnniversaryLetterScene({
  heartOrigin,
  reducedMotion,
  onFireworkStart,
  onLetterEntered,
  onReplay,
}: AnniversaryLetterSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ParticleEngine | null>(null);
  const sectionNodesRef = useRef<Record<string, HTMLElement | null>>({});

  const [letterMounted, setLetterMounted] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [progressiveReady, setProgressiveReady] = useState(false);
  const [revealSkipped, setRevealSkipped] = useState(false);

  const onFireworkStartRef = useRef(onFireworkStart);
  const onLetterEnteredRef = useRef(onLetterEntered);

  useEffect(() => {
    onFireworkStartRef.current = onFireworkStart;
  }, [onFireworkStart]);

  useEffect(() => {
    onLetterEnteredRef.current = onLetterEntered;
  }, [onLetterEntered]);

  // Monotonic progression tracking refs (avoiding RAF / observer re-renders)
  const queuedUpToIndexRef = useRef<number>(2); // 0=title, 1=salutation, 2=opening
  const activeAnimatingIdxRef = useRef<number>(-1);
  const revealedSetRef = useRef<Set<string>>(new Set());
  const skippedRef = useRef(false);
  const pendingTimerRef = useRef<number | null>(null);
  const destroyedRef = useRef(false);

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

  const markRevealed = useCallback((sectionId: string) => {
    if (destroyedRef.current || revealedSetRef.current.has(sectionId)) return;
    revealedSetRef.current.add(sectionId);
    setRevealedIds((prev) => {
      if (prev.has(sectionId)) return prev;
      const next = new Set(prev);
      next.add(sectionId);
      return next;
    });
  }, []);

  const measureAnchor = useCallback((el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return {
      docLeft: r.left + window.scrollX,
      docTop: r.top + window.scrollY,
    };
  }, []);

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

      const anchor = measureAnchor(el);
      const poolBudget = engine.getPoolSize();
      const maxWaveTargets =
        section.kind === "title" || section.kind === "salutation"
          ? Math.floor(poolBudget * 0.88)
          : Math.floor(poolBudget * 0.82);

      const sampled = sampleElementTextTargets(section.id, el, maxWaveTargets);
      const durationMs =
        section.kind === "title"
          ? ANIMATION_TIMING.titleFormationMs
          : section.kind === "salutation"
            ? ANIMATION_TIMING.salutationFormationMs
            : section.kind === "opening"
              ? ANIMATION_TIMING.openingFormationMs
              : section.kind === "signoff"
                ? ANIMATION_TIMING.signoffFormationMs
                : ANIMATION_TIMING.paragraphFormationMs;

      if (!sampled || sampled.targets.length === 0) {
        markRevealed(section.id);
        onDone?.();
        return;
      }

      engine.startTextWave({
        sectionId: section.id,
        targets: sampled.targets,
        anchor,
        durationMs,
        maxAssigned: maxWaveTargets,
        onFormationPeak: () => {
          markRevealed(section.id);
        },
        onWaveComplete: () => {
          onDone?.();
        },
      });
    },
    [sections, reducedMotion, markRevealed, measureAnchor]
  );

  // Processes queued body paragraphs & sign-off sequentially without overlapping waves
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

  // Primary lifecycle: Spark Launch -> Anticipation -> Firework -> Title -> Salutation -> Opening
  useEffect(() => {
    if (!heartOrigin) return;

    destroyedRef.current = false;
    skippedRef.current = false;
    revealedSetRef.current = new Set();
    queuedUpToIndexRef.current = 2;
    activeAnimatingIdxRef.current = -1;

    const canvas = canvasRef.current;
    if (!canvas) {
      // Fallback: render accessible HTML letter directly if canvas unavailable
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

    const startIntroSequence = async () => {
      if (typeof document !== "undefined" && document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // Ignore font-readiness error and proceed with fallback metrics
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

      // Wave 1: Title ("two months of us ♡")
      revealSectionAt(0, () => {
        if (destroyedRef.current || skippedRef.current) return;
        // Wave 2: Salutation ("to my babee,")
        revealSectionAt(1, () => {
          if (destroyedRef.current || skippedRef.current) return;
          // Wave 3: Emotional opening ("happy two months, my love.")
          revealSectionAt(2, () => {
            if (destroyedRef.current || skippedRef.current) return;
            // Deliberate brief emotional breath after opening line, then begin Paragraph 2 in initial fold
            pendingTimerRef.current = window.setTimeout(() => {
              if (destroyedRef.current || skippedRef.current) return;
              queuedUpToIndexRef.current = Math.max(
                queuedUpToIndexRef.current,
                3
              );
              setProgressiveReady(true);
              pumpProgressiveQueue();
            }, 240);
          });
        });
      });
    };

    engine.launchHeartFirework(heartOrigin, {
      onExplosionStart: () => {
        if (destroyedRef.current) return;
        setLetterMounted(true);
        onFireworkStartRef.current?.();
      },
      onReadyForLetter: () => {
        void startIntroSequence();
      },
    });

    const handleResize = () => {
      clearTextTargetCache();
      sections.forEach((s) => {
        const node = sectionNodesRef.current[s.id];
        if (node) {
          engine.updateSectionAnchor(s.id, measureAnchor(node));
        }
      });
    };
    window.addEventListener("resize", handleResize, { passive: true });

    return () => {
      destroyedRef.current = true;
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      window.removeEventListener("resize", handleResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, [
    heartOrigin,
    reducedMotion,
    sections,
    markRevealed,
    revealSectionAt,
    pumpProgressiveQueue,
    measureAnchor,
  ]);

  // Progressive scroll-triggered queue (never hijacks touch scroll)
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
          pumpProgressiveQueue();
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
  }, [
    letterMounted,
    progressiveReady,
    reducedMotion,
    revealSkipped,
    sections,
    pumpProgressiveQueue,
  ]);

  const handleSkipReveal = useCallback(() => {
    if (skippedRef.current) return;
    skippedRef.current = true;
    setRevealSkipped(true);
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    engineRef.current?.disperseQuietly();

    const allIds = sections.map((s) => s.id);
    allIds.forEach((id) => revealedSetRef.current.add(id));
    setRevealedIds(new Set(allIds));
    onLetterEnteredRef.current?.();
  }, [sections]);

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
      {/* Single continuous Canvas 2D layer for spark -> firework -> particle-to-text waves */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
        aria-hidden="true"
      />

      {/* Scrollable midnight anniversary letter */}
      {letterMounted && (
        <main className="relative z-20 mx-auto flex w-full max-w-[38rem] flex-col px-6 pt-[clamp(4.75rem,20svh,9.5rem)] pb-[max(4.5rem,calc(env(safe-area-inset-bottom)+3rem))] sm:px-10">
          {/* Subtle top metadata + discreet skip control */}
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

            {!allRevealed && !reducedMotion && (
              <button
                type="button"
                onClick={handleSkipReveal}
                className="font-sans text-[11px] uppercase tracking-[0.2em] text-[#A994A5]/70 transition-colors hover:text-[#F5EDE4] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-[#D88A9B]/60"
                style={{
                  opacity: revealedIds.has("letter-title") ? 1 : 0,
                  pointerEvents: revealedIds.has("letter-title")
                    ? "auto"
                    : "none",
                }}
                aria-label="Reveal full letter immediately"
              >
                Reveal letter
              </button>
            )}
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

          {/* Quiet completion action once sign-off settles */}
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
