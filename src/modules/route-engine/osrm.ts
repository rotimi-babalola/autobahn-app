import { z } from "zod";
import { normalizeAutobahnId } from "@/lib/domain";
import { getServerEnv } from "@/lib/env";
import { isValidGeoPoint, roundToOneDecimal, simplifyPolyline } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache, UpstreamHttpError } from "@/lib/http";
import { GeoJsonCoordinateSchema, geoJsonCoordinateToGeoPoint, parseDepartureIso } from "./shared";
import { isRouteEngineError, RouteEngineError, type GeoPoint, type RouteContext } from "./types";
import { resolveWaypointStates, sampleRouteWaypoints } from "./waypoints";

const OSRM_CACHE_TTL_SECONDS = 300;
const GEOMETRY_SIMPLIFY_TOLERANCE_KM = 0.1;
const OSRM_NO_ROUTE_CODES = new Set(["NoRoute", "NoSegment"]);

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
    coordinates: z.array(GeoJsonCoordinateSchema),
  }),
  legs: z.array(OsrmLegSchema).default([]),
});

const OsrmResponseEnvelopeSchema = z.object({
  code: z.string().min(1),
  routes: z.unknown().optional(),
});

const OsrmRoutesArraySchema = z.array(OsrmRouteSchema);

type OsrmRoute = z.infer<typeof OsrmRouteSchema>;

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
  const result: string[] = [];
  const seen = new Set<string>();

  for (const leg of route.legs) {
    for (const step of leg.steps) {
      if (!step.ref) {
        continue;
      }
      for (const token of step.ref.split(";")) {
        const normalized = normalizeAutobahnId(token);
        if (normalized !== undefined && !seen.has(normalized)) {
          seen.add(normalized);
          result.push(normalized);
        }
      }
    }
  }

  return result;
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

  const fullPoints = route.geometry.coordinates.map(geoJsonCoordinateToGeoPoint);
  const distanceKm = roundToOneDecimal(route.distance / 1000);
  const durationMinutes = Math.round(route.duration / 60);
  const geometry = simplifyPolyline(fullPoints, GEOMETRY_SIMPLIFY_TOLERANCE_KM);
  const autobahnIds = extractRouteAutobahnIds(route);
  const rawWaypoints = sampleRouteWaypoints(route, fullPoints, departure);
  const { enrichedWaypoints, statesCrossed } = await resolveWaypointStates(rawWaypoints, geometry);

  return {
    mode: "trip",
    departureIso: departure.isoUtc,
    distanceKm,
    durationMinutes,
    geometry,
    autobahnIds,
    waypoints: enrichedWaypoints,
    statesCrossed,
  };
}
