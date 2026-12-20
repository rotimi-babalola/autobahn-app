// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleCorridorResponse,
  createSampleTripResponse,
} from "./test-helpers";

interface MockSourceRecord {
  readonly id: string;
  readonly spec: Record<string, unknown>;
  data: unknown;
  setData: ReturnType<typeof vi.fn>;
}

interface MockMapInstance {
  readonly options: Record<string, unknown>;
  readonly sources: Map<string, MockSourceRecord>;
  readonly layers: Map<string, Record<string, unknown>>;
  readonly images: Map<string, { image: unknown; options?: unknown }>;
  readonly controls: Array<{ control: unknown; position?: string }>;
  readonly listeners: Map<string, Set<(...args: unknown[]) => void>>;
  styleLoaded: boolean;
  removed: boolean;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  isStyleLoaded: ReturnType<typeof vi.fn>;
  addControl: ReturnType<typeof vi.fn>;
  addImage: ReturnType<typeof vi.fn>;
  hasImage: ReturnType<typeof vi.fn>;
  addSource: ReturnType<typeof vi.fn>;
  getSource: ReturnType<typeof vi.fn>;
  addLayer: ReturnType<typeof vi.fn>;
  getLayer: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  emit: (event: string, payload?: unknown) => void;
}

const maplibreMockState = vi.hoisted(() => ({
  instances: [] as MockMapInstance[],
  shouldThrowOnCreate: false,
  createError: new Error("Failed to initialize WebGL"),
}));

function createMockMapInstance(options: Record<string, unknown>): MockMapInstance {
  const sources = new Map<string, MockSourceRecord>();
  const layers = new Map<string, Record<string, unknown>>();
  const images = new Map<string, { image: unknown; options?: unknown }>();
  const controls: Array<{ control: unknown; position?: string }> = [];
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const instance: MockMapInstance = {
    options,
    sources,
    layers,
    images,
    controls,
    listeners,
    styleLoaded: false,
    removed: false,
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      bucket.add(handler);
      return instance;
    }),
    off: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(handler);
      return instance;
    }),
    isStyleLoaded: vi.fn(() => instance.styleLoaded),
    addControl: vi.fn((control: unknown, position?: string) => {
      controls.push({ control, position });
      return instance;
    }),
    addImage: vi.fn((id: string, image: unknown, imgOptions?: unknown) => {
      images.set(id, { image, options: imgOptions });
      return instance;
    }),
    hasImage: vi.fn((id: string) => images.has(id)),
    addSource: vi.fn((id: string, spec: Record<string, unknown>) => {
      const record: MockSourceRecord = {
        id,
        spec,
        data: spec.data,
        setData: vi.fn((nextData: unknown) => {
          record.data = nextData;
        }),
      };
      sources.set(id, record);
      return instance;
    }),
    getSource: vi.fn((id: string) => sources.get(id)),
    addLayer: vi.fn((spec: Record<string, unknown>) => {
      if (typeof spec.id === "string") {
        layers.set(spec.id, spec);
      }
      return instance;
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    fitBounds: vi.fn(),
    easeTo: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(() => {
      instance.removed = true;
    }),
    emit: (event: string, payload?: unknown) => {
      if (event === "load") {
        instance.styleLoaded = true;
      }
      for (const handler of [...(listeners.get(event) ?? [])]) {
        handler(payload);
      }
    },
  };

  maplibreMockState.instances.push(instance);
  return instance;
}

vi.mock("maplibre-gl", () => ({
  Map: vi.fn((options: Record<string, unknown>) => {
    if (maplibreMockState.shouldThrowOnCreate) {
      throw maplibreMockState.createError;
    }
    return createMockMapInstance(options);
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

describe("AutobahnMap via AppShell seam (#89)", () => {
  const harness = createComponentTestHarness();
  let container: HTMLDivElement;
  let resizeCallbacks: Array<() => void>;
  let disconnectSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    harness.setup();
    container = harness.container;
    maplibreMockState.instances = [];
    maplibreMockState.shouldThrowOnCreate = false;
    maplibreMockState.createError = new Error("Failed to initialize WebGL");
    resizeCallbacks = [];
    disconnectSpy = vi.fn();

    class MockResizeObserver {
      private readonly callback: () => void;

      constructor(callback: ResizeObserverCallback) {
        this.callback = () => callback([], this as unknown as ResizeObserver);
      }

      observe() {
        resizeCallbacks.push(this.callback);
      }

      unobserve() {}

      disconnect() {
        disconnectSpy();
      }
    }

    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders SSR and hydrates with zero mismatches, initializes token-free OpenFreeMap Positron strictly post-mount, wires ResizeObserver, and cleans up safely under React Strict Mode", async () => {
    const element = (
      <I18nProvider>
        <AppShell />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(maplibreMockState.instances).toHaveLength(0);
    expect(ssrHtml).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );

    container.innerHTML = ssrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });
    await flushAsyncImports();

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();

    expect(maplibreMockState.instances).toHaveLength(1);
    const map = maplibreMockState.instances[0]!;
    expect(map.options.style).toBe("https://tiles.openfreemap.org/styles/positron");
    expect(String(map.options.style)).not.toMatch(/token|key=/i);
    expect(map.options.attributionControl).not.toBe(false);
    expect(map.options.container).toBeInstanceOf(HTMLElement);

    // ResizeObserver triggers map.resize() on container layout changes
    expect(resizeCallbacks.length).toBeGreaterThanOrEqual(1);
    act(() => {
      for (const cb of resizeCallbacks) {
        cb();
      }
    });
    expect(map.resize).toHaveBeenCalledTimes(1);

    // Unmount cleans up MapLibre instance and ResizeObserver
    harness.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).toHaveBeenCalled();

    // React Strict Mode double-mount/unmount never leaks map instances
    maplibreMockState.instances = [];
    harness.render(
      <StrictMode>
        <AppShell />
      </StrictMode>,
    );
    await flushAsyncImports();

    const activeMaps = maplibreMockState.instances.filter((instance) => !instance.removed);
    expect(activeMaps).toHaveLength(1);

    harness.unmount();
    expect(maplibreMockState.instances.every((instance) => instance.removed)).toBe(true);
  });

  it("preserves AppShell custom renderMap override without initializing MapLibre", async () => {
    harness.render(
      <AppShell
        renderMap={({ requestState }) => (
          <div data-testid="custom-map-override">override:{requestState.status}</div>
        )}
      />,
    );
    await flushAsyncImports();

    expect(container.querySelector('[data-testid="custom-map-override"]')?.textContent).toBe(
      "override:idle",
    );
    expect(maplibreMockState.instances).toHaveLength(0);
  });

  it("renders Trip Mode monochrome route polyline, origin circle and destination square endpoints, filters invalid coordinates, and auto-fits camera bounds", async () => {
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

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    expect(maplibreMockState.instances).toHaveLength(1);
    const map = maplibreMockState.instances[0]!;

    act(() => {
      map.emit("load");
    });

    // Verify route GeoJSON filters invalid coordinates cleanly
    const routeSource = map.sources.get("autobahn-route");
    expect(routeSource).toBeDefined();
    const routeData = routeSource?.data as GeoJSON.FeatureCollection<GeoJSON.LineString>;
    expect(routeData.type).toBe("FeatureCollection");
    expect(routeData.features).toHaveLength(1);
    expect(routeData.features[0]?.geometry.type).toBe("LineString");
    expect(routeData.features[0]?.geometry.coordinates).toEqual([
      [11.582, 48.1351],
      [11.0767, 49.4521],
      [8.6821, 50.1109],
    ]);

    // Verify casing (#ffffff, 7-8px, round caps/joins) sits beneath stroke (#000000, 4.5px, round caps/joins)
    const layerOrder = [...map.layers.keys()];
    const casingIndex = layerOrder.indexOf("autobahn-route-casing");
    const strokeIndex = layerOrder.indexOf("autobahn-route-stroke");
    expect(casingIndex).toBeGreaterThanOrEqual(0);
    expect(strokeIndex).toBeGreaterThan(casingIndex);

    const casingLayer = map.layers.get("autobahn-route-casing") as {
      type: string;
      layout: Record<string, unknown>;
      paint: Record<string, unknown>;
    };
    expect(casingLayer.type).toBe("line");
    expect(casingLayer.paint["line-color"]).toBe("#ffffff");
    expect(Number(casingLayer.paint["line-width"])).toBeGreaterThanOrEqual(7);
    expect(Number(casingLayer.paint["line-width"])).toBeLessThanOrEqual(8);
    expect(casingLayer.layout["line-cap"]).toBe("round");
    expect(casingLayer.layout["line-join"]).toBe("round");

    const strokeLayer = map.layers.get("autobahn-route-stroke") as {
      type: string;
      layout: Record<string, unknown>;
      paint: Record<string, unknown>;
    };
    expect(strokeLayer.type).toBe("line");
    expect(strokeLayer.paint["line-color"]).toBe("#000000");
    expect(strokeLayer.paint["line-width"]).toBe(4.5);
    expect(strokeLayer.layout["line-cap"]).toBe("round");
    expect(strokeLayer.layout["line-join"]).toBe("round");

    // Verify monochrome origin circle and destination square endpoints with white halos
    const endpointsSource = map.sources.get("autobahn-route-endpoints");
    expect(endpointsSource).toBeDefined();
    const endpointsData = endpointsSource?.data as GeoJSON.FeatureCollection<
      GeoJSON.Point,
      { role: string }
    >;
    expect(endpointsData.features).toHaveLength(2);
    expect(endpointsData.features[0]?.properties.role).toBe("origin");
    expect(endpointsData.features[0]?.geometry.coordinates).toEqual([11.582, 48.1351]);
    expect(endpointsData.features[1]?.properties.role).toBe("destination");
    expect(endpointsData.features[1]?.geometry.coordinates).toEqual([8.6821, 50.1109]);

    const originLayer = map.layers.get("autobahn-route-origin") as {
      type: string;
      paint: Record<string, unknown>;
    };
    expect(originLayer.type).toBe("circle");
    expect(originLayer.paint["circle-color"]).toBe("#000000");
    expect(originLayer.paint["circle-stroke-color"]).toBe("#ffffff");

    const destinationLayer = map.layers.get("autobahn-route-destination") as {
      type: string;
      layout: Record<string, unknown>;
    };
    expect(destinationLayer.type).toBe("symbol");
    expect(destinationLayer.layout["icon-image"]).toBe("autobahn-destination-square");

    const squareAsset = map.images.get("autobahn-destination-square");
    expect(squareAsset).toBeDefined();
    const squareImage = squareAsset?.image as { width: number; height: number; data: Uint8Array };
    expect(squareImage.width).toBe(squareImage.height);
    expect(squareImage.width).toBeGreaterThanOrEqual(16);
    // Outer corner pixel is white halo (#ffffff), center pixel is black fill (#000000)
    expect([
      squareImage.data[0],
      squareImage.data[1],
      squareImage.data[2],
      squareImage.data[3],
    ]).toEqual([255, 255, 255, 255]);
    const centerIdx =
      (Math.floor(squareImage.height / 2) * squareImage.width + Math.floor(squareImage.width / 2)) *
      4;
    expect([
      squareImage.data[centerIdx],
      squareImage.data[centerIdx + 1],
      squareImage.data[centerIdx + 2],
      squareImage.data[centerIdx + 3],
    ]).toEqual([0, 0, 0, 255]);

    // Verify camera fitBounds called over valid route geometry bounds with comfortable padding
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [bounds, fitOptions] = map.fitBounds.mock.calls[0] as [
      [[number, number], [number, number]],
      { padding: { top: number; right: number; bottom: number; left: number }; maxZoom: number },
    ];
    expect(bounds).toEqual([
      [8.6821, 48.1351],
      [11.582, 50.1109],
    ]);
    expect(fitOptions.padding.top).toBeGreaterThanOrEqual(48);
    expect(fitOptions.padding.right).toBeGreaterThanOrEqual(32);
    expect(fitOptions.padding.bottom).toBeGreaterThanOrEqual(32);
    expect(fitOptions.padding.left).toBeGreaterThanOrEqual(32);
    expect(fitOptions.maxZoom).toBeLessThanOrEqual(14);
  });

  it("omits synthetic route polyline in Corridor Mode and frames multi-point bounds, single-point center, and empty Germany overview while ignoring invalid coordinates", async () => {
    // 1. Multi-point Corridor plan (closures, roadworks, warnings, active EV stops, weather + invalid coords)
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
            // Parking is out-of-scope for map layers and must not distort corridor camera framing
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
            // Inactive stop bucket when vehicleType === "ev"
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

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: multiPointCorridor }} />,
    );
    await flushAsyncImports();

    const multiMap = maplibreMockState.instances[0]!;
    act(() => {
      multiMap.emit("load");
    });

    const multiRouteData = multiMap.sources.get("autobahn-route")
      ?.data as GeoJSON.FeatureCollection<GeoJSON.LineString>;
    const multiEndpointData = multiMap.sources.get("autobahn-route-endpoints")
      ?.data as GeoJSON.FeatureCollection<GeoJSON.Point>;
    expect(multiRouteData.features).toHaveLength(0);
    expect(multiEndpointData.features).toHaveLength(0);

    expect(multiMap.fitBounds).toHaveBeenCalledTimes(1);
    expect(multiMap.fitBounds.mock.calls[0]?.[0]).toEqual([
      [8.57, 49.45],
      [11.08, 50.05],
    ]);

    // 2. Single-point Corridor plan centers sensibly without over-zooming
    harness.unmount();
    maplibreMockState.instances = [];

    const singlePointCorridor = createSampleCorridorResponse({
      autobahn: {
        roadsQueried: ["A3"],
        closures: [],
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
        roadworks: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "low", reasons: ["clear_conditions"] },
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: singlePointCorridor }} />,
    );
    await flushAsyncImports();

    const singleMap = maplibreMockState.instances[0]!;
    act(() => {
      singleMap.emit("load");
    });

    expect(
      (singleMap.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(singleMap.fitBounds).not.toHaveBeenCalled();
    expect(singleMap.easeTo).toHaveBeenCalledTimes(1);
    const singleCamera = singleMap.easeTo.mock.calls[0]?.[0] as {
      center: [number, number];
      zoom: number;
    };
    expect(singleCamera.center).toEqual([9.15, 49.97]);
    expect(singleCamera.zoom).toBeGreaterThanOrEqual(9);
    expect(singleCamera.zoom).toBeLessThanOrEqual(12);

    // 3. Empty Corridor plan falls back calmly to Germany overview
    harness.unmount();
    maplibreMockState.instances = [];

    const emptyCorridor = createSampleCorridorResponse({
      autobahn: {
        roadsQueried: ["A99"],
        closures: [],
        warnings: [],
        roadworks: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      stops: {
        vehicleType: "diesel",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "low", reasons: ["clear_conditions"] },
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyCorridor }} />);
    await flushAsyncImports();

    const emptyMap = maplibreMockState.instances[0]!;
    act(() => {
      emptyMap.emit("load");
    });

    expect(
      (emptyMap.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(emptyMap.fitBounds).not.toHaveBeenCalled();
    expect(emptyMap.easeTo).toHaveBeenCalledTimes(1);
    const overviewCamera = emptyMap.easeTo.mock.calls[0]?.[0] as {
      center: [number, number];
      zoom: number;
    };
    expect(overviewCamera.center[0]).toBeCloseTo(10.4515, 2);
    expect(overviewCamera.center[1]).toBeCloseTo(51.1657, 2);
    expect(overviewCamera.zoom).toBeLessThanOrEqual(6.5);
  });

  it("handles idle, loading, ready, and error transitions without unmounting the map canvas and translates overlays live between EN and DE", async () => {
    let deferred = createDeferred<TripPlanResponse>();

    harness.render(
      <AppShell
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="start-trip"
              onClick={() => {
                deferred = createDeferred<TripPlanResponse>();
                void controller.runPlanRequest("trip", () => deferred.promise);
              }}
            >
              Start trip
            </button>
            <button
              type="button"
              data-testid="start-corridor"
              onClick={() => {
                deferred = createDeferred<TripPlanResponse>();
                void controller.runPlanRequest("corridor", () => deferred.promise);
              }}
            >
              Start corridor
            </button>
          </div>
        )}
      />,
    );
    await flushAsyncImports();

    expect(maplibreMockState.instances).toHaveLength(1);
    const map = maplibreMockState.instances[0]!;
    const canvasEl = container.querySelector('[data-map-canvas="true"]');
    expect(canvasEl).not.toBeNull();

    act(() => {
      map.emit("load");
    });

    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    // 1. Idle state: non-blocking empty prompt shown
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );

    // 2. Loading state: floating role="status" pill shown without unmounting canvas
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    const loadingStatus = mapRegion()?.querySelector('[role="status"]');
    expect(loadingStatus?.textContent).toBe("Loading interactive map…");
    expect(maplibreMockState.instances).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();
    expect(container.querySelector('[data-map-canvas="true"]')).toBe(canvasEl);

    // Live EN -> DE translation while loading preserves map instance
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(
      container.querySelector('[aria-label="Interaktive Autobahnkarte"] [role="status"]')
        ?.textContent,
    ).toBe("Interaktive Karte wird geladen…");
    expect(maplibreMockState.instances).toHaveLength(1);

    // 3. Ready Trip state: route drawn, accessible DE routeReady announcement shown
    await act(async () => {
      deferred.resolve(
        createSampleTripResponse({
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
        }),
      );
      await deferred.promise;
    });

    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(
      container.querySelector('[aria-label="Interaktive Autobahnkarte"] [role="status"]')
        ?.textContent,
    ).toBe("Aktive Route geladen: 118 km, 1 Std. 35 Min.");

    // Switch back to EN while ready: announcement translates immediately without tearing down map
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Active route loaded: 118 km, 1 h 35 min",
    );
    expect(maplibreMockState.instances).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();

    // 4. Error state: clears route/endpoint sources and restores calm empty prompt without unmounting
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    await act(async () => {
      deferred.reject(new Error("Upstream failure"));
      await Promise.resolve();
    });

    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get("autobahn-route-endpoints")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );
    expect(mapRegion()?.textContent).not.toContain("Active route loaded");
    expect(maplibreMockState.instances).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();

    // 5. Ready Corridor state: corridorReady announcement in EN and DE
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-corridor"]')?.click();
    });
    await act(async () => {
      deferred.resolve(createSampleCorridorResponse());
      await deferred.promise;
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Live corridor conditions loaded for A3",
    );
    expect(maplibreMockState.instances).toHaveLength(1);
  });

  it("degrades calmly into localized EN/DE monochrome fallback without console errors when WebGL or MapLibre initialization throws, while keeping trip results intact", async () => {
    maplibreMockState.shouldThrowOnCreate = true;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 220,
        durationMinutes: 140,
        geometry: [
          { lat: 50.1109, lon: 8.6821 },
          { lat: 50.9375, lon: 6.9603 },
        ],
        autobahnIds: ["A3"],
        waypoints: [],
        statesCrossed: ["HE", "RP", "NW"],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    expect(consoleErrorSpy).not.toHaveBeenCalled();

    const fallbackEl = container.querySelector('[data-map-fallback="webgl"]');
    expect(fallbackEl).not.toBeNull();
    expect(fallbackEl?.textContent).toContain("Interactive map unavailable");
    expect(fallbackEl?.textContent).toContain("WebGL is not available in this browser");
    expect(fallbackEl?.textContent).toContain("Active route loaded: 220 km, 2 h 20 min");

    // Trip results panel remains intact and usable alongside the fallback map
    const resultsRegion = container.querySelector('[aria-label="Trip results"]');
    expect(resultsRegion?.textContent).toContain("Route overview");
    expect(resultsRegion?.textContent).toContain("220 km");
    expect(resultsRegion?.textContent).toContain("A3");

    // Live EN -> DE translation updates fallback copy and status announcement
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const deFallback = container.querySelector('[data-map-fallback="webgl"]');
    expect(deFallback?.textContent).toContain("Interaktive Karte nicht verfügbar");
    expect(deFallback?.textContent).toContain("WebGL ist in diesem Browser nicht verfügbar");
    expect(deFallback?.textContent).toContain("Aktive Route geladen: 220 km, 2 Std. 20 Min.");
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("respects prefers-reduced-motion by disabling camera animation duration", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

    const tripPlan = createSampleTripResponse();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const map = maplibreMockState.instances[0]!;
    act(() => {
      map.emit("load");
    });

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const fitOptions = map.fitBounds.mock.calls[0]?.[1] as { duration: number };
    expect(fitOptions.duration).toBe(0);
  });
});
