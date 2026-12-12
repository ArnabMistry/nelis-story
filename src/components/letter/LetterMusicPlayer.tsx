"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useSingleTapActivation } from "@/lib/interaction/useSingleTapActivation";

/**
 * Real 56-bar normalized amplitude envelope precomputed offline from
 * `public/audio/music/we-fell-in-love-in-october.mp3` (175.241s, 48kHz stereo)
 * so the browser renders an accurate waveform with `preload="metadata"` and
 * never has to decode the entire MP3 just to paint the player.
 */
export const LETTER_MUSIC_TRACK = {
  src: "/audio/music/we-fell-in-love-in-october.mp3",
  title: "we fell in love in october",
  artist: "girl in red",
  fallbackDurationSec: 175.241,
  peaks: [
    0.238, 0.355, 0.545, 0.701, 0.625, 0.765, 0.801, 0.608, 0.72, 0.737, 0.903,
    0.692, 0.611, 0.891, 0.82, 1, 0.869, 0.831, 0.969, 0.839, 0.821, 0.792,
    0.744, 0.707, 0.687, 0.691, 0.575, 0.825, 0.814, 0.972, 0.74, 0.711, 0.834,
    0.728, 0.92, 0.704, 0.499, 0.43, 0.423, 0.476, 0.452, 0.398, 0.246, 0.307,
    0.237, 0.327, 0.902, 0.831, 0.882, 0.879, 0.796, 0.878, 0.942, 0.899,
    0.806, 0.615,
  ] as readonly number[],
} as const;

export function formatMusicTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export interface LetterMusicController {
  isPlaying: boolean;
  isBuffering: boolean;
  hasError: boolean;
  currentTime: number;
  duration: number;
  togglePlay: () => void;
  seekToRatio: (ratio: number) => void;
  seekBySeconds: (deltaSeconds: number) => void;
}

interface MusicPlaybackSnapshot {
  isPlaying: boolean;
  isBuffering: boolean;
  hasError: boolean;
  currentTime: number;
  duration: number;
}

const IDLE_SNAPSHOT: MusicPlaybackSnapshot = {
  isPlaying: false,
  isBuffering: false,
  hasError: false,
  currentTime: 0,
  duration: LETTER_MUSIC_TRACK.fallbackDurationSec,
};

/**
 * Owns a single native HTMLAudioElement scoped strictly to the active Anniversary Letter session.
 * Persists across letter-only Replay re-mounts, never auto-plays, uses `preload="metadata"`,
 * and releases all resources when exiting the letter scene.
 */
export function useLetterMusicController({
  active,
  src = LETTER_MUSIC_TRACK.src,
  fallbackDurationSec = LETTER_MUSIC_TRACK.fallbackDurationSec,
}: {
  active: boolean;
  src?: string;
  fallbackDurationSec?: number;
}): LetterMusicController {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [snapshot, setSnapshot] = useState<MusicPlaybackSnapshot>({
    ...IDLE_SNAPSHOT,
    duration: fallbackDurationSec,
  });

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      return;
    }

    const audio = new Audio();
    audio.preload = "metadata";
    audio.src = src;
    audioRef.current = audio;

    let rafId = 0;

    const readDuration = () =>
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : fallbackDurationSec;

    const syncSnapshot = () => {
      setSnapshot((prev) => ({
        isPlaying: !audio.paused && !audio.ended,
        isBuffering: prev.isBuffering && audio.readyState < 3 && !audio.paused,
        hasError: prev.hasError,
        currentTime: audio.currentTime,
        duration: readDuration(),
      }));
    };

    const tick = () => {
      rafId = 0;
      if (audio.paused || audio.ended) return;
      setSnapshot((prev) => {
        const nextTime = audio.currentTime;
        const nextDur = readDuration();
        if (
          Math.abs(prev.currentTime - nextTime) < 0.04 &&
          prev.duration === nextDur
        ) {
          return prev;
        }
        return {
          ...prev,
          isPlaying: true,
          currentTime: nextTime,
          duration: nextDur,
        };
      });
      rafId = window.requestAnimationFrame(tick);
    };

    const startRaf = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stopRaf = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleLoadedMetadata = () => {
      setSnapshot((prev) => ({
        ...prev,
        duration: readDuration(),
        hasError: false,
      }));
    };

    const handleWaiting = () => {
      setSnapshot((prev) =>
        prev.isPlaying ? { ...prev, isBuffering: true } : prev
      );
    };

    const handleCanPlay = () => {
      setSnapshot((prev) => ({ ...prev, isBuffering: false, hasError: false }));
    };

    const handlePlay = () => {
      setSnapshot((prev) => ({
        ...prev,
        isPlaying: true,
        hasError: false,
        duration: readDuration(),
      }));
      startRaf();
    };

    const handlePause = () => {
      stopRaf();
      setSnapshot((prev) => ({
        ...prev,
        isPlaying: false,
        isBuffering: false,
        currentTime: audio.currentTime,
      }));
    };

    const handleEnded = () => {
      stopRaf();
      audio.currentTime = 0;
      setSnapshot((prev) => ({
        ...prev,
        isPlaying: false,
        isBuffering: false,
        currentTime: 0,
      }));
    };

    const handleError = () => {
      stopRaf();
      setSnapshot((prev) => ({
        ...prev,
        isPlaying: false,
        isBuffering: false,
        hasError: true,
      }));
    };

    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("durationchange", handleLoadedMetadata);
    audio.addEventListener("timeupdate", syncSnapshot);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("playing", handleCanPlay);
    audio.addEventListener("canplay", handleCanPlay);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      stopRaf();
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("durationchange", handleLoadedMetadata);
      audio.removeEventListener("timeupdate", syncSnapshot);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("playing", handleCanPlay);
      audio.removeEventListener("canplay", handleCanPlay);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      setSnapshot({ ...IDLE_SNAPSHOT, duration: fallbackDurationSec });
    };
  }, [active, src, fallbackDurationSec]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !active) return;

    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }

    setSnapshot((prev) => ({
      ...prev,
      isBuffering: audio.readyState < 3,
      hasError: false,
    }));

    const playResult = audio.play();
    if (playResult && typeof playResult.catch === "function") {
      playResult.catch(() => {
        setSnapshot((prev) => ({
          ...prev,
          isPlaying: false,
          isBuffering: false,
          hasError: Boolean(audio.error),
        }));
      });
    }
  }, [active]);

  const seekToRatio = useCallback(
    (rawRatio: number) => {
      const audio = audioRef.current;
      if (!audio || !active) return;
      const ratio = Math.max(0, Math.min(1, rawRatio));
      const effectiveDuration =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : fallbackDurationSec;
      const targetTime = ratio * effectiveDuration;
      try {
        audio.currentTime = targetTime;
      } catch {
        return;
      }
      setSnapshot((prev) => ({
        ...prev,
        currentTime: targetTime,
        duration: effectiveDuration,
      }));
    },
    [active, fallbackDurationSec]
  );

  const seekBySeconds = useCallback(
    (deltaSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || !active) return;
      const effectiveDuration =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : fallbackDurationSec;
      const targetTime = Math.max(
        0,
        Math.min(effectiveDuration, audio.currentTime + deltaSeconds)
      );
      try {
        audio.currentTime = targetTime;
      } catch {
        return;
      }
      setSnapshot((prev) => ({
        ...prev,
        currentTime: targetTime,
        duration: effectiveDuration,
      }));
    },
    [active, fallbackDurationSec]
  );

  return useMemo(
    () => ({
      isPlaying: active ? snapshot.isPlaying : false,
      isBuffering: active ? snapshot.isBuffering : false,
      hasError: active ? snapshot.hasError : false,
      currentTime: active ? snapshot.currentTime : 0,
      duration: active ? snapshot.duration : fallbackDurationSec,
      togglePlay,
      seekToRatio,
      seekBySeconds,
    }),
    [active, snapshot, fallbackDurationSec, togglePlay, seekToRatio, seekBySeconds]
  );
}

interface LetterMusicPlayerProps {
  controller?: LetterMusicController;
  visible: boolean;
  reducedMotion: boolean;
}

const SVG_WIDTH = 224;
const SVG_HEIGHT = 22;
const BAR_STEP = SVG_WIDTH / LETTER_MUSIC_TRACK.peaks.length; // 4px per slot
const BAR_WIDTH = 2;

/**
 * Compact editorial music prelude placed in document flow between the letter salutation
 * ("My nelicat,") and the opening paragraph. Uses precomputed peaks and native HTMLAudioElement.
 */
export function LetterMusicPlayer({
  controller,
  visible,
  reducedMotion,
}: LetterMusicPlayerProps) {
  const internalController = useLetterMusicController({ active: !controller });
  const player = controller ?? internalController;

  const clipId = useId();
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const draggingPointerIdRef = useRef<number | null>(null);

  const tapHandlers = useSingleTapActivation(player.togglePlay, {
    disabled: !visible,
  });

  const progress =
    player.duration > 0
      ? Math.max(0, Math.min(1, player.currentTime / player.duration))
      : 0;

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const el = waveformRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      player.seekToRatio(ratio);
    },
    [player]
  );

  const handleWaveformPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!visible || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.stopPropagation();
      draggingPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore on synthetic pointer events
      }
      seekFromClientX(e.clientX);
    },
    [visible, seekFromClientX]
  );

  const handleWaveformPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (draggingPointerIdRef.current !== e.pointerId) return;
      seekFromClientX(e.clientX);
    },
    [seekFromClientX]
  );

  const handleWaveformPointerRelease = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (draggingPointerIdRef.current !== e.pointerId) return;
      draggingPointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore on synthetic pointer events
      }
    },
    []
  );

  const handleWaveformKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!visible) return;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        player.seekBySeconds(5);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        player.seekBySeconds(-5);
      } else if (e.key === "Home") {
        e.preventDefault();
        player.seekToRatio(0);
      } else if (e.key === "End") {
        e.preventDefault();
        player.seekToRatio(1);
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        player.togglePlay();
      }
    },
    [visible, player]
  );

  const progressX = progress * SVG_WIDTH;
  const elapsedLabel = formatMusicTime(player.currentTime);
  const totalLabel = formatMusicTime(player.duration);

  return (
    <aside
      aria-label="Musical prelude for the letter"
      data-letter-music-player="true"
      aria-hidden={!visible || undefined}
      className={`mt-4 mb-0 sm:mt-5 ${visible ? "pointer-events-auto" : "pointer-events-none"}`}
      style={{
        opacity: visible ? 1 : 0,
        transition: reducedMotion
          ? "opacity 350ms ease"
          : "opacity 700ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      <div className="flex items-center gap-3 rounded-xl border border-[#E8D3B4]/[0.12] bg-[#0B0A10]/65 px-3 py-2.5 backdrop-blur-[2px] sm:gap-3.5 sm:px-4 sm:py-3">
        {/* Compact circular play / pause button */}
        <button
          type="button"
          data-music-toggle="true"
          data-playing={player.isPlaying ? "true" : "false"}
          tabIndex={visible ? 0 : -1}
          onPointerDown={tapHandlers.onPointerDown}
          onPointerUp={tapHandlers.onPointerUp}
          onPointerCancel={tapHandlers.onPointerCancel}
          onClick={tapHandlers.onClick}
          aria-pressed={player.isPlaying}
          aria-label={
            player.isPlaying
              ? `Pause ${LETTER_MUSIC_TRACK.title} by ${LETTER_MUSIC_TRACK.artist}`
              : `Play ${LETTER_MUSIC_TRACK.title} by ${LETTER_MUSIC_TRACK.artist}`
          }
          className={`group relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors duration-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D88A9B]/70 touch-manipulation ${
            player.isPlaying
              ? "border-[#B21F3B]/65 bg-[#B21F3B]/15 text-[#F5EDE4]"
              : "border-[#E8D3B4]/22 bg-[#F5EDE4]/[0.03] text-[#F5EDE4] hover:border-[#E8D3B4]/45 hover:bg-[#F5EDE4]/[0.07]"
          }`}
        >
          {player.isPlaying ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5 fill-current"
            >
              <rect x="4" y="3.2" width="2.2" height="9.6" rx="0.8" />
              <rect x="9.8" y="3.2" width="2.2" height="9.6" rx="0.8" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="ml-0.5 h-3.5 w-3.5 fill-current"
            >
              <path d="M4.2 3.1a.6.6 0 0 1 .9-.52l7.9 4.9a.6.6 0 0 1 0 1.04l-7.9 4.9a.6.6 0 0 1-.9-.52V3.1z" />
            </svg>
          )}
        </button>

        {/* Track info + compact seekable waveform */}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2.5">
            <div className="min-w-0">
              <p
                className="m-0 truncate text-[15px] italic leading-tight tracking-[0.015em] text-[#F5EDE4] sm:text-[16px]"
                style={{ fontFamily: "var(--font-story-serif), Georgia, serif" }}
              >
                {LETTER_MUSIC_TRACK.title}
              </p>
              <p
                className="m-0 mt-0.5 truncate text-[10px] font-normal uppercase tracking-[0.14em] text-[#E8D3B4]/60"
                style={{ fontFamily: "var(--font-story-sans), sans-serif" }}
              >
                {LETTER_MUSIC_TRACK.artist}
                {player.hasError && (
                  <span className="ml-2 normal-case tracking-[0.04em] text-[#D88A9B]">
                    · unable to play
                  </span>
                )}
                {!player.hasError && player.isBuffering && (
                  <span className="ml-2 normal-case tracking-[0.04em] text-[#E8D3B4]/45">
                    · loading
                  </span>
                )}
              </p>
            </div>

            <span
              data-music-time="true"
              className="shrink-0 tabular-nums text-[10px] tracking-[0.1em] text-[#E8D3B4]/60"
              style={{ fontFamily: "var(--font-story-sans), sans-serif" }}
            >
              {elapsedLabel} / {totalLabel}
            </span>
          </div>

          {/* 56-bar static champagne waveform with muted crimson progress overlay */}
          <div
            ref={waveformRef}
            role="slider"
            data-music-waveform="true"
            tabIndex={visible ? 0 : -1}
            aria-label={`Seek ${LETTER_MUSIC_TRACK.title}`}
            aria-valuemin={0}
            aria-valuemax={Math.round(player.duration)}
            aria-valuenow={Math.round(player.currentTime)}
            aria-valuetext={`${elapsedLabel} of ${totalLabel}`}
            onPointerDown={handleWaveformPointerDown}
            onPointerMove={handleWaveformPointerMove}
            onPointerUp={handleWaveformPointerRelease}
            onPointerCancel={handleWaveformPointerRelease}
            onLostPointerCapture={handleWaveformPointerRelease}
            onKeyDown={handleWaveformKeyDown}
            className="mt-1.5 w-full cursor-pointer py-1 touch-none select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#D88A9B]/60 rounded-sm"
          >
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              preserveAspectRatio="none"
              className="block h-[22px] w-full overflow-visible"
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x="0" y="0" width={progressX} height={SVG_HEIGHT} />
                </clipPath>
              </defs>

              {/* Base unplayed champagne bars */}
              <g fill="rgba(232, 211, 180, 0.32)">
                {LETTER_MUSIC_TRACK.peaks.map((peak, index) => {
                  const barHeight = Math.max(3, Math.round(peak * 19));
                  const x = index * BAR_STEP + (BAR_STEP - BAR_WIDTH) * 0.5;
                  const y = (SVG_HEIGHT - barHeight) * 0.5;
                  return (
                    <rect
                      key={index}
                      x={x}
                      y={y}
                      width={BAR_WIDTH}
                      height={barHeight}
                      rx={1}
                    />
                  );
                })}
              </g>

              {/* Played muted crimson bars clipped accurately to currentTime */}
              <g fill="#B21F3B" clipPath={`url(#${clipId})`}>
                {LETTER_MUSIC_TRACK.peaks.map((peak, index) => {
                  const barHeight = Math.max(3, Math.round(peak * 19));
                  const x = index * BAR_STEP + (BAR_STEP - BAR_WIDTH) * 0.5;
                  const y = (SVG_HEIGHT - barHeight) * 0.5;
                  return (
                    <rect
                      key={index}
                      x={x}
                      y={y}
                      width={BAR_WIDTH}
                      height={barHeight}
                      rx={1}
                    />
                  );
                })}
              </g>

              {/* Subtle playhead marker when active */}
              {(player.isPlaying || player.currentTime > 0) && (
                <rect
                  x={Math.max(0, Math.min(SVG_WIDTH - 1.2, progressX - 0.6))}
                  y="1"
                  width="1.2"
                  height={SVG_HEIGHT - 2}
                  rx="0.6"
                  fill="#F5EDE4"
                  fillOpacity="0.65"
                />
              )}
            </svg>
          </div>
        </div>
      </div>
    </aside>
  );
}
