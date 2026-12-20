import type { BundeslandCode } from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";

export type { BundeslandCode, GeoPoint };

export const MAX_GEOCODE_QUERY_LENGTH = 200;

export type GeocodeLanguage = "en" | "de";

export interface PlaceSuggestion {
  label: string;
  city?: string;
  postcode?: string;
  state?: BundeslandCode;
  point: GeoPoint;
}

export interface RouteWaypoint {
  point: GeoPoint;
  distanceFromStartKm: number;
  etaIso: string;
  state?: BundeslandCode;
}

export interface RouteContext {
  mode: "trip" | "corridor";
  origin?: PlaceSuggestion;
  destination?: PlaceSuggestion;
  departureIso: string;
  distanceKm: number;
  durationMinutes: number;
  geometry: GeoPoint[];
  geometrySegments?: GeoPoint[][];
  autobahnIds: string[];
  waypoints: RouteWaypoint[];
  statesCrossed: BundeslandCode[];
}

export type RouteEngineErrorCode = "GEOCODE_EMPTY" | "ROUTE_NOT_FOUND" | "UPSTREAM_UNAVAILABLE";

export class RouteEngineError extends Error {
  readonly code: RouteEngineErrorCode;

  constructor(code: RouteEngineErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "RouteEngineError";
    this.code = code;
  }
}

export function isRouteEngineError(error: unknown): error is RouteEngineError {
  return error instanceof RouteEngineError;
}
