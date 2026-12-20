// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppShell,
  type AppShellController,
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
  createSampleCorridorResponse,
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

function createCoordinationProbe() {
  const counts = { results: 0, map: 0, webcam: 0 };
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

  const renderTripPanel = (controller: AppShellController) => (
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
      <button
        type="button"
        data-testid="cancel-active-request"
        onClick={() => controller.cancelActiveRequest()}
      >
        Cancel
      </button>
      <button
        type="button"
        data-testid="replay-same-plan"
        onClick={() => {
          const activePlan =
            controller.requestState.status === "ready" ? controller.requestState.plan : null;
          if (activePlan) {
            void controller.runPlanRequest("trip", () => Promise.resolve(activePlan));
          }
        }}
      >
        Replay
      </button>
    </div>
  );

  const renderResults = (props: AppShellResultsSlotProps) => {
    counts.results += 1;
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
    counts.map += 1;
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
    counts.webcam += 1;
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

  return {
    counts,
    observed,
    getPendingRequest: () => pendingRequest,
    renderTripPanel,
    renderResults,
    renderMap,
    renderWebcamModal,
  };
}

describe("Trip Results & App Shell Coordination Seam (#78)", () => {
  const harness = createComponentTestHarness();

  const clickTestId = (testId: string) => {
    harness.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click();
  };

  const textOf = (testId: string) =>
    harness.container.querySelector(`[data-testid="${testId}"]`)?.textContent;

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
    const probe = createCoordinationProbe();

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={probe.renderTripPanel}
        renderResults={probe.renderResults}
        renderMap={probe.renderMap}
        renderWebcamModal={probe.renderWebcamModal}
      />,
    );

    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");
    expect(probe.counts.results).toBe(1);
    expect(probe.counts.map).toBe(1);

    // 1. Draft keystrokes must NOT re-render results or map slots
    act(() => {
      clickTestId("edit-draft");
      clickTestId("edit-draft");
    });
    expect(probe.counts.results).toBe(1);
    expect(probe.counts.map).toBe(1);

    // 2. Focusing an item syncs both results and map slots; repeat focus with same ref is a no-op
    act(() => {
      clickTestId("focus-from-results");
    });
    expect(textOf("results-focused")).toBe("fuel_stop:station-a3-1");
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");
    expect(probe.observed.resultsSlot?.focusedItem).toEqual(SAMPLE_FOCUS_TARGET);
    expect(probe.observed.mapSlot?.focusedItem).toEqual(SAMPLE_FOCUS_TARGET);

    const rendersAfterFocus = { ...probe.counts };
    act(() => {
      clickTestId("focus-from-results");
    });
    expect(probe.counts).toEqual(rendersAfterFocus);

    // 3. Opening/closing a webcam updates shell-level activeWebcam without re-rendering results/map slots
    act(() => {
      clickTestId("open-webcam-from-map");
    });
    expect(textOf("active-webcam")).toBe("cam-a3-1");
    expect(probe.observed.webcamSlot?.webcam).toEqual(SAMPLE_WEBCAM);
    expect(probe.counts.results).toBe(rendersAfterFocus.results);
    expect(probe.counts.map).toBe(rendersAfterFocus.map);

    const rendersAfterWebcam = { ...probe.counts };
    act(() => {
      clickTestId("open-webcam-from-map");
    });
    expect(probe.counts).toEqual(rendersAfterWebcam);

    // 4. Batched same-plan transition (planA -> loading -> planA in one tick) clears stale focus and webcam
    await act(async () => {
      clickTestId("replay-same-plan");
      await Promise.resolve();
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");

    // 5. Leaving "ready" (loading -> same planA later) automatically resets focus and webcam
    act(() => {
      clickTestId("focus-from-results");
      clickTestId("open-webcam-from-results");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");
    expect(textOf("active-webcam")).toBe("cam-a3-1");

    act(() => {
      clickTestId("start-next-request");
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");

    await act(async () => {
      const pending = probe.getPendingRequest();
      pending.resolve(planA);
      await pending.promise;
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");

    // 6. Re-focus and transition to a different plan object (planB)
    act(() => {
      clickTestId("focus-from-results");
      clickTestId("open-webcam-from-results");
    });
    act(() => {
      clickTestId("start-next-request");
    });
    await act(async () => {
      const pending = probe.getPendingRequest();
      pending.resolve(planB);
      await pending.promise;
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");

    // 7. Explicit clear from map and close from webcam slot work cleanly on planB
    act(() => {
      clickTestId("focus-from-results");
      clickTestId("open-webcam-from-results");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");
    expect(textOf("active-webcam")).toBe("cam-a3-1");

    act(() => {
      clickTestId("clear-focus-from-map");
      clickTestId("close-webcam");
    });
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");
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
    const corridorPlan = createSampleCorridorResponse();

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
    const probe = createCoordinationProbe();

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={probe.renderTripPanel}
        renderMap={probe.renderMap}
        renderWebcamModal={probe.renderWebcamModal}
      />,
    );

    act(() => {
      probe.observed.mapSlot?.onFocusItem(SAMPLE_FOCUS_TARGET);
      clickTestId("open-webcam-from-map");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");
    expect(textOf("active-webcam")).toBe("cam-a3-1");

    // Trigger request that rejects into error state
    act(() => {
      clickTestId("start-next-request");
    });
    await act(async () => {
      probe.getPendingRequest().reject(new Error("Upstream unavailable"));
      await Promise.resolve();
    });

    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]')?.textContent,
    ).toContain("Unable to load live conditions");

    // Re-load planA, re-focus/re-open webcam, then start a request and cancel back to idle
    act(() => {
      clickTestId("start-next-request");
    });
    await act(async () => {
      const pending = probe.getPendingRequest();
      pending.resolve(planA);
      await pending.promise;
    });
    act(() => {
      probe.observed.mapSlot?.onFocusItem(SAMPLE_FOCUS_TARGET);
      clickTestId("open-webcam-from-map");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");
    expect(textOf("active-webcam")).toBe("cam-a3-1");

    act(() => {
      clickTestId("start-next-request");
      clickTestId("cancel-active-request");
    });
    expect(textOf("map-focused")).toBe("none");
    expect(textOf("active-webcam")).toBe("none");
    expect(harness.container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
      "Ready to plan",
    );
  });
});
