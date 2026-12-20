import { z } from "zod";
import { RouteEngineError, type GeoPoint } from "./types";

export const GEOCODE_USER_AGENT =
  "AutobahnCoPilot/1.0 (+https://github.com/rotimi-babalola/autobahn-app)";

const IsoDateTimeWithOffsetSchema = z.string().datetime({ offset: true });
const GERMAN_COUNTRY_NAMES = new Set(["de", "deu", "deutschland", "germany"]);

export const optionalTrimmedString = z
  .string()
  .nullish()
  .transform((value) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

export const LatitudeSchema = z.number().finite().min(-90).max(90);
export const LongitudeSchema = z.number().finite().min(-180).max(180);

function parseCoordinateInput(value: unknown): unknown {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? Number(trimmed) : Number.NaN;
  }
  return value;
}

export const CoercedLatitudeSchema = z.preprocess(parseCoordinateInput, LatitudeSchema);
export const CoercedLongitudeSchema = z.preprocess(parseCoordinateInput, LongitudeSchema);

export const GeoJsonCoordinateSchema = z.tuple([LongitudeSchema, LatitudeSchema]);

export type GermanCountryMatch = "german" | "foreign" | "unknown";

export function classifyGermanCountry(
  countryCode: string | undefined,
  country: string | undefined,
): GermanCountryMatch {
  if (countryCode !== undefined) {
    return countryCode.toUpperCase() === "DE" ? "german" : "foreign";
  }
  if (country !== undefined) {
    return GERMAN_COUNTRY_NAMES.has(country.toLowerCase()) ? "german" : "foreign";
  }
  return "unknown";
}

export interface ParsedDeparture {
  readonly epochMs: number;
  readonly isoUtc: string;
}

export function geoJsonCoordinateToGeoPoint(coordinate: readonly [number, number]): GeoPoint {
  return {
    lat: coordinate[1],
    lon: coordinate[0],
  };
}

export function tryParseDepartureIso(departureIso: string): ParsedDeparture | undefined {
  const normalized = departureIso.trim().toUpperCase();
  if (!IsoDateTimeWithOffsetSchema.safeParse(normalized).success) {
    return undefined;
  }

  const epochMs = Date.parse(normalized);
  if (!Number.isFinite(epochMs)) {
    return undefined;
  }

  return {
    epochMs,
    isoUtc: new Date(epochMs).toISOString(),
  };
}

export function parseDepartureIso(departureIso: string): ParsedDeparture {
  const parsed = tryParseDepartureIso(departureIso);
  if (parsed !== undefined) {
    return parsed;
  }

  throw new RouteEngineError(
    "ROUTE_NOT_FOUND",
    `Invalid departure ISO-8601 timestamp: "${departureIso}".`,
  );
}
