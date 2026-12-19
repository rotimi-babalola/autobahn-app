import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynamic as tripDynamic, POST as postTrip } from "@/app/api/trip/route";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { ApiErrorResponse, TripPlanResponse } from "@/types/trip-plan";
import tankerkoenigInvalidKeyFixture from "../../fixtures/tankerkoenig/list-error-invalid-key.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";
import { expectSanitized503 } from "./helpers";
import {
  assertHeadersExclude,
  createClearIntelligenceOverride,
  createFullTripFetchMock,
  createTripRequest,
  DEFAULT_TRIP_DEPARTURE_ISO,
} from "./trip-fixtures";

const TRIP_ROUTE_PATH = path.resolve(import.meta.dirname, "../../../src/app/api/trip/route.ts");

describe("POST /api/trip", () => {
  beforeEach(() => {
    clearHttpCache();
    vi.stubEnv("OSRM_BASE_URL", "");
    vi.stubEnv("TANKERKOENIG_API_KEY", "");
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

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

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("OSRM Down", { status: 503 })),
    );
    const outageResponse = await postTrip(createTripRequest());
    await expectSanitized503(outageResponse, ["router.project-osrm.org", "OSRM Down"]);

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

  it("starts Autobahn, Intelligence, and Tankerkoenig concurrently for combustion trips and resolves simultaneous 8s timeouts in a single 8000ms window", async () => {
    // Part A: deferred fetch mocks prove all three groups start before any resolves
    let releaseAutobahn!: () => void;
    let releaseIntelligence!: () => void;
    let releaseTankerkoenig!: () => void;
    const autobahnGate = new Promise<void>((resolve) => {
      releaseAutobahn = resolve;
    });
    const intelligenceGate = new Promise<void>((resolve) => {
      releaseIntelligence = resolve;
    });
    const tankerkoenigGate = new Promise<void>((resolve) => {
      releaseTankerkoenig = resolve;
    });

    let autobahnStarted = false;
    let intelligenceStarted = false;
    let tankerkoenigStarted = false;
    let allThreeStartedConcurrently = false;

    const checkConcurrency = () => {
      if (autobahnStarted && intelligenceStarted && tankerkoenigStarted) {
        allThreeStartedConcurrently = true;
      }
    };

    const baseFetch = createFullTripFetchMock();
    const concurrentFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://verkehr.autobahn.de/o/autobahn/A3/services/")) {
        autobahnStarted = true;
        checkConcurrency();
        await autobahnGate;
      }
      if (url.startsWith("https://api.brightsky.dev/weather")) {
        intelligenceStarted = true;
        checkConcurrency();
        await intelligenceGate;
      }
      if (url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")) {
        tankerkoenigStarted = true;
        checkConcurrency();
        await tankerkoenigGate;
      }
      return baseFetch(input, init);
    });
    vi.stubGlobal("fetch", concurrentFetch);

    const pendingDeferred = postTrip(createTripRequest({ vehicleType: "e10" }));
    await vi.waitFor(() => {
      expect(autobahnStarted).toBe(true);
      expect(intelligenceStarted).toBe(true);
      expect(tankerkoenigStarted).toBe(true);
    });
    expect(allThreeStartedConcurrently).toBe(true);

    releaseAutobahn();
    releaseIntelligence();
    releaseTankerkoenig();
    const deferredResponse = await pendingDeferred;
    expect(deferredResponse.status).toBe(200);

    // Part B: simultaneous 8s timeouts across autobahn + intelligence + tankerkoenig complete in ONE 8000ms window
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
          url.includes("mehr-schulferien.de") ||
          url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")
        ) {
          return hanging(url, init);
        }
        return undefined;
      }),
    );

    const startedAt = Date.now();
    const timeoutPromise = postTrip(createTripRequest({ vehicleType: "e10" }));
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
      "tankerkoenig",
    ]);
  });

  it("starts getAutobahnFeed and getTripIntelligence concurrently for EV trips and resolves simultaneous 8s timeouts in a single 8000ms window with zero leaked timers", async () => {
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
    expect(body.autobahn.closures).toHaveLength(1);
    expect(body.autobahn.roadworks).toHaveLength(3);
    expect(body.autobahn.warnings).toHaveLength(1);
    expect(body.autobahn.parking).toHaveLength(1);
    expect(body.autobahn.evStations).toHaveLength(3);
    expect(body.autobahn.webcams).toEqual([]);
    expect(body.intelligence.summary).toEqual({
      overallRisk: "high",
      reasons: ["closures_active", "warnings_active", "roadworks_active"],
    });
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

    const successFetch = createFullTripFetchMock();
    vi.stubGlobal("fetch", successFetch);
    const successResponse = await postTrip(createTripRequest({ vehicleType: "e10" }));
    expect(successResponse.status).toBe(200);
    assertHeadersExclude(successResponse, canaryKey);
    const successText = await successResponse.text();
    expect(successText).not.toContain(canaryKey);
    const successBody = JSON.parse(successText) as TripPlanResponse;
    expect(successBody.stops.isDemoPrices).toBe(false);
    expect(
      successFetch.mock.calls.some(([input]) => getRequestUrl(input).includes(canaryKey)),
    ).toBe(true);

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
