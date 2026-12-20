import { describe, expect, it } from "vitest";
import {
  computeRingCentroid,
  hasUsableGeoJsonGeometry,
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
    expect(prepareRouteSpatialIndex([{ lat: Number.NaN, lon: 9.0 }])).toBeUndefined();
  });

  it("matches Point and MultiPoint warnings within proximity and extracts Bundesland codes from geocode schemes and nested state fields", () => {
    const routeIndex = prepareRouteSpatialIndex([
      { lat: 50.05, lon: 8.57 },
      { lat: 49.76, lon: 9.95 },
    ]);
    expect(routeIndex).toBeDefined();

    const emptyGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [],
    });
    expect(hasUsableGeoJsonGeometry(emptyGeo)).toBe(false);
    expect(matchesRouteSpatially(emptyGeo, routeIndex!)).toBe(false);

    const pointGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {
            description: "Sturmwarnung entlang der A3",
            geocode: [
              { valueName: "ARS", value: "064120000000" },
              { valueName: "AGS", value: "09663000" },
              { valueName: "WARNCELLID", value: "808111000" },
              { valueName: "POSTCODE", value: "09999" },
              "05111000",
              "DE-RP-001",
            ],
            area: [{ region: "Thüringen" }, { areaDesc: "DE-SN-999" }],
          },
          geometry: {
            type: "Point",
            coordinates: [8.6, 50.04],
          },
        },
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "MultiPoint",
            coordinates: [
              [13.4, 52.52],
              [9.94, 49.77],
            ],
          },
        },
      ],
    });

    expect(hasUsableGeoJsonGeometry(pointGeo)).toBe(true);
    expect(pointGeo.description).toBe("Sturmwarnung entlang der A3");
    expect(pointGeo.states).toEqual(
      expect.arrayContaining(["HE", "BY", "BW", "NW", "RP", "TH", "SN"]),
    );
    expect(matchesRouteSpatially(pointGeo, routeIndex!)).toBe(true);

    const farPointGeo = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Point",
            coordinates: [13.405, 52.52],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(farPointGeo, routeIndex!)).toBe(false);
  });

  it("handles dense route polylines (> 120 vertices) and dense warning polygons with coarse-to-exact proximity pruning", () => {
    const denseRoute = Array.from({ length: 140 }, (_, index) => ({
      lat: 48.1 + (index / 139) * 3.0,
      lon: 9.0 + (index / 139) * 1.0,
    }));
    const routeIndex = prepareRouteSpatialIndex(denseRoute);
    expect(routeIndex).toBeDefined();

    const nearPoint = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Point",
            coordinates: [9.5, 49.6],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(nearPoint, routeIndex!)).toBe(true);

    // Dense 100-vertex ring whose expanded bbox overlaps the route while staying > 25 km away
    // exercises coarse-to-exact line pruning inside proximity checks
    const nearBboxRing = Array.from({ length: 100 }, (_, i) => {
      const angle = (i / 100) * Math.PI * 2;
      return [10.6 + Math.cos(angle) * 0.25, 48.2 + Math.sin(angle) * 0.25];
    });
    const nearBboxDensePolygon = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [nearBboxRing],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(nearBboxDensePolygon, routeIndex!, 10)).toBe(false);

    // Collinear touching line segment matches and empty ring centroid returns undefined
    const collinearRoute = prepareRouteSpatialIndex([
      { lat: 50.0, lon: 8.0 },
      { lat: 50.0, lon: 9.0 },
    ]);
    const collinearLine = parseNinaWarningGeoJsonResponse({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: [
              [9.0, 50.0],
              [10.0, 50.0],
            ],
          },
        },
      ],
    });
    expect(matchesRouteSpatially(collinearLine, collinearRoute!, 1)).toBe(true);
    expect(computeRingCentroid([])).toBeUndefined();
  });
});
