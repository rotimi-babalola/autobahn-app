import "server-only";
import { assertServerRuntime } from "@/lib/env";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";
import { deriveEvStops } from "./ev-stops";
import { findCombustionFuelStops } from "./tankerkoenig";
import type {
  CombustionFuelType,
  EvStop,
  FuelEvStopsDegradedSource,
  FuelEvStopsResult,
  FuelStop,
  VehicleFuelType,
} from "./types";

assertServerRuntime("Server-only module fuel-ev-stops");

export function findEvRouteStops(
  route: RouteContext,
  autobahnFeed: AutobahnFeedResult,
): FuelEvStopsResult {
  assertServerRuntime("Server-only module fuel-ev-stops");

  return {
    vehicleType: "ev",
    isDemoPrices: false,
    fuelStops: [],
    evStops: deriveEvStops(route, autobahnFeed),
    degradedSources: [],
  };
}

export async function findRouteStops(
  route: RouteContext,
  autobahnFeed: AutobahnFeedResult,
  vehicleType: VehicleFuelType,
): Promise<FuelEvStopsResult> {
  assertServerRuntime("Server-only module fuel-ev-stops");

  if (vehicleType === "ev") {
    return findEvRouteStops(route, autobahnFeed);
  }

  return findCombustionFuelStops(route, vehicleType);
}

export { findCombustionFuelStops };
export type {
  CombustionFuelType,
  EvStop,
  FuelEvStopsDegradedSource,
  FuelEvStopsResult,
  FuelStop,
  VehicleFuelType,
};
