// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StrictMode, act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/i18n/provider";
import { createEmptyAutobahnFeed } from "@/modules/autobahn-feed/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import { createMapLibreMockState, createMockMapInstance } from "./maplibre-mock";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleCorridorResponse,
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

function mockElementDimensions(element: Element, width: number, height: number): void {
  Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: height });
}

describe("AutobahnMap via AppShell seam (#89)", () => {
  const harness = createComponentTestHarness();
  let container: HTMLDivElement;
  let resizeCallbacks: Array<() => void>;
  let disconnectSpy: ReturnType<typeof vi.fn>;
  let resizeObserveError: Error | null;

  beforeEach(() => {
    harness.setup();
    container = harness.container;
    getMapLibreMockState().reset();
    resizeCallbacks = [];
    disconnectSpy = vi.fn();
    resizeObserveError = null;

    class MockResizeObserver {
      private readonly callback: () => void;

      constructor(callback: ResizeObserverCallback) {
        this.callback = () => callback([], this as unknown as ResizeObserver);
      }

      observe() {
        if (resizeObserveError) {
          throw resizeObserveError;
        }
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
    const mockState = getMapLibreMockState();
    const element = (
      <I18nProvider>
        <AppShell />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(mockState.instances).toHaveLength(0);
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

    expect(mockState.instances).toHaveLength(1);
    const map = mockState.instances[0]!;
    expect(map.options.style).toBe("https://tiles.openfreemap.org/styles/positron");
    expect(String(map.options.style)).not.toMatch(/token|key=/i);
    expect(map.options.attributionControl).not.toBe(false);
    expect(map.options.container).toBeInstanceOf(HTMLElement);
    expect(map.listeners.get("error")?.size).toBe(1);

    // ResizeObserver triggers map.resize() on container layout changes
    expect(resizeCallbacks.length).toBeGreaterThanOrEqual(1);
    act(() => {
      for (const cb of resizeCallbacks) {
        cb();
      }
    });
    expect(map.resize).toHaveBeenCalledTimes(1);

    // Unmount cleans up MapLibre instance, listeners, and ResizeObserver
    harness.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(map.listeners.get("load")?.size ?? 0).toBe(0);
    expect(map.listeners.get("error")?.size ?? 0).toBe(0);
    expect(disconnectSpy).toHaveBeenCalled();

    // React Strict Mode double-mount/unmount never leaks map instances
    mockState.instances = [];
    harness.render(
      <StrictMode>
        <AppShell />
      </StrictMode>,
    );
    await flushAsyncImports();

    const activeMaps = mockState.instances.filter((instance) => !instance.removed);
    expect(activeMaps).toHaveLength(1);

    harness.unmount();
    expect(mockState.instances.every((instance) => instance.removed)).toBe(true);
  });

  it("preserves AppShell custom renderMap override without initializing MapLibre", async () => {
    const mockState = getMapLibreMockState();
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
    expect(mockState.instances).toHaveLength(0);
  });

  it("renders Trip Mode monochrome route polyline, origin circle and destination square endpoints, filters invalid coordinates, and auto-fits camera bounds", async () => {
    const mockState = getMapLibreMockState();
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

    expect(mockState.instances).toHaveLength(1);
    const map = mockState.instances[0]!;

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

  it("clamps fitBounds padding for narrow containers and reserves mobile bottom-sheet clearance for routes and controls", async () => {
    const mockState = getMapLibreMockState();
    const tripPlan = createSampleTripResponse();

    // 1. Narrow non-zero desktop container clamps horizontal and vertical padding safely
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        media: "",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const narrowCanvas = container.querySelector('[data-map-canvas="true"]')!;
    mockElementDimensions(narrowCanvas, 100, 140);

    const desktopMap = mockState.instances[0]!;
    act(() => {
      desktopMap.emit("load");
    });

    const narrowPadding = (
      desktopMap.fitBounds.mock.calls[0]?.[1] as {
        padding: { top: number; right: number; bottom: number; left: number };
      }
    ).padding;
    expect(narrowPadding.left).toBe(30);
    expect(narrowPadding.right).toBe(30);
    expect(narrowPadding.left + narrowPadding.right).toBeLessThanOrEqual(100 - 40);
    expect(narrowPadding.top + narrowPadding.bottom).toBeLessThanOrEqual(140 - 40);
    expect(narrowPadding.top).toBeGreaterThan(0);
    expect(narrowPadding.bottom).toBeGreaterThan(0);

    // 2. Mobile viewport (< 1024px) reserves bottom clearance above collapsed bottom sheet
    harness.unmount();
    mockState.reset();

    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const mobileCanvas = container.querySelector('[data-map-canvas="true"]')!;
    mockElementDimensions(mobileCanvas, 390, 640);

    const mobileMap = mockState.instances[0]!;
    act(() => {
      mobileMap.emit("load");
    });

    const mobilePadding = (
      mobileMap.fitBounds.mock.calls[0]?.[1] as {
        padding: { top: number; right: number; bottom: number; left: number };
      }
    ).padding;
    expect(mobilePadding.bottom).toBe(172);
    expect(mobilePadding.top).toBe(88);
    expect(mobilePadding.left).toBe(48);
    expect(mobilePadding.right).toBe(48);

    // 3. Global stylesheet offsets MapLibre bottom controls above collapsed mobile sheet (< 1024px)
    const globalsCss = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(globalsCss).toContain("@media (max-width: 1023px)");
    expect(globalsCss).toContain('[data-map-canvas="true"] .maplibregl-ctrl-bottom-right');
    expect(globalsCss).toContain("bottom: 116px;");
  });

  it("omits synthetic route polyline in Corridor Mode and frames multi-point bounds, single-point center, and empty Germany overview while ignoring invalid coordinates", async () => {
    const mockState = getMapLibreMockState();

    // 1. Multi-point Corridor plan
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

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: multiPointCorridor }} />,
    );
    await flushAsyncImports();

    const multiMap = mockState.instances[0]!;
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
    mockState.instances = [];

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

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: singlePointCorridor }} />,
    );
    await flushAsyncImports();

    const singleMap = mockState.instances[0]!;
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
    mockState.instances = [];

    const emptyCorridor = createSampleCorridorResponse({
      autobahn: createEmptyAutobahnFeed({ roadsQueried: ["A99"] }),
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyCorridor }} />);
    await flushAsyncImports();

    const emptyMap = mockState.instances[0]!;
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

  it("handles idle, loading, ready, ready->loading preservation, and ready->error Germany reset without unmounting the map canvas and translates overlays live between EN and DE", async () => {
    const mockState = getMapLibreMockState();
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

    expect(mockState.instances).toHaveLength(1);
    const map = mockState.instances[0]!;
    const canvasEl = container.querySelector('[data-map-canvas="true"]');
    expect(canvasEl).not.toBeNull();

    act(() => {
      map.emit("load");
    });

    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    // 1. Idle state: non-blocking empty prompt shown, no spurious overview animation
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );
    expect(map.easeTo).not.toHaveBeenCalled();

    // 2. Loading state: floating role="status" pill shown without unmounting canvas
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Loading interactive map…",
    );
    expect(mockState.instances).toHaveLength(1);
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
    expect(mockState.instances).toHaveLength(1);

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
      (map.sources.get("autobahn-route-endpoints")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(2);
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
    expect(mockState.instances).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();

    // 4. Ready -> Loading transition preserves existing route and endpoints until request resolves or fails
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Loading interactive map…",
    );
    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(
      (map.sources.get("autobahn-route-endpoints")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(2);
    expect(map.easeTo).not.toHaveBeenCalled();

    // 5. Loading -> Error clears route/endpoints and resets camera to Germany overview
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
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    const resetCamera = map.easeTo.mock.calls[0]?.[0] as {
      center: [number, number];
      zoom: number;
    };
    expect(resetCamera.center[0]).toBeCloseTo(10.4515, 2);
    expect(resetCamera.center[1]).toBeCloseTo(51.1657, 2);
    expect(resetCamera.zoom).toBe(5.5);

    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );
    expect(mapRegion()?.textContent).not.toContain("Active route loaded");
    expect(mockState.instances).toHaveLength(1);
    expect(map.remove).not.toHaveBeenCalled();

    // 6. Ready Corridor state: corridorReady announcement in EN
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
    expect(mockState.instances).toHaveLength(1);
  });

  it("degrades calmly into localized EN/DE monochrome fallback without console errors on WebGL failure, pre-load MapLibre error, post-constructor setup failure, and async load failure while absorbing transient post-load errors", async () => {
    const mockState = getMapLibreMockState();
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

    // 1. WebGL / constructor throws -> localized EN/DE fallback, results panel intact
    mockState.shouldThrowOnCreate = true;
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    const fallbackEl = container.querySelector('[data-map-fallback="webgl"]');
    expect(fallbackEl).not.toBeNull();
    expect(fallbackEl?.textContent).toContain("Interactive map unavailable");
    expect(fallbackEl?.textContent).toContain("WebGL is not available in this browser");
    expect(fallbackEl?.textContent).toContain("Active route loaded: 220 km, 2 h 20 min");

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

    // 2. Pre-load MapLibre "error" event (e.g., Positron style fetch fails offline) -> destroys map & shows fallback
    harness.unmount();
    window.localStorage.clear();
    mockState.reset();

    harness.render(<AppShell initialRequestState={{ status: "loading", requestMode: "trip" }} />);
    await flushAsyncImports();

    const failingStyleMap = mockState.instances[0]!;
    act(() => {
      failingStyleMap.emit("error", { error: new Error("Failed to fetch style") });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(failingStyleMap.remove).toHaveBeenCalledTimes(1);
    const preLoadFallback = container.querySelector('[data-map-fallback="webgl"]');
    expect(preLoadFallback).not.toBeNull();
    expect(preLoadFallback?.textContent).toContain("Interactive map unavailable");
    // Loading copy inside fallback card is request-scoped rather than contradicting "map unavailable"
    expect(preLoadFallback?.textContent).toContain("Planning trip…");
    expect(preLoadFallback?.textContent).not.toContain("Loading interactive map…");

    // 3. Post-load transient MapLibre "error" event (e.g., single tile timeout) -> absorbed silently, live map stays up
    harness.unmount();
    mockState.reset();

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const liveMap = mockState.instances[0]!;
    act(() => {
      liveMap.emit("load");
      liveMap.emit("error", { error: new Error("Transient tile 503") });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(liveMap.remove).not.toHaveBeenCalled();
    expect(container.querySelector('[data-map-fallback="webgl"]')).toBeNull();
    expect(container.querySelector('[data-map-canvas="true"]')).not.toBeNull();

    // 4. Post-constructor setup failure (ResizeObserver.observe throws) -> cleans up created map & switches to fallback
    harness.unmount();
    mockState.reset();
    resizeObserveError = new Error("ResizeObserver failure");

    harness.render(<AppShell />);
    await flushAsyncImports();

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(mockState.instances).toHaveLength(1);
    expect(mockState.instances[0]?.remove).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-map-fallback="webgl"]')).not.toBeNull();
    resizeObserveError = null;

    // 5. Async load-time layer setup failure -> cleans up map & switches to fallback without console error
    harness.unmount();
    mockState.reset();
    mockState.configureInstance = (instance) => {
      instance.addLayer.mockImplementation(() => {
        throw new Error("WebGL shader compile failed");
      });
    };

    harness.render(<AppShell />);
    await flushAsyncImports();

    const brokenLayerMap = mockState.instances[0]!;
    act(() => {
      brokenLayerMap.emit("load");
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(brokenLayerMap.remove).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-map-fallback="webgl"]')).not.toBeNull();
  });

  it("respects prefers-reduced-motion by disabling camera animation duration", async () => {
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

    const tripPlan = createSampleTripResponse();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("load");
    });

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const fitOptions = map.fitBounds.mock.calls[0]?.[1] as { duration: number };
    expect(fitOptions.duration).toBe(0);
  });
});
