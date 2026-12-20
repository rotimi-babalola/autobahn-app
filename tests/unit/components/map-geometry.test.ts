import { describe, expect, it } from "vitest";
import {
  buildFocusedMarkerFeatureCollection,
  buildSelectedRouteSegment,
  FOCUS_MARKER_MIN_ZOOM,
  GERMANY_OVERVIEW_CAMERA,
  prepareMapPlan,
  SINGLE_POINT_FOCUS_ZOOM,
} from "@/components/map-geometry";
import {
  createDestinationSquareImage,
  createMarkerIconImages,
  MAP_ICON_IDS,
} from "@/components/map-icons";
import {
  buildMapMarkerCollections,
  getMapLayerForFocusKind,
  isMapFocusKind,
  MAP_CLUSTER_CONFIG,
  MAP_LAYER_KEYS,
} from "@/components/map-markers";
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

function extractOpaquePixelHexes(image: {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}): Set<string> {
  const colors = new Set<string>();
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] === 255) {
      const hex = `#${image.data[i]!.toString(16).padStart(2, "0")}${image.data[i + 1]!.toString(16).padStart(2, "0")}${image.data[i + 2]!.toString(16).padStart(2, "0")}`;
      colors.add(hex);
    }
  }
  return colors;
}

describe("map-markers pure GeoJSON FeatureCollection builders (#90)", () => {
  it("returns empty FeatureCollections and zero counts across all five MapLayerKey layers when plan is null", () => {
    const built = buildMapMarkerCollections(null);

    expect(MAP_LAYER_KEYS).toEqual(["closures", "warnings", "roadworks", "stops", "weather"]);
    for (const key of MAP_LAYER_KEYS) {
      expect(built.collections[key].type).toBe("FeatureCollection");
      expect(built.collections[key].features).toHaveLength(0);
      expect(built.counts[key]).toBe(0);
    }

    const prepared = prepareMapPlan(null);
    expect(prepared.layerCounts).toEqual({
      closures: 0,
      warnings: 0,
      roadworks: 0,
      stops: 0,
      weather: 0,
    });
  });

  it("builds valid GeoJSON Point features across all five layers, drops invalid coordinates, and classifies weather hazard tones", () => {
    const plan = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3"],
        closures: [
          {
            id: "cl-valid",
            roadId: "A3",
            kind: "closure",
            title: "A3 full closure",
            description: [],
            point: { lat: 50.05, lon: 8.57 },
            isBlocked: true,
          },
          {
            id: "cl-invalid",
            roadId: "A3",
            kind: "closure",
            title: "Corrupt closure",
            description: [],
            point: { lat: Number.NaN, lon: 8.6 },
            isBlocked: true,
          },
        ],
        warnings: [
          {
            id: "wa-valid",
            roadId: "A3",
            kind: "warning",
            title: "Slow traffic",
            description: [],
            point: { lat: 49.9, lon: 9.2 },
            isBlocked: false,
          },
          {
            id: "wa-invalid",
            roadId: "A3",
            kind: "warning",
            title: "Out-of-range warning",
            description: [],
            point: { lat: 91, lon: 9.2 },
            isBlocked: false,
          },
        ],
        roadworks: [
          {
            id: "rw-valid",
            roadId: "A3",
            kind: "roadwork",
            title: "Bridge work",
            description: [],
            point: { lat: 49.8, lon: 9.8 },
            isBlocked: false,
          },
        ],
        parking: [
          {
            id: "pk-ignored",
            roadId: "A3",
            kind: "parking",
            title: "Parking",
            description: [],
            point: { lat: 49.7, lon: 9.9 },
            isBlocked: false,
          },
        ],
        evStations: [],
        degradedSources: [],
      },
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        fuelStops: [
          {
            id: "fuel-1",
            name: "Aral Frankfurt",
            brand: "ARAL",
            street: "Mainzer Landstr.",
            place: "Frankfurt",
            postCode: "60326",
            point: { lat: 50.1, lon: 8.62 },
            priceEur: 1.729,
            fuelType: "e10",
            isOpen: true,
            distanceFromRouteKm: 1.2,
            routeProgressKm: 40,
          },
          {
            id: "fuel-invalid",
            name: "Bad Fuel",
            brand: "TEST",
            street: "",
            place: "",
            postCode: "",
            point: { lat: 50.1, lon: 185 },
            priceEur: 1.65,
            fuelType: "e10",
            isOpen: true,
            distanceFromRouteKm: 1.0,
            routeProgressKm: 45,
          },
        ],
        evStops: [
          {
            id: "ev-unused-for-e10",
            roadId: "A3",
            title: "Ionity A3",
            description: [],
            point: { lat: 49.85, lon: 9.5 },
            maxPowerKw: 350,
            distanceFromRouteKm: 0.2,
            routeProgressKm: 100,
          },
        ],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [
          {
            waypointIndex: 0,
            point: { lat: 50.11, lon: 8.68 },
            etaIso: "2026-11-15T14:30:00Z",
            temperatureC: 8,
            precipitationMm: 0,
            windSpeedKmh: 15,
            visibilityM: 10000,
            condition: "clear",
            icon: "clear",
            hazards: [],
          },
          {
            waypointIndex: 1,
            point: { lat: 49.95, lon: 9.15 },
            etaIso: "2026-11-15T15:30:00Z",
            temperatureC: 5,
            precipitationMm: 9.2,
            windSpeedKmh: 55,
            visibilityM: 2000,
            condition: "rain",
            icon: "rain",
            hazards: ["heavy_rain", "strong_wind"],
          },
          {
            waypointIndex: 2,
            point: { lat: 49.77, lon: 9.94 },
            etaIso: "2026-11-15T16:30:00Z",
            temperatureC: -1,
            precipitationMm: 3,
            windSpeedKmh: 45,
            visibilityM: 800,
            condition: "snow",
            icon: "snow",
            hazards: ["heavy_rain", "ice_risk"],
          },
          {
            waypointIndex: 3,
            point: { lat: Number.POSITIVE_INFINITY, lon: 10.1 },
            etaIso: "2026-11-15T17:30:00Z",
            temperatureC: 2,
            precipitationMm: 0,
            windSpeedKmh: 10,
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

    const prepared = prepareMapPlan(plan);

    expect(prepared.layerCounts).toEqual({
      closures: 1,
      warnings: 1,
      roadworks: 1,
      stops: 1,
      weather: 3,
    });

    expect(prepared.markers.closures.features).toEqual([
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [8.57, 50.05] },
        properties: {
          id: "cl-valid",
          layer: "closures",
          kind: "closure",
          roadId: "A3",
          title: "A3 full closure",
          isBlocked: true,
        },
      },
    ]);

    expect(prepared.markers.warnings.features[0]).toEqual({
      type: "Feature",
      geometry: { type: "Point", coordinates: [9.2, 49.9] },
      properties: {
        id: "wa-valid",
        layer: "warnings",
        kind: "warning",
        roadId: "A3",
        title: "Slow traffic",
        isBlocked: false,
      },
    });

    expect(prepared.markers.roadworks.features[0]).toEqual({
      type: "Feature",
      geometry: { type: "Point", coordinates: [9.8, 49.8] },
      properties: {
        id: "rw-valid",
        layer: "roadworks",
        kind: "roadwork",
        roadId: "A3",
        title: "Bridge work",
        isBlocked: false,
      },
    });

    expect(prepared.markers.stops.features).toEqual([
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [8.62, 50.1] },
        properties: {
          id: "fuel-1",
          layer: "stops",
          kind: "fuel_stop",
          title: "Aral Frankfurt",
          brand: "ARAL",
          priceEur: 1.729,
          isOpen: true,
        },
      },
    ]);

    expect(
      prepared.markers.weather.features.map((f) => ({
        id: f.properties.id,
        coords: f.geometry.coordinates,
        hazardTone: f.properties.hazardTone,
      })),
    ).toEqual([
      { id: "0", coords: [8.68, 50.11], hazardTone: "none" },
      { id: "1", coords: [9.15, 49.95], hazardTone: "hazard" },
      { id: "2", coords: [9.94, 49.77], hazardTone: "ice" },
    ]);
  });

  it("selects evStops when vehicleType is 'ev' and fuelStops for combustion vehicles ('e10', 'e5', 'diesel')", () => {
    const sharedStops = {
      isDemoPrices: false,
      fuelStops: [
        {
          id: "fuel-a",
          name: "Shell A3",
          brand: "Shell",
          street: "",
          place: "Köln",
          postCode: "50667",
          point: { lat: 50.93, lon: 6.96 },
          priceEur: 1.699,
          fuelType: "diesel" as const,
          isOpen: true,
          distanceFromRouteKm: 0.8,
          routeProgressKm: 15,
        },
      ],
      evStops: [
        {
          id: "ev-a",
          roadId: "A3",
          title: "Fastned Raststätte",
          description: ["300 kW HPC"],
          point: { lat: 50.5, lon: 7.4 },
          maxPowerKw: 300,
          distanceFromRouteKm: 0.1,
          routeProgressKm: 60,
        },
        {
          id: "ev-invalid",
          roadId: "A3",
          title: "Invalid EV",
          description: [],
          point: { lat: -95, lon: 7.4 },
          distanceFromRouteKm: 0.1,
          routeProgressKm: 70,
        },
      ],
      degradedSources: [],
    };

    const evPlan = createSampleTripResponse({
      stops: { ...sharedStops, vehicleType: "ev" },
    });
    const evBuilt = buildMapMarkerCollections(evPlan);
    expect(evBuilt.counts.stops).toBe(1);
    expect(evBuilt.collections.stops.features).toEqual([
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [7.4, 50.5] },
        properties: {
          id: "ev-a",
          layer: "stops",
          kind: "ev_stop",
          roadId: "A3",
          title: "Fastned Raststätte",
          maxPowerKw: 300,
        },
      },
    ]);

    for (const fuelVehicle of ["e10", "e5", "diesel"] as const) {
      const fuelPlan = createSampleTripResponse({
        stops: { ...sharedStops, vehicleType: fuelVehicle },
      });
      const fuelBuilt = buildMapMarkerCollections(fuelPlan);
      expect(fuelBuilt.counts.stops).toBe(1);
      expect(fuelBuilt.collections.stops.features[0]?.properties.kind).toBe("fuel_stop");
      expect(fuelBuilt.collections.stops.features[0]?.properties.id).toBe("fuel-a");
    }
  });

  it("generates semantic marker icon RGBA sprites with WCAG AA contrast ink colors", () => {
    const icons = createMarkerIconImages();

    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.closure])).toEqual(new Set(["#ffffff"]));
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.warning])).toEqual(new Set(["#ffffff"]));
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.roadwork])).toEqual(new Set(["#000000"]));
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.fuelStop])).toEqual(new Set(["#ffffff"]));
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.evStop])).toEqual(new Set(["#ffffff"]));
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.weatherNormal])).toEqual(
      new Set(["#000000"]),
    );
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.weatherHazard])).toEqual(
      new Set(["#e05a00"]),
    );
    expect(extractOpaquePixelHexes(icons[MAP_ICON_IDS.weatherIce])).toEqual(new Set(["#e11900"]));
  });
});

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
