import { describe, expect, it } from "vitest";
import {
  computeRingCentroid,
  matchesRouteSpatially,
  parseNinaWarningGeoJsonResponse,
  prepareRouteSpatialIndex,
} from "@/modules/trip-intelligence/geojson";

describe("trip-intelligence GeoJSON parsing and spatial matching", () => {
  it("excludes routes inside polygon holes while matching MultiPolygon and GeometryCollection", () => {
    const routeIndex = prepareRouteSpatialIndex([
      { lat: 50.05, lon: 8.57 },
      { lat: 49.99, lon: 9.15 },
      { lat: 49.76, lon: 9.95 },
    ]);
    expect(routeIndex).toBeDefined();

    const holeGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [3.15, 45.99],
                [15.15, 45.99],
                [15.15, 53.99],
                [3.15, 53.99],
                [3.15, 45.99],
              ],
              [
                [6.5, 48.0],
                [12.0, 48.0],
                [12.0, 52.0],
                [6.5, 52.0],
                [6.5, 48.0],
              ],
            ],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(holeGeo, routeIndex!)).toBe(false);

    const collectionGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { instruction: "Fenster schließen." },
          geometry: {
            type: "GeometryCollection",
            geometries: [
              {
                type: "MultiPolygon",
                coordinates: [
                  [
                    [
                      [13.3, 48.5],
                      [13.5, 48.5],
                      [13.5, 48.6],
                      [13.3, 48.6],
                      [13.3, 48.5],
                    ],
                  ],
                ],
              },
              {
                type: "MultiLineString",
                coordinates: [
                  [
                    [8.58, 50.05],
                    [8.7, 50.03],
                  ],
                ],
              },
            ],
          },
        },
      ],
    });
    expect(collectionGeo.description).toBe("Fenster schließen.");
    expect(matchesRouteSpatially(collectionGeo, routeIndex!)).toBe(true);
  });

  it("matches routes passing within 25 km of a long straight polygon or LineString edge whose vertices are far away", () => {
    // Route point near (50.05, 9.0) — ~5.5 km north of the long south edge at lat 50.0 between lon 7.0 and lon 11.0 (~140 km to nearest vertex!)
    const routeIndex = prepareRouteSpatialIndex([
      { lat: 50.05, lon: 8.95 },
      { lat: 50.05, lon: 9.05 },
    ]);
    expect(routeIndex).toBeDefined();

    const longLineGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: [
              [7.0, 50.0],
              [11.0, 50.0],
            ],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(longLineGeo, routeIndex!)).toBe(true);

    const longBoxGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [7.0, 48.0],
                [11.0, 48.0],
                [11.0, 50.0],
                [7.0, 50.0],
                [7.0, 48.0],
              ],
            ],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(longBoxGeo, routeIndex!)).toBe(true);
  });

  it("matches a sparse route segment slicing straight through a narrow warning polygon", () => {
    // Route jumps from (50.0, 8.0) straight to (50.0, 10.0), crossing a narrow vertical polygon around lon 9.0
    const routeIndex = prepareRouteSpatialIndex([
      { lat: 50.0, lon: 8.0 },
      { lat: 50.0, lon: 10.0 },
    ]);
    expect(routeIndex).toBeDefined();

    const narrowCrossingPolygon = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [8.98, 49.0],
                [9.02, 49.0],
                [9.02, 51.0],
                [8.98, 51.0],
                [8.98, 49.0],
              ],
            ],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(narrowCrossingPolygon, routeIndex!, 1)).toBe(true);
  });

  it("guards against deeply nested GeometryCollection payloads without stack overflow", () => {
    let nested: Record<string, unknown> = {
      type: "Point",
      coordinates: [9.0, 50.0],
    };
    for (let i = 0; i < 50; i += 1) {
      nested = { type: "GeometryCollection", geometries: [nested] };
    }

    const parsed = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: nested }],
    });
    expect(parsed.points).toEqual([]);
  });

  it("computes closed-ring centroids without double-counting the closing vertex", () => {
    const centroid = computeRingCentroid([
      { lat: 0, lon: 0 },
      { lat: 0, lon: 10 },
      { lat: 10, lon: 10 },
      { lat: 10, lon: 0 },
      { lat: 0, lon: 0 },
    ]);
    expect(centroid).toEqual({ lat: 5, lon: 5 });
  });

  it("filters invalid coordinates when building a route spatial index", () => {
    const routeIndex = prepareRouteSpatialIndex([
      { lat: Number.NaN, lon: 9.0 },
      { lat: 50.0, lon: 9.0 },
      { lat: 999, lon: 9.0 },
    ]);
    expect(routeIndex).toBeDefined();
    expect(routeIndex!.checkPoints).toEqual([{ lat: 50.0, lon: 9.0 }]);
    expect(routeIndex!.distanceTo({ lat: 50.0, lon: 9.0 })).toBe(0);
  });
});
