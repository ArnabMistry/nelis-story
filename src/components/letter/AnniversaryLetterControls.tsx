"use client";

import type { RefObject } from "react";
import { useSingleTapActivation } from "@/lib/interaction/useSingleTapActivation";
import styles from "./AnniversaryLetterControls.module.css";

interface AnniversaryLetterControlsProps {
  visible: boolean;
  allRevealed: boolean;
  reducedMotion: boolean;
  isMaxHeads: boolean;
  speedUpBtnRef: RefObject<HTMLButtonElement | null>;
  onSpeedUp: () => void;
  onRevealLetter: () => void;
  onReplay: () => void;
}

/**
 * Isolated floating control bar scoped exclusively to the final Anniversary Letter scene.
 * Preserves quiet editorial aesthetics without overlapping letter typography or earlier scenes.
 */
export function AnniversaryLetterControls({
  visible,
  allRevealed,
  reducedMotion,
  isMaxHeads,
  speedUpBtnRef,
  onSpeedUp,
  onRevealLetter,
  onReplay,
}: AnniversaryLetterControlsProps) {
  const speedUpTapHandlers = useSingleTapActivation(onSpeedUp, {
    disabled: allRevealed || isMaxHeads,
  });
  const revealTapHandlers = useSingleTapActivation(onRevealLetter, {
    disabled: allRevealed || reducedMotion,
  });
  const replayTapHandlers = useSingleTapActivation(onReplay);

  if (!visible) {
    return null;
  }

  const showSpeedUp = !allRevealed && !reducedMotion;
  const showRevealLetter = !allRevealed && !reducedMotion;

  return (
    <nav
      aria-label="Letter controls"
      data-letter-controls="true"
      className={styles.bar}
    >
      <div className={styles.inner}>
        {showSpeedUp && (
          <button
            ref={speedUpBtnRef}
            type="button"
            data-letter-control="speed-up"
            onPointerDown={speedUpTapHandlers.onPointerDown}
            onPointerUp={speedUpTapHandlers.onPointerUp}
            onPointerCancel={speedUpTapHandlers.onPointerCancel}
            onClick={speedUpTapHandlers.onClick}
            aria-disabled={isMaxHeads}
            tabIndex={isMaxHeads ? -1 : 0}
            className={`${styles.controlBtn} ${
              isMaxHeads ? styles.controlBtnDisabled : ""
            }`}
            aria-label={
              isMaxHeads
                ? "Maximum handwriting streams active"
                : "Add eight more handwriting light streams"
            }
          >
            Speed Up
          </button>
        )}

        {showSpeedUp && showRevealLetter && (
          <span aria-hidden="true" className={styles.separator}>
            ·
          </span>
        )}

        {showRevealLetter && (
          <button
            type="button"
            data-letter-control="reveal-letter"
            onPointerDown={revealTapHandlers.onPointerDown}
            onPointerUp={revealTapHandlers.onPointerUp}
            onPointerCancel={revealTapHandlers.onPointerCancel}
            onClick={revealTapHandlers.onClick}
            className={styles.controlBtn}
            aria-label="Reveal full letter immediately"
          >
            Reveal Letter
          </button>
        )}

        {(showSpeedUp || showRevealLetter) && (
          <span aria-hidden="true" className={styles.separator}>
            ·
          </span>
        )}

        <button
          type="button"
          data-letter-control="replay"
          onPointerDown={replayTapHandlers.onPointerDown}
          onPointerUp={replayTapHandlers.onPointerUp}
          onPointerCancel={replayTapHandlers.onPointerCancel}
          onClick={replayTapHandlers.onClick}
          className={styles.controlBtn}
          aria-label="Replay anniversary letter"
        >
          Replay
        </button>
      </div>
    </nav>
  );
}
