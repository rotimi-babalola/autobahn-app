// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { LOCALE_STORAGE_KEY } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import type { TripPlanResponse } from "@/types/trip-plan";
import { getRequestUrl, jsonResponse } from "../helpers/http";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  getButtonByText,
  getInputByLabel,
  setNativeInputValue,
} from "./test-helpers";

function getTabPanelForTab(container: HTMLElement, tabIndex: number): HTMLElement {
  const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panelId = tabs[tabIndex]?.getAttribute("aria-controls");
  if (!panelId) {
    throw new Error(`Missing aria-controls on tab index ${tabIndex}`);
  }
  const panel = container.querySelector<HTMLElement>(`#${CSS.escape(panelId)}`);
  if (!panel) {
    throw new Error(`Missing tabpanel #${panelId}`);
  }
  return panel;
}

function getSelectByLabel(container: HTMLElement, labelText: string): HTMLSelectElement | null {
  const labels = Array.from(container.querySelectorAll<HTMLLabelElement>("label"));
  const matchingLabel = labels.find((label) => label.textContent?.trim() === labelText);
  if (!matchingLabel?.htmlFor) {
    return null;
  }
  return container.querySelector<HTMLSelectElement>(`#${CSS.escape(matchingLabel.htmlFor)}`);
}

function setNativeSelectValue(select: HTMLSelectElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  descriptor?.set?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function createSampleCorridorResponse(
  roadId: string,
  vehicleType: TripPlanResponse["stops"]["vehicleType"] = "ev",
): TripPlanResponse {
  return createSampleTripResponse({
    route: {
      mode: "corridor",
      departureIso: "2026-11-15T14:30:00+01:00",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: [roadId],
      waypoints: [],
      statesCrossed: [],
    },
    autobahn: {
      roadsQueried: [roadId],
      roadworks: [
        {
          id: "rw-1",
          roadId,
          kind: "roadwork",
          title: "Bridge work",
          subtitle: "Lane narrowed",
          description: [],
          point: { lat: 49.78, lon: 9.95 },
          isBlocked: false,
        },
      ],
      closures: [
        {
          id: "cl-1",
          roadId,
          kind: "closure",
          title: "Overnight closure",
          subtitle: "22:00–05:00",
          description: [],
          point: { lat: 50.1, lon: 8.7 },
          isBlocked: true,
        },
      ],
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
        overallRisk: "high",
        reasons: ["closures_active", "roadworks_active"],
      },
      degradedSources: [],
    },
    stops: {
      vehicleType,
      fuelStops: [],
      evStops: [],
      isDemoPrices: false,
      degradedSources: [],
    },
  });
}

describe("CorridorPicker & shell Autobahn catalog cache (#71)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("lazily fetches GET /api/roads when Corridor Explorer activates, populates the selector and major quick-pick pills, and caches across mode, language, and mobile view switches", async () => {
    const roadsList = ["A1", "A3", "A7", "A9", "A100", "A995"];
    let roadsFetchCount = 0;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        roadsFetchCount += 1;
        return jsonResponse(roadsList);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);

    // Default mode is Trip Planner -> GET /api/roads must NOT be fetched yet
    expect(roadsFetchCount).toBe(0);

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const corridorPanel = getTabPanelForTab(harness.container, 1);

    // Switch to Corridor Explorer -> fetches GET /api/roads once
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    expect(roadsFetchCount).toBe(1);

    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn");
    expect(roadSelect).not.toBeNull();
    const optionValues = Array.from(roadSelect!.options)
      .map((opt) => opt.value)
      .filter((v) => v.length > 0);
    expect(optionValues).toEqual(roadsList);

    // Monochrome quick-pick pills shown only for major Autobahnen present in the catalog,
    // grouped accessibly under their visible heading
    const quickPickGroup = corridorPanel.querySelector<HTMLElement>(
      '[role="group"][aria-labelledby]',
    );
    expect(quickPickGroup).not.toBeNull();
    const headingId = quickPickGroup!.getAttribute("aria-labelledby")!;
    expect(corridorPanel.querySelector(`#${CSS.escape(headingId)}`)?.textContent).toBe(
      "Major Autobahnen",
    );

    const a3Pill = getButtonByText(corridorPanel, "A3");
    const a1Pill = getButtonByText(corridorPanel, "A1");
    expect(a3Pill).not.toBeNull();
    expect(a1Pill).not.toBeNull();
    expect(getButtonByText(corridorPanel, "A2")).toBeNull();
    expect(getButtonByText(corridorPanel, "A995")).toBeNull();

    // Selecting a quick-pick pill updates the selector and aria-pressed state
    act(() => {
      a3Pill!.click();
    });
    expect(roadSelect!.value).toBe("A3");
    expect(a3Pill!.getAttribute("aria-pressed")).toBe("true");
    expect(a1Pill!.getAttribute("aria-pressed")).toBe("false");

    // Toggling back and forth across modes, language, and mobile view must NOT refetch /api/roads
    await act(async () => {
      tabs[0]?.click();
      await Promise.resolve();
    });
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    act(() => {
      getButtonByText(harness.container, "Karte")!.click();
      getButtonByText(harness.container, "Liste")!.click();
    });

    expect(roadsFetchCount).toBe(1);
    expect(roadSelect!.value).toBe("A3");
    expect(a3Pill!.getAttribute("aria-pressed")).toBe("true");

    // Also works via native <select> change
    act(() => {
      setNativeSelectValue(roadSelect!, "A100");
    });
    expect(roadSelect!.value).toBe("A100");
    expect(a3Pill!.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders localized loading, empty, and error states for GET /api/roads and recovers on Retry", async () => {
    const firstLoad = createDeferred<Response>();
    let callIndex = 0;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        callIndex += 1;
        if (callIndex === 1) {
          return firstLoad.promise;
        }
        if (callIndex === 2) {
          return Promise.resolve(jsonResponse(["A1", "A3", "A7"]));
        }
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const corridorPanel = getTabPanelForTab(harness.container, 1);

    // 1. Loading state in EN and DE
    act(() => {
      tabs[1]?.click();
    });
    expect(corridorPanel.querySelector('[role="status"]')?.textContent).toContain(
      "Loading Autobahn list…",
    );
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    expect(roadSelect.disabled).toBe(true);
    const selectChevron = roadSelect.parentElement?.querySelector("svg");
    expect(selectChevron?.getAttribute("class")).toContain("text-ink-body");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(corridorPanel.querySelector('[role="status"]')?.textContent).toContain(
      "Autobahnen werden geladen…",
    );

    // 2. Fetch failure -> localized error alert + Retry button
    await act(async () => {
      firstLoad.resolve(
        jsonResponse(
          { error: { code: "UPSTREAM_UNAVAILABLE", message: "Autobahn down" } },
          { status: 503 },
        ),
      );
      await Promise.resolve();
    });

    const deErrorAlert = corridorPanel.querySelector('[role="alert"]');
    expect(deErrorAlert?.textContent).toContain(
      "Autobahnliste konnte nicht geladen werden. Bitte erneut versuchen.",
    );
    const deRetryBtn = getButtonByText(corridorPanel, "Erneut versuchen");
    expect(deRetryBtn).not.toBeNull();

    // Switch back to EN -> error + Retry button translate immediately
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(corridorPanel.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to load Autobahn list. Please try again.",
    );
    const enRetryBtn = getButtonByText(corridorPanel, "Retry");
    expect(enRetryBtn).not.toBeNull();

    // 3. Click Retry -> recovers and populates selector
    await act(async () => {
      enRetryBtn!.click();
      await Promise.resolve();
    });
    expect(callIndex).toBe(2);
    expect(corridorPanel.querySelector('[role="alert"]')).toBeNull();
    expect(roadSelect.disabled).toBe(false);
    expect(selectChevron?.getAttribute("class")).toContain("text-ink");
    expect(selectChevron?.getAttribute("class")).not.toContain("text-ink-body");
    expect(
      Array.from(roadSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(["A1", "A3", "A7"]);

    // 4. Empty catalog state in a fresh mount
    harness.unmount();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([])));
    harness.render(<AppShell initialMode="corridor" />);
    await act(async () => {
      await Promise.resolve();
    });
    const freshCorridorPanel = getTabPanelForTab(harness.container, 1);
    expect(freshCorridorPanel.querySelector('[role="status"]')?.textContent).toContain(
      "No Autobahnen available right now.",
    );
    expect(getSelectByLabel(freshCorridorPanel, "Autobahn")?.disabled).toBe(true);
  });

  it("validates missing Autobahn and invalid departure inline with role='alert' and aria links, and blocks network calls", async () => {
    const corridorRequests: string[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7", "A9"]);
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        corridorRequests.push(url.toString());
        return jsonResponse(createSampleCorridorResponse("A3"));
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell initialMode="corridor" />);
    await act(async () => {
      await Promise.resolve();
    });

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    const departureInput = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const submitBtn = () =>
      corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    // 1. Missing Autobahn blocks request and attaches role="alert" via aria-describedby
    act(() => {
      submitBtn().click();
    });
    expect(corridorRequests).toHaveLength(0);
    expect(roadSelect.getAttribute("aria-invalid")).toBe("true");
    const roadErrId = roadSelect.getAttribute("aria-describedby")!;
    expect(corridorPanel.querySelector(`#${CSS.escape(roadErrId)}`)?.getAttribute("role")).toBe(
      "alert",
    );
    expect(corridorPanel.querySelector(`#${CSS.escape(roadErrId)}`)?.textContent).toBe(
      "Select an Autobahn to inspect.",
    );

    // 2. Also clear departure -> both inline validation alerts show and translate live in DE
    act(() => {
      setNativeInputValue(departureInput, "");
      submitBtn().click();
    });
    expect(corridorRequests).toHaveLength(0);
    expect(departureInput.getAttribute("aria-invalid")).toBe("true");
    const depErrId = departureInput.getAttribute("aria-describedby")!;
    expect(corridorPanel.querySelector(`#${CSS.escape(depErrId)}`)?.getAttribute("role")).toBe(
      "alert",
    );
    expect(corridorPanel.querySelector(`#${CSS.escape(depErrId)}`)?.textContent).toBe(
      "Choose a valid departure date and time.",
    );

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(corridorPanel.querySelector(`#${CSS.escape(roadErrId)}`)?.textContent).toBe(
      "Bitte eine Autobahn zum Prüfen wählen.",
    );
    expect(corridorPanel.querySelector(`#${CSS.escape(depErrId)}`)?.textContent).toBe(
      "Bitte eine gültige Abfahrtszeit wählen.",
    );

    // 3. Selecting a road and clicking "Jetzt" clears both errors immediately
    act(() => {
      getButtonByText(corridorPanel, "A3")!.click();
    });
    expect(roadSelect.getAttribute("aria-invalid")).toBeNull();
    expect(corridorPanel.querySelector(`#${CSS.escape(roadErrId)}`)).toBeNull();

    act(() => {
      getButtonByText(corridorPanel, "Jetzt")!.click();
    });
    expect(departureInput.getAttribute("aria-invalid")).toBeNull();
    expect(corridorPanel.querySelector(`#${CSS.escape(depErrId)}`)).toBeNull();
  });

  it("synchronizes vehicleType and departure timestamp across Trip Planner and Corridor Explorer while preserving drafts across mode, language, and mobile toggles", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7", "A9"]);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tripPanel = getTabPanelForTab(harness.container, 0);
    const corridorPanel = getTabPanelForTab(harness.container, 1);

    // Populate Trip Planner draft, select Diesel, and set custom departure
    const originInput = getInputByLabel(tripPanel, "Origin")!;
    const tripDeparture = tripPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const tripRadios = Array.from(tripPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    const corridorDeparture = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const corridorRadios = Array.from(
      corridorPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );

    act(() => {
      setNativeInputValue(originInput, "München");
      setNativeInputValue(tripDeparture, "2026-12-20T09:15");
      tripRadios[2]?.click(); // Diesel
    });

    // Switch to Corridor Explorer -> Diesel and custom departure are synchronized
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    expect(corridorDeparture.value).toBe("2026-12-20T09:15");
    expect(corridorRadios[2]?.getAttribute("aria-checked")).toBe("true");

    // In Corridor Explorer, pick A7, switch vehicle to EV, and update departure
    act(() => {
      getButtonByText(corridorPanel, "A7")!.click();
      corridorRadios[3]?.click(); // EV
      setNativeInputValue(corridorDeparture, "2026-12-21T16:45");
    });

    // Toggle to DE and verify EV label updates to "Elektro (EV)" in both panels
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(corridorRadios[3]?.textContent?.trim()).toBe("Elektro (EV)");
    expect(tripRadios[3]?.textContent?.trim()).toBe("Elektro (EV)");

    // Toggle mobile Map -> List and switch back to Trip Planner -> all drafts & shared fields preserved
    act(() => {
      getButtonByText(harness.container, "Karte")!.click();
      getButtonByText(harness.container, "Liste")!.click();
      tabs[0]?.click();
    });
    expect(originInput.value).toBe("München");
    expect(tripDeparture.value).toBe("2026-12-21T16:45");
    expect(tripRadios[3]?.getAttribute("aria-checked")).toBe("true");

    // Switch back to Corridor Explorer -> A7 still selected
    act(() => {
      tabs[1]?.click();
    });
    expect(getSelectByLabel(corridorPanel, "Autobahn")?.value).toBe("A7");
    expect(corridorRadios[3]?.getAttribute("aria-checked")).toBe("true");
  });

  it("submits GET /api/corridor/{roadId} with explicit vehicleType and departureIso, updates results/map slots, and cancels superseded requests cleanly", async () => {
    const corridorDeferreds: Array<ReturnType<typeof createDeferred<Response>>> = [];
    const corridorUrls: string[] = [];
    const corridorSignals: Array<AbortSignal | undefined> = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return Promise.resolve(jsonResponse(["A1", "A3", "A7", "A9"]));
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        corridorUrls.push(getRequestUrl(input));
        corridorSignals.push(init?.signal ?? undefined);
        const deferred = createDeferred<Response>();
        corridorDeferreds.push(deferred);
        init?.signal?.addEventListener("abort", () => {
          deferred.reject(new DOMException("Aborted", "AbortError"));
        });
        return deferred.promise;
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell initialMode="corridor" />);
    await act(async () => {
      await Promise.resolve();
    });

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const departureInput = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const corridorRadios = Array.from(
      corridorPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    const ctaBtn = corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    // Select A3 + default E10 + explicit departure, then submit
    act(() => {
      setNativeInputValue(departureInput, "2026-11-15T14:30");
      getButtonByText(corridorPanel, "A3")!.click();
    });
    act(() => {
      ctaBtn.click();
    });

    expect(corridorUrls).toHaveLength(1);
    const firstUrl = new URL(corridorUrls[0]!, "http://localhost");
    expect(firstUrl.pathname).toBe("/api/corridor/A3");
    expect(firstUrl.searchParams.get("vehicleType")).toBe("e10");
    expect(firstUrl.searchParams.get("departureIso")).toBe(localDateTimeToIso("2026-11-15T14:30"));
    expect(ctaBtn.textContent?.trim()).toBe("Loading corridor…");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("true");

    // Supersede with A7 + EV while A3 is still in flight -> A3 aborts cleanly with no error alert
    act(() => {
      getButtonByText(corridorPanel, "A7")!.click();
      corridorRadios[3]?.click(); // EV
    });
    await act(async () => {
      ctaBtn.click();
      await Promise.resolve();
    });

    expect(corridorSignals[0]?.aborted).toBe(true);
    expect(corridorSignals[1]?.aborted).toBe(false);
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]'),
    ).toBeNull();

    const secondUrl = new URL(corridorUrls[1]!, "http://localhost");
    expect(secondUrl.pathname).toBe("/api/corridor/A7");
    expect(secondUrl.searchParams.get("vehicleType")).toBe("ev");
    expect(secondUrl.searchParams.get("departureIso")).toBe(localDateTimeToIso("2026-11-15T14:30"));

    // Resolve A7 corridor plan -> results & map slots update cleanly
    await act(async () => {
      corridorDeferreds[1]!.resolve(jsonResponse(createSampleCorridorResponse("A7", "ev")));
      await Promise.resolve();
    });

    expect(ctaBtn.textContent?.trim()).toBe("Inspect corridor");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("false");

    const resultsText =
      harness.container.querySelector('[aria-label="Trip results"]')?.textContent ?? "";
    expect(resultsText).toContain("Corridor overview");
    expect(resultsText).toContain("A7");
    expect(resultsText).toContain("EV");
    expect(resultsText).toContain("Expect Delays");
    expect(resultsText).toContain("Closures1");
    expect(resultsText).toContain("Roadworks1");

    const mapText =
      harness.container.querySelector('[aria-label="Interactive Autobahn map"]')?.textContent ?? "";
    expect(mapText).toContain("Live corridor conditions loaded for A7");
  });

  it("maps corridor BFF and network errors to localized EN/DE feedback while preserving selected Autobahn, vehicle, and departure", async () => {
    type ErrorCase = {
      readonly respond: () => Promise<Response>;
      readonly expectedEn: string;
      readonly expectedDe: string;
    };

    const errorCases: readonly ErrorCase[] = [
      {
        respond: async () =>
          jsonResponse(
            { error: { code: "UPSTREAM_UNAVAILABLE", message: "Autobahn down" } },
            { status: 503 },
          ),
        expectedEn: "Autobahn service is temporarily unavailable. Please try again.",
        expectedDe:
          "Der Autobahn-Dienst ist vorübergehend nicht erreichbar. Bitte erneut versuchen.",
      },
      {
        respond: async () =>
          jsonResponse(
            { error: { code: "VALIDATION_ERROR", message: "Bad roadId" } },
            { status: 400 },
          ),
        expectedEn: "Unable to load this corridor right now. Please try again.",
        expectedDe: "Dieser Korridor kann derzeit nicht geladen werden. Bitte erneut versuchen.",
      },
      {
        respond: async () =>
          jsonResponse({ error: { code: "INTERNAL_ERROR", message: "Boom" } }, { status: 500 }),
        expectedEn: "Unable to load this corridor right now. Please try again.",
        expectedDe: "Dieser Korridor kann derzeit nicht geladen werden. Bitte erneut versuchen.",
      },
      {
        respond: async () => new Response("<html>Bad Gateway</html>", { status: 502 }),
        expectedEn: "Unable to load this corridor right now. Please try again.",
        expectedDe: "Dieser Korridor kann derzeit nicht geladen werden. Bitte erneut versuchen.",
      },
      {
        respond: async () => jsonResponse({ route: { mode: "corridor" } }),
        expectedEn: "Unable to load this corridor right now. Please try again.",
        expectedDe: "Dieser Korridor kann derzeit nicht geladen werden. Bitte erneut versuchen.",
      },
      {
        respond: async () => {
          throw new TypeError("Failed to fetch");
        },
        expectedEn: "Unable to load this corridor right now. Please try again.",
        expectedDe: "Dieser Korridor kann derzeit nicht geladen werden. Bitte erneut versuchen.",
      },
    ];

    let activeCase: ErrorCase = errorCases[0]!;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7"]);
      }
      return activeCase.respond();
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell initialMode="corridor" />);
    await act(async () => {
      await Promise.resolve();
    });

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    const departureInput = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const corridorRadios = Array.from(
      corridorPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    const submitBtn = corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    act(() => {
      setNativeInputValue(departureInput, "2026-11-15T14:30");
      setNativeSelectValue(roadSelect, "A3");
      corridorRadios[2]?.click(); // Diesel
    });

    for (const testCase of errorCases) {
      activeCase = testCase;

      await act(async () => {
        submitBtn.click();
        await Promise.resolve();
      });

      const enAlert = harness.container.querySelector('[aria-label="Trip results"] [role="alert"]');
      expect(enAlert?.textContent).toContain(testCase.expectedEn);
      expect(roadSelect.value).toBe("A3");
      expect(departureInput.value).toBe("2026-11-15T14:30");
      expect(corridorRadios[2]?.getAttribute("aria-checked")).toBe("true");

      act(() => {
        harness.container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });
      await act(async () => {
        submitBtn.click();
        await Promise.resolve();
      });

      const deAlert = harness.container.querySelector(
        '[aria-label="Routenergebnisse"] [role="alert"]',
      );
      expect(deAlert?.textContent).toContain(testCase.expectedDe);
      expect(roadSelect.value).toBe("A3");
      expect(departureInput.value).toBe("2026-11-15T14:30");
      expect(corridorRadios[2]?.getAttribute("aria-checked")).toBe("true");

      act(() => {
        harness.container
          .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
          ?.click();
      });
    }
  });

  it("hydrates cleanly with initialMode='corridor', fetches GET /api/roads only post-mount, and aborts in-flight catalog requests on unmount", async () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");

    let catalogSignal: AbortSignal | undefined;
    const pendingCatalog = createDeferred<Response>();
    let fetchCalls = 0;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        fetchCalls += 1;
        catalogSignal = init?.signal ?? undefined;
        init?.signal?.addEventListener("abort", () => {
          pendingCatalog.reject(new DOMException("Aborted", "AbortError"));
        });
        return pendingCatalog.promise;
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    const element = (
      <I18nProvider>
        <AppShell initialMode="corridor" />
      </I18nProvider>
    );

    // SSR render must not invoke fetch
    const ssrHtml = renderToString(element);
    expect(fetchCalls).toBe(0);
    expect(ssrHtml).toContain("Autobahn");

    harness.container.innerHTML = ssrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchCalls).toBe(1);
    expect(catalogSignal?.aborted).toBe(false);

    // Unmounting while /api/roads is still in flight aborts cleanly
    harness.unmount();
    expect(catalogSignal?.aborted).toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("enforces a single catalog-validated road selection across <select>, quick-pick pills, validation, and submission", async () => {
    const firstCatalog = createDeferred<Response>();
    const corridorRequests: string[] = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return firstCatalog.promise;
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        corridorRequests.push(getRequestUrl(input));
        return Promise.resolve(jsonResponse(createSampleCorridorResponse("A3")));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(
      <AppShell
        initialMode="corridor"
        renderSavedTripsBar={(controller) => (
          <div>
            <button
              type="button"
              data-testid="draft-unnormalized-a3"
              onClick={() => controller.setCorridorDraft({ roadId: " a 3 " })}
            >
              Draft a3
            </button>
            <button
              type="button"
              data-testid="draft-unknown-a999"
              onClick={() => controller.setCorridorDraft({ roadId: "A999" })}
            >
              Draft A999
            </button>
          </div>
        )}
      />,
    );

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    const submitBtn = corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    // While catalog is still loading, an externally populated draft cannot be submitted
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="draft-unnormalized-a3"]')
        ?.click();
    });
    expect(roadSelect.value).toBe("");
    act(() => {
      submitBtn.click();
    });
    expect(corridorRequests).toHaveLength(0);
    expect(roadSelect.getAttribute("aria-invalid")).toBe("true");

    // Once the catalog loads with A3, the normalized draft matches <select>, quick-pick pill, and submit
    await act(async () => {
      firstCatalog.resolve(jsonResponse(["A1", "A3", "A7"]));
      await Promise.resolve();
    });
    expect(roadSelect.value).toBe("A3");
    expect(roadSelect.getAttribute("aria-invalid")).toBeNull();
    expect(getButtonByText(corridorPanel, "A3")?.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      submitBtn.click();
      await Promise.resolve();
    });
    expect(corridorRequests).toHaveLength(1);
    expect(new URL(corridorRequests[0]!, "http://localhost").pathname).toBe("/api/corridor/A3");

    // A draft absent from the loaded catalog shows placeholder, unselected pills, and blocks submit
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="draft-unknown-a999"]')
        ?.click();
    });
    expect(roadSelect.value).toBe("");
    expect(getButtonByText(corridorPanel, "A3")?.getAttribute("aria-pressed")).toBe("false");
    act(() => {
      submitBtn.click();
    });
    expect(corridorRequests).toHaveLength(1);
    expect(roadSelect.getAttribute("aria-invalid")).toBe("true");
  });

  it("clears stale roadRequired validation on Retry and handles loading and re-failure transitions", async () => {
    const retryOne = createDeferred<Response>();
    const retryTwo = createDeferred<Response>();
    let calls = 0;

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(
            jsonResponse(
              { error: { code: "UPSTREAM_UNAVAILABLE", message: "Down" } },
              { status: 503 },
            ),
          );
        }
        if (calls === 2) {
          return retryOne.promise;
        }
        return retryTwo.promise;
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell initialMode="corridor" />);
    await act(async () => {
      await Promise.resolve();
    });

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    const submitBtn = corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    // Submit while errored -> sets roadRequired inline error
    act(() => {
      submitBtn.click();
    });
    expect(roadSelect.getAttribute("aria-invalid")).toBe("true");

    // Click Retry -> clears stale roadRequired immediately and shows loading state
    act(() => {
      getButtonByText(corridorPanel, "Retry")!.click();
    });
    expect(roadSelect.getAttribute("aria-invalid")).toBeNull();
    expect(corridorPanel.querySelector('[role="status"]')?.textContent).toContain(
      "Loading Autobahn list…",
    );

    // Retry #1 fails again -> returns to error state with Retry button
    await act(async () => {
      retryOne.reject(new TypeError("Network down"));
      await Promise.resolve();
    });
    expect(corridorPanel.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to load Autobahn list. Please try again.",
    );

    // Retry #2 succeeds -> populates catalog cleanly
    act(() => {
      getButtonByText(corridorPanel, "Retry")!.click();
    });
    await act(async () => {
      retryTwo.resolve(jsonResponse(["A1", "A3"]));
      await Promise.resolve();
    });
    expect(calls).toBe(3);
    expect(roadSelect.disabled).toBe(false);
    expect(roadSelect.getAttribute("aria-invalid")).toBeNull();
  });

  it("recovers cleanly under React StrictMode mount-cleanup-remount for the Autobahn catalog", async () => {
    const signals: Array<AbortSignal | undefined> = [];
    const deferreds: Array<ReturnType<typeof createDeferred<Response>>> = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        signals.push(init?.signal ?? undefined);
        const deferred = createDeferred<Response>();
        deferreds.push(deferred);
        init?.signal?.addEventListener("abort", () => {
          deferred.reject(new DOMException("Aborted", "AbortError"));
        });
        return deferred.promise;
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const strictRoot = createRoot(harness.container);

    try {
      act(() => {
        strictRoot.render(
          <StrictMode>
            <I18nProvider>
              <AppShell initialMode="corridor" />
            </I18nProvider>
          </StrictMode>,
        );
      });

      expect(signals).toHaveLength(2);
      expect(signals[0]?.aborted).toBe(true);
      expect(signals[1]?.aborted).toBe(false);

      await act(async () => {
        deferreds[1]!.resolve(jsonResponse(["A1", "A3", "A7"]));
        await Promise.resolve();
      });

      const corridorPanel = getTabPanelForTab(harness.container, 1);
      const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
      expect(roadSelect.disabled).toBe(false);
      expect(
        Array.from(roadSelect.options)
          .map((opt) => opt.value)
          .filter((v) => v.length > 0),
      ).toEqual(["A1", "A3", "A7"]);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      act(() => {
        strictRoot.unmount();
      });
    }
  });

  it("hydrates directly in ready state with initialRoads and initialCorridorDraft without loading flash or redundant /api/roads fetch", async () => {
    const preloadedRoads = ["A1", "A2", "A3", "A7", "A9"];
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const element = (
      <I18nProvider initialLocale="en">
        <AppShell
          initialMode="corridor"
          initialCorridorDraft={{ roadId: "A3" }}
          initialRoads={preloadedRoads}
          initialRequestState={{ status: "ready", plan: createSampleCorridorResponse("A3", "e10") }}
        />
      </I18nProvider>
    );

    // SSR HTML already contains the ready select options, pre-selected A3, and no loading message
    const ssrHtml = renderToString(element);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ssrHtml).toContain('value="A3"');
    expect(ssrHtml).not.toContain("Loading Autobahn list");

    harness.container.innerHTML = ssrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    expect(roadSelect.disabled).toBe(false);
    expect(roadSelect.value).toBe("A3");
    expect(
      Array.from(roadSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(preloadedRoads);
    expect(corridorPanel.querySelector('[role="status"]')).toBeNull();
    expect(getButtonByText(corridorPanel, "A3")?.getAttribute("aria-pressed")).toBe("true");

    // Switching to Trip Planner and back to Corridor Explorer must still not fetch /api/roads
    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    await act(async () => {
      tabs[0]?.click();
      await Promise.resolve();
    });
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(roadSelect.value).toBe("A3");
  });
});
