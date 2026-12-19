import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BffApiError,
  fetchAutobahnRoads,
  fetchPlaceSuggestions,
  isSameSuggestionLabel,
  isTripPlanResponse,
  mapCorridorApiError,
  mapTripApiError,
  MAX_GEOCODE_QUERY_LENGTH,
  submitCorridorPlan,
  submitTripPlan,
  type CorridorFormErrorMessages,
  type TripFormErrorMessages,
} from "@/lib/trip-api";
import { MAX_GEOCODE_QUERY_LENGTH as ROUTE_ENGINE_MAX_QUERY_LENGTH } from "@/modules/route-engine/types";
import type { TripPlanRequest } from "@/types/trip-plan";
import { createSampleTripResponse, MUNICH_SUGGESTION } from "../components/test-helpers";
import { getRequestUrl, jsonResponse } from "../helpers/http";

const SAMPLE_REQUEST: TripPlanRequest = {
  origin: { lat: 48.1351, lon: 11.582 },
  destination: { lat: 53.5511, lon: 9.9937 },
  departureIso: "2026-11-15T14:30:00+01:00",
  vehicleType: "e10",
};

const SAMPLE_ERRORS: TripFormErrorMessages = {
  GEOCODE_EMPTY: "No matching places",
  ROUTE_NOT_FOUND: "Route not found",
  UPSTREAM_UNAVAILABLE: "Service unavailable",
  generic: "Generic failure",
};

const SAMPLE_CORRIDOR_ERRORS: CorridorFormErrorMessages = {
  UPSTREAM_UNAVAILABLE: "Autobahn service unavailable",
  generic: "Generic corridor failure",
};

describe("trip-api BFF boundary client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shares the canonical MAX_GEOCODE_QUERY_LENGTH constant with route-engine", () => {
    expect(MAX_GEOCODE_QUERY_LENGTH).toBe(ROUTE_ENGINE_MAX_QUERY_LENGTH);
  });

  it("checks exact label equality in isSameSuggestionLabel", () => {
    expect(isSameSuggestionLabel("München, Bayern", MUNICH_SUGGESTION)).toBe(true);
    expect(isSameSuggestionLabel("München, Bayern ", MUNICH_SUGGESTION)).toBe(false);
    expect(isSameSuggestionLabel(" München, Bayern", MUNICH_SUGGESTION)).toBe(false);
    expect(isSameSuggestionLabel("München, Bayern", null)).toBe(false);
  });

  describe("fetchPlaceSuggestions", () => {
    it("filters out malformed entries and out-of-range geographic coordinates", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonResponse([
            MUNICH_SUGGESTION,
            { label: "", point: { lat: 48.1, lon: 11.5 } },
            { label: "   ", point: { lat: 48.1, lon: 11.5 } },
            { label: "Too North", point: { lat: 90.1, lon: 11.5 } },
            { label: "Too South", point: { lat: -90.1, lon: 11.5 } },
            { label: "Too East", point: { lat: 48.1, lon: 180.1 } },
            { label: "Too West", point: { lat: 48.1, lon: -180.1 } },
            { label: "Missing Point" },
            { label: "Bad State", point: { lat: 48.1, lon: 11.5 }, state: "INVALID" },
            { label: "Bad City", point: { lat: 48.1, lon: 11.5 }, city: 123 },
            { label: "Bad Postcode", point: { lat: 48.1, lon: 11.5 }, postcode: 80331 },
            { label: "Boundary OK", point: { lat: -90, lon: 180 } },
            null,
          ]),
        );
      vi.stubGlobal("fetch", fetchMock);

      const results = await fetchPlaceSuggestions("  München  ", "de");

      expect(results).toEqual([
        MUNICH_SUGGESTION,
        { label: "Boundary OK", point: { lat: -90, lon: 180 } },
      ]);
      const calledUrl = new URL(getRequestUrl(fetchMock.mock.calls[0]![0]), "http://localhost");
      expect(calledUrl.pathname).toBe("/api/geocode");
      expect(calledUrl.searchParams.get("q")).toBe("München");
      expect(calledUrl.searchParams.get("lang")).toBe("de");
    });

    it("throws BffApiError on malformed 200 JSON or non-array 200 payload", async () => {
      const malformedJsonFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("{not-json", { status: 200 }));
      vi.stubGlobal("fetch", malformedJsonFetch);

      await expect(fetchPlaceSuggestions("München", "en")).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });

      const nonArrayFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ items: [] }));
      vi.stubGlobal("fetch", nonArrayFetch);

      await expect(fetchPlaceSuggestions("München", "en")).rejects.toBeInstanceOf(BffApiError);
    });

    it("parses structured API error codes and handles non-JSON 502 error bodies", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            jsonResponse(
              { error: { code: "UPSTREAM_UNAVAILABLE", message: "Photon down" } },
              { status: 503 },
            ),
          ),
      );

      await expect(fetchPlaceSuggestions("München", "en")).rejects.toMatchObject({
        name: "BffApiError",
        status: 503,
        code: "UPSTREAM_UNAVAILABLE",
        message: "Photon down",
      });

      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(new Response("<html>502 Bad Gateway</html>", { status: 502 })),
      );

      await expect(fetchPlaceSuggestions("München", "en")).rejects.toMatchObject({
        name: "BffApiError",
        status: 502,
        code: undefined,
        message: "Request failed with status 502.",
      });
    });

    it("ignores unrecognized API error codes without casting them", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            jsonResponse(
              { error: { code: "UNKNOWN_FUTURE_CODE", message: "Unexpected" } },
              { status: 500 },
            ),
          ),
      );

      await expect(fetchPlaceSuggestions("München", "en")).rejects.toMatchObject({
        name: "BffApiError",
        status: 500,
        code: undefined,
        message: "Unexpected",
      });
    });
  });

  describe("submitTripPlan & isTripPlanResponse", () => {
    it("accepts a valid TripPlanResponse payload including optional fields", async () => {
      const validPlan = createSampleTripResponse({
        route: {
          ...createSampleTripResponse().route,
          origin: MUNICH_SUGGESTION,
          destination: {
            label: "Hamburg",
            city: "Hamburg",
            postcode: "20095",
            state: "HH",
            point: { lat: 53.5511, lon: 9.9937 },
          },
        },
        stops: {
          ...createSampleTripResponse().stops,
          routeAveragePriceEur: 1.729,
        },
      });
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(validPlan)));

      const result = await submitTripPlan(SAMPLE_REQUEST);
      expect(result).toEqual(validPlan);
      expect(isTripPlanResponse(validPlan)).toBe(true);
    });

    it("throws BffApiError on malformed JSON in a 200 response", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>ok?</html>", { status: 200 })),
      );

      await expect(submitTripPlan(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });
    });

    it("rejects partial or structurally invalid 200 payloads instead of passing them to UI", async () => {
      const valid = createSampleTripResponse();
      const malformedPayloads: unknown[] = [
        null,
        { route: valid.route }, // missing autobahn, intelligence, stops, degradedSources
        { ...valid, route: { ...valid.route, autobahnIds: "A9" } },
        { ...valid, route: { ...valid.route, statesCrossed: ["XX"] } },
        { ...valid, route: { ...valid.route, geometry: [{ lat: 99, lon: 11 }] } },
        { ...valid, route: { ...valid.route, mode: "flight" } },
        {
          ...valid,
          route: {
            ...valid.route,
            origin: { label: "Bad", point: { lat: 48, lon: 11 }, state: "ZZ" },
          },
        },
        {
          ...valid,
          route: { ...valid.route, destination: { label: "", point: { lat: 53, lon: 10 } } },
        },
        { ...valid, autobahn: { ...valid.autobahn, closures: null } },
        {
          ...valid,
          intelligence: {
            ...valid.intelligence,
            summary: { overallRisk: "extreme", reasons: [] },
          },
        },
        { ...valid, stops: { ...valid.stops, vehicleType: "hydrogen" } },
        { ...valid, stops: { ...valid.stops, routeAveragePriceEur: "1.75" } },
        { ...valid, degradedSources: [123] },
      ];

      for (const payload of malformedPayloads) {
        expect(isTripPlanResponse(payload)).toBe(false);
        vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(payload)));
        await expect(submitTripPlan(SAMPLE_REQUEST)).rejects.toMatchObject({
          name: "BffApiError",
          status: 200,
          code: undefined,
        });
      }
    });

    it("throws BffApiError on non-JSON 502 responses", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValue(new Response("502 Bad Gateway", { status: 502 })),
      );

      await expect(submitTripPlan(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "BffApiError",
        status: 502,
        code: undefined,
        message: "Request failed with status 502.",
      });
    });
  });

  describe("mapTripApiError", () => {
    it("maps known BffApiError codes and falls back to generic for unknown errors", () => {
      expect(mapTripApiError(new BffApiError(400, "x", "GEOCODE_EMPTY"), SAMPLE_ERRORS)).toBe(
        SAMPLE_ERRORS.GEOCODE_EMPTY,
      );
      expect(mapTripApiError(new BffApiError(404, "x", "ROUTE_NOT_FOUND"), SAMPLE_ERRORS)).toBe(
        SAMPLE_ERRORS.ROUTE_NOT_FOUND,
      );
      expect(
        mapTripApiError(new BffApiError(503, "x", "UPSTREAM_UNAVAILABLE"), SAMPLE_ERRORS),
      ).toBe(SAMPLE_ERRORS.UPSTREAM_UNAVAILABLE);
      expect(mapTripApiError(new BffApiError(400, "x", "VALIDATION_ERROR"), SAMPLE_ERRORS)).toBe(
        SAMPLE_ERRORS.generic,
      );
      expect(mapTripApiError(new BffApiError(502, "Bad Gateway"), SAMPLE_ERRORS)).toBe(
        SAMPLE_ERRORS.generic,
      );
      expect(mapTripApiError(new TypeError("Failed to fetch"), SAMPLE_ERRORS)).toBe(
        SAMPLE_ERRORS.generic,
      );
    });
  });

  describe("fetchAutobahnRoads", () => {
    it("fetches GET /api/roads, normalizes valid Autobahn IDs, deduplicates, and filters invalid items", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          jsonResponse(["A1", " a3 ", "A3", "A7", "B10", "", "A100", "A9999", 42, null]),
        );
      vi.stubGlobal("fetch", fetchMock);

      const roads = await fetchAutobahnRoads();

      expect(roads).toEqual(["A1", "A3", "A7", "A100"]);
      const calledUrl = new URL(getRequestUrl(fetchMock.mock.calls[0]![0]), "http://localhost");
      expect(calledUrl.pathname).toBe("/api/roads");
      expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
    });

    it("returns an empty array for a 200 empty list", async () => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([])));
      expect(await fetchAutobahnRoads()).toEqual([]);
    });

    it("throws BffApiError on non-2xx, malformed JSON, or non-array payloads", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            jsonResponse(
              { error: { code: "UPSTREAM_UNAVAILABLE", message: "Autobahn down" } },
              { status: 503 },
            ),
          ),
      );
      await expect(fetchAutobahnRoads()).rejects.toMatchObject({
        name: "BffApiError",
        status: 503,
        code: "UPSTREAM_UNAVAILABLE",
      });

      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValue(new Response("{bad-json", { status: 200 })),
      );
      await expect(fetchAutobahnRoads()).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });

      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ roads: [] })));
      await expect(fetchAutobahnRoads()).rejects.toBeInstanceOf(BffApiError);

      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([{ id: "A3" }])));
      await expect(fetchAutobahnRoads()).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });

      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(["B10", 42, null])),
      );
      await expect(fetchAutobahnRoads()).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });
    });
  });

  describe("submitCorridorPlan", () => {
    it("sends GET /api/corridor/{encodedRoadId} with explicit departureIso and vehicleType and validates the TripPlanResponse", async () => {
      const corridorPlan = createSampleTripResponse({
        route: {
          mode: "corridor",
          departureIso: "2026-11-15T14:30:00+01:00",
          distanceKm: 0,
          durationMinutes: 0,
          geometry: [],
          autobahnIds: ["A3"],
          waypoints: [],
          statesCrossed: [],
        },
        stops: {
          vehicleType: "ev",
          fuelStops: [],
          evStops: [],
          isDemoPrices: false,
          degradedSources: [],
        },
      });
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(corridorPlan));
      vi.stubGlobal("fetch", fetchMock);

      const result = await submitCorridorPlan("A 3", {
        departureIso: "2026-11-15T14:30:00+01:00",
        vehicleType: "ev",
      });

      expect(result).toEqual(corridorPlan);
      const rawUrl = getRequestUrl(fetchMock.mock.calls[0]![0]);
      expect(rawUrl).toMatch(/^\/api\/corridor\/A%203\?/);
      const calledUrl = new URL(rawUrl, "http://localhost");
      expect(calledUrl.searchParams.get("departureIso")).toBe("2026-11-15T14:30:00+01:00");
      expect(calledUrl.searchParams.get("vehicleType")).toBe("ev");
      expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
    });

    it("throws BffApiError on non-2xx, malformed JSON, or invalid corridor payload", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            jsonResponse(
              { error: { code: "UPSTREAM_UNAVAILABLE", message: "Upstream down" } },
              { status: 503 },
            ),
          ),
      );
      await expect(
        submitCorridorPlan("A3", {
          departureIso: "2026-11-15T14:30:00+01:00",
          vehicleType: "e10",
        }),
      ).rejects.toMatchObject({
        name: "BffApiError",
        status: 503,
        code: "UPSTREAM_UNAVAILABLE",
      });

      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ route: { mode: "corridor" } })),
      );
      await expect(
        submitCorridorPlan("A3", {
          departureIso: "2026-11-15T14:30:00+01:00",
          vehicleType: "diesel",
        }),
      ).rejects.toMatchObject({
        name: "BffApiError",
        status: 200,
        code: undefined,
      });
    });
  });

  describe("mapCorridorApiError", () => {
    it("maps UPSTREAM_UNAVAILABLE and falls back to generic for other codes or network failures", () => {
      expect(
        mapCorridorApiError(
          new BffApiError(503, "down", "UPSTREAM_UNAVAILABLE"),
          SAMPLE_CORRIDOR_ERRORS,
        ),
      ).toBe(SAMPLE_CORRIDOR_ERRORS.UPSTREAM_UNAVAILABLE);
      expect(
        mapCorridorApiError(
          new BffApiError(400, "bad", "VALIDATION_ERROR"),
          SAMPLE_CORRIDOR_ERRORS,
        ),
      ).toBe(SAMPLE_CORRIDOR_ERRORS.generic);
      expect(
        mapCorridorApiError(new BffApiError(500, "boom", "INTERNAL_ERROR"), SAMPLE_CORRIDOR_ERRORS),
      ).toBe(SAMPLE_CORRIDOR_ERRORS.generic);
      expect(mapCorridorApiError(new TypeError("Failed to fetch"), SAMPLE_CORRIDOR_ERRORS)).toBe(
        SAMPLE_CORRIDOR_ERRORS.generic,
      );
    });
  });
});
