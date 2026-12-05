"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const STORAGE_PREFIX = "bbc_ui_v1:";

// Cache parsed JSON snapshots per key so useSyncExternalStore gets referentially stable values
const memoryCache = new Map<string, string | null>();
const listenersMap = new Map<string, Set<() => void>>();

function subscribeKey(key: string, callback: () => void): () => void {
  let set = listenersMap.get(key);
  if (!set) {
    set = new Set();
    listenersMap.set(key, set);
  }
  set.add(callback);

  const onStorage = (e: StorageEvent) => {
    if (e.key === `${STORAGE_PREFIX}${key}`) {
      memoryCache.set(key, e.newValue);
      callback();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }

  return () => {
    set?.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function readRawFromStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null;
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    memoryCache.set(key, raw);
    return raw;
  } catch {
    return null;
  }
}

function writeRawToStorage(key: string, raw: string | null) {
  memoryCache.set(key, raw);
  if (typeof window !== "undefined") {
    try {
      if (raw === null) {
        window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      } else {
        window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, raw);
      }
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }
  const set = listenersMap.get(key);
  if (set) {
    for (const cb of set) cb();
  }
}

/**
 * Persists a UI selection (dropdown, filter, tab) in localStorage without SSR
 * hydration mismatches or React Compiler set-state-in-effect warnings.
 *
 * When `explicitOverride` is provided (e.g., from URL searchParams on deep-link),
 * it applies until the user changes the control, and seeds localStorage so reloads keep it.
 */
export function usePersistedState<T = string>(
  key: string,
  defaultValue: T,
  explicitOverride?: T
): [T, (next: T) => void] {
  const [userEditedAfterOverride, setUserEditedAfterOverride] = useState(false);

  const rawStored = useSyncExternalStore(
    useCallback((cb) => subscribeKey(key, cb), [key]),
    useCallback(() => readRawFromStorage(key), [key]),
    () => null
  );

  useEffect(() => {
    if (explicitOverride !== undefined && !userEditedAfterOverride) {
      writeRawToStorage(key, String(explicitOverride));
    }
  }, [key, explicitOverride, userEditedAfterOverride]);

  const setValue = useCallback(
    (next: T) => {
      setUserEditedAfterOverride(true);
      writeRawToStorage(key, String(next));
    },
    [key]
  );

  if (explicitOverride !== undefined && !userEditedAfterOverride) {
    return [explicitOverride, setValue];
  }

  const value = rawStored !== null ? (rawStored as unknown as T) : defaultValue;
  return [value, setValue];
}
