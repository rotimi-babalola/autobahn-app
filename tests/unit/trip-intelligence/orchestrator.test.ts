import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
import { getTripIntelligence } from "@/modules/trip-intelligence";
import feiertageBy2026Fixture from "../../fixtures/holidays/feiertage-by-2026.json";
import feiertageHe2026Fixture from "../../fixtures/holidays/feiertage-he-2026.json";
import schulferienBy2026Fixture from "../../fixtures/holidays/schulferien-by-2026.json";
import schulferienHe2026Fixture from "../../fixtures/holidays/schulferien-he-2026.json";
import brightskyAlertsFixture from "../../fixtures/weather-alerts/brightsky-alerts-dwd.json";
import brightskyWeatherFixture from "../../fixtures/weather-alerts/brightsky-weather-hourly.json";
import ninaLhpFixture from "../../fixtures/weather-alerts/nina-lhp-mapdata.json";
import ninaMowasFixture from "../../fixtures/weather-alerts/nina-mowas-mapdata.json";
import ninaPoliceFixture from "../../fixtures/weather-alerts/nina-police-mapdata.json";
import ninaWarningFarFixture from "../../fixtures/weather-alerts/nina-warning-far-same-state.geojson.json";
import ninaWarningNearFixture from "../../fixtures/weather-alerts/nina-warning-near-route.geojson.json";
import ninaWarningOnRouteFixture from "../../fixtures/weather-alerts/nina-warning-on-route.geojson.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";

function createOrchestratorWaypoints(baseIso = "2026-11-15T22:00:00.000Z"): RouteWaypoint[] {
  const baseMs = Date.parse(baseIso);
  return [
    {
      point: { lat: 50.05, lon: 8.57 },
      distanceFromStartKm: 0,
      etaIso: new Date(baseMs).toISOString(),
      state: "HE",
    },
    {
      point: { lat: 49.99, lon: 9.15 },
      distanceFromStartKm: 55,
      etaIso: new Date(baseMs + 45 * 60 * 1000).toISOString(),
      state: "BY",
    },
    {
      point: { lat: 49.76, lon: 9.95 },
      distanceFromStartKm: 118,
      etaIso: new Date(baseMs + 95 * 60 * 1000).toISOString(),
      state: "BY",
    },
  ];
}

function createOrchestratorRoute(overrides?: Partial<RouteContext>): RouteContext {
  const departureIso = overrides?.departureIso ?? "2026-11-15T22:00:00.000Z";
  const waypoints = overrides?.waypoints ?? createOrchestratorWaypoints(departureIso);
  return {
    mode: "trip",
    departureIso,
    distanceKm: 118,
    durationMinutes: 95,
    geometry: waypoints.map((wp) => wp.point),
    autobahnIds: ["A3"],
    waypoints,
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function createFullIntelligenceFetchMock() {
  const geojsonById: Record<string, unknown> = {
    "mow.DE-BY-WUE-SE007-20261115-001": ninaWarningOnRouteFixture,
    "mow.DE-BY-PA-SE009-20261115-002": ninaWarningFarFixture,
    "mow.GENERIC-PROXIMITY-20261115-006": ninaWarningNearFixture,
    "lhp.DE-HE-MAIN-20261115-001": ninaWarningNearFixture,
    "pol.DE-BY-WUE-20261115-002": ninaWarningOnRouteFixture,
  };

  return vi.fn<typeof fetch>(async (input) => {
    const url = getRequestUrl(input);

    if (url.startsWith("https://api.brightsky.dev/weather")) {
      return jsonResponse(brightskyWeatherFixture);
    }
    if (url.startsWith("https://api.brightsky.dev/alerts")) {
      return jsonResponse(brightskyAlertsFixture);
    }
    if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
      return jsonResponse(ninaMowasFixture);
    }
    if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
      return jsonResponse(ninaLhpFixture);
    }
    if (url === "https://warnung.bund.de/api31/police/mapData.json") {
      return jsonResponse(ninaPoliceFixture);
    }

    const warningPrefix = "https://warnung.bund.de/api31/warnings/";
    if (url.startsWith(warningPrefix) && url.endsWith(".geojson")) {
      const id = decodeURIComponent(url.slice(warningPrefix.length, -".geojson".length));
      if (Object.hasOwn(geojsonById, id)) {
        return jsonResponse(geojsonById[id]);
      }
    }

    const parsed = new URL(url);
    if (parsed.origin === "https://feiertage-api.de" && parsed.pathname === "/api/") {
      const land = parsed.searchParams.get("nur_land");
      if (land === "BY") {
        return jsonResponse(feiertageBy2026Fixture);
      }
      if (land === "HE") {
        return jsonResponse(feiertageHe2026Fixture);
      }
    }

    if (parsed.origin === "https://www.mehr-schulferien.de") {
      if (parsed.pathname === "/api/v2.1/federal-states/bayern/periods") {
        return jsonResponse(schulferienBy2026Fixture);
      }
      if (parsed.pathname === "/api/v2.1/federal-states/hessen/periods") {
        return jsonResponse(schulferienHe2026Fixture);
      }
    }

    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

describe("getTripIntelligence (unified orchestrator)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("composes weather, official alerts, holiday advisories, and autobahnStats into a deterministic TripIntelligenceResult", async () => {
    const fetchMock = createFullIntelligenceFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    // 2026-11-15T22:00Z matches weather/alert fixtures; with autobahnStats closures + roadworks + warnings
    const withStats = await getTripIntelligence(createOrchestratorRoute(), {
      closuresCount: 1,
      roadworksCount: 4,
      warningsCount: 2,
    });

    expect(withStats.degradedSources).toEqual([]);
    expect(withStats.weatherAlongRoute).toHaveLength(3);
    expect(withStats.alerts).toHaveLength(6);
    expect(withStats.holidayAdvisories).toEqual([]);
    expect(withStats.summary).toEqual({
      overallRisk: "high",
      reasons: [
        "closures_active",
        "alert_extreme",
        "alert_severe",
        "weather_ice_risk",
        "weather_heavy_rain",
        "weather_strong_wind",
        "weather_low_visibility",
        "alert_moderate",
        "warnings_active",
        "roadworks_active",
      ],
    });

    // Without autobahnStats on a Brückentag date (2026-05-15 -> Christi Himmelfahrt bridge day high)
    clearHttpCache();
    const holidayOnlyFetch = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/weather")) {
        return Promise.resolve(
          jsonResponse({
            weather: [
              {
                timestamp: "2026-05-15T08:00:00+00:00",
                temperature: 18,
                precipitation: 0,
                wind_speed: 12,
                visibility: 10_000,
                condition: "dry",
                icon: "clear-day",
              },
            ],
          }),
        );
      }
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(jsonResponse({ alerts: [] }));
      }
      if (url.startsWith("https://warnung.bund.de/")) {
        return Promise.resolve(jsonResponse([]));
      }
      return createFullIntelligenceFetchMock()(input, init);
    });
    vi.stubGlobal("fetch", holidayOnlyFetch);

    const bridgeDayResult = await getTripIntelligence(
      createOrchestratorRoute({ departureIso: "2026-05-15T08:00:00.000Z" }),
    );
    expect(bridgeDayResult.degradedSources).toEqual([]);
    expect(bridgeDayResult.holidayAdvisories).toHaveLength(2);
    expect(bridgeDayResult.summary).toEqual({
      overallRisk: "high",
      reasons: ["holiday_bridge_day"],
    });
  });

  it("handles empty corridor routes cleanly with zero upstream fetches and low risk", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getTripIntelligence(
      createOrchestratorRoute({
        mode: "corridor",
        waypoints: [],
        geometry: [],
        statesCrossed: [],
      }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      weatherAlongRoute: [],
      alerts: [],
      holidayAdvisories: [],
      summary: {
        overallRisk: "low",
        reasons: ["clear_conditions"],
      },
      degradedSources: [],
    });
  });

  it("isolates single-source degradation for holidays, nina, or brightsky while retaining healthy sibling outputs", async () => {
    const baseMock = createFullIntelligenceFetchMock();

    // 1. Holidays down only
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        if (url.includes("feiertage-api.de") || url.includes("mehr-schulferien.de")) {
          return Promise.resolve(new Response("Unavailable", { status: 503 }));
        }
        return baseMock(input, init);
      }),
    );
    const holidaysDown = await getTripIntelligence(createOrchestratorRoute());
    expect(holidaysDown.degradedSources).toEqual(["holidays"]);
    expect(holidaysDown.weatherAlongRoute).toHaveLength(3);
    expect(holidaysDown.alerts).toHaveLength(6);
    expect(holidaysDown.holidayAdvisories).toEqual([]);

    // 2. NINA timeout on a Brückentag date (2026-05-15) still returns weather and holiday advisories intact
    clearHttpCache();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-15T08:00:00.000Z"));
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        if (url.startsWith("https://warnung.bund.de/")) {
          return createHangingFetch()(input, init);
        }
        if (url.startsWith("https://api.brightsky.dev/weather")) {
          return Promise.resolve(
            jsonResponse({
              weather: [
                {
                  timestamp: "2026-05-15T08:00:00+00:00",
                  temperature: 17,
                  precipitation: 0,
                  wind_speed: 14,
                  visibility: 10_000,
                  condition: "dry",
                  icon: "clear-day",
                },
              ],
            }),
          );
        }
        return baseMock(input, init);
      }),
    );
    const ninaTimeoutPromise = getTripIntelligence(
      createOrchestratorRoute({ departureIso: "2026-05-15T08:00:00.000Z" }),
    );
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const ninaDown = await ninaTimeoutPromise;
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    expect(ninaDown.degradedSources).toEqual(["nina"]);
    expect(ninaDown.weatherAlongRoute).toHaveLength(3);
    expect(ninaDown.holidayAdvisories).toHaveLength(2);
    expect(ninaDown.holidayAdvisories.every((h) => h.kind === "bridge_day_window")).toBe(true);
    expect(ninaDown.alerts.every((a) => a.source === "dwd")).toBe(true);
    expect(ninaDown.alerts.length).toBeGreaterThan(0);

    // 3. Bright Sky down across BOTH weather and alerts -> deduplicated single "brightsky"
    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        if (url.startsWith("https://api.brightsky.dev/")) {
          return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
        }
        return baseMock(input, init);
      }),
    );
    const brightSkyDown = await getTripIntelligence(createOrchestratorRoute());
    expect(brightSkyDown.degradedSources).toEqual(["brightsky"]);
    expect(brightSkyDown.weatherAlongRoute).toEqual([]);
    expect(brightSkyDown.alerts.every((a) => a.source !== "dwd")).toBe(true);
    expect(brightSkyDown.alerts.length).toBeGreaterThan(0);
  });

  it("consolidates simultaneous multi-source failures in canonical order with zero leaked timers and recovers immediately on retry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const baseMock = createFullIntelligenceFetchMock();
    let outageActive = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (outageActive) {
        if (url.startsWith("https://api.brightsky.dev/")) {
          return Promise.resolve(new Response("Bright Sky Down", { status: 500 }));
        }
        if (url.startsWith("https://warnung.bund.de/")) {
          return createHangingFetch()(input, init);
        }
        if (url.includes("feiertage-api.de") || url.includes("mehr-schulferien.de")) {
          return Promise.resolve(new Response("Holiday API Down", { status: 500 }));
        }
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createOrchestratorRoute();
    const failedPromise = getTripIntelligence(route, {
      closuresCount: 0,
      roadworksCount: 0,
      warningsCount: 0,
    });
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const failedResult = await failedPromise;

    expect(vi.getTimerCount()).toBe(0);
    expect(failedResult).toEqual({
      weatherAlongRoute: [],
      alerts: [],
      holidayAdvisories: [],
      summary: {
        overallRisk: "low",
        reasons: ["clear_conditions"],
      },
      degradedSources: ["brightsky", "nina", "holidays"],
    });

    // Immediate retry recovers completely because upstream failures are never cached
    outageActive = false;
    const recoveredResult = await getTripIntelligence(route);
    expect(recoveredResult.degradedSources).toEqual([]);
    expect(recoveredResult.weatherAlongRoute).toHaveLength(3);
    expect(recoveredResult.alerts).toHaveLength(6);
    expect(recoveredResult.summary.overallRisk).toBe("high");
  });

  it("executes weather, alerts, and holidays concurrently within a single timeout window when all three hang", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const hangingFetch = vi.fn<typeof fetch>(createHangingFetch());
    vi.stubGlobal("fetch", hangingFetch);

    const startedAt = Date.now();
    const pending = getTripIntelligence(createOrchestratorRoute());
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const result = await pending;
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBe(DEFAULT_HTTP_TIMEOUT_MS);
    expect(vi.getTimerCount()).toBe(0);
    expect(result).toEqual({
      weatherAlongRoute: [],
      alerts: [],
      holidayAdvisories: [],
      summary: {
        overallRisk: "low",
        reasons: ["clear_conditions"],
      },
      degradedSources: ["brightsky", "nina", "holidays"],
    });
  });
});
