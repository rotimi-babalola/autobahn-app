import { z } from "zod";
import { isValidGeoPoint, type GeoPoint, type PreparedPolyline } from "@/lib/geo";
import { collectBundeslandCodesFromMetadata, normalizeNonEmptyString } from "./shared";
import type { BundeslandCode } from "./types";

export const DEFAULT_ALERT_PROXIMITY_KM = 25;

const RawGeoJsonFeatureCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: z.record(z.unknown()).nullable().optional(),
      geometry: z
        .object({
          type: z.string(),
          coordinates: z.unknown().optional(),
          geometries: z.array(z.unknown()).optional(),
        })
        .nullable()
        .optional(),
    }),
  ),
});

export interface ParsedPolygon {
  readonly outer: readonly GeoPoint[];
  readonly holes: ReadonlyArray<readonly GeoPoint[]>;
}

export interface ParsedWarningGeoJson {
  readonly description?: string;
  readonly states: readonly BundeslandCode[];
  readonly points: readonly GeoPoint[];
  readonly polygons: readonly ParsedPolygon[];
}

function parseGeoJsonPosition(raw: unknown): GeoPoint | undefined {
  if (!Array.isArray(raw) || raw.length < 2) {
    return undefined;
  }
  const lon = raw[0];
  const lat = raw[1];
  if (typeof lon !== "number" || typeof lat !== "number") {
    return undefined;
  }
  const point: GeoPoint = { lat, lon };
  return isValidGeoPoint(point) ? point : undefined;
}

function parseGeoJsonRing(raw: unknown): GeoPoint[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const ring: GeoPoint[] = [];
  for (const pos of raw) {
    const point = parseGeoJsonPosition(pos);
    if (point !== undefined) {
      ring.push(point);
    }
  }
  return ring;
}

function computeRingCentroid(ring: readonly GeoPoint[]): GeoPoint | undefined {
  if (ring.length === 0) {
    return undefined;
  }
  let latSum = 0;
  let lonSum = 0;
  for (const point of ring) {
    latSum += point.lat;
    lonSum += point.lon;
  }
  const centroid: GeoPoint = {
    lat: latSum / ring.length,
    lon: lonSum / ring.length,
  };
  return isValidGeoPoint(centroid) ? centroid : undefined;
}

function isPointInRing(point: GeoPoint, ring: readonly GeoPoint[]): boolean {
  if (ring.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i].lon;
    const yi = ring[i].lat;
    const xj = ring[j].lon;
    const yj = ring[j].lat;

    const intersects =
      yi > point.lat !== yj > point.lat &&
      point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi;

    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

export function isPointInPolygon(point: GeoPoint, polygon: ParsedPolygon): boolean {
  if (!isPointInRing(point, polygon.outer)) {
    return false;
  }
  for (const hole of polygon.holes) {
    if (isPointInRing(point, hole)) {
      return false;
    }
  }
  return true;
}

function extractGeoJsonGeometry(
  geometry: unknown,
  points: GeoPoint[],
  polygons: ParsedPolygon[],
): void {
  if (geometry === null || typeof geometry !== "object") {
    return;
  }
  const record = geometry as {
    type?: unknown;
    coordinates?: unknown;
    geometries?: unknown;
  };
  const type = record.type;

  if (type === "Point") {
    const point = parseGeoJsonPosition(record.coordinates);
    if (point !== undefined) {
      points.push(point);
    }
    return;
  }

  if (type === "MultiPoint" || type === "LineString") {
    for (const point of parseGeoJsonRing(record.coordinates)) {
      points.push(point);
    }
    return;
  }

  if (type === "MultiLineString") {
    if (!Array.isArray(record.coordinates)) {
      return;
    }
    for (const line of record.coordinates) {
      for (const point of parseGeoJsonRing(line)) {
        points.push(point);
      }
    }
    return;
  }

  if (type === "Polygon") {
    if (!Array.isArray(record.coordinates)) {
      return;
    }
    const rings = record.coordinates.map(parseGeoJsonRing).filter((ring) => ring.length > 0);
    if (rings.length === 0) {
      return;
    }
    const [outer, ...holes] = rings;
    const polygon: ParsedPolygon = { outer, holes };
    polygons.push(polygon);
    for (const ring of rings) {
      points.push(...ring);
    }
    const centroid = computeRingCentroid(outer);
    if (centroid !== undefined && isPointInPolygon(centroid, polygon)) {
      points.push(centroid);
    }
    return;
  }

  if (type === "MultiPolygon") {
    if (!Array.isArray(record.coordinates)) {
      return;
    }
    for (const polygonCoords of record.coordinates) {
      extractGeoJsonGeometry({ type: "Polygon", coordinates: polygonCoords }, points, polygons);
    }
    return;
  }

  if (type === "GeometryCollection" && Array.isArray(record.geometries)) {
    for (const child of record.geometries) {
      extractGeoJsonGeometry(child, points, polygons);
    }
  }
}

export function parseNinaWarningGeoJsonResponse(raw: unknown): ParsedWarningGeoJson {
  const collection = RawGeoJsonFeatureCollectionSchema.parse(raw);
  const points: GeoPoint[] = [];
  const polygons: ParsedPolygon[] = [];
  const states = new Set<BundeslandCode>();
  let description: string | undefined;

  for (const feature of collection.features) {
    const props = feature.properties;
    if (props !== null && props !== undefined) {
      if (description === undefined) {
        description =
          normalizeNonEmptyString(props.description) ?? normalizeNonEmptyString(props.instruction);
      }
      collectBundeslandCodesFromMetadata(props.geocode, states);
      collectBundeslandCodesFromMetadata(props.area, states);
      collectBundeslandCodesFromMetadata(props.region, states);
      collectBundeslandCodesFromMetadata(props.areaDesc, states);
    }

    if (feature.geometry !== null && feature.geometry !== undefined) {
      extractGeoJsonGeometry(feature.geometry, points, polygons);
    }
  }

  return {
    description,
    states: Array.from(states),
    points,
    polygons,
  };
}

export function hasUsableGeoJsonGeometry(geo: ParsedWarningGeoJson): boolean {
  return geo.points.length > 0 || geo.polygons.length > 0;
}

export function matchesRouteSpatially(
  geo: ParsedWarningGeoJson,
  routeCheckPoints: readonly GeoPoint[],
  preparedRoute: PreparedPolyline,
  proximityKm: number = DEFAULT_ALERT_PROXIMITY_KM,
): boolean {
  for (const checkPoint of routeCheckPoints) {
    for (const polygon of geo.polygons) {
      if (isPointInPolygon(checkPoint, polygon)) {
        return true;
      }
    }
  }

  for (const alertPoint of geo.points) {
    if (preparedRoute.distanceTo(alertPoint) <= proximityKm) {
      return true;
    }
  }

  return false;
}
