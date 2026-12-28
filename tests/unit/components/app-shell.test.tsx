// @vitest-environment happy-dom
import { act, StrictMode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppShell,
  type AppShellController,
  type AppShellSlotProps,
  type MapFocusTarget,
} from "@/components/AppShell";
import { LOCALE_STORAGE_KEY, type Locale } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
} from "./test-helpers";

const SAMPLE_TRIP_PLAN: TripPlanResponse = createSampleTripResponse({
  route: {
    mode: "trip",
    departureIso: "2026-11-15T14:30:00Z",
    distanceKm: 118,
    durationMinutes: 95,
    geometry: [
      { lat: 50.05, lon: 8.57 },
      { lat: 49.768, lon: 9.94 },
    ],
    autobahnIds: ["A3", "A7"],
    waypoints: [],
    statesCrossed: ["HE", "BY"],
  },
  autobahn: {
    roadsQueried: ["A3", "A7"],
    roadworks: [],
    closures: [],
    warnings: [],
    parking: [],
    evStations: [],
    degradedSources: [],
  },
  intelligence: {
    weatherAlongRoute: [],
    alerts: [],
    holidayAdvisories: [],
    summary: {
      overallRisk: "moderate",
      reasons: ["roadworks_active"],
    },
    degradedSources: [],
  },
  stops: {
    vehicleType: "ev",
    fuelStops: [],
    evStops: [],
    isDemoPrices: false,
    degradedSources: [],
  },
});

const SAMPLE_EMPTY_METADATA_TRIP_PLAN: TripPlanResponse = {
  ...SAMPLE_TRIP_PLAN,
  route: {
    ...SAMPLE_TRIP_PLAN.route,
    autobahnIds: [],
    statesCrossed: [],
  },
};

const SAMPLE_CORRIDOR_PLAN: TripPlanResponse = {
  route: {
    mode: "corridor",
    departureIso: "2026-11-15T14:30:00Z",
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: [],
  },
  autobahn: {
    roadsQueried: ["A3"],
    roadworks: [
      {
        id: "rw-1",
        roadId: "A3",
        kind: "roadwork",
        title: "Roadworks near Würzburg",
        subtitle: "Lane narrowed",
        description: ["Left lane closed"],
        point: { lat: 49.78, lon: 9.95 },
        isBlocked: false,
      },
      {
        id: "rw-2",
        roadId: "A3",
        kind: "roadwork",
        title: "Bridge work",
        subtitle: "Speed limit 80",
        description: [],
        point: { lat: 50.02, lon: 8.6 },
        isBlocked: false,
      },
    ],
    closures: [
      {
        id: "cl-1",
        roadId: "A3",
        kind: "closure",
        title: "Full closure overnight",
        subtitle: "22:00–05:00",
        description: [],
        point: { lat: 50.1, lon: 8.7 },
        isBlocked: true,
      },
    ],
    warnings: [
      {
        id: "wa-1",
        roadId: "A3",
        kind: "warning",
        title: "Slow traffic",
        subtitle: "4 km queue",
        description: [],
        point: { lat: 49.9, lon: 9.2 },
        isBlocked: false,
      },
      {
        id: "wa-2",
        roadId: "A3",
        kind: "warning",
        title: "Broken-down vehicle",
        subtitle: "Hard shoulder",
        description: [],
        point: { lat: 49.85, lon: 9.5 },
        isBlocked: false,
      },
      {
        id: "wa-3",
        roadId: "A3",
        kind: "warning",
        title: "Debris reported",
        subtitle: "Right lane",
        description: [],
        point: { lat: 49.82, lon: 9.7 },
        isBlocked: false,
      },
    ],
    parking: [],
    evStations: [],
    degradedSources: [],
  },
  intelligence: {
    weatherAlongRoute: [],
    alerts: [],
    holidayAdvisories: [],
    summary: {
      overallRisk: "high",
      reasons: ["closures_active"],
    },
    degradedSources: [],
  },
  stops: {
    vehicleType: "diesel",
    fuelStops: [],
    evStops: [],
    isDemoPrices: false,
    degradedSources: [],
  },
  degradedSources: [],
};

describe("AppShell, AppHeader, and ModeSwitcher (#69)", () => {
  const harness = createComponentTestHarness();
  let container: HTMLDivElement;

  const renderIntoDom = harness.render;

  beforeEach(() => {
    harness.setup();
    container = harness.container;
  });

  afterEach(() => {
    harness.teardown();
  });

  it("hydrates with zero mismatches or errors when localStorage holds persisted 'de' locale and initializes departure time only post-mount", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");

    let clientDepartureValue: string | undefined;

    const element = (
      <I18nProvider>
        <AppShell
          renderTripPanel={(controller) => {
            clientDepartureValue = controller.departureValue;
            return <output data-testid="departure-value">{controller.departureValue}</output>;
          }}
        />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(ssrHtml).toContain("Bahnblick");
    expect(ssrHtml).toContain('<output data-testid="departure-value"></output>');

    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe("de");

    const deButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sprache auf Deutsch umstellen"]',
    );
    const enButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sprache auf Englisch umstellen"]',
    );
    expect(deButton?.getAttribute("aria-pressed")).toBe("true");
    expect(enButton?.getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).toContain("Bereit zur Planung");

    expect(clientDepartureValue).toBeTruthy();
    expect(localDateTimeToIso(clientDepartureValue!)).not.toBeNull();
  });

  it("renders accessible EN/DE header switcher that updates all visible copy, html lang, and localStorage without losing active shell state", () => {
    renderIntoDom(
      <AppShell
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="set-origin-draft"
              onClick={() =>
                controller.setTripDraft((prev) => ({ ...prev, originText: "München" }))
              }
            >
              Set draft
            </button>
            <button
              type="button"
              data-testid="set-vehicle-ev"
              onClick={() => controller.setVehicleType("ev")}
            >
              Set EV
            </button>
            <output data-testid="draft-origin">{controller.tripDraft.originText}</output>
            <output data-testid="selected-vehicle">{controller.vehicleType}</output>
          </div>
        )}
      />,
    );

    const header = container.querySelector("header");
    expect(header).not.toBeNull();
    expect(header?.textContent).toContain("Bahnblick");

    const langGroup = header?.querySelector('[role="group"][aria-label="Language"]');
    expect(langGroup).not.toBeNull();

    const enButton = langGroup?.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch language to English"]',
    );
    const deButton = langGroup?.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch language to German"]',
    );
    expect(enButton?.textContent).toBe("EN");
    expect(deButton?.textContent).toBe("DE");
    expect(enButton?.getAttribute("aria-pressed")).toBe("true");
    expect(deButton?.getAttribute("aria-pressed")).toBe("false");

    // Mutate shell state before toggling language
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-origin-draft"]')?.click();
      container.querySelector<HTMLButtonElement>('[data-testid="set-vehicle-ev"]')?.click();
    });

    expect(container.querySelector('[data-testid="draft-origin"]')?.textContent).toBe("München");
    expect(container.querySelector('[data-testid="selected-vehicle"]')?.textContent).toBe("ev");

    // Toggle to DE
    act(() => {
      deButton?.click();
    });

    expect(document.documentElement.lang).toBe("de");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(header?.querySelector('[role="group"][aria-label="Sprache"]')).not.toBeNull();
    expect(
      header
        ?.querySelector('button[aria-label="Sprache auf Deutsch umstellen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      header
        ?.querySelector('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(container.textContent).toContain("Bereit zur Planung");
    expect(header?.textContent).toContain("Bahnblick");

    // Active shell state preserved
    expect(container.querySelector('[data-testid="draft-origin"]')?.textContent).toBe("München");
    expect(container.querySelector('[data-testid="selected-vehicle"]')?.textContent).toBe("ev");

    // Toggle back to EN
    act(() => {
      header
        ?.querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });

    expect(document.documentElement.lang).toBe("en");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(container.textContent).toContain("Ready to plan");
    expect(container.querySelector('[data-testid="draft-origin"]')?.textContent).toBe("München");
    expect(container.querySelector('[data-testid="selected-vehicle"]')?.textContent).toBe("ev");
  });

  it("switches between Trip Planner and Corridor Explorer via pointer and WAI-ARIA keyboard navigation (including wrap-around and modifier-key pass-through) while preserving per-mode draft state", () => {
    renderIntoDom(
      <AppShell
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="update-trip-draft"
              onClick={() =>
                controller.setTripDraft((prev) => ({
                  ...prev,
                  originText: "Frankfurt",
                  destinationText: "Köln",
                }))
              }
            >
              Fill trip
            </button>
            <output data-testid="trip-draft-summary">
              {`${controller.tripDraft.originText}|${controller.tripDraft.destinationText}`}
            </output>
          </div>
        )}
        renderCorridorPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="update-corridor-draft"
              onClick={() => controller.setCorridorDraft({ roadId: "A3" })}
            >
              Fill corridor
            </button>
            <output data-testid="corridor-draft-summary">{controller.corridorDraft.roadId}</output>
          </div>
        )}
      />,
    );

    const tablist = container.querySelector('[role="tablist"][aria-label="Planning mode"]');
    expect(tablist).not.toBeNull();

    const tabs = Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    expect(tabs).toHaveLength(2);

    const [tripTab, corridorTab] = tabs;
    expect(tripTab?.textContent).toBe("Trip Planner");
    expect(corridorTab?.textContent).toBe("Corridor Explorer");

    // Default state: Trip Planner selected, roving tabIndex, valid aria-controls <-> aria-labelledby
    expect(tripTab?.getAttribute("aria-selected")).toBe("true");
    expect(tripTab?.tabIndex).toBe(0);
    expect(corridorTab?.getAttribute("aria-selected")).toBe("false");
    expect(corridorTab?.tabIndex).toBe(-1);

    const tripPanelId = tripTab?.getAttribute("aria-controls");
    const corridorPanelId = corridorTab?.getAttribute("aria-controls");
    expect(tripPanelId).toBeTruthy();
    expect(corridorPanelId).toBeTruthy();

    const tripPanel = container.querySelector<HTMLElement>(`#${CSS.escape(tripPanelId!)}`);
    const corridorPanel = container.querySelector<HTMLElement>(`#${CSS.escape(corridorPanelId!)}`);
    expect(tripPanel?.getAttribute("role")).toBe("tabpanel");
    expect(tripPanel?.getAttribute("aria-labelledby")).toBe(tripTab?.id);
    expect(tripPanel?.hidden).toBe(false);
    expect(corridorPanel?.getAttribute("role")).toBe("tabpanel");
    expect(corridorPanel?.getAttribute("aria-labelledby")).toBe(corridorTab?.id);
    expect(corridorPanel?.hidden).toBe(true);

    // Populate Trip Planner draft
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="update-trip-draft"]')?.click();
    });
    expect(container.querySelector('[data-testid="trip-draft-summary"]')?.textContent).toBe(
      "Frankfurt|Köln",
    );

    // Modifier-key shortcuts (Alt+ArrowLeft, Meta+ArrowLeft, Ctrl+ArrowRight) are NOT intercepted
    for (const init of [
      { key: "ArrowLeft", altKey: true },
      { key: "ArrowLeft", metaKey: true },
      { key: "ArrowRight", ctrlKey: true },
    ]) {
      const modEvent = new KeyboardEvent("keydown", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        tripTab?.focus();
        tripTab?.dispatchEvent(modEvent);
      });
      expect(modEvent.defaultPrevented).toBe(false);
      expect(tripTab?.getAttribute("aria-selected")).toBe("true");
    }

    // True wrap-around: ArrowLeft from index 0 (Trip Planner) wraps to index 1 (Corridor Explorer)
    act(() => {
      tripTab?.focus();
      tripTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(corridorTab?.getAttribute("aria-selected")).toBe("true");
    expect(corridorTab?.tabIndex).toBe(0);
    expect(tripTab?.getAttribute("aria-selected")).toBe("false");
    expect(tripTab?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(corridorTab);
    expect(corridorPanel?.hidden).toBe(false);
    expect(tripPanel?.hidden).toBe(true);

    // Populate Corridor draft
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="update-corridor-draft"]')?.click();
    });
    expect(container.querySelector('[data-testid="corridor-draft-summary"]')?.textContent).toBe(
      "A3",
    );

    // True wrap-around: ArrowRight from index 1 (Corridor Explorer) wraps to index 0 (Trip Planner)
    act(() => {
      corridorTab?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(tripTab?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tripTab);
    expect(tripPanel?.hidden).toBe(false);
    expect(corridorPanel?.hidden).toBe(true);
    expect(container.querySelector('[data-testid="trip-draft-summary"]')?.textContent).toBe(
      "Frankfurt|Köln",
    );

    // End jumps to Corridor Explorer, Home jumps to Trip Planner
    act(() => {
      tripTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(corridorTab?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(corridorTab);
    expect(container.querySelector('[data-testid="corridor-draft-summary"]')?.textContent).toBe(
      "A3",
    );

    act(() => {
      corridorTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(tripTab?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tripTab);

    // Pointer click switches cleanly too
    act(() => {
      corridorTab?.click();
    });
    expect(corridorTab?.getAttribute("aria-selected")).toBe("true");
    expect(corridorPanel?.hidden).toBe(false);
  });

  it("toggles mobile Map ↔ List pill switcher and bottom sheet without unmounting or duplicating form subtrees", () => {
    let mountCount = 0;

    function StatefulFormProbe({
      value,
      onChange,
    }: {
      readonly value: string;
      readonly onChange: (next: string) => void;
    }) {
      useEffect(() => {
        mountCount += 1;
      }, []);

      return (
        <div>
          <input
            type="text"
            aria-label="Draft origin probe"
            data-testid="probe-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <button type="button" data-testid="set-berlin" onClick={() => onChange("Berlin")}>
            Set Berlin
          </button>
        </div>
      );
    }

    renderIntoDom(
      <AppShell
        renderTripPanel={(controller) => (
          <StatefulFormProbe
            value={controller.tripDraft.originText}
            onChange={(next) => controller.setTripDraft((prev) => ({ ...prev, originText: next }))}
          />
        )}
      />,
    );

    const viewGroup = container.querySelector('[role="group"][aria-label="View mode"]');
    expect(viewGroup).not.toBeNull();

    const listButton = viewGroup?.querySelector<HTMLButtonElement>("button:first-of-type");
    const mapButton = viewGroup?.querySelector<HTMLButtonElement>("button:last-of-type");
    expect(listButton?.textContent).toBe("List");
    expect(mapButton?.textContent).toBe("Map");
    expect(listButton?.getAttribute("aria-pressed")).toBe("true");
    expect(mapButton?.getAttribute("aria-pressed")).toBe("false");

    const sheetToggle = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse planning panel"]',
    );
    expect(sheetToggle).not.toBeNull();
    expect(sheetToggle?.getAttribute("aria-expanded")).toBe("true");
    const sheetBodyId = sheetToggle?.getAttribute("aria-controls");
    expect(sheetBodyId).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(sheetBodyId!)}`)).not.toBeNull();

    // Verify single mounted form subtree and set state
    expect(container.querySelectorAll('[data-testid="probe-input"]')).toHaveLength(1);
    const inputBefore = container.querySelector<HTMLInputElement>('[data-testid="probe-input"]');
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-berlin"]')?.click();
    });
    expect(inputBefore?.value).toBe("Berlin");
    expect(mountCount).toBe(1);

    // Switch to Map via pill switcher
    act(() => {
      mapButton?.click();
    });

    expect(mapButton?.getAttribute("aria-pressed")).toBe("true");
    expect(listButton?.getAttribute("aria-pressed")).toBe("false");
    const expandToggle = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand planning panel"]',
    );
    expect(expandToggle?.getAttribute("aria-expanded")).toBe("false");

    // Still single mounted instance with preserved state
    expect(container.querySelectorAll('[data-testid="probe-input"]')).toHaveLength(1);
    expect(container.querySelector<HTMLInputElement>('[data-testid="probe-input"]')).toBe(
      inputBefore,
    );
    expect(inputBefore?.value).toBe("Berlin");
    expect(mountCount).toBe(1);

    // Expand again via bottom sheet grab handle
    act(() => {
      expandToggle?.click();
    });
    expect(listButton?.getAttribute("aria-pressed")).toBe("true");
    expect(mapButton?.getAttribute("aria-pressed")).toBe("false");
    expect(
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Collapse planning panel"]')
        ?.getAttribute("aria-expanded"),
    ).toBe("true");
    expect(inputBefore?.value).toBe("Berlin");
    expect(mountCount).toBe(1);

    // Language switch updates mobile switcher and bottom-sheet labels in DE
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(container.querySelector('[role="group"][aria-label="Ansicht wechseln"]')).not.toBeNull();
    expect(listButton?.textContent).toBe("Liste");
    expect(mapButton?.textContent).toBe("Karte");
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label="Planungsbereich einklappen"]'),
    ).not.toBeNull();
  });

  it("renders calm monochrome fallback surfaces across empty, loading, error, and loaded states while deriving metadata strictly from the loaded plan", async () => {
    let pendingDeferred = createDeferred<TripPlanResponse>();

    renderIntoDom(
      <AppShell
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="run-trip"
              onClick={() => {
                pendingDeferred = createDeferred<TripPlanResponse>();
                void controller.runPlanRequest("trip", () => pendingDeferred.promise);
              }}
            >
              Run trip
            </button>
            <button
              type="button"
              data-testid="switch-vehicle-diesel"
              onClick={() => controller.setVehicleType("diesel")}
            >
              Diesel
            </button>
          </div>
        )}
        renderCorridorPanel={() => <div data-testid="corridor-probe" />}
      />,
    );

    const resultsRegion = () => container.querySelector('[aria-label="Trip results"]');
    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    // 1. Empty state
    expect(resultsRegion()?.textContent).toContain("Ready to plan");
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );

    // 2. Loading state reflects requestMode ("trip") even if user peeks at Corridor tab
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="run-trip"]')?.click();
    });
    expect(resultsRegion()?.querySelector('[role="status"]')?.textContent).toContain(
      "Planning trip…",
    );
    expect(mapRegion()?.textContent).toContain("Loading interactive map…");

    // 3. Loaded trip plan state
    await act(async () => {
      pendingDeferred.resolve(SAMPLE_TRIP_PLAN);
      await pendingDeferred.promise;
    });
    expect(resultsRegion()?.textContent).toContain("Route overview");
    expect(resultsRegion()?.textContent).toContain("118 km");
    expect(resultsRegion()?.textContent).toContain("1 h 35 min");
    expect(resultsRegion()?.textContent).toContain("A3, A7");
    expect(resultsRegion()?.textContent).toContain("Hesse, Bavaria");
    expect(resultsRegion()?.textContent).toContain("EV");
    expect(resultsRegion()?.textContent).toContain("Caution");
    expect(mapRegion()?.textContent).toContain("Active route loaded: 118 km, 1 h 35 min");

    // Changing active tab to Corridor Explorer & live vehicleType to Diesel must NOT relabel the loaded Trip EV plan
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="switch-vehicle-diesel"]')?.click();
      tabs[1]?.click();
    });
    expect(resultsRegion()?.textContent).toContain("Route overview");
    expect(resultsRegion()?.textContent).not.toContain("Corridor overview");
    expect(resultsRegion()?.textContent).toContain("EV");
    expect(resultsRegion()?.textContent).not.toContain("Diesel");

    // Switching to DE updates formatted metadata, states, vehicle, and map summary immediately
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deResults = container.querySelector('[aria-label="Routenergebnisse"]');
    const deMap = container.querySelector('[aria-label="Interaktive Autobahnkarte"]');
    expect(deResults?.textContent).toContain("Routenübersicht");
    expect(deResults?.textContent).toContain("118 km");
    expect(deResults?.textContent).toContain("1 Std. 35 Min.");
    expect(deResults?.textContent).toContain("Hessen, Bayern");
    expect(deResults?.textContent).toContain("Elektro (EV)");
    expect(deResults?.textContent).toContain("Vorsicht");
    expect(deMap?.textContent).toContain("Aktive Route geladen: 118 km, 1 Std. 35 Min.");

    // Switch back to EN and trigger an error — error must clear the stale plan on the map too
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
      tabs[0]?.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="run-trip"]')?.click();
    });
    await act(async () => {
      pendingDeferred.reject(new Error("Routing service is temporarily unavailable."));
      await Promise.resolve();
    });
    const alert = resultsRegion()?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Unable to load live conditions");
    expect(alert?.textContent).toContain("Routing service is temporarily unavailable.");
    expect(mapRegion()?.textContent).not.toContain("Active route loaded");
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );
  });

  it("renders Corridor plans cleanly without 0 km / 0 min and handles empty autobahnIds/statesCrossed arrays in EN and DE", () => {
    // 1. Real Corridor plan (distanceKm: 0, durationMinutes: 0, statesCrossed: [])
    renderIntoDom(
      <AppShell
        initialMode="trip"
        initialVehicleType="e10"
        initialRequestState={{ status: "ready", plan: SAMPLE_CORRIDOR_PLAN }}
      />,
    );

    const resultsRegion = () => container.querySelector('[aria-label="Trip results"]');
    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    expect(resultsRegion()?.textContent).toContain("Corridor overview");
    expect(resultsRegion()?.textContent).toContain("A3");
    expect(resultsRegion()?.textContent).toContain("Diesel");
    expect(resultsRegion()?.textContent).toContain("Expect Delays");
    expect(resultsRegion()?.textContent).toContain("Closures1");
    expect(resultsRegion()?.textContent).toContain("Roadworks2");
    expect(resultsRegion()?.textContent).toContain("Warnings3");
    expect(resultsRegion()?.textContent).not.toContain("0 km");
    expect(resultsRegion()?.textContent).not.toContain("0 min");
    expect(mapRegion()?.textContent).toContain("Live corridor conditions loaded for A3");
    expect(mapRegion()?.textContent).not.toContain("0 km");
    expect(mapRegion()?.textContent).not.toContain("0 min");

    // Check German translations for corridor fallback
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
      "Korridorübersicht",
    );
    expect(
      container.querySelector('[aria-label="Interaktive Autobahnkarte"]')?.textContent,
    ).toContain("Live-Korridorbedingungen für A3 geladen");

    // 2. Trip plan with empty autobahnIds and statesCrossed renders None / Keine
    harness.unmount();
    window.localStorage.clear();

    renderIntoDom(
      <AppShell initialRequestState={{ status: "ready", plan: SAMPLE_EMPTY_METADATA_TRIP_PLAN }} />,
    );
    const enText = container.querySelector('[aria-label="Trip results"]')?.textContent ?? "";
    expect(enText).toContain("AutobahnenNone");
    expect(enText).toContain("States crossedNone");

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deText = container.querySelector('[aria-label="Routenergebnisse"]')?.textContent ?? "";
    expect(deText).toContain("AutobahnenKeine");
    expect(deText).toContain("Durchfahrene BundesländerKeine");
  });

  it("passes atomic requestState to custom renderResults/renderMap slots, resets loading on cancellation, and isolates draft keystrokes from Map and Results re-renders", async () => {
    const capturedSignals: AbortSignal[] = [];
    const deferreds: Array<ReturnType<typeof createDeferred<TripPlanResponse>>> = [];
    let resultsRenderCount = 0;
    let mapRenderCount = 0;

    const renderResults = ({ requestState }: AppShellSlotProps) => {
      resultsRenderCount += 1;
      const summary =
        requestState.status === "ready"
          ? `ready:${requestState.plan.route.distanceKm}`
          : requestState.status === "loading"
            ? `loading:${requestState.requestMode}`
            : requestState.status === "error"
              ? `error:${requestState.error}`
              : "idle";
      return <div data-testid="custom-results">{summary}</div>;
    };

    const renderMap = ({ requestState }: AppShellSlotProps) => {
      mapRenderCount += 1;
      const summary =
        requestState.status === "ready"
          ? `ready:${requestState.plan.route.autobahnIds.join(",")}`
          : requestState.status;
      return <div data-testid="custom-map">{summary}</div>;
    };

    renderIntoDom(
      <AppShell
        initialMode="trip"
        initialRequestState={{ status: "ready", plan: SAMPLE_TRIP_PLAN }}
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="type-origin"
              onClick={() =>
                controller.setTripDraft((prev) => ({
                  ...prev,
                  originText: `${prev.originText}a`,
                }))
              }
            >
              Type origin
            </button>
            <button
              type="button"
              data-testid="change-vehicle"
              onClick={() => controller.setVehicleType("diesel")}
            >
              Change vehicle
            </button>
            <button
              type="button"
              data-testid="start-req"
              onClick={() => {
                const deferred = createDeferred<TripPlanResponse>();
                deferreds.push(deferred);
                void controller.runPlanRequest("corridor", (signal) => {
                  capturedSignals.push(signal);
                  return deferred.promise;
                });
              }}
            >
              Start
            </button>
            <button
              type="button"
              data-testid="cancel-req"
              onClick={() => controller.cancelActiveRequest()}
            >
              Cancel
            </button>
            <output data-testid="origin-len">{controller.tripDraft.originText.length}</output>
          </div>
        )}
        renderResults={renderResults}
        renderMap={renderMap}
      />,
    );

    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe(
      "ready:118",
    );
    expect(container.querySelector('[data-testid="custom-map"]')?.textContent).toBe("ready:A3,A7");
    expect(resultsRenderCount).toBe(1);
    expect(mapRenderCount).toBe(1);

    // Keystrokes, vehicle toggles, and mode switches must NOT re-render Results or Map slots
    act(() => {
      const typeBtn = container.querySelector<HTMLButtonElement>('[data-testid="type-origin"]');
      typeBtn?.click();
      typeBtn?.click();
      typeBtn?.click();
      container.querySelector<HTMLButtonElement>('[data-testid="change-vehicle"]')?.click();
    });
    expect(container.querySelector('[data-testid="origin-len"]')?.textContent).toBe("3");
    expect(resultsRenderCount).toBe(1);
    expect(mapRenderCount).toBe(1);

    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="start-req"]');
    const cancelBtn = container.querySelector<HTMLButtonElement>('[data-testid="cancel-req"]');

    // Start request #1 -> loading:corridor
    act(() => {
      startBtn?.click();
    });
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0]?.aborted).toBe(false);
    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe(
      "loading:corridor",
    );
    expect(container.querySelector('[data-testid="custom-map"]')?.textContent).toBe("loading");

    // Starting request #2 aborts #1 and keeps loading active
    act(() => {
      startBtn?.click();
    });
    expect(capturedSignals).toHaveLength(2);
    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(capturedSignals[1]?.aborted).toBe(false);
    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe(
      "loading:corridor",
    );

    // Explicit cancellation aborts #2 AND immediately resets loading to idle (never stuck!)
    act(() => {
      cancelBtn?.click();
    });
    expect(capturedSignals[1]?.aborted).toBe(true);
    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe("idle");
    expect(container.querySelector('[data-testid="custom-map"]')?.textContent).toBe("idle");

    // Late rejection of cancelled request does not flip UI into error
    await act(async () => {
      deferreds[1]?.reject(new DOMException("Aborted", "AbortError"));
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe("idle");

    // Unmounting aborts any remaining in-flight request
    act(() => {
      startBtn?.click();
    });
    expect(capturedSignals[2]?.aborted).toBe(false);

    harness.unmount();
    expect(capturedSignals[2]?.aborted).toBe(true);
  });

  it("captures transient Trip Planner session state in memory before an in-app locale switch and restores it exactly once across unmount/remount without redundant fetches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const localStorageSetItemSpy = vi.spyOn(window.localStorage, "setItem");
    const sessionStorageSetItemSpy = vi.spyOn(window.sessionStorage, "setItem");
    const onLocaleChange = vi.fn();

    const observed: {
      controller: AppShellController | null;
      mapSlot: AppShellSlotProps | null;
    } = {
      controller: null,
      mapSlot: null,
    };

    const focusedFuelStop: MapFocusTarget = {
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 49.78, lon: 9.95 },
    };

    const renderLocalizedShell = (locale: Locale) => (
      <I18nProvider initialLocale={locale} onLocaleChange={onLocaleChange}>
        <AppShell
          renderTripPanel={(controller) => {
            observed.controller = controller;
            return (
              <div data-testid="trip-state-probe">
                {`${controller.mode}|${controller.vehicleType}|${controller.departureValue}|${controller.tripDraft.originText}|${controller.tripDraft.destinationText}|${controller.corridorDraft.roadId}`}
              </div>
            );
          }}
          renderCorridorPanel={() => <div data-testid="corridor-stub" />}
          renderSavedTripsBar={() => null}
          renderMap={(slotProps) => {
            observed.mapSlot = slotProps;
            return (
              <output data-testid="map-focus-state">
                {slotProps.focusedItem
                  ? `${slotProps.focusedItem.kind}:${slotProps.focusedItem.id}`
                  : "none"}
              </output>
            );
          }}
        />
      </I18nProvider>
    );

    let localRoot: Root | null = null;
    const mountLocalized = (locale: Locale) => {
      act(() => {
        localRoot = createRoot(container);
        localRoot.render(renderLocalizedShell(locale));
      });
    };
    const unmountLocalized = () => {
      if (localRoot) {
        act(() => {
          localRoot?.unmount();
        });
        localRoot = null;
      }
      observed.controller = null;
      observed.mapSlot = null;
    };

    try {
      mountLocalized("en");

      // Populate all transient Trip Planner session fields
      await act(async () => {
        observed.controller?.setVehicleType("ev");
        observed.controller?.setDepartureValue("2026-11-15T14:30");
        observed.controller?.setTripDraft({
          originText: MUNICH_SUGGESTION.label,
          originSuggestion: MUNICH_SUGGESTION,
          destinationText: HAMBURG_SUGGESTION.label,
          destinationSuggestion: HAMBURG_SUGGESTION,
        });
        observed.controller?.setCorridorDraft({ roadId: "A9" });
        await observed.controller?.runPlanRequest("trip", async () => SAMPLE_TRIP_PLAN);
      });

      act(() => {
        observed.mapSlot?.onFocusItem(focusedFuelStop);
        observed.controller?.setMobileView("map");
      });

      expect(container.querySelector('[data-testid="map-focus-state"]')?.textContent).toBe(
        "fuel_stop:fuel-1",
      );
      expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");

      fetchSpy.mockClear();
      localStorageSetItemSpy.mockClear();
      sessionStorageSetItemSpy.mockClear();

      // Trigger in-app locale switch via AppHeader DE button
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });

      expect(onLocaleChange).toHaveBeenCalledTimes(1);
      expect(onLocaleChange).toHaveBeenCalledWith("de");

      // Handoff must live strictly in JS memory (never written to sessionStorage or extra localStorage keys)
      expect(sessionStorageSetItemSpy).not.toHaveBeenCalled();
      expect(localStorageSetItemSpy).toHaveBeenCalledTimes(1);
      expect(localStorageSetItemSpy).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, "de");

      // Simulate Next.js [locale] route transition: unmount /en and mount /de
      unmountLocalized();
      mountLocalized("de");

      expect(document.documentElement.lang).toBe("de");
      expect(container.querySelector('[data-testid="trip-state-probe"]')?.textContent).toBe(
        `trip|ev|2026-11-15T14:30|${MUNICH_SUGGESTION.label}|${HAMBURG_SUGGESTION.label}|A9`,
      );
      expect(observed.controller?.tripDraft.originSuggestion).toEqual(MUNICH_SUGGESTION);
      expect(observed.controller?.tripDraft.destinationSuggestion).toEqual(HAMBURG_SUGGESTION);
      expect(observed.controller?.requestState).toEqual({
        status: "ready",
        plan: SAMPLE_TRIP_PLAN,
      });
      expect(container.querySelector('[data-testid="map-focus-state"]')?.textContent).toBe(
        "fuel_stop:fuel-1",
      );
      expect(observed.mapSlot?.focusedItem).toEqual(focusedFuelStop);
      expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");
      expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
        "Routenübersicht",
      );
      expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
        "118 km",
      );
      expect(fetchSpy).not.toHaveBeenCalled();

      // Subsequent fresh mount without a locale switch (simulating reload) starts with clean defaults
      unmountLocalized();
      mountLocalized("de");

      expect(observed.controller?.mode).toBe("trip");
      expect(observed.controller?.vehicleType).toBe("e10");
      expect(observed.controller?.tripDraft).toEqual({
        originText: "",
        originSuggestion: null,
        destinationText: "",
        destinationSuggestion: null,
      });
      expect(observed.controller?.corridorDraft).toEqual({ roadId: "" });
      expect(observed.controller?.requestState).toEqual({ status: "idle" });
      expect(observed.mapSlot?.focusedItem).toBeNull();
      expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("list");
      expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
        "Bereit zur Planung",
      );
    } finally {
      unmountLocalized();
    }
  });

  it("preserves active Corridor Explorer sessions across StrictMode unmount/remount round-trips (EN -> DE -> EN) and normalizes in-flight loading state on handoff", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onLocaleChange = vi.fn();

    const observed: {
      controller: AppShellController | null;
      mapSlot: AppShellSlotProps | null;
    } = {
      controller: null,
      mapSlot: null,
    };

    const focusedClosure: MapFocusTarget = {
      kind: "closure",
      id: "cl-1",
      point: { lat: 50.1, lon: 8.7 },
    };

    const renderStrictLocalizedShell = (locale: Locale) => (
      <StrictMode>
        <I18nProvider initialLocale={locale} onLocaleChange={onLocaleChange}>
          <AppShell
            renderTripPanel={() => <div data-testid="trip-stub" />}
            renderCorridorPanel={(controller) => {
              observed.controller = controller;
              return (
                <div data-testid="corridor-state-probe">
                  {`${controller.mode}|${controller.vehicleType}|${controller.departureValue}|${controller.corridorDraft.roadId}`}
                </div>
              );
            }}
            renderSavedTripsBar={() => null}
            renderMap={(slotProps) => {
              observed.mapSlot = slotProps;
              return (
                <output data-testid="strict-map-focus">
                  {slotProps.focusedItem
                    ? `${slotProps.focusedItem.kind}:${slotProps.focusedItem.id}`
                    : "none"}
                </output>
              );
            }}
          />
        </I18nProvider>
      </StrictMode>
    );

    let localRoot: Root | null = null;
    const mountStrict = (locale: Locale) => {
      act(() => {
        localRoot = createRoot(container);
        localRoot.render(renderStrictLocalizedShell(locale));
      });
    };
    const unmountStrict = () => {
      if (localRoot) {
        act(() => {
          localRoot?.unmount();
        });
        localRoot = null;
      }
      observed.controller = null;
      observed.mapSlot = null;
    };

    try {
      mountStrict("en");

      await act(async () => {
        observed.controller?.setMode("corridor");
        observed.controller?.setVehicleType("diesel");
        observed.controller?.setDepartureValue("2026-11-16T08:15");
        observed.controller?.setCorridorDraft({ roadId: "A3" });
        await observed.controller?.runPlanRequest("corridor", async () => SAMPLE_CORRIDOR_PLAN);
      });

      act(() => {
        observed.mapSlot?.onFocusItem(focusedClosure);
        observed.controller?.setMobileView("map");
      });

      fetchSpy.mockClear();

      // Clicking already-active EN is a no-op (does not trigger navigation)
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to English"]')
          ?.click();
      });
      expect(onLocaleChange).not.toHaveBeenCalled();

      // Switch EN -> DE under StrictMode
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });
      expect(onLocaleChange).toHaveBeenCalledWith("de");

      unmountStrict();
      mountStrict("de");

      expect(container.querySelector('[data-testid="corridor-state-probe"]')?.textContent).toBe(
        "corridor|diesel|2026-11-16T08:15|A3",
      );
      expect(observed.controller?.requestState).toEqual({
        status: "ready",
        plan: SAMPLE_CORRIDOR_PLAN,
      });
      expect(observed.mapSlot?.focusedItem).toEqual(focusedClosure);
      expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");
      expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
        "Korridorübersicht",
      );
      expect(fetchSpy).not.toHaveBeenCalled();

      // Round-trip DE -> EN preserves Corridor session again
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
          ?.click();
      });
      expect(onLocaleChange).toHaveBeenCalledWith("en");

      unmountStrict();
      mountStrict("en");

      expect(container.querySelector('[data-testid="corridor-state-probe"]')?.textContent).toBe(
        "corridor|diesel|2026-11-16T08:15|A3",
      );
      expect(observed.controller?.requestState).toEqual({
        status: "ready",
        plan: SAMPLE_CORRIDOR_PLAN,
      });
      expect(observed.mapSlot?.focusedItem).toEqual(focusedClosure);
      expect(container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
        "Corridor overview",
      );
      expect(fetchSpy).not.toHaveBeenCalled();

      // Start an in-flight loading request, then switch EN -> DE before it resolves:
      // the remounted shell must normalize loading -> idle instead of spinning forever.
      const pending = createDeferred<TripPlanResponse>();
      act(() => {
        void observed.controller?.runPlanRequest("corridor", () => pending.promise);
      });
      expect(observed.controller?.requestState).toEqual({
        status: "loading",
        requestMode: "corridor",
      });

      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });

      unmountStrict();
      mountStrict("de");

      expect(observed.controller?.mode).toBe("corridor");
      expect(observed.controller?.corridorDraft).toEqual({ roadId: "A3" });
      expect(observed.controller?.requestState).toEqual({ status: "idle" });
      expect(observed.mapSlot?.focusedItem).toBeNull();
    } finally {
      unmountStrict();
    }
  });

  it("hydrates AppShell with authoritative initialLocale='de' and zero warnings even when localStorage holds conflicting 'en'", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");

    const element = (
      <I18nProvider initialLocale="de">
        <AppShell />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(ssrHtml).toContain("Bereit zur Planung");
    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe("de");
    expect(container.textContent).toContain("Bereit zur Planung");
    expect(
      container
        .querySelector('button[aria-label="Sprache auf Deutsch umstellen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });
});
