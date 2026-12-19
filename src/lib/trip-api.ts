import type { GeocodeLanguage, PlaceSuggestion } from "@/modules/route-engine/types";
import type { ApiErrorCode, TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";

export const MIN_GEOCODE_QUERY_LENGTH = 2;
export const MAX_GEOCODE_QUERY_LENGTH = 200;
export const GEOCODE_DEBOUNCE_MS = 250;

const KNOWN_API_ERROR_CODES = new Set<string>([
  "VALIDATION_ERROR",
  "GEOCODE_EMPTY",
  "ROUTE_NOT_FOUND",
  "UPSTREAM_UNAVAILABLE",
  "INTERNAL_ERROR",
]);

export interface TripFormErrorMessages {
  readonly GEOCODE_EMPTY: string;
  readonly ROUTE_NOT_FOUND: string;
  readonly UPSTREAM_UNAVAILABLE: string;
  readonly generic: string;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidPlaceSuggestion(value: unknown): value is PlaceSuggestion {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.label !== "string" || value.label.trim().length === 0) {
    return false;
  }
  if (!isRecord(value.point)) {
    return false;
  }
  return (
    typeof value.point.lat === "number" &&
    Number.isFinite(value.point.lat) &&
    typeof value.point.lon === "number" &&
    Number.isFinite(value.point.lon)
  );
}

async function parseBffError(response: Response): Promise<BffApiError> {
  try {
    const raw: unknown = await response.json();
    if (isRecord(raw) && isRecord(raw.error)) {
      const rawCode = raw.error.code;
      const rawMessage = raw.error.message;
      const code =
        typeof rawCode === "string" && KNOWN_API_ERROR_CODES.has(rawCode)
          ? (rawCode as ApiErrorCode)
          : undefined;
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

  const raw: unknown = await response.json();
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

  const raw: unknown = await response.json();
  if (!isRecord(raw) || !isRecord(raw.route)) {
    throw new BffApiError(response.status, "Malformed trip plan response payload.");
  }

  return raw as unknown as TripPlanResponse;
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
