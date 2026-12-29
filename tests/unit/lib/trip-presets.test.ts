import { describe, expect, it } from "vitest";
import { isBundeslandCode } from "@/lib/bundesland";
import { normalizeAutobahnId } from "@/lib/domain";
import { isValidGeoPoint } from "@/lib/geo";
import { isKnownStaticAutobahnId } from "@/lib/static-autobahn-roads";
import {
  buildFallbackTripRoute,
  FEATURED_ROUTE_PRESETS,
  GERMAN_ROUTE_PRESETS,
  getTripPresetBySlug,
  listTripPresets,
  resolveTripPresetSlug,
} from "@/lib/trip-presets";
import { resolveBundeslandByCoordinates } from "@/modules/route-engine/bundesland-lookup";

const GERMANY_BOUNDS = {
  minLat: 47.27,
  maxLat: 55.06,
  minLon: 5.87,
  maxLon: 15.04,
} as const;

const REQUIRED_GERMAN_HUBS = [
  "München",
  "Berlin",
  "Hamburg",
  "Frankfurt am Main",
  "Köln",
  "Stuttgart",
  "Düsseldorf",
  "Leipzig",
  "Dresden",
  "Nürnberg",
  "Hannover",
  "Dortmund",
  "Bremen",
  "Mannheim",
] as const;

const ASCII_KEBAB_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;

describe("expanded German city-pair route presets catalog (src/lib/trip-presets.ts)", () => {
  it("contains 24-30 unique, valid German intercity drives covering all major metro hubs with 3 featured routes", () => {
    const presets = listTripPresets();
    expect(presets).toBe(GERMAN_ROUTE_PRESETS);
    expect(presets.length).toBeGreaterThanOrEqual(24);
    expect(presets.length).toBeLessThanOrEqual(30);

    const featured = presets.filter((preset) => preset.featured);
    expect(FEATURED_ROUTE_PRESETS).toEqual(featured);
    expect(featured.map((preset) => preset.slug)).toEqual([
      "munich-hamburg",
      "frankfurt-cologne",
      "berlin-munich",
    ]);

    const seenSlugs = new Set<string>();
    const coveredCities = new Set<string>();

    for (const preset of presets) {
      expect(preset.slug).toMatch(ASCII_KEBAB_SLUG_REGEX);
      expect(seenSlugs.has(preset.slug), `Duplicate preset slug: ${preset.slug}`).toBe(false);
      seenSlugs.add(preset.slug);

      // Localized EN & DE city display names
      expect(preset.originName.en.trim().length).toBeGreaterThan(0);
      expect(preset.originName.de.trim().length).toBeGreaterThan(0);
      expect(preset.destinationName.en.trim().length).toBeGreaterThan(0);
      expect(preset.destinationName.de.trim().length).toBeGreaterThan(0);

      // Distinct origin and destination points
      expect(
        preset.origin.point.lat !== preset.destination.point.lat ||
          preset.origin.point.lon !== preset.destination.point.lon,
        `Endpoints for ${preset.slug} must be distinct`,
      ).toBe(true);

      for (const endpoint of [preset.origin, preset.destination]) {
        expect(endpoint.label.trim().length).toBeGreaterThan(0);
        expect(endpoint.city?.trim().length ?? 0).toBeGreaterThan(0);
        expect(endpoint.state).toBeDefined();
        expect(isBundeslandCode(endpoint.state ?? "")).toBe(true);

        expect(isValidGeoPoint(endpoint.point)).toBe(true);
        expect(endpoint.point.lat).toBeGreaterThanOrEqual(GERMANY_BOUNDS.minLat);
        expect(endpoint.point.lat).toBeLessThanOrEqual(GERMANY_BOUNDS.maxLat);
        expect(endpoint.point.lon).toBeGreaterThanOrEqual(GERMANY_BOUNDS.minLon);
        expect(endpoint.point.lon).toBeLessThanOrEqual(GERMANY_BOUNDS.maxLon);
        expect(resolveBundeslandByCoordinates(endpoint.point)).toBe(endpoint.state);

        if (endpoint.city) {
          coveredCities.add(endpoint.city);
        }
      }

      // Non-empty, unique, normalized, real German Autobahn fallback IDs
      expect(preset.fallbackAutobahnIds.length).toBeGreaterThan(0);
      const seenRoads = new Set<string>();
      for (const roadId of preset.fallbackAutobahnIds) {
        expect(normalizeAutobahnId(roadId)).toBe(roadId);
        expect(
          isKnownStaticAutobahnId(roadId),
          `Unknown fallback road ${roadId} on ${preset.slug}`,
        ).toBe(true);
        expect(seenRoads.has(roadId), `Duplicate fallback road ${roadId} on ${preset.slug}`).toBe(
          false,
        );
        seenRoads.add(roadId);
      }
    }

    for (const hub of REQUIRED_GERMAN_HUBS) {
      expect(coveredCities.has(hub), `Expected major German metro hub "${hub}" to be covered`).toBe(
        true,
      );
    }
  });

  it("uses natural localized EN/DE city display names for exonyms while sharing ASCII slugs", () => {
    const munichHamburg = getTripPresetBySlug("munich-hamburg");
    expect(munichHamburg?.originName).toEqual({ en: "Munich", de: "München" });
    expect(munichHamburg?.destinationName).toEqual({ en: "Hamburg", de: "Hamburg" });

    const frankfurtCologne = getTripPresetBySlug("frankfurt-cologne");
    expect(frankfurtCologne?.originName).toEqual({ en: "Frankfurt", de: "Frankfurt" });
    expect(frankfurtCologne?.destinationName).toEqual({ en: "Cologne", de: "Köln" });

    const munichNuremberg = getTripPresetBySlug("munich-nuremberg");
    expect(munichNuremberg?.originName).toEqual({ en: "Munich", de: "München" });
    expect(munichNuremberg?.destinationName).toEqual({ en: "Nuremberg", de: "Nürnberg" });

    const hamburgHanover = getTripPresetBySlug("hamburg-hanover");
    expect(hamburgHanover?.originName).toEqual({ en: "Hamburg", de: "Hamburg" });
    expect(hamburgHanover?.destinationName).toEqual({ en: "Hanover", de: "Hannover" });
  });

  it("resolves lookup hits, case-variant redirects, and unknown or malformed slug misses safely", () => {
    const munichHamburg = getTripPresetBySlug("munich-hamburg");
    expect(munichHamburg).toBeDefined();
    expect(getTripPresetBySlug("Munich-Hamburg")).toBe(munichHamburg);
    expect(getTripPresetBySlug("  MUNICH-HAMBURG  ")).toBe(munichHamburg);
    expect(getTripPresetBySlug("unknown-drive")).toBeUndefined();
    expect(getTripPresetBySlug("")).toBeUndefined();
    expect(getTripPresetBySlug("constructor")).toBeUndefined();
    expect(getTripPresetBySlug("toString")).toBeUndefined();

    expect(resolveTripPresetSlug("munich-hamburg")).toEqual({
      status: "valid",
      preset: munichHamburg,
    });

    expect(resolveTripPresetSlug("Munich-Hamburg")).toEqual({
      status: "redirect",
      canonicalSlug: "munich-hamburg",
    });

    expect(resolveTripPresetSlug("FRANKFURT-COLOGNE")).toEqual({
      status: "redirect",
      canonicalSlug: "frankfurt-cologne",
    });

    expect(resolveTripPresetSlug("%6dunich-hamburg")).toEqual({
      status: "redirect",
      canonicalSlug: "munich-hamburg",
    });

    for (const invalidSlug of [
      "",
      "unknown-drive",
      "munich-paris",
      " munich-hamburg",
      "munich-hamburg ",
      "munich%20hamburg",
      "%E0%A4%A",
      "constructor",
      "__proto__",
    ]) {
      expect(resolveTripPresetSlug(invalidSlug), `Expected not_found for "${invalidSlug}"`).toEqual(
        { status: "not_found" },
      );
    }
  });

  it("builds deterministic fallback trip RouteContext objects with deduplicated statesCrossed and fallbackAutobahnIds", () => {
    const munichHamburg = getTripPresetBySlug("munich-hamburg")!;
    const fallback = buildFallbackTripRoute(munichHamburg, "2026-11-15T22:00:00.000Z");

    expect(fallback).toEqual({
      mode: "trip",
      origin: munichHamburg.origin,
      destination: munichHamburg.destination,
      departureIso: "2026-11-15T22:00:00.000Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: [...munichHamburg.fallbackAutobahnIds],
      waypoints: [
        {
          point: munichHamburg.origin.point,
          distanceFromStartKm: 0,
          etaIso: "2026-11-15T22:00:00.000Z",
          state: "BY",
        },
        {
          point: munichHamburg.destination.point,
          distanceFromStartKm: 0,
          etaIso: "2026-11-15T22:00:00.000Z",
          state: "HH",
        },
      ],
      statesCrossed: ["BY", "HH"],
    });

    const leipzigDresden = getTripPresetBySlug("leipzig-dresden")!;
    expect(
      buildFallbackTripRoute(leipzigDresden, "2026-11-15T22:00:00.000Z").statesCrossed,
    ).toEqual(["SN"]);
  });
});
