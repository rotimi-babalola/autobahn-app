import "server-only";
import { assertServerRuntime } from "@/lib/env";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";
import { deriveEvStops } from "./ev-stops";
import { findCombustionFuelStops } from "./tankerkoenig";
import type {
  EvStop,
  FuelEvStopsDegradedSource,
  FuelEvStopsResult,
  FuelStop,
  VehicleFuelType,
} from "./types";

assertServerRuntime("Server-only module fuel-ev-stops");

export async function findRouteStops(
  route: RouteContext,
  autobahnFeed: AutobahnFeedResult,
  vehicleType: VehicleFuelType,
): Promise<FuelEvStopsResult> {
  assertServerRuntime("Server-only module fuel-ev-stops");

  if (vehicleType === "ev") {
    return {
      vehicleType: "ev",
      isDemoPrices: false,
      fuelStops: [],
      evStops: deriveEvStops(route, autobahnFeed),
      degradedSources: [],
    };
  }

  return findCombustionFuelStops(route, vehicleType);
}

export type { EvStop, FuelEvStopsDegradedSource, FuelEvStopsResult, FuelStop, VehicleFuelType };
