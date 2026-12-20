import { describe, expect, it } from "vitest";
import {
  distancePointToPolylineKm,
  haversineDistanceKm,
  isValidGeoPoint,
  preparePolyline,
  projectPointOnPolylineKm,
  roundToDecimals,
  simplifyPolyline,
  type GeoPoint,
} from "@/lib/geo";

const MUNICH: GeoPoint = { lat: 48.137154, lon: 11.576124 };
const HAMBURG: GeoPoint = { lat: 53.550341, lon: 9.992196 };
const FRANKFURT: GeoPoint = { lat: 50.1136, lon: 8.6797 };
const COLOGNE: GeoPoint = { lat: 50.9413, lon: 6.9583 };

describe("haversineDistanceKm", () => {
  it("returns 0 for identical coordinates", () => {
    expect(haversineDistanceKm(MUNICH, MUNICH)).toBe(0);
  });

  it("is symmetric and matches known German city-to-city great-circle distances", () => {
    const munichToHamburg = haversineDistanceKm(MUNICH, HAMBURG);
    const hamburgToMunich = haversineDistanceKm(HAMBURG, MUNICH);
    expect(munichToHamburg).toBeCloseTo(hamburgToMunich, 10);
    expect(munichToHamburg).toBeGreaterThan(611);
    expect(munichToHamburg).toBeLessThan(613.5);

    const frankfurtToCologne = haversineDistanceKm(FRANKFURT, COLOGNE);
    expect(frankfurtToCologne).toBeGreaterThan(151.5);
    expect(frankfurtToCologne).toBeLessThan(153.5);
  });
});

const KM_PER_DEGREE_LAT = 111.19508;

function offsetPointByKm(origin: GeoPoint, northKm: number, eastKm: number): GeoPoint {
  const lat = origin.lat + northKm / KM_PER_DEGREE_LAT;
  const meanLatRad = (((origin.lat + lat) / 2) * Math.PI) / 180;
  const lon = origin.lon + eastKm / (KM_PER_DEGREE_LAT * Math.cos(meanLatRad));
  return { lat, lon };
}

describe("distancePointToPolylineKm and projectPointOnPolylineKm", () => {
  it.each([
    { label: "southern Germany (47.5°N)", origin: { lat: 47.5, lon: 11.0 } },
    { label: "central Germany (51.0°N)", origin: { lat: 51.0, lon: 9.5 } },
    { label: "northern Germany (54.5°N)", origin: { lat: 54.5, lon: 10.0 } },
  ])(
    "measures perpendicular off-route distance within ±50m on a diagonal segment in $label",
    ({ origin }) => {
      const start = origin;
      const end = offsetPointByKm(origin, 10, 10);
      const midpoint = offsetPointByKm(origin, 5, 5);
      const offset3Km = 3 / Math.SQRT2;
      const offRoutePoint = offsetPointByKm(midpoint, offset3Km, -offset3Km);

      const projection = projectPointOnPolylineKm(offRoutePoint, [start, end]);
      const distance = distancePointToPolylineKm(offRoutePoint, [start, end]);

      expect(distance).toBe(projection.distanceFromRouteKm);
      expect(Math.abs(projection.distanceFromRouteKm - 3)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(projection.routeProgressKm - Math.hypot(5, 5))).toBeLessThanOrEqual(0.05);
    },
  );

  it("tracks monotonic routeProgressKm across a multi-segment route and clamps beyond endpoints", () => {
    const p0: GeoPoint = { lat: 50.0, lon: 8.5 };
    const p1 = offsetPointByKm(p0, 10, 0);
    const p2 = offsetPointByKm(p1, 0, 10);
    const polyline = [p0, p1, p2];

    const beforeStart = offsetPointByKm(p0, -2, 0);
    const alongSeg1 = offsetPointByKm(p0, 4, 1.5);
    const alongSeg2 = offsetPointByKm(p1, 2, 6);
    const afterEnd = offsetPointByKm(p2, 0, 3);

    const projBefore = projectPointOnPolylineKm(beforeStart, polyline);
    const projSeg1 = projectPointOnPolylineKm(alongSeg1, polyline);
    const projSeg2 = projectPointOnPolylineKm(alongSeg2, polyline);
    const projAfter = projectPointOnPolylineKm(afterEnd, polyline);

    expect(projBefore.routeProgressKm).toBe(0);
    expect(Math.abs(projBefore.distanceFromRouteKm - 2)).toBeLessThanOrEqual(0.05);

    expect(Math.abs(projSeg1.distanceFromRouteKm - 1.5)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(projSeg1.routeProgressKm - 4)).toBeLessThanOrEqual(0.05);

    expect(Math.abs(projSeg2.distanceFromRouteKm - 2)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(projSeg2.routeProgressKm - 16)).toBeLessThanOrEqual(0.05);

    expect(Math.abs(projAfter.distanceFromRouteKm - 3)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(projAfter.routeProgressKm - 20)).toBeLessThanOrEqual(0.05);
    expect(projSeg1.routeProgressKm).toBeLessThan(projSeg2.routeProgressKm);
    expect(projSeg2.routeProgressKm).toBeLessThan(projAfter.routeProgressKm);
  });

  it("handles empty, single-point, zero-length duplicate segments, and equidistant segments deterministically", () => {
    expect(projectPointOnPolylineKm(MUNICH, [])).toEqual({
      distanceFromRouteKm: Number.POSITIVE_INFINITY,
      routeProgressKm: 0,
    });
    expect(distancePointToPolylineKm(MUNICH, [])).toBe(Number.POSITIVE_INFINITY);

    const single = projectPointOnPolylineKm(MUNICH, [FRANKFURT]);
    expect(single.distanceFromRouteKm).toBeCloseTo(haversineDistanceKm(MUNICH, FRANKFURT), 10);
    expect(single.routeProgressKm).toBe(0);

    // Duplicate consecutive vertex (zero-length segment) must not produce NaN
    const p0: GeoPoint = { lat: 51.0, lon: 9.0 };
    const p1 = offsetPointByKm(p0, 5, 0);
    const withDuplicate = [p0, p0, p1];
    const nearDuplicate = offsetPointByKm(p0, 2, 1);
    const duplicateProj = projectPointOnPolylineKm(nearDuplicate, withDuplicate);
    expect(Number.isNaN(duplicateProj.distanceFromRouteKm)).toBe(false);
    expect(Number.isNaN(duplicateProj.routeProgressKm)).toBe(false);
    expect(Math.abs(duplicateProj.distanceFromRouteKm - 1)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(duplicateProj.routeProgressKm - 2)).toBeLessThanOrEqual(0.05);

    // Symmetric out-and-back polyline: point at start is equidistant to segment 0 and segment 1;
    // must deterministically pick the earliest progression (0 km).
    const outAndBack = [p0, p1, p0];
    const tieProj = projectPointOnPolylineKm(p0, outAndBack);
    expect(tieProj.distanceFromRouteKm).toBe(0);
    expect(tieProj.routeProgressKm).toBe(0);

    // Symmetric V-shaped bend: interior point equidistant to segment 0 and segment 1
    // must deterministically resolve to segment 0 (earlier routeProgressKm).
    const apex: GeoPoint = { lat: 51.0, lon: 10.0 };
    const legStart: GeoPoint = { lat: 50.9, lon: 9.9 };
    const legEnd: GeoPoint = { lat: 50.9, lon: 10.1 };
    const interiorSymmetryPoint: GeoPoint = { lat: 50.95, lon: 10.0 };
    const legLengthKm = haversineDistanceKm(legStart, apex);
    const vProj = projectPointOnPolylineKm(interiorSymmetryPoint, [legStart, apex, legEnd]);
    expect(vProj.routeProgressKm).toBeLessThan(legLengthKm);
  });

  it("maintains ±50m spherical accuracy even on a long 100 km east-west segment at northern German latitude (54.5°N)", () => {
    const start: GeoPoint = { lat: 54.5, lon: 9.0 };
    const end: GeoPoint = { lat: 54.5, lon: 10.545 };
    const halfDeltaLonRad = (((end.lon - start.lon) / 2) * Math.PI) / 180;
    const trueGreatCircleMidLat =
      (Math.atan(Math.tan((54.5 * Math.PI) / 180) / Math.cos(halfDeltaLonRad)) * 180) / Math.PI;
    const midLon = (start.lon + end.lon) / 2;
    const point3KmNorthOfGreatCircle: GeoPoint = {
      lat: trueGreatCircleMidLat + 3 / KM_PER_DEGREE_LAT,
      lon: midLon,
    };

    const distance = distancePointToPolylineKm(point3KmNorthOfGreatCircle, [start, end]);
    expect(Math.abs(distance - 3)).toBeLessThanOrEqual(0.05);
  });

  it("reuses precomputed geometry via preparePolyline identically across empty, single-point, and multi-segment routes", () => {
    const emptyPrepared = preparePolyline([]);
    expect(emptyPrepared.totalLengthKm).toBe(0);
    expect(emptyPrepared.project(MUNICH)).toEqual({
      distanceFromRouteKm: Number.POSITIVE_INFINITY,
      routeProgressKm: 0,
    });
    expect(emptyPrepared.distanceTo(MUNICH)).toBe(Number.POSITIVE_INFINITY);

    const singlePrepared = preparePolyline([FRANKFURT]);
    expect(singlePrepared.totalLengthKm).toBe(0);
    expect(singlePrepared.distanceTo(MUNICH)).toBeCloseTo(
      haversineDistanceKm(MUNICH, FRANKFURT),
      10,
    );

    const p0: GeoPoint = { lat: 50.0, lon: 8.5 };
    const p1 = offsetPointByKm(p0, 10, 0);
    const p2 = offsetPointByKm(p1, 0, 10);
    const polyline = [p0, p1, p2];
    const prepared = preparePolyline(polyline);

    expect(Math.abs(prepared.totalLengthKm - 20)).toBeLessThanOrEqual(0.05);

    const samples = [
      offsetPointByKm(p0, -2, 0),
      offsetPointByKm(p0, 4, 1.5),
      offsetPointByKm(p1, 2, 6),
      offsetPointByKm(p2, 0, 3),
    ];

    for (const sample of samples) {
      expect(prepared.project(sample)).toEqual(projectPointOnPolylineKm(sample, polyline));
      expect(prepared.distanceTo(sample)).toBe(distancePointToPolylineKm(sample, polyline));
    }
  });
});

describe("isValidGeoPoint", () => {
  it("accepts finite WGS-84 bounds and rejects out-of-range or non-finite values", () => {
    expect(isValidGeoPoint(MUNICH)).toBe(true);
    expect(isValidGeoPoint({ lat: -90, lon: -180 })).toBe(true);
    expect(isValidGeoPoint({ lat: 90, lon: 180 })).toBe(true);

    expect(isValidGeoPoint({ lat: 90.001, lon: 10 })).toBe(false);
    expect(isValidGeoPoint({ lat: -90.001, lon: 10 })).toBe(false);
    expect(isValidGeoPoint({ lat: 50, lon: 180.001 })).toBe(false);
    expect(isValidGeoPoint({ lat: 50, lon: -180.001 })).toBe(false);
    expect(isValidGeoPoint({ lat: Number.NaN, lon: 10 })).toBe(false);
    expect(isValidGeoPoint({ lat: 50, lon: Number.POSITIVE_INFINITY })).toBe(false);
  });
});

describe("simplifyPolyline", () => {
  it("preserves short polylines, drops collinear points within tolerance, and preserves sharp bends and closed loops", () => {
    expect(simplifyPolyline([], 0.1)).toEqual([]);
    expect(simplifyPolyline([MUNICH], 0.1)).toEqual([MUNICH]);
    expect(simplifyPolyline([MUNICH, HAMBURG], 0.1)).toEqual([MUNICH, HAMBURG]);

    const start: GeoPoint = { lat: 50.0, lon: 10.0 };
    const midCollinear = offsetPointByKm(start, 5, 0.02);
    const bend = offsetPointByKm(start, 10, 2);
    const end = offsetPointByKm(start, 20, 0);
    const simplified = simplifyPolyline([start, midCollinear, bend, end], 0.1);

    expect(simplified[0]).toEqual(start);
    expect(simplified[simplified.length - 1]).toEqual(end);
    expect(simplified).toContainEqual(bend);
    expect(simplified.length).toBeLessThanOrEqual(4);
    for (const point of [start, midCollinear, bend, end]) {
      expect(distancePointToPolylineKm(point, simplified)).toBeLessThanOrEqual(0.11);
    }

    // Straight line with small jitter <= 20m simplifies down to endpoints at 0.1 km tolerance
    const straight = [
      start,
      offsetPointByKm(start, 5, 0.01),
      offsetPointByKm(start, 10, -0.01),
      offsetPointByKm(start, 15, 0.01),
      offsetPointByKm(start, 20, 0),
    ];
    expect(simplifyPolyline(straight, 0.1)).toEqual([straight[0], straight[straight.length - 1]]);

    // Closed loop where start === end preserves farthest excursion
    const loopMid = offsetPointByKm(start, 10, 0);
    const loop = [
      start,
      offsetPointByKm(start, 5, 0),
      loopMid,
      offsetPointByKm(start, 5, 0),
      start,
    ];
    const simplifiedLoop = simplifyPolyline(loop, 0.1);
    expect(simplifiedLoop).toEqual([start, loopMid, start]);
  });
});

describe("PreparedPolyline.pointAtFraction", () => {
  it("handles empty, single-point, zero-length, and multi-segment polylines", () => {
    expect(preparePolyline([]).pointAtFraction(0.5)).toBeUndefined();
    expect(preparePolyline([MUNICH]).pointAtFraction(0.5)).toEqual(MUNICH);
    expect(preparePolyline([MUNICH, MUNICH]).pointAtFraction(0.5)).toEqual(MUNICH);

    const line = preparePolyline([
      { lat: 50.0, lon: 8.0 },
      { lat: 50.0, lon: 9.0 },
      { lat: 50.0, lon: 10.0 },
    ]);
    expect(line.pointAtFraction(0)).toEqual({ lat: 50.0, lon: 8.0 });
    expect(line.pointAtFraction(-0.2)).toEqual({ lat: 50.0, lon: 8.0 });
    expect(line.pointAtFraction(1)).toEqual({ lat: 50.0, lon: 10.0 });
    expect(line.pointAtFraction(1.5)).toEqual({ lat: 50.0, lon: 10.0 });

    const mid = line.pointAtFraction(0.5);
    expect(mid?.lat).toBeCloseTo(50.0, 5);
    expect(mid?.lon).toBeCloseTo(9.0, 2);

    const quarter = line.pointAtFraction(0.25);
    expect(quarter?.lat).toBeCloseTo(50.0, 5);
    expect(quarter?.lon).toBeCloseTo(8.5, 2);
  });
});

describe("PreparedPolyline.sliceByKm", () => {
  it("returns empty for empty, single-point, zero-length, non-finite, or degenerate ranges", () => {
    expect(preparePolyline([]).sliceByKm(0, 10)).toEqual([]);
    expect(preparePolyline([MUNICH]).sliceByKm(0, 10)).toEqual([]);
    expect(preparePolyline([MUNICH, MUNICH]).sliceByKm(0, 10)).toEqual([]);

    const line = preparePolyline([
      { lat: 50.0, lon: 8.0 },
      { lat: 50.0, lon: 9.0 },
    ]);
    expect(line.sliceByKm(Number.NaN, 10)).toEqual([]);
    expect(line.sliceByKm(0, Number.POSITIVE_INFINITY)).toEqual([]);
    expect(line.sliceByKm(20, 20)).toEqual([]);
    expect(line.sliceByKm(30, 10)).toEqual([]);
    expect(line.sliceByKm(-10, -5)).toEqual([]);
    expect(line.sliceByKm(line.totalLengthKm + 1, line.totalLengthKm + 10)).toEqual([]);
  });

  it("slices a multi-segment polyline accurately, preserves interior vertices, and clamps out-of-range bounds", () => {
    const p0: GeoPoint = { lat: 50.0, lon: 8.5 };
    const p1 = offsetPointByKm(p0, 10, 0);
    const p2 = offsetPointByKm(p1, 0, 10);
    const line = preparePolyline([p0, p1, p2]);

    // Full clamped slice preserves all vertices
    expect(line.sliceByKm(-5, line.totalLengthKm + 5)).toEqual([p0, p1, p2]);

    // Interior slice across bend includes interpolated start, bend vertex p1, and interpolated end
    const acrossBend = line.sliceByKm(5, 15);
    expect(acrossBend).toHaveLength(3);
    expect(acrossBend[0]!.lat).toBeCloseTo(offsetPointByKm(p0, 5, 0).lat, 3);
    expect(acrossBend[0]!.lon).toBeCloseTo(p0.lon, 5);
    expect(acrossBend[1]).toEqual(p1);
    expect(acrossBend[2]!.lat).toBeCloseTo(p1.lat, 5);
    expect(acrossBend[2]!.lon).toBeCloseTo(offsetPointByKm(p1, 0, 5).lon, 3);

    // Sub-slice within a single segment returns exactly 2 interpolated points
    const singleSeg = line.sliceByKm(2, 7);
    expect(singleSeg).toHaveLength(2);
    expect(singleSeg[0]!.lat).toBeLessThan(singleSeg[1]!.lat);
    expect(singleSeg[0]!.lat).toBeGreaterThan(p0.lat);
    expect(singleSeg[1]!.lat).toBeLessThan(p1.lat);
  });
});

describe("roundToDecimals", () => {
  it("rounds to the requested precision and normalizes -0 to 0", () => {
    expect(roundToDecimals(1.7456, 3)).toBe(1.746);
    expect(roundToDecimals(3.666, 1)).toBe(3.7);
    expect(Object.is(roundToDecimals(-0.0001, 3), 0)).toBe(true);
  });
});
