import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynamic as corridorDynamic, GET as getCorridor } from "@/app/api/corridor/[roadId]/route";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { ApiErrorResponse, TripPlanResponse } from "@/types/trip-plan";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";
import { assertHeadersExclude, createFullTripFetchMock } from "./trip-fixtures";

const CORRIDOR_ROUTE_PATH = path.resolve(
  import.meta.dirname,
  "../../../src/app/api/corridor/[roadId]/route.ts",
);

function createCorridorContext(roadId: string): { params: Promise<{ roadId: string }> } {
  return { params: Promise.resolve({ roadId }) };
}

describe("GET /api/corridor/[roadId]", () => {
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
    expect(corridorDynamic).toBe("force-dynamic");
  });

  it("returns 200 unified TripPlanResponse for /api/corridor/A3, /api/corridor/a3, and spaced roadId with omitted query params", async () => {
    const fixedNow = new Date("2026-11-15T18:30:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(fixedNow);

    const variants = [
      { url: "http://localhost/api/corridor/A3", param: "A3" },
      { url: "http://localhost/api/corridor/a3", param: "a3" },
      { url: "http://localhost/api/corridor/A%203", param: "A 3" },
    ];

    for (const { url, param } of variants) {
      clearHttpCache();
      const fetchMock = createFullTripFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const response = await getCorridor(new Request(url), createCorridorContext(param));

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");

      const body = (await response.json()) as TripPlanResponse;
      expect(body.route).toEqual({
        mode: "corridor",
        departureIso: fixedNow.toISOString(),
        distanceKm: 0,
        durationMinutes: 0,
        geometry: [],
        autobahnIds: ["A3"],
        waypoints: [],
        statesCrossed: [],
      });

      // Unclipped corridor Autobahn items (includes far Köln closure, Passau roadwork & EV station)
      expect(body.autobahn.roadsQueried).toEqual(["A3"]);
      expect(body.autobahn.closures.map((item) => item.id)).toEqual([
        "cl-a3-aschaffenburg",
        "cl-a3-koeln-far",
      ]);
      expect(body.autobahn.roadworks.map((item) => item.id)).toEqual([
        "rw-a3-wuerzburg",
        "rw-a3-frankfurt",
        "rw-a3-aschaffenburg-5km",
        "rw-a3-passau-far",
      ]);
      expect(body.autobahn.warnings.map((item) => item.id)).toEqual(["warn-a3-seligenstadt"]);
      expect(body.autobahn.webcams.map((item) => item.id)).toEqual([
        "cam-a3-frankfurt",
        "cam-a3-unsafe-url",
      ]);
      expect(body.autobahn.parking.map((item) => item.id)).toEqual(["park-a3-spessart"]);
      expect(body.autobahn.evStations).toHaveLength(4);
      expect(body.autobahn.degradedSources).toEqual([]);

      // Autobahn-driven intelligence summary with zero weather/alerts/holidays
      expect(body.intelligence).toEqual({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: {
          overallRisk: "high",
          reasons: ["closures_active", "warnings_active", "roadworks_active"],
        },
        degradedSources: [],
      });

      // Default vehicleType is "ev" with EV stops populated and isDemoPrices: false
      expect(body.stops.vehicleType).toBe("ev");
      expect(body.stops.isDemoPrices).toBe(false);
      expect(body.stops.fuelStops).toEqual([]);
      expect(body.stops.evStops).toHaveLength(4);
      expect(body.stops.evStops.map((stop) => stop.id)).toEqual([
        "ev-a3-passau-far",
        "ev-a3-wuerzburg-hpc",
        "ev-a3-weiskirchen-comma",
        "ev-a3-no-power",
      ]);
      expect(body.stops.degradedSources).toEqual([]);
      expect(body.degradedSources).toEqual([]);

      // Only the 6 Autobahn services for A3 are fetched; zero weather/alerts/holiday/Tankerkoenig fetches
      const calledUrls = fetchMock.mock.calls.map(([input]) => getRequestUrl(input));
      expect(calledUrls).toHaveLength(6);
      expect(
        calledUrls.every((called) =>
          called.startsWith("https://verkehr.autobahn.de/o/autobahn/A3/services/"),
        ),
      ).toBe(true);
    }
  });

  it("never reads TANKERKOENIG_API_KEY directly in the corridor route handler module", () => {
    const source = readFileSync(CORRIDOR_ROUTE_PATH, "utf8");
    expect(source).not.toContain("TANKERKOENIG_API_KEY");
    expect(source).not.toContain("process.env");
  });

  it("returns 400 VALIDATION_ERROR with field issues without calling fetch for invalid roadId, departureIso, or vehicleType", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const invalidCases: Array<{
      url: string;
      roadId: string;
      expectedPaths: string[];
      forbiddenSubstring?: string;
    }> = [
      {
        url: "http://localhost/api/corridor/B2",
        roadId: "B2",
        expectedPaths: ["roadId"],
      },
      {
        url: "http://localhost/api/corridor/invalid-road-canary",
        roadId: "invalid-road-canary",
        expectedPaths: ["roadId"],
        forbiddenSubstring: "invalid-road-canary",
      },
      {
        url: "http://localhost/api/corridor/A1234",
        roadId: "A1234",
        expectedPaths: ["roadId"],
      },
      {
        url: "http://localhost/api/corridor/",
        roadId: "   ",
        expectedPaths: ["roadId"],
      },
      {
        url: "http://localhost/api/corridor/A3?departureIso=",
        roadId: "A3",
        expectedPaths: ["departureIso"],
      },
      {
        url: "http://localhost/api/corridor/A3?departureIso=%20%20",
        roadId: "A3",
        expectedPaths: ["departureIso"],
      },
      {
        url: "http://localhost/api/corridor/A3?departureIso=2026-11-15T22:00:00",
        roadId: "A3",
        expectedPaths: ["departureIso"],
      },
      {
        url: "http://localhost/api/corridor/A3?departureIso=not-a-date-canary",
        roadId: "A3",
        expectedPaths: ["departureIso"],
        forbiddenSubstring: "not-a-date-canary",
      },
      {
        url: "http://localhost/api/corridor/A3?vehicleType=",
        roadId: "A3",
        expectedPaths: ["vehicleType"],
      },
      {
        url: "http://localhost/api/corridor/A3?vehicleType=%20",
        roadId: "A3",
        expectedPaths: ["vehicleType"],
      },
      {
        url: "http://localhost/api/corridor/A3?vehicleType=hydrogen-canary",
        roadId: "A3",
        expectedPaths: ["vehicleType"],
        forbiddenSubstring: "hydrogen-canary",
      },
      {
        url: "http://localhost/api/corridor/X1?departureIso=bad&vehicleType=bad",
        roadId: "X1",
        expectedPaths: ["roadId", "departureIso", "vehicleType"],
      },
    ];

    for (const { url, roadId, expectedPaths, forbiddenSubstring } of invalidCases) {
      const response = await getCorridor(new Request(url), createCorridorContext(roadId));
      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toContain("application/json");

      const rawBody = await response.text();
      if (forbiddenSubstring) {
        expect(rawBody).not.toContain(forbiddenSubstring);
      }

      const body = JSON.parse(rawBody) as ApiErrorResponse;
      expect(body.error.code).toBe("VALIDATION_ERROR");
      for (const expectedPath of expectedPaths) {
        expect(body.error.issues).toEqual(
          expect.arrayContaining([expect.objectContaining({ path: expectedPath })]),
        );
      }
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("normalizes three-digit Autobahn IDs like A100 and evaluates clear conditions when no events are active", async () => {
    const emptyA100Fetch = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      const serviceMatch =
        /^https:\/\/verkehr\.autobahn\.de\/o\/autobahn\/A100\/services\/(.+)$/.exec(url);
      if (serviceMatch) {
        return jsonResponse({ [serviceMatch[1]]: [] });
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", emptyA100Fetch);

    const response = await getCorridor(
      new Request("http://localhost/api/corridor/a100"),
      createCorridorContext(" a 100 "),
    );
    expect(response.status).toBe(200);

    const body = (await response.json()) as TripPlanResponse;
    expect(body.route.mode).toBe("corridor");
    expect(body.route.autobahnIds).toEqual(["A100"]);
    expect(body.autobahn.roadsQueried).toEqual(["A100"]);
    expect(body.intelligence.summary).toEqual({
      overallRisk: "low",
      reasons: ["clear_conditions"],
    });
    expect(body.stops).toEqual({
      vehicleType: "ev",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });
    expect(body.degradedSources).toEqual([]);
    expect(emptyA100Fetch).toHaveBeenCalledTimes(6);
  });

  it("evaluates the default UTC departureIso per request when omitted", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", createFullTripFetchMock());

    vi.setSystemTime(new Date("2026-11-15T18:00:00.000Z"));
    const firstResponse = await getCorridor(
      new Request("http://localhost/api/corridor/A3"),
      createCorridorContext("A3"),
    );
    const firstBody = (await firstResponse.json()) as TripPlanResponse;

    vi.setSystemTime(new Date("2026-11-15T19:15:00.000Z"));
    const secondResponse = await getCorridor(
      new Request("http://localhost/api/corridor/A3"),
      createCorridorContext("A3"),
    );
    const secondBody = (await secondResponse.json()) as TripPlanResponse;

    expect(firstBody.route.departureIso).toBe("2026-11-15T18:00:00.000Z");
    expect(secondBody.route.departureIso).toBe("2026-11-15T19:15:00.000Z");
  });

  it("accepts explicit departureIso and combustion/EV vehicleType without failing on empty corridor geometry or leaking TANKERKOENIG_API_KEY", async () => {
    const canaryKey = "tk-corridor-canary-77665544-do-not-leak";
    vi.stubEnv("TANKERKOENIG_API_KEY", canaryKey);

    for (const vehicleType of ["e10", "e5", "diesel"] as const) {
      clearHttpCache();
      const fetchMock = createFullTripFetchMock();
      vi.stubGlobal("fetch", fetchMock);

      const query = new URLSearchParams({
        departureIso: "  2026-11-15T23:00:00+01:00  ",
        vehicleType,
      });
      const response = await getCorridor(
        new Request(`http://localhost/api/corridor/A3?${query.toString()}`),
        createCorridorContext("A3"),
      );

      expect(response.status).toBe(200);
      assertHeadersExclude(response, canaryKey);
      const rawText = await response.text();
      expect(rawText).not.toContain(canaryKey);

      const body = JSON.parse(rawText) as TripPlanResponse;
      expect(body.route.mode).toBe("corridor");
      expect(body.route.departureIso).toBe("2026-11-15T22:00:00.000Z");
      expect(body.route.geometry).toEqual([]);
      expect(body.stops).toEqual({
        vehicleType,
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      });
      expect(body.degradedSources).toEqual([]);

      const calledUrls = fetchMock.mock.calls.map(([input]) => getRequestUrl(input));
      expect(calledUrls).toHaveLength(6);
      expect(calledUrls.some((url) => url.includes("tankerkoenig.de"))).toBe(false);
    }

    clearHttpCache();
    const evFetchMock = createFullTripFetchMock();
    vi.stubGlobal("fetch", evFetchMock);
    const evQuery = new URLSearchParams({
      departureIso: "2026-11-15T22:00:00Z",
      vehicleType: "ev",
    });
    const evResponse = await getCorridor(
      new Request(`http://localhost/api/corridor/A3?${evQuery.toString()}`),
      createCorridorContext("A3"),
    );
    expect(evResponse.status).toBe(200);
    assertHeadersExclude(evResponse, canaryKey);
    const evRaw = await evResponse.text();
    expect(evRaw).not.toContain(canaryKey);
    const evBody = JSON.parse(evRaw) as TripPlanResponse;
    expect(evBody.route.departureIso).toBe("2026-11-15T22:00:00.000Z");
    expect(evBody.stops.vehicleType).toBe("ev");
    expect(evBody.stops.isDemoPrices).toBe(false);
    expect(evBody.stops.fuelStops).toEqual([]);
    expect(evBody.stops.evStops).toHaveLength(4);
  });

  it("degrades gracefully on partial Autobahn sub-service HTTP 500 and failure while returning healthy sibling services", async () => {
    vi.stubGlobal(
      "fetch",
      createFullTripFetchMock((url) => {
        if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/closure") {
          return Promise.resolve(new Response("Closure Service Error", { status: 500 }));
        }
        if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam") {
          return Promise.reject(new TypeError("network down"));
        }
        return undefined;
      }),
    );

    const response = await getCorridor(
      new Request("http://localhost/api/corridor/A3"),
      createCorridorContext("A3"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");

    const rawText = await response.text();
    expect(rawText).not.toContain("Closure Service Error");
    expect(rawText).not.toContain("network down");

    const body = JSON.parse(rawText) as TripPlanResponse;
    expect(body.autobahn.closures).toEqual([]);
    expect(body.autobahn.webcams).toEqual([]);
    expect(body.autobahn.roadworks).toHaveLength(4);
    expect(body.autobahn.warnings).toHaveLength(1);
    expect(body.autobahn.parking).toHaveLength(1);
    expect(body.autobahn.evStations).toHaveLength(4);
    expect(body.stops.evStops).toHaveLength(4);
    expect(body.intelligence.summary).toEqual({
      overallRisk: "moderate",
      reasons: ["warnings_active", "roadworks_active"],
    });
    expect(body.degradedSources).toEqual(["A3:closure", "A3:webcam"]);
  });

  it("degrades gracefully on an 8-second Autobahn sub-service timeout with zero leaked timers", async () => {
    vi.useFakeTimers();
    const hanging = createHangingFetch();
    vi.stubGlobal(
      "fetch",
      createFullTripFetchMock((url, init) => {
        if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam") {
          return hanging(url, init);
        }
        return undefined;
      }),
    );

    const responsePromise = getCorridor(
      new Request("http://localhost/api/corridor/A3"),
      createCorridorContext("A3"),
    );

    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const response = await responsePromise;

    expect(vi.getTimerCount()).toBe(0);
    expect(response.status).toBe(200);

    const body = (await response.json()) as TripPlanResponse;
    expect(body.autobahn.webcams).toEqual([]);
    expect(body.autobahn.closures).toHaveLength(2);
    expect(body.autobahn.roadworks).toHaveLength(4);
    expect(body.autobahn.warnings).toHaveLength(1);
    expect(body.autobahn.parking).toHaveLength(1);
    expect(body.autobahn.evStations).toHaveLength(4);
    expect(body.stops.evStops).toHaveLength(4);
    expect(body.degradedSources).toEqual(["A3:webcam"]);
  });
});
