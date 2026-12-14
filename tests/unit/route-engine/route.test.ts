import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { distancePointToPolylineKm } from "@/lib/geo";
import { clearHttpCache, UpstreamHttpError, UpstreamTimeoutError } from "@/lib/http";
import { buildCorridorRoute } from "@/modules/route-engine/corridor";
import { buildTripRoute } from "@/modules/route-engine/osrm";
import {
  isRouteEngineError,
  type RouteEngineError,
  type RouteEngineErrorCode,
} from "@/modules/route-engine/types";
import munichHamburgFixture from "../../fixtures/osrm/munich-hamburg-750km.json";
import shortTripFixture from "../../fixtures/osrm/short-trip-20km.json";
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

describe("buildCorridorRoute", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a zero-network corridor RouteContext with normalized Autobahn ID, UTC departureIso, and empty geometry", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const routeA3 = await buildCorridorRoute("A3", "2026-06-01T08:00:00.000Z");
    const routeA7 = await buildCorridorRoute("  a 7  ", "2026-06-01T10:30:00+02:00");
    const routeA100 = await buildCorridorRoute("A100", "2026-06-01T08:00:00Z");

    expect(routeA3).toEqual({
      mode: "corridor",
      departureIso: "2026-06-01T08:00:00.000Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A3"],
      waypoints: [],
      statesCrossed: [],
    });

    expect(routeA7).toEqual({
      mode: "corridor",
      departureIso: "2026-06-01T08:30:00.000Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A7"],
      waypoints: [],
      statesCrossed: [],
    });

    expect(routeA100.autobahnIds).toEqual(["A100"]);
    expect(routeA100.geometry).toEqual([]);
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

  it("queries OSRM with longitude-first coordinates, extracts ordered Autobahn IDs, simplifies geometry, and returns normalized trip RouteContext", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(shortTripFixture))
      .mockResolvedValueOnce(jsonResponse(munichHamburgFixture));
    vi.stubGlobal("fetch", fetchMock);

    const shortRoute = await buildTripRoute(
      munichOrigin,
      echingDestination,
      "2026-06-01T10:00:00+02:00",
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requestedUrl.origin).toBe("https://router.project-osrm.org");
    expect(requestedUrl.pathname).toBe("/route/v1/driving/11.5754,48.1371;11.642,48.299");
    expect(requestedUrl.searchParams.get("overview")).toBe("full");
    expect(requestedUrl.searchParams.get("geometries")).toBe("geojson");
    expect(requestedUrl.searchParams.get("steps")).toBe("true");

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
    expect(shortRoute.waypoints[0]).toMatchObject({
      point: { lat: 48.1371, lon: 11.5754 },
      distanceFromStartKm: 0,
      etaIso: "2026-06-01T08:00:00.000Z",
    });
    expect(shortRoute.waypoints[shortRoute.waypoints.length - 1]).toMatchObject({
      point: { lat: 48.299, lon: 11.642 },
      distanceFromStartKm: 20.4,
      etaIso: "2026-06-01T08:19:00.000Z",
    });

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
    expect(longRoute.waypoints[0]?.etaIso).toBe("2026-06-01T08:00:00.000Z");
    expect(longRoute.waypoints[longRoute.waypoints.length - 1]?.etaIso).toBe(
      "2026-06-01T15:12:00.000Z",
    );
  });

  it("extracts ordered deduplicated Autobahn IDs across multi-ref, lowercase, 3-digit, and non-Autobahn steps", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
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
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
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
        }),
      );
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
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(shortTripFixture));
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

    expect(fetchMock).toHaveBeenCalledTimes(1);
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
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: "NoRoute", routes: null }))
      .mockResolvedValueOnce(jsonResponse({ code: "NoSegment", message: "No segment found" }))
      .mockResolvedValueOnce(jsonResponse({ code: "Ok", routes: [] }))
      .mockResolvedValueOnce(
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
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "NoRoute" }), { status: 400 }))
      .mockResolvedValueOnce(jsonResponse(shortTripFixture));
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
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("aborts hung OSRM requests after 8000ms and maps upstream errors and schema violations to UPSTREAM_UNAVAILABLE without caching failures", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response("Too Many Requests", { status: 429 }))
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValueOnce(new Response("<html>error</html>", { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ code: "Ok", routes: "not-an-array" }))
      .mockResolvedValueOnce(jsonResponse({ code: "TooBig", routes: [] }))
      .mockResolvedValueOnce(jsonResponse(shortTripFixture));
    vi.stubGlobal("fetch", fetchMock);

    const pending = buildTripRoute(munichOrigin, echingDestination, "2026-06-01T08:00:00Z");
    const caught = expectRouteEngineError(pending, "UPSTREAM_UNAVAILABLE");

    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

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
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });
});
