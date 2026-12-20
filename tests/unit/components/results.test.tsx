// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppShell,
  type AppShellMapSlotProps,
  type AppShellResultsSlotProps,
  type AppShellWebcamSlotProps,
  type MapFocusTarget,
} from "@/components/AppShell";
import type { RiskLevel, TripReasonKey } from "@/lib/domain";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
} from "./test-helpers";

function createRiskTripResponse(
  overallRisk: RiskLevel,
  reasons: TripReasonKey[],
  overrides: Partial<TripPlanResponse> = {},
): TripPlanResponse {
  return createSampleTripResponse({
    intelligence: {
      weatherAlongRoute: [],
      alerts: [],
      holidayAdvisories: [],
      summary: { overallRisk, reasons },
      degradedSources: [],
    },
    ...overrides,
  });
}

const SAMPLE_WEBCAM: AutobahnItem = {
  id: "cam-a3-1",
  roadId: "A3",
  kind: "webcam",
  title: "A3 Aschaffenburg West",
  subtitle: "Richtung Würzburg",
  description: [],
  point: { lat: 49.973, lon: 9.104 },
  isBlocked: false,
  imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
};

const SAMPLE_FOCUS_TARGET: MapFocusTarget = {
  kind: "fuel_stop",
  id: "station-a3-1",
  point: { lat: 49.97, lon: 9.15 },
};

describe("Trip Results & App Shell Coordination Seam (#78)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("shares focusedItem, onFocusItem, and onOpenWebcam across results/map slots, isolates draft edits and webcam state from slot re-renders, and resets focus/webcam on plan transitions", async () => {
    const planA = createSampleTripResponse();
    const planB = createSampleTripResponse({
      route: {
        ...planA.route,
        distanceKm: 412,
        durationMinutes: 255,
        autobahnIds: ["A3"],
        statesCrossed: ["HE", "NW"],
      },
    });

    let resultsRenderCount = 0;
    let mapRenderCount = 0;
    const observed: {
      resultsSlot: AppShellResultsSlotProps | null;
      mapSlot: AppShellMapSlotProps | null;
      webcamSlot: AppShellWebcamSlotProps | null;
    } = {
      resultsSlot: null,
      mapSlot: null,
      webcamSlot: null,
    };
    let pendingRequest = createDeferred<TripPlanResponse>();

    const renderResults = (props: AppShellResultsSlotProps) => {
      resultsRenderCount += 1;
      observed.resultsSlot = props;
      return (
        <div data-testid="results-probe">
          <output data-testid="results-focused">
            {props.focusedItem ? `${props.focusedItem.kind}:${props.focusedItem.id}` : "none"}
          </output>
          <button
            type="button"
            data-testid="focus-from-results"
            onClick={() => props.onFocusItem(SAMPLE_FOCUS_TARGET)}
          >
            Focus stop
          </button>
          <button
            type="button"
            data-testid="open-webcam-from-results"
            onClick={() => props.onOpenWebcam(SAMPLE_WEBCAM)}
          >
            Open webcam
          </button>
        </div>
      );
    };

    const renderMap = (props: AppShellMapSlotProps) => {
      mapRenderCount += 1;
      observed.mapSlot = props;
      return (
        <div data-testid="map-probe">
          <output data-testid="map-focused">
            {props.focusedItem ? `${props.focusedItem.kind}:${props.focusedItem.id}` : "none"}
          </output>
          <button
            type="button"
            data-testid="clear-focus-from-map"
            onClick={() => props.onFocusItem(null)}
          >
            Clear focus
          </button>
          <button
            type="button"
            data-testid="open-webcam-from-map"
            onClick={() => props.onOpenWebcam(SAMPLE_WEBCAM)}
          >
            Open webcam from map
          </button>
        </div>
      );
    };

    const renderWebcamModal = (props: AppShellWebcamSlotProps) => {
      observed.webcamSlot = props;
      return (
        <div data-testid="webcam-probe">
          <output data-testid="active-webcam">{props.webcam?.id ?? "none"}</output>
          <button type="button" data-testid="close-webcam" onClick={props.onClose}>
            Close
          </button>
        </div>
      );
    };

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="edit-draft"
              onClick={() =>
                controller.setTripDraft((prev) => ({
                  ...prev,
                  originText: `${prev.originText}x`,
                }))
              }
            >
              Type
            </button>
            <button
              type="button"
              data-testid="start-next-request"
              onClick={() => {
                pendingRequest = createDeferred<TripPlanResponse>();
                void controller.runPlanRequest("trip", () => pendingRequest.promise);
              }}
            >
              Start request
            </button>
          </div>
        )}
        renderResults={renderResults}
        renderMap={renderMap}
        renderWebcamModal={renderWebcamModal}
      />,
    );

    expect(harness.container.querySelector('[data-testid="results-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "none",
    );
    expect(resultsRenderCount).toBe(1);
    expect(mapRenderCount).toBe(1);

    // 1. Draft keystrokes must NOT re-render results or map slots
    act(() => {
      const editBtn = harness.container.querySelector<HTMLButtonElement>(
        '[data-testid="edit-draft"]',
      );
      editBtn?.click();
      editBtn?.click();
    });
    expect(resultsRenderCount).toBe(1);
    expect(mapRenderCount).toBe(1);

    // 2. Focusing an item syncs both results and map slots
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="focus-from-results"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="results-focused"]')?.textContent).toBe(
      "fuel_stop:station-a3-1",
    );
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "fuel_stop:station-a3-1",
    );
    expect(observed.resultsSlot?.focusedItem).toEqual(SAMPLE_FOCUS_TARGET);
    expect(observed.mapSlot?.focusedItem).toEqual(SAMPLE_FOCUS_TARGET);

    const rendersBeforeWebcam = { results: resultsRenderCount, map: mapRenderCount };

    // 3. Opening/closing a webcam updates shell-level activeWebcam without re-rendering results/map slots
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="open-webcam-from-map"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "cam-a3-1",
    );
    expect(observed.webcamSlot?.webcam).toEqual(SAMPLE_WEBCAM);
    expect(resultsRenderCount).toBe(rendersBeforeWebcam.results);
    expect(mapRenderCount).toBe(rendersBeforeWebcam.map);

    // 4. Leaving "ready" (loading -> error / new plan) automatically resets both focusedItem and activeWebcam to null
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="start-next-request"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="results-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "none",
    );

    // Even if the exact same planA reference resolves again after leaving "ready", stale focus/webcam stay cleared
    await act(async () => {
      pendingRequest.resolve(planA);
      await pendingRequest.promise;
    });
    expect(harness.container.querySelector('[data-testid="results-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "none",
    );

    // Re-focus and re-open webcam, then transition to a different plan object (planB)
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="focus-from-results"]')
        ?.click();
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="open-webcam-from-results"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "fuel_stop:station-a3-1",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "cam-a3-1",
    );

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="start-next-request"]')
        ?.click();
    });
    await act(async () => {
      pendingRequest.resolve(planB);
      await pendingRequest.promise;
    });
    expect(harness.container.querySelector('[data-testid="results-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "none",
    );

    // Explicit clear from map and close from webcam slot work cleanly on planB
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="focus-from-results"]')
        ?.click();
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="open-webcam-from-results"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "fuel_stop:station-a3-1",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "cam-a3-1",
    );

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="clear-focus-from-map"]')
        ?.click();
      harness.container.querySelector<HTMLButtonElement>('[data-testid="close-webcam"]')?.click();
    });
    expect(harness.container.querySelector('[data-testid="map-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="active-webcam"]')?.textContent).toBe(
      "none",
    );
  });

  it("renders all 3 semantic risk states (low, moderate, high) in TripSummaryBanner with WCAG AA status tokens, bulleted risk reasons, and calm low-risk reassurance", () => {
    const lowPlan = createRiskTripResponse("low", ["clear_conditions"]);
    const lowEmptyReasonsPlan = createRiskTripResponse("low", []);
    const moderatePlan = createRiskTripResponse("moderate", [
      "roadworks_active",
      "weather_heavy_rain",
    ]);
    const highPlan = createRiskTripResponse("high", [
      "closures_active",
      "alert_severe",
      "holiday_school_transition",
    ]);

    // 1. Low risk with clear_conditions -> Go + calm reassurance, no warning bullet list
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: lowPlan }} />);

    let banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner).not.toBeNull();
    expect(banner?.className).toContain("rounded-card");
    expect(banner?.getAttribute("data-risk-level")).toBe("low");

    let statusPill = banner?.querySelector<HTMLElement>('[data-risk-pill="low"]');
    expect(statusPill?.textContent?.trim()).toBe("Go");
    expect(statusPill?.className).toContain("bg-status-go-bg");
    expect(statusPill?.className).toContain("text-status-go-text");
    expect(banner?.textContent).toContain(
      "No major closures, severe alerts, or holiday waves detected.",
    );
    expect(banner?.textContent).not.toContain("Key factors");
    expect(banner?.querySelector("ul")).toBeNull();

    // 1b. Low risk with empty reasons -> also calm reassurance
    harness.unmount();
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: lowEmptyReasonsPlan }} />,
    );
    banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner?.textContent).toContain(
      "No major closures, severe alerts, or holiday waves detected.",
    );
    expect(banner?.querySelector("ul")).toBeNull();

    // 2. Moderate risk -> Caution + roadwork amber tokens + bulleted translated reasons
    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: moderatePlan }} />);

    banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner?.getAttribute("data-risk-level")).toBe("moderate");
    statusPill = banner?.querySelector<HTMLElement>('[data-risk-pill="moderate"]');
    expect(statusPill?.textContent?.trim()).toBe("Caution");
    expect(statusPill?.className).toContain("bg-status-roadwork-bg");
    expect(statusPill?.className).toContain("text-status-roadwork-text");
    expect(banner?.textContent).toContain("Key factors");
    const moderateItems = Array.from(banner?.querySelectorAll("ul li") ?? []).map((li) =>
      li.textContent?.trim(),
    );
    expect(moderateItems).toEqual([
      "Multiple roadworks reported along your route",
      "Heavy rain forecasted near your arrival window",
    ]);
    expect(banner?.textContent).not.toContain(
      "No major closures, severe alerts, or holiday waves detected.",
    );

    // 3. High risk -> Expect Delays + closure red tokens + bulleted translated reasons
    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: highPlan }} />);

    banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner?.getAttribute("data-risk-level")).toBe("high");
    statusPill = banner?.querySelector<HTMLElement>('[data-risk-pill="high"]');
    expect(statusPill?.textContent?.trim()).toBe("Expect Delays");
    expect(statusPill?.className).toContain("bg-status-closure-bg");
    expect(statusPill?.className).toContain("text-status-closure-text");
    const highItems = Array.from(banner?.querySelectorAll("ul li") ?? []).map((li) =>
      li.textContent?.trim(),
    );
    expect(highItems).toEqual([
      "Active Autobahn closure along your route",
      "Severe official civil or weather warning active",
      "School holiday changeover weekend (Reisewelle) congestion likely",
    ]);
  });

  it("renders mode-aware tabular metrics, compact Autobahn pills, and crossed states in Trip Mode vs. live counts without 0 km / 0 min in Corridor Mode", () => {
    const tripPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 775,
        durationMinutes: 465,
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: 53.5511, lon: 9.9937 },
        ],
        autobahnIds: ["A9", "A7"],
        waypoints: [],
        statesCrossed: ["BY", "HE", "NI", "HH"],
      },
      stops: {
        vehicleType: "e10",
        fuelStops: [],
        evStops: [],
        isDemoPrices: false,
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: tripPlan }} />);

    const tripBanner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Trip risk summary"]',
    );
    expect(tripBanner).not.toBeNull();
    expect(tripBanner?.textContent).toContain("Route overview");
    expect(tripBanner?.textContent).toContain("E10");
    expect(tripBanner?.textContent).toContain("775 km");
    expect(tripBanner?.textContent).toContain("7 h 45 min");
    expect(tripBanner?.textContent).toContain("Bavaria, Hesse, Lower Saxony, Hamburg");

    // Tabular numerals applied to numeric metrics
    const tabularMetrics = Array.from(tripBanner?.querySelectorAll(".tabular-nums") ?? []);
    expect(tabularMetrics.some((el) => el.textContent?.includes("775 km"))).toBe(true);
    expect(tabularMetrics.some((el) => el.textContent?.includes("7 h 45 min"))).toBe(true);

    // Compact Autobahn pills render each motorway ID distinctly
    const autobahnPills = Array.from(
      tripBanner?.querySelectorAll<HTMLElement>("[data-autobahn-pill]") ?? [],
    );
    expect(autobahnPills.map((el) => el.getAttribute("data-autobahn-pill"))).toEqual(["A9", "A7"]);

    // Corridor Mode omits 0 km / 0 min and renders inspected Autobahn pill + tabular event counts
    const corridorPlan = createSampleTripResponse({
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
        closures: [
          {
            id: "cl-1",
            roadId: "A3",
            kind: "closure",
            title: "Overnight closure",
            description: [],
            point: { lat: 50.1, lon: 8.7 },
            isBlocked: true,
          },
        ],
        roadworks: [
          {
            id: "rw-1",
            roadId: "A3",
            kind: "roadwork",
            title: "Bridge repair",
            description: [],
            point: { lat: 49.9, lon: 9.2 },
            isBlocked: false,
          },
          {
            id: "rw-2",
            roadId: "A3",
            kind: "roadwork",
            title: "Resurfacing",
            description: [],
            point: { lat: 49.8, lon: 9.5 },
            isBlocked: false,
          },
        ],
        warnings: [
          {
            id: "wa-1",
            roadId: "A3",
            kind: "warning",
            title: "Congestion",
            description: [],
            point: { lat: 49.85, lon: 9.4 },
            isBlocked: false,
          },
          {
            id: "wa-2",
            roadId: "A3",
            kind: "warning",
            title: "Debris",
            description: [],
            point: { lat: 49.82, lon: 9.6 },
            isBlocked: false,
          },
          {
            id: "wa-3",
            roadId: "A3",
            kind: "warning",
            title: "Stalled car",
            description: [],
            point: { lat: 49.81, lon: 9.7 },
            isBlocked: false,
          },
        ],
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
          overallRisk: "high",
          reasons: ["closures_active", "warnings_active"],
        },
        degradedSources: [],
      },
    });

    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: corridorPlan }} />);

    const corridorBanner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Trip risk summary"]',
    );
    expect(corridorBanner).not.toBeNull();
    expect(corridorBanner?.textContent).toContain("Corridor overview");
    expect(corridorBanner?.textContent).toContain("Closures1");
    expect(corridorBanner?.textContent).toContain("Roadworks2");
    expect(corridorBanner?.textContent).toContain("Warnings3");
    expect(corridorBanner?.textContent).not.toContain("0 km");
    expect(corridorBanner?.textContent).not.toContain("0 min");
    const corridorPills = Array.from(
      corridorBanner?.querySelectorAll<HTMLElement>("[data-autobahn-pill]") ?? [],
    );
    expect(corridorPills.map((el) => el.getAttribute("data-autobahn-pill"))).toEqual(["A3"]);
  });

  it("renders a calm monochrome non-blocking degraded-source notice with deduplicated and road-scoped labels when degradedSources is non-empty, and omits it when empty", () => {
    const cleanPlan = createSampleTripResponse({
      degradedSources: [],
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: cleanPlan }} />);
    const cleanBanner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Trip risk summary"]',
    );
    expect(cleanBanner).not.toBeNull();
    expect(cleanBanner?.querySelector('[role="status"]')).toBeNull();
    expect(cleanBanner?.textContent).not.toContain("Partial live data");

    // Non-empty degradedSources with duplicates, aliased keys (weather + brightsky), and road-scoped keys
    const degradedPlan = createSampleTripResponse({
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 1240,
        durationMinutes: 675,
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: 53.5511, lon: 9.9937 },
        ],
        autobahnIds: ["A3", "A7"],
        waypoints: [],
        statesCrossed: ["BY", "HE"],
      },
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: {
          overallRisk: "high",
          reasons: ["closures_active", "weather_ice_risk"],
        },
        degradedSources: ["nina", "brightsky"],
      },
      degradedSources: [
        "nina",
        "tankerkoenig",
        "A3:webcam",
        "nina",
        "weather",
        "brightsky",
        "A3:closure",
      ],
    });

    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: degradedPlan }} />);

    const banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner).not.toBeNull();

    // Remaining trip data remains fully visible
    expect(banner?.textContent).toContain("Expect Delays");
    expect(banner?.textContent).toContain("1,240 km");
    expect(banner?.textContent).toContain("11 h 15 min");
    expect(banner?.textContent).toContain("Active Autobahn closure along your route");

    // Degraded-source notice is calm, monochrome, non-blocking role="status" aria-live="polite"
    const notice = banner?.querySelector<HTMLElement>('[role="status"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute("aria-live")).toBe("polite");
    expect(notice?.className).toContain("border-surface-pressed");
    expect(notice?.className).not.toContain("status-closure");
    expect(notice?.className).not.toContain("status-roadwork");
    expect(notice?.textContent).toContain("Partial live data");
    expect(notice?.textContent).toContain(
      "Some live feeds could not be reached and were skipped: NINA civil alerts, Tankerkönig fuel prices, A3 (Webcams), DWD weather (Bright Sky), A3 (Closures).",
    );
  });

  it("updates risk verdict, tabular distance/duration, crossed states, risk reasons, reassurance copy, and degraded-source labels live on EN ↔ DE switch without re-fetching", () => {
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchSpy);

    const highDegradedPlan = createRiskTripResponse("high", ["closures_active", "alert_extreme"], {
      route: {
        mode: "trip",
        departureIso: "2026-11-15T14:30:00Z",
        distanceKm: 1240,
        durationMinutes: 465,
        geometry: [
          { lat: 48.1351, lon: 11.582 },
          { lat: 53.5511, lon: 9.9937 },
        ],
        autobahnIds: ["A3", "A7"],
        waypoints: [],
        statesCrossed: ["BY", "HE"],
      },
      degradedSources: ["nina", "A3:closure", "A3:webcam"],
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: highDegradedPlan }} />);

    // EN assertions
    let banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner?.textContent).toContain("Expect Delays");
    expect(banner?.textContent).toContain("1,240 km");
    expect(banner?.textContent).toContain("7 h 45 min");
    expect(banner?.textContent).toContain("Bavaria, Hesse");
    expect(banner?.textContent).toContain("Key factors");
    expect(banner?.textContent).toContain("Active Autobahn closure along your route");
    expect(banner?.textContent).toContain("Extreme official civil or weather warning active");
    expect(banner?.querySelector('[role="status"]')?.textContent).toContain(
      "NINA civil alerts, A3 (Closures), A3 (Webcams)",
    );

    // Switch to DE via header control
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    banner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Risikobewertung der Fahrt"]',
    );
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("Verzögerungen erwarten");
    expect(banner?.textContent).toContain("1.240 km");
    expect(banner?.textContent).toContain("7 Std. 45 Min.");
    expect(banner?.textContent).toContain("Bayern, Hessen");
    expect(banner?.textContent).toContain("Wichtige Hinweise");
    expect(banner?.textContent).toContain("Aktive Autobahnsperrung entlang deiner Route");
    expect(banner?.textContent).toContain(
      "Extreme amtliche Wetter- oder Bevölkerungsschutzwarnung aktiv",
    );
    expect(banner?.querySelector('[role="status"]')?.textContent).toContain(
      "Eingeschränkte Live-Daten",
    );
    expect(banner?.querySelector('[role="status"]')?.textContent).toContain(
      "NINA-Warnmeldungen, A3 (Sperrungen), A3 (Webcams)",
    );

    // Also verify low-risk reassurance translates live on EN ↔ DE without triggering network fetches
    expect(fetchSpy).not.toHaveBeenCalled();

    harness.unmount();
    const lowPlan = createRiskTripResponse("low", ["clear_conditions"]);
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: lowPlan }} />);

    // Persisted locale is still "de"
    banner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Risikobewertung der Fahrt"]',
    );
    expect(banner?.textContent).toContain("Freie Fahrt");
    expect(banner?.textContent).toContain(
      "Keine größeren Sperrungen, Unwetterwarnungen oder Reisewellen erkannt.",
    );

    // Toggle back to EN
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    banner = harness.container.querySelector<HTMLElement>('[aria-label="Trip risk summary"]');
    expect(banner?.textContent).toContain("Go");
    expect(banner?.textContent).toContain(
      "No major closures, severe alerts, or holiday waves detected.",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resets focusedItem and activeWebcam when a request errors or cancels back to idle", async () => {
    const planA = createSampleTripResponse();
    let pendingRequest = createDeferred<TripPlanResponse>();

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={(controller) => (
          <div>
            <button
              type="button"
              data-testid="run-failing-request"
              onClick={() => {
                pendingRequest = createDeferred<TripPlanResponse>();
                void controller.runPlanRequest("trip", () => pendingRequest.promise);
              }}
            >
              Run
            </button>
            <button
              type="button"
              data-testid="cancel-active-request"
              onClick={() => controller.cancelActiveRequest()}
            >
              Cancel
            </button>
          </div>
        )}
        renderMap={({ focusedItem, onFocusItem, onOpenWebcam }) => (
          <div>
            <output data-testid="probe-focused">{focusedItem?.id ?? "none"}</output>
            <button
              type="button"
              data-testid="probe-focus"
              onClick={() => onFocusItem(SAMPLE_FOCUS_TARGET)}
            >
              Focus
            </button>
            <button
              type="button"
              data-testid="probe-webcam"
              onClick={() => onOpenWebcam(SAMPLE_WEBCAM)}
            >
              Webcam
            </button>
          </div>
        )}
        renderWebcamModal={({ webcam }) => (
          <output data-testid="probe-webcam-id">{webcam?.id ?? "none"}</output>
        )}
      />,
    );

    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="probe-focus"]')?.click();
      harness.container.querySelector<HTMLButtonElement>('[data-testid="probe-webcam"]')?.click();
    });
    expect(harness.container.querySelector('[data-testid="probe-focused"]')?.textContent).toBe(
      "station-a3-1",
    );
    expect(harness.container.querySelector('[data-testid="probe-webcam-id"]')?.textContent).toBe(
      "cam-a3-1",
    );

    // Trigger request that rejects into error state
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="run-failing-request"]')
        ?.click();
    });
    await act(async () => {
      pendingRequest.reject(new Error("Upstream unavailable"));
      await Promise.resolve();
    });

    expect(harness.container.querySelector('[data-testid="probe-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="probe-webcam-id"]')?.textContent).toBe(
      "none",
    );
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]')?.textContent,
    ).toContain("Unable to load live conditions");

    // Re-load planA, re-focus/re-open webcam, then start a request and cancel back to idle
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="run-failing-request"]')
        ?.click();
    });
    await act(async () => {
      pendingRequest.resolve(planA);
      await pendingRequest.promise;
    });
    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="probe-focus"]')?.click();
      harness.container.querySelector<HTMLButtonElement>('[data-testid="probe-webcam"]')?.click();
    });
    expect(harness.container.querySelector('[data-testid="probe-focused"]')?.textContent).toBe(
      "station-a3-1",
    );
    expect(harness.container.querySelector('[data-testid="probe-webcam-id"]')?.textContent).toBe(
      "cam-a3-1",
    );

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="run-failing-request"]')
        ?.click();
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="cancel-active-request"]')
        ?.click();
    });
    expect(harness.container.querySelector('[data-testid="probe-focused"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[data-testid="probe-webcam-id"]')?.textContent).toBe(
      "none",
    );
    expect(harness.container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
      "Ready to plan",
    );
  });
});
