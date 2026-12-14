import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { preparePolyline } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache, UpstreamHttpError } from "@/lib/http";
import { extractAutobahnIdsFromRefs, parseDepartureIso, type ParsedDeparture } from "./corridor";
import {
  isRouteEngineError,
  RouteEngineError,
  type GeoPoint,
  type RouteContext,
  type RouteWaypoint,
} from "./types";

const OSRM_CACHE_TTL_SECONDS = 300;
const GEOMETRY_SIMPLIFY_TOLERANCE_KM = 0.1;
const OSRM_NO_ROUTE_CODES = new Set(["NoRoute", "NoSegment"]);

const OsrmCoordinateSchema = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90),
]);

const OsrmStepSchema = z.object({
  distance: z.number().finite().nonnegative(),
  duration: z.number().finite().nonnegative(),
  ref: z.string().nullish(),
});

const OsrmLegSchema = z.object({
  distance: z.number().finite().nonnegative().optional(),
  duration: z.number().finite().nonnegative().optional(),
  steps: z.array(OsrmStepSchema).default([]),
});

const OsrmRouteSchema = z.object({
  distance: z.number().finite().nonnegative(),
  duration: z.number().finite().nonnegative(),
  geometry: z.object({
    type: z.literal("LineString"),
    coordinates: z.array(OsrmCoordinateSchema),
  }),
  legs: z.array(OsrmLegSchema).default([]),
});

const OsrmResponseEnvelopeSchema = z.object({
  code: z.string().min(1),
  routes: z.unknown().optional(),
});

const OsrmRoutesArraySchema = z.array(OsrmRouteSchema);

export type OsrmRoute = z.infer<typeof OsrmRouteSchema>;

function isValidGeoPoint(point: GeoPoint): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lon >= -180 &&
    point.lon <= 180
  );
}

function roundToOneDecimal(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function osrmCoordinateToGeoPoint(coordinate: readonly [number, number]): GeoPoint {
  return {
    lat: coordinate[1],
    lon: coordinate[0],
  };
}

function simplifyPolyline(points: readonly GeoPoint[], toleranceKm: number): GeoPoint[] {
  if (points.length <= 2) {
    return [...points];
  }

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<readonly [number, number]> = [[0, points.length - 1]];

  while (stack.length > 0) {
    const range = stack.pop();
    if (range === undefined) {
      break;
    }

    const [startIndex, endIndex] = range;
    if (endIndex - startIndex <= 1) {
      continue;
    }

    const segment = preparePolyline([points[startIndex], points[endIndex]]);
    let maxDistanceKm = -1;
    let farthestIndex = -1;

    for (let i = startIndex + 1; i < endIndex; i += 1) {
      const distanceKm = segment.distanceTo(points[i]);
      if (distanceKm > maxDistanceKm) {
        maxDistanceKm = distanceKm;
        farthestIndex = i;
      }
    }

    if (farthestIndex !== -1 && maxDistanceKm > toleranceKm) {
      keep[farthestIndex] = 1;
      stack.push([startIndex, farthestIndex], [farthestIndex, endIndex]);
    }
  }

  const simplified: GeoPoint[] = [];
  for (let i = 0; i < points.length; i += 1) {
    if (keep[i] === 1) {
      simplified.push(points[i]);
    }
  }

  return simplified;
}

function parsePrimaryOsrmRoute(raw: unknown): OsrmRoute {
  const envelope = OsrmResponseEnvelopeSchema.parse(raw);

  if (OSRM_NO_ROUTE_CODES.has(envelope.code)) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      `OSRM could not find a driving route (${envelope.code}).`,
    );
  }

  if (envelope.code !== "Ok") {
    throw new RouteEngineError(
      "UPSTREAM_UNAVAILABLE",
      `OSRM returned an unexpected response code: ${envelope.code}.`,
    );
  }

  const routes = OsrmRoutesArraySchema.parse(envelope.routes);
  const primaryRoute = routes[0];
  if (primaryRoute === undefined || primaryRoute.geometry.coordinates.length < 2) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      "OSRM returned no valid driving route geometry between origin and destination.",
    );
  }

  return primaryRoute;
}

function extractRouteAutobahnIds(route: OsrmRoute): string[] {
  const refs: Array<string | null | undefined> = [];
  for (const leg of route.legs) {
    for (const step of leg.steps) {
      refs.push(step.ref);
    }
  }
  return extractAutobahnIdsFromRefs(refs);
}

function buildBaselineWaypoints(
  fullPoints: readonly GeoPoint[],
  distanceKm: number,
  departure: ParsedDeparture,
  durationSeconds: number,
): RouteWaypoint[] {
  const startPoint = fullPoints[0];
  const endPoint = fullPoints[fullPoints.length - 1];
  const arrivalIsoUtc = new Date(
    departure.epochMs + Math.round(durationSeconds * 1000),
  ).toISOString();

  return [
    {
      point: startPoint,
      distanceFromStartKm: 0,
      etaIso: departure.isoUtc,
    },
    {
      point: endPoint,
      distanceFromStartKm: distanceKm,
      etaIso: arrivalIsoUtc,
    },
  ];
}

export async function buildTripRoute(
  origin: GeoPoint,
  destination: GeoPoint,
  departureIso: string,
): Promise<RouteContext> {
  if (!isValidGeoPoint(origin) || !isValidGeoPoint(destination)) {
    throw new RouteEngineError(
      "ROUTE_NOT_FOUND",
      "Origin and destination must be valid geographic coordinates.",
    );
  }

  const departure = parseDepartureIso(departureIso);
  const { OSRM_BASE_URL } = getServerEnv();
  const coordinates = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
  const url = `${OSRM_BASE_URL}/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=true`;
  const cacheKey = `osrm:driving:${OSRM_BASE_URL}:${origin.lon.toFixed(5)},${origin.lat.toFixed(5)};${destination.lon.toFixed(5)},${destination.lat.toFixed(5)}`;

  let route: OsrmRoute;
  try {
    route = await fetchJsonWithCache(url, {
      ttlSeconds: OSRM_CACHE_TTL_SECONDS,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      cacheKey,
      parse: parsePrimaryOsrmRoute,
    });
  } catch (error: unknown) {
    if (isRouteEngineError(error)) {
      throw error;
    }
    if (error instanceof UpstreamHttpError && error.status === 400) {
      throw new RouteEngineError("ROUTE_NOT_FOUND", "OSRM could not calculate a driving route.", {
        cause: error,
      });
    }
    throw new RouteEngineError("UPSTREAM_UNAVAILABLE", "OSRM routing service is unavailable.", {
      cause: error,
    });
  }

  const fullPoints = route.geometry.coordinates.map(osrmCoordinateToGeoPoint);
  const distanceKm = roundToOneDecimal(route.distance / 1000);
  const durationMinutes = Math.round(route.duration / 60);
  const geometry = simplifyPolyline(fullPoints, GEOMETRY_SIMPLIFY_TOLERANCE_KM);
  const autobahnIds = extractRouteAutobahnIds(route);
  const waypoints = buildBaselineWaypoints(fullPoints, distanceKm, departure, route.duration);

  return {
    mode: "trip",
    departureIso: departure.isoUtc,
    distanceKm,
    durationMinutes,
    geometry,
    autobahnIds,
    waypoints,
    statesCrossed: [],
  };
}
