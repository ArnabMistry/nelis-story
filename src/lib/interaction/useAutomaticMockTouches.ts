"use client";

import { useEffect, useRef } from "react";

export const FIRST_MOCK_TOUCH_DELAY_MS = 300;
export const SECOND_MOCK_TOUCH_GAP_MS = 250;
export const MOCK_TOUCH_POINTER_IDS = {
  first: 1001,
  second: 1002,
} as const;

export interface MockTouchEventRecord {
  step: "1/2" | "2/2";
  eventType: "pointerdown" | "pointerup";
  pointerId: number;
  x: number;
  y: number;
  targetDescription: string;
  isTrusted: boolean;
}

interface AutomaticMockTouchesOptions {
  /** Only starts after component mount and audio engine initialization. */
  ready: boolean;
  /** Optional hook to record each dispatched mock-touch step for dev diagnostics. */
  onDispatch?: (record: MockTouchEventRecord) => void;
}

let executedOnCurrentPageLoad = false;

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [data-sound-toggle], [data-interactive]';

export function resetAutomaticMockTouchesForTest(): void {
  executedOnCurrentPageLoad = false;
}

/**
 * Ensures simulated touch events never dispatch onto interactive controls (Skip, Replay,
 * Heart, Speed Up, Reveal Letter, Sound Toggle, or awakening surface), falling back to a
 * safe non-interactive container while preserving exact viewport-centre coordinates.
 */
export function findSafeNonInteractiveTarget(
  rawTarget: Element | null,
  doc: Document
): EventTarget {
  if (!rawTarget) {
    return doc.body ?? doc.documentElement;
  }

  const interactiveAncestor = rawTarget.closest(INTERACTIVE_SELECTOR);
  if (!interactiveAncestor) {
    return rawTarget;
  }

  const safeContainer = interactiveAncestor.closest("main, section, article");
  if (safeContainer && !safeContainer.matches(INTERACTIVE_SELECTOR)) {
    return safeContainer;
  }

  return doc.body ?? doc.documentElement;
}

function describeElementTarget(target: EventTarget): string {
  if (typeof Element !== "undefined" && target instanceof Element) {
    const tag = target.tagName.toLowerCase();
    const label = target.getAttribute("aria-label");
    return label ? `${tag}[aria-label="${label}"]` : tag;
  }
  return "document";
}

function dispatchTouchPair(
  step: "1/2" | "2/2",
  pointerId: number,
  onDispatch?: (record: MockTouchEventRecord) => void,
  onReleaseScheduled?: (timerId: number) => void
): void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof PointerEvent !== "function"
  ) {
    return;
  }

  const x = Math.round(window.innerWidth / 2);
  const y = Math.round(window.innerHeight / 2);
  const rawEl = document.elementFromPoint(x, y);
  const safeTarget = findSafeNonInteractiveTarget(rawEl, document);
  const targetDescription = describeElementTarget(safeTarget);

  const downEvent = new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    buttons: 1,
    pressure: 0.5,
    clientX: x,
    clientY: y,
  });

  onDispatch?.({
    step,
    eventType: "pointerdown",
    pointerId,
    x,
    y,
    targetDescription,
    isTrusted: downEvent.isTrusted,
  });
  safeTarget.dispatchEvent(downEvent);

  const releaseTimer = window.setTimeout(() => {
    const upEvent = new PointerEvent("pointerup", {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      buttons: 0,
      pressure: 0,
      clientX: x,
      clientY: y,
    });

    onDispatch?.({
      step,
      eventType: "pointerup",
      pointerId,
      x,
      y,
      targetDescription,
      isTrusted: upEvent.isTrusted,
    });
    safeTarget.dispatchEvent(upEvent);
  }, 18);

  onReleaseScheduled?.(releaseTimer);
}

/**
 * Automatically executes one diagnostic double mock-touch at the viewport centre on
 * each fresh page load (~300ms after mount, spaced ~250ms apart), safely surviving
 * React Strict Mode double-mounts and never interfering with Replay or interactive controls.
 */
export function useAutomaticMockTouches({
  ready,
  onDispatch,
}: AutomaticMockTouchesOptions): void {
  const onDispatchRef = useRef(onDispatch);

  useEffect(() => {
    onDispatchRef.current = onDispatch;
  }, [onDispatch]);

  useEffect(() => {
    if (!ready || executedOnCurrentPageLoad || typeof window === "undefined") {
      return;
    }

    let unloading = false;
    let firstTimer = 0;
    let secondTimer = 0;
    const releaseTimers: number[] = [];

    const markUnloading = () => {
      unloading = true;
      window.clearTimeout(firstTimer);
      window.clearTimeout(secondTimer);
      releaseTimers.forEach((id) => window.clearTimeout(id));
    };

    window.addEventListener("pagehide", markUnloading);
    window.addEventListener("beforeunload", markUnloading);

    firstTimer = window.setTimeout(() => {
      if (unloading || executedOnCurrentPageLoad) return;
      executedOnCurrentPageLoad = true;

      dispatchTouchPair(
        "1/2",
        MOCK_TOUCH_POINTER_IDS.first,
        (rec) => onDispatchRef.current?.(rec),
        (id) => releaseTimers.push(id)
      );

      secondTimer = window.setTimeout(() => {
        if (unloading) return;
        dispatchTouchPair(
          "2/2",
          MOCK_TOUCH_POINTER_IDS.second,
          (rec) => onDispatchRef.current?.(rec),
          (id) => releaseTimers.push(id)
        );
      }, SECOND_MOCK_TOUCH_GAP_MS);
    }, FIRST_MOCK_TOUCH_DELAY_MS);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearTimeout(secondTimer);
      releaseTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("pagehide", markUnloading);
      window.removeEventListener("beforeunload", markUnloading);
    };
  }, [ready]);
}
