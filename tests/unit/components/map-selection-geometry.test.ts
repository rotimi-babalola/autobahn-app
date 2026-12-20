import { describe, expect, it } from "vitest";
import {
  buildFocusedMarkerFeatureCollection,
  buildSelectedRouteSegment,
  FOCUS_MARKER_MIN_ZOOM,
  prepareMapPlan,
} from "@/components/map-geometry";
import {
  getMapLayerForFocusKind,
  isMapFocusKind,
  MAP_CLUSTER_CONFIG,
} from "@/components/map-markers";
import { createSampleCorridorResponse, createSampleTripResponse } from "./test-helpers";

describe("selected route sub-segment and focused marker projections (#91)", () => {
  it("maps every MapFocusKind to its canonical MapLayerKey and validates focus kinds without prototype leakage", () => {
    expect(getMapLayerForFocusKind("closure")).toBe("closures");
    expect(getMapLayerForFocusKind("warning")).toBe("warnings");
    expect(getMapLayerForFocusKind("roadwork")).toBe("roadworks");
    expect(getMapLayerForFocusKind("fuel_stop")).toBe("stops");
    expect(getMapLayerForFocusKind("ev_stop")).toBe("stops");
    expect(getMapLayerForFocusKind("weather_segment")).toBe("weather");

    for (const kind of [
      "closure",
      "warning",
      "roadwork",
      "fuel_stop",
      "ev_stop",
      "weather_segment",
    ]) {
      expect(isMapFocusKind(kind)).toBe(true);
    }
    expect(isMapFocusKind("parking")).toBe(false);
    expect(isMapFocusKind("toString")).toBe(false);
    expect(isMapFocusKind("__proto__")).toBe(false);
    expect(isMapFocusKind("")).toBe(false);
    expect(isMapFocusKind(null)).toBe(false);
    expect(isMapFocusKind(42)).toBe(false);
  });

  it("keeps FOCUS_MARKER_MIN_ZOOM strictly above MAP_CLUSTER_CONFIG.maxZoom so focused markers always uncluster", () => {
    expect(FOCUS_MARKER_MIN_ZOOM).toBeGreaterThan(MAP_CLUSTER_CONFIG.maxZoom);
    expect(FOCUS_MARKER_MIN_ZOOM).toBe(MAP_CLUSTER_CONFIG.maxZoom + 1);
  });

  it("caches routePolyline once on PreparedMapPlan for Trip Mode and reuses it identically in buildSelectedRouteSegment", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 412,
        durationMinutes: 250,
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: 49.4521, lon: 11.0767 },
          { lat: 50.1109, lon: 8.6821 },
        ],
        autobahnIds: ["A9", "A3"],
        waypoints: [],
        statesCrossed: ["BY", "HE"],
      },
    });

    const preparedTrip = prepareMapPlan(tripPlan);
    expect(preparedTrip.routePolyline).not.toBeNull();
    expect(preparedTrip.routePolyline!.totalLengthKm).toBeGreaterThan(0);

    const target = {
      kind: "fuel_stop" as const,
      id: "fuel-1",
      point: { lat: 49.4521, lon: 11.0767 },
    };
    expect(buildSelectedRouteSegment(tripPlan, target, preparedTrip.routePolyline)).toEqual(
      buildSelectedRouteSegment(tripPlan, target),
    );

    expect(prepareMapPlan(createSampleCorridorResponse()).routePolyline).toBeNull();
    expect(prepareMapPlan(null).routePolyline).toBeNull();
  });

  it("does not silently coerce empty or whitespace weather_segment IDs to waypoint 0", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 300,
        durationMinutes: 180,
        geometry: [
          { lat: 48.0, lon: 11.0 },
          { lat: 49.0, lon: 10.0 },
          { lat: 50.0, lon: 9.0 },
        ],
        autobahnIds: ["A9", "A3"],
        waypoints: [
          {
            point: { lat: 48.0, lon: 11.0 },
            distanceFromStartKm: 0,
            etaIso: "2026-11-15T14:30:00Z",
          },
          {
            point: { lat: 49.0, lon: 10.0 },
            distanceFromStartKm: 133,
            etaIso: "2026-11-15T16:00:00Z",
          },
        ],
        statesCrossed: ["BY", "HE"],
      },
    });

    expect(
      buildSelectedRouteSegment(tripPlan, {
        kind: "weather_segment",
        id: "",
        point: { lat: 48.0, lon: 11.0 },
      }).features,
    ).toHaveLength(0);
    expect(
      buildSelectedRouteSegment(tripPlan, {
        kind: "weather_segment",
        id: "   ",
        point: { lat: 48.0, lon: 11.0 },
      }).features,
    ).toHaveLength(0);
    expect(
      buildSelectedRouteSegment(tripPlan, {
        kind: "weather_segment",
        id: "invalid",
        point: { lat: 48.0, lon: 11.0 },
      }).features,
    ).toHaveLength(0);
  });

  it("builds a bounded Trip Mode polyline slice around a projected stop or road event and returns empty in Corridor Mode or when unfocused", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 412,
        durationMinutes: 250,
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: 48.76, lon: 11.42 },
          { lat: 49.4521, lon: 11.0767 },
          { lat: 49.77, lon: 9.94 },
          { lat: 50.1109, lon: 8.6821 },
        ],
        autobahnIds: ["A9", "A3"],
        waypoints: [],
        statesCrossed: ["BY", "HE"],
      },
    });

    expect(buildSelectedRouteSegment(null, null).features).toHaveLength(0);
    expect(buildSelectedRouteSegment(tripPlan, null).features).toHaveLength(0);

    const stopSlice = buildSelectedRouteSegment(tripPlan, {
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 49.4521, lon: 11.0767 },
    });
    expect(stopSlice.features).toHaveLength(1);
    const coords = stopSlice.features[0]!.geometry.coordinates;
    expect(coords.length).toBeGreaterThanOrEqual(2);
    // Bounded sub-segment must NOT span the full origin-to-destination route
    expect(coords[0]).not.toEqual([11.582, 48.1351]);
    expect(coords.at(-1)).not.toEqual([8.6821, 50.1109]);

    // Corridor mode never produces a synthetic route segment
    const corridorPlan = createSampleCorridorResponse();
    expect(
      buildSelectedRouteSegment(corridorPlan, {
        kind: "closure",
        id: "cl-1",
        point: { lat: 50.05, lon: 8.57 },
      }).features,
    ).toHaveLength(0);
  });

  it("uses adjacent waypoint slices for weather_segment targets in Trip Mode", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 300,
        durationMinutes: 180,
        geometry: [
          { lat: 48.0, lon: 11.0 },
          { lat: 49.0, lon: 10.0 },
          { lat: 50.0, lon: 9.0 },
        ],
        autobahnIds: ["A9", "A3"],
        waypoints: [
          {
            point: { lat: 48.0, lon: 11.0 },
            distanceFromStartKm: 0,
            etaIso: "2026-11-15T14:30:00Z",
          },
          {
            point: { lat: 49.0, lon: 10.0 },
            distanceFromStartKm: 133,
            etaIso: "2026-11-15T16:00:00Z",
          },
          {
            point: { lat: 50.0, lon: 9.0 },
            distanceFromStartKm: 266,
            etaIso: "2026-11-15T17:30:00Z",
          },
        ],
        statesCrossed: ["BY", "HE"],
      },
      intelligence: {
        weatherAlongRoute: [
          {
            waypointIndex: 0,
            point: { lat: 48.0, lon: 11.0 },
            etaIso: "2026-11-15T14:30:00Z",
            temperatureC: 6,
            precipitationMm: 0,
            windSpeedKmh: 10,
            visibilityM: 10000,
            condition: "cloudy",
            icon: "cloudy",
            hazards: [],
          },
          {
            waypointIndex: 1,
            point: { lat: 49.0, lon: 10.0 },
            etaIso: "2026-11-15T16:00:00Z",
            temperatureC: 3,
            precipitationMm: 5,
            windSpeedKmh: 40,
            visibilityM: 2000,
            condition: "rain",
            icon: "rain",
            hazards: ["heavy_rain"],
          },
          {
            waypointIndex: 2,
            point: { lat: 50.0, lon: 9.0 },
            etaIso: "2026-11-15T17:30:00Z",
            temperatureC: -1,
            precipitationMm: 2,
            windSpeedKmh: 30,
            visibilityM: 800,
            condition: "snow",
            icon: "snow",
            hazards: ["ice_risk"],
          },
        ],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "high", reasons: ["weather_ice_risk"] },
        degradedSources: [],
      },
    });

    const firstSlice = buildSelectedRouteSegment(tripPlan, {
      kind: "weather_segment",
      id: "0",
      point: { lat: 48.0, lon: 11.0 },
    });
    const middleSlice = buildSelectedRouteSegment(tripPlan, {
      kind: "weather_segment",
      id: "1",
      point: { lat: 49.0, lon: 10.0 },
    });
    const lastSlice = buildSelectedRouteSegment(tripPlan, {
      kind: "weather_segment",
      id: "2",
      point: { lat: 50.0, lon: 9.0 },
    });

    expect(firstSlice.features).toHaveLength(1);
    expect(middleSlice.features).toHaveLength(1);
    expect(lastSlice.features).toHaveLength(1);

    // First slice starts at origin and ends before middle waypoint
    expect(firstSlice.features[0]!.geometry.coordinates[0]).toEqual([11.0, 48.0]);
    expect(firstSlice.features[0]!.geometry.coordinates.at(-1)![1]).toBeLessThan(49.0);

    // Middle slice spans around the middle waypoint without covering the full route
    expect(middleSlice.features[0]!.geometry.coordinates[0]![1]).toBeGreaterThan(48.0);
    expect(middleSlice.features[0]!.geometry.coordinates.at(-1)![1]).toBeLessThan(50.0);

    // Last slice ends at destination
    expect(lastSlice.features[0]!.geometry.coordinates.at(-1)).toEqual([9.0, 50.0]);
  });

  it("builds a focused marker Point FeatureCollection for valid targets and empty for null or invalid coordinates", () => {
    expect(buildFocusedMarkerFeatureCollection(null).features).toHaveLength(0);
    expect(
      buildFocusedMarkerFeatureCollection({
        kind: "closure",
        id: "cl-bad",
        point: { lat: Number.NaN, lon: 8.5 },
      }).features,
    ).toHaveLength(0);

    const focused = buildFocusedMarkerFeatureCollection({
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 49.77, lon: 10.47 },
    });
    expect(focused.features).toEqual([
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [10.47, 49.77] },
        properties: { kind: "fuel_stop", id: "fuel-1" },
      },
    ]);
  });
});
