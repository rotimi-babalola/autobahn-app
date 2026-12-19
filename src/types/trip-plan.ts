import type { VehicleFuelType } from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed/types";
import type { FuelEvStopsResult } from "@/modules/fuel-ev-stops/types";
import type { RouteContext, RouteEngineErrorCode } from "@/modules/route-engine/types";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence/types";

export type ApiErrorCode = "VALIDATION_ERROR" | RouteEngineErrorCode | "INTERNAL_ERROR";

export interface ApiValidationIssue {
  path: string;
  message: string;
}

export interface ApiErrorResponse {
  error: {
    code: ApiErrorCode;
    message: string;
    issues?: ApiValidationIssue[];
  };
}

export interface TripPlanRequest {
  origin: GeoPoint;
  destination: GeoPoint;
  departureIso: string;
  vehicleType: VehicleFuelType;
}

export interface TripPlanResponse {
  route: RouteContext;
  autobahn: AutobahnFeedResult;
  intelligence: TripIntelligenceResult;
  stops: FuelEvStopsResult;
  degradedSources: string[];
}
