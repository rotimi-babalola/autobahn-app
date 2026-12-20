// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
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
  createMapLibreModuleMock,
  createRichTripPlan,
  flushAsyncImports,
  stubMatchMedia,
} from "./map-test-helpers";
import {
  createComponentTestHarness,
  createSampleCorridorResponse,
  getButtonByText,
} from "./test-helpers";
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

function createMockMarkerFeature(
  layerId: string,
  kind: "fuel_stop" | "ev_stop" | "closure" | "warning" | "roadwork" | "weather_segment",
  id: string,
  coordinates: [number, number],
) {
  return {
    type: "Feature" as const,
    layer: { id: layerId },
    geometry: { type: "Point" as const, coordinates },
    properties: { kind, id },
  };
}

describe("Interactive map popups, selected route segment, and bidirectional sidebar sync (#91)", () => {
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

  it("registers #276ef1 (5px) selected route segment and focused marker layers, highlights on unclustered marker click, pans smoothly respecting reduced motion, and clears on empty map click", async () => {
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

    // Focused marker ring layer registered
    expect(map.layers.has(FOCUSED_MARKER_RING_LAYER_ID)).toBe(true);

    // Clicking an unclustered fuel stop marker highlights selected segment + focused marker + pans
    const fuelMarker = createMockMarkerFeature(
      MAP_LAYER_IDS.stops.points,
      "fuel_stop",
      "fuel-1",
      [10.47, 49.77],
    );

    // Hovering over unclustered marker shows pointer cursor
    map.queryRenderedFeatures.mockReturnValueOnce([fuelMarker]);
    act(() => {
      map.emit("mousemove", { point: { x: 150, y: 120 } });
    });
    expect(map.canvas.style.cursor).toBe("pointer");

    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([fuelMarker]);
    act(() => {
      map.emit("click", { point: { x: 150, y: 120 } });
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

  it("renders accessible React fuel_stop popup with design tokens, tabular metrics, savings badge, demo-price cue, navigation links, and dismisses via Close button and Escape", async () => {
    const mockState = getMapLibreMockState();
    const basePlan = createRichTripPlan("e10");
    const planWithDemoFuel = {
      ...basePlan,
      stops: {
        ...basePlan.stops,
        isDemoPrices: true,
        fuelStops: [
          {
            ...basePlan.stops.fuelStops[0]!,
            id: "fuel-1",
            name: "Aral Autohof",
            brand: "ARAL",
            street: "Industriestr. 1",
            postCode: "96160",
            place: "Geiselwind",
            priceEur: 1.719,
            isOpen: true,
            distanceFromRouteKm: 0.9,
            routeProgressKm: 210,
            savingsVsRouteAvgCents: 12,
          },
          {
            id: "fuel-dup-brand",
            name: "Shell",
            brand: "shell",
            street: "Hauptstr. 5",
            postCode: "97070",
            place: "Würzburg",
            point: { lat: 49.79, lon: 9.95 },
            priceEur: 1.819,
            fuelType: "e10" as const,
            isOpen: false,
            distanceFromRouteKm: 1.4,
            routeProgressKm: 180,
            savingsVsRouteAvgCents: 0,
          },
        ],
      },
    };

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: planWithDemoFuel }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Click fuel-1 marker on map
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 100, y: 100 } });
    });

    const popup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="fuel_stop"]',
    );
    expect(popup).not.toBeNull();
    expect(popup?.getAttribute("data-map-popup-id")).toBe("fuel-1");
    expect(popup?.getAttribute("aria-label")).toBe("Selected map item: Aral Autohof");

    // Design tokens: 16px card radius, #ffffff canvas, 1px solid #e2e2e2 border, Level 2 drop shadow
    expect(popup?.className).toContain("rounded-card");
    expect(popup?.className).toContain("bg-canvas");
    expect(popup?.className).toContain("border-surface-pressed");
    expect(popup?.className).toContain("shadow-card");

    // Content verification
    expect(popup?.textContent).toContain("Aral Autohof");
    expect(popup?.querySelector('[data-stop-brand="true"]')?.textContent).toBe("ARAL");
    expect(popup?.textContent).toContain("Industriestr. 1, 96160 Geiselwind");
    expect(popup?.textContent).toContain("Open");
    expect(popup?.textContent).toContain("1.719 €/L");
    expect(popup?.querySelector('[data-savings-badge="true"]')?.textContent).toContain(
      "-12 ct/L vs avg",
    );
    expect(popup?.textContent).toContain("0.9 km off route");
    expect(popup?.textContent).toContain("At 210 km");
    expect(popup?.querySelector('[data-popup-demo-prices="true"]')).not.toBeNull();
    expect(popup?.querySelector(".tabular-nums")).not.toBeNull();

    // External Google Maps & Apple Maps navigation links with safe target/rel and 44px pill targets
    const links = Array.from(popup?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    expect(links).toHaveLength(2);
    expect(links[0]?.href).toContain("google.com/maps");
    expect(links[1]?.href).toContain("maps.apple.com");
    for (const link of links) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.className).toContain("min-h-[44px]");
      expect(link.className).toContain("rounded-pill");
    }

    // Close button dismisses popup and clears focus
    const closeBtn = popup?.querySelector<HTMLButtonElement>('button[aria-label="Close details"]');
    expect(closeBtn).not.toBeNull();
    expect(closeBtn?.className).toContain("min-h-[44px]");
    act(() => {
      closeBtn?.click();
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();

    // Duplicate brand omitted, non-positive savings omitted, Closed badge shown, Escape dismisses
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(
        MAP_LAYER_IDS.stops.points,
        "fuel_stop",
        "fuel-dup-brand",
        [9.95, 49.79],
      ),
    ]);
    act(() => {
      map.emit("click", { point: { x: 110, y: 110 } });
    });

    const dupPopup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="fuel_stop"]',
    );
    expect(dupPopup).not.toBeNull();
    expect(dupPopup?.querySelector('[data-stop-brand="true"]')).toBeNull();
    expect(dupPopup?.querySelector('[data-savings-badge="true"]')).toBeNull();
    expect(dupPopup?.textContent).toContain("Closed");

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
  });

  it("renders ev_stop popup with roadId badge, maxPowerKw, capped description lines, off-route distance, and navigation links (omitting 0 km off-route in corridor mode)", async () => {
    const mockState = getMapLibreMockState();
    const corridorPlan = createSampleCorridorResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          {
            id: "ev-corridor",
            roadId: "A3",
            title: "Ionity Geiselwind",
            subtitle: "Rastanlage Nord",
            description: ["Line 1", "   ", "Line 2", "Line 3", "Line 4 truncated"],
            point: { lat: 49.78, lon: 10.48 },
            maxPowerKw: 350,
            distanceFromRouteKm: 0,
            routeProgressKm: 0,
          },
        ],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: corridorPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "ev_stop", "ev-corridor", [10.48, 49.78]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 140, y: 140 } });
    });

    const popup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="ev_stop"]',
    );
    expect(popup).not.toBeNull();
    expect(popup?.querySelector('[data-ev-road-badge="A3"]')?.textContent).toBe("A3");
    expect(popup?.textContent).toContain("Ionity Geiselwind");
    expect(popup?.textContent).toContain("Rastanlage Nord");
    expect(popup?.textContent).toContain("350 kW");
    expect(popup?.textContent).not.toContain("off route");

    const descItems = Array.from(popup?.querySelectorAll('[data-ev-description="true"] li') ?? []);
    expect(descItems.map((el) => el.textContent)).toEqual(["Line 1", "Line 2", "Line 3"]);

    const links = Array.from(popup?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    expect(links).toHaveLength(2);
    expect(links[0]?.href).toContain("google.com/maps");
    expect(links[1]?.href).toContain("maps.apple.com");
  });

  it("renders closure/warning/roadwork and weather_segment popups with semantic badges, metadata, null metric fallbacks, and hazard pills", async () => {
    const mockState = getMapLibreMockState();
    const basePlan = createRichTripPlan("e10");
    const detailedPlan = {
      ...basePlan,
      autobahn: {
        ...basePlan.autobahn,
        closures: [
          {
            id: "cl-1",
            roadId: "A3",
            kind: "closure" as const,
            title: "Closure near Frankfurt",
            subtitle: "Full carriageway closed",
            extent: "5.2 km",
            startTimestamp: "2026-11-15T14:00:00Z",
            distanceToRouteKm: 0.4,
            description: ["Detour via B43", "   ", "Expect 30 min delay"],
            point: { lat: 50.05, lon: 8.57 },
            isBlocked: true,
          },
        ],
      },
      intelligence: {
        ...basePlan.intelligence,
        weatherAlongRoute: [
          {
            waypointIndex: 2,
            point: { lat: 50.1109, lon: 8.6821 },
            etaIso: "2026-11-15T18:30:00Z",
            temperatureC: -1,
            precipitationMm: null,
            windSpeedKmh: 40,
            visibilityM: null,
            condition: "snow" as const,
            icon: "snow",
            hazards: ["ice_risk" as const, "strong_wind" as const],
          },
        ],
      },
    };

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: detailedPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Closure popup
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.closures.points, "closure", "cl-1", [8.57, 50.05]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 80, y: 80 } });
    });

    const closurePopup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="closure"]',
    );
    expect(closurePopup).not.toBeNull();
    expect(closurePopup?.querySelector('[data-category-badge="closure"]')?.textContent).toContain(
      "Closure",
    );
    expect(closurePopup?.querySelector('[data-blocked-badge="true"]')?.textContent).toBe("Blocked");
    expect(closurePopup?.textContent).toContain("A3");
    expect(closurePopup?.textContent).toContain("Closure near Frankfurt");
    expect(closurePopup?.textContent).toContain("Full carriageway closed");
    expect(closurePopup?.textContent).toContain("5.2 km");
    expect(closurePopup?.textContent).toContain("0.4 km from route");
    expect(closurePopup?.textContent).toContain("Detour via B43");
    expect(closurePopup?.textContent).toContain("Expect 30 min delay");

    // Weather segment popup
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(
        MAP_LAYER_IDS.weather.points,
        "weather_segment",
        "2",
        [8.6821, 50.1109],
      ),
    ]);
    act(() => {
      map.emit("click", { point: { x: 90, y: 90 } });
    });

    const weatherPopup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="weather_segment"]',
    );
    expect(weatherPopup).not.toBeNull();
    expect(weatherPopup?.textContent).toContain("ETA");
    expect(weatherPopup?.textContent).toContain("Snow");
    expect(weatherPopup?.textContent).toContain("-1 °C");
    expect(weatherPopup?.textContent).toContain("40 km/h");
    // Null metrics fall back to "--"
    const ddValues = Array.from(weatherPopup?.querySelectorAll("dd") ?? []).map(
      (el) => el.textContent,
    );
    expect(ddValues.filter((v) => v === "--")).toHaveLength(2);

    // Semantic hazard pills: ice_risk in closure red, strong_wind in warning orange
    const icePill = weatherPopup?.querySelector('[data-hazard-pill="ice_risk"]');
    const windPill = weatherPopup?.querySelector('[data-hazard-pill="strong_wind"]');
    expect(icePill?.className).toContain("bg-status-closure-bg");
    expect(windPill?.className).toContain("bg-status-warning-bg");
  });

  it("auto-switches RouteEventsTimeline to the matching category tab on map marker click without overriding manual tab switches while focusedItem is unchanged", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Initially Closures tab (index 0) is active
    expect(getTimelineTabs(harness.container)[0]?.getAttribute("aria-selected")).toBe("true");

    // Click a Weather pin on the map -> timeline switches to Weather tab (index 5) and highlights segment 1
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(
        MAP_LAYER_IDS.weather.points,
        "weather_segment",
        "1",
        [11.0767, 49.4521],
      ),
    ]);
    act(() => {
      map.emit("click", { point: { x: 100, y: 100 } });
    });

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
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.roadworks.points, "roadwork", "rw-2", [11.08, 49.45]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 120, y: 120 } });
    });

    expect(getTimelineTabs(harness.container)[2]?.getAttribute("aria-selected")).toBe("true");
    expect(
      harness.container
        .querySelector('[data-timeline-card="roadwork"][data-timeline-id="rw-2"]')
        ?.getAttribute("data-focused"),
    ).toBe("true");
  });

  it("Sidebar -> Map 'Show on map' re-enables hidden layers, pans smoothly, highlights #276ef1 segment, opens popup, and switches mobile view to 'map'", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Mobile view starts on "list"
    const aside = harness.container.querySelector<HTMLElement>("aside[data-mobile-view]");
    expect(aside?.getAttribute("data-mobile-view")).toBe("list");

    // Hide Fuel / EV layer first
    const hideStopsBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Fuel / EV on map"]',
    );
    act(() => {
      hideStopsBtn?.click();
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

  it("hiding the focused item's layer closes the popup and clears focus, while hiding an unrelated layer preserves selection", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Open fuel stop popup
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 100, y: 100 } });
    });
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

  it("translates an open popup live between EN and DE without losing selection, layer visibility states, or re-panning the camera", async () => {
    const mockState = getMapLibreMockState();
    const basePlan = createRichTripPlan("e10");
    const planWithDemoFuel = {
      ...basePlan,
      stops: {
        ...basePlan.stops,
        isDemoPrices: true,
      },
    };

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: planWithDemoFuel }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Hide Roadworks so we can verify layer state survives language toggle
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Roadworks on map"]')
        ?.click();
    });

    // Open fuel stop popup
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 100, y: 100 } });
    });

    const enPopup = harness.container.querySelector('[role="dialog"][data-map-popup="fuel_stop"]');
    expect(enPopup?.getAttribute("aria-label")).toBe("Selected map item: Aral Autohof");
    expect(enPopup?.textContent).toContain("1.719 €/L");
    expect(enPopup?.textContent).toContain("0.9 km off route");
    expect(enPopup?.textContent).toContain("Open");
    expect(enPopup?.querySelector('button[aria-label="Close details"]')).not.toBeNull();

    // Switch EN -> DE while popup is open
    map.easeTo.mockClear();
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const dePopup = harness.container.querySelector('[role="dialog"][data-map-popup="fuel_stop"]');
    expect(dePopup).not.toBeNull();
    expect(dePopup?.getAttribute("aria-label")).toBe("Ausgewähltes Kartenelement: Aral Autohof");
    expect(dePopup?.textContent).toContain("1,719 €/L");
    expect(dePopup?.textContent).toContain("0,9 km abseits der Route");
    expect(dePopup?.textContent).toContain("Geöffnet");
    expect(dePopup?.textContent).toContain("Demopreise");
    expect(dePopup?.querySelector('button[aria-label="Details schließen"]')).not.toBeNull();

    // Hidden Roadworks layer stays hidden and camera does not re-pan
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Baustellen auf der Karte anzeigen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it("omits external navigation links when a focused stop has invalid coordinates", async () => {
    const mockState = getMapLibreMockState();
    const basePlan = createRichTripPlan("e10");
    const planWithBadStop = {
      ...basePlan,
      stops: {
        ...basePlan.stops,
        fuelStops: [
          {
            ...basePlan.stops.fuelStops[0]!,
            id: "fuel-bad-coords",
            name: "Broken Coord Station",
            point: { lat: Number.NaN, lon: 10.47 },
          },
        ],
      },
    };

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: planWithBadStop }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show on map: Broken Coord Station"]')
        ?.click();
    });

    const popup = harness.container.querySelector('[role="dialog"][data-map-popup="fuel_stop"]');
    expect(popup).not.toBeNull();
    expect(popup?.textContent).toContain("Broken Coord Station");
    expect(popup?.querySelectorAll("a")).toHaveLength(0);
  });

  it("supports Timeline 'Show on map' re-enabling hidden weather layer, warning/roadwork popups, and ignores defaultPrevented Escape events", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Click warning and roadwork markers to verify semantic badges without Blocked pill
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.warnings.points, "warning", "wa-1", [9.15, 49.97]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 80, y: 80 } });
    });
    const warningPopup = harness.container.querySelector('[data-map-popup="warning"]');
    expect(warningPopup?.querySelector('[data-category-badge="warning"]')?.textContent).toContain(
      "Warning",
    );
    expect(warningPopup?.querySelector('[data-blocked-badge="true"]')).toBeNull();
    expect(warningPopup?.textContent).toContain("Congestion near Aschaffenburg");

    // defaultPrevented Escape (e.g., handled by autocomplete combobox) does not close the popup
    const preventedEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    preventedEscape.preventDefault();
    act(() => {
      window.dispatchEvent(preventedEscape);
    });
    expect(harness.container.querySelector('[data-map-popup="warning"]')).not.toBeNull();

    // Click roadwork marker
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.roadworks.points, "roadwork", "rw-1", [9.94, 49.77]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 85, y: 85 } });
    });
    const roadworkPopup = harness.container.querySelector('[data-map-popup="roadwork"]');
    expect(roadworkPopup?.querySelector('[data-category-badge="roadwork"]')?.textContent).toContain(
      "Roadwork",
    );
    expect(roadworkPopup?.textContent).toContain("Bridge work Würzburg");

    // Hide Weather layer, switch to Weather tab in timeline, and click "Show on map" on weather segment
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

    // Weather layer re-enabled, weather popup opened, camera panned, and mobile view switched to map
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
    expect(
      harness.container.querySelector("aside[data-mobile-view]")?.getAttribute("data-mobile-view"),
    ).toBe("map");
  });

  it("uses canonical resolved coordinates (preventing vector-tile quantization drift) and ignores unresolvable marker clicks", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    // Simulate a low-zoom vector-tile quantized feature coordinate noticeably offset from canonical [10.47, 49.77]
    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.41, 49.71]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 150, y: 120 } });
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

    // Clicking an unresolvable marker ID must clear popup & map highlights without panning
    map.easeTo.mockClear();
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(
        MAP_LAYER_IDS.stops.points,
        "fuel_stop",
        "stale-unknown-id",
        [10.0, 50.0],
      ),
    ]);
    act(() => {
      map.emit("click", { point: { x: 160, y: 120 } });
    });

    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(
      (map.sources.get(ROUTE_SELECTED_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(
      (map.sources.get(FOCUSED_MARKER_SOURCE_ID)?.data as GeoJSON.FeatureCollection).features,
    ).toHaveLength(0);
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it("honors top-down hit priority across overlapping icon markers and cluster counts", async () => {
    const mockState = getMapLibreMockState();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createRichTripPlan("e10") }} />,
    );
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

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
    const mockState = getMapLibreMockState();
    const initialPlan = createRichTripPlan("e10");

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: initialPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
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

    // Transitioning to a new plan via preset clears open popup and map highlight layers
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
      getButtonByText(harness.container, "München → Hamburg")!.click();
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
    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "ev_stop", "ev-1", [10.48, 49.78]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 140, y: 140 } });
    });
    expect(harness.container.querySelector('[data-map-popup="ev_stop"]')).not.toBeNull();

    act(() => {
      getButtonByText(harness.container, "Berlin → München")!.click();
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

  it("renders Trip Mode ev_stop popup with positive off-route distance and route progress", async () => {
    const mockState = getMapLibreMockState();
    const evTripPlan = createRichTripPlan("ev");

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: evTripPlan }} />);
    await flushAsyncImports();

    const map = mockState.instances[0]!;
    act(() => {
      map.emit("style.load");
    });

    map.queryRenderedFeatures.mockReturnValueOnce([
      createMockMarkerFeature(MAP_LAYER_IDS.stops.points, "ev_stop", "ev-1", [10.48, 49.78]),
    ]);
    act(() => {
      map.emit("click", { point: { x: 140, y: 140 } });
    });

    const popup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="ev_stop"]',
    );
    expect(popup).not.toBeNull();
    expect(popup?.querySelector('[data-ev-road-badge="A3"]')?.textContent).toBe("A3");
    expect(popup?.textContent).toContain("Ionity Geiselwind");
    expect(popup?.textContent).toContain("350 kW");
    expect(popup?.textContent).toContain("0.2 km off route");
    expect(popup?.textContent).toContain("At 212 km");
  });
});
