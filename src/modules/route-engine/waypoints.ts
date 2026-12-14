import { mapWithConcurrency } from "@/lib/async";
import { haversineDistanceKm } from "@/lib/geo";
import { resolveBundeslandForPoint } from "./bundesland";
import type { ParsedDeparture } from "./corridor";
import type { BundeslandCode, GeoPoint, RouteWaypoint } from "./types";

const WAYPOINT_INTERVAL_KM = 50;
const MIN_WAYPOINTS = 2;
const MAX_WAYPOINTS = 12;
const WAYPOINT_STATE_CONCURRENCY = 4;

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

function roundToOneDecimal(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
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

  for (let i = 1; i < cumulativeKm.length; i += 1) {
    const endKm = cumulativeKm[i];
    if (endKm >= targetKm) {
      const startKm = cumulativeKm[i - 1];
      const segmentLengthKm = endKm - startKm;
      if (segmentLengthKm <= 0) {
        return points[i];
      }
      const ratio = (targetKm - startKm) / segmentLengthKm;
      const startPoint = points[i - 1];
      const endPoint = points[i];
      return {
        lat: startPoint.lat + (endPoint.lat - startPoint.lat) * ratio,
        lon: startPoint.lon + (endPoint.lon - startPoint.lon) * ratio,
      };
    }
  }

  return points[points.length - 1];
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
  routeDistanceM: number,
  routeDurationS: number,
  fraction: number,
): number {
  if (fraction <= 0 || routeDurationS <= 0) {
    return 0;
  }
  if (fraction >= 1) {
    return routeDurationS;
  }
  if (routeDistanceM <= 0 || profile.totalDistanceM <= 0 || profile.totalDurationS <= 0) {
    return routeDurationS * fraction;
  }

  const targetStepDistanceM = profile.totalDistanceM * fraction;

  for (let i = 1; i < profile.cumulativeDistancesM.length; i += 1) {
    const endDistM = profile.cumulativeDistancesM[i];
    if (endDistM >= targetStepDistanceM) {
      const startDistM = profile.cumulativeDistancesM[i - 1];
      const startDurS = profile.cumulativeDurationsS[i - 1];
      const endDurS = profile.cumulativeDurationsS[i];
      const segmentDistM = endDistM - startDistM;
      const stepElapsedS =
        segmentDistM > 0
          ? startDurS + ((targetStepDistanceM - startDistM) / segmentDistM) * (endDurS - startDurS)
          : endDurS;
      return (stepElapsedS / profile.totalDurationS) * routeDurationS;
    }
  }

  return routeDurationS;
}

export function sampleRouteWaypoints(
  route: RouteTimingSource,
  fullPoints: readonly GeoPoint[],
  distanceKm: number,
  departure: ParsedDeparture,
): RouteWaypoint[] {
  const targetCount = Math.round(distanceKm / WAYPOINT_INTERVAL_KM) + 1;
  const waypointCount = Math.min(MAX_WAYPOINTS, Math.max(MIN_WAYPOINTS, targetCount));

  const cumulativePolylineKm = buildCumulativePolylineDistancesKm(fullPoints);
  const totalPolylineKm = cumulativePolylineKm[cumulativePolylineKm.length - 1] ?? 0;
  const stepProfile = buildStepProfile(route);
  const arrivalEpochMs = departure.epochMs + Math.round(route.duration * 1000);

  const waypoints: RouteWaypoint[] = [];
  let previousEtaMs = departure.epochMs;

  for (let i = 0; i < waypointCount; i += 1) {
    if (i === 0) {
      waypoints.push({
        point: fullPoints[0],
        distanceFromStartKm: 0,
        etaIso: departure.isoUtc,
      });
      continue;
    }

    if (i === waypointCount - 1) {
      const finalEtaMs = Math.max(previousEtaMs, arrivalEpochMs);
      waypoints.push({
        point: fullPoints[fullPoints.length - 1],
        distanceFromStartKm: distanceKm,
        etaIso: new Date(finalEtaMs).toISOString(),
      });
      continue;
    }

    const fraction = i / (waypointCount - 1);
    const point = interpolatePointAtPolylineDistance(
      fullPoints,
      cumulativePolylineKm,
      totalPolylineKm * fraction,
    );
    const distanceFromStartKm = roundToOneDecimal((route.distance * fraction) / 1000);
    const elapsedSeconds = interpolateElapsedDurationSeconds(
      stepProfile,
      route.distance,
      route.duration,
      fraction,
    );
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

export async function resolveWaypointStates(waypoints: readonly RouteWaypoint[]): Promise<{
  readonly enrichedWaypoints: RouteWaypoint[];
  readonly statesCrossed: BundeslandCode[];
}> {
  const resolvedStates = await mapWithConcurrency(
    waypoints,
    WAYPOINT_STATE_CONCURRENCY,
    (waypoint) => resolveBundeslandForPoint(waypoint.point),
  );

  const statesCrossed: BundeslandCode[] = [];
  const seenStates = new Set<BundeslandCode>();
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
