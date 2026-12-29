import "server-only";
import type { BundeslandCode, VehicleFuelType } from "@/lib/domain";
import type { TripRoutePreset } from "@/lib/trip-presets";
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
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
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
  readonly fallbackCorridorAutobahnFeed?: boolean;
}

export function buildFallbackTripRoute(
  preset: TripRoutePreset,
  departureIso: string,
): RouteContext {
  const statesCrossed: BundeslandCode[] = [];
  for (const state of [preset.origin.state, preset.destination.state]) {
    if (state !== undefined && !statesCrossed.includes(state)) {
      statesCrossed.push(state);
    }
  }

  const originWaypoint: RouteWaypoint = {
    point: preset.origin.point,
    distanceFromStartKm: 0,
    etaIso: departureIso,
    ...(preset.origin.state !== undefined ? { state: preset.origin.state } : {}),
  };
  const destinationWaypoint: RouteWaypoint = {
    point: preset.destination.point,
    distanceFromStartKm: 0,
    etaIso: departureIso,
    ...(preset.destination.state !== undefined ? { state: preset.destination.state } : {}),
  };

  return {
    mode: "trip",
    origin: preset.origin,
    destination: preset.destination,
    departureIso,
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: [...preset.fallbackAutobahnIds],
    waypoints: [originWaypoint, destinationWaypoint],
    statesCrossed,
  };
}

export async function assembleTripPlan(
  route: RouteContext,
  vehicleType: VehicleFuelType,
  options?: AssembleTripPlanOptions,
): Promise<TripPlanResponse> {
  const autobahnFeedRoute: RouteContext =
    options?.fallbackCorridorAutobahnFeed === true ? { ...route, mode: "corridor" } : route;

  const [autobahn, rawIntelligence, combustionStops] = await Promise.all([
    withFallback(
      () => getAutobahnFeed(autobahnFeedRoute),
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
