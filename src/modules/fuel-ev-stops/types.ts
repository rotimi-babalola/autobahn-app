import type { KnownDegradedSource, VehicleFuelType } from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";

export type { VehicleFuelType };

export type CombustionFuelType = Exclude<VehicleFuelType, "ev">;
export type FuelEvStopsDegradedSource = Extract<KnownDegradedSource, "tankerkoenig">;

export interface FuelStop {
  id: string;
  name: string;
  brand: string;
  street: string;
  place: string;
  postCode: string;
  point: GeoPoint;
  priceEur: number;
  fuelType: CombustionFuelType;
  isOpen: boolean;
  distanceFromRouteKm: number;
  routeProgressKm: number;
  savingsVsRouteAvgCents?: number;
}

export interface EvStop {
  id: string;
  roadId: string;
  title: string;
  subtitle?: string;
  description: string[];
  point: GeoPoint;
  maxPowerKw?: number;
  distanceFromRouteKm: number;
  routeProgressKm: number;
}

export interface FuelEvStopsResult {
  vehicleType: VehicleFuelType;
  isDemoPrices: boolean;
  routeAveragePriceEur?: number;
  fuelStops: FuelStop[];
  evStops: EvStop[];
  degradedSources: FuelEvStopsDegradedSource[];
}
