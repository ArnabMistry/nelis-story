"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { BOUQUET_MESSAGE } from "@/config/story";
import { segmentGraphemes } from "@/lib/animation/typewriter";
import type { BouquetMessageLineConfig } from "@/types/story";
import { HandDrawnHeart } from "./HandDrawnHeart";

interface BouquetMessageOverlayProps {
  /** Begins the sequential 3-line light-writing reveal once the bouquet settles. */
  active: boolean;
  /** Dissolves the message and heart smoothly during Scene 7 particle journey. */
  dissolving: boolean;
  reducedMotion: boolean;
  onAllLinesWritten?: () => void;
  onHeartReady?: () => void;
  onHeartActivated?: () => void;
  onJourneyComplete?: () => void;
}

interface LineGraphemeData {
  config: BouquetMessageLineConfig;
  graphemes: string[];
  roseStart: number;
  roseEnd: number;
}

interface WritingMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  crimson: boolean;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeInOutSine(x: number): number {
  return -(Math.cos(Math.PI * clamp01(x)) - 1) / 2;
}

function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const LINE_VARIANT_CLASS: Record<BouquetMessageLineConfig["variant"], string> = {
  primary: "bouquet-line-primary text-[#F5EDE4]",
  body: "bouquet-line-body text-[#F5EDE4]/92",
  signature: "bouquet-line-signature text-[#F5EDE4]",
};

export function BouquetMessageOverlay({
  active,
  dissolving,
  reducedMotion,
  onAllLinesWritten,
  onHeartReady,
  onHeartActivated,
  onJourneyComplete,
}: BouquetMessageOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spanRefs = useRef<Array<Array<HTMLSpanElement | null>>>([[], [], []]);
  const [showHeart, setShowHeart] = useState(false);
  const [heartActivated, setHeartActivated] = useState(false);

  const onAllLinesWrittenRef = useRef(onAllLinesWritten);
  const onHeartActivatedRef = useRef(onHeartActivated);
  const onJourneyCompleteRef = useRef(onJourneyComplete);

  useEffect(() => {
    onAllLinesWrittenRef.current = onAllLinesWritten;
  }, [onAllLinesWritten]);

  useEffect(() => {
    onHeartActivatedRef.current = onHeartActivated;
  }, [onHeartActivated]);

  useEffect(() => {
    onJourneyCompleteRef.current = onJourneyComplete;
  }, [onJourneyComplete]);

  const parsedLines = useMemo<LineGraphemeData[]>(() => {
    return BOUQUET_MESSAGE.map((cfg) => {
      const graphemes = segmentGraphemes(cfg.text);
      let roseStart = -1;
      let roseEnd = -1;
      if (cfg.roseHighlight) {
        roseStart = segmentGraphemes(cfg.roseHighlight.prefix).length;
        roseEnd = roseStart + segmentGraphemes(cfg.roseHighlight.word).length;
      }
      return { config: cfg, graphemes, roseStart, roseEnd };
    });
  }, []);

  // Journey state shared with the single 2D overlay animation loop
  const journeyRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    elapsed: number;
    completed: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    elapsed: 0,
    completed: false,
  });

  // Single 2D overlay canvas loop driving light-writing rays, particles, and Scene 7 heart journey
  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      // Fallback: reveal all text spans immediately if 2D canvas unavailable
      parsedLines.forEach((_, lineIdx) => {
        spanRefs.current[lineIdx]?.forEach((el) => {
          if (el) el.style.opacity = "1";
        });
      });
      const t = window.setTimeout(() => {
        setShowHeart(true);
        onAllLinesWrittenRef.current?.();
      }, 600);
      return () => window.clearTimeout(t);
    }

    let dpr = 1;
    let width = window.innerWidth;
    let height = window.innerHeight;

    // Cache grapheme viewport coordinates once per line start (zero per-frame DOM reads)
    type Coord = { x: number; y: number };
    const cachedLineCoords: Array<Coord[] | null> = [null, null, null];

    const resizeCanvas = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedLineCoords[0] = null;
      cachedLineCoords[1] = null;
      cachedLineCoords[2] = null;
    };
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    const measureLineCoords = (lineIdx: number): Coord[] => {
      const els = spanRefs.current[lineIdx] || [];
      return els.map((el) => {
        if (!el) return { x: width / 2, y: height * 0.72 };
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.54 };
      });
    };

    const motes: WritingMote[] = [];
    const trailHistory: Array<{ x: number; y: number }> = [];

    let lineIndex = 0;
    let lineElapsed = 0;
    let lineCompleted = false;
    let postPauseElapsed = 0;
    let allWritten = false;
    let heartTriggered = false;
    let rafId = 0;
    let lastNow = performance.now();

    const featherWidth = 7;

    const spawnMote = (
      x: number,
      y: number,
      crimson: boolean,
      vxBias = 0
    ) => {
      if (motes.length >= 28) return;
      motes.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: vxBias + (Math.random() - 0.5) * 18,
        vy: -6 - Math.random() * 14,
        age: 0,
        life: 0.55 + Math.random() * 0.45,
        size: 1.3 + Math.random() * 1.8,
        crimson,
      });
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const dtMs = dt * 1000;

      ctx.clearRect(0, 0, width, height);

      // 1. Light-writing reveal for Lines 1..3
      if (!allWritten && lineIndex < parsedLines.length) {
        const current = parsedLines[lineIndex];
        const total = current.graphemes.length;

        if (reducedMotion) {
          // Gentle sequential fade without ray/particles
          lineElapsed += dtMs;
          const p = clamp01(lineElapsed / 450);
          const spans = spanRefs.current[lineIndex] || [];
          for (let i = 0; i < spans.length; i++) {
            const el = spans[i];
            if (el) el.style.opacity = String(p);
          }
          if (p >= 1) {
            postPauseElapsed += dtMs;
            if (postPauseElapsed >= 350) {
              lineIndex++;
              lineElapsed = 0;
              postPauseElapsed = 0;
              if (lineIndex >= parsedLines.length) {
                allWritten = true;
                setShowHeart(true);
                onAllLinesWrittenRef.current?.();
              }
            }
          }
        } else {
          if (!cachedLineCoords[lineIndex]) {
            cachedLineCoords[lineIndex] = measureLineCoords(lineIndex);
          }

          lineElapsed += dtMs;
          const rawP = clamp01(lineElapsed / current.config.writeDurationMs);
          const easedP = easeInOutSine(rawP);
          const spanTotal = total + featherWidth;
          const waveHead = -1.5 + easedP * (spanTotal + 1.5);

          const spans = spanRefs.current[lineIndex] || [];
          for (let i = 0; i < spans.length; i++) {
            const el = spans[i];
            if (!el) continue;
            const op = smoothstep(0, featherWidth, waveHead - i);
            el.style.opacity = op.toFixed(3);
          }

          // Compute exact light nib coordinates along current line
          const coords = cachedLineCoords[lineIndex] || [];
          if (coords.length > 0 && rawP < 1) {
            const floatIdx = clamp01(easedP) * Math.max(0, coords.length - 1);
            const idx0 = Math.floor(floatIdx);
            const idx1 = Math.min(coords.length - 1, idx0 + 1);
            const frac = floatIdx - idx0;
            const nibX = coords[idx0].x + (coords[idx1].x - coords[idx0].x) * frac;
            const nibY = coords[idx0].y + (coords[idx1].y - coords[idx0].y) * frac;

            const rayAlpha = Math.sin(rawP * Math.PI);
            // Soft warm champagne-pink writing ray (restrained, never harsh neon)
            const grad = ctx.createRadialGradient(nibX, nibY, 0, nibX, nibY, 20);
            grad.addColorStop(0, `rgba(245, 237, 228, ${0.42 * rayAlpha})`);
            grad.addColorStop(0.42, `rgba(216, 138, 155, ${0.22 * rayAlpha})`);
            grad.addColorStop(1, "rgba(216, 138, 155, 0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(nibX, nibY, 20, 0, Math.PI * 2);
            ctx.fill();

            // Delicate horizontal light streak
            const streak = ctx.createLinearGradient(nibX - 18, nibY, nibX + 10, nibY);
            streak.addColorStop(0, "rgba(245, 237, 228, 0)");
            streak.addColorStop(0.65, `rgba(245, 237, 228, ${0.26 * rayAlpha})`);
            streak.addColorStop(1, "rgba(245, 237, 228, 0)");
            ctx.strokeStyle = streak;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(nibX - 18, nibY);
            ctx.lineTo(nibX + 10, nibY);
            ctx.stroke();

            if (Math.random() < 0.55) {
              spawnMote(nibX, nibY, false, -6);
            }
          }

          if (rawP >= 1 && !lineCompleted) {
            lineCompleted = true;
            for (let i = 0; i < spans.length; i++) {
              const el = spans[i];
              if (el) el.style.opacity = "1";
            }
          }

          if (lineCompleted) {
            postPauseElapsed += dtMs;
            if (postPauseElapsed >= current.config.pauseAfterMs) {
              lineIndex++;
              lineElapsed = 0;
              lineCompleted = false;
              postPauseElapsed = 0;

              if (lineIndex >= parsedLines.length) {
                allWritten = true;
                if (!heartTriggered) {
                  heartTriggered = true;
                  setShowHeart(true);
                  onAllLinesWrittenRef.current?.();
                }
              }
            }
          }
        }
      }

      // 2. Scene 7 Crimson Particle Journey from Heart to Anniversary Letter destination
      const j = journeyRef.current;
      if (j.active && !j.completed) {
        j.elapsed += dtMs;
        const duration = reducedMotion ? 850 : ANIMATION_TIMING.heartJourneyMs;
        const jp = clamp01(j.elapsed / duration);

        if (!reducedMotion) {
          const travel = easeInOutCubic(windowRange(jp, 0.14, 0.9));
          const endX = width * 0.5;
          const endY = height * 0.42;
          const ctrlX = j.startX + Math.min(85, width * 0.16);
          const ctrlY = (j.startY + endY) * 0.5 - 24;

          const m = 1 - travel;
          const px = m * m * j.startX + 2 * m * travel * ctrlX + travel * travel * endX;
          const py = m * m * j.startY + 2 * m * travel * ctrlY + travel * travel * endY;

          const emerge = smoothstep(0.06, 0.2, jp);
          const arriveFade = 1 - smoothstep(0.84, 1.0, jp);
          const emberAlpha = emerge * arriveFade;

          if (emberAlpha > 0.01) {
            trailHistory.push({ x: px, y: py });
            if (trailHistory.length > 26) {
              trailHistory.shift();
            }

            // Fine crimson glow trail
            for (let ti = 0; ti < trailHistory.length; ti++) {
              const pt = trailHistory[ti];
              const ageFrac = (ti + 1) / trailHistory.length;
              const tGrad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 7 * ageFrac);
              tGrad.addColorStop(
                0,
                `rgba(178, 31, 59, ${0.32 * ageFrac * emberAlpha})`
              );
              tGrad.addColorStop(1, "rgba(178, 31, 59, 0)");
              ctx.fillStyle = tGrad;
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 7 * ageFrac, 0, Math.PI * 2);
              ctx.fill();
            }

            // Luminous crimson core + soft rose outer glow
            const coreGrad = ctx.createRadialGradient(px, py, 0, px, py, 16);
            coreGrad.addColorStop(0, `rgba(245, 224, 228, ${0.75 * emberAlpha})`);
            coreGrad.addColorStop(0.28, `rgba(178, 31, 59, ${0.85 * emberAlpha})`);
            coreGrad.addColorStop(1, "rgba(178, 31, 59, 0)");
            ctx.fillStyle = coreGrad;
            ctx.beginPath();
            ctx.arc(px, py, 16, 0, Math.PI * 2);
            ctx.fill();

            if (Math.random() < 0.5 && jp < 0.85) {
              spawnMote(px, py, true, 0);
            }
          }
        }

        if (jp >= 1) {
          j.completed = true;
          onJourneyCompleteRef.current?.();
        }
      }

      // 3. Update & render drifting writing/journey motes
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        m.age += dt;
        if (m.age >= m.life) {
          motes.splice(i, 1);
          continue;
        }
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        const lifeNorm = m.age / m.life;
        const alpha = Math.sin(lifeNorm * Math.PI) * 0.55;

        const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.size * 2.8);
        if (m.crimson) {
          g.addColorStop(0, `rgba(216, 138, 155, ${alpha})`);
          g.addColorStop(0.45, `rgba(178, 31, 59, ${alpha * 0.8})`);
          g.addColorStop(1, "rgba(178, 31, 59, 0)");
        } else {
          g.addColorStop(0, `rgba(245, 237, 228, ${alpha})`);
          g.addColorStop(0.5, `rgba(216, 138, 155, ${alpha * 0.65})`);
          g.addColorStop(1, "rgba(216, 138, 155, 0)");
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.size * 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Keep RAF alive while writing, motes are still fading, or journey is running
      const shouldContinue =
        !allWritten || motes.length > 0 || (j.active && !j.completed);

      if (shouldContinue) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    // Expose wakeup hook for heart activation after initial writing loop rests
    journeyWakeupRef.current = ensureLoop;
    ensureLoop();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      journeyWakeupRef.current = null;
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [active, parsedLines, reducedMotion]);

  const journeyWakeupRef = useRef<(() => void) | null>(null);

  const handleHeartActivate = useCallback(
    (origin: { x: number; y: number }) => {
      if (heartActivated) return;
      setHeartActivated(true);
      journeyRef.current = {
        active: true,
        startX: origin.x,
        startY: origin.y,
        elapsed: 0,
        completed: false,
      };
      onHeartActivatedRef.current?.();
      journeyWakeupRef.current?.();
    },
    [heartActivated]
  );

  if (!active) {
    return null;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-30 h-full w-full"
        aria-hidden="true"
      />

      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center justify-end px-6 pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+4.2svh))] text-center"
        style={{
          opacity: dissolving ? 0 : 1,
          transition: `opacity ${
            reducedMotion ? 500 : ANIMATION_TIMING.sceneDissolveMs
          }ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        <div className="w-full max-w-[30ch] sm:max-w-[36ch] space-y-2">
          {parsedLines.map((line, lineIdx) => (
            <p
              key={line.config.id}
              className={`${LINE_VARIANT_CLASS[line.config.variant]} m-0`}
            >
              <span className="sr-only">{line.config.text}</span>
              <span aria-hidden="true">
                {line.graphemes.map((ch, gIdx) => {
                  const isRose =
                    line.roseStart >= 0 &&
                    gIdx >= line.roseStart &&
                    gIdx < line.roseEnd;
                  return (
                    <span
                      key={gIdx}
                      ref={(el) => {
                        if (!spanRefs.current[lineIdx]) {
                          spanRefs.current[lineIdx] = [];
                        }
                        spanRefs.current[lineIdx][gIdx] = el;
                      }}
                      className={isRose ? "text-[#D88A9B]" : undefined}
                      style={{ opacity: 0 }}
                    >
                      {ch}
                    </span>
                  );
                })}
              </span>
            </p>
          ))}
        </div>

        <div className="pointer-events-auto mt-0.5 flex items-center justify-center">
          <HandDrawnHeart
            visible={showHeart}
            activated={heartActivated}
            reducedMotion={reducedMotion}
            onReady={() => onHeartReady?.()}
            onActivate={handleHeartActivate}
          />
        </div>
      </div>
    </>
  );
}

function windowRange(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return clamp01((t - start) / (end - start));
}
