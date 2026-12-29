import "server-only";
import type { VehicleFuelType } from "@/lib/domain";
import {
  createEmptyAutobahnFeed,
  getAutobahnFeed,
  type AutobahnFeedResult,
} from "@/modules/autobahn-feed";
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

export interface AssembleTripPlanOptions {
  readonly routeDegraded?: boolean;
}

function createEmptyStops(vehicleType: VehicleFuelType): FuelEvStopsResult {
  return {
    vehicleType,
    isDemoPrices: false,
    fuelStops: [],
    evStops: [],
    degradedSources: [],
  };
}

export async function assembleTripPlan(
  route: RouteContext,
  vehicleType: VehicleFuelType,
  options?: AssembleTripPlanOptions,
): Promise<TripPlanResponse> {
  const routeDegraded = options?.routeDegraded === true;
  const skipRouteStopLookup =
    routeDegraded || (route.mode === "trip" && route.geometry.length === 0);

  const [autobahn, rawIntelligence, combustionStops] = await Promise.all([
    withFallback(
      () =>
        routeDegraded
          ? getAutobahnFeed(route, { allowRoadWideFallback: true })
          : getAutobahnFeed(route),
      (): AutobahnFeedResult =>
        createEmptyAutobahnFeed({
          roadsQueried: [...route.autobahnIds],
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
      : skipRouteStopLookup
        ? createEmptyStops(vehicleType)
        : withFallback(
            () => findCombustionFuelStops(route, vehicleType),
            (): FuelEvStopsResult => ({
              ...createEmptyStops(vehicleType),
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
    (skipRouteStopLookup
      ? createEmptyStops("ev")
      : withSyncFallback(
          () => findEvRouteStops(route, autobahn),
          (): FuelEvStopsResult => createEmptyStops("ev"),
        ));

  return {
    route,
    autobahn,
    intelligence,
    stops,
    degradedSources: mergeDegradedSources(
      routeDegraded ? ["route"] : [],
      autobahn.degradedSources,
      intelligence.degradedSources,
      stops.degradedSources,
    ),
  };
}
