// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FOCUSED_MARKER_RING_LAYER_ID,
  FOCUSED_MARKER_SOURCE_ID,
  FOCUS_MARKER_MIN_ZOOM,
  ROUTE_SELECTED_LAYER_ID,
  ROUTE_SELECTED_SOURCE_ID,
} from "@/components/map-geometry";
import {
  getMapLayerMapLibreIds,
  MAP_CLUSTER_CONFIG,
  MAP_LAYER_IDS,
  MAP_LAYER_SOURCE_IDS,
} from "@/components/map-markers";
import { createMapLibreMockState } from "./maplibre-mock";
import {
  clickMapMarker,
  createMapLibreModuleMock,
  createMockMarkerFeature,
  createRichTripPlan,
  flushAsyncImports,
  mountReadyAppShell,
  stubMatchMedia,
  stubResizeObserver,
} from "./map-test-helpers";
import { createComponentTestHarness, HAMBURG_SUGGESTION, MUNICH_SUGGESTION } from "./test-helpers";
import { getTimelineTabs } from "./timeline-test-fixtures";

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

describe("Interactive map selection, selected route segment, and bidirectional sidebar sync (#91)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
    getMapLibreMockState().reset();
    stubResizeObserver();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("registers #276ef1 (5px) selected route segment and focused marker layers, highlights on unclustered marker click, pans smoothly respecting reduced motion, and clears on empty map click", async () => {
    stubMatchMedia((query) => query === "(prefers-reduced-motion: reduce)");

    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    // Selected route segment layer uses #276ef1 at 5px with round caps/joins above the base route stroke
    const layerOrder = [...map.layers.keys()];
    expect(layerOrder.indexOf(ROUTE_SELECTED_LAYER_ID)).toBeGreaterThan(
      layerOrder.indexOf("autobahn-route-stroke"),
    );

    const selectedRouteLayer = map.layers.get(ROUTE_SELECTED_LAYER_ID) as {
      type: string;
      paint: Record<string, unknown>;
      layout: Record<string, unknown>;
    };
    expect(selectedRouteLayer.type).toBe("line");
    expect(selectedRouteLayer.paint["line-color"]).toBe("#276ef1");
    expect(selectedRouteLayer.paint["line-width"]).toBe(5);
    expect(selectedRouteLayer.layout["line-cap"]).toBe("round");
    expect(selectedRouteLayer.layout["line-join"]).toBe("round");

    // Focused marker ring layer uses transparent fill with #276ef1 stroke so inner glyph stays crisp
    const focusedRingLayer = map.layers.get(FOCUSED_MARKER_RING_LAYER_ID) as {
      type: string;
      paint: Record<string, unknown>;
    };
    expect(focusedRingLayer.type).toBe("circle");
    expect(focusedRingLayer.paint["circle-color"]).toBe("transparent");
    expect(focusedRingLayer.paint["circle-stroke-color"]).toBe("#276ef1");

    // Hovering over unclustered marker shows pointer cursor
    const fuelMarker = createMockMarkerFeature(
      MAP_LAYER_IDS.stops.points,
      "fuel_stop",
      "fuel-1",
      [10.47, 49.77],
    );
    map.queryRenderedFeatures.mockReturnValueOnce([fuelMarker]);
    act(() => {
      map.emit("mousemove", { point: { x: 150, y: 120 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    // Clicking an unclustered fuel stop marker highlights selected segment + focused marker + pans
    map.easeTo.mockClear();
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77], {
      x: 150,
      y: 120,
    });

    const selectedSegmentData = map.sources.get(ROUTE_SELECTED_SOURCE_ID)
      ?.data as GeoJSON.FeatureCollection<GeoJSON.LineString>;
    expect(selectedSegmentData.features).toHaveLength(1);
    expect(selectedSegmentData.features[0]?.geometry.coordinates.length).toBeGreaterThanOrEqual(2);

    const focusedMarkerData = map.sources.get(FOCUSED_MARKER_SOURCE_ID)
      ?.data as GeoJSON.FeatureCollection<GeoJSON.Point>;
    expect(focusedMarkerData.features).toHaveLength(1);
    expect(focusedMarkerData.features[0]?.geometry.coordinates).toEqual([10.47, 49.77]);

    // Pans with duration: 0 because prefers-reduced-motion is active, and zooms above cluster ceiling
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.47, 49.77],
        zoom: FOCUS_MARKER_MIN_ZOOM,
        duration: 0,
      }),
    );
    expect(FOCUS_MARKER_MIN_ZOOM).toBeGreaterThan(MAP_CLUSTER_CONFIG.maxZoom);

    // Sidebar fuel stop card is highlighted
    const fuelCard = harness.container.querySelector(
      '[data-stop-card="fuel_stop"][data-stop-id="fuel-1"]',
    );
    expect(fuelCard?.getAttribute("data-focused")).toBe("true");

    // Clicking empty map canvas clears focus across map and sidebar
    map.queryRenderedFeatures.mockReturnValueOnce([]);
    act(() => {
      map.emit("click", { point: { x: 10, y: 10 } });
    });

    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(fuelCard?.getAttribute("data-focused")).toBe("false");
  });

  it("auto-switches RouteEventsTimeline to the matching category tab on map marker click without overriding manual tab switches while focusedItem is unchanged", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    // Initially Closures tab (index 0) is active
    expect(getTimelineTabs(harness.container)[0]?.getAttribute("aria-selected")).toBe("true");

    // Click a Weather pin on the map -> timeline switches to Weather tab (index 5) and highlights segment 1
    clickMapMarker(map, MAP_LAYER_IDS.weather.points, "weather_segment", "1", [11.0767, 49.4521]);

    expect(getTimelineTabs(harness.container)[5]?.getAttribute("aria-selected")).toBe("true");
    expect(
      harness.container
        .querySelector('[data-timeline-card="weather_segment"][data-timeline-id="1"]')
        ?.getAttribute("data-focused"),
    ).toBe("true");

    // User manually switches to Warnings tab (index 1) while Weather pin remains focused
    act(() => {
      getTimelineTabs(harness.container)[1]?.click();
    });
    expect(getTimelineTabs(harness.container)[1]?.getAttribute("aria-selected")).toBe("true");

    // Re-render (EN -> DE -> EN) must NOT override the user's manual Warnings tab switch
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(
      getTimelineTabs(harness.container, "Meldungen & Bedingungen auf der Route")[1]?.getAttribute(
        "aria-selected",
      ),
    ).toBe("true");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(getTimelineTabs(harness.container)[1]?.getAttribute("aria-selected")).toBe("true");

    // Clicking a Roadwork pin changes focusedItem -> auto-switches to Roadworks tab (index 2) and highlights rw-2
    clickMapMarker(map, MAP_LAYER_IDS.roadworks.points, "roadwork", "rw-2", [11.08, 49.45], {
      x: 120,
      y: 120,
    });

    expect(getTimelineTabs(harness.container)[2]?.getAttribute("aria-selected")).toBe("true");
    expect(
      harness.container
        .querySelector('[data-timeline-card="roadwork"][data-timeline-id="rw-2"]')
        ?.getAttribute("data-focused"),
    ).toBe("true");
  });

  it("Sidebar 'Show on map' re-enables hidden stop layer, pans smoothly, highlights #276ef1 segment, opens popup, and switches mobile view to 'map'", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    // Mobile view starts on "list"
    const aside = harness.container.querySelector<HTMLElement>("aside[data-mobile-view]");
    expect(aside?.getAttribute("data-mobile-view")).toBe("list");

    // Hide Fuel / EV layer first
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Fuel / EV on map"]')
        ?.click();
    });
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show Fuel / EV on map"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    for (const layerId of getMapLayerMapLibreIds("stops")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe("none");
    }

    // Click "Show on map: Aral Autohof" in the sidebar StopCardList
    map.easeTo.mockClear();
    const showOnMapBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Aral Autohof"]',
    );
    expect(showOnMapBtn).not.toBeNull();
    act(() => {
      showOnMapBtn?.click();
    });

    // 1. Stops layer automatically re-enabled
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Fuel / EV on map"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    for (const layerId of getMapLayerMapLibreIds("stops")) {
      expect((map.layers.get(layerId)?.layout as Record<string, unknown>)?.visibility).toBe(
        "visible",
      );
    }

    // 2. Smoothly pans to fuel stop coordinates
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.47, 49.77],
      }),
    );

    // 3. Trip Mode #276ef1 sub-segment and focused marker highlighted
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);

    // 4. Popup opens for Aral Autohof
    const popup = harness.container.querySelector('[role="dialog"][data-map-popup="fuel_stop"]');
    expect(popup?.getAttribute("data-map-popup-id")).toBe("fuel-1");

    // 5. Mobile view switches to "map" so bottom sheet collapses
    expect(aside?.getAttribute("data-mobile-view")).toBe("map");
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Expand planning panel"]')
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("Timeline 'Show on map' re-enables hidden Weather layer, opens weather popup, pans camera, and switches mobile view to 'map'", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    const aside = harness.container.querySelector<HTMLElement>("aside[data-mobile-view]");
    expect(aside?.getAttribute("data-mobile-view")).toBe("list");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Weather on map"]')
        ?.click();
      getTimelineTabs(harness.container)[5]?.click();
    });
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show Weather on map"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");

    const weatherFocusBtn = harness.container.querySelector<HTMLButtonElement>(
      '[data-timeline-card="weather_segment"][data-timeline-id="1"] button',
    );
    expect(weatherFocusBtn).not.toBeNull();
    map.easeTo.mockClear();
    act(() => {
      weatherFocusBtn?.click();
    });

    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Weather on map"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      harness.container.querySelector('[data-map-popup="weather_segment"][data-map-popup-id="1"]'),
    ).not.toBeNull();
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [11.0767, 49.4521],
      }),
    );
    expect(aside?.getAttribute("data-mobile-view")).toBe("map");
  });

  it("hiding the focused item's layer closes the popup and clears focus, while hiding an unrelated layer preserves selection", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();

    // Hiding an unrelated layer (Warnings) keeps fuel stop popup and highlight intact
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Warnings on map"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();
    expect(
      harness.container
        .querySelector('[data-stop-card="fuel_stop"][data-stop-id="fuel-1"]')
        ?.getAttribute("data-focused"),
    ).toBe("true");

    // Hiding the Fuel / EV layer automatically closes the popup and clears focus on map & sidebar
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Fuel / EV on map"]')
        ?.click();
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(
      harness.container
        .querySelector('[data-stop-card="fuel_stop"][data-stop-id="fuel-1"]')
        ?.getAttribute("data-focused"),
    ).toBe("false");
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
  });

  it("uses canonical resolved coordinates (preventing vector-tile quantization drift) and rejects stale/unresolvable marker clicks before they cross into AppShell or switch timeline tabs", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    // Initially Closures tab (index 0) is active
    expect(getTimelineTabs(harness.container)[0]?.getAttribute("aria-selected")).toBe("true");

    // Simulate a low-zoom vector-tile quantized feature coordinate noticeably offset from canonical [10.47, 49.77]
    map.easeTo.mockClear();
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.41, 49.71], {
      x: 150,
      y: 120,
    });

    // Focused marker ring and camera pan MUST use the canonical stop coordinate [10.47, 49.77], not quantized [10.41, 49.71]
    const focusedMarkerData = map.sources.get(FOCUSED_MARKER_SOURCE_ID)
      ?.data as GeoJSON.FeatureCollection<GeoJSON.Point>;
    expect(focusedMarkerData.features).toHaveLength(1);
    expect(focusedMarkerData.features[0]?.geometry.coordinates).toEqual([10.47, 49.77]);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.47, 49.77],
        zoom: FOCUS_MARKER_MIN_ZOOM,
      }),
    );

    // Clicking a stale/unresolvable weather_segment marker clears popup & highlights without panning OR switching timeline tabs
    map.easeTo.mockClear();
    clickMapMarker(map, MAP_LAYER_IDS.weather.points, "weather_segment", "999", [10.0, 50.0], {
      x: 160,
      y: 120,
    });

    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(getTimelineTabs(harness.container)[0]?.getAttribute("aria-selected")).toBe("true");
    expect(getTimelineTabs(harness.container)[5]?.getAttribute("aria-selected")).toBe("false");
  });

  it("honors top-down hit priority across overlapping icon markers and cluster counts", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    // Overlapping stops point and closures icon (returned out of priority order) -> closures icon wins
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]),
      createMockMarkerFeature(MAP_LAYER_IDS.closures.icons, "closure", "cl-1", [8.57, 50.05]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 100, y: 100 } });
    });
    expect(harness.container.querySelector('[data-map-popup="closure"]')).not.toBeNull();

    // Overlapping stops clusterCount and lower-priority weather icon -> stops cluster expands without switching popup to weather
    const stopsSource = map.sources.get(MAP_LAYER_SOURCE_IDS.stops)!;
    stopsSource.getClusterExpansionZoom.mockResolvedValueOnce(11);
    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(
        MAP_LAYER_IDS.weather.icons,
        "weather_segment",
        "1",
        [11.0767, 49.4521],
      ),
      {
        type: "Feature" as const,
        layer: { id: MAP_LAYER_IDS.stops.clusterCount },
        geometry: { type: "Point" as const, coordinates: [10.2, 49.6] },
        properties: { cluster_id: 77, point_count: 4 },
      },
    ]);
    act(() => {
      map.emit("click", { point: { x: 105, y: 105 } });
    });
    await flushAsyncImports();

    expect(stopsSource.getClusterExpansionZoom).toHaveBeenCalledWith(77);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.2, 49.6],
        zoom: 11,
      }),
    );
    expect(harness.container.querySelector('[data-map-popup="weather_segment"]')).toBeNull();
  });

  it("replays queued focus once style.load finishes and clears popup & highlights on plan reset or error", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
      {
        emitStyleLoad: false,
        initialTripDraft: {
          originText: MUNICH_SUGGESTION.label,
          originSuggestion: MUNICH_SUGGESTION,
          destinationText: HAMBURG_SUGGESTION.label,
          destinationSuggestion: HAMBURG_SUGGESTION,
        },
      },
    );
    expect(map.styleLoaded).toBe(false);

    // Trigger focus from sidebar BEFORE style.load completes
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show on map: Aral Autohof"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();
    expect(map.easeTo).not.toHaveBeenCalled();

    // Emitting style.load replays the queued focus highlight and pan
    act(() => {
      map.emit("style.load");
    });

    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(1);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({
        center: [10.47, 49.77],
        zoom: FOCUS_MARKER_MIN_ZOOM,
      }),
    );

    // Transitioning to a new plan via form submission clears open popup and map highlight layers
    const nextPlan = createRichTripPlan("ev");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => nextPlan,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: { code: "UPSTREAM_FAILED", message: "Server error" } }),
      });
    vi.stubGlobal("fetch", fetchMock);

    act(() => {
      harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    await flushAsyncImports();

    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);

    // Focus an EV stop on the new plan, then transition to an error state -> clears popup and highlights
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "ev_stop", "ev-1", [10.48, 49.78], {
      x: 140,
      y: 140,
    });
    expect(harness.container.querySelector('[data-map-popup="ev_stop"]')).not.toBeNull();

    act(() => {
      harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    await flushAsyncImports();

    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
  });
});
