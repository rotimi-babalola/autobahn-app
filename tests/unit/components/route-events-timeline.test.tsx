// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AppShell,
  type AppShellController,
  type AppShellMapSlotProps,
} from "@/components/AppShell";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type {
  HolidayAdvisory,
  OfficialAlert,
  WeatherSegment,
} from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import { createComponentTestHarness, createSampleTripResponse } from "./test-helpers";

function createRoadEvent(
  kind: "closure" | "warning" | "roadwork",
  overrides: Partial<AutobahnItem> = {},
): AutobahnItem {
  return {
    id: `${kind}-1`,
    roadId: "A3",
    kind,
    title: `Sample ${kind}`,
    subtitle: "Between Frankfurt and Würzburg",
    description: ["Lane restricted", "Expect slow traffic"],
    point: { lat: 49.972, lon: 9.152 },
    isBlocked: kind === "closure",
    startTimestamp: "2026-04-15T20:00:00.000+0200",
    extent: "4.5 km",
    distanceToRouteKm: 0.6,
    ...overrides,
  };
}

function createWebcamItem(overrides: Partial<AutobahnItem> = {}): AutobahnItem {
  return {
    id: "cam-a3-1",
    roadId: "A3",
    kind: "webcam",
    title: "A3 Aschaffenburg West",
    subtitle: "Richtung Würzburg",
    description: [],
    point: { lat: 49.973, lon: 9.104 },
    isBlocked: false,
    distanceToRouteKm: 0.2,
    imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
    streamUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.m3u8",
    ...overrides,
  };
}

function createOfficialAlert(overrides: Partial<OfficialAlert> = {}): OfficialAlert {
  return {
    id: "alert-1",
    source: "dwd",
    severity: "severe",
    headline: "Severe wind gusts expected",
    description: "Gusts up to 85 km/h along exposed stretches.",
    effectiveIso: "2026-11-15T14:00:00Z",
    expiresIso: "2026-11-15T22:00:00Z",
    state: "BY",
    ...overrides,
  };
}

function createHolidayAdvisory(overrides: Partial<HolidayAdvisory> = {}): HolidayAdvisory {
  return {
    state: "BY",
    kind: "school_vacation",
    name: "Herbstferien",
    startDate: "2026-11-02",
    endDate: "2026-11-06",
    congestionRisk: "high",
    ...overrides,
  };
}

function createWeatherSegment(overrides: Partial<WeatherSegment> = {}): WeatherSegment {
  return {
    waypointIndex: 0,
    point: { lat: 49.8, lon: 9.9 },
    etaIso: "2026-11-15T15:30:00Z",
    temperatureC: 1.0,
    precipitationMm: 4.5,
    windSpeedKmh: 65,
    visibilityM: 420,
    condition: "rain",
    icon: "rain",
    hazards: ["ice_risk", "heavy_rain", "strong_wind", "low_visibility"],
    ...overrides,
  };
}

function createMapProbe() {
  const observed: { mapSlot: AppShellMapSlotProps | null } = { mapSlot: null };
  const renderMap = (props: AppShellMapSlotProps) => {
    observed.mapSlot = props;
    return (
      <output data-testid="timeline-map-probe">
        {props.focusedItem ? `${props.focusedItem.kind}:${props.focusedItem.id}` : "none"}
      </output>
    );
  };
  return { observed, renderMap };
}

function getTimelineTablist(container: HTMLElement, label = "Route events & conditions") {
  return container.querySelector<HTMLElement>(`[role="tablist"][aria-label="${label}"]`);
}

function getTimelineTabs(container: HTMLElement, label = "Route events & conditions") {
  const tablist = getTimelineTablist(container, label);
  return Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
}

describe("Route Events Timeline — Tabs, Defaults, and Keyboard Navigation (#81)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("mounts all 7 category tabs with monochrome pill styling, tabular counts, and deterministic aria-controls/aria-labelledby links", () => {
    const plan = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3"],
        closures: [createRoadEvent("closure", { id: "cl-1" })],
        warnings: [
          createRoadEvent("warning", { id: "wa-1" }),
          createRoadEvent("warning", { id: "wa-2" }),
        ],
        roadworks: [
          createRoadEvent("roadwork", { id: "rw-1" }),
          createRoadEvent("roadwork", { id: "rw-2" }),
          createRoadEvent("roadwork", { id: "rw-3" }),
        ],
        webcams: [createWebcamItem({ id: "cam-1" })],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      intelligence: {
        alerts: [createOfficialAlert({ id: "al-1" }), createOfficialAlert({ id: "al-2" })],
        holidayAdvisories: [createHolidayAdvisory()],
        weatherAlongRoute: [
          createWeatherSegment({ waypointIndex: 0 }),
          createWeatherSegment({ waypointIndex: 1 }),
          createWeatherSegment({ waypointIndex: 2 }),
          createWeatherSegment({ waypointIndex: 3 }),
        ],
        summary: { overallRisk: "high", reasons: ["closures_active"] },
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan }} />);

    const tablist = getTimelineTablist(harness.container);
    expect(tablist).not.toBeNull();
    expect(tablist?.className).toContain("flex-wrap");
    expect(tablist?.className).toContain("min-w-0");

    const tabs = getTimelineTabs(harness.container);
    expect(tabs).toHaveLength(7);

    const expectedTabs = [
      { label: "Closures", count: "1" },
      { label: "Warnings", count: "2" },
      { label: "Roadworks", count: "3" },
      { label: "Alerts", count: "2" },
      { label: "Holidays", count: "1" },
      { label: "Weather", count: "4" },
      { label: "Webcams", count: "1" },
    ];

    for (let i = 0; i < expectedTabs.length; i += 1) {
      const tab = tabs[i]!;
      const expected = expectedTabs[i]!;
      expect(tab.textContent).toContain(expected.label);
      expect(tab.textContent).toContain(expected.count);
      expect(tab.className).toContain("min-h-[44px]");
      expect(tab.className).toContain("rounded-pill");

      const countEl = tab.querySelector(".tabular-nums");
      expect(countEl?.textContent?.trim()).toBe(expected.count);

      const panelId = tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      const panel = harness.container.querySelector<HTMLElement>(`#${CSS.escape(panelId!)}`);
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);

      if (i === 0) {
        expect(tab.getAttribute("aria-selected")).toBe("true");
        expect(tab.tabIndex).toBe(0);
        expect(tab.className).toContain("bg-uber-black");
        expect(tab.className).toContain("text-canvas");
        expect(panel?.hidden).toBe(false);
      } else {
        expect(tab.getAttribute("aria-selected")).toBe("false");
        expect(tab.tabIndex).toBe(-1);
        expect(tab.className).toContain("bg-surface-soft");
        expect(tab.className).toContain("text-ink");
        expect(panel?.hidden).toBe(true);
      }
    }
  });

  it("selects the first non-empty category in priority order (closures -> alerts -> warnings -> roadworks -> holidays -> weather -> webcams, defaulting to closures when empty)", () => {
    const cases: Array<{
      readonly name: string;
      readonly plan: TripPlanResponse;
      readonly expectedTabLabel: string;
    }> = [
      {
        name: "alerts over warnings/roadworks when closures empty",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [createRoadEvent("warning")],
            roadworks: [createRoadEvent("roadwork")],
            webcams: [createWebcamItem()],
            parking: [],
            evStations: [],
            degradedSources: [],
          },
          intelligence: {
            alerts: [createOfficialAlert()],
            holidayAdvisories: [createHolidayAdvisory()],
            weatherAlongRoute: [createWeatherSegment()],
            summary: { overallRisk: "high", reasons: ["alert_severe"] },
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Alerts",
      },
      {
        name: "warnings when closures and alerts empty",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [createRoadEvent("warning")],
            roadworks: [createRoadEvent("roadwork")],
            webcams: [],
            parking: [],
            evStations: [],
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Warnings",
      },
      {
        name: "roadworks when closures, alerts, and warnings empty",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [],
            roadworks: [createRoadEvent("roadwork")],
            webcams: [],
            parking: [],
            evStations: [],
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Roadworks",
      },
      {
        name: "holidays when road events and alerts empty",
        plan: createSampleTripResponse({
          intelligence: {
            alerts: [],
            holidayAdvisories: [createHolidayAdvisory()],
            weatherAlongRoute: [createWeatherSegment()],
            summary: { overallRisk: "moderate", reasons: ["holiday_school_mid"] },
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Holidays",
      },
      {
        name: "weather when only weather and webcams exist",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [],
            roadworks: [],
            webcams: [createWebcamItem()],
            parking: [],
            evStations: [],
            degradedSources: [],
          },
          intelligence: {
            alerts: [],
            holidayAdvisories: [],
            weatherAlongRoute: [createWeatherSegment()],
            summary: { overallRisk: "low", reasons: ["clear_conditions"] },
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Weather",
      },
      {
        name: "webcams when only webcams exist",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [],
            roadworks: [],
            webcams: [createWebcamItem()],
            parking: [],
            evStations: [],
            degradedSources: [],
          },
        }),
        expectedTabLabel: "Webcams",
      },
      {
        name: "closures fallback when all categories are empty",
        plan: createSampleTripResponse(),
        expectedTabLabel: "Closures",
      },
    ];

    for (const testCase of cases) {
      harness.render(<AppShell initialRequestState={{ status: "ready", plan: testCase.plan }} />);
      const tabs = getTimelineTabs(harness.container);
      const selected = tabs.filter((tab) => tab.getAttribute("aria-selected") === "true");
      expect(selected, testCase.name).toHaveLength(1);
      expect(selected[0]?.textContent, testCase.name).toContain(testCase.expectedTabLabel);
      harness.unmount();
    }
  });

  it("supports pointer selection and full WAI-ARIA keyboard navigation (ArrowRight, ArrowLeft wrap-around, Home, End, modifier-key pass-through)", () => {
    const plan = createSampleTripResponse();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan }} />);

    const tabs = getTimelineTabs(harness.container);
    expect(tabs).toHaveLength(7);

    // Starts on Closures (index 0)
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[0]?.tabIndex).toBe(0);

    // Modifier-key combos pass through without changing tab or calling preventDefault
    for (const mod of [
      { key: "ArrowRight", altKey: true },
      { key: "ArrowLeft", ctrlKey: true },
      { key: "Home", metaKey: true },
      { key: "End", altKey: true },
    ]) {
      const modEvent = new KeyboardEvent("keydown", { ...mod, bubbles: true, cancelable: true });
      act(() => {
        tabs[0]?.focus();
        tabs[0]?.dispatchEvent(modEvent);
      });
      expect(modEvent.defaultPrevented).toBe(false);
      expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    }

    // ArrowLeft from index 0 wraps around to index 6 (Webcams)
    act(() => {
      tabs[0]?.focus();
      tabs[0]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[6]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[6]?.tabIndex).toBe(0);
    expect(tabs[0]?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tabs[6]);

    // ArrowRight from index 6 wraps around to index 0 (Closures)
    act(() => {
      tabs[6]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);

    // ArrowRight advances sequentially to Warnings (index 1)
    act(() => {
      tabs[0]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[1]);

    // End jumps to Webcams (index 6)
    act(() => {
      tabs[1]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[6]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[6]);

    // Home jumps to Closures (index 0)
    act(() => {
      tabs[6]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);

    // Pointer click selects Weather (index 5)
    act(() => {
      tabs[5]?.click();
    });
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[5]?.tabIndex).toBe(0);
    expect(tabs[0]?.tabIndex).toBe(-1);
  });

  it("preserves the user's selected tab across EN <-> DE switches and resets to smart default only when a different plan loads", async () => {
    const planA = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3"],
        closures: [createRoadEvent("closure")],
        warnings: [],
        roadworks: [],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      intelligence: {
        alerts: [],
        holidayAdvisories: [createHolidayAdvisory()],
        weatherAlongRoute: [createWeatherSegment()],
        summary: { overallRisk: "high", reasons: ["closures_active"] },
        degradedSources: [],
      },
    });
    const planB = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A9"],
        closures: [],
        warnings: [],
        roadworks: [createRoadEvent("roadwork", { id: "rw-a9", roadId: "A9" })],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
    });

    const renderTripPanel = (controller: AppShellController) => (
      <button
        type="button"
        data-testid="load-plan-b"
        onClick={() => {
          void controller.runPlanRequest("trip", () => Promise.resolve(planB));
        }}
      >
        Load plan B
      </button>
    );

    const probe = createMapProbe();
    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={renderTripPanel}
        renderMap={probe.renderMap}
      />,
    );

    // Default tab for planA is Closures (index 0)
    const enTabs = getTimelineTabs(harness.container);
    expect(enTabs[0]?.getAttribute("aria-selected")).toBe("true");

    // User switches to Weather tab (index 5)
    act(() => {
      enTabs[5]?.click();
    });
    expect(enTabs[5]?.getAttribute("aria-selected")).toBe("true");

    // Switch EN -> DE: selected tab stays Weather ("Wetter")
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const deTabs = getTimelineTabs(harness.container, "Meldungen & Bedingungen auf der Route");
    expect(deTabs).toHaveLength(7);
    expect(deTabs[5]?.textContent).toContain("Wetter");
    expect(deTabs[5]?.getAttribute("aria-selected")).toBe("true");

    // Switch DE -> EN: selected tab still Weather
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(getTimelineTabs(harness.container)[5]?.getAttribute("aria-selected")).toBe("true");

    // Loading a different plan (planB) resets active tab to planB's smart default (Roadworks, index 2)
    await act(async () => {
      harness.container.querySelector<HTMLButtonElement>('[data-testid="load-plan-b"]')?.click();
      await Promise.resolve();
    });

    const planBTabs = getTimelineTabs(harness.container);
    expect(planBTabs[2]?.textContent).toContain("Roadworks");
    expect(planBTabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(planBTabs[5]?.getAttribute("aria-selected")).toBe("false");
  });
});

describe("Route Events Timeline — Road Events, Official Alerts, and Holidays Cards (#81)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders Closures, Warnings, and Roadworks cards with semantic badges, blocked indicator, extent, formatted/fallback startTimestamp, tabular distance, description lines, and bidirectional map-focus sync", () => {
    const probe = createMapProbe();
    const plan = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3", "A7"],
        closures: [
          createRoadEvent("closure", {
            id: "cl-blocked",
            roadId: "A3",
            title: "A3 Aschaffenburg Full Closure",
            subtitle: "Direction Würzburg",
            isBlocked: true,
            extent: "3.2 km",
            startTimestamp: "2026-04-15T20:00:00.000+0200",
            distanceToRouteKm: 0.4,
            description: ["Detour via U14", "   ", "Reopens 05:00"],
            point: { lat: 49.972, lon: 9.152 },
          }),
          createRoadEvent("closure", {
            id: "cl-unparseable",
            roadId: "A7",
            title: "A7 Ramp Restriction",
            subtitle: undefined,
            isBlocked: false,
            extent: undefined,
            startTimestamp: "Approx. tonight",
            distanceToRouteKm: undefined,
            description: [],
            point: { lat: 49.8, lon: 10.1 },
          }),
        ],
        warnings: [
          createRoadEvent("warning", {
            id: "wa-1",
            roadId: "A3",
            title: "A3 Debris on carriageway",
            subtitle: "Right lane",
            isBlocked: false,
            extent: "1.5 km",
            startTimestamp: "2026-11-15T13:15:00Z",
            distanceToRouteKm: 0.8,
            description: ["Drive carefully"],
            point: { lat: 49.91, lon: 9.21 },
          }),
        ],
        roadworks: [
          createRoadEvent("roadwork", {
            id: "rw-1",
            roadId: "A7",
            title: "A7 Bridge maintenance",
            subtitle: "Speed limit 80 km/h",
            isBlocked: false,
            extent: "6.0 km",
            startTimestamp: "2026-11-10T06:00:00+01:00",
            distanceToRouteKm: 1.2,
            description: ["Narrowed lanes"],
            point: { lat: 50.11, lon: 9.61 },
          }),
        ],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    // 1. Closures tab active by default
    const closureCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="closure"]'),
    );
    expect(closureCards).toHaveLength(2);

    const cl1 = closureCards[0]!;
    const clBadge = cl1.querySelector<HTMLElement>('[data-category-badge="closure"]');
    expect(clBadge?.textContent?.trim()).toBe("Closure");
    expect(clBadge?.className).toContain("bg-status-closure-bg");
    expect(clBadge?.className).toContain("text-status-closure-text");
    expect(cl1.textContent).toContain("A3");
    expect(cl1.textContent).toContain("A3 Aschaffenburg Full Closure");
    expect(cl1.textContent).toContain("Direction Würzburg");
    expect(cl1.querySelector('[data-blocked-badge="true"]')?.textContent?.trim()).toBe("Blocked");
    expect(cl1.textContent).toContain("Extent");
    expect(cl1.textContent).toContain("3.2 km");
    expect(cl1.textContent).toContain("Start");
    expect(cl1.textContent).toContain("20:00");
    expect(cl1.textContent).toContain("0.4 km from route");
    expect(
      Array.from(cl1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("0.4 km from route"),
      ),
    ).toBe(true);
    expect(cl1.textContent).toContain("Detour via U14");
    expect(cl1.textContent).toContain("Reopens 05:00");
    expect(cl1.querySelectorAll("ul li")).toHaveLength(2);

    // Card 2: unparseable startTimestamp falls back gracefully, isBlocked=false omits blocked badge, undefined distance omitted
    const cl2 = closureCards[1]!;
    expect(cl2.querySelector('[data-blocked-badge="true"]')).toBeNull();
    expect(cl2.textContent).toContain("Approx. tonight");
    expect(cl2.textContent).not.toContain("from route");

    // Click-to-focus map synchronization on closure
    const clFocusBtn = cl1.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: A3 Aschaffenburg Full Closure"]',
    );
    expect(clFocusBtn).not.toBeNull();
    expect(clFocusBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(clFocusBtn?.className).toContain("min-h-[44px]");

    act(() => {
      clFocusBtn?.click();
    });
    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "closure",
      id: "cl-blocked",
      point: { lat: 49.972, lon: 9.152 },
    });
    expect(clFocusBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(cl1.getAttribute("data-focused")).toBe("true");
    expect(cl1.className).toContain("border-ink");

    // 2. Switch to Warnings tab (index 1) -> warning orange badge + map focus sync
    const tabs = getTimelineTabs(harness.container);
    act(() => {
      tabs[1]?.click();
    });
    const warningCard = harness.container.querySelector<HTMLElement>(
      '[data-timeline-card="warning"]',
    );
    expect(warningCard).not.toBeNull();
    const warnBadge = warningCard?.querySelector<HTMLElement>('[data-category-badge="warning"]');
    expect(warnBadge?.textContent?.trim()).toBe("Warning");
    expect(warnBadge?.className).toContain("bg-status-warning-bg");
    expect(warnBadge?.className).toContain("text-status-warning-text");
    expect(warningCard?.textContent).toContain("A3 Debris on carriageway");
    expect(warningCard?.textContent).toContain("0.8 km from route");

    const warnFocusBtn = warningCard?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: A3 Debris on carriageway"]',
    );
    act(() => {
      warnFocusBtn?.click();
    });
    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "warning",
      id: "wa-1",
      point: { lat: 49.91, lon: 9.21 },
    });
    expect(warnFocusBtn?.getAttribute("aria-pressed")).toBe("true");

    // 3. Switch to Roadworks tab (index 2) -> roadwork amber badge + map focus sync
    act(() => {
      tabs[2]?.click();
    });
    const roadworkCard = harness.container.querySelector<HTMLElement>(
      '[data-timeline-card="roadwork"]',
    );
    expect(roadworkCard).not.toBeNull();
    const rwBadge = roadworkCard?.querySelector<HTMLElement>('[data-category-badge="roadwork"]');
    expect(rwBadge?.textContent?.trim()).toBe("Roadwork");
    expect(rwBadge?.className).toContain("bg-status-roadwork-bg");
    expect(rwBadge?.className).toContain("text-status-roadwork-text");
    expect(roadworkCard?.textContent).toContain("A7 Bridge maintenance");
    expect(roadworkCard?.textContent).toContain("6.0 km");
    expect(roadworkCard?.textContent).toContain("1.2 km from route");

    // Bidirectional map-to-timeline focus sync
    act(() => {
      probe.observed.mapSlot?.onFocusItem({
        kind: "roadwork",
        id: "rw-1",
        point: { lat: 50.11, lon: 9.61 },
      });
    });
    expect(roadworkCard?.getAttribute("data-focused")).toBe("true");
    expect(
      roadworkCard
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Show on map: A7 Bridge maintenance"]',
        )
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("renders Official NINA & DWD Alerts cards with localized sources, WCAG AA severity tokens, German state name, and tabular effective/expiry times", () => {
    const plan = createSampleTripResponse({
      intelligence: {
        weatherAlongRoute: [],
        holidayAdvisories: [],
        alerts: [
          createOfficialAlert({
            id: "al-extreme",
            source: "nina_mowas",
            severity: "extreme",
            headline: "Extreme storm warning",
            description: "Avoid non-essential travel.",
            state: "BY",
            effectiveIso: "2026-11-15T14:00:00Z",
            expiresIso: "2026-11-15T20:00:00Z",
          }),
          createOfficialAlert({
            id: "al-severe",
            source: "dwd",
            severity: "severe",
            headline: "Severe freezing rain",
            description: undefined,
            state: "HE",
            effectiveIso: "2026-11-15T16:30:00Z",
            expiresIso: undefined,
          }),
          createOfficialAlert({
            id: "al-moderate",
            source: "nina_lhp",
            severity: "moderate",
            headline: "River flood watch",
            state: "NW",
            effectiveIso: "2026-11-15T10:00:00Z",
            expiresIso: "invalid-date-fallback",
          }),
          createOfficialAlert({
            id: "al-minor",
            source: "nina_police",
            severity: "minor",
            headline: "Police traffic advisory",
            state: undefined,
            effectiveIso: undefined,
            expiresIso: undefined,
          }),
        ],
        summary: { overallRisk: "high", reasons: ["alert_extreme"] },
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan }} />);

    // Alerts tab is auto-selected by priority when closures are empty
    const alertCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="alert"]'),
    );
    expect(alertCards).toHaveLength(4);

    // Extreme (NINA Civil Protection, closure red)
    const extremeBadge = alertCards[0]?.querySelector<HTMLElement>(
      '[data-severity-badge="extreme"]',
    );
    expect(extremeBadge?.textContent?.trim()).toBe("Extreme");
    expect(extremeBadge?.className).toContain("bg-status-closure-bg");
    expect(extremeBadge?.className).toContain("text-status-closure-text");
    expect(alertCards[0]?.textContent).toContain("NINA Civil Protection");
    expect(alertCards[0]?.textContent).toContain("Extreme storm warning");
    expect(alertCards[0]?.textContent).toContain("Avoid non-essential travel.");
    expect(alertCards[0]?.textContent).toContain("Bavaria");
    expect(alertCards[0]?.textContent).toContain("Effective");
    expect(alertCards[0]?.textContent).toContain("Until");
    expect(
      Array.from(alertCards[0]?.querySelectorAll(".tabular-nums") ?? []).some((el) =>
        el.textContent?.includes("15:00"),
      ),
    ).toBe(true);

    // Severe (DWD Weather, closure red)
    const severeBadge = alertCards[1]?.querySelector<HTMLElement>('[data-severity-badge="severe"]');
    expect(severeBadge?.textContent?.trim()).toBe("Severe");
    expect(severeBadge?.className).toContain("bg-status-closure-bg");
    expect(severeBadge?.className).toContain("text-status-closure-text");
    expect(alertCards[1]?.textContent).toContain("DWD Weather");
    expect(alertCards[1]?.textContent).toContain("Hesse");

    // Moderate (NINA Flood Portal, warning orange, graceful fallback on invalid expiry)
    const moderateBadge = alertCards[2]?.querySelector<HTMLElement>(
      '[data-severity-badge="moderate"]',
    );
    expect(moderateBadge?.textContent?.trim()).toBe("Moderate");
    expect(moderateBadge?.className).toContain("bg-status-warning-bg");
    expect(moderateBadge?.className).toContain("text-status-warning-text");
    expect(alertCards[2]?.textContent).toContain("NINA Flood Portal");
    expect(alertCards[2]?.textContent).toContain("North Rhine-Westphalia");
    expect(alertCards[2]?.textContent).toContain("invalid-date-fallback");

    // Minor (NINA Police, monochrome soft)
    const minorBadge = alertCards[3]?.querySelector<HTMLElement>('[data-severity-badge="minor"]');
    expect(minorBadge?.textContent?.trim()).toBe("Minor");
    expect(minorBadge?.className).toContain("bg-surface-soft");
    expect(minorBadge?.className).toContain("text-ink");
    expect(alertCards[3]?.textContent).toContain("NINA Police");

    // Switch to DE -> localized alert sources, severities, states, and labels update live
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deAlertCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="alert"]'),
    );
    expect(deAlertCards[0]?.textContent).toContain("NINA Bevölkerungsschutz");
    expect(deAlertCards[0]?.textContent).toContain("Extrem");
    expect(deAlertCards[0]?.textContent).toContain("Bayern");
    expect(deAlertCards[0]?.textContent).toContain("Gültig ab");
    expect(deAlertCards[1]?.textContent).toContain("DWD Wetterdienst");
    expect(deAlertCards[2]?.textContent).toContain("NINA Hochwasserportal");
    expect(deAlertCards[3]?.textContent).toContain("NINA Polizei");
  });

  it("renders Holiday & Reisewelle Advisories cards with localized Bundesland, advisory kind, holiday name, tabular date range, and semantic congestion risk badges", () => {
    const plan = createSampleTripResponse({
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [
          createHolidayAdvisory({
            state: "BY",
            kind: "school_vacation",
            name: "Herbstferien",
            startDate: "2026-11-02",
            endDate: "2026-11-06",
            congestionRisk: "high",
          }),
          createHolidayAdvisory({
            state: "HE",
            kind: "bridge_day_window",
            name: "Tag der Deutschen Einheit",
            startDate: "2026-10-02",
            endDate: "2026-10-05",
            congestionRisk: "moderate",
          }),
          createHolidayAdvisory({
            state: "HH",
            kind: "public_holiday",
            name: "Reformationstag",
            startDate: "2026-10-31",
            endDate: "2026-10-31",
            congestionRisk: "low",
          }),
        ],
        summary: { overallRisk: "high", reasons: ["holiday_school_transition"] },
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan }} />);

    // Holidays tab auto-selected when road events & alerts are empty
    const holidayCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="holiday"]'),
    );
    expect(holidayCards).toHaveLength(3);

    // Card 1: school vacation, high risk (closure red)
    expect(holidayCards[0]?.textContent).toContain("Bavaria");
    expect(holidayCards[0]?.textContent).toContain("School holidays");
    expect(holidayCards[0]?.textContent).toContain("Herbstferien");
    const highRiskBadge = holidayCards[0]?.querySelector<HTMLElement>(
      '[data-congestion-risk="high"]',
    );
    expect(highRiskBadge?.textContent).toContain("Expect Delays");
    expect(highRiskBadge?.className).toContain("bg-status-closure-bg");
    expect(highRiskBadge?.className).toContain("text-status-closure-text");
    expect(holidayCards[0]?.querySelector(".tabular-nums")?.textContent).toContain("–");

    // Card 2: bridge day window, moderate risk (roadwork amber)
    expect(holidayCards[1]?.textContent).toContain("Hesse");
    expect(holidayCards[1]?.textContent).toContain("Long weekend (Brückentag)");
    expect(holidayCards[1]?.textContent).toContain("Tag der Deutschen Einheit");
    const modRiskBadge = holidayCards[1]?.querySelector<HTMLElement>(
      '[data-congestion-risk="moderate"]',
    );
    expect(modRiskBadge?.textContent).toContain("Caution");
    expect(modRiskBadge?.className).toContain("bg-status-roadwork-bg");
    expect(modRiskBadge?.className).toContain("text-status-roadwork-text");

    // Card 3: single-day public holiday, low risk (go green)
    expect(holidayCards[2]?.textContent).toContain("Hamburg");
    expect(holidayCards[2]?.textContent).toContain("Public holiday");
    expect(holidayCards[2]?.textContent).toContain("Reformationstag");
    const lowRiskBadge = holidayCards[2]?.querySelector<HTMLElement>(
      '[data-congestion-risk="low"]',
    );
    expect(lowRiskBadge?.textContent).toContain("Go");
    expect(lowRiskBadge?.className).toContain("bg-status-go-bg");
    expect(lowRiskBadge?.className).toContain("text-status-go-text");
    expect(holidayCards[2]?.querySelector(".tabular-nums")?.textContent).not.toContain("–");

    // Switch to DE -> localized state names, kinds, risk levels, and German date formatting
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deHolidayCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="holiday"]'),
    );
    expect(deHolidayCards[0]?.textContent).toContain("Bayern");
    expect(deHolidayCards[0]?.textContent).toContain("Schulferien");
    expect(deHolidayCards[0]?.textContent).toContain("Verzögerungen erwarten");
    expect(deHolidayCards[0]?.querySelector(".tabular-nums")?.textContent).toContain("02.11.2026");
    expect(deHolidayCards[1]?.textContent).toContain("Brückentag / langes Wochenende");
    expect(deHolidayCards[2]?.textContent).toContain("Gesetzlicher Feiertag");
  });
});

describe("Route Events Timeline — Weather, Webcams Modal Launch, and Empty States (#81)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
    document.body.style.overflow = "";
  });

  it("renders ETA-Aligned Weather segment cards with tabular metrics, null-safe fallbacks, unrecognized condition fallback, semantic hazard pills, and weather_segment map-focus sync", () => {
    const probe = createMapProbe();
    const plan = createSampleTripResponse({
      intelligence: {
        alerts: [],
        holidayAdvisories: [],
        weatherAlongRoute: [
          createWeatherSegment({
            waypointIndex: 0,
            point: { lat: 49.8, lon: 9.9 },
            etaIso: "2026-11-15T15:30:00Z", // 16:30 Europe/Berlin
            temperatureC: 0.5,
            precipitationMm: 5.2,
            windSpeedKmh: 68,
            visibilityM: 420,
            condition: "sleet",
            hazards: ["ice_risk", "heavy_rain", "strong_wind", "low_visibility"],
          }),
          createWeatherSegment({
            waypointIndex: 1,
            point: { lat: 50.2, lon: 8.7 },
            etaIso: "2026-11-15T17:15:00Z", // 18:15 Europe/Berlin
            temperatureC: null,
            precipitationMm: null,
            windSpeedKmh: null,
            visibilityM: 12400,
            condition: "unusual_squall",
            hazards: [],
          }),
        ],
        summary: { overallRisk: "high", reasons: ["weather_ice_risk"] },
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    // Weather tab auto-selected when road events, alerts, and holidays are empty
    const weatherCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="weather_segment"]'),
    );
    expect(weatherCards).toHaveLength(2);

    // Segment 1: localized condition, tabular ETA and measurements, ice_risk red vs other hazards orange
    const seg1 = weatherCards[0]!;
    expect(seg1.textContent).toContain("ETA");
    expect(seg1.textContent).toContain("16:30");
    expect(seg1.textContent).toContain("Sleet");
    expect(seg1.textContent).toContain("0.5 °C");
    expect(seg1.textContent).toContain("5.2 mm");
    expect(seg1.textContent).toContain("68 km/h");
    expect(seg1.textContent).toContain("420 m");
    expect(
      Array.from(seg1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("16:30"),
      ),
    ).toBe(true);

    const icePill = seg1.querySelector<HTMLElement>('[data-hazard-pill="ice_risk"]');
    expect(icePill?.textContent?.trim()).toBe("Ice / snow risk");
    expect(icePill?.className).toContain("bg-status-closure-bg");
    expect(icePill?.className).toContain("text-status-closure-text");

    for (const [hazardKey, expectedLabel] of [
      ["heavy_rain", "Heavy rain"],
      ["strong_wind", "Strong wind"],
      ["low_visibility", "Low visibility"],
    ] as const) {
      const pill = seg1.querySelector<HTMLElement>(`[data-hazard-pill="${hazardKey}"]`);
      expect(pill?.textContent?.trim()).toBe(expectedLabel);
      expect(pill?.className).toContain("bg-status-warning-bg");
      expect(pill?.className).toContain("text-status-warning-text");
    }

    // Segment 2: unrecognized condition safely falls back, null metrics render "--", km visibility formats cleanly
    const seg2 = weatherCards[1]!;
    expect(seg2.textContent).toContain("18:15");
    expect(seg2.textContent).toContain("unusual_squall");
    expect(seg2.textContent).toContain("12.4 km");
    expect(seg2.textContent).toContain("--");
    expect(seg2.querySelectorAll("[data-hazard-pill]")).toHaveLength(0);

    // Click-to-focus map synchronization emits kind: "weather_segment"
    const focusBtn = seg1.querySelector<HTMLButtonElement>(
      'button[aria-label="Show weather at 16:30 on map"]',
    );
    expect(focusBtn).not.toBeNull();
    expect(focusBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(focusBtn?.className).toContain("min-h-[44px]");

    act(() => {
      focusBtn?.click();
    });
    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "weather_segment",
      id: "0",
      point: { lat: 49.8, lon: 9.9 },
    });
    expect(focusBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(seg1.getAttribute("data-focused")).toBe("true");

    // Live EN -> DE updates decimal separators, condition, hazard labels, and ETA label while preserving Weather tab
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(seg1.textContent).toContain("Ankunft");
    expect(seg1.textContent).toContain("Schneeregen");
    expect(seg1.textContent).toContain("0,5 °C");
    expect(seg1.textContent).toContain("5,2 mm");
    expect(seg1.textContent).toContain("Glätte-/Eisgefahr");
    expect(seg2.textContent).toContain("12,4 km");
  });

  it("renders Live Webcams cards with webcam-blue road tag, map-focus sync, and >=44px preview button that opens the shell-level Webcam Preview Modal and restores focus on close", () => {
    const probe = createMapProbe();
    const webcam1 = createWebcamItem({
      id: "cam-a3-1",
      roadId: "A3",
      title: "A3 Aschaffenburg West",
      subtitle: "Richtung Würzburg",
      distanceToRouteKm: 0.3,
      point: { lat: 49.973, lon: 9.104 },
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
    });
    const webcam2 = createWebcamItem({
      id: "cam-a9-2",
      roadId: "A9",
      title: "A9 Allershausen",
      subtitle: undefined,
      distanceToRouteKm: undefined,
      point: { lat: 48.43, lon: 11.59 },
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a9-2.jpg",
    });

    const plan = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3", "A9"],
        closures: [],
        warnings: [],
        roadworks: [],
        webcams: [webcam1, webcam2],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    // Webcams tab auto-selected when only webcams are present
    const webcamCards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-timeline-card="webcam"]'),
    );
    expect(webcamCards).toHaveLength(2);

    const camCard1 = webcamCards[0]!;
    const roadTag = camCard1.querySelector<HTMLElement>('[data-webcam-road-tag="A3"]');
    expect(roadTag?.textContent?.trim()).toBe("A3");
    expect(roadTag?.className).toContain("bg-status-webcam-bg");
    expect(roadTag?.className).toContain("text-status-webcam-text");
    expect(camCard1.textContent).toContain("A3 Aschaffenburg West");
    expect(camCard1.textContent).toContain("Richtung Würzburg");
    expect(camCard1.textContent).toContain("0.3 km from route");

    // Card 2 omits optional subtitle & distance
    const camCard2 = webcamCards[1]!;
    expect(camCard2.textContent).toContain("A9 Allershausen");
    expect(camCard2.textContent).not.toContain("from route");

    // Map-focus sync emits kind: "webcam"
    const focusBtn = camCard1.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: A3 Aschaffenburg West"]',
    );
    expect(focusBtn).not.toBeNull();
    expect(focusBtn?.className).toContain("min-h-[44px]");

    act(() => {
      focusBtn?.click();
    });
    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "webcam",
      id: "cam-a3-1",
      point: { lat: 49.973, lon: 9.104 },
    });
    expect(focusBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(camCard1.getAttribute("data-focused")).toBe("true");

    // Preview trigger button (>= 44px, 999px pill, accessible name referencing camera title)
    const previewBtn = camCard1.querySelector<HTMLButtonElement>(
      'button[aria-label="Preview webcam: A3 Aschaffenburg West"]',
    );
    expect(previewBtn).not.toBeNull();
    expect(previewBtn?.className).toContain("min-h-[44px]");
    expect(previewBtn?.className).toContain("rounded-pill");
    expect(focusBtn?.contains(previewBtn!)).toBe(false);
    expect(previewBtn?.contains(focusBtn!)).toBe(false);

    // Launch shell-level Webcam Preview Modal from the Webcams tab
    act(() => {
      previewBtn?.focus();
      previewBtn?.click();
    });

    const dialog = harness.container.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("A3 Aschaffenburg West");
    expect(dialog?.querySelector("img")?.getAttribute("src")).toBe(
      "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
    );

    // Dismissing via Escape restores keyboard focus directly back to the triggering timeline button
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(previewBtn);
  });

  it("renders tailored localized empty states for all 7 timeline categories in both EN and DE", () => {
    const emptyPlan = createSampleTripResponse();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyPlan }} />);

    const expectedEnEmpty = [
      "No active closures on this route.",
      "No active traffic warnings on this route.",
      "No active roadworks reported on this route.",
      "No active official alerts for your route.",
      "No public or school holiday advisories affect crossed states.",
      "No weather forecast segments available.",
      "No live webcams found on this route.",
    ];

    const enTabs = getTimelineTabs(harness.container);
    expect(enTabs).toHaveLength(7);

    for (let i = 0; i < enTabs.length; i += 1) {
      act(() => {
        enTabs[i]?.click();
      });
      const panelId = enTabs[i]?.getAttribute("aria-controls");
      const panel = harness.container.querySelector<HTMLElement>(`#${CSS.escape(panelId!)}`);
      expect(panel?.hidden).toBe(false);
      expect(panel?.textContent).toContain(expectedEnEmpty[i]);
    }

    // Switch to DE -> currently selected tab (Webcams, index 6) stays active and all 7 DE empty states render
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const expectedDeEmpty = [
      "Keine aktiven Sperrungen auf dieser Route.",
      "Keine aktiven Verkehrswarnungen auf dieser Route.",
      "Keine aktiven Baustellen auf dieser Route gemeldet.",
      "Keine aktiven amtlichen Warnungen für deine Route.",
      "Keine Feiertage oder Schulferien in den durchfahrenen Bundesländern.",
      "Keine Wetterabschnitte verfügbar.",
      "Keine Live-Webcams auf dieser Route gefunden.",
    ];

    const deTabs = getTimelineTabs(harness.container, "Meldungen & Bedingungen auf der Route");
    expect(deTabs[6]?.getAttribute("aria-selected")).toBe("true");

    for (let i = 0; i < deTabs.length; i += 1) {
      act(() => {
        deTabs[i]?.click();
      });
      const panelId = deTabs[i]?.getAttribute("aria-controls");
      const panel = harness.container.querySelector<HTMLElement>(`#${CSS.escape(panelId!)}`);
      expect(panel?.hidden).toBe(false);
      expect(panel?.textContent).toContain(expectedDeEmpty[i]);
    }
  });
});
