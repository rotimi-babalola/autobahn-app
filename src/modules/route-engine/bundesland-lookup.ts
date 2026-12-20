import { isBundeslandCode } from "@/lib/bundesland";
import { isValidGeoPoint } from "@/lib/geo";
import rawBundeslaenderPolygons from "./data/bundeslaender-polygons.json";
import type { BundeslandCode, GeoPoint } from "./types";

type LonLatPoint = readonly [number, number];
type LinearRing = readonly LonLatPoint[];
type PolygonRings = readonly LinearRing[];

interface CompiledStatePolygons {
  readonly code: BundeslandCode;
  readonly minLon: number;
  readonly minLat: number;
  readonly maxLon: number;
  readonly maxLat: number;
  readonly polygons: readonly PolygonRings[];
}

// Check enclaved/coastal city-states first so Berlin (inside BB), Bremen/Bremerhaven (inside NI),
// and Hamburg are never shadowed by surrounding states.
const CITY_STATE_CODES: ReadonlySet<BundeslandCode> = new Set(["BE", "HB", "HH"]);

const GERMANY_OUTER_BOUNDS = {
  minLat: 47.2,
  maxLat: 55.15,
  minLon: 5.8,
  maxLon: 15.15,
} as const;

function compileStatePolygons(
  rawData: Readonly<Record<string, readonly PolygonRings[]>>,
): readonly CompiledStatePolygons[] {
  const entries: CompiledStatePolygons[] = [];

  for (const [rawCode, polygons] of Object.entries(rawData)) {
    if (!isBundeslandCode(rawCode)) {
      continue;
    }

    let minLon = Number.POSITIVE_INFINITY;
    let maxLon = Number.NEGATIVE_INFINITY;
    let minLat = Number.POSITIVE_INFINITY;
    let maxLat = Number.NEGATIVE_INFINITY;

    for (const polygon of polygons) {
      const outerRing = polygon[0];
      if (!outerRing) {
        continue;
      }
      for (const [lon, lat] of outerRing) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    if (!Number.isFinite(minLon)) {
      continue;
    }

    entries.push({
      code: rawCode,
      minLon,
      minLat,
      maxLon,
      maxLat,
      polygons,
    });
  }

  entries.sort((a, b) => {
    const priorityDiff =
      Number(CITY_STATE_CODES.has(b.code)) - Number(CITY_STATE_CODES.has(a.code));
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    return a.code.localeCompare(b.code);
  });

  return entries;
}

const COMPILED_STATES = compileStatePolygons(
  rawBundeslaenderPolygons as unknown as Readonly<Record<string, readonly PolygonRings[]>>,
);

function isPointInRing(lon: number, lat: number, ring: LinearRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function isPointInPolygon(lon: number, lat: number, rings: PolygonRings): boolean {
  const outerRing = rings[0];
  if (!outerRing || !isPointInRing(lon, lat, outerRing)) {
    return false;
  }
  for (let i = 1; i < rings.length; i += 1) {
    if (isPointInRing(lon, lat, rings[i])) {
      return false;
    }
  }
  return true;
}

export function isWithinGermanyOuterBounds(point: GeoPoint): boolean {
  return (
    point.lat >= GERMANY_OUTER_BOUNDS.minLat &&
    point.lat <= GERMANY_OUTER_BOUNDS.maxLat &&
    point.lon >= GERMANY_OUTER_BOUNDS.minLon &&
    point.lon <= GERMANY_OUTER_BOUNDS.maxLon
  );
}

export function resolveBundeslandByCoordinates(point: GeoPoint): BundeslandCode | undefined {
  if (!isValidGeoPoint(point) || !isWithinGermanyOuterBounds(point)) {
    return undefined;
  }

  const { lat, lon } = point;

  for (const state of COMPILED_STATES) {
    if (lon < state.minLon || lon > state.maxLon || lat < state.minLat || lat > state.maxLat) {
      continue;
    }

    for (const polygon of state.polygons) {
      if (isPointInPolygon(lon, lat, polygon)) {
        return state.code;
      }
    }
  }

  return undefined;
}
