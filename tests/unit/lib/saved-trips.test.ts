import { describe, expect, it } from "vitest";
import {
  addSavedEntry,
  createSavedCorridorEntry,
  createSavedTripEntry,
  getCorridorIdentityKey,
  getTripIdentityKey,
  isValidSavedTripEndpoints,
  parseSavedTripsJson,
  removeSavedEntry,
  SAVED_TRIPS_STORAGE_KEY,
  serializeSavedTrips,
} from "@/lib/saved-trips";
import type { PlaceSuggestion } from "@/modules/route-engine/types";

const MUNICH: PlaceSuggestion = {
  label: "München, Bayern",
  city: "München",
  state: "BY",
  point: { lat: 48.1351, lon: 11.582 },
};

const HAMBURG: PlaceSuggestion = {
  label: "Hamburg",
  city: "Hamburg",
  state: "HH",
  point: { lat: 53.5511, lon: 9.9937 },
};

describe("saved-trips schema, deterministic identity keys, and parsing (#72)", () => {
  it("exports the canonical versioned localStorage key", () => {
    expect(SAVED_TRIPS_STORAGE_KEY).toBe("autobahn-copilot.saved-trips");
  });

  it("computes deterministic identity keys from normalized coordinates/roadId and vehicleType", () => {
    const keyA = getTripIdentityKey(MUNICH, HAMBURG, "e10");
    const keyAWithMinorFloatDrift = getTripIdentityKey(
      { point: { lat: 48.13510002, lon: 11.58199999 } },
      { point: { lat: 53.55110004, lon: 9.99370001 } },
      "e10",
    );
    const keyDifferentVehicle = getTripIdentityKey(MUNICH, HAMBURG, "ev");
    const keyReversed = getTripIdentityKey(HAMBURG, MUNICH, "e10");

    expect(keyA).toBe(keyAWithMinorFloatDrift);
    expect(keyA).not.toBe(keyDifferentVehicle);
    expect(keyA).not.toBe(keyReversed);

    expect(getCorridorIdentityKey(" a 3 ", "diesel")).toBe(getCorridorIdentityKey("A3", "diesel"));
    expect(getCorridorIdentityKey("A3", "diesel")).not.toBe(getCorridorIdentityKey("A3", "ev"));
    expect(getCorridorIdentityKey("B27", "e10")).toBeUndefined();
  });

  it("parses valid trip and corridor records, sorts newest first, deduplicates by key, and silently discards malformed entries or corrupted JSON", () => {
    expect(parseSavedTripsJson("{corrupted-json")).toEqual([]);
    expect(parseSavedTripsJson("null")).toEqual([]);
    expect(parseSavedTripsJson('{"kind":"trip"}')).toEqual([]);

    const raw = JSON.stringify([
      {
        kind: "trip",
        origin: MUNICH,
        destination: HAMBURG,
        vehicleType: "e10",
        savedAtIso: "2026-11-10T08:00:00Z",
      },
      // Malformed record: invalid vehicleType
      {
        kind: "corridor",
        roadId: "A7",
        vehicleType: "hydrogen",
        savedAtIso: "2026-11-12T08:00:00Z",
      },
      // Malformed record: invalid roadId
      {
        kind: "corridor",
        roadId: "B10",
        vehicleType: "diesel",
        savedAtIso: "2026-11-12T09:00:00Z",
      },
      // Malformed record: identical origin and destination coordinates
      {
        kind: "trip",
        origin: MUNICH,
        destination: MUNICH,
        vehicleType: "e10",
        savedAtIso: "2026-11-12T10:00:00Z",
      },
      // Valid corridor with unnormalized roadId (newest)
      {
        kind: "corridor",
        roadId: " a 3 ",
        vehicleType: "ev",
        savedAtIso: "2026-11-15T12:00:00+01:00",
      },
      // Duplicate of first trip with newer timestamp -> should win deduplication
      {
        kind: "trip",
        origin: { label: "München", point: { lat: 48.1351, lon: 11.582 } },
        destination: HAMBURG,
        vehicleType: "e10",
        savedAtIso: "2026-11-14T10:00:00Z",
      },
      // Garbage primitive
      42,
      null,
    ]);

    const parsed = parseSavedTripsJson(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      kind: "corridor",
      roadId: "A3",
      vehicleType: "ev",
      id: getCorridorIdentityKey("A3", "ev"),
    });
    expect(parsed[1]).toMatchObject({
      kind: "trip",
      origin: { label: "München", point: MUNICH.point },
      destination: HAMBURG,
      vehicleType: "e10",
      savedAtIso: "2026-11-14T10:00:00Z",
      id: getTripIdentityKey(MUNICH, HAMBURG, "e10"),
    });
  });

  it("adds newest first without duplicating existing keys, removes by id, and round-trips through JSON serialization", () => {
    const trip = createSavedTripEntry(MUNICH, HAMBURG, "e10", "2026-11-14T10:00:00Z");
    const corridor = createSavedCorridorEntry("a3", "ev", "2026-11-15T10:00:00Z");
    expect(trip).not.toBeNull();
    expect(corridor).not.toBeNull();

    const afterFirst = addSavedEntry([], trip!);
    const afterDuplicate = addSavedEntry(afterFirst, {
      ...trip!,
      savedAtIso: "2026-11-16T10:00:00Z",
    });
    expect(afterDuplicate).toBe(afterFirst);

    const afterSecond = addSavedEntry(afterFirst, corridor!);
    expect(afterSecond.map((e) => e.id)).toEqual([corridor!.id, trip!.id]);

    const roundTripped = parseSavedTripsJson(serializeSavedTrips(afterSecond));
    expect(roundTripped).toEqual(afterSecond);

    const afterRemove = removeSavedEntry(afterSecond, corridor!.id);
    expect(afterRemove).toEqual([trip!]);
    expect(removeSavedEntry(afterRemove, "non-existent")).toBe(afterRemove);
  });

  it("rejects malformed savedAtIso timestamps, blank labels, and invalid coordinates in entry constructors", () => {
    expect(createSavedTripEntry(MUNICH, HAMBURG, "e10", "not-a-timestamp")).toBeNull();
    expect(createSavedTripEntry(MUNICH, HAMBURG, "e10", "2026-11-14T10:00:00")).toBeNull();
    expect(createSavedCorridorEntry("A3", "ev", "not-a-timestamp")).toBeNull();
    expect(createSavedCorridorEntry("A3", "ev", "")).toBeNull();

    const blankOrigin: PlaceSuggestion = { ...MUNICH, label: "   " };
    const invalidCoordDestination: PlaceSuggestion = {
      ...HAMBURG,
      point: { lat: 95, lon: 10 },
    };

    expect(isValidSavedTripEndpoints(MUNICH, HAMBURG)).toBe(true);
    expect(isValidSavedTripEndpoints(MUNICH, MUNICH)).toBe(false);
    expect(isValidSavedTripEndpoints(blankOrigin, HAMBURG)).toBe(false);
    expect(isValidSavedTripEndpoints(MUNICH, invalidCoordDestination)).toBe(false);

    expect(createSavedTripEntry(blankOrigin, HAMBURG, "e10")).toBeNull();
    expect(createSavedTripEntry(MUNICH, invalidCoordDestination, "e10")).toBeNull();
  });
});
