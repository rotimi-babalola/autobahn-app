// @vitest-environment happy-dom
import { act, useEffect, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { LOCALE_STORAGE_KEY } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import type { TripPlanResponse } from "@/types/trip-plan";

const SAMPLE_TRIP_PLAN: TripPlanResponse = {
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
    webcams: [],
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
  degradedSources: [],
};

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

describe("AppShell, AppHeader, and ModeSwitcher (#69)", () => {
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;

  function renderIntoDom(element: ReactElement) {
    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(<I18nProvider>{element}</I18nProvider>);
    });
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    document.documentElement.lang = "en";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (activeRoot) {
      act(() => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    container.remove();
    window.localStorage.clear();
    document.documentElement.lang = "en";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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
    expect(ssrHtml).toContain("Autobahn Co-Pilot");
    expect(ssrHtml).toContain('<output data-testid="departure-value"></output>');

    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    act(() => {
      activeRoot = hydrateRoot(container, element, { onRecoverableError });
    });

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
    expect(header?.textContent).toContain("Autobahn Co-Pilot");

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

  it("switches between Trip Planner and Corridor Explorer via pointer and WAI-ARIA keyboard navigation while preserving per-mode draft state", () => {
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

    // Keyboard ArrowRight switches to Corridor Explorer and moves focus
    act(() => {
      tripTab?.focus();
      tripTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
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

    // Keyboard ArrowLeft wraps back to Trip Planner and preserves both drafts
    act(() => {
      corridorTab?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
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

  it("renders calm monochrome fallback surfaces across empty, loading, error, and loaded tabular route metadata states in EN and DE", () => {
    renderIntoDom(
      <AppShell
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="set-loading"
              onClick={() => {
                controller.setSubmitError(null);
                controller.setIsSubmitting(true);
              }}
            >
              Loading
            </button>
            <button
              type="button"
              data-testid="set-error"
              onClick={() => {
                controller.setIsSubmitting(false);
                controller.setSubmitError("Routing service is temporarily unavailable.");
              }}
            >
              Error
            </button>
            <button
              type="button"
              data-testid="set-loaded"
              onClick={() => {
                controller.setIsSubmitting(false);
                controller.setSubmitError(null);
                controller.setVehicleType("ev");
                controller.setActivePlan(SAMPLE_TRIP_PLAN);
              }}
            >
              Loaded
            </button>
          </div>
        )}
      />,
    );

    const resultsRegion = () => container.querySelector('[aria-label="Trip results"]');
    const mapRegion = () => container.querySelector('[aria-label="Interactive Autobahn map"]');

    // 1. Empty state
    expect(resultsRegion()?.textContent).toContain("Ready to plan");
    expect(mapRegion()?.textContent).toContain(
      "Plan a trip or select an Autobahn to display live route conditions.",
    );

    // 2. Loading state
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-loading"]')?.click();
    });
    expect(resultsRegion()?.querySelector('[role="status"]')?.textContent).toContain(
      "Planning trip…",
    );
    expect(mapRegion()?.textContent).toContain("Loading interactive map…");

    // 3. Error state
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-error"]')?.click();
    });
    const alert = resultsRegion()?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Unable to load live conditions");
    expect(alert?.textContent).toContain("Routing service is temporarily unavailable.");

    // 4. Loaded tabular route metadata summary state
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-loaded"]')?.click();
    });
    expect(resultsRegion()?.textContent).toContain("Route overview");
    expect(resultsRegion()?.textContent).toContain("118 km");
    expect(resultsRegion()?.textContent).toContain("1 h 35 min");
    expect(resultsRegion()?.textContent).toContain("A3, A7");
    expect(resultsRegion()?.textContent).toContain("Hesse, Bavaria");
    expect(resultsRegion()?.textContent).toContain("EV");
    expect(resultsRegion()?.textContent).toContain("Caution");
    expect(mapRegion()?.textContent).toContain("Active route loaded: 118 km, 1 h 35 min");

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
  });

  it("passes typed active state to custom renderResults and renderMap slots and cancels superseded or unmounted requests", () => {
    const capturedSignals: AbortSignal[] = [];
    const controllerRef: { isCurrentRequest?: (signal: AbortSignal) => boolean } = {};

    renderIntoDom(
      <AppShell
        initialPlan={SAMPLE_TRIP_PLAN}
        initialVehicleType="diesel"
        initialMode="corridor"
        initialIsSubmitting={false}
        initialError={null}
        renderCorridorPanel={(controller) => {
          controllerRef.isCurrentRequest = controller.isCurrentRequest;
          return (
            <div>
              <button
                type="button"
                data-testid="begin-req"
                onClick={() => {
                  capturedSignals.push(controller.beginRequest());
                }}
              >
                Begin
              </button>
              <button
                type="button"
                data-testid="cancel-req"
                onClick={() => controller.cancelActiveRequest()}
              >
                Cancel
              </button>
            </div>
          );
        }}
        renderResults={({ plan, isSubmitting, error, vehicleType, mode }) => (
          <div data-testid="custom-results">
            {`${plan?.route.distanceKm ?? "none"}|${String(isSubmitting)}|${error ?? "ok"}|${vehicleType}|${mode}`}
          </div>
        )}
        renderMap={({ plan, mode, isSubmitting }) => (
          <div data-testid="custom-map">
            {`${plan?.route.autobahnIds.join(",") ?? "none"}|${mode}|${String(isSubmitting)}`}
          </div>
        )}
      />,
    );

    expect(container.querySelector('[data-testid="custom-results"]')?.textContent).toBe(
      "118|false|ok|diesel|corridor",
    );
    expect(container.querySelector('[data-testid="custom-map"]')?.textContent).toBe(
      "A3,A7|corridor|false",
    );

    const beginBtn = container.querySelector<HTMLButtonElement>('[data-testid="begin-req"]');
    const cancelBtn = container.querySelector<HTMLButtonElement>('[data-testid="cancel-req"]');

    act(() => {
      beginBtn?.click();
    });
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0]?.aborted).toBe(false);
    expect(controllerRef.isCurrentRequest?.(capturedSignals[0]!)).toBe(true);

    // Starting a second request aborts the first
    act(() => {
      beginBtn?.click();
    });
    expect(capturedSignals).toHaveLength(2);
    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(controllerRef.isCurrentRequest?.(capturedSignals[0]!)).toBe(false);
    expect(capturedSignals[1]?.aborted).toBe(false);
    expect(controllerRef.isCurrentRequest?.(capturedSignals[1]!)).toBe(true);

    // Explicit cancellation aborts current request
    act(() => {
      cancelBtn?.click();
    });
    expect(capturedSignals[1]?.aborted).toBe(true);
    expect(controllerRef.isCurrentRequest?.(capturedSignals[1]!)).toBe(false);

    // Unmounting aborts any remaining in-flight request
    act(() => {
      beginBtn?.click();
    });
    expect(capturedSignals[2]?.aborted).toBe(false);

    act(() => {
      activeRoot?.unmount();
      activeRoot = null;
    });
    expect(capturedSignals[2]?.aborted).toBe(true);
  });
});
