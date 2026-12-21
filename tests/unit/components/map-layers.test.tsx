// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { MAP_ICON_IDS } from "@/components/map-icons";
import * as mapMarkers from "@/components/map-markers";
import {
  getMapLayerMapLibreIds,
  MAP_LAYER_IDS,
  MAP_LAYER_KEYS,
  MAP_LAYER_SOURCE_IDS,
} from "@/components/map-markers";
import type { TripPlanResponse } from "@/types/trip-plan";
import { createMapLibreMockState } from "./maplibre-mock";
import {
  createMapLibreModuleMock,
  createRichTripPlan,
  flushAsyncImports,
  stubMatchMedia,
} from "./map-test-helpers";
import { createComponentTestHarness, createDeferred } from "./test-helpers";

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

function createMockClusterFeature(
  layerId: string,
  clusterId: number,
  coordinates: [number, number],
  pointCount = 3,
) {
  return {
    type: "Feature" as const,
    layer: { id: layerId },
    geometry: { type: "Point" as const, coordinates },
    properties: { cluster_id: clusterId, point_count: pointCount },
  };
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

  it("registers all five semantic marker sources and layers with exact WCAG AA tokens, native clustering on 4 layers, and unclustered weather in a single projection pass", async () => {
    const mockState = getMapLibreMockState();
    const buildMarkersSpy = vi.spyOn(mapMarkers, "buildMapMarkerCollections");

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // PreparedMapPlan is computed once in AutobahnMap and shared with both toggles and map-engine
    expect(buildMarkersSpy).toHaveBeenCalledTimes(1);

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

  it("zooms smoothly to cluster expansion zoom when a cluster is clicked, manages hover cursor, and cleans up map interaction listeners on unmount", async () => {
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

    const roadworksCluster = createMockClusterFeature(
      MAP_LAYER_IDS.roadworks.clusters,
      42,
      [10.4, 49.6],
      3,
    );

    // Hover over cluster sets pointer cursor; moving off clears it; mouseout also clears it
    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster]);
    act(() => {
      map.emit("mousemove", { point: { x: 120, y: 80 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    map.queryRenderedFeatures.mockReturnValueOnce([]);
    act(() => {
      map.emit("mousemove", { point: { x: 10, y: 10 } });
    });
    expect(map.canvas.style.cursor).toBe("");

    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster]);
    act(() => {
      map.emit("mousemove", { point: { x: 120, y: 80 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");
    act(() => {
      map.emit("mouseout");
    });
    expect(map.canvas.style.cursor).toBe("");

    // Clicking a cluster resolves cluster expansion zoom and eases smoothly to cluster coordinates
    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster]);
    await act(async () => {
      map.emit("click", { point: { x: 120, y: 80 } });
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
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.roadworks.clusters, 99, [10.4, 49.6], 2),
    ]);
    await act(async () => {
      map.emit("click", { point: { x: 120, y: 80 } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // Unmount cleans up all map-level cluster interaction listeners
    harness.unmount();
    expect(map.listeners.get("click")?.size ?? 0).toBe(0);
    expect(map.listeners.get("mousemove")?.size ?? 0).toBe(0);
    expect(map.listeners.get("mouseout")?.size ?? 0).toBe(0);
  });

  it("dispatches overlapping cluster clicks and hover strictly to the topmost visible cluster layer", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const closuresSource = map.sources.get(MAP_LAYER_SOURCE_IDS.closures)!;
    const roadworksSource = map.sources.get(MAP_LAYER_SOURCE_IDS.roadworks)!;
    closuresSource.getClusterExpansionZoom.mockResolvedValueOnce(11.5);
    roadworksSource.getClusterExpansionZoom.mockResolvedValueOnce(12.25);

    const roadworksCluster = createMockClusterFeature(
      MAP_LAYER_IDS.roadworks.clusters,
      10,
      [9.9, 49.7],
      3,
    );
    const closuresCluster = createMockClusterFeature(
      MAP_LAYER_IDS.closures.clusters,
      20,
      [8.57, 50.05],
      2,
    );

    // Moving from overlapping clusters onto another cluster keeps pointer cursor intact
    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster, closuresCluster]);
    act(() => {
      map.emit("mousemove", { point: { x: 200, y: 150 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster]);
    act(() => {
      map.emit("mousemove", { point: { x: 204, y: 150 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    // Clicking where roadworks and closures overlap expands ONLY the topmost closures cluster
    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([roadworksCluster, closuresCluster]);
    await act(async () => {
      map.emit("click", { point: { x: 200, y: 150 } });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(closuresSource.getClusterExpansionZoom).toHaveBeenCalledTimes(1);
    expect(closuresSource.getClusterExpansionZoom).toHaveBeenCalledWith(20);
    expect(roadworksSource.getClusterExpansionZoom).not.toHaveBeenCalled();
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [8.57, 50.05],
        zoom: 11.5,
      }),
    );

    // Hiding Closures removes it from queried layers so clicking the same spot expands Roadworks
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Closures on map"]')
        ?.click();
    });

    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockImplementationOnce(
      (_point: unknown, options?: { layers?: string[] }) => {
        expect(options?.layers).not.toContain(MAP_LAYER_IDS.closures.clusters);
        expect(options?.layers).toContain(MAP_LAYER_IDS.roadworks.clusters);
        return [roadworksCluster];
      },
    );

    await act(async () => {
      map.emit("click", { point: { x: 200, y: 150 } });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(roadworksSource.getClusterExpansionZoom).toHaveBeenCalledWith(10);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [9.9, 49.7],
        zoom: 12.25,
      }),
    );
  });

  it("ignores stale in-flight cluster expansions superseded by a second click, a plan sync, or hiding the layer", async () => {
    const mockState = getMapLibreMockState();
    let planDeferred = createDeferred<TripPlanResponse>();

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }}
        renderTripPanel={(controller) => (
          <button
            type="button"
            data-testid="reload-plan"
            onClick={() => {
              planDeferred = createDeferred<TripPlanResponse>();
              void controller.runPlanRequest("trip", () => planDeferred.promise);
            }}
          >
            Reload
          </button>
        )}
      />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    const closuresSource = map.sources.get(MAP_LAYER_SOURCE_IDS.closures)!;
    const roadworksSource = map.sources.get(MAP_LAYER_SOURCE_IDS.roadworks)!;

    // 1. First cluster click superseded by a second cluster click before the first resolves
    const firstZoom = createDeferred<number>();
    const secondZoom = createDeferred<number>();
    closuresSource.getClusterExpansionZoom.mockReturnValueOnce(firstZoom.promise);
    roadworksSource.getClusterExpansionZoom.mockReturnValueOnce(secondZoom.promise);

    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.closures.clusters, 1, [8.57, 50.05]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 50, y: 50 } });
    });

    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.roadworks.clusters, 2, [9.94, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 80, y: 80 } });
    });

    await act(async () => {
      secondZoom.resolve(12);
      await secondZoom.promise;
    });
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [9.94, 49.77], zoom: 12 }),
    );

    // Late resolution of the superseded first click must not overwrite camera
    map.easeTo.mockClear();
    await act(async () => {
      firstZoom.resolve(9.5);
      await firstZoom.promise;
    });
    expect(map.easeTo).not.toHaveBeenCalled();

    // 2. In-flight cluster expansion superseded by a new synced plan
    const stalePlanZoom = createDeferred<number>();
    closuresSource.getClusterExpansionZoom.mockReturnValueOnce(stalePlanZoom.promise);
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.closures.clusters, 3, [8.57, 50.05]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 60, y: 60 } });
    });

    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="reload-plan"]')?.click();
    });
    await act(async () => {
      planDeferred.resolve(createRichTripPlan("ev"));
      await planDeferred.promise;
    });

    map.easeTo.mockClear();
    await act(async () => {
      stalePlanZoom.resolve(11);
      await stalePlanZoom.promise;
    });
    expect(map.easeTo).not.toHaveBeenCalled();

    // 3. In-flight cluster expansion cancelled when the user hides that layer (even if re-shown)
    const hiddenLayerZoom = createDeferred<number>();
    roadworksSource.getClusterExpansionZoom.mockReturnValueOnce(hiddenLayerZoom.promise);
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.roadworks.clusters, 4, [9.94, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 90, y: 90 } });
    });

    const toggleRoadworks = () =>
      harness.container.querySelector<HTMLButtonElement>(
        'button[aria-label="Hide Roadworks on map"], button[aria-label="Show Roadworks on map"]',
      );

    act(() => {
      toggleRoadworks()?.click(); // Hide
    });
    expect(toggleRoadworks()?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      toggleRoadworks()?.click(); // Re-show before old promise resolves
    });
    expect(toggleRoadworks()?.getAttribute("aria-pressed")).toBe("true");

    map.easeTo.mockClear();
    await act(async () => {
      hiddenLayerZoom.resolve(13);
      await hiddenLayerZoom.promise;
    });
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it("respects prefers-reduced-motion when expanding a clicked cluster", async () => {
    const mockState = getMapLibreMockState();
    stubMatchMedia((query) => query === "(prefers-reduced-motion: reduce)");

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
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockClusterFeature(MAP_LAYER_IDS.closures.clusters, 7, [8.57, 50.05], 4),
    ]);
    await act(async () => {
      map.emit("click", { point: { x: 100, y: 100 } });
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

      // 999px pill radius, >=44x44px touch target, polarity-flipped active monochrome tokens, Level 3 shadow
      expect(btn.className).toContain("rounded-pill");
      expect(btn.className).toContain("min-h-[44px]");
      expect(btn.className).toContain("min-w-[44px]");
      expect(btn.className).toContain("bg-uber-black");
      expect(btn.className).toContain("text-canvas");
      expect(btn.className).toContain("shadow-float");
      expect(btn.className).not.toContain("focus:outline-none");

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

  it("uses native focusable <button type='button'> semantics without overriding browser Enter/Space handling", async () => {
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

    // All pills are natively focusable buttons with explicit type="button" and scroll into view on focus
    for (const btn of buttons) {
      const scrollIntoViewMock = vi.fn();
      btn.scrollIntoView = scrollIntoViewMock;
      expect(btn.tagName).toBe("BUTTON");
      expect(btn.type).toBe("button");
      expect(btn.tabIndex).toBe(0);
      act(() => {
        btn.focus();
      });
      expect(document.activeElement).toBe(btn);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        block: "nearest",
        inline: "nearest",
      });
    }

    // Raw keydown events for Enter and Space are NOT intercepted/prevented so native browser
    // Space-on-keyup cancellation and :active press states remain intact
    for (const key of ["Enter", " "]) {
      const keydown = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      act(() => {
        roadworksBtn.focus();
        roadworksBtn.dispatchEvent(keydown);
      });
      expect(keydown.defaultPrevented).toBe(false);
      expect(roadworksBtn.getAttribute("aria-pressed")).toBe("true");
    }

    // Native button activation toggles clustered roadworks layers off
    act(() => {
      roadworksBtn.focus();
      roadworksBtn.click();
    });
    expect(roadworksBtn.getAttribute("aria-pressed")).toBe("false");
    expect(roadworksBtn.getAttribute("aria-label")).toBe("Show Roadworks on map");
    for (const layerId of getMapLayerMapLibreIds("roadworks")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Native button activation toggles unclustered weather layers off and back on
    act(() => {
      weatherBtn.focus();
      weatherBtn.click();
    });
    expect(weatherBtn.getAttribute("aria-pressed")).toBe("false");
    for (const layerId of getMapLayerMapLibreIds("weather")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    act(() => {
      weatherBtn.click();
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
