import {
  formatRoundedCoord,
  isValidGeoPoint,
  preparePolyline,
  type GeoPoint,
  type PreparedPolyline,
} from "@/lib/geo";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
import { resolveRoutePolylinePoints } from "./shared";

const SHORT_TRIP_THRESHOLD_KM = 120;
const SHORT_TRIP_FRACTIONS = [0.5] as const;
const LONG_TRIP_FRACTIONS = [0.25, 0.5, 0.75, 0.9] as const;
const INTERIOR_WAYPOINT_MATCH_RATIO = 0.12;

export interface FuelSearchAnchor {
  readonly point: GeoPoint;
  readonly anchorProgressKm: number;
  readonly coordCellKey: string;
}

function resolveTotalDistanceKm(
  route: RouteContext,
  validWaypoints: readonly RouteWaypoint[],
  polylineTotalKm: number,
): number {
  if (Number.isFinite(route.distanceKm) && route.distanceKm > 0) {
    return route.distanceKm;
  }

  const lastWaypoint = validWaypoints[validWaypoints.length - 1];
  if (lastWaypoint !== undefined && lastWaypoint.distanceFromStartKm > 0) {
    return lastWaypoint.distanceFromStartKm;
  }

  return polylineTotalKm;
}

function findClosestUnusedWaypoint(
  candidates: readonly RouteWaypoint[],
  usedIndices: ReadonlySet<number>,
  targetKm: number,
  maxDeltaKm: number,
): number {
  let bestIndex = -1;
  let bestDelta = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i += 1) {
    if (usedIndices.has(i)) {
      continue;
    }
    const delta = Math.abs(candidates[i].distanceFromStartKm - targetKm);
    if (delta > maxDeltaKm) {
      continue;
    }
    if (delta < bestDelta) {
      bestDelta = delta;
      bestIndex = i;
    }
  }

  return bestIndex;
}

export function selectFuelSearchAnchors(
  route: RouteContext,
  preparedRoute?: PreparedPolyline,
): FuelSearchAnchor[] {
  if (route.mode === "corridor") {
    return [];
  }

  const projectionPolyline = preparedRoute ?? preparePolyline(resolveRoutePolylinePoints(route));
  if (projectionPolyline.pointAtFraction(0) === undefined) {
    return [];
  }

  const validWaypoints = route.waypoints.filter(
    (wp) =>
      isValidGeoPoint(wp.point) &&
      Number.isFinite(wp.distanceFromStartKm) &&
      wp.distanceFromStartKm >= 0,
  );
  const totalDistanceKm = resolveTotalDistanceKm(
    route,
    validWaypoints,
    projectionPolyline.totalLengthKm,
  );

  const fractions =
    totalDistanceKm < SHORT_TRIP_THRESHOLD_KM ? SHORT_TRIP_FRACTIONS : LONG_TRIP_FRACTIONS;
  const interiorWaypoints =
    validWaypoints.length >= 3
      ? validWaypoints.slice(1, -1)
      : validWaypoints.length === 1
        ? validWaypoints
        : [];

  const maxDeltaKm = totalDistanceKm * INTERIOR_WAYPOINT_MATCH_RATIO;
  const usedInteriorIndices = new Set<number>();
  const rawAnchors: FuelSearchAnchor[] = [];

  for (const fraction of fractions) {
    const targetKm = fraction * totalDistanceKm;
    const matchIndex = findClosestUnusedWaypoint(
      interiorWaypoints,
      usedInteriorIndices,
      targetKm,
      maxDeltaKm,
    );

    let point: GeoPoint;
    if (matchIndex !== -1) {
      usedInteriorIndices.add(matchIndex);
      point = interiorWaypoints[matchIndex].point;
    } else {
      const interpolated = projectionPolyline.pointAtFraction(fraction);
      if (interpolated === undefined) {
        continue;
      }
      point = interpolated;
    }

    rawAnchors.push({
      point,
      anchorProgressKm: projectionPolyline.project(point).routeProgressKm,
      coordCellKey: `${formatRoundedCoord(point.lat, 2)}:${formatRoundedCoord(point.lon, 2)}`,
    });
  }

  rawAnchors.sort((a, b) => a.anchorProgressKm - b.anchorProgressKm);

  const deduplicated: FuelSearchAnchor[] = [];
  const seenBuckets = new Set<string>();
  for (const anchor of rawAnchors) {
    if (seenBuckets.has(anchor.coordCellKey)) {
      continue;
    }
    seenBuckets.add(anchor.coordCellKey);
    deduplicated.push(anchor);
  }

  return deduplicated;
}
