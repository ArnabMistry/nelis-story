"use client";

import { useEffect, useRef, useState } from "react";
import {
  evaluateTracerFrame,
  getCachedParsedSignature,
  loadSignatureSvg,
  SIGNATURE_SVG_PATH,
  type ParsedSignatureSvg,
} from "@/lib/letter/signatureSvg";

interface HandwrittenSignatureProps {
  preload: boolean;
  eligible: boolean;
  reducedMotion: boolean;
}

/**
 * Renders `/animation/arnab-signature.svg` as an inline DOM `<svg>` driven directly by
 * measured path lengths and an elapsed timeline instead of external `<img src="*.svg">`
 * CSS keyframes. Remains idle once eligible until at least 25% of its container enters
 * the visible viewport, then plays once over 7108.9ms and holds completed strokes.
 */
export function HandwrittenSignature({
  preload,
  eligible,
  reducedMotion,
}: HandwrittenSignatureProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inkPathRefs = useRef<(SVGPathElement | null)[]>([]);
  const tracerPathRefs = useRef<(SVGPathElement | null)[]>([]);

  const [{ parsed, loadError }, setLoadState] = useState<{
    parsed: ParsedSignatureSvg | null;
    loadError: boolean;
  }>(() => ({
    parsed: getCachedParsedSignature(),
    loadError: false,
  }));

  const [hasEnteredViewport, setHasEnteredViewport] = useState(false);

  // Preload and parse the signature SVG once ready without starting visual playback
  useEffect(() => {
    if (!preload && !eligible) return;
    const cached = getCachedParsedSignature();
    if (cached) {
      let alive = true;
      void Promise.resolve().then(() => {
        if (alive && (!parsed || loadError)) {
          setLoadState({ parsed: cached, loadError: false });
        }
      });
      return () => {
        alive = false;
      };
    }

    let cancelled = false;
    void loadSignatureSvg(SIGNATURE_SVG_PATH)
      .then((svgData) => {
        if (!cancelled) {
          setLoadState({ parsed: svgData, loadError: false });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState({ parsed: null, loadError: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [preload, eligible, parsed, loadError]);

  // One-shot viewport gate: remain idle after letter completion until scrolled into view (>=25%)
  useEffect(() => {
    if (!eligible || hasEnteredViewport) return;
    const target = rootRef.current;
    if (!target) return;

    if (typeof IntersectionObserver === "undefined") {
      let alive = true;
      void Promise.resolve().then(() => {
        if (alive) setHasEnteredViewport(true);
      });
      return () => {
        alive = false;
      };
    }

    let triggered = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (triggered) return;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          if (entry.isIntersecting && entry.intersectionRatio >= 0.25) {
            triggered = true;
            observer.disconnect();
            setHasEnteredViewport(true);
            break;
          }
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [eligible, hasEnteredViewport]);

  const activeDraw = eligible && hasEnteredViewport;

  useEffect(() => {
    if (!activeDraw || !parsed) return;

    const inkLengths: number[] = new Array(parsed.inkPaths.length).fill(0);
    const inkDone: boolean[] = new Array(parsed.inkPaths.length).fill(false);

    for (let i = 0; i < parsed.inkPaths.length; i++) {
      const node = inkPathRefs.current[i];
      if (!node) continue;
      let len = 0;
      try {
        len = node.getTotalLength();
      } catch {
        len = 0;
      }
      inkLengths[i] = Number.isFinite(len) && len > 0 ? len : 0;

      if (reducedMotion || inkLengths[i] <= 0) {
        node.style.opacity = "1";
        node.style.strokeDasharray = "none";
        node.style.strokeDashoffset = "0";
        inkDone[i] = true;
      } else {
        node.style.opacity = "0";
        node.style.strokeDasharray = `${inkLengths[i]} ${inkLengths[i] * 2}`;
        node.style.strokeDashoffset = `${inkLengths[i]}`;
      }
    }

    for (let i = 0; i < parsed.tracerPaths.length; i++) {
      const node = tracerPathRefs.current[i];
      if (!node) continue;
      node.style.opacity = "0";
    }

    if (reducedMotion) {
      return;
    }

    const startTime = performance.now();
    const durationMs = Math.max(100, parsed.durationMs);
    let rafId = 0;
    let finished = false;

    const finishAll = () => {
      if (finished) return;
      finished = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      for (let i = 0; i < parsed.inkPaths.length; i++) {
        const node = inkPathRefs.current[i];
        if (!node) continue;
        node.style.opacity = "1";
        node.style.strokeDasharray = "none";
        node.style.strokeDashoffset = "0";
        inkDone[i] = true;
      }
      for (let i = 0; i < parsed.tracerPaths.length; i++) {
        const node = tracerPathRefs.current[i];
        if (node) node.style.opacity = "0";
      }
    };

    const applyAtTimestamp = (now: number) => {
      if (finished) return;
      const elapsed = Math.max(0, now - startTime);
      const t = Math.min(1, elapsed / durationMs);

      if (t >= 1) {
        finishAll();
        return;
      }

      for (let i = 0; i < parsed.inkPaths.length; i++) {
        if (inkDone[i]) continue;
        const node = inkPathRefs.current[i];
        if (!node) continue;

        const seg = parsed.inkPaths[i];
        if (t <= seg.startFrac) {
          continue;
        }
        if (t >= seg.endFrac) {
          node.style.opacity = "1";
          node.style.strokeDasharray = "none";
          node.style.strokeDashoffset = "0";
          inkDone[i] = true;
          continue;
        }

        const local = Math.max(
          0,
          Math.min(1, (t - seg.startFrac) / (seg.endFrac - seg.startFrac))
        );
        const len = inkLengths[i];
        node.style.opacity = "1";
        node.style.strokeDashoffset = `${((1 - local) * len).toFixed(2)}`;
      }

      for (let i = 0; i < parsed.tracerPaths.length; i++) {
        const node = tracerPathRefs.current[i];
        if (!node) continue;
        const tracer = parsed.tracerPaths[i];
        const state = evaluateTracerFrame(tracer.frames, t);
        if (state.opacity <= 0.005) {
          node.style.opacity = "0";
        } else {
          node.style.opacity = state.opacity.toFixed(3);
          node.style.strokeDasharray = `${state.dashVisible.toFixed(1)} ${state.dashGap.toFixed(1)}`;
          node.style.strokeDashoffset = state.dashOffset.toFixed(1);
        }
      }
    };

    const step = (now: number) => {
      rafId = 0;
      applyAtTimestamp(now);
      if (!finished) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);

    // Ensure elapsed progress finishes cleanly if backgrounded during playback
    const backupTimer = window.setTimeout(finishAll, durationMs + 160);
    const handleVisibilityCatchUp = () => {
      if (!finished) {
        applyAtTimestamp(performance.now());
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityCatchUp);

    return () => {
      finished = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      window.clearTimeout(backupTimer);
      document.removeEventListener("visibilitychange", handleVisibilityCatchUp);
    };
  }, [activeDraw, parsed, reducedMotion]);

  if (activeDraw && loadError) {
    return (
      <div
        ref={rootRef}
        data-letter-signature-slot="true"
        data-letter-signature-eligible={eligible ? "true" : "false"}
        data-letter-signature-triggered={hasEnteredViewport ? "true" : "false"}
        className="mt-2 flex aspect-[1125/671] w-[clamp(9rem,34vw,11.5rem)] max-w-full items-center justify-end sm:mt-2.5"
      >
        <p
          role="status"
          data-letter-signature-error="true"
          className="m-0 text-right text-xs text-[#E8D3B4]/60"
        >
          Signature unavailable.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      data-letter-signature-slot="true"
      data-letter-signature-eligible={eligible ? "true" : "false"}
      data-letter-signature-triggered={hasEnteredViewport ? "true" : "false"}
      className="mt-2 aspect-[1125/671] w-[clamp(9rem,34vw,11.5rem)] max-w-full select-none sm:mt-2.5"
    >
      {activeDraw && parsed && (
        <svg
          viewBox={parsed.viewBox}
          width={parsed.width}
          height={parsed.height}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Handwritten signature of Arnab"
          data-letter-signature="true"
          className="pointer-events-none block h-full w-full overflow-hidden select-none opacity-95"
        >
          <g
            stroke={parsed.inkStroke}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {parsed.inkPaths.map((seg, idx) => (
              <path
                key={seg.id}
                ref={(el) => {
                  inkPathRefs.current[idx] = el;
                }}
                d={seg.d}
                strokeWidth={seg.strokeWidth}
                style={{ opacity: reducedMotion ? 1 : 0 }}
              />
            ))}
          </g>
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {parsed.tracerPaths.map((tracer, idx) => (
              <path
                key={tracer.id}
                ref={(el) => {
                  tracerPathRefs.current[idx] = el;
                }}
                d={tracer.d}
                stroke={tracer.stroke}
                strokeWidth={tracer.strokeWidth}
                style={{ opacity: 0 }}
              />
            ))}
          </g>
        </svg>
      )}
    </div>
  );
}
