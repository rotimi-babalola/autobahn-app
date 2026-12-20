import { mapWithConcurrency } from "@/lib/async";
import { haversineDistanceKm, roundToOneDecimal } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import { resolveBundeslandByCoordinates, resolveBundeslandForPoint } from "./bundesland";
import type { ParsedDeparture } from "./shared";
import type { BundeslandCode, GeoPoint, RouteWaypoint } from "./types";

const WAYPOINT_INTERVAL_KM = 50;
const MIN_WAYPOINTS = 2;
const MAX_WAYPOINTS = 12;
const WAYPOINT_STATE_CONCURRENCY = 4;
const WAYPOINT_STATE_BUDGET_MS = DEFAULT_HTTP_TIMEOUT_MS;

export interface RouteStepTiming {
  readonly distance: number;
  readonly duration: number;
}

export interface RouteTimingSource {
  readonly distance: number;
  readonly duration: number;
  readonly legs: ReadonlyArray<{ readonly steps: readonly RouteStepTiming[] }>;
}

interface CumulativeStepProfile {
  readonly cumulativeDistancesM: readonly number[];
  readonly cumulativeDurationsS: readonly number[];
  readonly totalDistanceM: number;
  readonly totalDurationS: number;
}

function locateCumulativeSegment(
  cumulative: readonly number[],
  target: number,
): { readonly index: number; readonly ratio: number } {
  for (let i = 1; i < cumulative.length; i += 1) {
    const end = cumulative[i];
    if (end >= target) {
      const start = cumulative[i - 1];
      const span = end - start;
      return {
        index: i,
        ratio: span > 0 ? (target - start) / span : 1,
      };
    }
  }
  return { index: cumulative.length - 1, ratio: 1 };
}

function buildCumulativePolylineDistancesKm(points: readonly GeoPoint[]): number[] {
  const distances: number[] = [0];
  let cumulativeKm = 0;
  for (let i = 1; i < points.length; i += 1) {
    cumulativeKm += haversineDistanceKm(points[i - 1], points[i]);
    distances.push(cumulativeKm);
  }
  return distances;
}

function interpolatePointAtPolylineDistance(
  points: readonly GeoPoint[],
  cumulativeKm: readonly number[],
  targetKm: number,
): GeoPoint {
  const totalKm = cumulativeKm[cumulativeKm.length - 1] ?? 0;
  if (totalKm <= 0 || targetKm <= 0) {
    return points[0];
  }
  if (targetKm >= totalKm) {
    return points[points.length - 1];
  }

  const { index, ratio } = locateCumulativeSegment(cumulativeKm, targetKm);
  const startPoint = points[index - 1];
  const endPoint = points[index];
  return {
    lat: startPoint.lat + (endPoint.lat - startPoint.lat) * ratio,
    lon: startPoint.lon + (endPoint.lon - startPoint.lon) * ratio,
  };
}

function buildStepProfile(route: RouteTimingSource): CumulativeStepProfile {
  const cumulativeDistancesM: number[] = [0];
  const cumulativeDurationsS: number[] = [0];
  let totalDistanceM = 0;
  let totalDurationS = 0;

  for (const leg of route.legs) {
    for (const step of leg.steps) {
      totalDistanceM += step.distance;
      totalDurationS += step.duration;
      cumulativeDistancesM.push(totalDistanceM);
      cumulativeDurationsS.push(totalDurationS);
    }
  }

  return {
    cumulativeDistancesM,
    cumulativeDurationsS,
    totalDistanceM,
    totalDurationS,
  };
}

function interpolateElapsedDurationSeconds(
  profile: CumulativeStepProfile,
  routeDurationS: number,
  fraction: number,
): number {
  if (fraction <= 0 || routeDurationS <= 0) {
    return 0;
  }
  if (fraction >= 1) {
    return routeDurationS;
  }
  if (profile.totalDistanceM <= 0 || profile.totalDurationS <= 0) {
    return routeDurationS * fraction;
  }

  const { index, ratio } = locateCumulativeSegment(
    profile.cumulativeDistancesM,
    profile.totalDistanceM * fraction,
  );
  const startDurS = profile.cumulativeDurationsS[index - 1];
  const endDurS = profile.cumulativeDurationsS[index];
  const stepElapsedS = startDurS + (endDurS - startDurS) * ratio;
  return (stepElapsedS / profile.totalDurationS) * routeDurationS;
}

export function sampleRouteWaypoints(
  route: RouteTimingSource,
  fullPoints: readonly GeoPoint[],
  departure: ParsedDeparture,
): RouteWaypoint[] {
  const distanceKm = roundToOneDecimal(route.distance / 1000);
  const targetCount = Math.round(distanceKm / WAYPOINT_INTERVAL_KM) + 1;
  const waypointCount = Math.min(MAX_WAYPOINTS, Math.max(MIN_WAYPOINTS, targetCount));

  const cumulativePolylineKm = buildCumulativePolylineDistancesKm(fullPoints);
  const totalPolylineKm = cumulativePolylineKm[cumulativePolylineKm.length - 1] ?? 0;
  const stepProfile = buildStepProfile(route);
  const arrivalEpochMs = departure.epochMs + Math.round(route.duration * 1000);

  const waypoints: RouteWaypoint[] = [];
  let previousEtaMs = departure.epochMs;

  for (let i = 0; i < waypointCount; i += 1) {
    const fraction = i / (waypointCount - 1);
    const point = interpolatePointAtPolylineDistance(
      fullPoints,
      cumulativePolylineKm,
      totalPolylineKm * fraction,
    );
    const distanceFromStartKm = roundToOneDecimal((route.distance * fraction) / 1000);
    const elapsedSeconds = interpolateElapsedDurationSeconds(stepProfile, route.duration, fraction);
    const etaMs = Math.min(
      arrivalEpochMs,
      Math.max(previousEtaMs, departure.epochMs + Math.round(elapsedSeconds * 1000)),
    );
    previousEtaMs = etaMs;

    waypoints.push({
      point,
      distanceFromStartKm,
      etaIso: new Date(etaMs).toISOString(),
    });
  }

  return waypoints;
}

export async function resolveWaypointStates(
  waypoints: readonly RouteWaypoint[],
  geometryPoints?: readonly GeoPoint[],
): Promise<{
  readonly enrichedWaypoints: RouteWaypoint[];
  readonly statesCrossed: BundeslandCode[];
}> {
  const deadlineMs = Date.now() + WAYPOINT_STATE_BUDGET_MS;
  const resolvedStates = await mapWithConcurrency(
    waypoints,
    WAYPOINT_STATE_CONCURRENCY,
    (waypoint) => {
      const remainingMs = deadlineMs - Date.now();
      return resolveBundeslandForPoint(waypoint.point, { timeoutMs: remainingMs });
    },
  );

  const statesCrossed: BundeslandCode[] = [];
  const seenStates = new Set<BundeslandCode>();

  if (geometryPoints !== undefined && geometryPoints.length > 0) {
    for (const point of geometryPoints) {
      const state = resolveBundeslandByCoordinates(point);
      if (state !== undefined && !seenStates.has(state)) {
        seenStates.add(state);
        statesCrossed.push(state);
      }
    }
  }

  const enrichedWaypoints = waypoints.map((waypoint, index) => {
    const state = resolvedStates[index];
    if (state === undefined) {
      return waypoint;
    }
    if (!seenStates.has(state)) {
      seenStates.add(state);
      statesCrossed.push(state);
    }
    return {
      ...waypoint,
      state,
    };
  });

  return {
    enrichedWaypoints,
    statesCrossed,
  };
}
