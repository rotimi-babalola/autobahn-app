// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AppShell,
  type AppShellController,
  type AppShellSlotProps,
  type MapFocusTarget,
} from "@/components/AppShell";
import type { RiskLevel, TripReasonKey } from "@/lib/domain";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleCorridorResponse,
  createSampleTripResponse,
} from "./test-helpers";

const mockedPathname = vi.hoisted(() => ({ current: "/en" }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockedPathname.current,
}));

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

const SAMPLE_FOCUS_TARGET: MapFocusTarget = {
  kind: "fuel_stop",
  id: "station-a3-1",
  point: { lat: 49.97, lon: 9.15 },
};

function createCoordinationProbe() {
  const counts = { results: 0, map: 0 };
  const observed: {
    resultsSlot: AppShellSlotProps | null;
    mapSlot: AppShellSlotProps | null;
  } = {
    resultsSlot: null,
    mapSlot: null,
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

  const renderResults = (props: AppShellSlotProps) => {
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
      </div>
    );
  };

  const renderMap = (props: AppShellSlotProps) => {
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
    mockedPathname.current = "/en";
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("shares focusedItem and onFocusItem across results/map slots, isolates draft edits from slot re-renders, and resets focus on plan transitions", async () => {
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
      />,
    );

    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");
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

    // 3. Batched same-plan transition (planA -> loading -> planA in one tick) clears stale focus
    await act(async () => {
      clickTestId("replay-same-plan");
      await Promise.resolve();
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");

    // 4. Leaving "ready" (loading -> same planA later) automatically resets focus
    act(() => {
      clickTestId("focus-from-results");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");

    act(() => {
      clickTestId("start-next-request");
    });
    expect(textOf("results-focused")).toBe("none");
    expect(textOf("map-focused")).toBe("none");

    await act(async () => {
      const pending = probe.getPendingRequest();
      pending.resolve(planA);
      await pending.promise;
    });
    expect(textOf("results-focused")).toBe("none");

    // 5. Re-focus and transition to a different plan object (planB)
    act(() => {
      clickTestId("focus-from-results");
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

    // 6. Explicit clear from map works cleanly on planB
    act(() => {
      clickTestId("focus-from-results");
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");

    act(() => {
      clickTestId("clear-focus-from-map");
    });
    expect(textOf("map-focused")).toBe("none");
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

    // Compact Autobahn pills render normalized motorways as crawlable localized corridor links (>=44px)
    const autobahnPills = Array.from(
      tripBanner?.querySelectorAll<HTMLAnchorElement>("a[data-autobahn-pill]") ?? [],
    );
    expect(autobahnPills.map((el) => el.getAttribute("data-autobahn-pill"))).toEqual(["A9", "A7"]);
    expect(autobahnPills.map((el) => el.getAttribute("href"))).toEqual([
      "/en/autobahn/a9",
      "/en/autobahn/a7",
    ]);
    for (const pill of autobahnPills) {
      expect(pill.className).toContain("min-h-[44px]");
      expect(pill.className).toContain("min-w-[44px]");
      expect(pill.getAttribute("aria-current")).toBeNull();
    }

    // Switching to DE localizes traversed Autobahn link hrefs to /de/autobahn/*
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(
      Array.from(
        harness.container.querySelectorAll<HTMLAnchorElement>("a[data-autobahn-pill]"),
      ).map((el) => el.getAttribute("href")),
    ).toEqual(["/de/autobahn/a9", "/de/autobahn/a7"]);
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });

    // Corridor Mode omits 0 km / 0 min and marks active corridor pill with aria-current="page"
    const corridorPlan = createSampleCorridorResponse();
    mockedPathname.current = "/en/autobahn/a3";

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
      corridorBanner?.querySelectorAll<HTMLAnchorElement>("a[data-autobahn-pill]") ?? [],
    );
    expect(corridorPills.map((el) => el.getAttribute("data-autobahn-pill"))).toEqual(["A3"]);
    expect(corridorPills[0]?.getAttribute("href")).toBe("/en/autobahn/a3");
    expect(corridorPills[0]?.getAttribute("aria-current")).toBe("page");

    // Non-normalizable road labels render safely as non-link spans alongside normalized corridor links
    mockedPathname.current = "/en";
    const mixedRoadPlan = createSampleTripResponse({
      route: {
        ...createSampleTripResponse().route,
        autobahnIds: ["A 3", "B2"],
      },
    });
    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: mixedRoadPlan }} />);
    const mixedBanner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Trip risk summary"]',
    );
    const normalizedA3Link = mixedBanner?.querySelector<HTMLAnchorElement>(
      'a[data-autobahn-pill="A 3"]',
    );
    expect(normalizedA3Link?.getAttribute("href")).toBe("/en/autobahn/a3");
    const nonAutobahnB2Span = mixedBanner?.querySelector<HTMLSpanElement>(
      'span[data-autobahn-pill="B2"]',
    );
    expect(nonAutobahnB2Span?.textContent?.trim()).toBe("B2");
    expect(mixedBanner?.querySelector('a[data-autobahn-pill="B2"]')).toBeNull();

    // Degraded trip fallback (distanceKm: 0, durationMinutes: 0) renders '—' instead of '0 km' / '0 min'
    const degradedTripPlan = createSampleTripResponse({
      route: {
        ...createSampleTripResponse().route,
        distanceKm: 0,
        durationMinutes: 0,
        geometry: [],
        autobahnIds: ["A9", "A3", "A7"],
        statesCrossed: ["BY", "HH"],
      },
      degradedSources: ["route"],
    });

    harness.unmount();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: degradedTripPlan }} />);

    const degradedBanner = harness.container.querySelector<HTMLElement>(
      '[aria-label="Trip risk summary"]',
    );
    expect(degradedBanner).not.toBeNull();
    expect(degradedBanner?.textContent).toContain("Distance—");
    expect(degradedBanner?.textContent).toContain("Duration—");
    expect(degradedBanner?.textContent).not.toContain("0 km");
    expect(degradedBanner?.textContent).not.toContain("0 min");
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
        "A3:warning",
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

    // Degraded-source notice is calm, monochrome, non-blocking role="status" aria-live="polite" without nested border
    const notice = banner?.querySelector<HTMLElement>('[role="status"]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute("aria-live")).toBe("polite");
    expect(notice?.className).toContain("bg-surface-subtle");
    expect(notice?.className).not.toContain("border-surface-pressed");
    expect(notice?.className).not.toContain("status-closure");
    expect(notice?.className).not.toContain("status-roadwork");
    expect(notice?.textContent).toContain("Partial live data");
    expect(notice?.textContent).toContain(
      "Some live feeds could not be reached and were skipped: NINA civil alerts, Tankerkönig fuel prices, A3 (Warnings), DWD weather, A3 (Closures).",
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
      degradedSources: ["nina", "A3:closure", "A3:warning"],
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
      "NINA civil alerts, A3 (Closures), A3 (Warnings)",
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
      "NINA-Warnmeldungen, A3 (Sperrungen), A3 (Warnungen)",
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

  it("resets focusedItem when a request errors or cancels back to idle", async () => {
    const planA = createSampleTripResponse();
    const probe = createCoordinationProbe();

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={probe.renderTripPanel}
        renderMap={probe.renderMap}
      />,
    );

    act(() => {
      probe.observed.mapSlot?.onFocusItem(SAMPLE_FOCUS_TARGET);
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");

    // Trigger request that rejects into error state
    act(() => {
      clickTestId("start-next-request");
    });
    await act(async () => {
      probe.getPendingRequest().reject(new Error("Upstream unavailable"));
      await Promise.resolve();
    });

    expect(textOf("map-focused")).toBe("none");
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]')?.textContent,
    ).toContain("Unable to load live conditions");

    // Re-load planA, re-focus, then start a request and cancel back to idle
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
    });
    expect(textOf("map-focused")).toBe("fuel_stop:station-a3-1");

    act(() => {
      clickTestId("start-next-request");
      clickTestId("cancel-active-request");
    });
    expect(textOf("map-focused")).toBe("none");
    expect(harness.container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
      "Ready to plan",
    );
  });
});
