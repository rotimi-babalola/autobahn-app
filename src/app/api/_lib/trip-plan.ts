import "server-only";
import type { VehicleFuelType } from "@/lib/domain";
import { getAutobahnFeed, type AutobahnFeedResult } from "@/modules/autobahn-feed";
import {
  findCombustionFuelStops,
  findEvRouteStops,
  type FuelEvStopsResult,
} from "@/modules/fuel-ev-stops";
import type { RouteContext } from "@/modules/route-engine";
import {
  computeTripRiskSummary,
  getTripIntelligence,
  type TripIntelligenceResult,
} from "@/modules/trip-intelligence";
import type { TripPlanResponse } from "@/types/trip-plan";

type RawTripIntelligence = Omit<TripIntelligenceResult, "summary">;

async function withFallback<T>(run: () => T | Promise<T>, fallback: () => T): Promise<T> {
  try {
    return await run();
  } catch {
    return fallback();
  }
}

function withSyncFallback<T>(run: () => T, fallback: () => T): T {
  try {
    return run();
  } catch {
    return fallback();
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
  const [autobahn, rawIntelligence, combustionStops] = await Promise.all([
    withFallback(
      () => getAutobahnFeed(route),
      (): AutobahnFeedResult => ({
        roadsQueried: [...route.autobahnIds],
        roadworks: [],
        closures: [],
        warnings: [],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: ["autobahn"],
      }),
    ),
    withFallback<RawTripIntelligence>(
      () => getTripIntelligence(route),
      (): RawTripIntelligence => ({
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        degradedSources: ["brightsky", "nina", "holidays"],
      }),
    ),
    vehicleType === "ev"
      ? undefined
      : withFallback(
          () => findCombustionFuelStops(route, vehicleType),
          (): FuelEvStopsResult => ({
            vehicleType,
            isDemoPrices: false,
            fuelStops: [],
            evStops: [],
            degradedSources: ["tankerkoenig"],
          }),
        ),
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
    weatherAlongRoute: rawIntelligence.weatherAlongRoute,
    alerts: rawIntelligence.alerts,
    holidayAdvisories: rawIntelligence.holidayAdvisories,
    degradedSources: rawIntelligence.degradedSources,
    summary,
  };

  const stops: FuelEvStopsResult =
    combustionStops ??
    withSyncFallback(
      () => findEvRouteStops(route, autobahn),
      (): FuelEvStopsResult => ({
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      }),
    );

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
