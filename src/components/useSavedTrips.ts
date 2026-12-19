"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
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
let memoryFallback: readonly SavedEntry[] | null = null;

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
  if (memoryFallback !== null) {
    return memoryFallback;
  }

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

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== SAVED_TRIPS_STORAGE_KEY) {
    return;
  }

  if (memoryFallback !== null && readRawStorage().ok) {
    memoryFallback = null;
  }

  notifyStoreListeners();
}

function subscribeSavedTripsStore(onStoreChange: StoreListener): () => void {
  const shouldAttachWindowListener = storeListeners.size === 0 && typeof window !== "undefined";
  storeListeners.add(onStoreChange);

  if (shouldAttachWindowListener) {
    window.addEventListener("storage", handleStorageEvent);
  }

  return () => {
    storeListeners.delete(onStoreChange);
    if (storeListeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent);
    }
  };
}

function writeStoredEntries(entries: readonly SavedEntry[]): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const serialized = serializeSavedTrips(entries);
    window.localStorage.setItem(SAVED_TRIPS_STORAGE_KEY, serialized);
    // Verify storage is readable and actually persisted so blocked/no-op storage falls back cleanly.
    return window.localStorage.getItem(SAVED_TRIPS_STORAGE_KEY) === serialized ? serialized : null;
  } catch {
    return null;
  }
}

function commitEntries(
  computeNext: (current: readonly SavedEntry[]) => readonly SavedEntry[],
): boolean {
  const current = getClientSnapshot();
  const next = computeNext(current);
  if (next === current) {
    return false;
  }

  const normalizedNext = next.length === 0 ? EMPTY_SAVED_TRIPS : next;
  const serialized = writeStoredEntries(normalizedNext);
  if (serialized !== null) {
    memoryFallback = null;
    cachedRaw = serialized;
    cachedSnapshot = normalizedNext;
  } else {
    memoryFallback = normalizedNext;
  }

  notifyStoreListeners();
  return true;
}

function saveTrip(
  origin: PlaceSuggestion,
  destination: PlaceSuggestion,
  vehicleType: VehicleFuelType,
): boolean {
  const entry = createSavedTripEntry(origin, destination, vehicleType);
  if (entry === null) {
    return false;
  }
  return commitEntries((current) => addSavedEntry(current, entry));
}

function saveCorridor(roadId: string, vehicleType: VehicleFuelType): boolean {
  const entry = createSavedCorridorEntry(roadId, vehicleType);
  if (entry === null) {
    return false;
  }
  return commitEntries((current) => addSavedEntry(current, entry));
}

function removeEntry(id: string): boolean {
  return commitEntries((current) => removeSavedEntry(current, id));
}

export function resetSavedTripsStore(): void {
  cachedRaw = null;
  cachedSnapshot = EMPTY_SAVED_TRIPS;
  memoryFallback = null;
  notifyStoreListeners();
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
  const entries = useSyncExternalStore(
    subscribeSavedTripsStore,
    getClientSnapshot,
    getServerSnapshot,
  );

  const savedIdSet = useMemo(() => new Set(entries.map((entry) => entry.id)), [entries]);

  const isSaved = useCallback((id: string) => savedIdSet.has(id), [savedIdSet]);

  return {
    entries,
    isSaved,
    saveTrip,
    saveCorridor,
    removeEntry,
  };
}
