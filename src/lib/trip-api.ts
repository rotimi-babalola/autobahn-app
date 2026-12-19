import { isBundeslandCode } from "@/lib/bundesland";
import {
  normalizeAutobahnId,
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

export async function fetchPlaceSuggestions(
  query: string,
  lang: GeocodeLanguage,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const params = new URLSearchParams({
    q: query.trim(),
    lang,
  });

  const response = await fetch(`/api/geocode?${params.toString()}`, {
    method: "GET",
    headers: {
      accept: "application/json",
    },
    signal,
  });

  if (!response.ok) {
    throw await parseBffError(response);
  }

  const raw = await readJsonBody(response, "Malformed geocode response payload.");
  if (!Array.isArray(raw)) {
    throw new BffApiError(response.status, "Malformed geocode response payload.");
  }

  return raw.filter(isValidPlaceSuggestion);
}

export async function submitTripPlan(
  payload: TripPlanRequest,
  signal?: AbortSignal,
): Promise<TripPlanResponse> {
  const response = await fetch("/api/trip", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw await parseBffError(response);
  }

  const raw = await readJsonBody(response, "Malformed trip plan response payload.");
  if (!isTripPlanResponse(raw)) {
    throw new BffApiError(response.status, "Malformed trip plan response payload.");
  }

  return raw;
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
  const response = await fetch("/api/roads", {
    method: "GET",
    headers: {
      accept: "application/json",
    },
    signal,
  });

  if (!response.ok) {
    throw await parseBffError(response);
  }

  const raw = await readJsonBody(response, "Malformed roads catalog response payload.");
  if (!Array.isArray(raw)) {
    throw new BffApiError(response.status, "Malformed roads catalog response payload.");
  }

  const seen = new Set<string>();
  const roads: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      continue;
    }
    const normalized = normalizeAutobahnId(entry);
    if (normalized === undefined || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    roads.push(normalized);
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

  const response = await fetch(
    `/api/corridor/${encodeURIComponent(roadId)}?${searchParams.toString()}`,
    {
      method: "GET",
      headers: {
        accept: "application/json",
      },
      signal,
    },
  );

  if (!response.ok) {
    throw await parseBffError(response);
  }

  const raw = await readJsonBody(response, "Malformed corridor plan response payload.");
  if (!isTripPlanResponse(raw)) {
    throw new BffApiError(response.status, "Malformed corridor plan response payload.");
  }

  return raw;
}

export function mapCorridorApiError(error: unknown, errors: CorridorFormErrorMessages): string {
  if (error instanceof BffApiError && error.code === "UPSTREAM_UNAVAILABLE") {
    return errors.UPSTREAM_UNAVAILABLE;
  }

  return errors.generic;
}
