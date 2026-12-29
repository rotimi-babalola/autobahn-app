// @vitest-environment happy-dom
import Link from "next/link";
import { act, useEffect } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/AppHeader";
import { AppShell, type AppShellSlotProps } from "@/components/AppShell";
import { LOCALE_STORAGE_KEY } from "@/i18n";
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

  it("renders the AppHeader brand mark as a crawlable /[locale] home link with h1 by default and switches to a non-heading element when brandAsHeading is false", () => {
    renderIntoDom(<AppHeader />);

    const header = container.querySelector("header");
    expect(header).not.toBeNull();

    const homeH1s = header?.querySelectorAll("h1") ?? [];
    expect(homeH1s).toHaveLength(1);
    expect(homeH1s[0]?.textContent).toBe("Bahnblick");

    const enLink = header?.querySelector<HTMLAnchorElement>('a[href="/en"]');
    expect(enLink).not.toBeNull();
    expect(enLink?.textContent).toBe("Bahnblick");
    expect(enLink?.className).toContain("min-h-[44px]");
    expect(enLink?.className).toContain("min-w-[44px]");
    expect(homeH1s[0]?.contains(enLink!)).toBe(true);

    // Switching to German updates the crawlable brand link href to /de
    act(() => {
      header
        ?.querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deLink = header?.querySelector<HTMLAnchorElement>('a[href="/de"]');
    expect(deLink).not.toBeNull();
    expect(deLink?.textContent).toBe("Bahnblick");

    // Child pages that supply their own <h1> render the brand mark as a non-heading element
    harness.unmount();
    renderIntoDom(<AppHeader brandAsHeading={false} />);

    const subpageHeader = container.querySelector("header");
    expect(subpageHeader?.querySelectorAll("h1")).toHaveLength(0);
    const subpageLink = subpageHeader?.querySelector<HTMLAnchorElement>('a[href="/de"]');
    expect(subpageLink).not.toBeNull();
    expect(subpageLink?.textContent).toBe("Bahnblick");
    expect(subpageLink?.className).toContain("min-h-[44px]");
    expect(subpageLink?.className).toContain("min-w-[44px]");
  });

  it("renders optional pageHeader with a single semantic h1 and breadcrumb slot above planning controls, and hydrates preloaded corridor and trip states with zero mismatches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 1. Preloaded Corridor page state in DE
    const corridorElement = (
      <I18nProvider initialLocale="de">
        <AppShell
          initialMode="corridor"
          initialVehicleType="e10"
          initialCorridorDraft={{ roadId: "A3" }}
          initialRoads={["A1", "A3", "A7"]}
          initialRequestState={{ status: "ready", plan: SAMPLE_CORRIDOR_PLAN }}
          pageHeader={{
            title: "A3 Live-Bedingungen",
            subtitle: "Aktuelle Sperrungen, Baustellen und Wetter entlang der A3.",
            breadcrumb: (
              <nav aria-label="Breadcrumb">
                <Link
                  href="/de/autobahn"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center"
                >
                  Alle Autobahnen
                </Link>
              </nav>
            ),
          }}
        />
      </I18nProvider>
    );

    const corridorSsrHtml = renderToString(corridorElement);
    expect(corridorSsrHtml).toContain("A3 Live-Bedingungen");
    expect(corridorSsrHtml).toContain("Alle Autobahnen");
    expect(corridorSsrHtml).toContain('href="/de"');
    expect(fetchSpy).not.toHaveBeenCalled();

    container.innerHTML = corridorSsrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(corridorElement, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Exactly one <h1> on the page, located inside the page-context header (not in <header>)
    const corridorH1s = container.querySelectorAll("h1");
    expect(corridorH1s).toHaveLength(1);
    expect(corridorH1s[0]?.textContent).toBe("A3 Live-Bedingungen");
    expect(container.querySelector("header h1")).toBeNull();
    expect(container.querySelector('header a[href="/de"]')?.textContent).toBe("Bahnblick");

    const pageHeaderEl = container.querySelector<HTMLElement>('[data-page-context-header="true"]');
    const modeTablist = container.querySelector<HTMLElement>('[role="tablist"]');
    expect(pageHeaderEl).not.toBeNull();
    expect(modeTablist).not.toBeNull();
    expect(
      Boolean(
        pageHeaderEl!.compareDocumentPosition(modeTablist!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(pageHeaderEl?.querySelector('a[href="/de/autobahn"]')?.textContent).toBe(
      "Alle Autobahnen",
    );
    expect(pageHeaderEl?.textContent).toContain(
      "Aktuelle Sperrungen, Baustellen und Wetter entlang der A3.",
    );

    // 2. Preloaded Trip Planner page state in EN
    harness.unmount();
    container.innerHTML = "";
    fetchSpy.mockClear();
    consoleErrorSpy.mockClear();
    onRecoverableError.mockClear();

    const tripElement = (
      <I18nProvider initialLocale="en">
        <AppShell
          initialMode="trip"
          initialVehicleType="e10"
          initialTripDraft={{
            originText: MUNICH_SUGGESTION.label,
            originSuggestion: MUNICH_SUGGESTION,
            destinationText: HAMBURG_SUGGESTION.label,
            destinationSuggestion: HAMBURG_SUGGESTION,
          }}
          initialRequestState={{ status: "ready", plan: SAMPLE_TRIP_PLAN }}
          pageHeader={{
            title: "Munich to Hamburg Autobahn Conditions",
            breadcrumb: (
              <nav aria-label="Breadcrumb">
                <Link
                  href="/en/autobahn"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center"
                >
                  All Autobahnen
                </Link>
              </nav>
            ),
          }}
        />
      </I18nProvider>
    );

    const tripSsrHtml = renderToString(tripElement);
    expect(tripSsrHtml).toContain("Munich to Hamburg Autobahn Conditions");
    expect(tripSsrHtml).toContain(MUNICH_SUGGESTION.label);
    expect(tripSsrHtml).toContain(HAMBURG_SUGGESTION.label);
    expect(tripSsrHtml).toContain("118 km");
    expect(fetchSpy).not.toHaveBeenCalled();

    container.innerHTML = tripSsrHtml;
    harness.hydrate(tripElement, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const tripH1s = container.querySelectorAll("h1");
    expect(tripH1s).toHaveLength(1);
    expect(tripH1s[0]?.textContent).toBe("Munich to Hamburg Autobahn Conditions");
    expect(container.querySelector("header h1")).toBeNull();
    expect(container.querySelector('header a[href="/en"]')?.textContent).toBe("Bahnblick");

    const originInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="Start city, address, or postcode"]',
    );
    const destInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="Destination city, address, or postcode"]',
    );
    expect(originInput?.value).toBe(MUNICH_SUGGESTION.label);
    expect(destInput?.value).toBe(HAMBURG_SUGGESTION.label);
  });
});
