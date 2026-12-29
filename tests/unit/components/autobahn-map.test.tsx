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
import { createMapLibreMockState } from "./maplibre-mock";
import { createMapLibreModuleMock, flushAsyncImports, stubMatchMedia } from "./map-test-helpers";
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

vi.mock("maplibre-gl", () => createMapLibreModuleMock(getMapLibreMockState));

function mockElementDimensions(element: Element, width: number, height: number): void {
  Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: height });
}

function createFrankfurtCologneTrip(): TripPlanResponse {
  return createSampleTripResponse({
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

  it("renders SSR and hydrates cleanly, initializes OpenFreeMap Positron post-mount, wires ResizeObserver, and unsubscribes all listeners on unmount", async () => {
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
    expect(mockState.workerUrls).toHaveLength(1);
    expect(mockState.workerUrls[0]).toContain("maplibre-gl-worker.mjs");
    expect(map.workerUrlAtCreate).toBe(mockState.workerUrls[0]);
    expect(map.options.style).toBe("https://tiles.openfreemap.org/styles/positron");
    expect(String(map.options.style)).not.toMatch(/token|key=/i);
    expect(map.options.attributionControl).not.toBe(false);
    expect(map.options.container).toBeInstanceOf(HTMLElement);
    expect(map.listeners.get("error")?.size).toBe(1);
    expect(map.listeners.get("style.load")?.size).toBe(1);
    expect(map.listeners.get("load")?.size).toBe(1);

    expect(resizeCallbacks.length).toBeGreaterThanOrEqual(1);
    act(() => {
      for (const cb of resizeCallbacks) {
        cb();
      }
    });
    expect(map.resize).toHaveBeenCalledTimes(1);

    harness.unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(map.listeners.get("style.load")?.size ?? 0).toBe(0);
    expect(map.listeners.get("load")?.size ?? 0).toBe(0);
    expect(map.listeners.get("error")?.size ?? 0).toBe(0);
    expect(disconnectSpy).toHaveBeenCalled();
  });

  it("does not leak MapLibre instances under React Strict Mode double-mount", async () => {
    const mockState = getMapLibreMockState();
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

  it("initializes route layers and fits camera on style.load and ignores subsequent redundant load events", async () => {
    const mockState = getMapLibreMockState();
    const tripPlan = createSampleTripResponse({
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
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Verify casing sits beneath monochrome stroke with round caps/joins
    const layerOrder = [...map.layers.keys()];
    expect(layerOrder.indexOf("autobahn-route-casing")).toBeGreaterThanOrEqual(0);
    expect(layerOrder.indexOf("autobahn-route-stroke")).toBeGreaterThan(
      layerOrder.indexOf("autobahn-route-casing"),
    );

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

    // Verify monochrome origin circle and destination square layers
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
    expect(map.images.has("autobahn-destination-square")).toBe(true);

    // Camera fits route bounds immediately on style.load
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
    expect(fitOptions.maxZoom).toBeLessThanOrEqual(14);

    // Subsequent "load" event is idempotent (no duplicate setData or fitBounds)
    const routeSource = map.sources.get("autobahn-route")!;
    expect(routeSource.setData).toHaveBeenCalledTimes(1);
    act(() => {
      map.emit("load");
    });
    expect(routeSource.setData).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("skips redundant setData calls on initial idle style.load", async () => {
    const mockState = getMapLibreMockState();
    harness.render(<AppShell />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    expect(map.sources.get("autobahn-route")?.setData).not.toHaveBeenCalled();
    expect(map.sources.get("autobahn-route-endpoints")?.setData).not.toHaveBeenCalled();
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it("clamps fitBounds padding safely for narrow desktop containers", async () => {
    const mockState = getMapLibreMockState();
    stubMatchMedia(() => false);

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createSampleTripResponse() }} />,
    );
    await flushAsyncImports();

    const narrowCanvas = container.querySelector('[data-map-canvas="true"]')!;
    mockElementDimensions(narrowCanvas, 100, 140);

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const padding = (
      map.fitBounds.mock.calls[0]?.[1] as {
        padding: { top: number; right: number; bottom: number; left: number };
      }
    ).padding;
    expect(padding.left).toBe(30);
    expect(padding.right).toBe(30);
    expect(padding.left + padding.right).toBeLessThanOrEqual(100 - 40);
    expect(padding.top + padding.bottom).toBeLessThanOrEqual(140 - 40);
    expect(padding.top).toBeGreaterThan(0);
    expect(padding.bottom).toBeGreaterThan(0);
  });

  it("reserves mobile top-chrome and bottom-sheet clearance for fitBounds padding and MapLibre bottom controls", async () => {
    const mockState = getMapLibreMockState();
    stubMatchMedia((query) => query === "(max-width: 1023px)");

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createSampleTripResponse() }} />,
    );
    await flushAsyncImports();

    const mobileCanvas = container.querySelector('[data-map-canvas="true"]')!;
    mockElementDimensions(mobileCanvas, 390, 640);

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const padding = (
      map.fitBounds.mock.calls[0]?.[1] as {
        padding: { top: number; right: number; bottom: number; left: number };
      }
    ).padding;
    expect(padding).toEqual({ top: 168, right: 48, bottom: 172, left: 48 });

    const globalsCss = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(globalsCss).toMatch(/@media\s*\(\s*max-width:\s*1023px\s*\)/);
    expect(globalsCss).toMatch(
      /\[data-map-canvas="true"\]\s+\.maplibregl-ctrl-bottom-right[\s\S]*bottom:\s*116px/,
    );
  });

  it("renders Corridor Mode without a synthetic polyline and centers single-point or empty corridors calmly", async () => {
    const mockState = getMapLibreMockState();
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
        ],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: singlePointCorridor }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [9.15, 49.97],
        zoom: 11,
      }),
    );
  });

  it("handles idle, loading, ready, ready->loading preservation, and ready->error reset without unmounting the map canvas and translates overlays live between EN and DE", async () => {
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

    const map = mockState.instances[0]!;
    const canvasEl = container.querySelector('[data-map-canvas="true"]');
    expect(canvasEl).not.toBeNull();

    act(() => {
      map.emit("style.load");
    });

    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    // Idle state
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );

    // Loading state + live EN -> DE toggle preserves map instance
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Loading interactive map…",
    );
    expect(container.querySelector('[data-map-canvas="true"]')).toBe(canvasEl);

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(
      container.querySelector('[aria-label="Interaktive Autobahnkarte"] [role="status"]')
        ?.textContent,
    ).toBe("Interaktive Karte wird geladen…");

    // Ready Trip state (DE) -> live toggle back to EN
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
      container.querySelector('[aria-label="Interaktive Autobahnkarte"] [role="status"]')
        ?.textContent,
    ).toBe("Aktive Route geladen: 118 km, 1 Std. 35 Min.");

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Active route loaded: 118 km, 1 h 35 min",
    );

    // Ready -> Loading preserves active route until resolution or failure
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="start-trip"]')?.click();
    });
    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(map.easeTo).not.toHaveBeenCalled();

    // Loading -> Error clears route and resets camera to Germany overview
    await act(async () => {
      deferred.reject(new Error("Upstream failure"));
      await Promise.resolve();
    });

    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.4515, 51.1657],
        zoom: 5.5,
      }),
    );
    expect(mapRegion()?.textContent).not.toContain("Active route loaded");

    // Corridor ready announcement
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
    expect(map.remove).not.toHaveBeenCalled();
  });

  it("degrades into localized EN/DE WebGL fallback when MapLibre constructor throws while keeping results intact", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockState.shouldThrowOnCreate = true;

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createFrankfurtCologneTrip() }} />,
    );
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

  it("absorbs pre-load tile-scoped and source-scoped MapLibre errors without tearing down the map", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createFrankfurtCologneTrip() }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("error", { error: new Error("Tile 503"), tile: { tileID: "6/33/21" } });
      map.emit("error", { error: new Error("Source 429"), sourceId: "openmaptiles" });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(map.remove).not.toHaveBeenCalled();
    expect(container.querySelector("[data-map-fallback]")).toBeNull();
    expect(container.querySelector('[data-map-canvas="true"]')).not.toBeNull();

    // Map still completes style.load and renders route normally
    act(() => {
      map.emit("style.load");
    });
    expect(
      (map.sources.get("autobahn-route")?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("switches to localized style fallback on pre-load style fetch failure", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    harness.render(<AppShell initialRequestState={{ status: "loading", requestMode: "trip" }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("error", { error: new Error("Failed to fetch style") });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(map.remove).toHaveBeenCalledTimes(1);

    const styleFallback = container.querySelector('[data-map-fallback="style"]');
    expect(styleFallback).not.toBeNull();
    expect(styleFallback?.textContent).toContain("Interactive map unavailable");
    expect(styleFallback?.textContent).toContain("The map style could not be loaded right now.");
    expect(styleFallback?.textContent).not.toContain("WebGL is not available");
    expect(styleFallback?.textContent).toContain("Planning trip…");
    expect(styleFallback?.textContent).not.toContain("Loading interactive map…");

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deStyleFallback = container.querySelector('[data-map-fallback="style"]');
    expect(deStyleFallback?.textContent).toContain("Interaktive Karte nicht verfügbar");
    expect(deStyleFallback?.textContent).toContain(
      "Der Kartenstil konnte derzeit nicht geladen werden.",
    );
  });

  it("absorbs transient post-load MapLibre errors without destroying the active map", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createFrankfurtCologneTrip() }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
      map.emit("error", { error: new Error("Transient tile 503") });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(map.remove).not.toHaveBeenCalled();
    expect(container.querySelector("[data-map-fallback]")).toBeNull();
    expect(container.querySelector('[data-map-canvas="true"]')).not.toBeNull();
  });

  it("cleans up the created map and renders fallback when post-constructor setup throws", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    resizeObserveError = new Error("ResizeObserver failure");

    harness.render(<AppShell />);
    await flushAsyncImports();

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(mockState.instances).toHaveLength(1);
    expect(mockState.instances[0]?.remove).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-map-fallback="webgl"]')).not.toBeNull();
  });

  it("cleans up the map and renders fallback when style-load layer setup throws", async () => {
    const mockState = getMapLibreMockState();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockState.configureInstance = (instance) => {
      instance.addLayer.mockImplementation(() => {
        throw new Error("WebGL shader compile failed");
      });
    };

    harness.render(<AppShell />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(map.remove).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-map-fallback="webgl"]')).not.toBeNull();
  });

  it("respects prefers-reduced-motion by disabling camera animation duration", async () => {
    const mockState = getMapLibreMockState();
    stubMatchMedia((query) => query === "(prefers-reduced-motion: reduce)");

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createSampleTripResponse() }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const fitOptions = map.fitBounds.mock.calls[0]?.[1] as { duration: number };
    expect(fitOptions.duration).toBe(0);
  });

  it("omits '0 km' and '0 min' from screen-reader ready announcements for degraded trip routes without computed distance/duration", async () => {
    const degradedTripWithRoads = createSampleTripResponse({
      route: {
        ...createSampleTripResponse().route,
        distanceKm: 0,
        durationMinutes: 0,
        geometry: [],
        autobahnIds: ["A9", "A3", "A7"],
      },
      degradedSources: ["route"],
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: degradedTripWithRoads }} />,
    );
    await flushAsyncImports();

    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');
    expect(mapRegion()?.querySelector('[role="status"]')?.textContent).toBe(
      "Live corridor conditions loaded for A9, A3, A7",
    );
    expect(mapRegion()?.textContent).not.toContain("0 km");
    expect(mapRegion()?.textContent).not.toContain("0 min");

    harness.unmount();
    const degradedTripWithoutRoads = createSampleTripResponse({
      route: {
        ...createSampleTripResponse().route,
        distanceKm: 0,
        durationMinutes: 0,
        geometry: [],
        autobahnIds: [],
      },
      degradedSources: ["route"],
    });
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: degradedTripWithoutRoads }} />,
    );
    await flushAsyncImports();

    expect(mapRegion()?.querySelector('[role="status"]')).toBeNull();
  });
});
