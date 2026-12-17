import {
  formatRoundedCoord,
  haversineDistanceKm,
  isValidGeoPoint,
  preparePolyline,
  type GeoPoint,
  type PreparedPolyline,
} from "@/lib/geo";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";

const SHORT_TRIP_THRESHOLD_KM = 120;
const SHORT_TRIP_FRACTIONS = [0.5] as const;
const LONG_TRIP_FRACTIONS = [0.25, 0.5, 0.75, 0.9] as const;
const SPARSE_INTERIOR_MATCH_RATIO = 0.12;

export interface FuelSearchAnchor {
  readonly point: GeoPoint;
  readonly anchorProgressKm: number;
  readonly coordCellKey: string;
}

function interpolateAlongPoints(points: readonly GeoPoint[], fraction: number): GeoPoint {
  if (points.length === 1 || fraction <= 0) {
    return points[0];
  }
  if (fraction >= 1) {
    return points[points.length - 1];
  }

  const cumulativeKm: number[] = [0];
  let totalKm = 0;
  for (let i = 1; i < points.length; i += 1) {
    totalKm += haversineDistanceKm(points[i - 1], points[i]);
    cumulativeKm.push(totalKm);
  }

  if (totalKm <= 0) {
    return points[0];
  }

  const targetKm = totalKm * fraction;
  for (let i = 1; i < cumulativeKm.length; i += 1) {
    const endKm = cumulativeKm[i];
    if (endKm >= targetKm) {
      const startKm = cumulativeKm[i - 1];
      const span = endKm - startKm;
      const ratio = span > 0 ? (targetKm - startKm) / span : 1;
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

function resolveTotalDistanceKm(
  route: RouteContext,
  validWaypoints: readonly RouteWaypoint[],
  geometryTotalKm: number,
): number {
  if (Number.isFinite(route.distanceKm) && route.distanceKm > 0) {
    return route.distanceKm;
  }

  const lastWaypoint = validWaypoints[validWaypoints.length - 1];
  if (lastWaypoint !== undefined && lastWaypoint.distanceFromStartKm > 0) {
    return lastWaypoint.distanceFromStartKm;
  }

  return geometryTotalKm;
}

function findClosestUnusedWaypoint(
  candidates: readonly RouteWaypoint[],
  usedIndices: ReadonlySet<number>,
  targetKm: number,
  maxDeltaKm?: number,
): number {
  let bestIndex = -1;
  let bestDelta = Number.POSITIVE_INFINITY;

  for (let i = 0; i < candidates.length; i += 1) {
    if (usedIndices.has(i)) {
      continue;
    }
    const delta = Math.abs(candidates[i].distanceFromStartKm - targetKm);
    if (maxDeltaKm !== undefined && delta > maxDeltaKm) {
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

  const validWaypoints = route.waypoints.filter(
    (wp) =>
      isValidGeoPoint(wp.point) &&
      Number.isFinite(wp.distanceFromStartKm) &&
      wp.distanceFromStartKm >= 0,
  );
  const validGeometry = route.geometry.filter(isValidGeoPoint);

  if (validWaypoints.length === 0 && validGeometry.length === 0) {
    return [];
  }

  const projectionPolyline =
    preparedRoute ??
    (validGeometry.length >= 2
      ? preparePolyline(validGeometry)
      : validWaypoints.length >= 2
        ? preparePolyline(validWaypoints.map((wp) => wp.point))
        : undefined);
  const totalDistanceKm = resolveTotalDistanceKm(
    route,
    validWaypoints,
    projectionPolyline?.totalLengthKm ?? 0,
  );

  const fractions =
    totalDistanceKm < SHORT_TRIP_THRESHOLD_KM ? SHORT_TRIP_FRACTIONS : LONG_TRIP_FRACTIONS;

  const interiorWaypoints =
    validWaypoints.length >= 3
      ? validWaypoints.slice(1, -1)
      : validWaypoints.length === 1
        ? validWaypoints
        : [];

  const usedInteriorIndices = new Set<number>();
  const interpolationSource =
    validGeometry.length >= 2 ? validGeometry : validWaypoints.map((wp) => wp.point);
  const sparseMaxDeltaKm =
    interiorWaypoints.length < fractions.length
      ? totalDistanceKm * SPARSE_INTERIOR_MATCH_RATIO
      : undefined;

  const rawAnchors: FuelSearchAnchor[] = [];

  for (const fraction of fractions) {
    const targetKm = fraction * totalDistanceKm;
    const matchIndex = findClosestUnusedWaypoint(
      interiorWaypoints,
      usedInteriorIndices,
      targetKm,
      sparseMaxDeltaKm,
    );

    let point: GeoPoint;
    if (matchIndex !== -1) {
      usedInteriorIndices.add(matchIndex);
      point = interiorWaypoints[matchIndex].point;
    } else if (interpolationSource.length >= 2) {
      point = interpolateAlongPoints(interpolationSource, fraction);
    } else {
      point = validWaypoints[0]?.point ?? validGeometry[0];
    }

    const anchorProgressKm =
      projectionPolyline !== undefined
        ? projectionPolyline.project(point).routeProgressKm
        : targetKm;

    rawAnchors.push({
      point,
      anchorProgressKm,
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
