import "server-only";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";
import { deriveEvStops } from "./ev-stops";
import { assertServerRuntime } from "./shared";
import type { EvStop, FuelEvStopsResult, FuelStop, VehicleFuelType } from "./types";

assertServerRuntime();

export async function findRouteStops(
  route: RouteContext,
  autobahnFeed: AutobahnFeedResult,
  vehicleType: VehicleFuelType,
): Promise<FuelEvStopsResult> {
  assertServerRuntime();

  if (vehicleType === "ev") {
    return {
      vehicleType: "ev",
      isDemoPrices: false,
      fuelStops: [],
      evStops: deriveEvStops(route, autobahnFeed),
      degradedSources: [],
    };
  }

  return {
    vehicleType,
    isDemoPrices: false,
    fuelStops: [],
    evStops: [],
    degradedSources: [],
  };
}

export type { EvStop, FuelEvStopsResult, FuelStop, VehicleFuelType };
