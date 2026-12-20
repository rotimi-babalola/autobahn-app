import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, UpstreamHttpError, UpstreamTimeoutError } from "@/lib/http";
import {
  buildCorridorRoute,
  buildTripRoute,
  distancePointToPolylineKm,
  isRouteEngineError,
  RouteEngineError,
  searchPlaces,
  type BundeslandCode,
  type GeocodeLanguage,
  type GeoPoint,
  type PlaceSuggestion,
  type RouteContext,
  type RouteEngineErrorCode,
  type RouteWaypoint,
} from "@/modules/route-engine";
import openPlz60311Fixture from "../../fixtures/openplz/localities-60311.json";
import munichHamburgFixture from "../../fixtures/osrm/munich-hamburg-750km.json";
import shortTripFixture from "../../fixtures/osrm/short-trip-20km.json";
import reverseBayernFixture from "../../fixtures/photon/reverse-bayern.json";
import reverseForeignAustriaFixture from "../../fixtures/photon/reverse-foreign-austria.json";
import reverseMissingStatePostcodeFixture from "../../fixtures/photon/reverse-missing-state-postcode.json";
import searchEmptyFixture from "../../fixtures/photon/search-empty.json";
import searchMuenchenDeFixture from "../../fixtures/photon/search-muenchen-de.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

async function expectRouteEngineError(
  promise: Promise<unknown>,
  expectedCode: RouteEngineErrorCode,
  context?: string,
): Promise<RouteEngineError> {
  const error = await promise.catch((err: unknown) => err);
  expect(isRouteEngineError(error), context).toBe(true);
  if (!isRouteEngineError(error)) {
    throw new Error(`Expected RouteEngineError (${expectedCode})`);
  }
  expect(error.code, context).toBe(expectedCode);
  return error;
}

function photonReverseFeature(state: string, lat: number, lon: number, city?: string) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {
          name: city ?? state,
          ...(city ? { city } : {}),
          state,
          countrycode: "DE",
        },
      },
    ],
  };
}

function resolveMunichHamburgReverseFixture(url: URL): Response {
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));

  if (lat < 50.0) {
    return jsonResponse(photonReverseFeature("Bayern", lat, lon));
  }
  if (lat < 51.4) {
    // Missing state with 5-digit German postcode exercises OpenPLZ fallback -> HE
    return jsonResponse(reverseMissingStatePostcodeFixture);
  }
  if (lat < 53.45) {
    return jsonResponse(photonReverseFeature("Niedersachsen", lat, lon));
  }
  return jsonResponse({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [lon, lat] },
        properties: {
          name: "Hamburg",
          city: "Hamburg",
          countrycode: "DE",
        },
      },
    ],
  });
}

function getRequestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (typeof input === "string") {
    return new URL(input);
  }
  if (input instanceof URL) {
    return input;
  }
  return new URL(input.url);
}

describe("route-engine public barrel contract", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
  });

  it("exports searchPlaces, buildTripRoute, buildCorridorRoute, distancePointToPolylineKm, error helpers, and boundary types", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(searchMuenchenDeFixture));
    vi.stubGlobal("fetch", fetchMock);

    const lang: GeocodeLanguage = "de";
    const places: PlaceSuggestion[] = await searchPlaces("München", lang);
    expect(places[0]?.state).toBe("BY");

    const point: GeoPoint = { lat: 48.1371, lon: 11.5754 };
    const distanceKm = distancePointToPolylineKm(point, [
      { lat: 48.1371, lon: 11.5754 },
      { lat: 48.299, lon: 11.642 },
    ]);
    expect(distanceKm).toBeCloseTo(0, 6);

    const code: RouteEngineErrorCode = "ROUTE_NOT_FOUND";
    const err = new RouteEngineError(code, "test");
    expect(isRouteEngineError(err)).toBe(true);

    const corridor: RouteContext = await buildCorridorRoute("A9", "2026-06-01T08:00:00.000Z");
    const states: BundeslandCode[] = corridor.statesCrossed;
    const waypoints: RouteWaypoint[] = corridor.waypoints;
    expect(states).toEqual(["BB", "ST", "SN", "TH", "BY"]);
    expect(waypoints.length).toBeGreaterThanOrEqual(2);
  });
});

describe("buildCorridorRoute", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a zero-network corridor RouteContext with bundled Autobahn geometry, waypoints, and statesCrossed, degrading cleanly for unmapped road IDs", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const routeA3 = await buildCorridorRoute("A3", "2026-06-01T08:00:00.000Z");
    const routeA7 = await buildCorridorRoute("  a 7  ", "2026-06-01T10:30:00+02:00");
    const routeA100 = await buildCorridorRoute("A100", "2026-06-01T08:00:00Z");
    const routeUnmapped = await buildCorridorRoute("A999", "2026-06-01T08:00:00Z");

    expect(routeA3.mode).toBe("corridor");
    expect(routeA3.departureIso).toBe("2026-06-01T08:00:00.000Z");
    expect(routeA3.autobahnIds).toEqual(["A3"]);
    expect(routeA3.distanceKm).toBeGreaterThan(700);
    expect(routeA3.durationMinutes).toBe(0);
    expect(routeA3.geometry.length).toBeGreaterThan(50);
    expect(routeA3.geometrySegments?.length).toBeGreaterThanOrEqual(1);
    expect(routeA3.waypoints).toHaveLength(12);
    expect(routeA3.statesCrossed).toEqual(["NW", "RP", "HE", "BY", "BW"]);

    expect(routeA7.mode).toBe("corridor");
    expect(routeA7.departureIso).toBe("2026-06-01T08:30:00.000Z");
    expect(routeA7.autobahnIds).toEqual(["A7"]);
    expect(routeA7.distanceKm).toBeGreaterThan(900);
    expect(routeA7.geometry.length).toBeGreaterThan(50);
    expect(routeA7.waypoints).toHaveLength(12);
    expect(routeA7.statesCrossed).toEqual(["SH", "HH", "NI", "HE", "BY", "BW"]);

    expect(routeA100.autobahnIds).toEqual(["A100"]);
    expect(routeA100.geometry.length).toBeGreaterThan(2);
    expect(routeA100.statesCrossed).toEqual(["BE"]);

    expect(routeUnmapped).toEqual({
      mode: "corridor",
      departureIso: "2026-06-01T08:00:00.000Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A999"],
      waypoints: [],
      statesCrossed: [],
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects invalid or non-Autobahn road IDs and invalid or timezone-less departureIso timestamps with ROUTE_NOT_FOUND without calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const invalidRoadIds = ["", "   ", "B 2", "E 35", "St 2080", "A1000", "A  3", "A3;E35"];
    for (const roadId of invalidRoadIds) {
      await expectRouteEngineError(
        buildCorridorRoute(roadId, "2026-06-01T08:00:00.000Z"),
        "ROUTE_NOT_FOUND",
        `roadId "${roadId}"`,
      );
    }

    const invalidDepartures = [
      "",
      "   ",
      "not-a-date",
      "2026-06-01",
      "2026-06-01T08:00:00",
      "2026-02-30T08:00:00Z",
      "2026-06-01T25:00:00Z",
      "2026-06-01T08:61:00Z",
      "2026-06-01T08:00:00+25:00",
      "2026-06-01T08:00:00+24:00",
      "2026-06-01T08:00:00+02:60",
    ];
    for (const departureIso of invalidDepartures) {
      await expectRouteEngineError(
        buildCorridorRoute("A3", departureIso),
        "ROUTE_NOT_FOUND",
        `departureIso "${departureIso}"`,
      );
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("buildTripRoute", () => {
  const munichOrigin = { lat: 48.1371, lon: 11.5754 };
  const echingDestination = { lat: 48.299, lon: 11.642 };
  const hamburgDestination = { lat: 53.5511, lon: 9.9937 };

  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("queries OSRM for a short ~20 km trip with 2 waypoints, monotonic UTC etaIso, simplified geometry, and resolved Bundesland", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        return jsonResponse(shortTripFixture);
      }
      if (url.origin === "https://photon.komoot.io" && url.pathname === "/reverse") {
        return jsonResponse(reverseBayernFixture);
      }
      throw new Error(`Unexpected fetch URL: ${url.toString()}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const shortRoute = await buildTripRoute(
      munichOrigin,
      echingDestination,
      "2026-06-01T10:00:00+02:00",
    );

    const osrmCalls = fetchMock.mock.calls
      .map(([input]) => getRequestUrl(input))
      .filter((url) => url.pathname.startsWith("/route/v1/driving/"));
    expect(osrmCalls).toHaveLength(1);
    expect(osrmCalls[0]?.origin).toBe("https://router.project-osrm.org");
    expect(osrmCalls[0]?.pathname).toBe("/route/v1/driving/11.5754,48.1371;11.642,48.299");
    expect(osrmCalls[0]?.searchParams.get("overview")).toBe("full");
    expect(osrmCalls[0]?.searchParams.get("geometries")).toBe("geojson");
    expect(osrmCalls[0]?.searchParams.get("steps")).toBe("true");

    expect(shortRoute.mode).toBe("trip");
    expect(shortRoute.departureIso).toBe("2026-06-01T08:00:00.000Z");
    expect(shortRoute.distanceKm).toBe(20.4);
    expect(shortRoute.durationMinutes).toBe(19);
    expect(shortRoute.autobahnIds).toEqual(["A9"]);
    expect(shortRoute.geometry.length).toBeGreaterThanOrEqual(2);
    expect(shortRoute.geometry.length).toBeLessThan(
      shortTripFixture.routes[0].geometry.coordinates.length,
    );
    expect(shortRoute.geometry[0]).toEqual({ lat: 48.1371, lon: 11.5754 });
    expect(shortRoute.geometry[shortRoute.geometry.length - 1]).toEqual({
      lat: 48.299,
      lon: 11.642,
    });
    for (const [lon, lat] of shortTripFixture.routes[0].geometry.coordinates) {
      expect(distancePointToPolylineKm({ lat, lon }, shortRoute.geometry)).toBeLessThanOrEqual(
        0.15,
      );
    }

    expect(shortRoute.waypoints).toEqual([
      {
        point: { lat: 48.1371, lon: 11.5754 },
        distanceFromStartKm: 0,
        etaIso: "2026-06-01T08:00:00.000Z",
        state: "BY",
      },
      {
        point: { lat: 48.299, lon: 11.642 },
        distanceFromStartKm: 20.4,
        etaIso: "2026-06-01T08:19:00.000Z",
        state: "BY",
      },
    ]);
    expect(shortRoute.statesCrossed).toEqual(["BY"]);
  });

  it("samples 12 bounded ~50 km waypoints with monotonic step-derived UTC etaIso, simplified geometry, and multi-state statesCrossed (including OpenPLZ fallback) for a ~750 km Munich-Hamburg trip", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        return jsonResponse(munichHamburgFixture);
      }
      if (url.origin === "https://photon.komoot.io" && url.pathname === "/reverse") {
        return resolveMunichHamburgReverseFixture(url);
      }
      if (url.origin === "https://openplzapi.org" && url.pathname === "/de/Localities") {
        return jsonResponse(openPlz60311Fixture);
      }
      throw new Error(`Unexpected fetch URL: ${url.toString()}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const longRoute = await buildTripRoute(
      munichOrigin,
      hamburgDestination,
      "2026-06-01T08:00:00.000Z",
    );

    expect(longRoute.distanceKm).toBe(756.4);
    expect(longRoute.durationMinutes).toBe(432);
    expect(longRoute.autobahnIds).toEqual(["A9", "A3", "A7", "A255"]);
    expect(longRoute.geometry.length).toBeGreaterThanOrEqual(2);
    expect(longRoute.geometry.length).toBeLessThan(
      munichHamburgFixture.routes[0].geometry.coordinates.length,
    );
    expect(longRoute.geometry[0]).toEqual({ lat: 48.1371, lon: 11.5754 });
    expect(longRoute.geometry[longRoute.geometry.length - 1]).toEqual({
      lat: 53.5511,
      lon: 9.9937,
    });
    for (const [lon, lat] of munichHamburgFixture.routes[0].geometry.coordinates) {
      expect(distancePointToPolylineKm({ lat, lon }, longRoute.geometry)).toBeLessThanOrEqual(0.15);
    }

    expect(longRoute.waypoints).toHaveLength(12);
    expect(longRoute.waypoints[0]).toMatchObject({
      point: { lat: 48.1371, lon: 11.5754 },
      distanceFromStartKm: 0,
      etaIso: "2026-06-01T08:00:00.000Z",
      state: "BY",
    });
    expect(longRoute.waypoints[11]).toMatchObject({
      point: { lat: 53.5511, lon: 9.9937 },
      distanceFromStartKm: 756.4,
      etaIso: "2026-06-01T15:12:00.000Z",
      state: "HH",
    });

    const fullPolyline: GeoPoint[] = munichHamburgFixture.routes[0].geometry.coordinates.map(
      ([lon, lat]) => ({ lat, lon }),
    );
    for (let i = 0; i < longRoute.waypoints.length; i += 1) {
      const wp = longRoute.waypoints[i];
      expect(wp.etaIso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(distancePointToPolylineKm(wp.point, fullPolyline)).toBeLessThanOrEqual(0.5);
      if (i > 0) {
        const prev = longRoute.waypoints[i - 1];
        expect(wp.distanceFromStartKm).toBeGreaterThan(prev.distanceFromStartKm);
        expect(Date.parse(wp.etaIso)).toBeGreaterThanOrEqual(Date.parse(prev.etaIso));
      }
    }

    expect(longRoute.statesCrossed).toEqual(["BY", "HE", "NI", "HH"]);
  });

  it("derives intermediate waypoint ETAs from OSRM step durations rather than uniform speed and falls back proportionally when steps are empty", async () => {
    const nonUniformRoute = {
      code: "Ok",
      routes: [
        {
          distance: 100000,
          duration: 5400, // 90 min total: first 50 km takes 60 min (3600s), second 50 km takes 30 min (1800s)
          geometry: {
            type: "LineString",
            coordinates: [
              [10.0, 50.0],
              [10.0, 50.45],
              [10.0, 50.9],
            ],
          },
          legs: [
            {
              steps: [
                { distance: 50000, duration: 3600, ref: "B 2" },
                { distance: 50000, duration: 1800, ref: "A 7" },
              ],
            },
          ],
        },
      ],
    };

    const steplessRoute = {
      code: "Ok",
      routes: [
        {
          distance: 100000,
          duration: 3600,
          geometry: {
            type: "LineString",
            coordinates: [
              [10.5, 50.0],
              [10.5, 50.9],
            ],
          },
          legs: [],
        },
      ],
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.includes("10,50;10,50.9")) {
        return jsonResponse(nonUniformRoute);
      }
      if (url.pathname.includes("10.5,50;10.5,50.9")) {
        return jsonResponse(steplessRoute);
      }
      return jsonResponse(searchEmptyFixture);
    });
    vi.stubGlobal("fetch", fetchMock);

    const routeWithSteps = await buildTripRoute(
      { lat: 50.0, lon: 10.0 },
      { lat: 50.9, lon: 10.0 },
      "2026-06-01T08:00:00.000Z",
    );
    expect(routeWithSteps.waypoints).toHaveLength(3);
    expect(routeWithSteps.waypoints[1]?.distanceFromStartKm).toBe(50);
    // 60 minutes into the 90-minute trip (not 45 minutes from uniform speed)
    expect(routeWithSteps.waypoints[1]?.etaIso).toBe("2026-06-01T09:00:00.000Z");
    expect(routeWithSteps.waypoints[2]?.etaIso).toBe("2026-06-01T09:30:00.000Z");

    const routeWithoutSteps = await buildTripRoute(
      { lat: 50.0, lon: 10.5 },
      { lat: 50.9, lon: 10.5 },
      "2026-06-01T08:00:00.000Z",
    );
    expect(routeWithoutSteps.waypoints).toHaveLength(3);
    expect(routeWithoutSteps.waypoints[1]?.etaIso).toBe("2026-06-01T08:30:00.000Z");
    expect(routeWithoutSteps.waypoints[2]?.etaIso).toBe("2026-06-01T09:00:00.000Z");
  });

  it("resolves statesCrossed offline for German trips (including Berlin -> Munich) even when Photon /reverse is completely unreachable, and tolerates border fallback timeouts", async () => {
    // 1. Berlin -> Munich succeeds with all crossed states even when Photon refuses connections
    const berlinMunichFixture = {
      code: "Ok",
      routes: [
        {
          distance: 585_000,
          duration: 21_060,
          geometry: {
            type: "LineString",
            coordinates: [
              [13.405, 52.52],
              [12.95, 52.23],
              [12.24, 51.83],
              [12.19, 51.42],
              [11.86, 50.89],
              [11.65, 50.1],
              [11.2, 49.45],
              [11.5754, 48.1371],
            ],
          },
          legs: [
            {
              steps: [
                { distance: 15_000, duration: 900, ref: "A 100" },
                { distance: 25_000, duration: 1_200, ref: "A 115" },
                { distance: 20_000, duration: 900, ref: "A 10" },
                { distance: 525_000, duration: 18_060, ref: "A 9" },
              ],
            },
          ],
        },
      ],
    };

    const outageFetch = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        return jsonResponse(berlinMunichFixture);
      }
      throw new TypeError("connect ECONNREFUSED photon.komoot.io:443");
    });
    vi.stubGlobal("fetch", outageFetch);

    const berlinMunichRoute = await buildTripRoute(
      { lat: 52.52, lon: 13.405 },
      munichOrigin,
      "2026-06-01T08:00:00.000Z",
    );
    expect(berlinMunichRoute.autobahnIds).toEqual(["A100", "A115", "A10", "A9"]);
    expect(berlinMunichRoute.statesCrossed).toEqual(["BE", "BB", "ST", "TH", "BY"]);
    expect(berlinMunichRoute.waypoints.every((wp) => wp.state !== undefined)).toBe(true);
    expect(outageFetch).toHaveBeenCalledTimes(1);

    // 2. Border-edge fallback timeouts degrade cleanly within budget without leaking timers
    clearHttpCache();
    vi.useFakeTimers();
    const borderRouteFixture = {
      code: "Ok",
      routes: [
        {
          distance: 50_000,
          duration: 1_800,
          geometry: {
            type: "LineString",
            coordinates: [
              [13.055, 47.8095],
              [7.7521, 48.5734],
            ],
          },
          legs: [],
        },
      ],
    };
    const hangingFetch = createHangingFetch();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((input, init) => {
        const url = getRequestUrl(input);
        if (url.pathname.startsWith("/route/v1/driving/")) {
          return Promise.resolve(jsonResponse(borderRouteFixture));
        }
        return hangingFetch(input, init);
      }),
    );

    const pendingTimeoutRoute = buildTripRoute(
      { lat: 47.8095, lon: 13.055 },
      { lat: 48.5734, lon: 7.7521 },
      "2026-06-01T08:00:00.000Z",
    );
    await vi.advanceTimersByTimeAsync(2_500);
    const timedOutStatesRoute = await pendingTimeoutRoute;

    expect(vi.getTimerCount()).toBe(0);
    expect(timedOutStatesRoute.geometry.length).toBeGreaterThanOrEqual(2);
    expect(timedOutStatesRoute.waypoints).toHaveLength(2);
    expect(timedOutStatesRoute.waypoints.every((wp) => wp.state === undefined)).toBe(true);
    expect(timedOutStatesRoute.statesCrossed).toEqual([]);
  });

  it("caps concurrent fallback reverse-geocoding requests to 4 on border routes and handles 0 km degenerate trips", async () => {
    let activeReverse = 0;
    let peakReverse = 0;

    // 10 points along the Austrian/Swiss/French border just outside simplified polygons
    const borderCoords: Array<[number, number]> = [
      [13.055, 47.8095],
      [12.95, 47.75],
      [12.85, 47.72],
      [12.75, 47.68],
      [12.65, 47.65],
      [12.55, 47.62],
      [12.45, 47.58],
      [12.35, 47.55],
      [12.25, 47.52],
      [12.15, 47.48],
    ];

    const borderLongRouteFixture = {
      code: "Ok",
      routes: [
        {
          distance: 600_000,
          duration: 21_600,
          geometry: {
            type: "LineString",
            coordinates: borderCoords,
          },
          legs: [],
        },
      ],
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        if (url.pathname.includes("11.5754,48.1371;11.5754,48.1371")) {
          return jsonResponse({
            code: "Ok",
            routes: [
              {
                distance: 0,
                duration: 0,
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [11.5754, 48.1371],
                    [11.5754, 48.1371],
                  ],
                },
                legs: [],
              },
            ],
          });
        }
        return jsonResponse(borderLongRouteFixture);
      }
      if (url.origin === "https://photon.komoot.io" && url.pathname === "/reverse") {
        activeReverse += 1;
        peakReverse = Math.max(peakReverse, activeReverse);
        await new Promise((resolve) => setTimeout(resolve, 10));
        activeReverse -= 1;
        return jsonResponse(reverseForeignAustriaFixture);
      }
      throw new Error(`Unexpected fetch URL: ${url.toString()}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const longBorderRoute = await buildTripRoute(
      { lat: 47.8095, lon: 13.055 },
      { lat: 47.48, lon: 12.15 },
      "2026-06-01T08:00:00.000Z",
    );
    expect(longBorderRoute.waypoints).toHaveLength(12);
    expect(peakReverse).toBeLessThanOrEqual(4);
    expect(peakReverse).toBeGreaterThan(1);

    const zeroTrip = await buildTripRoute(munichOrigin, munichOrigin, "2026-06-01T08:00:00.000Z");
    expect(zeroTrip.distanceKm).toBe(0);
    expect(zeroTrip.durationMinutes).toBe(0);
    expect(zeroTrip.waypoints).toHaveLength(2);
    expect(zeroTrip.waypoints[0]?.distanceFromStartKm).toBe(0);
    expect(zeroTrip.waypoints[1]?.distanceFromStartKm).toBe(0);
    expect(zeroTrip.waypoints[0]?.etaIso).toBe("2026-06-01T08:00:00.000Z");
    expect(zeroTrip.waypoints[1]?.etaIso).toBe("2026-06-01T08:00:00.000Z");
  });

  it("extracts ordered deduplicated Autobahn IDs across multi-ref, lowercase, 3-digit, and non-Autobahn steps", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.includes("13.3889,52.517")) {
        return jsonResponse({
          code: "Ok",
          routes: [
            {
              distance: 45000,
              duration: 1800,
              geometry: {
                type: "LineString",
                coordinates: [
                  [13.3889, 52.517],
                  [13.45, 52.48],
                ],
              },
              legs: [
                {
                  steps: [
                    { distance: 2000, duration: 180, ref: "B 2" },
                    { distance: 8000, duration: 300, ref: "A 3;E 35" },
                    { distance: 10000, duration: 360, ref: "A9" },
                    { distance: 9000, duration: 360, ref: "a 100; A 3; E 45" },
                    { distance: 6000, duration: 240, ref: "A1000; L 123; St 2080" },
                    { distance: 5000, duration: 180, ref: null },
                    { distance: 5000, duration: 180, ref: "A 9; A 99" },
                  ],
                },
              ],
            },
          ],
        });
      }
      if (url.pathname.includes("11.57,48.13")) {
        return jsonResponse({
          code: "Ok",
          routes: [
            {
              distance: 5000,
              duration: 420,
              geometry: {
                type: "LineString",
                coordinates: [
                  [11.57, 48.13],
                  [11.6, 48.15],
                ],
              },
              legs: [
                {
                  steps: [
                    { distance: 2500, duration: 210, ref: "B 2" },
                    { distance: 2500, duration: 210 },
                  ],
                },
              ],
            },
          ],
        });
      }
      return jsonResponse(searchEmptyFixture);
    });
    vi.stubGlobal("fetch", fetchMock);

    const multiAutobahn = await buildTripRoute(
      { lat: 52.517, lon: 13.3889 },
      { lat: 52.48, lon: 13.45 },
      "2026-06-01T08:00:00.000Z",
    );
    expect(multiAutobahn.autobahnIds).toEqual(["A3", "A9", "A100", "A99"]);

    const cityOnly = await buildTripRoute(
      { lat: 48.13, lon: 11.57 },
      { lat: 48.15, lon: 11.6 },
      "2026-06-01T08:00:00.000Z",
    );
    expect(cityOnly.autobahnIds).toEqual([]);
  });

  it("honors OSRM_BASE_URL env override and caches OSRM responses independent of departureIso", async () => {
    vi.stubEnv("OSRM_BASE_URL", "https://osrm.internal.example/v1/");
    let osrmFetchCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.origin === "https://osrm.internal.example") {
        osrmFetchCount += 1;
        return jsonResponse(shortTripFixture);
      }
      return jsonResponse(reverseBayernFixture);
    });
    vi.stubGlobal("fetch", fetchMock);

    const morning = await buildTripRoute(
      munichOrigin,
      echingDestination,
      "2026-06-01T08:00:00.000Z",
    );
    const afternoon = await buildTripRoute(
      munichOrigin,
      echingDestination,
      "2026-06-01T14:00:00.000Z",
    );

    expect(osrmFetchCount).toBe(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /^https:\/\/osrm\.internal\.example\/v1\/route\/v1\/driving\//,
    );
    expect(morning.departureIso).toBe("2026-06-01T08:00:00.000Z");
    expect(morning.waypoints[morning.waypoints.length - 1]?.etaIso).toBe(
      "2026-06-01T08:19:00.000Z",
    );
    expect(afternoon.departureIso).toBe("2026-06-01T14:00:00.000Z");
    expect(afternoon.waypoints[afternoon.waypoints.length - 1]?.etaIso).toBe(
      "2026-06-01T14:19:00.000Z",
    );
  });

  it("rejects invalid coordinates, invalid departureIso, and OSRM no-route responses (including routes: null) with ROUTE_NOT_FOUND without caching failures", async () => {
    const osrmResponses: Response[] = [
      jsonResponse({ code: "NoRoute", routes: null }),
      jsonResponse({ code: "NoSegment", message: "No segment found" }),
      jsonResponse({ code: "Ok", routes: [] }),
      jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 0,
            duration: 0,
            geometry: { type: "LineString", coordinates: [[11.5754, 48.1371]] },
            legs: [],
          },
        ],
      }),
      new Response(JSON.stringify({ code: "NoRoute" }), { status: 400 }),
      jsonResponse(shortTripFixture),
    ];
    let osrmIndex = 0;

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        const next = osrmResponses[osrmIndex];
        osrmIndex += 1;
        return next;
      }
      return jsonResponse(reverseBayernFixture);
    });
    vi.stubGlobal("fetch", fetchMock);

    const invalidInputs = [
      buildTripRoute({ lat: 95, lon: 11.5 }, echingDestination, "2026-06-01T08:00:00Z"),
      buildTripRoute(munichOrigin, { lat: 48.2, lon: 200 }, "2026-06-01T08:00:00Z"),
      buildTripRoute({ lat: Number.NaN, lon: 11.5 }, echingDestination, "2026-06-01T08:00:00Z"),
      buildTripRoute(munichOrigin, echingDestination, "not-a-timestamp"),
      buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00"),
    ];
    for (const attempt of invalidInputs) {
      await expectRouteEngineError(attempt, "ROUTE_NOT_FOUND");
    }
    expect(fetchMock).not.toHaveBeenCalled();

    for (let i = 0; i < 5; i += 1) {
      await expectRouteEngineError(
        buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z"),
        "ROUTE_NOT_FOUND",
      );
    }

    const recovered = await buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z");
    expect(recovered.distanceKm).toBe(20.4);
    expect(osrmIndex).toBe(6);
  });

  it("aborts hung OSRM requests after 8000ms and maps upstream errors and schema violations to UPSTREAM_UNAVAILABLE without caching failures", async () => {
    vi.useFakeTimers();
    const hangingFetch = createHangingFetch();
    const osrmSteps: Array<
      (input: Parameters<typeof fetch>[0], init?: RequestInit) => Promise<Response>
    > = [
      (input, init) => hangingFetch(input, init),
      async () => new Response("Service Unavailable", { status: 503 }),
      async () => new Response("Too Many Requests", { status: 429 }),
      async () => {
        throw new TypeError("network down");
      },
      async () => new Response("<html>error</html>", { status: 200 }),
      async () => jsonResponse({ code: "Ok", routes: "not-an-array" }),
      async () => jsonResponse({ code: "TooBig", routes: [] }),
      async () => jsonResponse(shortTripFixture),
    ];
    let osrmIndex = 0;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.pathname.startsWith("/route/v1/driving/")) {
        const index = osrmIndex;
        osrmIndex += 1;
        return osrmSteps[index](input, init);
      }
      return Promise.resolve(jsonResponse(reverseBayernFixture));
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z");
    const caught = expectRouteEngineError(pending, "UPSTREAM_UNAVAILABLE");

    await vi.advanceTimersByTimeAsync(7_999);
    expect(osrmIndex).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    const timeoutError = await caught;
    expect(vi.getTimerCount()).toBe(0);
    expect(timeoutError.cause).toBeInstanceOf(UpstreamTimeoutError);

    const http503Error = await expectRouteEngineError(
      buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z"),
      "UPSTREAM_UNAVAILABLE",
    );
    expect(http503Error.cause).toBeInstanceOf(UpstreamHttpError);

    for (let i = 0; i < 5; i += 1) {
      await expectRouteEngineError(
        buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z"),
        "UPSTREAM_UNAVAILABLE",
      );
    }

    const recovered = await buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z");
    expect(recovered.distanceKm).toBe(20.4);
    expect(osrmIndex).toBe(8);
  });
});
