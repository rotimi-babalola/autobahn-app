import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyAutobahnFeed, type AutobahnFeedResult } from "@/modules/autobahn-feed";
import type { FuelEvStopsResult } from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence";

const mocks = vi.hoisted(() => ({
  getAutobahnFeed:
    vi.fn<
      (
        route: RouteContext,
        options?: { corridorKm?: number; allowRoadWideFallback?: boolean },
      ) => Promise<AutobahnFeedResult>
    >(),
  getTripIntelligence: vi.fn<() => Promise<TripIntelligenceResult>>(),
  findCombustionFuelStops: vi.fn<() => Promise<FuelEvStopsResult>>(),
  findEvRouteStops: vi.fn<() => FuelEvStopsResult>(),
}));

vi.mock("@/modules/autobahn-feed", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/autobahn-feed")>();
  return {
    ...actual,
    getAutobahnFeed: mocks.getAutobahnFeed,
  };
});

vi.mock("@/modules/trip-intelligence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/trip-intelligence")>();
  return {
    ...actual,
    getTripIntelligence: mocks.getTripIntelligence,
  };
});

vi.mock("@/modules/fuel-ev-stops", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/fuel-ev-stops")>();
  return {
    ...actual,
    findCombustionFuelStops: mocks.findCombustionFuelStops,
    findEvRouteStops: mocks.findEvRouteStops,
  };
});

import { assembleTripPlan, mergeDegradedSources } from "@/lib/trip-plan";

const TRIP_PLAN_ASSEMBLER_PATH = path.resolve(import.meta.dirname, "../../../src/lib/trip-plan.ts");

function createSampleRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 118,
    durationMinutes: 85,
    geometry: [
      { lat: 50.05, lon: 8.57 },
      { lat: 49.768, lon: 9.94 },
    ],
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function createHealthyAutobahnFeed(overrides?: Partial<AutobahnFeedResult>): AutobahnFeedResult {
  return createEmptyAutobahnFeed({ roadsQueried: ["A3"], ...overrides });
}

function createHealthyIntelligence(
  overrides?: Partial<TripIntelligenceResult>,
): TripIntelligenceResult {
  return {
    weatherAlongRoute: [],
    alerts: [],
    holidayAdvisories: [],
    summary: {
      overallRisk: "low",
      reasons: ["clear_conditions"],
    },
    degradedSources: [],
    ...overrides,
  };
}

function createHealthyStops(
  vehicleType: FuelEvStopsResult["vehicleType"],
  overrides?: Partial<FuelEvStopsResult>,
): FuelEvStopsResult {
  return {
    vehicleType,
    isDemoPrices: false,
    fuelStops: [],
    evStops: [],
    degradedSources: [],
    ...overrides,
  };
}

describe("server-only trip-plan assembler (src/lib/trip-plan.ts)", () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it("guards the module with server-only and never reads TANKERKOENIG_API_KEY directly", () => {
    const source = readFileSync(TRIP_PLAN_ASSEMBLER_PATH, "utf8");
    expect(source).toMatch(/^\s*import\s+["']server-only["'];/m);
    expect(source).not.toContain("TANKERKOENIG_API_KEY");
    expect(source).not.toContain("process.env");
  });

  it("merges, trims, and deduplicates degradedSources in deterministic first-seen order", () => {
    expect(
      mergeDegradedSources(
        ["A3:warning", "  ", "", " A3:closure ", "A3:warning"],
        ["brightsky", "nina", "A3:closure", "holidays"],
        ["tankerkoenig", "brightsky", "   "],
      ),
    ).toEqual(["A3:warning", "A3:closure", "brightsky", "nina", "holidays", "tankerkoenig"]);

    expect(mergeDegradedSources([], [], [])).toEqual([]);
  });

  it("starts combustion fuel stop lookup in parallel with Autobahn and Intelligence without waiting for Autobahn to settle", async () => {
    const route = createSampleRoute();
    let releaseAutobahn!: (feed: AutobahnFeedResult) => void;
    let releaseIntelligence!: (intel: TripIntelligenceResult) => void;
    let releaseStops!: (stops: FuelEvStopsResult) => void;

    mocks.getAutobahnFeed.mockReturnValueOnce(
      new Promise<AutobahnFeedResult>((resolve) => {
        releaseAutobahn = resolve;
      }),
    );
    mocks.getTripIntelligence.mockReturnValueOnce(
      new Promise<TripIntelligenceResult>((resolve) => {
        releaseIntelligence = resolve;
      }),
    );
    mocks.findCombustionFuelStops.mockReturnValueOnce(
      new Promise<FuelEvStopsResult>((resolve) => {
        releaseStops = resolve;
      }),
    );

    const pending = assembleTripPlan(route, "e10");

    // All three must be invoked immediately before any settles
    expect(mocks.getAutobahnFeed).toHaveBeenCalledTimes(1);
    expect(mocks.getTripIntelligence).toHaveBeenCalledTimes(1);
    expect(mocks.findCombustionFuelStops).toHaveBeenCalledTimes(1);
    expect(mocks.findCombustionFuelStops).toHaveBeenCalledWith(route, "e10");
    expect(mocks.findEvRouteStops).not.toHaveBeenCalled();

    releaseAutobahn(createHealthyAutobahnFeed());
    releaseIntelligence(createHealthyIntelligence());
    releaseStops(createHealthyStops("e10", { isDemoPrices: true }));

    const result = await pending;
    expect(result.stops.vehicleType).toBe("e10");
    expect(result.stops.isDemoPrices).toBe(true);
    expect(mocks.findEvRouteStops).not.toHaveBeenCalled();
  });

  it("derives EV stops synchronously from the resolved Autobahn feed without calling findCombustionFuelStops", async () => {
    const route = createSampleRoute();
    const feed = createHealthyAutobahnFeed();
    const evStopsResult = createHealthyStops("ev");

    mocks.getAutobahnFeed.mockResolvedValueOnce(feed);
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findEvRouteStops.mockReturnValueOnce(evStopsResult);

    const result = await assembleTripPlan(route, "ev");

    expect(mocks.findCombustionFuelStops).not.toHaveBeenCalled();
    expect(mocks.findEvRouteStops).toHaveBeenCalledTimes(1);
    expect(mocks.findEvRouteStops).toHaveBeenCalledWith(route, feed);
    expect(result.stops).toEqual(evStopsResult);
  });

  it("falls back to an empty AutobahnFeedResult with degradedSources ['autobahn'] when getAutobahnFeed unexpectedly rejects", async () => {
    const route = createSampleRoute({ autobahnIds: ["A3", "A9"] });
    mocks.getAutobahnFeed.mockRejectedValueOnce(new Error("Unexpected autobahn crash"));
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findCombustionFuelStops.mockResolvedValueOnce(
      createHealthyStops("e10", { isDemoPrices: true }),
    );

    const result = await assembleTripPlan(route, "e10");

    expect(result.autobahn).toEqual({
      roadsQueried: ["A3", "A9"],
      roadworks: [],
      closures: [],
      warnings: [],
      parking: [],
      evStations: [],
      degradedSources: ["autobahn"],
    });
    expect(result.intelligence.summary).toEqual({
      overallRisk: "low",
      reasons: ["clear_conditions"],
    });
    expect(result.degradedSources).toEqual(["autobahn"]);
  });

  it("falls back to an empty TripIntelligenceResult when getTripIntelligence unexpectedly rejects while still fusing Autobahn risk", async () => {
    const route = createSampleRoute();
    mocks.getAutobahnFeed.mockResolvedValueOnce(
      createHealthyAutobahnFeed({
        closures: [
          {
            id: "cl-1",
            roadId: "A3",
            kind: "closure",
            title: "A3 Closure",
            description: [],
            point: { lat: 49.972, lon: 9.152 },
            isBlocked: true,
          },
        ],
      }),
    );
    mocks.getTripIntelligence.mockRejectedValueOnce(new Error("Unexpected intelligence crash"));
    mocks.findEvRouteStops.mockReturnValueOnce(createHealthyStops("ev"));

    const result = await assembleTripPlan(route, "ev");

    expect(result.intelligence).toEqual({
      weatherAlongRoute: [],
      alerts: [],
      holidayAdvisories: [],
      summary: {
        overallRisk: "high",
        reasons: ["closures_active"],
      },
      degradedSources: ["brightsky", "nina", "holidays"],
    });
    expect(result.degradedSources).toEqual(["brightsky", "nina", "holidays"]);
  });

  it("falls back to empty stops on unexpected stop lookup failure with vehicle-aware degradedSources", async () => {
    const route = createSampleRoute();

    // Combustion failure -> degradedSources: ["tankerkoenig"]
    mocks.getAutobahnFeed.mockResolvedValueOnce(createHealthyAutobahnFeed());
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findCombustionFuelStops.mockRejectedValueOnce(new Error("Unexpected stops crash"));

    const combustionResult = await assembleTripPlan(route, "diesel");
    expect(combustionResult.stops).toEqual({
      vehicleType: "diesel",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: ["tankerkoenig"],
    });
    expect(combustionResult.degradedSources).toEqual(["tankerkoenig"]);

    // EV synchronous failure -> degradedSources: []
    mocks.getAutobahnFeed.mockResolvedValueOnce(createHealthyAutobahnFeed());
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findEvRouteStops.mockImplementationOnce(() => {
      throw new Error("Unexpected EV stops crash");
    });

    const evResult = await assembleTripPlan(route, "ev");
    expect(evResult.stops).toEqual({
      vehicleType: "ev",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });
    expect(evResult.degradedSources).toEqual([]);
  });

  it("handles routeDegraded: true by enabling road-wide Autobahn fallback without spoofing route.mode, skipping route stop lookup, and prepending 'route' to degradedSources", async () => {
    const degradedRoute = createSampleRoute({
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A9", "A3", "A7"],
    });

    mocks.getAutobahnFeed.mockResolvedValueOnce(
      createHealthyAutobahnFeed({
        roadsQueried: ["A9", "A3", "A7"],
        degradedSources: ["A3:closure"],
      }),
    );
    mocks.getTripIntelligence.mockResolvedValueOnce(
      createHealthyIntelligence({ degradedSources: ["nina"] }),
    );

    const combustionResult = await assembleTripPlan(degradedRoute, "e10", { routeDegraded: true });

    expect(mocks.getAutobahnFeed).toHaveBeenCalledTimes(1);
    expect(mocks.getAutobahnFeed).toHaveBeenCalledWith(degradedRoute, {
      allowRoadWideFallback: true,
    });
    expect(mocks.getAutobahnFeed.mock.calls[0]?.[0].mode).toBe("trip");
    expect(mocks.findCombustionFuelStops).not.toHaveBeenCalled();
    expect(mocks.findEvRouteStops).not.toHaveBeenCalled();
    expect(combustionResult.stops).toEqual({
      vehicleType: "e10",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });
    expect(combustionResult.degradedSources).toEqual(["route", "A3:closure", "nina"]);

    mocks.getAutobahnFeed.mockResolvedValueOnce(
      createHealthyAutobahnFeed({ roadsQueried: ["A9", "A3", "A7"] }),
    );
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());

    const evResult = await assembleTripPlan(degradedRoute, "ev", { routeDegraded: true });

    expect(mocks.getAutobahnFeed).toHaveBeenLastCalledWith(degradedRoute, {
      allowRoadWideFallback: true,
    });
    expect(mocks.findCombustionFuelStops).not.toHaveBeenCalled();
    expect(mocks.findEvRouteStops).not.toHaveBeenCalled();
    expect(evResult.stops).toEqual({
      vehicleType: "ev",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    });
    expect(evResult.degradedSources).toEqual(["route"]);
  });
});
