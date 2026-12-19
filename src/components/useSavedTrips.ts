"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { VehicleFuelType } from "@/lib/domain";
import {
  addSavedEntry,
  createSavedCorridorEntry,
  createSavedTripEntry,
  parseSavedTripsJson,
  removeSavedEntry,
  SAVED_TRIPS_STORAGE_KEY,
  serializeSavedTrips,
  type SavedEntry,
} from "@/lib/saved-trips";
import type { PlaceSuggestion } from "@/modules/route-engine/types";

const EMPTY_SAVED_TRIPS: readonly SavedEntry[] = [];

type StoreListener = () => void;
const storeListeners = new Set<StoreListener>();

let cachedRaw: string | null = null;
let cachedSnapshot: readonly SavedEntry[] = EMPTY_SAVED_TRIPS;

function notifyStoreListeners(): void {
  for (const listener of storeListeners) {
    listener();
  }
}

function readRawStorage():
  { readonly ok: true; readonly raw: string | null } | { readonly ok: false } {
  if (typeof window === "undefined") {
    return { ok: true, raw: null };
  }

  try {
    return { ok: true, raw: window.localStorage.getItem(SAVED_TRIPS_STORAGE_KEY) };
  } catch {
    return { ok: false };
  }
}

function getClientSnapshot(): readonly SavedEntry[] {
  const result = readRawStorage();
  if (!result.ok || result.raw === null || result.raw.trim().length === 0) {
    return EMPTY_SAVED_TRIPS;
  }

  if (result.raw === cachedRaw) {
    return cachedSnapshot;
  }

  const parsed = parseSavedTripsJson(result.raw);
  cachedRaw = result.raw;
  cachedSnapshot = parsed.length === 0 ? EMPTY_SAVED_TRIPS : parsed;
  return cachedSnapshot;
}

function getServerSnapshot(): readonly SavedEntry[] {
  return EMPTY_SAVED_TRIPS;
}

function subscribeSavedTripsStore(onStoreChange: StoreListener): () => void {
  storeListeners.add(onStoreChange);

  if (typeof window === "undefined") {
    return () => {
      storeListeners.delete(onStoreChange);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SAVED_TRIPS_STORAGE_KEY) {
      onStoreChange();
    }
  };

  window.addEventListener("storage", handleStorage);
  return () => {
    storeListeners.delete(onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function writeStoredEntries(entries: readonly SavedEntry[]): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    const serialized = serializeSavedTrips(entries);
    window.localStorage.setItem(SAVED_TRIPS_STORAGE_KEY, serialized);
    // Verify storage is readable and actually persisted so blocked/no-op storage falls back cleanly.
    return window.localStorage.getItem(SAVED_TRIPS_STORAGE_KEY) === serialized;
  } catch {
    return false;
  }
}

export interface UseSavedTripsResult {
  readonly entries: readonly SavedEntry[];
  readonly isSaved: (id: string) => boolean;
  readonly saveTrip: (
    origin: PlaceSuggestion,
    destination: PlaceSuggestion,
    vehicleType: VehicleFuelType,
  ) => boolean;
  readonly saveCorridor: (roadId: string, vehicleType: VehicleFuelType) => boolean;
  readonly removeEntry: (id: string) => boolean;
}

export function useSavedTrips(): UseSavedTripsResult {
  const [fallbackEntries, setFallbackEntries] = useState<readonly SavedEntry[] | null>(null);
  const storedEntries = useSyncExternalStore(
    subscribeSavedTripsStore,
    getClientSnapshot,
    getServerSnapshot,
  );

  const entries = fallbackEntries ?? storedEntries;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const fallbackActiveRef = useRef(fallbackEntries !== null);
  fallbackActiveRef.current = fallbackEntries !== null;

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleStorage = (event: StorageEvent) => {
      if (
        (event.key === null || event.key === SAVED_TRIPS_STORAGE_KEY) &&
        fallbackActiveRef.current &&
        readRawStorage().ok
      ) {
        fallbackActiveRef.current = false;
        setFallbackEntries(null);
      }
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const savedIdSet = useMemo(() => new Set(entries.map((entry) => entry.id)), [entries]);

  const isSaved = useCallback((id: string) => savedIdSet.has(id), [savedIdSet]);

  const commitEntries = useCallback(
    (computeNext: (current: readonly SavedEntry[]) => readonly SavedEntry[]): boolean => {
      const current =
        fallbackActiveRef.current || !readRawStorage().ok
          ? entriesRef.current
          : getClientSnapshot();

      const next = computeNext(current);
      if (next === current) {
        return false;
      }

      entriesRef.current = next;
      if (writeStoredEntries(next)) {
        fallbackActiveRef.current = false;
        setFallbackEntries(null);
        notifyStoreListeners();
      } else {
        fallbackActiveRef.current = true;
        setFallbackEntries(next);
      }
      return true;
    },
    [],
  );

  const saveTrip = useCallback(
    (
      origin: PlaceSuggestion,
      destination: PlaceSuggestion,
      vehicleType: VehicleFuelType,
    ): boolean => {
      const entry = createSavedTripEntry(origin, destination, vehicleType);
      if (entry === null) {
        return false;
      }
      return commitEntries((current) => addSavedEntry(current, entry));
    },
    [commitEntries],
  );

  const saveCorridor = useCallback(
    (roadId: string, vehicleType: VehicleFuelType): boolean => {
      const entry = createSavedCorridorEntry(roadId, vehicleType);
      if (entry === null) {
        return false;
      }
      return commitEntries((current) => addSavedEntry(current, entry));
    },
    [commitEntries],
  );

  const removeEntry = useCallback(
    (id: string): boolean => {
      return commitEntries((current) => removeSavedEntry(current, id));
    },
    [commitEntries],
  );

  return {
    entries,
    isSaved,
    saveTrip,
    saveCorridor,
    removeEntry,
  };
}
