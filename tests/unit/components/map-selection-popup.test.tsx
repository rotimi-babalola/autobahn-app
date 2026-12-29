// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_LAYER_IDS } from "@/components/map-markers";
import { createMapLibreMockState } from "./maplibre-mock";
import {
  clickMapMarker,
  createMapLibreModuleMock,
  createRichTripPlan,
  mountReadyAppShell,
  stubResizeObserver,
} from "./map-test-helpers";
import { createComponentTestHarness, createSampleCorridorResponse } from "./test-helpers";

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

describe("MapSelectionPopup rendering, accessibility, dismissal, and live i18n (#91)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
    getMapLibreMockState().reset();
    stubResizeObserver();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders accessible React fuel_stop popup with design tokens, tabular metrics, savings badge, demo-price cue, navigation links, and dismisses via Close button and Escape", async () => {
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

    const map = await mountReadyAppShell(harness, getMapLibreMockState(), planWithDemoFuel);

    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);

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
    expect(popup?.textContent).not.toContain("Open");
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
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-dup-brand", [9.95, 49.79], {
      x: 110,
      y: 110,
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

  it("renders ev_stop popup in Corridor Mode with roadId badge, maxPowerKw, capped description lines, and navigation links while omitting 0 km off-route", async () => {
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

    const map = await mountReadyAppShell(harness, getMapLibreMockState(), corridorPlan);

    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "ev_stop", "ev-corridor", [10.48, 49.78], {
      x: 140,
      y: 140,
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

  it("renders Trip Mode ev_stop popup with positive off-route distance and route progress", async () => {
    const map = await mountReadyAppShell(harness, getMapLibreMockState(), createRichTripPlan("ev"));

    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "ev_stop", "ev-1", [10.48, 49.78], {
      x: 140,
      y: 140,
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

  it("renders closure, warning, roadwork, and weather_segment popups with semantic badges, metadata, null metric fallbacks, hazard pills, and ignores defaultPrevented Escape", async () => {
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

    const map = await mountReadyAppShell(harness, getMapLibreMockState(), detailedPlan);

    // Closure popup
    clickMapMarker(map, MAP_LAYER_IDS.closures.points, "closure", "cl-1", [8.57, 50.05], {
      x: 80,
      y: 80,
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

    // Warning popup (semantic badge, no Blocked pill) + defaultPrevented Escape ignored
    clickMapMarker(map, MAP_LAYER_IDS.warnings.points, "warning", "wa-1", [9.15, 49.97], {
      x: 82,
      y: 82,
    });
    const warningPopup = harness.container.querySelector('[data-map-popup="warning"]');
    expect(warningPopup?.querySelector('[data-category-badge="warning"]')?.textContent).toContain(
      "Warning",
    );
    expect(warningPopup?.querySelector('[data-blocked-badge="true"]')).toBeNull();
    expect(warningPopup?.textContent).toContain("Congestion near Aschaffenburg");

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

    // Roadwork popup
    clickMapMarker(map, MAP_LAYER_IDS.roadworks.points, "roadwork", "rw-1", [9.94, 49.77], {
      x: 85,
      y: 85,
    });
    const roadworkPopup = harness.container.querySelector('[data-map-popup="roadwork"]');
    expect(roadworkPopup?.querySelector('[data-category-badge="roadwork"]')?.textContent).toContain(
      "Roadwork",
    );
    expect(roadworkPopup?.textContent).toContain("Bridge work Würzburg");

    // Weather segment popup with null metric fallbacks and semantic hazard pills
    clickMapMarker(map, MAP_LAYER_IDS.weather.points, "weather_segment", "2", [8.6821, 50.1109], {
      x: 90,
      y: 90,
    });
    const weatherPopup = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="weather_segment"]',
    );
    expect(weatherPopup).not.toBeNull();
    expect(weatherPopup?.textContent).toContain("ETA");
    expect(weatherPopup?.textContent).toContain("Snow");
    expect(weatherPopup?.textContent).toContain("-1 °C");
    expect(weatherPopup?.textContent).toContain("40 km/h");
    const ddValues = Array.from(weatherPopup?.querySelectorAll("dd") ?? []).map(
      (el) => el.textContent,
    );
    expect(ddValues.filter((v) => v === "--")).toHaveLength(2);

    const icePill = weatherPopup?.querySelector('[data-hazard-pill="ice_risk"]');
    const windPill = weatherPopup?.querySelector('[data-hazard-pill="strong_wind"]');
    expect(icePill?.className).toContain("bg-status-closure-bg");
    expect(windPill?.className).toContain("bg-status-warning-bg");
  });

  it("omits external navigation links when a focused stop has invalid coordinates", async () => {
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

    await mountReadyAppShell(harness, getMapLibreMockState(), planWithBadStop);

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

  it("translates an open popup live between EN and DE without losing selection, layer visibility states, or re-panning the camera", async () => {
    const basePlan = createRichTripPlan("e10");
    const planWithDemoFuel = {
      ...basePlan,
      stops: {
        ...basePlan.stops,
        isDemoPrices: true,
      },
    };

    const map = await mountReadyAppShell(harness, getMapLibreMockState(), planWithDemoFuel);

    // Hide Roadworks so we can verify layer state survives language toggle
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Hide Roadworks on map"]')
        ?.click();
    });

    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);

    const enPopup = harness.container.querySelector('[role="dialog"][data-map-popup="fuel_stop"]');
    expect(enPopup?.getAttribute("aria-label")).toBe("Selected map item: Aral Autohof");
    expect(enPopup?.textContent).toContain("1.719 €/L");
    expect(enPopup?.textContent).toContain("0.9 km off route");
    expect(enPopup?.textContent).not.toContain("Open");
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
    expect(dePopup?.textContent).not.toContain("Geöffnet");
    expect(dePopup?.textContent).toContain("Tankerkönig-Demopreise aktiv");
    expect(dePopup?.querySelector('button[aria-label="Details schließen"]')).not.toBeNull();

    // Hidden Roadworks layer stays hidden and camera does not re-pan
    expect(
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Baustellen auf der Karte anzeigen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(map.easeTo).not.toHaveBeenCalled();
  });
});
