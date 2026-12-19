import { isBundeslandCode } from "@/lib/bundesland";
import {
  normalizeUniqueRoadIds,
  VEHICLE_FUEL_TYPES,
  type RiskLevel,
  type VehicleFuelType,
} from "@/lib/domain";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { AutobahnFeedResult } from "@/modules/autobahn-feed/types";
import type { FuelEvStopsResult } from "@/modules/fuel-ev-stops/types";
import {
  MAX_GEOCODE_QUERY_LENGTH,
  type GeocodeLanguage,
  type PlaceSuggestion,
  type RouteContext,
} from "@/modules/route-engine/types";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence/types";
import type { ApiErrorCode, TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";

export { MAX_GEOCODE_QUERY_LENGTH };
export const MIN_GEOCODE_QUERY_LENGTH = 2;
export const GEOCODE_DEBOUNCE_MS = 250;

const API_ERROR_CODE_MAP: Record<ApiErrorCode, true> = {
  VALIDATION_ERROR: true,
  GEOCODE_EMPTY: true,
  ROUTE_NOT_FOUND: true,
  UPSTREAM_UNAVAILABLE: true,
  INTERNAL_ERROR: true,
};

const RISK_LEVEL_MAP: Record<RiskLevel, true> = {
  low: true,
  moderate: true,
  high: true,
};

const VEHICLE_FUEL_TYPE_SET: ReadonlySet<string> = new Set(VEHICLE_FUEL_TYPES);

export interface TripFormErrorMessages {
  readonly GEOCODE_EMPTY: string;
  readonly ROUTE_NOT_FOUND: string;
  readonly UPSTREAM_UNAVAILABLE: string;
  readonly generic: string;
}

export interface CorridorFormErrorMessages {
  readonly UPSTREAM_UNAVAILABLE: string;
  readonly generic: string;
}

export interface CorridorPlanParams {
  readonly departureIso: string;
  readonly vehicleType: VehicleFuelType;
}

export class BffApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | undefined;

  constructor(status: number, message: string, code?: ApiErrorCode) {
    super(message);
    this.name = "BffApiError";
    this.status = status;
    this.code = code;
  }
}

export function isSameSuggestionLabel(
  inputValue: string,
  suggestion: PlaceSuggestion | null,
): boolean {
  return suggestion !== null && inputValue === suggestion.label;
}

function hasOwnKey<K extends string>(map: Record<K, true>, value: unknown): value is K {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(map, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isGeoPoint(value: unknown): value is GeoPoint {
  return (
    isRecord(value) &&
    typeof value.lat === "number" &&
    typeof value.lon === "number" &&
    isValidGeoPoint({ lat: value.lat, lon: value.lon })
  );
}

function isValidPlaceSuggestion(value: unknown): value is PlaceSuggestion {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.label !== "string" || value.label.trim().length === 0) {
    return false;
  }
  if (value.city !== undefined && typeof value.city !== "string") {
    return false;
  }
  if (value.postcode !== undefined && typeof value.postcode !== "string") {
    return false;
  }
  if (
    value.state !== undefined &&
    (typeof value.state !== "string" || !isBundeslandCode(value.state))
  ) {
    return false;
  }
  return isGeoPoint(value.point);
}

function isRouteContext(value: unknown): value is RouteContext {
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.mode === "trip" || value.mode === "corridor") &&
    (value.origin === undefined || isValidPlaceSuggestion(value.origin)) &&
    (value.destination === undefined || isValidPlaceSuggestion(value.destination)) &&
    typeof value.departureIso === "string" &&
    typeof value.distanceKm === "number" &&
    Number.isFinite(value.distanceKm) &&
    typeof value.durationMinutes === "number" &&
    Number.isFinite(value.durationMinutes) &&
    Array.isArray(value.geometry) &&
    value.geometry.every(isGeoPoint) &&
    isStringArray(value.autobahnIds) &&
    Array.isArray(value.waypoints) &&
    Array.isArray(value.statesCrossed) &&
    value.statesCrossed.every((item) => typeof item === "string" && isBundeslandCode(item))
  );
}

function isAutobahnFeedResult(value: unknown): value is AutobahnFeedResult {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isStringArray(value.roadsQueried) &&
    Array.isArray(value.roadworks) &&
    Array.isArray(value.closures) &&
    Array.isArray(value.warnings) &&
    Array.isArray(value.webcams) &&
    Array.isArray(value.parking) &&
    Array.isArray(value.evStations) &&
    isStringArray(value.degradedSources)
  );
}

function isTripIntelligenceResult(value: unknown): value is TripIntelligenceResult {
  if (!isRecord(value)) {
    return false;
  }
  return (
    Array.isArray(value.weatherAlongRoute) &&
    Array.isArray(value.alerts) &&
    Array.isArray(value.holidayAdvisories) &&
    isRecord(value.summary) &&
    hasOwnKey(RISK_LEVEL_MAP, value.summary.overallRisk) &&
    isStringArray(value.summary.reasons) &&
    isStringArray(value.degradedSources)
  );
}

function isFuelEvStopsResult(value: unknown): value is FuelEvStopsResult {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.vehicleType === "string" &&
    VEHICLE_FUEL_TYPE_SET.has(value.vehicleType) &&
    typeof value.isDemoPrices === "boolean" &&
    (value.routeAveragePriceEur === undefined ||
      (typeof value.routeAveragePriceEur === "number" &&
        Number.isFinite(value.routeAveragePriceEur))) &&
    Array.isArray(value.fuelStops) &&
    Array.isArray(value.evStops) &&
    isStringArray(value.degradedSources)
  );
}

/**
 * Same-origin BFF envelope guard for `/api/trip` and `/api/corridor/[roadId]` responses.
 * Validates top-level sections, scalar/enum fields, coordinates, optional endpoint metadata,
 * and array envelopes without deep per-element validation of large nested DTO arrays.
 */
export function isTripPlanResponse(value: unknown): value is TripPlanResponse {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isRouteContext(value.route) &&
    isAutobahnFeedResult(value.autobahn) &&
    isTripIntelligenceResult(value.intelligence) &&
    isFuelEvStopsResult(value.stops) &&
    isStringArray(value.degradedSources)
  );
}

async function readJsonBody(response: Response, errorMessage: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new BffApiError(response.status, errorMessage);
  }
}

async function parseBffError(response: Response): Promise<BffApiError> {
  try {
    const raw: unknown = await response.json();
    if (isRecord(raw) && isRecord(raw.error)) {
      const code = hasOwnKey(API_ERROR_CODE_MAP, raw.error.code) ? raw.error.code : undefined;
      const rawMessage = raw.error.message;
      const message =
        typeof rawMessage === "string" && rawMessage.trim().length > 0
          ? rawMessage
          : `Request failed with status ${response.status}.`;
      return new BffApiError(response.status, message, code);
    }
  } catch {
    // Non-JSON error body; fall back to HTTP status.
  }

  return new BffApiError(response.status, `Request failed with status ${response.status}.`);
}

async function requestBffJson(
  url: string,
  init: {
    readonly method: "GET" | "POST";
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
  malformedMessage: string,
): Promise<{ readonly status: number; readonly data: unknown }> {
  const headers: Record<string, string> = {
    accept: "application/json",
  };
  if (init.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(url, {
    method: init.method,
    headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
    signal: init.signal,
  });

  if (!response.ok) {
    throw await parseBffError(response);
  }

  const data = await readJsonBody(response, malformedMessage);
  return { status: response.status, data };
}

export async function fetchPlaceSuggestions(
  query: string,
  lang: GeocodeLanguage,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const params = new URLSearchParams({
    q: query.trim(),
    lang,
  });
  const malformedMessage = "Malformed geocode response payload.";
  const { status, data } = await requestBffJson(
    `/api/geocode?${params.toString()}`,
    { method: "GET", signal },
    malformedMessage,
  );
  if (!Array.isArray(data)) {
    throw new BffApiError(status, malformedMessage);
  }

  return data.filter(isValidPlaceSuggestion);
}

export async function submitTripPlan(
  payload: TripPlanRequest,
  signal?: AbortSignal,
): Promise<TripPlanResponse> {
  const malformedMessage = "Malformed trip plan response payload.";
  const { status, data } = await requestBffJson(
    "/api/trip",
    { method: "POST", body: JSON.stringify(payload), signal },
    malformedMessage,
  );
  if (!isTripPlanResponse(data)) {
    throw new BffApiError(status, malformedMessage);
  }

  return data;
}

export function mapTripApiError(error: unknown, errors: TripFormErrorMessages): string {
  if (error instanceof BffApiError) {
    switch (error.code) {
      case "GEOCODE_EMPTY":
        return errors.GEOCODE_EMPTY;
      case "ROUTE_NOT_FOUND":
        return errors.ROUTE_NOT_FOUND;
      case "UPSTREAM_UNAVAILABLE":
        return errors.UPSTREAM_UNAVAILABLE;
      default:
        return errors.generic;
    }
  }

  return errors.generic;
}

export async function fetchAutobahnRoads(signal?: AbortSignal): Promise<string[]> {
  const malformedMessage = "Malformed roads catalog response payload.";
  const { status, data } = await requestBffJson(
    "/api/roads",
    { method: "GET", signal },
    malformedMessage,
  );
  if (!Array.isArray(data)) {
    throw new BffApiError(status, malformedMessage);
  }

  const roads = normalizeUniqueRoadIds(data);
  if (data.length > 0 && roads.length === 0) {
    throw new BffApiError(status, malformedMessage);
  }

  return roads;
}

export async function submitCorridorPlan(
  roadId: string,
  params: CorridorPlanParams,
  signal?: AbortSignal,
): Promise<TripPlanResponse> {
  const searchParams = new URLSearchParams({
    departureIso: params.departureIso,
    vehicleType: params.vehicleType,
  });
  const malformedMessage = "Malformed corridor plan response payload.";
  const { status, data } = await requestBffJson(
    `/api/corridor/${encodeURIComponent(roadId)}?${searchParams.toString()}`,
    { method: "GET", signal },
    malformedMessage,
  );
  if (!isTripPlanResponse(data)) {
    throw new BffApiError(status, malformedMessage);
  }

  return data;
}

export function mapCorridorApiError(error: unknown, errors: CorridorFormErrorMessages): string {
  if (error instanceof BffApiError && error.code === "UPSTREAM_UNAVAILABLE") {
    return errors.UPSTREAM_UNAVAILABLE;
  }

  return errors.generic;
}
