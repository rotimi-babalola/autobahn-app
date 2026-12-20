// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import {
  getMapLayerMapLibreIds,
  MAP_ICON_IDS,
  MAP_LAYER_IDS,
  MAP_LAYER_KEYS,
  MAP_LAYER_SOURCE_IDS,
} from "@/components/map-markers";
import type { TripPlanResponse } from "@/types/trip-plan";
import { createMapLibreMockState, createMockMapInstance } from "./maplibre-mock";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
} from "./test-helpers";

const maplibreMockState = vi.hoisted(() => ({
  state: null as ReturnType<typeof createMapLibreMockState> | null,
}));

function getMapLibreMockState() {
  if (!maplibreMockState.state) {
    maplibreMockState.state = createMapLibreMockState();
  }
  return maplibreMockState.state;
}

vi.mock("maplibre-gl", () => ({
  Map: vi.fn((options: Record<string, unknown>) => {
    const state = getMapLibreMockState();
    if (state.shouldThrowOnCreate) {
      throw state.createError;
    }
    return createMockMapInstance(options, state);
  }),
  NavigationControl: vi.fn((options?: Record<string, unknown>) => ({
    kind: "NavigationControl",
    options,
  })),
}));

async function flushAsyncImports(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function createRichTripPlan(vehicleType: "e10" | "e5" | "diesel" | "ev" = "e10"): TripPlanResponse {
  return createSampleTripResponse({
    route: {
      mode: "trip",
      departureIso: "2026-11-15T14:30:00Z",
      distanceKm: 412,
      durationMinutes: 250,
      origin: { label: "München", point: { lat: 48.1351, lon: 11.582 } },
      destination: { label: "Frankfurt am Main", point: { lat: 50.1109, lon: 8.6821 } },
      geometry: [
        { lat: 48.1351, lon: 11.582 },
        { lat: 49.4521, lon: 11.0767 },
        { lat: 50.1109, lon: 8.6821 },
      ],
      autobahnIds: ["A9", "A3"],
      waypoints: [],
      statesCrossed: ["BY", "HE"],
    },
    autobahn: {
      roadsQueried: ["A9", "A3"],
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
          id: "cl-bad",
          roadId: "A3",
          kind: "closure",
          title: "Invalid coord closure",
          description: [],
          point: { lat: Number.NaN, lon: 8.5 },
          isBlocked: true,
        },
      ],
      warnings: [
        {
          id: "wa-1",
          roadId: "A3",
          kind: "warning",
          title: "Congestion near Aschaffenburg",
          description: [],
          point: { lat: 49.97, lon: 9.15 },
          isBlocked: false,
        },
        {
          id: "wa-2",
          roadId: "A9",
          kind: "warning",
          title: "Debris near Ingolstadt",
          description: [],
          point: { lat: 48.76, lon: 11.42 },
          isBlocked: false,
        },
      ],
      roadworks: [
        {
          id: "rw-1",
          roadId: "A3",
          kind: "roadwork",
          title: "Bridge work Würzburg",
          description: [],
          point: { lat: 49.77, lon: 9.94 },
          isBlocked: false,
        },
        {
          id: "rw-2",
          roadId: "A9",
          kind: "roadwork",
          title: "Resurfacing Nürnberg",
          description: [],
          point: { lat: 49.45, lon: 11.08 },
          isBlocked: false,
        },
        {
          id: "rw-3",
          roadId: "A9",
          kind: "roadwork",
          title: "Lane shift Bayreuth",
          description: [],
          point: { lat: 49.94, lon: 11.58 },
          isBlocked: false,
        },
      ],
      parking: [],
      evStations: [],
      degradedSources: [],
    },
    stops: {
      vehicleType,
      isDemoPrices: false,
      fuelStops: [
        {
          id: "fuel-1",
          name: "Aral Autohof",
          brand: "ARAL",
          street: "Industriestr. 1",
          place: "Geiselwind",
          postCode: "96160",
          point: { lat: 49.77, lon: 10.47 },
          priceEur: 1.719,
          fuelType: vehicleType === "ev" ? "e10" : vehicleType,
          isOpen: true,
          distanceFromRouteKm: 0.9,
          routeProgressKm: 210,
          savingsVsRouteAvgCents: 12,
        },
      ],
      evStops: [
        {
          id: "ev-1",
          roadId: "A3",
          title: "Ionity Geiselwind",
          description: ["350 kW HPC"],
          point: { lat: 49.78, lon: 10.48 },
          maxPowerKw: 350,
          distanceFromRouteKm: 0.2,
          routeProgressKm: 212,
        },
        {
          id: "ev-2",
          roadId: "A9",
          title: "EnBW Nürnberg",
          description: ["300 kW HPC"],
          point: { lat: 49.46, lon: 11.09 },
          maxPowerKw: 300,
          distanceFromRouteKm: 0.3,
          routeProgressKm: 150,
        },
      ],
      degradedSources: [],
    },
    intelligence: {
      weatherAlongRoute: [
        {
          waypointIndex: 0,
          point: { lat: 48.1351, lon: 11.582 },
          etaIso: "2026-11-15T14:30:00Z",
          temperatureC: 6,
          precipitationMm: 0,
          windSpeedKmh: 15,
          visibilityM: 10000,
          condition: "cloudy",
          icon: "cloudy",
          hazards: [],
        },
        {
          waypointIndex: 1,
          point: { lat: 49.4521, lon: 11.0767 },
          etaIso: "2026-11-15T16:00:00Z",
          temperatureC: 3,
          precipitationMm: 8.5,
          windSpeedKmh: 55,
          visibilityM: 1200,
          condition: "rain",
          icon: "rain",
          hazards: ["heavy_rain"],
        },
        {
          waypointIndex: 2,
          point: { lat: 50.1109, lon: 8.6821 },
          etaIso: "2026-11-15T18:30:00Z",
          temperatureC: -1,
          precipitationMm: 2.0,
          windSpeedKmh: 40,
          visibilityM: 900,
          condition: "snow",
          icon: "snow",
          hazards: ["ice_risk"],
        },
      ],
      alerts: [],
      holidayAdvisories: [],
      summary: { overallRisk: "high", reasons: ["closures_active", "weather_ice_risk"] },
      degradedSources: [],
    },
  });
}

describe("Semantic clustered map markers and floating pill layer toggles via AppShell seam (#90)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
    getMapLibreMockState().reset();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    harness.teardown();
  });

  it("registers all five semantic marker sources and layers with exact WCAG AA tokens, native clustering on 4 layers, and unclustered weather", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Verify all 8 semantic icon sprites registered
    for (const iconId of Object.values(MAP_ICON_IDS)) {
      expect(map.images.has(iconId)).toBe(true);
    }

    // Verify clustering configuration per source: clustered on 4 layers, unclustered on weather
    for (const clusteredKey of ["closures", "warnings", "roadworks", "stops"] as const) {
      const source = map.sources.get(MAP_LAYER_SOURCE_IDS[clusteredKey]);
      expect(source).toBeDefined();
      expect(source?.spec.type).toBe("geojson");
      expect(source?.spec.cluster).toBe(true);
    }

    const weatherSource = map.sources.get(MAP_LAYER_SOURCE_IDS.weather);
    expect(weatherSource).toBeDefined();
    expect(weatherSource?.spec.type).toBe("geojson");
    expect(weatherSource?.spec.cluster).not.toBe(true);

    // Verify exact semantic marker and cluster styling tokens
    const expectedClusteredTokens = [
      { key: "closures" as const, fill: "#e11900", ink: "#ffffff" },
      { key: "warnings" as const, fill: "#e05a00", ink: "#ffffff" },
      { key: "roadworks" as const, fill: "#f59e0b", ink: "#000000" },
      { key: "stops" as const, fill: "#05944f", ink: "#ffffff" },
    ];

    for (const { key, fill, ink } of expectedClusteredTokens) {
      const ids = MAP_LAYER_IDS[key];
      const pointLayer = map.layers.get(ids.points) as {
        type: string;
        paint: Record<string, unknown>;
        layout: Record<string, unknown>;
      };
      expect(pointLayer.type).toBe("circle");
      expect(pointLayer.paint["circle-color"]).toBe(fill);
      expect(pointLayer.paint["circle-stroke-color"]).toBe("#ffffff");
      expect(pointLayer.layout.visibility).toBe("visible");

      const clusterLayer = map.layers.get(ids.clusters) as {
        type: string;
        paint: Record<string, unknown>;
        layout: Record<string, unknown>;
      };
      expect(clusterLayer.type).toBe("circle");
      expect(clusterLayer.paint["circle-color"]).toBe(fill);
      expect(clusterLayer.paint["circle-stroke-color"]).toBe("#ffffff");
      expect(clusterLayer.layout.visibility).toBe("visible");

      const clusterCountLayer = map.layers.get(ids.clusterCount) as {
        type: string;
        paint: Record<string, unknown>;
        layout: Record<string, unknown>;
      };
      expect(clusterCountLayer.type).toBe("symbol");
      expect(clusterCountLayer.paint["text-color"]).toBe(ink);
      expect(clusterCountLayer.layout["text-field"]).toEqual(["get", "point_count_abbreviated"]);
      expect(clusterCountLayer.layout.visibility).toBe("visible");
    }

    // Verify weather layer uses high-contrast white surface with #000000 default, #e11900 ice, #e05a00 hazard accents
    const weatherPointLayer = map.layers.get(MAP_LAYER_IDS.weather.points) as {
      type: string;
      paint: Record<string, unknown>;
      layout: Record<string, unknown>;
    };
    expect(weatherPointLayer.type).toBe("circle");
    expect(weatherPointLayer.paint["circle-color"]).toBe("#ffffff");
    expect(weatherPointLayer.paint["circle-stroke-color"]).toEqual([
      "match",
      ["get", "hazardTone"],
      "ice",
      "#e11900",
      "hazard",
      "#e05a00",
      "#000000",
    ]);
    expect(weatherPointLayer.layout.visibility).toBe("visible");

    // Verify live GeoJSON features populated and invalid coords filtered
    const closuresData = map.sources.get(MAP_LAYER_SOURCE_IDS.closures)
      ?.data as GeoJSON.FeatureCollection;
    expect(closuresData.features).toHaveLength(1);
    expect(closuresData.features[0]?.properties?.id).toBe("cl-1");

    const stopsData = map.sources.get(MAP_LAYER_SOURCE_IDS.stops)
      ?.data as GeoJSON.FeatureCollection;
    expect(stopsData.features).toHaveLength(1);
    expect(stopsData.features[0]?.properties?.kind).toBe("fuel_stop");
    expect(stopsData.features[0]?.properties?.id).toBe("fuel-1");

    const weatherData = map.sources.get(MAP_LAYER_SOURCE_IDS.weather)
      ?.data as GeoJSON.FeatureCollection;
    expect(weatherData.features).toHaveLength(3);
  });

  it("switches stops GeoJSON features from fuelStops to evStops when vehicleType is 'ev'", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("ev") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const stopsData = map.sources.get(MAP_LAYER_SOURCE_IDS.stops)
      ?.data as GeoJSON.FeatureCollection;
    expect(stopsData.features).toHaveLength(2);
    expect(stopsData.features.map((f) => [f.properties?.kind, f.properties?.id])).toEqual([
      ["ev_stop", "ev-1"],
      ["ev_stop", "ev-2"],
    ]);
  });

  it("zooms smoothly to cluster expansion zoom when a cluster is clicked, updates hover cursor, and cleans up layer listeners on unmount", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const roadworksSource = map.sources.get(MAP_LAYER_SOURCE_IDS.roadworks)!;
    roadworksSource.getClusterExpansionZoom.mockResolvedValueOnce(12.5);

    // Hover sets pointer cursor and resets on leave
    act(() => {
      map.emitLayerEvent("mouseenter", MAP_LAYER_IDS.roadworks.clusters);
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    act(() => {
      map.emitLayerEvent("mouseleave", MAP_LAYER_IDS.roadworks.clusters);
    });
    expect(map.canvas.style.cursor).toBe("");

    // Clicking a cluster resolves cluster expansion zoom and eases smoothly to cluster coordinates
    map.easeTo.mockClear();
    await act(async () => {
      map.emitLayerEvent("click", MAP_LAYER_IDS.roadworks.clusters, {
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [10.4, 49.6] },
            properties: { cluster_id: 42, point_count: 3 },
          },
        ],
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(roadworksSource.getClusterExpansionZoom).toHaveBeenCalledWith(42);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.4, 49.6],
        zoom: 12.5,
      }),
    );

    // Rejected getClusterExpansionZoom is absorbed cleanly without throwing
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    roadworksSource.getClusterExpansionZoom.mockRejectedValueOnce(new Error("Cluster vanished"));
    map.easeTo.mockClear();
    await act(async () => {
      map.emitLayerEvent("click", MAP_LAYER_IDS.roadworks.clusters, {
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [10.4, 49.6] },
            properties: { cluster_id: 99, point_count: 2 },
          },
        ],
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // Unmount cleans up all cluster click/hover layer listeners
    harness.unmount();
    for (const clusteredKey of ["closures", "warnings", "roadworks", "stops"] as const) {
      const clusterId = MAP_LAYER_IDS[clusteredKey].clusters;
      expect(map.layerListeners.get(`click:${clusterId}`)?.size ?? 0).toBe(0);
      expect(map.layerListeners.get(`mouseenter:${clusterId}`)?.size ?? 0).toBe(0);
      expect(map.layerListeners.get(`mouseleave:${clusterId}`)?.size ?? 0).toBe(0);
    }
  });

  it("respects prefers-reduced-motion when expanding a clicked cluster", async () => {
    const mockState = getMapLibreMockState();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const closuresSource = map.sources.get(MAP_LAYER_SOURCE_IDS.closures)!;
    closuresSource.getClusterExpansionZoom.mockResolvedValueOnce(10);

    map.easeTo.mockClear();
    await act(async () => {
      map.emitLayerEvent("click", MAP_LAYER_IDS.closures.clusters, {
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [8.57, 50.05] },
            properties: { cluster_id: 7, point_count: 4 },
          },
        ],
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [8.57, 50.05],
        zoom: 10,
        duration: 0,
      }),
    );
  });

  it("renders floating 999px pill layer toggles with semantic color dots, tabular counts, ARIA contracts, and polarity-flipped active/inactive tokens", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const group = harness.container.querySelector('[role="group"][aria-label="Map layers"]');
    expect(group).not.toBeNull();
    expect(group?.className).toContain("overflow-x-auto");
    expect(group?.className).toContain("sm:flex-wrap");

    const buttons = Array.from(group?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    expect(buttons).toHaveLength(5);

    const expectedPills = [
      { label: "Closures", count: "1", dotClass: "bg-status-closure" },
      { label: "Warnings", count: "2", dotClass: "bg-status-warning" },
      { label: "Roadworks", count: "3", dotClass: "bg-status-roadwork" },
      { label: "Fuel / EV", count: "1", dotClass: "bg-status-go" },
      { label: "Weather", count: "3", dotClass: "bg-canvas" },
    ];

    for (let i = 0; i < expectedPills.length; i += 1) {
      const btn = buttons[i]!;
      const expected = expectedPills[i]!;

      expect(btn.type).toBe("button");
      expect(btn.getAttribute("aria-pressed")).toBe("true");
      expect(btn.getAttribute("aria-label")).toBe(`Hide ${expected.label} on map`);
      expect(btn.textContent).toContain(expected.label);

      // 999px pill radius, 44px touch target, polarity-flipped active monochrome tokens, Level 3 shadow, focus-visible
      expect(btn.className).toContain("rounded-pill");
      expect(btn.className).toContain("min-h-[44px]");
      expect(btn.className).toContain("bg-uber-black");
      expect(btn.className).toContain("text-canvas");
      expect(btn.className).toContain("shadow-float");
      expect(btn.className).toContain("focus-visible:outline-2");
      expect(btn.className).toContain("focus-visible:outline-uber-black");

      // Decorative semantic dot
      const dot = btn.querySelector('[aria-hidden="true"]');
      expect(dot).not.toBeNull();
      expect(dot?.className).toContain(expected.dotClass);

      // Tabular count badge
      const countBadge = btn.querySelector(".tabular-nums");
      expect(countBadge?.textContent?.trim()).toBe(expected.count);
    }

    // Click Closures pill -> toggles inactive with #ffffff fill, #000000 text, #e2e2e2 border, Level 3 float shadow
    const closuresBtn = buttons[0]!;
    act(() => {
      closuresBtn.click();
    });

    expect(closuresBtn.getAttribute("aria-pressed")).toBe("false");
    expect(closuresBtn.getAttribute("aria-label")).toBe("Show Closures on map");
    expect(closuresBtn.className).toContain("bg-canvas");
    expect(closuresBtn.className).toContain("text-ink");
    expect(closuresBtn.className).toContain("border-surface-pressed");
    expect(closuresBtn.className).toContain("shadow-float");
    expect(closuresBtn.className).not.toContain("bg-uber-black");

    // All MapLibre marker and cluster layers for closures immediately become hidden
    for (const layerId of getMapLayerMapLibreIds("closures")) {
      expect(map.setLayoutProperty).toHaveBeenCalledWith(layerId, "visibility", "none");
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Other layers remain visible
    for (const layerId of getMapLayerMapLibreIds("warnings")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe(
        "visible",
      );
    }

    // Click Closures pill again -> re-enables visibility
    act(() => {
      closuresBtn.click();
    });
    expect(closuresBtn.getAttribute("aria-pressed")).toBe("true");
    expect(closuresBtn.getAttribute("aria-label")).toBe("Hide Closures on map");
    for (const layerId of getMapLayerMapLibreIds("closures")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe(
        "visible",
      );
    }
  });

  it("toggles layers via keyboard Enter and Space while ignoring modified or repeated key events", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const group = harness.container.querySelector('[role="group"][aria-label="Map layers"]')!;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button"));
    const roadworksBtn = buttons[2]!;
    const weatherBtn = buttons[4]!;

    // Enter toggles roadworks off (including cluster and cluster-count layers)
    const enterEvent = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      roadworksBtn.focus();
      roadworksBtn.dispatchEvent(enterEvent);
    });
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(roadworksBtn.getAttribute("aria-pressed")).toBe("false");
    for (const layerId of getMapLayerMapLibreIds("roadworks")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Space toggles weather off (unclustered points & icons)
    const spaceEvent = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      weatherBtn.focus();
      weatherBtn.dispatchEvent(spaceEvent);
    });
    expect(spaceEvent.defaultPrevented).toBe(true);
    expect(weatherBtn.getAttribute("aria-pressed")).toBe("false");
    for (const layerId of getMapLayerMapLibreIds("weather")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Modifier-key and repeat events are ignored
    for (const init of [
      { key: "Enter", altKey: true },
      { key: " ", ctrlKey: true },
      { key: "Enter", metaKey: true },
      { key: " ", repeat: true },
    ]) {
      const ignored = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
      act(() => {
        weatherBtn.dispatchEvent(ignored);
      });
      expect(ignored.defaultPrevented).toBe(false);
      expect(weatherBtn.getAttribute("aria-pressed")).toBe("false");
    }

    // Space again re-enables weather
    act(() => {
      weatherBtn.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
      );
    });
    expect(weatherBtn.getAttribute("aria-pressed")).toBe("true");
    for (const layerId of getMapLayerMapLibreIds("weather")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe(
        "visible",
      );
    }
  });

  it("translates pill labels, accessible labels, and localized count formatting live between EN and DE without resetting active layer visibility states", async () => {
    const mockState = getMapLibreMockState();
    const manyRoadworks = Array.from({ length: 1200 }, (_, idx) => ({
      id: `rw-${idx}`,
      roadId: "A3",
      kind: "roadwork" as const,
      title: `Work ${idx}`,
      description: [],
      point: { lat: 49.5 + idx * 0.0001, lon: 9.5 },
      isBlocked: false,
    }));

    const basePlan = createRichTripPlan("ev");
    const largePlan: TripPlanResponse = {
      ...basePlan,
      autobahn: {
        ...basePlan.autobahn,
        roadworks: manyRoadworks,
      },
    };

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: largePlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const getLayerButtons = () =>
      Array.from(
        harness.container.querySelectorAll<HTMLButtonElement>(
          '[role="group"][aria-label="Map layers"] button, [role="group"][aria-label="Kartenebenen"] button',
        ),
      );

    // Toggle Roadworks (index 2) and Stops (index 3) off in EN
    act(() => {
      getLayerButtons()[2]?.click();
      getLayerButtons()[3]?.click();
    });

    // Verify EN count formatting for 1,200 roadworks and 2 EV stops
    expect(getLayerButtons()[2]?.querySelector(".tabular-nums")?.textContent?.trim()).toBe("1,200");
    expect(getLayerButtons()[3]?.querySelector(".tabular-nums")?.textContent?.trim()).toBe("2");
    expect(getLayerButtons()[2]?.getAttribute("aria-pressed")).toBe("false");
    expect(getLayerButtons()[3]?.getAttribute("aria-pressed")).toBe("false");

    // Switch EN -> DE
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(
      harness.container.querySelector('[role="group"][aria-label="Kartenebenen"]'),
    ).not.toBeNull();

    const deButtons = getLayerButtons();
    expect(deButtons.map((btn) => btn.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      "false",
      "false",
      "true",
    ]);

    expect(deButtons[0]?.textContent).toContain("Sperrungen");
    expect(deButtons[0]?.getAttribute("aria-label")).toBe("Sperrungen auf der Karte ausblenden");
    expect(deButtons[1]?.textContent).toContain("Warnungen");
    expect(deButtons[1]?.getAttribute("aria-label")).toBe("Warnungen auf der Karte ausblenden");
    expect(deButtons[2]?.textContent).toContain("Baustellen");
    expect(deButtons[2]?.getAttribute("aria-label")).toBe("Baustellen auf der Karte anzeigen");
    expect(deButtons[2]?.querySelector(".tabular-nums")?.textContent?.trim()).toBe("1.200");
    expect(deButtons[3]?.textContent).toContain("Tanken & Laden");
    expect(deButtons[3]?.getAttribute("aria-label")).toBe("Tanken & Laden auf der Karte anzeigen");
    expect(deButtons[4]?.textContent).toContain("Wetter");
    expect(deButtons[4]?.getAttribute("aria-label")).toBe("Wetter auf der Karte ausblenden");

    // MapLibre layer visibility remains intact after EN -> DE switch
    for (const layerId of getMapLayerMapLibreIds("roadworks")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }
    for (const layerId of getMapLayerMapLibreIds("stops")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }
    for (const layerId of getMapLayerMapLibreIds("closures")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe(
        "visible",
      );
    }

    // Switch back DE -> EN
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    const enButtons = getLayerButtons();
    expect(enButtons.map((btn) => btn.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      "false",
      "false",
      "true",
    ]);
    expect(enButtons[2]?.querySelector(".tabular-nums")?.textContent?.trim()).toBe("1,200");
  });

  it("applies pre-style-load toggles once style loads and resets marker sources and pill counts on error", async () => {
    const mockState = getMapLibreMockState();
    let deferred = createDeferred<TripPlanResponse>();

    harness.render(
      <AppShell
        renderTripPanel={(controller) => (
          <button
            type="button"
            data-testid="trigger-trip"
            onClick={() => {
              deferred = createDeferred<TripPlanResponse>();
              void controller.runPlanRequest("trip", () => deferred.promise);
            }}
          >
            Trigger
          </button>
        )}
      />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;

    // Toggle Warnings off BEFORE style.load completes
    const warningsBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Warnings on map"]',
    )!;
    act(() => {
      warningsBtn.click();
    });
    expect(warningsBtn.getAttribute("aria-pressed")).toBe("false");

    // Style loads -> Warnings layers initialize directly with visibility: "none"
    act(() => {
      map.emit("style.load");
    });
    for (const layerId of getMapLayerMapLibreIds("warnings")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Load a rich trip plan
    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="trigger-trip"]')?.click();
    });
    await act(async () => {
      deferred.resolve(createRichTripPlan("e10"));
      await deferred.promise;
    });

    const group = harness.container.querySelector('[role="group"][aria-label="Map layers"]')!;
    const getCounts = () =>
      Array.from(group.querySelectorAll(".tabular-nums")).map((el) => el.textContent?.trim());

    expect(getCounts()).toEqual(["1", "2", "3", "1", "3"]);

    // Ready -> Loading keeps existing marker counts until failure
    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="trigger-trip"]')?.click();
    });
    expect(getCounts()).toEqual(["1", "2", "3", "1", "3"]);

    // Loading -> Error clears all 5 marker GeoJSON sources and resets pill counts to 0 while preserving toggle states
    await act(async () => {
      deferred.reject(new Error("Upstream failure"));
      await Promise.resolve();
    });

    expect(getCounts()).toEqual(["0", "0", "0", "0", "0"]);
    for (const key of MAP_LAYER_KEYS) {
      const data = map.sources.get(MAP_LAYER_SOURCE_IDS[key])?.data as GeoJSON.FeatureCollection;
      expect(data.features).toHaveLength(0);
    }
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show Warnings on map"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
  });
});
