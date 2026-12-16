import { z } from "zod";
import {
  isValidGeoPoint,
  preparePolyline,
  simplifyPolyline,
  type GeoPoint,
  type PreparedPolyline,
} from "@/lib/geo";
import {
  collectBundeslandCodesFromGeocodes,
  collectBundeslandCodesFromStateField,
  normalizeNonEmptyString,
} from "./shared";
import type { BundeslandCode } from "./types";

export const DEFAULT_ALERT_PROXIMITY_KM = 25;

const MAX_GEOMETRY_DEPTH = 8;
const COARSE_ROUTE_VERTEX_THRESHOLD = 200;
const COARSE_RING_VERTEX_THRESHOLD = 100;
const COARSE_SIMPLIFY_TOLERANCE_KM = 1;
const KM_PER_DEGREE_LAT = 111;
const DEG_TO_RAD = Math.PI / 180;
const MIN_COS_LAT = 0.05;

const RawGeoJsonGeometrySchema = z.object({
  type: z.enum([
    "Point",
    "MultiPoint",
    "LineString",
    "MultiLineString",
    "Polygon",
    "MultiPolygon",
    "GeometryCollection",
  ]),
  coordinates: z.unknown().optional(),
  geometries: z.array(z.unknown()).optional(),
});

const RawGeoJsonFeatureCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      properties: z.record(z.unknown()).nullable().optional(),
      geometry: z.unknown().nullable().optional(),
    }),
  ),
});

export interface GeoBounds {
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
}

export interface ParsedLine {
  readonly points: readonly GeoPoint[];
  readonly bounds: GeoBounds;
}

export interface ParsedPolygon {
  readonly outer: readonly GeoPoint[];
  readonly holes: ReadonlyArray<readonly GeoPoint[]>;
  readonly bounds: GeoBounds;
}

export interface ParsedWarningGeoJson {
  readonly description?: string;
  readonly states: readonly BundeslandCode[];
  readonly bounds: GeoBounds | null;
  readonly points: readonly GeoPoint[];
  readonly lines: readonly ParsedLine[];
  readonly polygons: readonly ParsedPolygon[];
}

export interface PreparedRouteSpatialIndex {
  readonly bounds: GeoBounds;
  readonly checkPoints: readonly GeoPoint[];
  readonly segments: ReadonlyArray<readonly [GeoPoint, GeoPoint]>;
  distanceTo(point: GeoPoint): number;
  isWithinProximityOfPoint(point: GeoPoint, proximityKm: number): boolean;
}

function computeBounds(points: readonly GeoPoint[]): GeoBounds | null {
  const first = points[0];
  if (first === undefined) {
    return null;
  }

  let minLat = first.lat;
  let maxLat = first.lat;
  let minLon = first.lon;
  let maxLon = first.lon;

  for (let i = 1; i < points.length; i += 1) {
    const p = points[i];
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  return { minLat, maxLat, minLon, maxLon };
}

function mergeBounds(a: GeoBounds | null, b: GeoBounds | null): GeoBounds | null {
  if (a === null) return b;
  if (b === null) return a;
  return {
    minLat: Math.min(a.minLat, b.minLat),
    maxLat: Math.max(a.maxLat, b.maxLat),
    minLon: Math.min(a.minLon, b.minLon),
    maxLon: Math.max(a.maxLon, b.maxLon),
  };
}

function expandBoundsKm(bounds: GeoBounds, marginKm: number): GeoBounds {
  const safeMarginKm = Math.max(0, marginKm);
  const latDelta = safeMarginKm / KM_PER_DEGREE_LAT;
  const maxAbsLat = Math.min(
    90,
    Math.max(Math.abs(bounds.minLat), Math.abs(bounds.maxLat)) + latDelta,
  );
  const cosLat = Math.max(MIN_COS_LAT, Math.cos(maxAbsLat * DEG_TO_RAD));
  const lonDelta = safeMarginKm / (KM_PER_DEGREE_LAT * cosLat);

  return {
    minLat: Math.max(-90, bounds.minLat - latDelta),
    maxLat: Math.min(90, bounds.maxLat + latDelta),
    minLon: Math.max(-180, bounds.minLon - lonDelta),
    maxLon: Math.min(180, bounds.maxLon + lonDelta),
  };
}

function boundsOverlap(a: GeoBounds, b: GeoBounds): boolean {
  return (
    a.minLat <= b.maxLat && a.maxLat >= b.minLat && a.minLon <= b.maxLon && a.maxLon >= b.minLon
  );
}

function isPointInBounds(point: GeoPoint, bounds: GeoBounds): boolean {
  return (
    point.lat >= bounds.minLat &&
    point.lat <= bounds.maxLat &&
    point.lon >= bounds.minLon &&
    point.lon <= bounds.maxLon
  );
}

function orientation(a: GeoPoint, b: GeoPoint, c: GeoPoint): number {
  const value = (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon);
  if (Math.abs(value) <= 1e-12) {
    return 0;
  }
  return value > 0 ? 1 : -1;
}

function isPointOnSegmentBox(p: GeoPoint, a: GeoPoint, b: GeoPoint): boolean {
  return (
    p.lon >= Math.min(a.lon, b.lon) - 1e-12 &&
    p.lon <= Math.max(a.lon, b.lon) + 1e-12 &&
    p.lat >= Math.min(a.lat, b.lat) - 1e-12 &&
    p.lat <= Math.max(a.lat, b.lat) + 1e-12
  );
}

function segmentsIntersect(a1: GeoPoint, a2: GeoPoint, b1: GeoPoint, b2: GeoPoint): boolean {
  const aMinLon = Math.min(a1.lon, a2.lon);
  const aMaxLon = Math.max(a1.lon, a2.lon);
  const bMinLon = Math.min(b1.lon, b2.lon);
  const bMaxLon = Math.max(b1.lon, b2.lon);
  if (aMaxLon < bMinLon || bMaxLon < aMinLon) {
    return false;
  }

  const aMinLat = Math.min(a1.lat, a2.lat);
  const aMaxLat = Math.max(a1.lat, a2.lat);
  const bMinLat = Math.min(b1.lat, b2.lat);
  const bMaxLat = Math.max(b1.lat, b2.lat);
  if (aMaxLat < bMinLat || bMaxLat < aMinLat) {
    return false;
  }

  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }

  return (
    (o1 === 0 && isPointOnSegmentBox(b1, a1, a2)) ||
    (o2 === 0 && isPointOnSegmentBox(b2, a1, a2)) ||
    (o3 === 0 && isPointOnSegmentBox(a1, b1, b2)) ||
    (o4 === 0 && isPointOnSegmentBox(a2, b1, b2))
  );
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

export function computeRingCentroid(ring: readonly GeoPoint[]): GeoPoint | undefined {
  if (ring.length === 0) {
    return undefined;
  }

  const first = ring[0];
  const last = ring[ring.length - 1];
  const effectiveLength =
    ring.length > 1 && first.lat === last.lat && first.lon === last.lon
      ? ring.length - 1
      : ring.length;

  let latSum = 0;
  let lonSum = 0;
  for (let i = 0; i < effectiveLength; i += 1) {
    latSum += ring[i].lat;
    lonSum += ring[i].lon;
  }

  const centroid: GeoPoint = {
    lat: latSum / effectiveLength,
    lon: lonSum / effectiveLength,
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
  if (!isPointInBounds(point, polygon.bounds)) {
    return false;
  }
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

interface ExtractedGeometryAccumulator {
  readonly points: GeoPoint[];
  readonly lines: ParsedLine[];
  readonly polygons: ParsedPolygon[];
}

function addLine(ring: readonly GeoPoint[], acc: ExtractedGeometryAccumulator): void {
  if (ring.length < 2) {
    return;
  }
  const bounds = computeBounds(ring);
  if (bounds !== null) {
    acc.lines.push({ points: ring, bounds });
  }
}

function addPolygonCoordinates(rawRings: unknown, acc: ExtractedGeometryAccumulator): void {
  if (!Array.isArray(rawRings)) {
    return;
  }
  const rings = rawRings.map(parseGeoJsonRing).filter((ring) => ring.length > 0);
  if (rings.length === 0) {
    return;
  }
  const [outer, ...holes] = rings;
  const outerBounds = computeBounds(outer);
  if (outerBounds === null) {
    return;
  }

  const polygon: ParsedPolygon = { outer, holes, bounds: outerBounds };
  acc.polygons.push(polygon);

  for (const ring of rings) {
    acc.points.push(...ring);
    const closedRing =
      ring.length >= 3 &&
      (ring[0].lat !== ring[ring.length - 1].lat || ring[0].lon !== ring[ring.length - 1].lon)
        ? [...ring, ring[0]]
        : ring;
    addLine(closedRing, acc);
  }

  const centroid = computeRingCentroid(outer);
  if (centroid !== undefined && isPointInPolygon(centroid, polygon)) {
    acc.points.push(centroid);
  }
}

function extractGeoJsonGeometry(
  rawGeometry: unknown,
  acc: ExtractedGeometryAccumulator,
  depth: number,
): void {
  if (depth > MAX_GEOMETRY_DEPTH) {
    return;
  }

  const parsed = RawGeoJsonGeometrySchema.safeParse(rawGeometry);
  if (!parsed.success) {
    return;
  }

  const { type, coordinates, geometries } = parsed.data;

  switch (type) {
    case "Point": {
      const point = parseGeoJsonPosition(coordinates);
      if (point !== undefined) {
        acc.points.push(point);
      }
      return;
    }
    case "MultiPoint": {
      acc.points.push(...parseGeoJsonRing(coordinates));
      return;
    }
    case "LineString": {
      const line = parseGeoJsonRing(coordinates);
      acc.points.push(...line);
      addLine(line, acc);
      return;
    }
    case "MultiLineString": {
      if (!Array.isArray(coordinates)) {
        return;
      }
      for (const rawLine of coordinates) {
        const line = parseGeoJsonRing(rawLine);
        acc.points.push(...line);
        addLine(line, acc);
      }
      return;
    }
    case "Polygon": {
      addPolygonCoordinates(coordinates, acc);
      return;
    }
    case "MultiPolygon": {
      if (!Array.isArray(coordinates)) {
        return;
      }
      for (const rawPolygon of coordinates) {
        addPolygonCoordinates(rawPolygon, acc);
      }
      return;
    }
    case "GeometryCollection": {
      if (!Array.isArray(geometries)) {
        return;
      }
      for (const child of geometries) {
        extractGeoJsonGeometry(child, acc, depth + 1);
      }
    }
  }
}

export function parseNinaWarningGeoJsonResponse(raw: unknown): ParsedWarningGeoJson {
  const collection = RawGeoJsonFeatureCollectionSchema.parse(raw);
  const acc: ExtractedGeometryAccumulator = { points: [], lines: [], polygons: [] };
  const states = new Set<BundeslandCode>();
  let description: string | undefined;

  for (const feature of collection.features) {
    const props = feature.properties;
    if (props !== null && props !== undefined) {
      if (description === undefined) {
        description =
          normalizeNonEmptyString(props.description) ?? normalizeNonEmptyString(props.instruction);
      }
      collectBundeslandCodesFromGeocodes(props.geocode, states);
      collectBundeslandCodesFromStateField(props.area, states);
      collectBundeslandCodesFromStateField(props.region, states);
      collectBundeslandCodesFromStateField(props.areaDesc, states);
    }

    if (feature.geometry !== null && feature.geometry !== undefined) {
      extractGeoJsonGeometry(feature.geometry, acc, 0);
    }
  }

  let bounds = computeBounds(acc.points);
  for (const polygon of acc.polygons) {
    bounds = mergeBounds(bounds, polygon.bounds);
  }
  for (const line of acc.lines) {
    bounds = mergeBounds(bounds, line.bounds);
  }

  return {
    description,
    states: Array.from(states),
    bounds,
    points: acc.points,
    lines: acc.lines,
    polygons: acc.polygons,
  };
}

export function hasUsableGeoJsonGeometry(geo: ParsedWarningGeoJson): boolean {
  return geo.points.length > 0 || geo.polygons.length > 0 || geo.lines.length > 0;
}

function deduplicatePoints(points: readonly GeoPoint[]): GeoPoint[] {
  const seen = new Set<string>();
  const unique: GeoPoint[] = [];

  for (const point of points) {
    if (!isValidGeoPoint(point)) {
      continue;
    }
    const key = `${point.lat},${point.lon}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(point);
  }

  return unique;
}

export function prepareRouteSpatialIndex(
  polylinePoints: readonly GeoPoint[],
  extraCheckPoints: readonly GeoPoint[] = [],
): PreparedRouteSpatialIndex | undefined {
  const validPolyline = polylinePoints.filter(isValidGeoPoint);
  const checkPoints = deduplicatePoints([...validPolyline, ...extraCheckPoints]);
  const bounds = computeBounds(checkPoints);
  if (bounds === null) {
    return undefined;
  }

  const effectivePolyline = validPolyline.length > 0 ? validPolyline : checkPoints;
  const exactPrepared: PreparedPolyline = preparePolyline(effectivePolyline);
  const coarsePrepared: PreparedPolyline | undefined =
    effectivePolyline.length > COARSE_ROUTE_VERTEX_THRESHOLD
      ? preparePolyline(simplifyPolyline(effectivePolyline, COARSE_SIMPLIFY_TOLERANCE_KM))
      : undefined;

  const segments: Array<readonly [GeoPoint, GeoPoint]> = [];
  for (let i = 1; i < effectivePolyline.length; i += 1) {
    segments.push([effectivePolyline[i - 1], effectivePolyline[i]]);
  }

  return {
    bounds,
    checkPoints,
    segments,
    distanceTo: (point) => exactPrepared.distanceTo(point),
    isWithinProximityOfPoint: (point, proximityKm) => {
      if (
        coarsePrepared !== undefined &&
        coarsePrepared.distanceTo(point) > proximityKm + COARSE_SIMPLIFY_TOLERANCE_KM
      ) {
        return false;
      }
      return exactPrepared.distanceTo(point) <= proximityKm;
    },
  };
}

function isLineWithinProximityOfRoute(
  line: ParsedLine,
  routeIndex: PreparedRouteSpatialIndex,
  proximityKm: number,
): boolean {
  const expandedLineBounds = expandBoundsKm(line.bounds, proximityKm);
  if (!boundsOverlap(routeIndex.bounds, expandedLineBounds)) {
    return false;
  }

  // Check segment-to-segment crossings first (catches routes slicing through a polygon or across a line).
  if (boundsOverlap(routeIndex.bounds, line.bounds) && routeIndex.segments.length > 0) {
    for (let i = 1; i < line.points.length; i += 1) {
      const l1 = line.points[i - 1];
      const l2 = line.points[i];
      const edgeBounds: GeoBounds = {
        minLat: Math.min(l1.lat, l2.lat),
        maxLat: Math.max(l1.lat, l2.lat),
        minLon: Math.min(l1.lon, l2.lon),
        maxLon: Math.max(l1.lon, l2.lon),
      };
      if (!boundsOverlap(routeIndex.bounds, edgeBounds)) {
        continue;
      }
      for (const [r1, r2] of routeIndex.segments) {
        if (segmentsIntersect(r1, r2, l1, l2)) {
          return true;
        }
      }
    }
  }

  const candidateRoutePoints = routeIndex.checkPoints.filter((point) =>
    isPointInBounds(point, expandedLineBounds),
  );
  if (candidateRoutePoints.length === 0) {
    return false;
  }

  const coarseLine =
    line.points.length > COARSE_RING_VERTEX_THRESHOLD
      ? preparePolyline(simplifyPolyline(line.points, COARSE_SIMPLIFY_TOLERANCE_KM))
      : undefined;
  let exactLine: PreparedPolyline | undefined;

  for (const routePoint of candidateRoutePoints) {
    if (
      coarseLine !== undefined &&
      coarseLine.distanceTo(routePoint) > proximityKm + COARSE_SIMPLIFY_TOLERANCE_KM
    ) {
      continue;
    }
    exactLine ??= preparePolyline(line.points);
    if (exactLine.distanceTo(routePoint) <= proximityKm) {
      return true;
    }
  }

  return false;
}

export function matchesRouteSpatially(
  geo: ParsedWarningGeoJson,
  routeIndex: PreparedRouteSpatialIndex,
  proximityKm: number = DEFAULT_ALERT_PROXIMITY_KM,
): boolean {
  if (geo.bounds === null) {
    return false;
  }

  const expandedRouteBounds = expandBoundsKm(routeIndex.bounds, proximityKm);
  if (!boundsOverlap(expandedRouteBounds, geo.bounds)) {
    return false;
  }

  for (const polygon of geo.polygons) {
    if (!boundsOverlap(routeIndex.bounds, polygon.bounds)) {
      continue;
    }
    for (const checkPoint of routeIndex.checkPoints) {
      if (isPointInPolygon(checkPoint, polygon)) {
        return true;
      }
    }
  }

  for (const alertPoint of geo.points) {
    if (!isPointInBounds(alertPoint, expandedRouteBounds)) {
      continue;
    }
    if (routeIndex.isWithinProximityOfPoint(alertPoint, proximityKm)) {
      return true;
    }
  }

  for (const line of geo.lines) {
    if (isLineWithinProximityOfRoute(line, routeIndex, proximityKm)) {
      return true;
    }
  }

  return false;
}
