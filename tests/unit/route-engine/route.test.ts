import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCorridorRoute } from "@/modules/route-engine/corridor";
import {
  isRouteEngineError,
  type RouteEngineError,
  type RouteEngineErrorCode,
} from "@/modules/route-engine/types";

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
