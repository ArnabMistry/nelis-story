import { MOCK_TOUCH_POINTER_IDS } from "../interaction/useAutomaticMockTouches";

export interface PreludePointerLike {
  isTrusted: boolean;
  isPrimary?: boolean;
  pointerType?: string;
  button?: number;
  pointerId?: number;
}

/**
 * Validates that a pointer event represents a genuine primary user interaction
 * and strictly rejects untrusted synthetic events, automatic mock touches, and
 * non-primary mouse buttons.
 */
export function isValidPreludePointerActivation(
  event: PreludePointerLike
): boolean {
  if (!event.isTrusted) return false;
  if (
    event.pointerId === MOCK_TOUCH_POINTER_IDS.first ||
    event.pointerId === MOCK_TOUCH_POINTER_IDS.second
  ) {
    return false;
  }
  if (event.isPrimary === false) return false;
  if (
    (event.pointerType === "mouse" || event.pointerType === "") &&
    typeof event.button === "number" &&
    event.button !== 0
  ) {
    return false;
  }
  return true;
}

export function isValidPreludeKeyboardActivation(event: {
  isTrusted: boolean;
  key: string;
}): boolean {
  if (!event.isTrusted) return false;
  return event.key === "Enter" || event.key === " ";
}
