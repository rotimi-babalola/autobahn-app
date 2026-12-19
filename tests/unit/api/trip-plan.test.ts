import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed";
import type { FuelEvStopsResult } from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence";

const mocks = vi.hoisted(() => ({
  getAutobahnFeed: vi.fn<() => Promise<AutobahnFeedResult>>(),
  getTripIntelligence: vi.fn<() => Promise<TripIntelligenceResult>>(),
  findRouteStops: vi.fn<() => Promise<FuelEvStopsResult>>(),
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
    findRouteStops: mocks.findRouteStops,
  };
});

import { assembleTripPlan, mergeDegradedSources } from "@/app/api/_lib/trip-plan";

const TRIP_PLAN_ASSEMBLER_PATH = path.resolve(
  import.meta.dirname,
  "../../../src/app/api/_lib/trip-plan.ts",
);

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
  return {
    roadsQueried: ["A3"],
    roadworks: [],
    closures: [],
    warnings: [],
    webcams: [],
    parking: [],
    evStations: [],
    degradedSources: [],
    ...overrides,
  };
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

describe("server-only trip-plan assembler (src/app/api/_lib/trip-plan.ts)", () => {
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
        ["A3:webcam", "  ", "", " A3:closure ", "A3:webcam"],
        ["brightsky", "nina", "A3:closure", "holidays"],
        ["tankerkoenig", "brightsky", "   "],
      ),
    ).toEqual(["A3:webcam", "A3:closure", "brightsky", "nina", "holidays", "tankerkoenig"]);

    expect(mergeDegradedSources([], [], [])).toEqual([]);
  });

  it("falls back to an empty AutobahnFeedResult with degradedSources ['autobahn'] when getAutobahnFeed unexpectedly rejects", async () => {
    const route = createSampleRoute({ autobahnIds: ["A3", "A9"] });
    mocks.getAutobahnFeed.mockRejectedValueOnce(new Error("Unexpected autobahn crash"));
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findRouteStops.mockResolvedValueOnce(createHealthyStops("e10", { isDemoPrices: true }));

    const result = await assembleTripPlan(route, "e10");

    expect(result.autobahn).toEqual({
      roadsQueried: ["A3", "A9"],
      roadworks: [],
      closures: [],
      warnings: [],
      webcams: [],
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
    mocks.findRouteStops.mockResolvedValueOnce(createHealthyStops("ev"));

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

  it("falls back to empty stops on unexpected findRouteStops failure with vehicle-aware degradedSources", async () => {
    const route = createSampleRoute();

    // Combustion failure -> degradedSources: ["tankerkoenig"]
    mocks.getAutobahnFeed.mockResolvedValueOnce(createHealthyAutobahnFeed());
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findRouteStops.mockRejectedValueOnce(new Error("Unexpected stops crash"));

    const combustionResult = await assembleTripPlan(route, "diesel");
    expect(combustionResult.stops).toEqual({
      vehicleType: "diesel",
      isDemoPrices: false,
      fuelStops: [],
      evStops: [],
      degradedSources: ["tankerkoenig"],
    });
    expect(combustionResult.degradedSources).toEqual(["tankerkoenig"]);

    // EV failure -> degradedSources: []
    mocks.getAutobahnFeed.mockResolvedValueOnce(createHealthyAutobahnFeed());
    mocks.getTripIntelligence.mockResolvedValueOnce(createHealthyIntelligence());
    mocks.findRouteStops.mockRejectedValueOnce(new Error("Unexpected EV stops crash"));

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
});
