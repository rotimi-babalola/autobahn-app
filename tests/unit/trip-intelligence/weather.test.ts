import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
import {
  evaluateWeatherHazards,
  getRouteWeather,
  type HolidayAdvisory,
  type OfficialAlert,
  type RiskLevel,
  type TripIntelligenceResult,
  type WeatherSegment,
} from "@/modules/trip-intelligence";
import brightskyWeatherFixture from "../../fixtures/weather-alerts/brightsky-weather-hourly.json";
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

describe("trip-intelligence boundary contract & evaluateWeatherHazards", () => {
  it("exports the boundary contract types from the module barrel", () => {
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
  });

  it("evaluates ice_risk at temperature <= 1 with precipitation, snow, or sleet only", () => {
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
  });

  it("evaluates heavy_rain, strong_wind, and low_visibility exact thresholds", () => {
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
  });

  it("handles null/non-finite measurements safely and preserves canonical hazard order", () => {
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

    const waypoints = createWaypoints(12, "2026-11-15T22:10:00.000Z");
    waypoints[0] = { ...waypoints[0], etaIso: "2026-11-15T22:15:00.000Z" };
    waypoints[2] = { ...waypoints[2], etaIso: "2026-11-15T23:20:00.000Z" };
    waypoints[4] = { ...waypoints[4], etaIso: "2026-11-15T23:45:00.000Z" };
    waypoints[7] = { ...waypoints[7], etaIso: "2026-11-16T00:30:00.000Z" };
    waypoints[9] = { ...waypoints[9], etaIso: "2026-11-16T00:50:00.000Z" };
    waypoints[11] = { ...waypoints[11], etaIso: "2026-11-16T01:10:00.000Z" };

    const result = await getRouteWeather(createTripRoute({ waypoints }));

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(result.degradedSources).toEqual([]);
    expect(result.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 2, 4, 7, 9, 11]);

    const firstUrl = new URL(getRequestUrl(fetchMock.mock.calls[0][0]));
    expect(firstUrl.origin + firstUrl.pathname).toBe("https://api.brightsky.dev/weather");
    expect(firstUrl.searchParams.get("units")).toBe("dwd");
    expect(firstUrl.searchParams.get("lat")).toBe(String(waypoints[0].point.lat));
    expect(firstUrl.searchParams.get("lon")).toBe(String(waypoints[0].point.lon));
    expect(firstUrl.searchParams.get("date")).toBe("2026-11-15T21:00:00.000Z");
    expect(firstUrl.searchParams.get("last_date")).toBe("2026-11-16T00:00:00.000Z");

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

    expect(result.weatherAlongRoute[1]).toMatchObject({
      waypointIndex: 2,
      temperatureC: 0.8,
      precipitationMm: 0.6,
      condition: "sleet",
      hazards: ["ice_risk"],
    });

    expect(result.weatherAlongRoute[2]).toMatchObject({
      waypointIndex: 4,
      temperatureC: 2.4,
      precipitationMm: 5.2,
      windSpeedKmh: 64,
      visibilityM: 420,
      condition: "rain",
      hazards: ["heavy_rain", "strong_wind", "low_visibility"],
    });

    expect(result.weatherAlongRoute[3]).toMatchObject({
      waypointIndex: 7,
      temperatureC: 2.4,
      hazards: ["heavy_rain", "strong_wind", "low_visibility"],
    });

    expect(result.weatherAlongRoute[4]).toMatchObject({
      waypointIndex: 9,
      temperatureC: 3.1,
      visibilityM: null,
      condition: "cloudy",
      icon: "partly-cloudy-night",
      hazards: [],
    });

    clearHttpCache();
    fetchMock.mockClear();
    const sixWaypoints = createWaypoints(6, "2026-11-15T22:00:00.000Z");
    const sixResult = await getRouteWeather(createTripRoute({ waypoints: sixWaypoints }));
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(sixResult.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("normalizes hail consistently whether supplied via condition or icon", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          weather: [
            {
              timestamp: "2026-11-15T22:00:00+00:00",
              temperature: 8,
              precipitation: 2,
              wind_speed: 30,
              visibility: 5000,
              condition: "hail",
              icon: "hail",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          weather: [
            {
              timestamp: "2026-11-15T22:30:00+00:00",
              temperature: 8,
              precipitation: 2,
              wind_speed: 30,
              visibility: 5000,
              condition: null,
              icon: "hail",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await getRouteWeather(createTripRoute({ waypoints: createWaypoints(2) }));

    expect(result.weatherAlongRoute.map((s) => s.condition)).toEqual([
      "thunderstorm",
      "thunderstorm",
    ]);
  });

  it("skips invalid waypoint inputs without reporting Bright Sky as degraded, and degrades on stale records > 3h from ETA", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        weather: [
          {
            timestamp: "2026-11-15T10:00:00+00:00",
            temperature: 5,
            precipitation: 0,
            wind_speed: 10,
            visibility: 10_000,
            condition: "dry",
            icon: "clear-day",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const invalidOnly = await getRouteWeather(
      createTripRoute({
        waypoints: [
          {
            point: { lat: Number.NaN, lon: 11.5 },
            distanceFromStartKm: 0,
            etaIso: "2026-11-15T22:00:00.000Z",
          },
          {
            point: { lat: 48.1, lon: 11.5 },
            distanceFromStartKm: 10,
            etaIso: "not-an-iso",
          },
        ],
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(invalidOnly).toEqual({ weatherAlongRoute: [], degradedSources: [] });

    const staleResult = await getRouteWeather(createTripRoute({ waypoints: createWaypoints(1) }));
    expect(staleResult.weatherAlongRoute).toEqual([]);
    expect(staleResult.degradedSources).toEqual(["brightsky"]);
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

    const retryResult = await getRouteWeather(route);
    expect(retryResult.weatherAlongRoute.map((s) => s.waypointIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(retryResult.degradedSources).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });
});
