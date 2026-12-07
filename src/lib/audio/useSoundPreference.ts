"use client";

import { useSyncExternalStore } from "react";

export const SOUND_PREFERENCE_STORAGE_KEY = "nelis-story:sound-enabled";

const listeners = new Set<() => void>();

export function readStoredSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(SOUND_PREFERENCE_STORAGE_KEY);
    // Sound is ON by default unless the visitor explicitly muted it
    return stored !== "false";
  } catch {
    return true;
  }
}

export function writeStoredSoundEnabled(enabled: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        SOUND_PREFERENCE_STORAGE_KEY,
        enabled ? "true" : "false"
      );
    } catch {
      // Ignore storage quota or private-mode access errors
    }
  }
  listeners.forEach((listener) => listener());
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === SOUND_PREFERENCE_STORAGE_KEY) {
      onStoreChange();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    listeners.delete(onStoreChange);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

function getServerSnapshot(): boolean {
  return true;
}

/**
 * Shared global sound preference across all scenes and visits.
 * Defaults to ON (`true`) when no saved preference exists, preserving explicit mute (`false`).
 */
export function useSoundPreference(): boolean {
  return useSyncExternalStore(
    subscribe,
    readStoredSoundEnabled,
    getServerSnapshot
  );
}
