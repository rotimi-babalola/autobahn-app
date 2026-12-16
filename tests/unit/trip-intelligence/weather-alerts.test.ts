import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
import type {
  HolidayAdvisory,
  OfficialAlert,
  RiskLevel,
  TripIntelligenceResult,
  WeatherSegment,
} from "@/modules/trip-intelligence/types";
import { getOfficialAlerts } from "@/modules/trip-intelligence/alerts";
import { evaluateWeatherHazards, getRouteWeather } from "@/modules/trip-intelligence/weather";
import brightskyAlertsFixture from "../../fixtures/weather-alerts/brightsky-alerts-dwd.json";
import brightskyWeatherFixture from "../../fixtures/weather-alerts/brightsky-weather-hourly.json";
import ninaLhpFixture from "../../fixtures/weather-alerts/nina-lhp-mapdata.json";
import ninaMowasFixture from "../../fixtures/weather-alerts/nina-mowas-mapdata.json";
import ninaPoliceFixture from "../../fixtures/weather-alerts/nina-police-mapdata.json";
import ninaWarningFarFixture from "../../fixtures/weather-alerts/nina-warning-far-same-state.geojson.json";
import ninaWarningNearFixture from "../../fixtures/weather-alerts/nina-warning-near-route.geojson.json";
import ninaWarningOnRouteFixture from "../../fixtures/weather-alerts/nina-warning-on-route.geojson.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

function getRequestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function createWaypoints(count: number, baseIso = "2026-11-15T22:00:00.000Z"): RouteWaypoint[] {
  const baseMs = Date.parse(baseIso);
  return Array.from({ length: count }, (_, index) => ({
    point: {
      lat: Number((48.1 + index * 0.45).toFixed(3)),
      lon: Number((11.5 - index * 0.15).toFixed(3)),
    },
    distanceFromStartKm: index * 50,
    etaIso: new Date(baseMs + index * 30 * 60 * 1000).toISOString(),
    state: index < count / 2 ? "BY" : "HE",
  }));
}

function createTripRoute(overrides?: Partial<RouteContext>): RouteContext {
  const waypoints = createWaypoints(3);
  return {
    mode: "trip",
    departureIso: "2026-11-15T22:00:00.000Z",
    distanceKm: 100,
    durationMinutes: 60,
    geometry: waypoints.map((wp) => wp.point),
    autobahnIds: ["A3"],
    waypoints,
    statesCrossed: ["BY", "HE"],
    ...overrides,
  };
}

describe("trip-intelligence weather hazards", () => {
  it("exports the boundary contract types and evaluates exact thresholds with null safety", () => {
    // Compile-time check for boundary contract types
    const risk: RiskLevel = "moderate";
    const sampleAdvisory: HolidayAdvisory = {
      state: "BY",
      kind: "public_holiday",
      name: "Tag der Deutschen Einheit",
      startDate: "2026-10-03",
      endDate: "2026-10-03",
      congestionRisk: risk,
    };
    const sampleAlert: OfficialAlert = {
      id: "dwd-1",
      source: "dwd",
      severity: "severe",
      headline: "Amtliche Unwetterwarnung",
    };
    const sampleSegment: WeatherSegment = {
      waypointIndex: 0,
      point: { lat: 48.137, lon: 11.576 },
      etaIso: "2026-11-15T08:00:00.000Z",
      temperatureC: 1,
      precipitationMm: 0.2,
      windSpeedKmh: 20,
      visibilityM: 10_000,
      condition: "rain",
      icon: "rain",
      hazards: ["ice_risk"],
    };
    const sampleResult: TripIntelligenceResult = {
      weatherAlongRoute: [sampleSegment],
      alerts: [sampleAlert],
      holidayAdvisories: [sampleAdvisory],
      summary: { overallRisk: risk, reasons: [] },
      degradedSources: [],
    };
    expect(sampleResult.summary.overallRisk).toBe("moderate");

    // ice_risk: temperatureC <= 1 AND (precipitationMm > 0 || condition === "snow" || condition === "sleet")
    expect(
      evaluateWeatherHazards({
        temperatureC: 1,
        precipitationMm: 0.1,
        windSpeedKmh: 15,
        visibilityM: 5000,
        condition: "rain",
      }),
    ).toEqual(["ice_risk"]);

    expect(
      evaluateWeatherHazards({
        temperatureC: 0,
        precipitationMm: 0,
        windSpeedKmh: 10,
        visibilityM: 2000,
        condition: "snow",
      }),
    ).toEqual(["ice_risk"]);

    expect(
      evaluateWeatherHazards({
        temperatureC: -2,
        precipitationMm: null,
        windSpeedKmh: 10,
        visibilityM: 2000,
        condition: " SLEET ",
      }),
    ).toEqual(["ice_risk"]);

    // Dry freezing weather or temp > 1 must NOT trigger ice_risk
    expect(
      evaluateWeatherHazards({
        temperatureC: -3,
        precipitationMm: 0,
        windSpeedKmh: 10,
        visibilityM: 10_000,
        condition: "dry",
      }),
    ).toEqual([]);

    expect(
      evaluateWeatherHazards({
        temperatureC: 1.1,
        precipitationMm: 2,
        windSpeedKmh: 10,
        visibilityM: 10_000,
        condition: "snow",
      }),
    ).toEqual([]);

    // heavy_rain: precipitationMm >= 4
    expect(
      evaluateWeatherHazards({
        temperatureC: 12,
        precipitationMm: 4,
        windSpeedKmh: 20,
        visibilityM: 4000,
        condition: "rain",
      }),
    ).toEqual(["heavy_rain"]);

    expect(
      evaluateWeatherHazards({
        temperatureC: 12,
        precipitationMm: 3.9,
        windSpeedKmh: 20,
        visibilityM: 4000,
        condition: "rain",
      }),
    ).toEqual([]);

    // strong_wind: windSpeedKmh >= 60
    expect(
      evaluateWeatherHazards({
        temperatureC: 15,
        precipitationMm: 0,
        windSpeedKmh: 60,
        visibilityM: 10_000,
        condition: "dry",
      }),
    ).toEqual(["strong_wind"]);

    expect(
      evaluateWeatherHazards({
        temperatureC: 15,
        precipitationMm: 0,
        windSpeedKmh: 59.9,
        visibilityM: 10_000,
        condition: "dry",
      }),
    ).toEqual([]);

    // low_visibility: visibilityM !== null && visibilityM < 500
    expect(
      evaluateWeatherHazards({
        temperatureC: 10,
        precipitationMm: 0,
        windSpeedKmh: 5,
        visibilityM: 499,
        condition: "fog",
      }),
    ).toEqual(["low_visibility"]);

    expect(
      evaluateWeatherHazards({
        temperatureC: 10,
        precipitationMm: 0,
        windSpeedKmh: 5,
        visibilityM: 500,
        condition: "fog",
      }),
    ).toEqual([]);

    // Null / non-finite measurements never coerce to 0 and falsely fire hazards
    expect(
      evaluateWeatherHazards({
        temperatureC: null,
        precipitationMm: null,
        windSpeedKmh: null,
        visibilityM: null,
        condition: "snow",
      }),
    ).toEqual([]);

    expect(
      evaluateWeatherHazards({
        temperatureC: Number.NaN,
        precipitationMm: Number.POSITIVE_INFINITY,
        windSpeedKmh: Number.POSITIVE_INFINITY,
        visibilityM: Number.NaN,
        condition: "rain",
      }),
    ).toEqual([]);

    // Compounding hazards preserve canonical order
    expect(
      evaluateWeatherHazards({
        temperatureC: 0.5,
        precipitationMm: 5.5,
        windSpeedKmh: 72,
        visibilityM: 250,
        condition: "sleet",
      }),
    ).toEqual(["ice_risk", "heavy_rain", "strong_wind", "low_visibility"]);
  });
});

describe("getRouteWeather (Bright Sky ETA-aligned hourly weather)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns empty weather segments with zero fetch calls when route.waypoints is empty", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getRouteWeather(createTripRoute({ mode: "corridor", waypoints: [] }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ weatherAlongRoute: [], degradedSources: [] });
  });

  it("samples at most 6 evenly spaced waypoints (always start and end) and selects closest hourly forecast across midnight", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(brightskyWeatherFixture));
    vi.stubGlobal("fetch", fetchMock);

    // 12 waypoints -> evenly sampled indices [0, 2, 4, 7, 9, 11] (always includes 0 and 11)
    const waypoints = createWaypoints(12, "2026-11-15T22:10:00.000Z");
    // Override specific ETAs to test exact closest-hour and cross-midnight matching
    waypoints[0] = { ...waypoints[0], etaIso: "2026-11-15T22:15:00.000Z" }; // closest to 22:00
    waypoints[2] = { ...waypoints[2], etaIso: "2026-11-15T23:20:00.000Z" }; // closest to 23:00 (sleet + ice_risk)
    waypoints[4] = { ...waypoints[4], etaIso: "2026-11-15T23:45:00.000Z" }; // crosses midnight -> closest to 00:00 (heavy_rain, strong_wind, low_visibility)
    waypoints[7] = { ...waypoints[7], etaIso: "2026-11-16T00:30:00.000Z" }; // exact tie 00:00 vs 01:00 -> earlier (00:00)
    waypoints[9] = { ...waypoints[9], etaIso: "2026-11-16T00:50:00.000Z" }; // closest to 01:00 (null condition -> fallback from icon)
    waypoints[11] = { ...waypoints[11], etaIso: "2026-11-16T01:10:00.000Z" }; // closest to 01:00

    const route = createTripRoute({ waypoints });
    const result = await getRouteWeather(route);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(result.degradedSources).toEqual([]);
    expect(result.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 2, 4, 7, 9, 11]);

    // Verify URL shape uses Bright Sky weather endpoint with units=dwd and bracketed ISO date/last_date
    const firstUrl = new URL(getRequestUrl(fetchMock.mock.calls[0][0]));
    expect(firstUrl.origin + firstUrl.pathname).toBe("https://api.brightsky.dev/weather");
    expect(firstUrl.searchParams.get("units")).toBe("dwd");
    expect(firstUrl.searchParams.get("lat")).toBe(String(waypoints[0].point.lat));
    expect(firstUrl.searchParams.get("lon")).toBe(String(waypoints[0].point.lon));
    expect(firstUrl.searchParams.get("date")).toBe("2026-11-15T21:00:00.000Z");
    expect(firstUrl.searchParams.get("last_date")).toBe("2026-11-16T00:00:00.000Z");

    // Waypoint 0 -> 22:00 dry clear
    expect(result.weatherAlongRoute[0]).toEqual({
      waypointIndex: 0,
      point: waypoints[0].point,
      etaIso: waypoints[0].etaIso,
      temperatureC: 4.2,
      precipitationMm: 0,
      windSpeedKmh: 18.5,
      visibilityM: 12_000,
      condition: "dry",
      icon: "clear-night",
      hazards: [],
    });

    // Waypoint 2 -> 23:00 sleet + ice_risk
    expect(result.weatherAlongRoute[1]).toMatchObject({
      waypointIndex: 2,
      temperatureC: 0.8,
      precipitationMm: 0.6,
      condition: "sleet",
      hazards: ["ice_risk"],
    });

    // Waypoint 4 (23:45) -> crosses midnight to 00:00 rain with 3 hazards
    expect(result.weatherAlongRoute[2]).toMatchObject({
      waypointIndex: 4,
      temperatureC: 2.4,
      precipitationMm: 5.2,
      windSpeedKmh: 64,
      visibilityM: 420,
      condition: "rain",
      hazards: ["heavy_rain", "strong_wind", "low_visibility"],
    });

    // Waypoint 7 (00:30 exact midpoint) -> deterministic tie-breaker selects earlier 00:00 record
    expect(result.weatherAlongRoute[3]).toMatchObject({
      waypointIndex: 7,
      temperatureC: 2.4,
      hazards: ["heavy_rain", "strong_wind", "low_visibility"],
    });

    // Waypoint 9 (00:50) -> 01:00 record with null condition derives "cloudy" from partly-cloudy-night icon, null visibility does not fire low_visibility
    expect(result.weatherAlongRoute[4]).toMatchObject({
      waypointIndex: 9,
      temperatureC: 3.1,
      visibilityM: null,
      condition: "cloudy",
      icon: "partly-cloudy-night",
      hazards: [],
    });

    // Exact 6-waypoint boundary preserves all 6 waypoints without dropping or duplicating any
    clearHttpCache();
    fetchMock.mockClear();
    const sixWaypoints = createWaypoints(6, "2026-11-15T22:00:00.000Z");
    const sixResult = await getRouteWeather(createTripRoute({ waypoints: sixWaypoints }));
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(sixResult.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("caches Bright Sky weather responses for 10 minutes (600s) and refetches after TTL expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(brightskyWeatherFixture));
    vi.stubGlobal("fetch", fetchMock);

    const route = createTripRoute({ waypoints: createWaypoints(2) });

    await getRouteWeather(route);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(599_000);
    await getRouteWeather(route);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_000);
    await getRouteWeather(route);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("degrades gracefully per waypoint on HTTP 500, 8s timeout, invalid envelope, and empty weather array without caching failures", async () => {
    vi.useFakeTimers();

    let failedAttempts = 0;
    let timeoutAttempts = 0;
    let invalidEnvelopeAttempts = 0;
    let emptyWeatherAttempts = 0;

    const waypoints = createWaypoints(5);
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = new URL(getRequestUrl(input));
      const lat = Number(url.searchParams.get("lat"));

      if (lat === waypoints[1].point.lat) {
        failedAttempts += 1;
        if (failedAttempts === 1) {
          return Promise.resolve(new Response("Upstream error", { status: 500 }));
        }
      }

      if (lat === waypoints[2].point.lat) {
        timeoutAttempts += 1;
        if (timeoutAttempts === 1) {
          return createHangingFetch()(input, init);
        }
      }

      if (lat === waypoints[3].point.lat) {
        invalidEnvelopeAttempts += 1;
        if (invalidEnvelopeAttempts === 1) {
          return Promise.resolve(jsonResponse({ unexpected: [] }));
        }
      }

      if (lat === waypoints[4].point.lat) {
        emptyWeatherAttempts += 1;
        if (emptyWeatherAttempts === 1) {
          return Promise.resolve(jsonResponse({ weather: [] }));
        }
      }

      return Promise.resolve(jsonResponse(brightskyWeatherFixture));
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createTripRoute({ waypoints });
    const firstPromise = getRouteWeather(route);
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const firstResult = await firstPromise;

    expect(vi.getTimerCount()).toBe(0);
    expect(firstResult.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0]);
    expect(firstResult.degradedSources).toEqual(["brightsky"]);

    // Immediate retry: waypoint 0 stays cached, failed waypoints 1-4 retry and recover
    const retryResult = await getRouteWeather(route);
    expect(retryResult.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(retryResult.degradedSources).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });
});

const A3_FRANKFURT_WUERZBURG_WAYPOINTS: RouteWaypoint[] = [
  {
    point: { lat: 50.05, lon: 8.57 },
    distanceFromStartKm: 0,
    etaIso: "2026-11-15T22:00:00.000Z",
    state: "HE",
  },
  {
    point: { lat: 49.99, lon: 9.15 },
    distanceFromStartKm: 55,
    etaIso: "2026-11-15T22:35:00.000Z",
    state: "BY",
  },
  {
    point: { lat: 49.76, lon: 9.95 },
    distanceFromStartKm: 118,
    etaIso: "2026-11-15T23:15:00.000Z",
    state: "BY",
  },
];

function createA3AlertsRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-11-15T22:00:00.000Z",
    distanceKm: 118,
    durationMinutes: 75,
    geometry: A3_FRANKFURT_WUERZBURG_WAYPOINTS.map((wp) => wp.point),
    autobahnIds: ["A3"],
    waypoints: A3_FRANKFURT_WUERZBURG_WAYPOINTS,
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function createAlertsFetchMock() {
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

    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

describe("getOfficialAlerts (Bright Sky DWD + NINA MOWAS/LHP/Police)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns empty alerts with zero fetch calls when route has no waypoints, geometry, or statesCrossed", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(
      createA3AlertsRoute({ mode: "corridor", waypoints: [], geometry: [], statesCrossed: [] }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ alerts: [], degradedSources: [] });
  });

  it("fetches DWD and NINA alerts, selectively downloads GeoJSON only for state/proximity candidates, filters distant alerts, deduplicates, and sorts by severity", async () => {
    const fetchMock = createAlertsFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    expect(result.degradedSources).toEqual([]);

    // Verify selective GeoJSON fetching: unrelated states (SH, BE), Cancel, and expired alerts NEVER triggered .geojson requests
    const calledUrls = fetchMock.mock.calls.map((call) => getRequestUrl(call[0]));
    const geojsonUrls = calledUrls.filter((u) => u.includes("/api31/warnings/"));
    expect(geojsonUrls.sort()).toEqual([
      "https://warnung.bund.de/api31/warnings/lhp.DE-HE-MAIN-20261115-001.geojson",
      "https://warnung.bund.de/api31/warnings/mow.DE-BY-PA-SE009-20261115-002.geojson",
      "https://warnung.bund.de/api31/warnings/mow.DE-BY-WUE-SE007-20261115-001.geojson",
      "https://warnung.bund.de/api31/warnings/mow.GENERIC-PROXIMITY-20261115-006.geojson",
      "https://warnung.bund.de/api31/warnings/pol.DE-BY-WUE-20261115-002.geojson",
    ]);

    // Expected retained alerts sorted by severity desc (extreme -> severe -> moderate -> minor), then source, then id:
    // - mow.DE-BY-WUE-SE007-20261115-001 (extreme, nina_mowas, polygon contains route)
    // - 2.49.0.0.276.0.DWD.PVW.1763240400000.severe-wind (severe, dwd, deduplicated across 3 waypoints)
    // - lhp.DE-HE-MAIN-20261115-001 (severe, nina_lhp, point ~10 km from route)
    // - mow.GENERIC-PROXIMITY-20261115-006 (moderate, nina_mowas, point ~10 km from route)
    // - pol.DE-BY-WUE-20261115-002 (moderate, nina_police, polygon contains route)
    // - 2.49.0.0.276.0.DWD.PVW.1763240400000.minor-frost (minor, dwd)
    // Excluded: Passau far-same-state, SH, BE, Cancel, expired DWD, test DWD
    expect(
      result.alerts.map((a) => ({ id: a.id, source: a.source, severity: a.severity })),
    ).toEqual([
      { id: "mow.DE-BY-WUE-SE007-20261115-001", source: "nina_mowas", severity: "extreme" },
      {
        id: "2.49.0.0.276.0.DWD.PVW.1763240400000.severe-wind",
        source: "dwd",
        severity: "severe",
      },
      { id: "lhp.DE-HE-MAIN-20261115-001", source: "nina_lhp", severity: "severe" },
      { id: "mow.GENERIC-PROXIMITY-20261115-006", source: "nina_mowas", severity: "moderate" },
      { id: "pol.DE-BY-WUE-20261115-002", source: "nina_police", severity: "moderate" },
      {
        id: "2.49.0.0.276.0.DWD.PVW.1763240400000.minor-frost",
        source: "dwd",
        severity: "minor",
      },
    ]);

    // Check normalized metadata on MOWAS and DWD entries
    expect(result.alerts[0]).toEqual({
      id: "mow.DE-BY-WUE-SE007-20261115-001",
      source: "nina_mowas",
      severity: "extreme",
      headline: "Gefahrenmeldung: Großbrand mit starker Rauchentwicklung nahe A3",
      description: "Sichtbehinderung durch dichten Rauch zwischen Aschaffenburg und Würzburg.",
      effectiveIso: "2026-11-15T20:00:00+01:00",
      expiresIso: "2026-11-16T08:00:00+01:00",
      state: "BY",
    });

    expect(result.alerts[1]).toEqual({
      id: "2.49.0.0.276.0.DWD.PVW.1763240400000.severe-wind",
      source: "dwd",
      severity: "severe",
      headline: "Amtliche WARNUNG vor STURMBÖEN",
      description: "Es treten Sturmböen mit Geschwindigkeiten bis 85 km/h auf.",
      effectiveIso: "2026-11-15T21:00:00+00:00",
      expiresIso: "2026-11-16T06:00:00+00:00",
      state: "HE",
    });
  });

  it("caches Bright Sky DWD alerts, NINA mapData feeds, and NINA warning GeoJSON for 3 minutes (180s)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const fetchMock = createAlertsFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const route = createA3AlertsRoute();
    await getOfficialAlerts(route);
    const initialCalls = fetchMock.mock.calls.length;
    expect(initialCalls).toBe(11); // 3 DWD + 3 NINA mapData + 5 selective GeoJSON

    await vi.advanceTimersByTimeAsync(179_000);
    await getOfficialAlerts(route);
    expect(fetchMock).toHaveBeenCalledTimes(initialCalls);

    await vi.advanceTimersByTimeAsync(1_000);
    await getOfficialAlerts(route);
    expect(fetchMock).toHaveBeenCalledTimes(initialCalls * 2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("degrades gracefully when warnung.bund.de times out while still returning weather segments and DWD alerts with degradedSources containing nina", async () => {
    vi.useFakeTimers();

    const baseMock = createAlertsFetchMock();
    let failNina = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (failNina && url.startsWith("https://warnung.bund.de/")) {
        return createHangingFetch()(input, init);
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createA3AlertsRoute();
    const weatherPromise = getRouteWeather(route);
    const alertsPromise = getOfficialAlerts(route);

    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const [weatherResult, alertsResult] = await Promise.all([weatherPromise, alertsPromise]);

    expect(vi.getTimerCount()).toBe(0);
    expect(weatherResult.weatherAlongRoute).toHaveLength(3);
    expect(weatherResult.degradedSources).toEqual([]);
    expect(alertsResult.degradedSources).toEqual(["nina"]);
    expect(alertsResult.alerts.map((a) => a.source)).toEqual(["dwd", "dwd"]);

    // Once warnung.bund.de recovers, retry fetches NINA cleanly (failed calls were not cached)
    failNina = false;
    const recoveredAlerts = await getOfficialAlerts(route);
    expect(recoveredAlerts.degradedSources).toEqual([]);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_mowas")).toBe(true);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_lhp")).toBe(true);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_police")).toBe(true);
  });

  it("degrades gracefully when Bright Sky alerts fail while still returning NINA alerts and reporting brightsky", async () => {
    const baseMock = createAlertsFetchMock();
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    expect(result.degradedSources).toEqual(["brightsky"]);
    expect(result.alerts.every((a) => a.source !== "dwd")).toBe(true);
    expect(result.alerts.map((a) => a.id)).toEqual([
      "mow.DE-BY-WUE-SE007-20261115-001",
      "lhp.DE-HE-MAIN-20261115-001",
      "mow.GENERIC-PROXIMITY-20261115-006",
      "pol.DE-BY-WUE-20261115-002",
    ]);
  });

  it("matches state-only routes by BundeslandCode without geometry and handles individual GeoJSON failures gracefully", async () => {
    const baseMock = createAlertsFetchMock();
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith("mow.DE-BY-PA-SE009-20261115-002.geojson")) {
        return Promise.resolve(new Response("{broken json", { status: 200 }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    // State-only route with no geometry or waypoints
    const stateOnlyResult = await getOfficialAlerts(
      createA3AlertsRoute({
        waypoints: [],
        geometry: [],
        statesCrossed: ["HE"],
      }),
    );
    expect(stateOnlyResult.degradedSources).toEqual([]);
    expect(stateOnlyResult.alerts.map((a) => a.id)).toEqual(["lhp.DE-HE-MAIN-20261115-001"]);

    // Full route where one candidate GeoJSON returns malformed JSON -> remaining alerts still return, degradedSources includes "nina"
    clearHttpCache();
    const partialGeoJsonResult = await getOfficialAlerts(createA3AlertsRoute());
    expect(partialGeoJsonResult.degradedSources).toEqual(["nina"]);
    expect(
      partialGeoJsonResult.alerts.some((a) => a.id === "mow.DE-BY-WUE-SE007-20261115-001"),
    ).toBe(true);
  });

  it("handles ARS geocode state filtering, polygon holes, MultiPolygon/GeometryCollection, unsafe NINA IDs, and duplicate severity merging", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);

      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        const parsed = new URL(url);
        const lat = Number(parsed.searchParams.get("lat"));
        if (lat === A3_FRANKFURT_WUERZBURG_WAYPOINTS[0].point.lat) {
          return jsonResponse({
            alerts: [
              {
                alert_id: "dwd-merged",
                status: "actual",
                severity: "moderate",
                headline_de: "Warnung vor Wind",
              },
            ],
          });
        }
        return jsonResponse({
          alerts: [
            {
              alert_id: "dwd-merged",
              status: "actual",
              severity: "severe",
              headline_de: "Unwetterwarnung vor Orkanböen",
              description_de: "Orkanböen über 100 km/h",
            },
          ],
        });
      }

      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return jsonResponse([
          {
            id: "../traversal-bad",
            severity: "Extreme",
            type: "Alert",
            i18nTitle: { de: "Traversal attempt" },
          },
          {
            id: "mow.ARS-UNRELATED-01",
            severity: "Extreme",
            type: "Alert",
            i18nTitle: { de: "Schleswig-Holstein via ARS" },
            geocode: [{ value: "010010000000" }],
          },
          {
            id: "mow.HOLE-EXCLUDED",
            severity: "Severe",
            type: "Alert",
            i18nTitle: { de: "Ring mit Loch um Route" },
            geocode: [{ value: "064120000000" }],
          },
          {
            id: "mow.GEOM-COLLECTION",
            severity: "Moderate",
            type: "Alert",
            i18nTitle: { de: "GeometryCollection nahe Route" },
            geocode: [{ value: "096630000000" }],
          },
        ]);
      }

      if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
        return jsonResponse([]);
      }
      if (url === "https://warnung.bund.de/api31/police/mapData.json") {
        return jsonResponse([]);
      }

      if (url.endsWith("/mow.HOLE-EXCLUDED.geojson")) {
        // Huge outer polygon around Germany with a huge hole around Frankfurt-Würzburg (> 100 km margin from all ring edges)
        return jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [3.15, 45.99],
                    [15.15, 45.99],
                    [15.15, 53.99],
                    [3.15, 53.99],
                    [3.15, 45.99],
                  ],
                  [
                    [6.5, 48.0],
                    [12.0, 48.0],
                    [12.0, 52.0],
                    [6.5, 52.0],
                    [6.5, 48.0],
                  ],
                ],
              },
            },
          ],
        });
      }

      if (url.endsWith("/mow.GEOM-COLLECTION.geojson")) {
        return jsonResponse({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { instruction: "Fenster schließen." },
              geometry: {
                type: "GeometryCollection",
                geometries: [
                  {
                    type: "MultiPolygon",
                    coordinates: [
                      [
                        [
                          [13.3, 48.5],
                          [13.5, 48.5],
                          [13.5, 48.6],
                          [13.3, 48.6],
                          [13.3, 48.5],
                        ],
                      ],
                    ],
                  },
                  {
                    type: "MultiLineString",
                    coordinates: [
                      [
                        [8.58, 50.05],
                        [8.7, 50.03],
                      ],
                    ],
                  },
                ],
              },
            },
          ],
        });
      }

      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    const calledUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0]));
    expect(calledUrls.some((u) => u.includes("traversal-bad"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("mow.ARS-UNRELATED-01"))).toBe(false);

    expect(result.degradedSources).toEqual([]);
    expect(result.alerts).toEqual([
      {
        id: "dwd-merged",
        source: "dwd",
        severity: "severe",
        headline: "Unwetterwarnung vor Orkanböen",
        description: "Orkanböen über 100 km/h",
        state: "BY",
      },
      {
        id: "mow.GEOM-COLLECTION",
        source: "nina_mowas",
        severity: "moderate",
        headline: "GeometryCollection nahe Route",
        description: "Fenster schließen.",
        state: "BY",
      },
    ]);
  });

  it("supports explicit state names, avoids numeric-ID AGS false positives, falls back to crossed states when GeoJSON lacks geometry, resolves GeoJSON state on state-only routes, merges cross-feed duplicates, and caps concurrency at 6", async () => {
    let activeGeoRequests = 0;
    let peakGeoConcurrency = 0;
    const geoResolvers: Array<() => void> = [];

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = getRequestUrl(input);

      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(jsonResponse({ alerts: [] }));
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return Promise.resolve(
          jsonResponse([
            // Explicit unrelated German state name -> pre-filtered OUT (no GeoJSON call)
            {
              id: "mow.NAME-SH-01",
              severity: "Extreme",
              type: "Alert",
              region: "Schleswig-Holstein",
              i18nTitle: { de: "Sturmflut Nordsee" },
            },
            // Explicit matching state name -> fetched; GeoJSON has empty geometry -> falls back to crossed state BY
            {
              id: "mow.NAME-BY-NOGEOM",
              severity: "Moderate",
              type: "Alert",
              area: "Freistaat Bayern",
              i18nTitle: { de: "Landesweite Bayern-Warnung ohne Geometrie" },
            },
            // Numeric-prefixed ID ("01...") must NOT be misclassified as AGS 01 (SH)
            {
              id: "01-20261115-generic",
              severity: "Moderate",
              type: "Alert",
              i18nTitle: { de: "Numerische Meldungs-ID nahe Route" },
            },
            // Duplicate across MOWAS (minor) and LHP (severe) -> higher severity wins
            {
              id: "shared.DE-BY-DUP",
              severity: "Minor",
              type: "Alert",
              i18nTitle: { de: "Geteilte Warnung (MOWAS)" },
            },
            // Extra 6 candidates to verify concurrency cap <= 6 across 9 GeoJSON fetches
            ...Array.from({ length: 6 }, (_, i) => ({
              id: `mow.DE-BY-CONC-${i}`,
              severity: "Minor",
              type: "Alert",
              i18nTitle: { de: `Parallele Warnung ${i}` },
            })),
          ]),
        );
      }
      if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
        return Promise.resolve(
          jsonResponse([
            {
              id: "shared.DE-BY-DUP",
              severity: "Severe",
              type: "Alert",
              i18nTitle: { de: "Geteilte Hochwasserwarnung (LHP)" },
            },
          ]),
        );
      }
      if (url === "https://warnung.bund.de/api31/police/mapData.json") {
        return Promise.resolve(jsonResponse([]));
      }

      if (url.includes("/api31/warnings/")) {
        activeGeoRequests += 1;
        peakGeoConcurrency = Math.max(peakGeoConcurrency, activeGeoRequests);

        const body = url.endsWith("/mow.NAME-BY-NOGEOM.geojson")
          ? {
              type: "FeatureCollection",
              features: [{ type: "Feature", properties: {}, geometry: null }],
            }
          : url.endsWith("/01-20261115-generic.geojson")
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: { geocode: [{ value: "064120000000" }] },
                    geometry: { type: "Point", coordinates: [8.6, 50.04] },
                  },
                ],
              }
            : url.endsWith("/shared.DE-BY-DUP.geojson")
              ? ninaWarningOnRouteFixture
              : ninaWarningFarFixture;

        return new Promise<Response>((resolve) => {
          geoResolvers.push(() => {
            activeGeoRequests -= 1;
            resolve(jsonResponse(body));
          });
        });
      }

      return Promise.resolve(new Response("Not Found", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const routePromise = getOfficialAlerts(createA3AlertsRoute());

    // Drain microtasks until initial batch of GeoJSON requests is launched
    for (let tick = 0; tick < 10; tick += 1) {
      await Promise.resolve();
    }
    expect(peakGeoConcurrency).toBe(6);
    expect(activeGeoRequests).toBe(6);

    while (geoResolvers.length > 0) {
      const resolveNext = geoResolvers.shift();
      resolveNext?.();
      await Promise.resolve();
      await Promise.resolve();
    }

    const result = await routePromise;
    expect(peakGeoConcurrency).toBe(6);
    expect(activeGeoRequests).toBe(0);

    // Schleswig-Holstein by name was pre-filtered out
    const calledUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0]));
    expect(calledUrls.some((u) => u.includes("mow.NAME-SH-01"))).toBe(false);

    // Retained: shared.DE-BY-DUP (severe from LHP), 01-20261115-generic (moderate, not dropped as SH), mow.NAME-BY-NOGEOM (moderate, crossed-state fallback)
    expect(
      result.alerts.map((a) => ({ id: a.id, source: a.source, severity: a.severity })),
    ).toEqual([
      { id: "shared.DE-BY-DUP", source: "nina_lhp", severity: "severe" },
      { id: "01-20261115-generic", source: "nina_mowas", severity: "moderate" },
      { id: "mow.NAME-BY-NOGEOM", source: "nina_mowas", severity: "moderate" },
    ]);

    // State-only route resolves state from GeoJSON properties.geocode for state-less mapData items ("01-20261115-generic" has ARS 06 -> HE)
    const stateOnlyPromise = getOfficialAlerts(
      createA3AlertsRoute({ waypoints: [], geometry: [], statesCrossed: ["HE"] }),
    );
    const stateOnlyResult = await stateOnlyPromise;
    expect(stateOnlyResult.alerts.map((a) => ({ id: a.id, state: a.state }))).toEqual([
      { id: "01-20261115-generic", state: "HE" },
    ]);
  });
});
