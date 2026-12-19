import "server-only";
import type { VehicleFuelType } from "@/lib/domain";
import { getAutobahnFeed, type AutobahnFeedResult } from "@/modules/autobahn-feed";
import { findRouteStops, type FuelEvStopsResult } from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";
import {
  computeTripRiskSummary,
  getTripIntelligence,
  type TripIntelligenceResult,
} from "@/modules/trip-intelligence";
import type { TripPlanResponse } from "@/types/trip-plan";

function createFallbackAutobahnFeed(route: RouteContext): AutobahnFeedResult {
  return {
    roadsQueried: [...route.autobahnIds],
    roadworks: [],
    closures: [],
    warnings: [],
    webcams: [],
    parking: [],
    evStations: [],
    degradedSources: ["autobahn"],
  };
}

function createFallbackTripIntelligence(): TripIntelligenceResult {
  return {
    weatherAlongRoute: [],
    alerts: [],
    holidayAdvisories: [],
    summary: {
      overallRisk: "low",
      reasons: ["clear_conditions"],
    },
    degradedSources: ["brightsky", "nina", "holidays"],
  };
}

function createFallbackStops(vehicleType: VehicleFuelType): FuelEvStopsResult {
  return {
    vehicleType,
    isDemoPrices: false,
    fuelStops: [],
    evStops: [],
    degradedSources: vehicleType === "ev" ? [] : ["tankerkoenig"],
  };
}

async function safeGetAutobahnFeed(route: RouteContext): Promise<AutobahnFeedResult> {
  try {
    return await getAutobahnFeed(route);
  } catch {
    return createFallbackAutobahnFeed(route);
  }
}

async function safeGetTripIntelligence(route: RouteContext): Promise<TripIntelligenceResult> {
  try {
    return await getTripIntelligence(route);
  } catch {
    return createFallbackTripIntelligence();
  }
}

async function safeFindRouteStops(
  route: RouteContext,
  autobahn: AutobahnFeedResult,
  vehicleType: VehicleFuelType,
): Promise<FuelEvStopsResult> {
  try {
    return await findRouteStops(route, autobahn, vehicleType);
  } catch {
    return createFallbackStops(vehicleType);
  }
}

export function mergeDegradedSources(...sourceLists: ReadonlyArray<readonly string[]>): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const list of sourceLists) {
    for (const rawSource of list) {
      const normalized = rawSource.trim();
      if (normalized.length === 0 || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      merged.push(normalized);
    }
  }

  return merged;
}

export async function assembleTripPlan(
  route: RouteContext,
  vehicleType: VehicleFuelType,
): Promise<TripPlanResponse> {
  const [autobahn, rawIntelligence] = await Promise.all([
    safeGetAutobahnFeed(route),
    safeGetTripIntelligence(route),
  ]);

  const summary = computeTripRiskSummary({
    weatherAlongRoute: rawIntelligence.weatherAlongRoute,
    alerts: rawIntelligence.alerts,
    holidayAdvisories: rawIntelligence.holidayAdvisories,
    autobahnStats: {
      closuresCount: autobahn.closures.length,
      roadworksCount: autobahn.roadworks.length,
      warningsCount: autobahn.warnings.length,
    },
  });

  const intelligence: TripIntelligenceResult = {
    ...rawIntelligence,
    summary,
  };

  const stops = await safeFindRouteStops(route, autobahn, vehicleType);

  return {
    route,
    autobahn,
    intelligence,
    stops,
    degradedSources: mergeDegradedSources(
      autobahn.degradedSources,
      intelligence.degradedSources,
      stops.degradedSources,
    ),
  };
}
