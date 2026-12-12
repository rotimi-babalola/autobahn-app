export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface PolylineProjection {
  distanceFromRouteKm: number;
  routeProgressKm: number;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const DISTANCE_TIE_EPSILON_KM = 1e-9;

function toUnitVector(point: GeoPoint): Vec3 {
  const latRad = point.lat * DEG_TO_RAD;
  const lonRad = point.lon * DEG_TO_RAD;
  const cosLat = Math.cos(latRad);
  return {
    x: cosLat * Math.cos(lonRad),
    y: cosLat * Math.sin(lonRad),
    z: Math.sin(latRad),
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function magnitude(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function sphericalDistanceKm(a: Vec3, b: Vec3): number {
  if (a.x === b.x && a.y === b.y && a.z === b.z) {
    return 0;
  }
  return EARTH_RADIUS_KM * Math.atan2(magnitude(cross(a, b)), dot(a, b));
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  if (a.lat === b.lat && a.lon === b.lon) {
    return 0;
  }

  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);
  const h = sinHalfLat * sinHalfLat + Math.cos(lat1) * Math.cos(lat2) * sinHalfLon * sinHalfLon;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function projectOntoGreatCircleSegment(
  pointVec: Vec3,
  startVec: Vec3,
  endVec: Vec3,
  segmentLengthKm: number,
): { distanceKm: number; progressOnSegmentKm: number } {
  if (pointVec.x === startVec.x && pointVec.y === startVec.y && pointVec.z === startVec.z) {
    return { distanceKm: 0, progressOnSegmentKm: 0 };
  }

  if (pointVec.x === endVec.x && pointVec.y === endVec.y && pointVec.z === endVec.z) {
    return { distanceKm: 0, progressOnSegmentKm: segmentLengthKm };
  }

  const normal = cross(startVec, endVec);
  const normalNormSq = dot(normal, normal);

  if (normalNormSq < 1e-24) {
    return {
      distanceKm: sphericalDistanceKm(pointVec, startVec),
      progressOnSegmentKm: 0,
    };
  }

  const planeProjectionScale = dot(pointVec, normal) / normalNormSq;
  const inPlane: Vec3 = {
    x: pointVec.x - planeProjectionScale * normal.x,
    y: pointVec.y - planeProjectionScale * normal.y,
    z: pointVec.z - planeProjectionScale * normal.z,
  };
  const inPlaneMagnitude = magnitude(inPlane);

  if (inPlaneMagnitude >= 1e-12) {
    const closestOnCircle: Vec3 = {
      x: inPlane.x / inPlaneMagnitude,
      y: inPlane.y / inPlaneMagnitude,
      z: inPlane.z / inPlaneMagnitude,
    };

    const isAfterStart = dot(cross(startVec, closestOnCircle), normal) >= 0;
    const isBeforeEnd = dot(cross(closestOnCircle, endVec), normal) >= 0;

    if (isAfterStart && isBeforeEnd) {
      return {
        distanceKm: sphericalDistanceKm(pointVec, closestOnCircle),
        progressOnSegmentKm: sphericalDistanceKm(startVec, closestOnCircle),
      };
    }
  }

  const distanceToStartKm = sphericalDistanceKm(pointVec, startVec);
  const distanceToEndKm = sphericalDistanceKm(pointVec, endVec);

  if (distanceToStartKm <= distanceToEndKm + DISTANCE_TIE_EPSILON_KM) {
    return {
      distanceKm: distanceToStartKm,
      progressOnSegmentKm: 0,
    };
  }

  return {
    distanceKm: distanceToEndKm,
    progressOnSegmentKm: segmentLengthKm,
  };
}

export function projectPointOnPolylineKm(
  point: GeoPoint,
  polyline: readonly GeoPoint[],
): PolylineProjection {
  if (polyline.length === 0) {
    return {
      distanceFromRouteKm: Number.POSITIVE_INFINITY,
      routeProgressKm: 0,
    };
  }

  const first = polyline[0] as GeoPoint;
  if (polyline.length === 1) {
    return {
      distanceFromRouteKm: haversineDistanceKm(point, first),
      routeProgressKm: 0,
    };
  }

  const pointVec = toUnitVector(point);
  let startVec = toUnitVector(first);
  let bestDistanceKm = Number.POSITIVE_INFINITY;
  let bestProgressKm = 0;
  let cumulativeKm = 0;

  for (let i = 0; i < polyline.length - 1; i += 1) {
    const endPoint = polyline[i + 1] as GeoPoint;
    const endVec = toUnitVector(endPoint);
    const segmentLengthKm = sphericalDistanceKm(startVec, endVec);

    const { distanceKm, progressOnSegmentKm } = projectOntoGreatCircleSegment(
      pointVec,
      startVec,
      endVec,
      segmentLengthKm,
    );

    if (distanceKm < bestDistanceKm - DISTANCE_TIE_EPSILON_KM) {
      bestDistanceKm = distanceKm;
      bestProgressKm = cumulativeKm + progressOnSegmentKm;
    }

    cumulativeKm += segmentLengthKm;
    startVec = endVec;
  }

  return {
    distanceFromRouteKm: bestDistanceKm,
    routeProgressKm: bestProgressKm,
  };
}

export function distancePointToPolylineKm(point: GeoPoint, polyline: readonly GeoPoint[]): number {
  return projectPointOnPolylineKm(point, polyline).distanceFromRouteKm;
}
