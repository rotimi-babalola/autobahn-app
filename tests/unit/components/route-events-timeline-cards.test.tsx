// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppShell } from "@/components/AppShell";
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
  createWebcamItem,
  getTimelineTabs,
} from "./timeline-test-fixtures";

describe("Route Events Timeline — Road Events, Alerts, Holidays, Weather, and Webcams Cards (#81)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
    document.body.style.overflow = "";
  });

  it("renders Closures, Warnings, and Roadworks cards with semantic badges, blocked indicator, bounding-box extent overflow guards, non-ISO German date fallback, tabular distance, description lines, and bidirectional map-focus sync", () => {
    const probe = createMapFocusProbe("timeline-map-probe");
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
            extent: "9.1400,49.9680,9.1650,49.9800",
            startTimestamp: "2026-04-15T20:00:00.000+0200",
            distanceToRouteKm: 0.4,
            description: ["Detour via U14", "   ", "Reopens 05:00"],
            point: { lat: 49.972, lon: 9.152 },
          }),
          createRoadEvent("closure", {
            id: "cl-german-date",
            roadId: "A7",
            title: "A7 Ramp Restriction",
            subtitle: undefined,
            isBlocked: false,
            extent: undefined,
            startTimestamp: "10.04.2026 07:00",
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
    expect(cl1.textContent).toContain("9.1400,49.9680,9.1650,49.9800");
    expect(cl1.textContent).toContain("Start");
    expect(cl1.textContent).toContain("20:00");
    expect(cl1.textContent).toContain("0.4 km from route");
    expect(cl1.textContent).toContain("Detour via U14");
    expect(cl1.textContent).toContain("Reopens 05:00");
    expect(cl1.querySelectorAll("ul li")).toHaveLength(2);

    // Unbroken Autobahn bounding-box extent span carries flex-child overflow protection
    const extentSpan = Array.from(cl1.querySelectorAll<HTMLElement>("span")).find((el) =>
      el.textContent?.includes("9.1400,49.9680,9.1650,49.9800"),
    );
    expect(extentSpan?.className).toContain("min-w-0");
    expect(extentSpan?.className).toContain("max-w-full");
    expect(extentSpan?.className).toContain("[overflow-wrap:anywhere]");
    expect(
      Array.from(cl1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("0.4 km from route"),
      ),
    ).toBe(true);

    // Card 2: German DD.MM.YYYY HH:mm falls back verbatim (never flipped to Oct 4), isBlocked=false omits blocked badge, undefined distance omitted
    const cl2 = closureCards[1]!;
    expect(cl2.querySelector('[data-blocked-badge="true"]')).toBeNull();
    expect(cl2.textContent).toContain("10.04.2026 07:00");
    expect(cl2.textContent).not.toContain("Oct");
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

    // Moderate (NINA Flood Portal, warning orange, graceful fallback on invalid expiry with overflow guard)
    const moderateBadge = alertCards[2]?.querySelector<HTMLElement>(
      '[data-severity-badge="moderate"]',
    );
    expect(moderateBadge?.textContent?.trim()).toBe("Moderate");
    expect(moderateBadge?.className).toContain("bg-status-warning-bg");
    expect(moderateBadge?.className).toContain("text-status-warning-text");
    expect(alertCards[2]?.textContent).toContain("NINA Flood Portal");
    expect(alertCards[2]?.textContent).toContain("North Rhine-Westphalia");
    expect(alertCards[2]?.textContent).toContain("invalid-date-fallback");
    const fallbackExpirySpan = Array.from(
      alertCards[2]?.querySelectorAll<HTMLElement>("span") ?? [],
    ).find((el) => el.textContent?.includes("invalid-date-fallback"));
    expect(fallbackExpirySpan?.className).toContain("min-w-0");
    expect(fallbackExpirySpan?.className).toContain("max-w-full");
    expect(fallbackExpirySpan?.className).toContain("[overflow-wrap:anywhere]");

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

  it("renders ETA-Aligned Weather segment cards with tabular metrics, null-safe fallbacks including visibilityM=null, unrecognized condition overflow guard, semantic hazard pills, and weather_segment map-focus sync", () => {
    const probe = createMapFocusProbe("timeline-map-probe");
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
            condition: "unusual_squall_phenomenon_without_spaces",
            hazards: [],
          }),
          createWeatherSegment({
            waypointIndex: 2,
            point: { lat: 50.6, lon: 8.5 },
            etaIso: "2026-11-15T18:45:00Z", // 19:45 Europe/Berlin
            temperatureC: null,
            precipitationMm: null,
            windSpeedKmh: null,
            visibilityM: null,
            condition: "   ",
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
    expect(weatherCards).toHaveLength(3);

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

    // Segment 2: unrecognized condition safely falls back with flex overflow guards, km visibility formats cleanly
    const seg2 = weatherCards[1]!;
    expect(seg2.textContent).toContain("18:15");
    expect(seg2.textContent).toContain("unusual_squall_phenomenon_without_spaces");
    expect(seg2.textContent).toContain("12.4 km");
    expect(seg2.querySelectorAll("[data-hazard-pill]")).toHaveLength(0);
    const conditionSpan = Array.from(seg2.querySelectorAll<HTMLElement>("span")).find((el) =>
      el.textContent?.includes("unusual_squall_phenomenon_without_spaces"),
    );
    expect(conditionSpan?.className).toContain("min-w-0");
    expect(conditionSpan?.className).toContain("max-w-full");
    expect(conditionSpan?.className).toContain("[overflow-wrap:anywhere]");

    // Segment 3: all 4 null metrics (including visibilityM: null) and blank condition degrade to "--"
    const seg3 = weatherCards[2]!;
    const seg3Values = Array.from(seg3.querySelectorAll<HTMLElement>("dd")).map((el) =>
      el.textContent?.trim(),
    );
    expect(seg3Values).toEqual(["--", "--", "--", "--"]);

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

  it("renders Live Webcams cards with webcam-blue road tag, whitespace-title fallback, map-focus sync, and >=44px preview button that opens the shell-level Webcam Preview Modal and restores focus on close", () => {
    const probe = createMapFocusProbe("timeline-map-probe");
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
      title: "   ",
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

    // Card 2: whitespace-only title falls back to localized dialogLabel, optional subtitle & distance omitted
    const camCard2 = webcamCards[1]!;
    expect(camCard2.querySelector("h3")?.textContent?.trim()).toBe("Live Autobahn webcam preview");
    expect(
      camCard2.querySelector<HTMLButtonElement>(
        'button[aria-label="Preview webcam: Live Autobahn webcam preview"]',
      ),
    ).not.toBeNull();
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
});
