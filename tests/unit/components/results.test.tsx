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

describe("Fuel & EV Stop Cards, Demo Price Transparency Badge, and Map-Focus Sync (#79)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders the monochrome Demo Price Transparency Badge strictly when isDemoPrices is true in combustion modes and omits it for live fuel prices or EV mode", () => {
    for (const fuelType of ["e10", "e5", "diesel"] as const) {
      const demoPlan = createSampleTripResponse({
        stops: {
          vehicleType: fuelType,
          isDemoPrices: true,
          fuelStops: [],
          evStops: [],
          degradedSources: [],
        },
      });

      harness.render(<AppShell initialRequestState={{ status: "ready", plan: demoPlan }} />);

      const badgeRegion = harness.container.querySelector<HTMLElement>("[data-demo-prices-badge]");
      expect(badgeRegion, `Demo badge must render for ${fuelType}`).not.toBeNull();
      expect(badgeRegion?.textContent).toContain("Demo prices");
      expect(badgeRegion?.textContent).toContain("Tankerkönig demo prices active");
      expect(badgeRegion?.textContent).toContain("TANKERKOENIG_API_KEY");
      expect(badgeRegion?.textContent).toContain(".env.local");

      // Strict Uber monochrome tokens (no chromatic status classes anywhere inside the badge)
      const pill = badgeRegion?.querySelector<HTMLElement>("[data-demo-prices-pill]");
      expect(pill).not.toBeNull();
      expect(pill?.textContent?.trim()).toBe("Demo prices");
      expect(pill?.className).toContain("rounded-pill");
      expect(pill?.className).toContain("bg-surface-soft");
      expect(pill?.className).toContain("border-surface-pressed");
      expect(pill?.className).toContain("text-ink");
      expect(pill?.className).toContain("font-medium");
      expect(badgeRegion?.innerHTML).not.toMatch(/status-(closure|warning|roadwork|go|webcam)/);
      expect(badgeRegion?.className).not.toMatch(/status-(closure|warning|roadwork|go|webcam)/);

      harness.unmount();
    }

    // Live combustion fuel prices (isDemoPrices: false) -> completely omitted
    const liveFuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: liveFuelPlan }} />);
    expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();
    expect(harness.container.textContent).not.toContain("Demo prices");
    expect(harness.container.textContent).not.toContain("TANKERKOENIG_API_KEY");

    // EV mode (both isDemoPrices: false and defensive isDemoPrices: true) -> completely omitted
    for (const isDemoPrices of [false, true]) {
      harness.unmount();
      const evPlan = createSampleTripResponse({
        stops: {
          vehicleType: "ev",
          isDemoPrices,
          fuelStops: [],
          evStops: [],
          degradedSources: [],
        },
      });
      harness.render(<AppShell initialRequestState={{ status: "ready", plan: evPlan }} />);
      expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();
      expect(harness.container.textContent).not.toContain("Demo prices");
      expect(harness.container.textContent).not.toContain("TANKERKOENIG_API_KEY");
    }
  });

  it("renders combustion Fuel Stop cards with route average, non-redundant brand, EN/DE tabular prices, strict positive emerald savings gating, off-route distance, trip route progress, and empty state", () => {
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        routeAveragePriceEur: 1.869,
        fuelStops: [
          {
            id: "fuel-savings",
            name: "JET Offenbach Südring",
            brand: "JET",
            street: "Südring 14",
            postCode: "63069",
            place: "Offenbach",
            point: { lat: 50.052, lon: 8.765 },
            priceEur: 1.729,
            fuelType: "e10",
            isOpen: true,
            distanceFromRouteKm: 1.4,
            routeProgressKm: 210,
            savingsVsRouteAvgCents: 14,
          },
          {
            id: "fuel-zero-savings",
            name: "ARAL",
            brand: "aral",
            street: "BAB A3 km 186",
            postCode: "63110",
            place: "Rodgau",
            point: { lat: 50.031, lon: 8.752 },
            priceEur: 1.869,
            fuelType: "e10",
            isOpen: false,
            distanceFromRouteKm: 0.4,
            routeProgressKm: 0,
            savingsVsRouteAvgCents: 0,
          },
          {
            id: "fuel-negative-savings",
            name: "Shell Autohof",
            brand: "Shell",
            street: "Autohofstr. 1",
            postCode: "97076",
            place: "Würzburg",
            point: { lat: 49.79, lon: 9.95 },
            priceEur: 1.934,
            fuelType: "e10",
            isOpen: true,
            distanceFromRouteKm: 2.1,
            routeProgressKm: 320,
            savingsVsRouteAvgCents: -6.5,
          },
          {
            id: "fuel-undefined-savings",
            name: "HEM Hanau",
            brand: "   ",
            street: "Frankfurter Str. 88",
            postCode: "63450",
            place: "Hanau",
            point: { lat: 50.13, lon: 8.91 },
            priceEur: 1.859,
            fuelType: "e10",
            isOpen: true,
            distanceFromRouteKm: 1.8,
            routeProgressKm: 145,
          },
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: fuelPlan }} />);

    const stopsSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Off-exit fuel stops"]',
    );
    expect(stopsSection).not.toBeNull();
    expect(stopsSection?.textContent).toContain("Off-exit fuel stops");
    expect(stopsSection?.textContent).toContain("E10");
    expect(stopsSection?.textContent).toContain("Route avg 1.869 €/L");
    expect(
      Array.from(stopsSection?.querySelectorAll(".tabular-nums") ?? []).some((el) =>
        el.textContent?.includes("1.869 €/L"),
      ),
    ).toBe(true);

    const cards = Array.from(
      stopsSection?.querySelectorAll<HTMLElement>('[data-stop-card="fuel_stop"]') ?? [],
    );
    expect(cards).toHaveLength(4);

    // Card 1: positive savings, distinct brand, open, off-route distance, trip route progress
    const card1 = cards[0]!;
    expect(card1.className).toContain("rounded-card");
    expect(card1.className).toContain("bg-canvas");
    expect(card1.className).toContain("border-surface-pressed");
    expect(card1.textContent).toContain("JET Offenbach Südring");
    expect(card1.querySelector("[data-stop-brand]")?.textContent?.trim()).toBe("JET");
    expect(card1.textContent).toContain("Südring 14, 63069 Offenbach");
    expect(card1.textContent).toContain("Open");
    expect(card1.textContent).toContain("1.729 €/L");
    expect(
      Array.from(card1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("1.729 €/L"),
      ),
    ).toBe(true);
    expect(card1.textContent).toContain("1.4 km off route");
    expect(card1.textContent).toContain("At 210 km");

    const savingsBadge = card1.querySelector<HTMLElement>("[data-savings-badge]");
    expect(savingsBadge).not.toBeNull();
    expect(savingsBadge?.textContent?.trim()).toBe("-14 ct/L vs avg");
    expect(savingsBadge?.className).toContain("bg-status-go-bg");
    expect(savingsBadge?.className).toContain("text-status-go-text");
    expect(savingsBadge?.className).toContain("tabular-nums");

    // Card 2: redundant brand ("aral" vs "ARAL") omitted, closed badge, routeProgressKm === 0 omitted, savings === 0 omitted
    const card2 = cards[1]!;
    expect(card2.querySelector("[data-stop-brand]")).toBeNull();
    expect(card2.textContent).toContain("Closed");
    expect(card2.textContent).not.toContain("At 0 km");
    expect(card2.querySelector("[data-savings-badge]")).toBeNull();
    expect(card2.textContent).not.toContain("vs avg");

    // Card 3: negative savings omitted
    const card3 = cards[2]!;
    expect(card3.querySelector("[data-savings-badge]")).toBeNull();
    expect(card3.textContent).not.toContain("vs avg");

    // Card 4: undefined savings and blank brand omitted
    const card4 = cards[3]!;
    expect(card4.querySelector("[data-stop-brand]")).toBeNull();
    expect(card4.querySelector("[data-savings-badge]")).toBeNull();

    // Live EN -> DE switch formats 3-decimal comma prices, route average, savings, and badges
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const deStopsSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Günstige Tankstopps abseits der Autobahn"]',
    );
    expect(deStopsSection).not.toBeNull();
    expect(deStopsSection?.textContent).toContain("Routen-Ø 1,869 €/L");
    expect(deStopsSection?.textContent).toContain("1,729 €/L");
    expect(deStopsSection?.textContent).toContain("-14 ct/L vs. Routen-Ø");
    expect(deStopsSection?.textContent).toContain("1,4 km abseits der Route");
    expect(deStopsSection?.textContent).toContain("Bei 210 km");
    expect(deStopsSection?.textContent).toContain("Geöffnet");
    expect(deStopsSection?.textContent).toContain("Geschlossen");

    // Empty fuel stops state + omitted routeAveragePriceEur
    harness.unmount();
    const emptyFuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "diesel",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyFuelPlan }} />);
    const deEmptySection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Günstige Tankstopps abseits der Autobahn"]',
    );
    expect(deEmptySection?.textContent).toContain(
      "Keine geöffneten Tankstellen entlang dieser Route gefunden.",
    );
    expect(deEmptySection?.textContent).not.toContain("Routen-Ø");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    const enEmptySection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Off-exit fuel stops"]',
    );
    expect(enEmptySection?.textContent).toContain("No open petrol stations found near this route.");
    expect(enEmptySection?.textContent).not.toContain("Route avg");
  });

  it("renders EV Stop cards with Autobahn roadId badge, tabular maxPowerKw, subtitle/description lines, off-route distance, trip progress, corridor behavior, and empty state", () => {
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          {
            id: "ev-wuerzburg",
            roadId: "A3",
            title: "Raststätte Würzburg Nord",
            subtitle: "Ionity / EnBW Schnellladepark",
            description: ["Betreiber: EnBW mobility+ AG", "Ladepunkt 1: CCS 300 kW", "   "],
            point: { lat: 49.765, lon: 9.935 },
            maxPowerKw: 300,
            distanceFromRouteKm: 0.3,
            routeProgressKm: 245,
          },
          {
            id: "ev-no-power",
            roadId: "A7",
            title: "Autohof Marktheidenfeld",
            description: [],
            point: { lat: 49.852, lon: 9.548 },
            distanceFromRouteKm: 1.2,
            routeProgressKm: 0,
          },
        ],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: evPlan }} />);

    const evSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Motorway EV charging stops"]',
    );
    expect(evSection).not.toBeNull();
    expect(evSection?.textContent).toContain("Motorway EV charging stops");
    expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();

    const cards = Array.from(
      evSection?.querySelectorAll<HTMLElement>('[data-stop-card="ev_stop"]') ?? [],
    );
    expect(cards).toHaveLength(2);

    const card1 = cards[0]!;
    expect(card1.className).toContain("rounded-card");
    expect(card1.className).toContain("bg-canvas");
    expect(card1.querySelector('[data-ev-road-badge="A3"]')?.textContent?.trim()).toBe("A3");
    expect(card1.textContent).toContain("Raststätte Würzburg Nord");
    expect(card1.textContent).toContain("Ionity / EnBW Schnellladepark");
    expect(card1.textContent).toContain("Betreiber: EnBW mobility+ AG");
    expect(card1.textContent).toContain("Ladepunkt 1: CCS 300 kW");
    expect(card1.textContent).toContain("Max power");
    expect(card1.textContent).toContain("300 kW");
    expect(
      Array.from(card1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("300 kW"),
      ),
    ).toBe(true);
    expect(card1.textContent).toContain("0.3 km off route");
    expect(card1.textContent).toContain("At 245 km");

    // Card 2: no maxPowerKw, no subtitle, no description, routeProgressKm === 0 omitted
    const card2 = cards[1]!;
    expect(card2.querySelector('[data-ev-road-badge="A7"]')?.textContent?.trim()).toBe("A7");
    expect(card2.textContent).toContain("Autohof Marktheidenfeld");
    expect(card2.textContent).not.toContain("Max power");
    expect(card2.textContent).not.toContain("kW");
    expect(card2.textContent).toContain("1.2 km off route");
    expect(card2.textContent).not.toContain("At 0 km");

    // Corridor mode omits route progress and avoids misleading 0 km off-route placeholder
    harness.unmount();
    const corridorEvPlan = createSampleCorridorResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          {
            id: "ev-corridor",
            roadId: "A3",
            title: "Raststätte Spessart",
            description: ["CCS 150 kW"],
            point: { lat: 49.9, lon: 9.4 },
            maxPowerKw: 150,
            distanceFromRouteKm: 0,
            routeProgressKm: 0,
          },
        ],
        degradedSources: [],
      },
    });
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: corridorEvPlan }} />);
    const corridorCard = harness.container.querySelector<HTMLElement>('[data-stop-card="ev_stop"]');
    expect(corridorCard?.textContent).toContain("Raststätte Spessart");
    expect(corridorCard?.textContent).toContain("150 kW");
    expect(corridorCard?.textContent).not.toContain("0 km");

    // Empty EV state in EN and DE
    harness.unmount();
    const emptyEvPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyEvPlan }} />);
    expect(
      harness.container.querySelector('section[aria-label="Motorway EV charging stops"]')
        ?.textContent,
    ).toContain("No Autobahn EV charging hubs found along this route.");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(
      harness.container.querySelector('section[aria-label="Schnellladestopps an der Autobahn"]')
        ?.textContent,
    ).toContain("Keine Autobahn-Ladestationen entlang dieser Route gefunden.");
  });

  it("renders deterministic Google Maps and Apple Maps navigation links as non-nested siblings of click-to-focus controls and synchronizes map focus across fuel and EV stops in EN and DE", () => {
    const observed: { mapSlot: AppShellMapSlotProps | null } = { mapSlot: null };
    const renderMap = (props: AppShellMapSlotProps) => {
      observed.mapSlot = props;
      return (
        <output data-testid="map-focus-probe">
          {props.focusedItem ? `${props.focusedItem.kind}:${props.focusedItem.id}` : "none"}
        </output>
      );
    };

    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "diesel",
        isDemoPrices: true,
        routeAveragePriceEur: 1.759,
        fuelStops: [
          {
            id: "fuel-1",
            name: "JET Offenbach",
            brand: "JET",
            street: "Südring 14",
            postCode: "63069",
            place: "Offenbach",
            point: { lat: 50.052, lon: 8.765 },
            priceEur: 1.689,
            fuelType: "diesel",
            isOpen: true,
            distanceFromRouteKm: 1.4,
            routeProgressKm: 120,
            savingsVsRouteAvgCents: 7,
          },
          {
            id: "fuel-2",
            name: "HEM Hanau",
            brand: "HEM",
            street: "Frankfurter Str. 88",
            postCode: "63450",
            place: "Hanau",
            point: { lat: 50.13, lon: 8.91 },
            priceEur: 1.719,
            fuelType: "diesel",
            isOpen: true,
            distanceFromRouteKm: 1.8,
            routeProgressKm: 145,
            savingsVsRouteAvgCents: 4,
          },
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: fuelPlan }} renderMap={renderMap} />,
    );

    const card1 = harness.container.querySelector<HTMLElement>('[data-stop-id="fuel-1"]');
    const card2 = harness.container.querySelector<HTMLElement>('[data-stop-id="fuel-2"]');
    expect(card1).not.toBeNull();
    expect(card2).not.toBeNull();

    const googleLink = card1?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to JET Offenbach with Google Maps"]',
    );
    const appleLink = card1?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to JET Offenbach with Apple Maps"]',
    );
    const focusButton1 = card1?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: JET Offenbach"]',
    );
    const focusButton2 = card2?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: HEM Hanau"]',
    );

    expect(googleLink).not.toBeNull();
    expect(appleLink).not.toBeNull();
    expect(focusButton1).not.toBeNull();
    expect(focusButton2).not.toBeNull();

    // Exact URLs, safety attributes, 999px pill & >= 44px touch target
    expect(googleLink?.href).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=50.052,8.765",
    );
    expect(appleLink?.href).toBe("https://maps.apple.com/?daddr=50.052,8.765&dirflg=d");
    for (const link of [googleLink!, appleLink!]) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.className).toContain("rounded-pill");
      expect(link.className).toContain("min-h-[44px]");
    }

    // Strict non-nested sibling architecture: focus button is NEVER an ancestor or descendant of nav links
    expect(focusButton1?.contains(googleLink!)).toBe(false);
    expect(focusButton1?.contains(appleLink!)).toBe(false);
    expect(googleLink?.contains(focusButton1!)).toBe(false);
    expect(appleLink?.contains(focusButton1!)).toBe(false);
    expect(focusButton1?.parentElement).toBe(googleLink?.parentElement);
    expect(focusButton1?.parentElement).toBe(appleLink?.parentElement);
    expect(focusButton1?.className).toContain("min-h-[44px]");
    expect(focusButton1?.getAttribute("aria-pressed")).toBe("false");

    // Clicking external navigation links must NOT trigger map focus (cancel happy-dom default navigation at container boundary after bubbling)
    const preventOfflineNavigation = (event: Event) => {
      event.preventDefault();
    };
    harness.container.addEventListener("click", preventOfflineNavigation);
    try {
      act(() => {
        googleLink?.click();
        appleLink?.click();
      });
    } finally {
      harness.container.removeEventListener("click", preventOfflineNavigation);
    }
    expect(harness.container.querySelector('[data-testid="map-focus-probe"]')?.textContent).toBe(
      "none",
    );
    expect(focusButton1?.getAttribute("aria-pressed")).toBe("false");

    // Clicking focus button emits { kind: "fuel_stop", id, point } and highlights the active card
    act(() => {
      focusButton1?.click();
    });
    expect(harness.container.querySelector('[data-testid="map-focus-probe"]')?.textContent).toBe(
      "fuel_stop:fuel-1",
    );
    expect(observed.mapSlot?.focusedItem).toEqual({
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 50.052, lon: 8.765 },
    });
    expect(focusButton1?.getAttribute("aria-pressed")).toBe("true");
    expect(card1?.getAttribute("data-focused")).toBe("true");
    expect(card1?.className).toContain("border-ink");
    expect(focusButton2?.getAttribute("aria-pressed")).toBe("false");
    expect(card2?.getAttribute("data-focused")).toBe("false");
    expect(card2?.className).toContain("border-surface-pressed");

    // Live EN -> DE switch updates Demo Price badge, nav aria-labels, and focus button labels while preserving focus
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(harness.container.querySelector("[data-demo-prices-badge]")?.textContent).toContain(
      "Demopreise",
    );
    expect(
      card1?.querySelector('a[aria-label="Zu JET Offenbach mit Google Maps navigieren"]'),
    ).not.toBeNull();
    expect(
      card1?.querySelector('a[aria-label="Zu JET Offenbach mit Apple Maps navigieren"]'),
    ).not.toBeNull();
    const deFocusButton1 = card1?.querySelector<HTMLButtonElement>(
      'button[aria-label="Auf Karte zeigen: JET Offenbach"]',
    );
    expect(deFocusButton1).not.toBeNull();
    expect(deFocusButton1?.getAttribute("aria-pressed")).toBe("true");

    // Bidirectional sync: focusing stop 2 from map slot highlights card 2
    act(() => {
      observed.mapSlot?.onFocusItem({
        kind: "fuel_stop",
        id: "fuel-2",
        point: { lat: 50.13, lon: 8.91 },
      });
    });
    expect(card1?.getAttribute("data-focused")).toBe("false");
    expect(card2?.getAttribute("data-focused")).toBe("true");

    // EV stop card navigation links and focus emission ({ kind: "ev_stop", id, point })
    harness.unmount();
    window.localStorage.clear();
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          {
            id: "ev-1",
            roadId: "A3",
            title: "Raststätte Würzburg Nord",
            description: [],
            point: { lat: 49.765, lon: 9.935 },
            maxPowerKw: 300,
            distanceFromRouteKm: 0.3,
            routeProgressKm: 245,
          },
        ],
        degradedSources: [],
      },
    });
    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: evPlan }} renderMap={renderMap} />,
    );

    const evCard = harness.container.querySelector<HTMLElement>('[data-stop-id="ev-1"]');
    const evGoogleLink = evCard?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to Raststätte Würzburg Nord with Google Maps"]',
    );
    const evAppleLink = evCard?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to Raststätte Würzburg Nord with Apple Maps"]',
    );
    const evFocusButton = evCard?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Raststätte Würzburg Nord"]',
    );

    expect(evGoogleLink?.href).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=49.765,9.935",
    );
    expect(evAppleLink?.href).toBe("https://maps.apple.com/?daddr=49.765,9.935&dirflg=d");
    expect(evFocusButton?.contains(evGoogleLink!)).toBe(false);
    expect(evFocusButton?.parentElement).toBe(evGoogleLink?.parentElement);

    harness.container.addEventListener("click", preventOfflineNavigation);
    try {
      act(() => {
        evGoogleLink?.click();
        evAppleLink?.click();
      });
    } finally {
      harness.container.removeEventListener("click", preventOfflineNavigation);
    }
    expect(observed.mapSlot?.focusedItem).toBeNull();

    act(() => {
      evFocusButton?.click();
    });
    expect(observed.mapSlot?.focusedItem).toEqual({
      kind: "ev_stop",
      id: "ev-1",
      point: { lat: 49.765, lon: 9.935 },
    });
    expect(evFocusButton?.getAttribute("aria-pressed")).toBe("true");
    expect(evCard?.getAttribute("data-focused")).toBe("true");
    expect(evCard?.className).toContain("border-ink");
  });
});
