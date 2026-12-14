import { z } from "zod";
import { RouteEngineError, type GeoPoint } from "./types";

const AUTOBAHN_ID_REGEX = /^A\s?(\d{1,3})$/i;
const DepartureIsoSchema = z.string().datetime({ offset: true });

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

export function roundToOneDecimal(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

export function normalizeAutobahnId(raw: string): string | undefined {
  const match = AUTOBAHN_ID_REGEX.exec(raw.trim());
  if (!match) {
    return undefined;
  }
  return `A${match[1]}`;
}

export function parseDepartureIso(departureIso: string): ParsedDeparture {
  const normalized = departureIso.trim().toUpperCase();
  if (DepartureIsoSchema.safeParse(normalized).success) {
    const epochMs = Date.parse(normalized);
    if (Number.isFinite(epochMs)) {
      return {
        epochMs,
        isoUtc: new Date(epochMs).toISOString(),
      };
    }
  }

  throw new RouteEngineError(
    "ROUTE_NOT_FOUND",
    `Invalid departure ISO-8601 timestamp: "${departureIso}".`,
  );
}
