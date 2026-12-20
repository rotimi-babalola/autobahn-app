export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface PolylineProjection {
  distanceFromRouteKm: number;
  routeProgressKm: number;
}

export interface PreparedPolyline {
  readonly totalLengthKm: number;
  project(point: GeoPoint): PolylineProjection;
  distanceTo(point: GeoPoint): number;
  pointAtFraction(fraction: number): GeoPoint | undefined;
  sliceByKm(startKm: number, endKm: number): GeoPoint[];
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface PreparedArc {
  readonly unitNormal: Vec3;
  readonly startTangent: Vec3;
  readonly endInwardTangent: Vec3;
}

interface PreparedSegment {
  readonly startPoint: GeoPoint;
  readonly endPoint: GeoPoint;
  readonly startVec: Vec3;
  readonly endVec: Vec3;
  readonly lengthKm: number;
  readonly cumulativeStartKm: number;
  readonly arc: PreparedArc | null;
}

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const DISTANCE_TIE_EPSILON_KM = 1e-9;
const SLICE_EPSILON_KM = 1e-6;
const MAX_POLE_SIN = 1 - 1e-12;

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

export function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

export function roundToOneDecimal(value: number): number {
  return roundToDecimals(value, 1);
}

export function formatRoundedCoord(value: number, decimals = 2): string {
  const formatted = value.toFixed(decimals);
  const negativeZero = decimals > 0 ? `-0.${"0".repeat(decimals)}` : "-0";
  return formatted === negativeZero ? formatted.slice(1) : formatted;
}

export function isValidGeoPoint(point: GeoPoint): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lon >= -180 &&
    point.lon <= 180
  );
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

function buildPreparedSegment(
  startPoint: GeoPoint,
  endPoint: GeoPoint,
  startVec: Vec3,
  endVec: Vec3,
  cumulativeStartKm: number,
): PreparedSegment {
  const lengthKm = sphericalDistanceKm(startVec, endVec);
  const normal = cross(startVec, endVec);
  const normalNormSq = dot(normal, normal);

  if (normalNormSq < 1e-24) {
    return { startPoint, endPoint, startVec, endVec, lengthKm, cumulativeStartKm, arc: null };
  }

  const invNormalNorm = 1 / Math.sqrt(normalNormSq);
  const unitNormal: Vec3 = {
    x: normal.x * invNormalNorm,
    y: normal.y * invNormalNorm,
    z: normal.z * invNormalNorm,
  };

  return {
    startPoint,
    endPoint,
    startVec,
    endVec,
    lengthKm,
    cumulativeStartKm,
    arc: {
      unitNormal,
      startTangent: cross(unitNormal, startVec),
      endInwardTangent: cross(endVec, unitNormal),
    },
  };
}

type MatchKind = "start" | "end" | "interior";

interface BestMatch {
  distanceKm: number;
  segment: PreparedSegment;
  kind: MatchKind;
  alongStart: number;
}

function findBestMatch(pointVec: Vec3, segments: readonly PreparedSegment[]): BestMatch {
  const firstSegment = segments[0];
  let startDistanceKm = sphericalDistanceKm(pointVec, firstSegment.startVec);
  let best: BestMatch = {
    distanceKm: Number.POSITIVE_INFINITY,
    segment: firstSegment,
    kind: "start",
    alongStart: 0,
  };

  for (const segment of segments) {
    const endDistanceKm = sphericalDistanceKm(pointVec, segment.endVec);

    let candidateDistanceKm: number;
    let candidateKind: MatchKind;
    let candidateAlongStart = 0;

    if (startDistanceKm === 0) {
      candidateDistanceKm = 0;
      candidateKind = "start";
    } else if (endDistanceKm === 0) {
      candidateDistanceKm = 0;
      candidateKind = "end";
    } else {
      const arc = segment.arc;
      const alongStart = arc ? dot(pointVec, arc.startTangent) : -1;
      const beforeEnd = arc && alongStart >= 0 ? dot(pointVec, arc.endInwardTangent) : -1;
      const absSin = arc && beforeEnd >= 0 ? Math.abs(dot(pointVec, arc.unitNormal)) : 1;

      if (arc && alongStart >= 0 && beforeEnd >= 0 && absSin < MAX_POLE_SIN) {
        candidateDistanceKm = EARTH_RADIUS_KM * Math.asin(Math.min(1, absSin));
        candidateKind = "interior";
        candidateAlongStart = alongStart;
      } else if (startDistanceKm <= endDistanceKm + DISTANCE_TIE_EPSILON_KM) {
        candidateDistanceKm = startDistanceKm;
        candidateKind = "start";
      } else {
        candidateDistanceKm = endDistanceKm;
        candidateKind = "end";
      }
    }

    if (candidateDistanceKm < best.distanceKm - DISTANCE_TIE_EPSILON_KM) {
      best = {
        distanceKm: candidateDistanceKm,
        segment,
        kind: candidateKind,
        alongStart: candidateAlongStart,
      };
    }

    startDistanceKm = endDistanceKm;
  }

  return best;
}

function computeProgressKm(pointVec: Vec3, match: BestMatch): number {
  const { segment, kind, alongStart } = match;
  if (kind === "start") {
    return segment.cumulativeStartKm;
  }
  if (kind === "end") {
    return segment.cumulativeStartKm + segment.lengthKm;
  }
  const angleRad = Math.atan2(Math.max(0, alongStart), dot(pointVec, segment.startVec));
  const progressOnSegmentKm = Math.min(segment.lengthKm, EARTH_RADIUS_KM * angleRad);
  return segment.cumulativeStartKm + progressOnSegmentKm;
}

const EMPTY_PREPARED_POLYLINE: PreparedPolyline = {
  totalLengthKm: 0,
  project: () => ({
    distanceFromRouteKm: Number.POSITIVE_INFINITY,
    routeProgressKm: 0,
  }),
  distanceTo: () => Number.POSITIVE_INFINITY,
  pointAtFraction: () => undefined,
  sliceByKm: () => [],
};

function interpolateSegmentsAtKm(
  segments: readonly PreparedSegment[],
  first: GeoPoint,
  last: GeoPoint,
  totalKm: number,
  targetKm: number,
): GeoPoint {
  if (totalKm <= 0 || targetKm <= 0) {
    return first;
  }
  if (targetKm >= totalKm) {
    return last;
  }

  for (const segment of segments) {
    const endKm = segment.cumulativeStartKm + segment.lengthKm;
    if (endKm >= targetKm) {
      const ratio =
        segment.lengthKm > 0 ? (targetKm - segment.cumulativeStartKm) / segment.lengthKm : 1;
      if (ratio <= 1e-12) {
        return segment.startPoint;
      }
      if (ratio >= 1 - 1e-12) {
        return segment.endPoint;
      }
      return {
        lat: segment.startPoint.lat + (segment.endPoint.lat - segment.startPoint.lat) * ratio,
        lon: segment.startPoint.lon + (segment.endPoint.lon - segment.startPoint.lon) * ratio,
      };
    }
  }

  return last;
}

function appendUniqueGeoPoint(points: GeoPoint[], next: GeoPoint): void {
  const prev = points.at(-1);
  if (prev && prev.lat === next.lat && prev.lon === next.lon) {
    return;
  }
  points.push(next);
}

export function preparePolyline(polyline: readonly GeoPoint[]): PreparedPolyline {
  const first = polyline[0];
  if (first === undefined) {
    return EMPTY_PREPARED_POLYLINE;
  }

  if (polyline.length === 1) {
    return {
      totalLengthKm: 0,
      project: (point) => ({
        distanceFromRouteKm: haversineDistanceKm(point, first),
        routeProgressKm: 0,
      }),
      distanceTo: (point) => haversineDistanceKm(point, first),
      pointAtFraction: () => first,
      sliceByKm: () => [],
    };
  }

  const segments: PreparedSegment[] = [];
  let startPoint = first;
  let startVec = toUnitVector(first);
  let cumulativeKm = 0;

  for (let i = 1; i < polyline.length; i += 1) {
    const endPoint = polyline[i];
    const endVec = toUnitVector(endPoint);
    const segment = buildPreparedSegment(startPoint, endPoint, startVec, endVec, cumulativeKm);
    segments.push(segment);
    cumulativeKm += segment.lengthKm;
    startPoint = endPoint;
    startVec = endVec;
  }

  const last = polyline[polyline.length - 1];

  return {
    totalLengthKm: cumulativeKm,
    project: (point) => {
      const pointVec = toUnitVector(point);
      const best = findBestMatch(pointVec, segments);
      return {
        distanceFromRouteKm: best.distanceKm,
        routeProgressKm: computeProgressKm(pointVec, best),
      };
    },
    distanceTo: (point) => findBestMatch(toUnitVector(point), segments).distanceKm,
    pointAtFraction: (fraction) => {
      if (cumulativeKm <= 0 || fraction <= 0) {
        return first;
      }
      if (fraction >= 1) {
        return last;
      }
      return interpolateSegmentsAtKm(segments, first, last, cumulativeKm, cumulativeKm * fraction);
    },
    sliceByKm: (rawStartKm, rawEndKm) => {
      if (
        cumulativeKm <= SLICE_EPSILON_KM ||
        !Number.isFinite(rawStartKm) ||
        !Number.isFinite(rawEndKm)
      ) {
        return [];
      }

      const clampedStartKm = Math.max(0, Math.min(cumulativeKm, rawStartKm));
      const clampedEndKm = Math.max(clampedStartKm, Math.min(cumulativeKm, rawEndKm));
      const startKm = clampedStartKm <= SLICE_EPSILON_KM ? 0 : clampedStartKm;
      const endKm = clampedEndKm >= cumulativeKm - SLICE_EPSILON_KM ? cumulativeKm : clampedEndKm;

      if (endKm - startKm <= SLICE_EPSILON_KM) {
        return [];
      }

      const result: GeoPoint[] = [];
      appendUniqueGeoPoint(
        result,
        interpolateSegmentsAtKm(segments, first, last, cumulativeKm, startKm),
      );

      for (const segment of segments) {
        const km = segment.cumulativeStartKm;
        if (km > startKm + SLICE_EPSILON_KM && km < endKm - SLICE_EPSILON_KM) {
          appendUniqueGeoPoint(result, segment.startPoint);
        }
      }

      appendUniqueGeoPoint(
        result,
        interpolateSegmentsAtKm(segments, first, last, cumulativeKm, endKm),
      );
      return result.length >= 2 ? result : [];
    },
  };
}

export function projectPointOnPolylineKm(
  point: GeoPoint,
  polyline: readonly GeoPoint[],
): PolylineProjection {
  return preparePolyline(polyline).project(point);
}

function distanceToPreparedSegmentKm(pointVec: Vec3, segment: PreparedSegment): number {
  const arc = segment.arc;
  if (arc !== null) {
    const alongStart = dot(pointVec, arc.startTangent);
    if (alongStart >= 0) {
      const beforeEnd = dot(pointVec, arc.endInwardTangent);
      if (beforeEnd >= 0) {
        const absSin = Math.abs(dot(pointVec, arc.unitNormal));
        if (absSin < MAX_POLE_SIN) {
          return EARTH_RADIUS_KM * Math.asin(Math.min(1, absSin));
        }
      }
    }
  }

  return Math.min(
    sphericalDistanceKm(pointVec, segment.startVec),
    sphericalDistanceKm(pointVec, segment.endVec),
  );
}

export function simplifyPolyline(points: readonly GeoPoint[], toleranceKm: number): GeoPoint[] {
  if (points.length <= 2 || !Number.isFinite(toleranceKm) || toleranceKm < 0) {
    return [...points];
  }

  const unitVectors = points.map(toUnitVector);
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

    const segment = buildPreparedSegment(
      points[startIndex],
      points[endIndex],
      unitVectors[startIndex],
      unitVectors[endIndex],
      0,
    );
    let maxDistanceKm = -1;
    let farthestIndex = -1;

    for (let i = startIndex + 1; i < endIndex; i += 1) {
      const distanceKm = distanceToPreparedSegmentKm(unitVectors[i], segment);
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

export function distancePointToPolylineKm(point: GeoPoint, polyline: readonly GeoPoint[]): number {
  return preparePolyline(polyline).distanceTo(point);
}
