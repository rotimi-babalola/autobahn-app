// @vitest-environment happy-dom
import { act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppShell, type AppShellController } from "@/components/AppShell";
import { INITIAL_VISIBLE_TIMELINE_ITEMS } from "@/components/RouteEventsTimeline";
import { I18nProvider } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createMapFocusProbe,
  createSampleTripResponse,
} from "./test-helpers";
import {
  createHolidayAdvisory,
  createOfficialAlert,
  createRoadEvent,
  createWeatherSegment,
  getTimelineTablist,
  getTimelineTabs,
} from "./timeline-test-fixtures";

describe("Route Events Timeline — Tabs, Defaults, Keyboard Navigation, and Empty States (#81)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("mounts all 6 category tabs with monochrome pill styling, tabular counts, and deterministic aria-controls/aria-labelledby links", () => {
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
    expect(tabs).toHaveLength(6);

    const expectedTabs = [
      { label: "Closures", count: "1" },
      { label: "Warnings", count: "2" },
      { label: "Roadworks", count: "3" },
      { label: "Alerts", count: "2" },
      { label: "Holidays", count: "1" },
      { label: "Weather", count: "4" },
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

  it("selects the first non-empty category in priority order (closures -> alerts -> warnings -> roadworks -> holidays -> weather, defaulting to closures when empty)", () => {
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
        name: "weather when only weather exists",
        plan: createSampleTripResponse({
          autobahn: {
            roadsQueried: ["A3"],
            closures: [],
            warnings: [],
            roadworks: [],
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
    expect(tabs).toHaveLength(6);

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

    // ArrowLeft from index 0 wraps around to index 5 (Weather)
    act(() => {
      tabs[0]?.focus();
      tabs[0]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[5]?.tabIndex).toBe(0);
    expect(tabs[0]?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(tabs[5]);

    // ArrowRight from index 5 wraps around to index 0 (Closures)
    act(() => {
      tabs[5]?.dispatchEvent(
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

    // End jumps to Weather (index 5)
    act(() => {
      tabs[1]?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
      );
    });
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[5]);

    // Home jumps to Closures (index 0)
    act(() => {
      tabs[5]?.dispatchEvent(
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

    const probe = createMapFocusProbe("timeline-map-probe");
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
    expect(deTabs).toHaveLength(6);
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

  it("renders tailored localized empty states for all 6 timeline categories in both EN and DE", () => {
    const emptyPlan = createSampleTripResponse();
    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyPlan }} />);

    const expectedEnEmpty = [
      "No active closures on this route.",
      "No active traffic warnings on this route.",
      "No active roadworks reported on this route.",
      "No active official alerts for your route.",
      "No public or school holiday advisories affect crossed states.",
      "No weather forecast segments available.",
    ];

    const enTabs = getTimelineTabs(harness.container);
    expect(enTabs).toHaveLength(6);

    for (let i = 0; i < enTabs.length; i += 1) {
      act(() => {
        enTabs[i]?.click();
      });
      const panelId = enTabs[i]?.getAttribute("aria-controls");
      const panel = harness.container.querySelector<HTMLElement>(`#${CSS.escape(panelId!)}`);
      expect(panel?.hidden).toBe(false);
      expect(panel?.textContent).toContain(expectedEnEmpty[i]);
    }

    // Switch to DE -> currently selected tab (Weather, index 5) stays active and all 6 DE empty states render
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
    ];

    const deTabs = getTimelineTabs(harness.container, "Meldungen & Bedingungen auf der Route");
    expect(deTabs[5]?.getAttribute("aria-selected")).toBe("true");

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

  it("emits the initial page of items for all six categories in raw SSR HTML while keeping hidden on inactive tabpanels and isolating active-tab filter/pagination state", () => {
    const plan = createSampleTripResponse({
      autobahn: {
        roadsQueried: ["A3", "A7"],
        closures: [
          createRoadEvent("closure", {
            id: "ssr-cl-1",
            roadId: "A3",
            title: "A3 Full Closure Aschaffenburg",
          }),
          createRoadEvent("closure", {
            id: "ssr-cl-2",
            roadId: "A7",
            title: "A7 Ramp Closure Fulda",
          }),
        ],
        warnings: [
          createRoadEvent("warning", {
            id: "ssr-wa-1",
            roadId: "A3",
            title: "A3 Slow traffic Würzburg",
          }),
          createRoadEvent("warning", {
            id: "ssr-wa-2",
            roadId: "A7",
            title: "A7 Debris near Kassel",
          }),
        ],
        roadworks: Array.from({ length: 12 }, (_, index) =>
          createRoadEvent("roadwork", {
            id: `ssr-rw-${index + 1}`,
            roadId: index < 6 ? "A3" : "A7",
            title: `Bridge maintenance #${index + 1}`,
          }),
        ),
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      intelligence: {
        alerts: [
          createOfficialAlert({
            id: "ssr-al-1",
            headline: "DWD Storm Warning Franconia",
          }),
        ],
        holidayAdvisories: [
          createHolidayAdvisory({
            state: "BY",
            name: "Sommerferien Bayern",
          }),
        ],
        weatherAlongRoute: [
          createWeatherSegment({
            waypointIndex: 0,
            etaIso: "2026-11-15T15:30:00Z",
            condition: "sleet",
          }),
        ],
        summary: { overallRisk: "high", reasons: ["closures_active"] },
        degradedSources: [],
      },
    });

    const ssrHtml = renderToString(
      <I18nProvider initialLocale="en">
        <AppShell initialRequestState={{ status: "ready", plan }} />
      </I18nProvider>,
    );

    // Parse raw non-JS SSR HTML directly (without client hydration)
    harness.container.innerHTML = ssrHtml;

    const ssrTabs = getTimelineTabs(harness.container);
    expect(ssrTabs).toHaveLength(6);

    const panels = ssrTabs.map((tab) => {
      const panelId = tab.getAttribute("aria-controls")!;
      return harness.container.querySelector<HTMLElement>(`#${CSS.escape(panelId)}`)!;
    });

    // Closures is active (visible); all other 5 panels remain hidden with SSR content mounted
    expect(panels[0]?.hidden).toBe(false);
    expect(panels[0]?.textContent).toContain("A3 Full Closure Aschaffenburg");

    expect(panels[1]?.hidden).toBe(true);
    expect(panels[1]?.textContent).toContain("A3 Slow traffic Würzburg");

    expect(panels[2]?.hidden).toBe(true);
    expect(panels[2]?.querySelectorAll('[data-timeline-card="roadwork"]')).toHaveLength(
      INITIAL_VISIBLE_TIMELINE_ITEMS,
    );
    expect(panels[2]?.textContent).toContain("Bridge maintenance #1");
    expect(panels[2]?.textContent).not.toContain("Bridge maintenance #12");

    expect(panels[3]?.hidden).toBe(true);
    expect(panels[3]?.textContent).toContain("DWD Storm Warning Franconia");

    expect(panels[4]?.hidden).toBe(true);
    expect(panels[4]?.textContent).toContain("Sommerferien Bayern");

    expect(panels[5]?.hidden).toBe(true);
    expect(panels[5]?.textContent).toContain("Sleet");

    // Interactive check: filtering Closures by A3 must NOT filter inactive Warnings or Roadworks panels
    harness.container.innerHTML = "";
    harness.render(<AppShell initialRequestState={{ status: "ready", plan }} />);

    const liveTabs = getTimelineTabs(harness.container);
    const closuresPanel = harness.container.querySelector<HTMLElement>(
      `#${CSS.escape(liveTabs[0]!.getAttribute("aria-controls")!)}`,
    )!;
    const warningsPanel = harness.container.querySelector<HTMLElement>(
      `#${CSS.escape(liveTabs[1]!.getAttribute("aria-controls")!)}`,
    )!;
    const roadworksPanel = harness.container.querySelector<HTMLElement>(
      `#${CSS.escape(liveTabs[2]!.getAttribute("aria-controls")!)}`,
    )!;

    act(() => {
      closuresPanel.querySelector<HTMLButtonElement>('[data-road-filter-option="A3"]')?.click();
    });
    expect(closuresPanel.querySelectorAll('[data-timeline-card="closure"]')).toHaveLength(1);
    expect(warningsPanel.querySelectorAll('[data-timeline-card="warning"]')).toHaveLength(2);
    expect(roadworksPanel.querySelectorAll('[data-timeline-card="roadwork"]')).toHaveLength(
      INITIAL_VISIBLE_TIMELINE_ITEMS,
    );

    // Expanding pagination on Roadworks does not expand inactive panels
    act(() => {
      liveTabs[2]?.click();
    });
    act(() => {
      roadworksPanel.querySelector<HTMLButtonElement>('[data-timeline-show-more="true"]')?.click();
    });
    expect(roadworksPanel.querySelectorAll('[data-timeline-card="roadwork"]')).toHaveLength(12);
    expect(closuresPanel.querySelectorAll('[data-timeline-card="closure"]')).toHaveLength(2);
  });
});
