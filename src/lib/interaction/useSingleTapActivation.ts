"use client";

import { useCallback, useEffect, useRef } from "react";

export interface TapActivationMeta {
  eventType: string;
  pointerType: string;
  isTrusted: boolean;
}

interface SingleTapOptions {
  disabled?: boolean;
  stopPropagation?: boolean;
}

const MAX_TAP_MOVEMENT_PX = 18;
const SYNTHETIC_CLICK_SUPPRESS_MS = 480;

/**
 * Provides reliable single-tap activation across iOS Safari, Chrome mobile, and desktop:
 * - Touch/pen pointers activate cleanly on `pointerup` without waiting for delayed/swallowed
 *   iOS `click` synthesis, suppressing the trailing browser `click` via a one-shot guard.
 * - Mouse and keyboard activation preserve standard `onClick` behaviour.
 * - Never creates synthetic events or blocks global touch scrolling.
 */
export function useSingleTapActivation(
  onActivate: (meta: TapActivationMeta) => void,
  options: SingleTapOptions = {}
) {
  const { disabled = false, stopPropagation = false } = options;
  const onActivateRef = useRef(onActivate);
  const activeTouchRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);

  useEffect(() => {
    onActivateRef.current = onActivate;
  }, [onActivate]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (stopPropagation) event.stopPropagation();
      if (disabled) return;
      if (event.pointerType === "touch" || event.pointerType === "pen") {
        activeTouchRef.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        };
      }
    },
    [disabled, stopPropagation]
  );

  const onPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (stopPropagation) event.stopPropagation();
      if (activeTouchRef.current?.pointerId === event.pointerId) {
        activeTouchRef.current = null;
      }
    },
    [stopPropagation]
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (stopPropagation) event.stopPropagation();
      if (disabled) {
        activeTouchRef.current = null;
        return;
      }

      if (event.pointerType !== "touch" && event.pointerType !== "pen") {
        return;
      }

      const start = activeTouchRef.current;
      activeTouchRef.current = null;
      if (!start || start.pointerId !== event.pointerId) {
        return;
      }

      const dist = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (dist > MAX_TAP_MOVEMENT_PX) {
        return;
      }

      // Suppress the browser's delayed trailing synthetic click for this tap
      suppressClickUntilRef.current =
        performance.now() + SYNTHETIC_CLICK_SUPPRESS_MS;

      onActivateRef.current({
        eventType: event.type,
        pointerType: event.pointerType,
        isTrusted: event.isTrusted,
      });
    },
    [disabled, stopPropagation]
  );

  const onClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (stopPropagation) event.stopPropagation();
      if (disabled) return;

      if (performance.now() <= suppressClickUntilRef.current) {
        suppressClickUntilRef.current = 0;
        return;
      }

      const isKeyboard = event.detail === 0;
      onActivateRef.current({
        eventType: event.type,
        pointerType: isKeyboard ? "keyboard" : "mouse",
        isTrusted: event.isTrusted,
      });
    },
    [disabled, stopPropagation]
  );

  return {
    onPointerDown,
    onPointerCancel,
    onPointerUp,
    onClick,
  };
}
