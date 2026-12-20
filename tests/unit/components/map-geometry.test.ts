import { describe, expect, it } from "vitest";
import {
  createDestinationSquareImage,
  GERMANY_OVERVIEW_CAMERA,
  prepareMapPlan,
  SINGLE_POINT_FOCUS_ZOOM,
} from "@/components/map-geometry";
import { createEmptyAutobahnFeed } from "@/modules/autobahn-feed/types";
import { createSampleCorridorResponse, createSampleTripResponse } from "./test-helpers";

describe("map-geometry pure projections (#89)", () => {
  it("returns empty GeoJSON and Germany overview camera when plan is null", () => {
    const prepared = prepareMapPlan(null);

    expect(prepared.route.features).toHaveLength(0);
    expect(prepared.endpoints.features).toHaveLength(0);
    expect(prepared.camera).toEqual({
      kind: "center",
      center: [...GERMANY_OVERVIEW_CAMERA.center],
      zoom: GERMANY_OVERVIEW_CAMERA.zoom,
    });
  });

  it("filters invalid Trip coordinates, builds route LineString and endpoints, and computes bounds", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 412,
        durationMinutes: 250,
        origin: {
          label: "München",
          point: { lat: 48.1351, lon: 11.582 },
        },
        destination: {
          label: "Frankfurt am Main",
          point: { lat: 50.1109, lon: 8.6821 },
        },
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: Number.NaN, lon: 10.5 },
          { lat: 95, lon: 10.2 },
          { lat: 49.4521, lon: 11.0767 },
          { lat: 49.8, lon: 200 },
          { lat: 50.1109, lon: 8.6821 },
        ],
        autobahnIds: ["A9", "A3"],
        waypoints: [],
        statesCrossed: ["BY", "HE"],
      },
    });

    const prepared = prepareMapPlan(tripPlan);

    expect(prepared.route.features).toHaveLength(1);
    expect(prepared.route.features[0]?.geometry.coordinates).toEqual([
      [11.582, 48.1351],
      [11.0767, 49.4521],
      [8.6821, 50.1109],
    ]);

    expect(prepared.endpoints.features).toEqual([
      {
        type: "Feature",
        properties: { role: "origin" },
        geometry: { type: "Point", coordinates: [11.582, 48.1351] },
      },
      {
        type: "Feature",
        properties: { role: "destination" },
        geometry: { type: "Point", coordinates: [8.6821, 50.1109] },
      },
    ]);

    expect(prepared.camera).toEqual({
      kind: "bounds",
      bounds: [
        [8.6821, 48.1351],
        [11.582, 50.1109],
      ],
    });
  });

  it("falls back to first and last valid geometry points when explicit origin/destination are omitted", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 118,
        durationMinutes: 95,
        geometry: [
          { lat: 50.05, lon: 8.57 },
          { lat: 49.77, lon: 9.94 },
        ],
        autobahnIds: ["A3"],
        waypoints: [],
        statesCrossed: ["HE", "BY"],
      },
    });

    const prepared = prepareMapPlan(tripPlan);

    expect(
      prepared.endpoints.features.map((f) => [f.properties.role, f.geometry.coordinates]),
    ).toEqual([
      ["origin", [8.57, 50.05]],
      ["destination", [9.94, 49.77]],
    ]);
  });

  it("omits route polyline in Corridor Mode and frames active markers while ignoring parking, inactive stops, and invalid coordinates", () => {
    const multiPointCorridor = createSampleCorridorResponse({
      autobahn: {
        roadsQueried: ["A3"],
        closures: [
          {
            id: "cl-1",
            roadId: "A3",
            kind: "closure",
            title: "Closure near Frankfurt",
            description: [],
            point: { lat: 50.05, lon: 8.57 },
            isBlocked: true,
          },
          {
            id: "cl-invalid",
            roadId: "A3",
            kind: "closure",
            title: "Bad coordinate closure",
            description: [],
            point: { lat: 999, lon: -999 },
            isBlocked: true,
          },
        ],
        warnings: [],
        roadworks: [],
        parking: [
          {
            id: "pk-far",
            roadId: "A3",
            kind: "parking",
            title: "Far parking",
            description: [],
            point: { lat: 47.0, lon: 15.0 },
            isBlocked: false,
          },
        ],
        evStations: [],
        degradedSources: [],
      },
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [
          {
            id: "fuel-inactive",
            name: "Inactive fuel",
            brand: "Test",
            street: "",
            place: "",
            postCode: "",
            point: { lat: 54.0, lon: 6.0 },
            priceEur: 1.7,
            fuelType: "diesel",
            isOpen: true,
            distanceFromRouteKm: 0,
            routeProgressKm: 0,
          },
        ],
        evStops: [
          {
            id: "ev-1",
            roadId: "A3",
            title: "Fast charger Würzburg",
            description: [],
            point: { lat: 49.77, lon: 9.94 },
            maxPowerKw: 300,
            distanceFromRouteKm: 0,
            routeProgressKm: 0,
          },
        ],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [
          {
            waypointIndex: 0,
            point: { lat: 49.45, lon: 11.08 },
            etaIso: "2026-11-15T15:30:00Z",
            temperatureC: 7,
            precipitationMm: 0,
            windSpeedKmh: 20,
            visibilityM: 10000,
            condition: "cloudy",
            icon: "cloudy",
            hazards: [],
          },
        ],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "high", reasons: ["closures_active"] },
        degradedSources: [],
      },
    });

    const prepared = prepareMapPlan(multiPointCorridor);

    expect(prepared.route.features).toHaveLength(0);
    expect(prepared.endpoints.features).toHaveLength(0);
    expect(prepared.camera).toEqual({
      kind: "bounds",
      bounds: [
        [8.57, 49.45],
        [11.08, 50.05],
      ],
    });
  });

  it("centers a single-point Corridor plan without over-zooming while ignoring corrupt coordinates", () => {
    const singlePointCorridor = createSampleCorridorResponse({
      autobahn: {
        ...createEmptyAutobahnFeed({ roadsQueried: ["A3"] }),
        warnings: [
          {
            id: "wa-only",
            roadId: "A3",
            kind: "warning",
            title: "Debris near Aschaffenburg",
            description: [],
            point: { lat: 49.97, lon: 9.15 },
            isBlocked: false,
          },
          {
            id: "wa-bad",
            roadId: "A3",
            kind: "warning",
            title: "Corrupt coord",
            description: [],
            point: { lat: Number.POSITIVE_INFINITY, lon: 9.2 },
            isBlocked: false,
          },
        ],
      },
    });

    const prepared = prepareMapPlan(singlePointCorridor);

    expect(prepared.route.features).toHaveLength(0);
    expect(prepared.camera).toEqual({
      kind: "center",
      center: [9.15, 49.97],
      zoom: SINGLE_POINT_FOCUS_ZOOM,
    });
  });

  it("falls back to Germany overview camera for an empty Corridor plan", () => {
    const emptyCorridor = createSampleCorridorResponse({
      autobahn: createEmptyAutobahnFeed({ roadsQueried: ["A99"] }),
    });

    const prepared = prepareMapPlan(emptyCorridor);

    expect(prepared.route.features).toHaveLength(0);
    expect(prepared.camera).toEqual({
      kind: "center",
      center: [...GERMANY_OVERVIEW_CAMERA.center],
      zoom: GERMANY_OVERVIEW_CAMERA.zoom,
    });
  });

  it("generates a crisp monochrome destination square sprite with a white outer halo and black inner fill", () => {
    const square = createDestinationSquareImage();

    expect(square.width).toBe(square.height);
    expect(square.width).toBeGreaterThanOrEqual(16);
    expect(square.data.length).toBe(square.width * square.height * 4);

    // Top-left corner pixel is opaque white halo
    expect([square.data[0], square.data[1], square.data[2], square.data[3]]).toEqual([
      255, 255, 255, 255,
    ]);

    // Center pixel is opaque black square fill
    const centerIdx =
      (Math.floor(square.height / 2) * square.width + Math.floor(square.width / 2)) * 4;
    expect([
      square.data[centerIdx],
      square.data[centerIdx + 1],
      square.data[centerIdx + 2],
      square.data[centerIdx + 3],
    ]).toEqual([0, 0, 0, 255]);
  });
});
