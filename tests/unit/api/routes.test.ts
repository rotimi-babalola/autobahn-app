import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynamic as geocodeDynamic, GET as getGeocode } from "@/app/api/geocode/route";
import { dynamic as roadsDynamic, GET as getRoads } from "@/app/api/roads/route";
import { dynamic as tripDynamic, POST as postTrip } from "@/app/api/trip/route";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import { MAX_GEOCODE_QUERY_LENGTH, type PlaceSuggestion } from "@/modules/route-engine";
import type { ApiErrorResponse, TripPlanResponse } from "@/types/trip-plan";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import searchMuenchenDeFixture from "../../fixtures/photon/search-muenchen-de.json";
import searchMunichEnFixture from "../../fixtures/photon/search-munich-en.json";
import tankerkoenigInvalidKeyFixture from "../../fixtures/tankerkoenig/list-error-invalid-key.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";
import {
  assertHeadersExclude,
  createClearIntelligenceOverride,
  createFullTripFetchMock,
  createTripRequest,
  DEFAULT_TRIP_DEPARTURE_ISO,
} from "./trip-fixtures";

const TRIP_ROUTE_PATH = path.resolve(import.meta.dirname, "../../../src/app/api/trip/route.ts");

async function expectSanitized503(
  response: Response,
  forbiddenSubstrings: readonly string[],
): Promise<void> {
  expect(response.status).toBe(503);
  expect(response.headers.get("content-type")).toContain("application/json");

  const rawBody = await response.text();
  for (const forbidden of forbiddenSubstrings) {
    expect(rawBody).not.toContain(forbidden);
  }

  const body = JSON.parse(rawBody) as ApiErrorResponse;
  expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
  expect(body.error.issues).toBeUndefined();
}

describe("BFF API route handlers", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("GET /api/geocode", () => {
    it("opts into dynamic server execution", () => {
      expect(geocodeDynamic).toBe("force-dynamic");
    });

    it("returns 200 with PlaceSuggestion[] for valid de and en queries and defaults omitted lang to en", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture))
        .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture))
        .mockResolvedValueOnce(jsonResponse(searchMunichEnFixture));
      vi.stubGlobal("fetch", fetchMock);

      const deResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=M%C3%BCnchen&lang=de"),
      );
      expect(deResponse.status).toBe(200);
      expect(deResponse.headers.get("content-type")).toContain("application/json");
      const deBody = (await deResponse.json()) as PlaceSuggestion[];
      expect(deBody).toEqual([
        {
          label: "München, Bayern",
          city: "München",
          state: "BY",
          point: { lat: 48.1371079, lon: 11.5753822 },
        },
        {
          label: "Marienplatz 1, 80331 München, Bayern",
          city: "München",
          postcode: "80331",
          state: "BY",
          point: { lat: 48.13743, lon: 11.57549 },
        },
      ]);

      const explicitEnResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=en"),
      );
      expect(explicitEnResponse.status).toBe(200);
      expect(explicitEnResponse.headers.get("content-type")).toContain("application/json");
      const explicitEnBody = (await explicitEnResponse.json()) as PlaceSuggestion[];
      expect(explicitEnBody[0]).toEqual({
        label: "Munich, Bavaria",
        city: "Munich",
        state: "BY",
        point: { lat: 48.1371079, lon: 11.5753822 },
      });

      const omittedLangResponse = await getGeocode(
        new Request("http://localhost/api/geocode?q=%20%20Bavaria%20%20"),
      );
      expect(omittedLangResponse.status).toBe(200);
      expect(omittedLangResponse.headers.get("content-type")).toContain("application/json");
      const omittedLangBody = (await omittedLangResponse.json()) as PlaceSuggestion[];
      expect(omittedLangBody[0]?.label).toBe("Munich, Bavaria");

      expect(fetchMock).toHaveBeenCalledTimes(3);
      const deUrl = new URL(getRequestUrl(fetchMock.mock.calls[0][0]));
      expect(deUrl.searchParams.get("q")).toBe("München");
      expect(deUrl.searchParams.get("lang")).toBe("de");

      const explicitEnUrl = new URL(getRequestUrl(fetchMock.mock.calls[1][0]));
      expect(explicitEnUrl.searchParams.get("q")).toBe("Munich");
      expect(explicitEnUrl.searchParams.get("lang")).toBe("en");

      const omittedLangUrl = new URL(getRequestUrl(fetchMock.mock.calls[2][0]));
      expect(omittedLangUrl.searchParams.get("q")).toBe("Bavaria");
      expect(omittedLangUrl.searchParams.get("lang")).toBe("en");
    });

    it("returns 200 [] when Photon returns no German matches (GEOCODE_EMPTY)", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(jsonResponse(searchEmptyFixture));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getGeocode(
        new Request("http://localhost/api/geocode?q=zzzznotaplace&lang=en"),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual([]);
    });

    it("returns 400 VALIDATION_ERROR with field issues without calling fetch for missing, blank, oversized q or invalid lang", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);

      const invalidCases = [
        { url: "http://localhost/api/geocode", expectedPath: "q" },
        { url: "http://localhost/api/geocode?q=", expectedPath: "q" },
        { url: "http://localhost/api/geocode?q=%20%20%20", expectedPath: "q" },
        {
          url: `http://localhost/api/geocode?q=${"a".repeat(MAX_GEOCODE_QUERY_LENGTH + 1)}`,
          expectedPath: "q",
        },
        {
          url: "http://localhost/api/geocode?q=Munich&lang=fr-untrusted-canary",
          expectedPath: "lang",
          expectedMessage: "Query parameter 'lang' must be 'en' or 'de'.",
          forbiddenSubstring: "fr-untrusted-canary",
        },
        {
          url: "http://localhost/api/geocode?q=Munich&lang=",
          expectedPath: "lang",
          expectedMessage: "Query parameter 'lang' must be 'en' or 'de'.",
        },
      ];

      for (const { url, expectedPath, expectedMessage, forbiddenSubstring } of invalidCases) {
        const response = await getGeocode(new Request(url));
        expect(response.status).toBe(400);
        expect(response.headers.get("content-type")).toContain("application/json");

        const rawBody = await response.text();
        if (forbiddenSubstring) {
          expect(rawBody).not.toContain(forbiddenSubstring);
        }

        const body = JSON.parse(rawBody) as ApiErrorResponse;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(body.error.issues).toEqual(
          expect.arrayContaining([
            expectedMessage
              ? { path: expectedPath, message: expectedMessage }
              : expect.objectContaining({ path: expectedPath }),
          ]),
        );
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on Photon HTTP 500 without leaking upstream URLs", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Internal Photon Error", { status: 500 }));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=en"),
      );
      await expectSanitized503(response, ["photon.komoot.io", "Internal Photon Error"]);
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on 8-second Photon timeout with zero leaked timers", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(createHangingFetch());
      vi.stubGlobal("fetch", fetchMock);

      const responsePromise = getGeocode(
        new Request("http://localhost/api/geocode?q=Munich&lang=de"),
      );

      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const response = await responsePromise;

      expect(vi.getTimerCount()).toBe(0);
      await expectSanitized503(response, ["photon.komoot.io"]);
    });
  });

  describe("GET /api/roads", () => {
    it("opts into dynamic server execution", () => {
      expect(roadsDynamic).toBe("force-dynamic");
    });

    it("returns 200 with normalized Autobahn road IDs from the roads fixture", async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(roadsFixture));
      vi.stubGlobal("fetch", fetchMock);

      const response = await getRoads();
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual(["A1", "A2", "A3", "A5", "A7", "A9", "A100", "A995"]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(getRequestUrl(fetchMock.mock.calls[0][0])).toBe(
        "https://verkehr.autobahn.de/o/autobahn/",
      );
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on HTTP 503, malformed JSON, or invalid payload schema without leaking upstream URLs", async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Autobahn outage", { status: 503 }))
        .mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 200 }))
        .mockResolvedValueOnce(jsonResponse({ unexpected: true }));
      vi.stubGlobal("fetch", fetchMock);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await getRoads();
        await expectSanitized503(response, [
          "verkehr.autobahn.de",
          "Autobahn outage",
          "unexpected",
        ]);
      }
    });

    it("returns 503 UPSTREAM_UNAVAILABLE on 8-second timeout with zero leaked timers", async () => {
      vi.useFakeTimers();
      const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(createHangingFetch());
      vi.stubGlobal("fetch", fetchMock);

      const responsePromise = getRoads();
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const response = await responsePromise;

      expect(vi.getTimerCount()).toBe(0);
      await expectSanitized503(response, ["verkehr.autobahn.de"]);
    });
  });

  describe("POST /api/trip", () => {
    it("opts into dynamic server execution", () => {
      expect(tripDynamic).toBe("force-dynamic");
    });

    it("returns 400 VALIDATION_ERROR with field issues without calling fetch for invalid payloads", async () => {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetchMock);

      const basePayload = {
        origin: { lat: 50.05, lon: 8.57 },
        destination: { lat: 49.768, lon: 9.94 },
        departureIso: "2026-11-15T22:00:00Z",
        vehicleType: "e10",
      };

      const invalidRequests: Array<{
        rawBody: string;
        expectedPath: string;
        forbiddenSubstring?: string;
      }> = [
        { rawBody: "{malformed-json", expectedPath: "body" },
        { rawBody: '{"origin":{"lat":NaN,"lon":8.57}}', expectedPath: "body" },
        { rawBody: "null", expectedPath: "body" },
        { rawBody: "[]", expectedPath: "body" },
        { rawBody: JSON.stringify({}), expectedPath: "origin" },
        {
          rawBody: JSON.stringify({ ...basePayload, origin: { lat: 91, lon: 8.57 } }),
          expectedPath: "origin.lat",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, destination: { lat: 49.768, lon: -181 } }),
          expectedPath: "destination.lon",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, origin: { lat: null, lon: 8.57 } }),
          expectedPath: "origin.lat",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, origin: { lat: "NaN", lon: 8.57 } }),
          expectedPath: "origin.lat",
        },
        {
          rawBody: JSON.stringify({
            ...basePayload,
            destination: { ...basePayload.origin },
          }),
          expectedPath: "destination",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, departureIso: "2026-11-15T22:00:00" }),
          expectedPath: "departureIso",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, departureIso: "not-a-date-canary" }),
          expectedPath: "departureIso",
          forbiddenSubstring: "not-a-date-canary",
        },
        {
          rawBody: JSON.stringify({ ...basePayload, vehicleType: "hydrogen-canary" }),
          expectedPath: "vehicleType",
          forbiddenSubstring: "hydrogen-canary",
        },
      ];

      for (const { rawBody, expectedPath, forbiddenSubstring } of invalidRequests) {
        const response = await postTrip(
          new Request("http://localhost/api/trip", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: rawBody,
          }),
        );

        expect(response.status).toBe(400);
        expect(response.headers.get("content-type")).toContain("application/json");

        const rawResponse = await response.text();
        if (forbiddenSubstring) {
          expect(rawResponse).not.toContain(forbiddenSubstring);
        }

        const body = JSON.parse(rawResponse) as ApiErrorResponse;
        expect(body.error.code).toBe("VALIDATION_ERROR");
        expect(body.error.issues).toEqual(
          expect.arrayContaining([expect.objectContaining({ path: expectedPath })]),
        );
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("never reads TANKERKOENIG_API_KEY directly in the route handler module", () => {
      const source = readFileSync(TRIP_ROUTE_PATH, "utf8");
      expect(source).not.toContain("TANKERKOENIG_API_KEY");
      expect(source).not.toContain("process.env");
    });

    it("maps OSRM NoRoute/NoSegment to 404 ROUTE_NOT_FOUND and OSRM outage/timeout to 503 UPSTREAM_UNAVAILABLE", async () => {
      // 404 on NoRoute & NoSegment
      for (const osrmCode of ["NoRoute", "NoSegment"]) {
        clearHttpCache();
        vi.stubGlobal(
          "fetch",
          vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ code: osrmCode, routes: [] })),
        );

        const response = await postTrip(createTripRequest());
        expect(response.status).toBe(404);
        expect(response.headers.get("content-type")).toContain("application/json");
        const raw = await response.text();
        expect(raw).not.toContain("router.project-osrm.org");
        const body = JSON.parse(raw) as ApiErrorResponse;
        expect(body.error.code).toBe("ROUTE_NOT_FOUND");
        expect(body.error.issues).toBeUndefined();
      }

      // 503 on OSRM HTTP 503
      clearHttpCache();
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("OSRM Down", { status: 503 })),
      );
      const outageResponse = await postTrip(createTripRequest());
      await expectSanitized503(outageResponse, ["router.project-osrm.org", "OSRM Down"]);

      // 503 on 8-second OSRM timeout with zero leaked timers
      clearHttpCache();
      vi.useFakeTimers();
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementationOnce(createHangingFetch()));
      const timeoutPromise = postTrip(createTripRequest());
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const timeoutResponse = await timeoutPromise;

      expect(vi.getTimerCount()).toBe(0);
      await expectSanitized503(timeoutResponse, ["router.project-osrm.org"]);
    });

    it("orchestrates combustion trips (e10 & diesel), setting isDemoPrices based on TANKERKOENIG_API_KEY", async () => {
      // Without TANKERKOENIG_API_KEY -> isDemoPrices: true
      vi.stubEnv("TANKERKOENIG_API_KEY", "");
      const demoFetch = createFullTripFetchMock();
      vi.stubGlobal("fetch", demoFetch);

      const demoResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(demoResponse.status).toBe(200);
      expect(demoResponse.headers.get("content-type")).toContain("application/json");

      const demoBody = (await demoResponse.json()) as TripPlanResponse;
      expect(demoBody.route.mode).toBe("trip");
      expect(demoBody.route.autobahnIds).toEqual(["A3"]);
      expect(demoBody.route.statesCrossed).toEqual(["HE", "BY"]);
      expect(demoBody.autobahn.roadsQueried).toEqual(["A3"]);
      expect(demoBody.autobahn.closures).toHaveLength(1);
      expect(demoBody.autobahn.warnings).toHaveLength(1);
      expect(demoBody.autobahn.roadworks).toHaveLength(3);
      expect(demoBody.autobahn.webcams).toHaveLength(2);
      expect(demoBody.autobahn.parking).toHaveLength(1);
      expect(demoBody.autobahn.evStations).toHaveLength(3);
      expect(demoBody.intelligence.weatherAlongRoute).toHaveLength(3);
      expect(demoBody.intelligence.alerts.length).toBeGreaterThan(0);
      expect(demoBody.intelligence.summary.overallRisk).toBe("high");
      expect(demoBody.intelligence.summary.reasons).toContain("closures_active");
      expect(demoBody.stops.vehicleType).toBe("e10");
      expect(demoBody.stops.isDemoPrices).toBe(true);
      expect(demoBody.stops.fuelStops.length).toBeGreaterThan(0);
      expect(demoBody.stops.evStops).toEqual([]);
      expect(demoBody.degradedSources).toEqual([]);

      // With TANKERKOENIG_API_KEY -> isDemoPrices: false
      clearHttpCache();
      vi.stubEnv("TANKERKOENIG_API_KEY", "11111111-2222-3333-4444-555555555555");
      const liveFetch = createFullTripFetchMock();
      vi.stubGlobal("fetch", liveFetch);

      const liveResponse = await postTrip(
        createTripRequest({
          vehicleType: "diesel",
          departureIso: "  2026-11-15T23:00:00+01:00  ",
        }),
      );
      expect(liveResponse.status).toBe(200);
      const liveBody = (await liveResponse.json()) as TripPlanResponse;
      expect(liveBody.route.departureIso).toBe("2026-11-15T22:00:00.000Z");
      expect(liveBody.stops.vehicleType).toBe("diesel");
      expect(liveBody.stops.isDemoPrices).toBe(false);
      expect(liveBody.stops.fuelStops.length).toBeGreaterThan(0);
      expect(liveBody.stops.evStops).toEqual([]);
      expect(liveBody.degradedSources).toEqual([]);
    });

    it("orchestrates EV trips with populated evStops, empty fuelStops, isDemoPrices: false, and zero Tankerkoenig fetches", async () => {
      const fetchMock = createFullTripFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const response = await postTrip(createTripRequest({ vehicleType: "ev" }));
      expect(response.status).toBe(200);

      const body = (await response.json()) as TripPlanResponse;
      expect(body.stops.vehicleType).toBe("ev");
      expect(body.stops.isDemoPrices).toBe(false);
      expect(body.stops.fuelStops).toEqual([]);
      expect(body.stops.evStops.length).toBe(3);
      expect(body.degradedSources).toEqual([]);

      const calledUrls = fetchMock.mock.calls.map(([input]) => getRequestUrl(input));
      expect(calledUrls.some((url) => url.includes("tankerkoenig.de"))).toBe(false);
    });

    it("fuses Autobahn closures, warnings, and >= 3 roadworks into intelligence.summary even when weather, alerts, and holidays are clear", async () => {
      // 1. Active closure -> high (closures_active)
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock(
          createClearIntelligenceOverride({
            warning: { warning: [] },
            roadworks: { roadworks: [] },
          }),
        ),
      );
      const closureResponse = await postTrip(createTripRequest({ vehicleType: "ev" }));
      const closureBody = (await closureResponse.json()) as TripPlanResponse;
      expect(closureBody.autobahn.closures).toHaveLength(1);
      expect(closureBody.intelligence.summary).toEqual({
        overallRisk: "high",
        reasons: ["closures_active"],
      });

      // 2. Active warning (no closures, no roadworks) -> moderate (warnings_active)
      clearHttpCache();
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock(
          createClearIntelligenceOverride({
            closure: { closure: [] },
            roadworks: { roadworks: [] },
          }),
        ),
      );
      const warningResponse = await postTrip(createTripRequest({ vehicleType: "ev" }));
      const warningBody = (await warningResponse.json()) as TripPlanResponse;
      expect(warningBody.autobahn.warnings).toHaveLength(1);
      expect(warningBody.intelligence.summary).toEqual({
        overallRisk: "moderate",
        reasons: ["warnings_active"],
      });

      // 3. >= 3 corridor roadworks (no closures, no warnings) -> moderate (roadworks_active)
      clearHttpCache();
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock(
          createClearIntelligenceOverride({
            closure: { closure: [] },
            warning: { warning: [] },
          }),
        ),
      );
      const roadworksResponse = await postTrip(createTripRequest({ vehicleType: "ev" }));
      const roadworksBody = (await roadworksResponse.json()) as TripPlanResponse;
      expect(roadworksBody.autobahn.roadworks).toHaveLength(3);
      expect(roadworksBody.intelligence.summary).toEqual({
        overallRisk: "moderate",
        reasons: ["roadworks_active"],
      });
    });

    it("starts getAutobahnFeed and getTripIntelligence concurrently and resolves simultaneous 8s timeouts in a single 8000ms window with zero leaked timers", async () => {
      // Part A: deferred fetch mocks prove both groups start before either resolves
      let releaseAutobahn!: () => void;
      let releaseIntelligence!: () => void;
      const autobahnGate = new Promise<void>((resolve) => {
        releaseAutobahn = resolve;
      });
      const intelligenceGate = new Promise<void>((resolve) => {
        releaseIntelligence = resolve;
      });

      let autobahnStarted = false;
      let intelligenceStarted = false;
      let bothStartedConcurrently = false;

      const baseFetch = createFullTripFetchMock();
      const concurrentFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = getRequestUrl(input);
        if (url.startsWith("https://verkehr.autobahn.de/o/autobahn/A3/services/")) {
          autobahnStarted = true;
          if (intelligenceStarted) {
            bothStartedConcurrently = true;
          }
          await autobahnGate;
        }
        if (url.startsWith("https://api.brightsky.dev/weather")) {
          intelligenceStarted = true;
          if (autobahnStarted) {
            bothStartedConcurrently = true;
          }
          await intelligenceGate;
        }
        return baseFetch(input, init);
      });
      vi.stubGlobal("fetch", concurrentFetch);

      const pendingDeferred = postTrip(createTripRequest({ vehicleType: "ev" }));
      await vi.waitFor(() => {
        expect(autobahnStarted).toBe(true);
        expect(intelligenceStarted).toBe(true);
      });
      expect(bothStartedConcurrently).toBe(true);

      releaseAutobahn();
      releaseIntelligence();
      const deferredResponse = await pendingDeferred;
      expect(deferredResponse.status).toBe(200);

      // Part B: simultaneous 8s timeouts across autobahn + intelligence complete in ONE 8000ms window
      clearHttpCache();
      vi.useFakeTimers();
      vi.setSystemTime(new Date(DEFAULT_TRIP_DEPARTURE_ISO));

      const hanging = createHangingFetch();
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock((url, init) => {
          if (
            url.startsWith("https://verkehr.autobahn.de/o/autobahn/A3/services/") ||
            url.startsWith("https://api.brightsky.dev/") ||
            url.startsWith("https://warnung.bund.de/") ||
            url.includes("feiertage-api.de") ||
            url.includes("mehr-schulferien.de")
          ) {
            return hanging(url, init);
          }
          return undefined;
        }),
      );

      const startedAt = Date.now();
      const timeoutPromise = postTrip(createTripRequest({ vehicleType: "ev" }));
      await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
      const timeoutResponse = await timeoutPromise;
      const elapsedMs = Date.now() - startedAt;

      expect(elapsedMs).toBe(DEFAULT_HTTP_TIMEOUT_MS);
      expect(vi.getTimerCount()).toBe(0);
      expect(timeoutResponse.status).toBe(200);

      const timeoutBody = (await timeoutResponse.json()) as TripPlanResponse;
      expect(timeoutBody.degradedSources).toEqual([
        "A3:roadworks",
        "A3:closure",
        "A3:warning",
        "A3:webcam",
        "A3:parking_lorry",
        "A3:electric_charging_station",
        "brightsky",
        "nina",
        "holidays",
      ]);
    });

    it("serves warm-cache repeat POST /api/trip requests with zero additional upstream fetches", async () => {
      const fetchMock = createFullTripFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const firstResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(firstResponse.status).toBe(200);
      const firstBody = (await firstResponse.json()) as TripPlanResponse;
      const callsAfterWarm = fetchMock.mock.calls.length;
      expect(callsAfterWarm).toBeGreaterThan(0);

      const secondResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(secondResponse.status).toBe(200);
      const secondBody = (await secondResponse.json()) as TripPlanResponse;

      expect(fetchMock).toHaveBeenCalledTimes(callsAfterWarm);
      expect(secondBody).toEqual(firstBody);
    });

    it("merges and deduplicates degradedSources across partial upstream failures while returning HTTP 200 with healthy sections intact", async () => {
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock((url) => {
          if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam") {
            return Promise.resolve(new Response("Webcam Down", { status: 503 }));
          }
          if (url.startsWith("https://api.brightsky.dev/")) {
            return Promise.resolve(new Response("Bright Sky Down", { status: 503 }));
          }
          if (url.startsWith("https://warnung.bund.de/")) {
            return Promise.resolve(new Response("NINA Down", { status: 503 }));
          }
          if (url.includes("feiertage-api.de") || url.includes("mehr-schulferien.de")) {
            return Promise.resolve(new Response("Holidays Down", { status: 503 }));
          }
          if (url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")) {
            return Promise.resolve(new Response("Tankerkoenig Down", { status: 503 }));
          }
          return undefined;
        }),
      );

      const response = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(response.status).toBe(200);

      const body = (await response.json()) as TripPlanResponse;
      // Healthy Autobahn sections remain intact
      expect(body.autobahn.closures).toHaveLength(1);
      expect(body.autobahn.roadworks).toHaveLength(3);
      expect(body.autobahn.warnings).toHaveLength(1);
      expect(body.autobahn.parking).toHaveLength(1);
      expect(body.autobahn.evStations).toHaveLength(3);
      expect(body.autobahn.webcams).toEqual([]);
      // Autobahn risk still fused even when all intelligence upstreams failed
      expect(body.intelligence.summary).toEqual({
        overallRisk: "high",
        reasons: ["closures_active", "warnings_active", "roadworks_active"],
      });
      // Deduplicated (Bright Sky weather + alerts -> single "brightsky") in deterministic order
      expect(body.degradedSources).toEqual([
        "A3:webcam",
        "brightsky",
        "nina",
        "holidays",
        "tankerkoenig",
      ]);
    });

    it("never leaks TANKERKOENIG_API_KEY in response bodies or headers across success and Tankerkoenig error paths", async () => {
      const canaryKey = "tk-canary-secret-99887766-do-not-leak";
      vi.stubEnv("TANKERKOENIG_API_KEY", canaryKey);

      // 1. Success path
      const successFetch = createFullTripFetchMock();
      vi.stubGlobal("fetch", successFetch);
      const successResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(successResponse.status).toBe(200);
      assertHeadersExclude(successResponse, canaryKey);
      const successText = await successResponse.text();
      expect(successText).not.toContain(canaryKey);
      const successBody = JSON.parse(successText) as TripPlanResponse;
      expect(successBody.stops.isDemoPrices).toBe(false);
      // Confirm the canary was actually sent to Tankerkoenig so the test isn't vacuous
      expect(
        successFetch.mock.calls.some(([input]) => getRequestUrl(input).includes(canaryKey)),
      ).toBe(true);

      // 2. Tankerkoenig invalid-key JSON error path
      clearHttpCache();
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock((url) => {
          if (url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")) {
            return Promise.resolve(jsonResponse(tankerkoenigInvalidKeyFixture));
          }
          return undefined;
        }),
      );
      const invalidKeyResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
      expect(invalidKeyResponse.status).toBe(200);
      assertHeadersExclude(invalidKeyResponse, canaryKey);
      const invalidKeyText = await invalidKeyResponse.text();
      expect(invalidKeyText).not.toContain(canaryKey);
      const invalidKeyBody = JSON.parse(invalidKeyText) as TripPlanResponse;
      expect(invalidKeyBody.degradedSources).toEqual(["tankerkoenig"]);

      // 3. Tankerkoenig HTTP 500 error path echoing the canary in upstream body
      clearHttpCache();
      vi.stubGlobal(
        "fetch",
        createFullTripFetchMock((url) => {
          if (url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")) {
            return Promise.resolve(
              new Response(`Upstream error for apikey=${canaryKey}`, { status: 500 }),
            );
          }
          return undefined;
        }),
      );
      const errorResponse = await postTrip(createTripRequest({ vehicleType: "diesel" }));
      expect(errorResponse.status).toBe(200);
      assertHeadersExclude(errorResponse, canaryKey);
      const errorText = await errorResponse.text();
      expect(errorText).not.toContain(canaryKey);
      const errorBody = JSON.parse(errorText) as TripPlanResponse;
      expect(errorBody.degradedSources).toEqual(["tankerkoenig"]);
    });
  });
});
