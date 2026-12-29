import { normalizeAutobahnId } from "@/lib/domain";
import { preparePolyline, roundToOneDecimal, type PreparedPolyline } from "@/lib/geo";
import { resolveBundeslandByCoordinates } from "./bundesland-lookup";
import rawCorridorGeometries from "./data/corridor-geometries.json";
import { parseDepartureIso } from "./shared";
import {
  RouteEngineError,
  type BundeslandCode,
  type GeoPoint,
  type RouteContext,
  type RouteWaypoint,
} from "./types";

type RawLonLatTuple = readonly [number, number];
type RawCorridorCatalog = Readonly<Record<string, readonly (readonly RawLonLatTuple[])[]>>;

const CORRIDOR_GEOMETRIES = rawCorridorGeometries as unknown as RawCorridorCatalog;
const STATIC_CORRIDOR_ROAD_IDS: readonly string[] = Object.freeze(Object.keys(CORRIDOR_GEOMETRIES));

export function listStaticCorridorRoadIds(): readonly string[] {
  return STATIC_CORRIDOR_ROAD_IDS;
}

const CORRIDOR_WAYPOINT_INTERVAL_KM = 50;
const MIN_CORRIDOR_WAYPOINTS = 2;
const MAX_CORRIDOR_WAYPOINTS = 12;

interface PreparedCorridorSegment {
  readonly points: GeoPoint[];
  readonly polyline: PreparedPolyline;
  readonly startKm: number;
  readonly lengthKm: number;
}

function loadCorridorSegments(roadId: string): GeoPoint[][] | undefined {
  if (!Object.hasOwn(CORRIDOR_GEOMETRIES, roadId)) {
    return undefined;
  }

  const rawSegments = CORRIDOR_GEOMETRIES[roadId];
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
    return undefined;
  }

  const segments: GeoPoint[][] = [];
  for (const rawSegment of rawSegments) {
    if (!Array.isArray(rawSegment) || rawSegment.length < 2) {
      continue;
    }
    const points: GeoPoint[] = rawSegment.map(([lon, lat]) => ({ lat, lon }));
    segments.push(points);
  }

  return segments.length > 0 ? segments : undefined;
}

function interpolateCorridorPointAtKm(
  preparedSegments: readonly PreparedCorridorSegment[],
  targetKm: number,
): GeoPoint {
  for (const segment of preparedSegments) {
    const endKm = segment.startKm + segment.lengthKm;
    if (targetKm <= endKm && segment.lengthKm > 0) {
      const localFraction = Math.max(
        0,
        Math.min(1, (targetKm - segment.startKm) / segment.lengthKm),
      );
      return segment.polyline.pointAtFraction(localFraction) ?? segment.points[0];
    }
  }

  const lastSegment = preparedSegments[preparedSegments.length - 1];
  return lastSegment.points[lastSegment.points.length - 1];
}

function sampleCorridorWaypoints(
  preparedSegments: readonly PreparedCorridorSegment[],
  totalDistanceKm: number,
  etaIso: string,
): RouteWaypoint[] {
  if (preparedSegments.length === 0) {
    return [];
  }

  const targetCount = Math.round(totalDistanceKm / CORRIDOR_WAYPOINT_INTERVAL_KM) + 1;
  const waypointCount = Math.min(
    MAX_CORRIDOR_WAYPOINTS,
    Math.max(MIN_CORRIDOR_WAYPOINTS, targetCount),
  );

  const waypoints: RouteWaypoint[] = [];
  for (let i = 0; i < waypointCount; i += 1) {
    const fraction = i / (waypointCount - 1);
    const targetKm = totalDistanceKm * fraction;
    const point = interpolateCorridorPointAtKm(preparedSegments, targetKm);
    const state = resolveBundeslandByCoordinates(point);

    const waypoint: RouteWaypoint = {
      point,
      distanceFromStartKm: roundToOneDecimal(targetKm),
      etaIso,
    };
    if (state !== undefined) {
      waypoint.state = state;
    }
    waypoints.push(waypoint);
  }

  return waypoints;
}

function resolveCorridorStates(
  segments: readonly (readonly GeoPoint[])[],
  waypoints: readonly RouteWaypoint[],
): BundeslandCode[] {
  const states: BundeslandCode[] = [];
  const seen = new Set<BundeslandCode>();

  for (const segment of segments) {
    for (const point of segment) {
      const state = resolveBundeslandByCoordinates(point);
      if (state !== undefined && !seen.has(state)) {
        seen.add(state);
        states.push(state);
      }
    }
  }

  for (const waypoint of waypoints) {
    if (waypoint.state !== undefined && !seen.has(waypoint.state)) {
      seen.add(waypoint.state);
      states.push(waypoint.state);
    }
  }

  return states;
}

export async function buildCorridorRoute(
  roadId: string,
  departureIso: string,
): Promise<RouteContext> {
  const normalizedRoadId = normalizeAutobahnId(roadId);
  if (normalizedRoadId === undefined) {
    throw new RouteEngineError("ROUTE_NOT_FOUND", `Invalid Autobahn road identifier: "${roadId}".`);
  }

  const { isoUtc } = parseDepartureIso(departureIso);
  const geometrySegments = loadCorridorSegments(normalizedRoadId);

  if (geometrySegments === undefined) {
    return {
      mode: "corridor",
      departureIso: isoUtc,
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: [normalizedRoadId],
      waypoints: [],
      statesCrossed: [],
    };
  }

  const preparedSegments: PreparedCorridorSegment[] = [];
  let cumulativeKm = 0;
  for (const points of geometrySegments) {
    const polyline = preparePolyline(points);
    const lengthKm = polyline.totalLengthKm;
    preparedSegments.push({
      points,
      polyline,
      startKm: cumulativeKm,
      lengthKm,
    });
    cumulativeKm += lengthKm;
  }

  const geometry = geometrySegments.flat();
  const distanceKm = roundToOneDecimal(cumulativeKm);
  const waypoints = sampleCorridorWaypoints(preparedSegments, cumulativeKm, isoUtc);
  const statesCrossed = resolveCorridorStates(geometrySegments, waypoints);

  return {
    mode: "corridor",
    departureIso: isoUtc,
    distanceKm,
    durationMinutes: 0,
    geometry,
    geometrySegments,
    autobahnIds: [normalizedRoadId],
    waypoints,
    statesCrossed,
  };
}
