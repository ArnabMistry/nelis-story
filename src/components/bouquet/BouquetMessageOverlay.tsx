"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ANIMATION_TIMING } from "@/config/animation";
import { BOUQUET_MESSAGE } from "@/config/story";
import { segmentGraphemes } from "@/lib/animation/typewriter";
import {
  HeartSwarmReveal,
  type HeartSwarmDebugSnapshot,
} from "@/lib/bouquet/heartSwarmReveal";
import type { BouquetMessageLineConfig, ScreenOrigin } from "@/types/story";
import { HandDrawnHeart } from "./HandDrawnHeart";

type HeartSwarmWindow = Window & {
  __HEART_SWARM__?: HeartSwarmDebugSnapshot;
};

interface BouquetMessageOverlayProps {
  /** Begins the sequential 3-line light-writing reveal once the bouquet settles. */
  active: boolean;
  /** Dissolves the message and heart smoothly as the spark launches skyward. */
  dissolving: boolean;
  reducedMotion: boolean;
  onRevealStart?: () => void;
  onAllLinesWritten?: () => void;
  onHeartReady?: () => void;
  onHeartActivated?: (origin: ScreenOrigin) => void;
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

interface HeartFirefly {
  baseAngle: number;
  orbitRadiusX: number;
  orbitRadiusY: number;
  angularSpeed: number;
  wanderPhase: number;
  wanderFreq: number;
  wanderAmpX: number;
  wanderAmpY: number;
  twinklePhase: number;
  twinkleSpeed: number;
  baseAlpha: number;
  size: number;
  tone: "rose" | "champagne" | "crimson";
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

const LINE_VARIANT_CLASS: Record<BouquetMessageLineConfig["variant"], string> = {
  primary: "bouquet-line-primary text-[#F5EDE4]",
  body: "bouquet-line-body text-[#F5EDE4]/92",
  signature: "bouquet-line-signature text-[#F5EDE4]",
};

function createHeartFireflies(count: number): HeartFirefly[] {
  const fireflies: HeartFirefly[] = [];
  for (let i = 0; i < count; i++) {
    const toneRoll = Math.random();
    const tone: HeartFirefly["tone"] =
      toneRoll < 0.48 ? "rose" : toneRoll < 0.84 ? "champagne" : "crimson";

    fireflies.push({
      baseAngle: (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.65,
      orbitRadiusX: 16 + Math.random() * 28,
      orbitRadiusY: 13 + Math.random() * 21,
      angularSpeed:
        (Math.random() < 0.45 ? 1 : -1) * (0.08 + Math.random() * 0.22),
      wanderPhase: Math.random() * Math.PI * 2,
      wanderFreq: 0.45 + Math.random() * 0.65,
      wanderAmpX: 4 + Math.random() * 9,
      wanderAmpY: 3 + Math.random() * 8,
      twinklePhase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.9 + Math.random() * 1.4,
      baseAlpha: tone === "crimson" ? 0.34 : 0.28 + Math.random() * 0.22,
      size: 0.95 + Math.random() * 1.05,
      tone,
    });
  }
  return fireflies;
}

export function BouquetMessageOverlay({
  active,
  dissolving,
  reducedMotion,
  onRevealStart,
  onAllLinesWritten,
  onHeartReady,
  onHeartActivated,
}: BouquetMessageOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heartAnchorRef = useRef<HTMLDivElement | null>(null);
  const spanRefs = useRef<Array<Array<HTMLSpanElement | null>>>([[], [], []]);

  const [showHeart, setShowHeart] = useState(false);
  const [heartActivated, setHeartActivated] = useState(false);

  const onRevealStartRef = useRef(onRevealStart);
  const onAllLinesWrittenRef = useRef(onAllLinesWritten);
  const onHeartActivatedRef = useRef(onHeartActivated);

  useEffect(() => {
    onRevealStartRef.current = onRevealStart;
  }, [onRevealStart]);

  useEffect(() => {
    onAllLinesWrittenRef.current = onAllLinesWritten;
  }, [onAllLinesWritten]);

  useEffect(() => {
    onHeartActivatedRef.current = onHeartActivated;
  }, [onHeartActivated]);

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

  // Ambient firefly state shared cleanly with the single 2D overlay loop
  const ambientStateRef = useRef<{
    enabled: boolean;
    stopped: boolean;
    opacity: number;
  }>({
    enabled: false,
    stopped: false,
    opacity: 0,
  });

  const wakeupLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (showHeart && !heartActivated && !reducedMotion) {
      ambientStateRef.current.enabled = true;
      ambientStateRef.current.stopped = false;
      wakeupLoopRef.current?.();
    }
  }, [showHeart, heartActivated, reducedMotion]);

  // Single 2D overlay canvas loop driving light-writing rays, writing motes, and pre-activation ambient heart fireflies
  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      onRevealStartRef.current?.();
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

    type Coord = { x: number; y: number };
    const cachedLineCoords: Array<Coord[] | null> = [null, null, null];
    let cachedHeartCenter: Coord | null = null;

    const measureHeartCenter = (): Coord => {
      const el = heartAnchorRef.current;
      if (!el) {
        return { x: width * 0.5, y: height * 0.84 };
      }
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
    };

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
      cachedHeartCenter = null;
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
    const fireflies = createHeartFireflies(12);
    const heartSwarm = new HeartSwarmReveal();
    let finalSwarmSnapshotEmitted = false;

    let lineIndex = 0;
    let lineElapsed = 0;
    let lineCompleted = false;
    let postPauseElapsed = 0;
    let allWritten = false;
    let revealStartedTriggered = false;
    let heartTriggered = false;
    let totalTime = 0;
    let rafId = 0;
    let lastNow = performance.now();

    const featherWidth = 7;

    const spawnMote = (x: number, y: number, crimson: boolean, vxBias = 0) => {
      if (motes.length >= 26) return;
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
      if (document.hidden) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const dtMs = dt * 1000;
      totalTime += dt;

      ctx.clearRect(0, 0, width, height);

      // 1. Light-writing reveal for Lines 1..3
      if (!allWritten && lineIndex < parsedLines.length) {
        if (!revealStartedTriggered) {
          revealStartedTriggered = true;
          onRevealStartRef.current?.();
        }
        const current = parsedLines[lineIndex];
        const total = current.graphemes.length;

        if (reducedMotion) {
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
              onAllLinesWrittenRef.current?.();
              cachedHeartCenter = measureHeartCenter();
              heartSwarm.start(width, height, cachedHeartCenter, reducedMotion);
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

          const coords = cachedLineCoords[lineIndex] || [];
          if (coords.length > 0 && rawP < 1) {
            const floatIdx = clamp01(easedP) * Math.max(0, coords.length - 1);
            const idx0 = Math.floor(floatIdx);
            const idx1 = Math.min(coords.length - 1, idx0 + 1);
            const frac = floatIdx - idx0;
            const nibX =
              coords[idx0].x + (coords[idx1].x - coords[idx0].x) * frac;
            const nibY =
              coords[idx0].y + (coords[idx1].y - coords[idx0].y) * frac;

            const rayAlpha = Math.sin(rawP * Math.PI);
            const grad = ctx.createRadialGradient(
              nibX,
              nibY,
              0,
              nibX,
              nibY,
              20
            );
            grad.addColorStop(0, `rgba(245, 237, 228, ${0.42 * rayAlpha})`);
            grad.addColorStop(0.42, `rgba(216, 138, 155, ${0.22 * rayAlpha})`);
            grad.addColorStop(1, "rgba(216, 138, 155, 0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(nibX, nibY, 20, 0, Math.PI * 2);
            ctx.fill();

            const streak = ctx.createLinearGradient(
              nibX - 18,
              nibY,
              nibX + 10,
              nibY
            );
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
                  onAllLinesWrittenRef.current?.();
                  cachedHeartCenter = measureHeartCenter();
                  heartSwarm.start(
                    width,
                    height,
                    cachedHeartCenter,
                    reducedMotion
                  );
                }
              }
            }
          }
        }
      }

      // 1b. "The Little Messengers" — bouquet stamen particle swarm & champagne ribbon heart reveal
      if (heartSwarm.isActive()) {
        if (!cachedHeartCenter) {
          cachedHeartCenter = measureHeartCenter();
          heartSwarm.updateTargets(width, height, cachedHeartCenter);
        }
        const revealNativeHeartNow = heartSwarm.step(dt);
        if (revealNativeHeartNow) {
          setShowHeart(true);
        }
        heartSwarm.render(ctx);
        if (typeof window !== "undefined") {
          (window as HeartSwarmWindow).__HEART_SWARM__ =
            heartSwarm.getSnapshot();
        }
      } else if (heartSwarm.isCompleted() && !finalSwarmSnapshotEmitted) {
        finalSwarmSnapshotEmitted = true;
        if (typeof window !== "undefined") {
          (window as HeartSwarmWindow).__HEART_SWARM__ =
            heartSwarm.getSnapshot();
        }
      }

      // 2. Ambient firefly particles floating delicately around the hand-drawn heart
      const ambient = ambientStateRef.current;
      if (ambient.enabled && !reducedMotion) {
        if (ambient.stopped) {
          ambient.opacity = Math.max(0, ambient.opacity - dt * 5.2);
          if (ambient.opacity <= 0.005) {
            ambient.enabled = false;
            ambient.opacity = 0;
          }
        } else {
          ambient.opacity = Math.min(1, ambient.opacity + dt * 0.9);
        }

        if (ambient.opacity > 0.005) {
          if (!cachedHeartCenter) {
            cachedHeartCenter = measureHeartCenter();
          }

          for (let i = 0; i < fireflies.length; i++) {
            const f = fireflies[i];
            const angle = f.baseAngle + totalTime * f.angularSpeed;
            const wx =
              Math.sin(totalTime * f.wanderFreq + f.wanderPhase) * f.wanderAmpX;
            const wy =
              Math.cos(totalTime * (f.wanderFreq * 0.83) + f.wanderPhase * 1.4) *
              f.wanderAmpY;
            const px =
              cachedHeartCenter.x + Math.cos(angle) * f.orbitRadiusX + wx;
            const py =
              cachedHeartCenter.y + Math.sin(angle) * f.orbitRadiusY + wy;

            const pulse =
              0.38 + 0.62 * (0.5 + 0.5 * Math.sin(totalTime * f.twinkleSpeed + f.twinklePhase));
            const alpha = f.baseAlpha * pulse * ambient.opacity;
            if (alpha <= 0.01) continue;

            const haloRadius = f.size * 3.4;
            const g = ctx.createRadialGradient(px, py, 0, px, py, haloRadius);
            if (f.tone === "champagne") {
              g.addColorStop(0, `rgba(244, 220, 203, ${alpha * 0.95})`);
              g.addColorStop(0.42, `rgba(244, 220, 203, ${alpha * 0.35})`);
              g.addColorStop(1, "rgba(244, 220, 203, 0)");
            } else if (f.tone === "crimson") {
              g.addColorStop(0, `rgba(216, 138, 155, ${alpha * 0.72})`);
              g.addColorStop(0.45, `rgba(178, 31, 59, ${alpha * 0.62})`);
              g.addColorStop(1, "rgba(178, 31, 59, 0)");
            } else {
              g.addColorStop(0, `rgba(245, 237, 228, ${alpha * 0.75})`);
              g.addColorStop(0.42, `rgba(216, 138, 155, ${alpha * 0.5})`);
              g.addColorStop(1, "rgba(216, 138, 155, 0)");
            }

            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, haloRadius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Update & render drifting writing motes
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

        const g = ctx.createRadialGradient(
          m.x,
          m.y,
          0,
          m.x,
          m.y,
          m.size * 2.8
        );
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

      const shouldContinue =
        !allWritten ||
        heartSwarm.isActive() ||
        motes.length > 0 ||
        (ambient.enabled && !reducedMotion);

      if (shouldContinue) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const ensureLoop = () => {
      if (!rafId && !document.hidden) {
        lastNow = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!document.hidden) {
        ensureLoop();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    wakeupLoopRef.current = ensureLoop;
    ensureLoop();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      wakeupLoopRef.current = null;
      heartSwarm.reset();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [active, parsedLines, reducedMotion]);

  const handleHeartActivate = useCallback(
    (origin: ScreenOrigin) => {
      if (heartActivated) return;
      setHeartActivated(true);
      ambientStateRef.current.stopped = true;
      onHeartActivatedRef.current?.(origin);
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
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center justify-end px-6 pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+4.2svh))] lg:pb-[max(2.25rem,5svh)] text-center"
        style={{
          opacity: dissolving ? 0 : 1,
          transition: `opacity ${
            reducedMotion ? 450 : ANIMATION_TIMING.sparkLaunchMs
          }ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        <div className="w-full max-w-[30ch] sm:max-w-[36ch] lg:max-w-[42rem] space-y-2">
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

        <div
          ref={heartAnchorRef}
          className="pointer-events-auto mt-0.5 lg:mt-2 flex items-center justify-center"
        >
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
