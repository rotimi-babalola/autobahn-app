import { z } from "zod";
import { RouteEngineError, type GeoPoint } from "./types";

const IsoDateTimeWithOffsetSchema = z.string().datetime({ offset: true });

export const GeoJsonCoordinateSchema = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90),
]);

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
