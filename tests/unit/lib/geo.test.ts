import { describe, expect, it } from "vitest";
import {
  distancePointToPolylineKm,
  haversineDistanceKm,
  preparePolyline,
  projectPointOnPolylineKm,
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
