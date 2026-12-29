// @vitest-environment happy-dom
import { StrictMode, act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { resetSavedTripsStore } from "@/components/useSavedTrips";
import { LOCALE_STORAGE_KEY } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { parseSavedTripsJson, SAVED_TRIPS_STORAGE_KEY } from "@/lib/saved-trips";
import type { TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";
import { getRequestUrl, jsonResponse } from "../helpers/http";
import {
  BERLIN_SUGGESTION,
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  getButtonByText,
  getInputByLabel,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
  setNativeInputValue,
  setNativeSelectValue,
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

function getSavedTripsSection(container: HTMLElement): HTMLElement {
  const headings = Array.from(container.querySelectorAll<HTMLHeadingElement>("h2"));
  const heading = headings.find(
    (h) =>
      h.textContent?.trim() === "Saved trips" || h.textContent?.trim() === "Gespeicherte Routen",
  );
  const section = heading?.closest("section");
  if (!section) {
    throw new Error("SavedTripsBar section not found.");
  }
  return section;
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
      roadworks: [],
      closures: [],
      warnings: [],
      parking: [],
      evStations: [],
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

describe("SavedTripsBar & hydration-safe saved trips store (#72)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders calm localized empty-state copy when no saved items exist and hides the Save pill until a valid selection is ready", () => {
    harness.render(<AppShell />);

    const savedSection = getSavedTripsSection(harness.container);
    expect(savedSection.textContent).toContain("Saved trips");
    expect(savedSection.textContent).toContain("No saved trips or corridors yet.");
    expect(getButtonByText(savedSection, "Save trip")).toBeNull();
    expect(getButtonByText(savedSection, "Save corridor")).toBeNull();

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(savedSection.textContent).toContain("Gespeicherte Routen");
    expect(savedSection.textContent).toContain("Noch keine gespeicherten Routen oder Korridore.");
  });

  it("hydrates with zero mismatches or console errors when localStorage holds persisted 'de' locale and saved trips/corridors", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "trip",
          origin: MUNICH_SUGGESTION,
          destination: HAMBURG_SUGGESTION,
          vehicleType: "ev",
          savedAtIso: "2026-11-10T09:00:00Z",
        },
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "diesel",
          savedAtIso: "2026-11-15T12:00:00+01:00",
        },
        {
          kind: "trip",
          origin: BERLIN_SUGGESTION,
          destination: MUNICH_SUGGESTION,
          vehicleType: "e10",
          savedAtIso: "2026-11-12T08:00:00Z",
        },
      ]),
    );

    const element = (
      <StrictMode>
        <I18nProvider>
          <AppShell />
        </I18nProvider>
      </StrictMode>
    );

    const getItemSpy = vi.spyOn(window.localStorage, "getItem");
    const ssrHtml = renderToString(element);
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(ssrHtml).toContain("Saved trips");
    expect(ssrHtml).toContain("No saved trips or corridors yet.");
    expect(ssrHtml).not.toContain("München, Bayern → Hamburg");

    harness.container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe("de");

    const savedSection = getSavedTripsSection(harness.container);
    expect(savedSection.textContent).toContain("Gespeicherte Routen");

    // Newest first: A3 (Nov 15) -> Berlin → München (Nov 12) -> München → Hamburg (Nov 10)
    const items = Array.from(savedSection.querySelectorAll("ul > li"));
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain("A3");
    expect(items[0]?.textContent).toContain("Diesel");
    expect(items[1]?.textContent).toContain("Berlin → München, Bayern");
    expect(items[1]?.textContent).toContain("E10");
    expect(items[2]?.textContent).toContain("München, Bayern → Hamburg");
    expect(items[2]?.textContent).toContain("Elektro (EV)");
  });

  it("saves trips and corridors with contextual Save/Saved pills, prevents duplicates by deterministic key, renders newest first, and updates EN/DE copy live", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7", "A9"]);
      }
      if (url.pathname === "/api/trip") {
        return jsonResponse(createSampleTripResponse());
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: MUNICH_SUGGESTION.label,
          originSuggestion: MUNICH_SUGGESTION,
          destinationText: HAMBURG_SUGGESTION.label,
          destinationSuggestion: HAMBURG_SUGGESTION,
        }}
      />,
    );

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tripPanel = getTabPanelForTab(harness.container, 0);
    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const savedSection = getSavedTripsSection(harness.container);

    const saveTripBtn = getButtonByText(savedSection, "Save trip");
    expect(saveTripBtn).not.toBeNull();
    expect(saveTripBtn?.getAttribute("aria-disabled")).toBeNull();
    expect(saveTripBtn?.className).toContain("cursor-pointer");

    // Save the trip -> persists to localStorage and flips pill to non-toggling "Saved"
    act(() => {
      saveTripBtn!.click();
    });

    const savedPill = getButtonByText(savedSection, "Saved");
    expect(savedPill).not.toBeNull();
    expect(savedPill?.getAttribute("aria-disabled")).toBe("true");
    expect(savedPill?.className).toContain("cursor-default");
    expect(savedPill?.className).not.toContain("hover:bg-uber-black-elevated");
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);

    // Clicking "Saved" again must NOT duplicate
    act(() => {
      savedPill!.click();
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(parseSavedTripsJson(window.localStorage.getItem(SAVED_TRIPS_STORAGE_KEY)!)).toHaveLength(
      1,
    );

    // Changing vehicleType to EV changes deterministic key -> pill switches back to "Save trip"
    const tripRadios = Array.from(tripPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    act(() => {
      tripRadios[3]?.click(); // EV
    });
    expect(getButtonByText(savedSection, "Save trip")?.getAttribute("aria-disabled")).toBeNull();

    // Switch back to E10 -> recognized as already saved
    act(() => {
      tripRadios[0]?.click(); // E10
    });
    expect(getButtonByText(savedSection, "Saved")?.getAttribute("aria-disabled")).toBe("true");

    // Switch to Corridor Explorer -> no Autobahn selected yet -> Save pill hidden
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    expect(getButtonByText(savedSection, "Save corridor")).toBeNull();
    expect(getButtonByText(savedSection, "Saved")).toBeNull();

    // Select A3 + EV -> contextual "Save corridor" pill appears
    const corridorSelect = corridorPanel.querySelector<HTMLSelectElement>("select")!;
    const corridorRadios = Array.from(
      corridorPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    act(() => {
      setNativeSelectValue(corridorSelect, "A3");
      corridorRadios[3]?.click(); // EV
    });

    const saveCorridorBtn = getButtonByText(savedSection, "Save corridor");
    expect(saveCorridorBtn).not.toBeNull();
    expect(saveCorridorBtn?.getAttribute("aria-disabled")).toBeNull();

    // Save corridor -> renders newest first (index 0), flips pill to "Saved", prevents duplicates
    act(() => {
      saveCorridorBtn!.click();
    });
    expect(getButtonByText(savedSection, "Saved")?.getAttribute("aria-disabled")).toBe("true");

    act(() => {
      getButtonByText(savedSection, "Saved")!.click();
    });

    const listItems = Array.from(savedSection.querySelectorAll("ul > li"));
    expect(listItems).toHaveLength(2);
    expect(listItems[0]?.textContent).toContain("A3");
    expect(listItems[0]?.textContent).toContain("EV");
    expect(listItems[1]?.textContent).toContain("München, Bayern → Hamburg");
    expect(listItems[1]?.textContent).toContain("E10");

    // Bilingual EN -> DE updates Save/Saved pills, vehicle badge, and aria-labels live
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(getButtonByText(savedSection, "Gespeichert")?.getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(listItems[0]?.textContent).toContain("Elektro (EV)");

    const deReloadCorridorBtn = listItems[0]?.querySelectorAll("button")[0];
    const deRemoveCorridorBtn = listItems[0]?.querySelectorAll("button")[1];
    expect(deReloadCorridorBtn?.getAttribute("aria-label")).toBe(
      "Gespeicherten Korridor laden: A3 (Elektro (EV))",
    );
    expect(deRemoveCorridorBtn?.getAttribute("aria-label")).toBe(
      "Gespeicherten Korridor entfernen: A3 (Elektro (EV))",
    );

    // Selecting unsaved Autobahn A7 in DE shows "Korridor speichern"
    act(() => {
      setNativeSelectValue(corridorSelect, "A7");
    });
    expect(getButtonByText(savedSection, "Korridor speichern")).not.toBeNull();

    // Switching to Trip Planner with EV (unsaved combination) shows "Route speichern"
    act(() => {
      tabs[0]?.click();
    });
    expect(getButtonByText(savedSection, "Route speichern")).not.toBeNull();
  });

  it("reloads a saved A→B trip in 1 click: switches mode, restores origin/destination/vehicle, clears stale validation errors, cancels in-flight requests, and dispatches POST /api/trip with a valid departure", async () => {
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "trip",
          origin: MUNICH_SUGGESTION,
          destination: HAMBURG_SUGGESTION,
          vehicleType: "diesel",
          savedAtIso: "2026-11-15T10:00:00Z",
        },
      ]),
    );

    const corridorDeferred = createDeferred<Response>();
    let corridorSignal: AbortSignal | undefined;
    const tripRequests: TripPlanRequest[] = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return Promise.resolve(jsonResponse(["A1", "A3", "A7"]));
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        corridorSignal = init?.signal ?? undefined;
        init?.signal?.addEventListener("abort", () => {
          corridorDeferred.reject(new DOMException("Aborted", "AbortError"));
        });
        return corridorDeferred.promise;
      }
      if (url.pathname === "/api/trip") {
        tripRequests.push(JSON.parse(String(init?.body)) as TripPlanRequest);
        return Promise.resolve(createSampleTripResponse()).then((data) => jsonResponse(data));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tripPanel = getTabPanelForTab(harness.container, 0);
    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const savedSection = getSavedTripsSection(harness.container);

    // 1. Trigger stale validation errors in Trip Planner (empty origin, destination, and departure)
    const tripDeparture = tripPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    act(() => {
      setNativeInputValue(tripDeparture, "");
      getButtonByText(tripPanel, "Plan trip")!.click();
    });
    expect(tripPanel.querySelectorAll('[role="alert"]')).toHaveLength(3);

    // 2. Switch to Corridor Explorer, set departure temporarily, start an in-flight corridor request, then clear departure
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    const corridorDeparture = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const corridorSelect = corridorPanel.querySelector<HTMLSelectElement>("select")!;
    act(() => {
      setNativeInputValue(corridorDeparture, "2026-11-15T14:30");
      setNativeSelectValue(corridorSelect, "A3");
    });
    act(() => {
      corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    expect(corridorSignal?.aborted).toBe(false);

    // Clear departure so reload must recover a valid departure timestamp automatically
    act(() => {
      setNativeInputValue(corridorDeparture, "");
    });

    // 3. Click saved A→B trip reload button
    const reloadBtn = savedSection.querySelector<HTMLButtonElement>(
      'button[aria-label="Reload saved trip: München, Bayern to Hamburg (Diesel)"]',
    );
    expect(reloadBtn).not.toBeNull();

    await act(async () => {
      reloadBtn!.click();
      await Promise.resolve();
    });

    // Mode switched back to Trip Planner
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tripPanel.hidden).toBe(false);
    expect(corridorPanel.hidden).toBe(true);

    // Prior in-flight corridor request aborted cleanly with zero error banner
    expect(corridorSignal?.aborted).toBe(true);
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]'),
    ).toBeNull();

    // Origin, destination, vehicle type, and valid departure restored; stale validation errors cleared
    expect(getInputByLabel(tripPanel, "Origin")?.value).toBe("München, Bayern");
    expect(getInputByLabel(tripPanel, "Destination")?.value).toBe("Hamburg");
    const tripRadios = Array.from(tripPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(tripRadios[2]?.getAttribute("aria-checked")).toBe("true"); // Diesel
    expect(localDateTimeToIso(tripDeparture.value)).not.toBeNull();
    expect(tripPanel.querySelectorAll('[role="alert"]')).toHaveLength(0);

    // POST /api/trip dispatched immediately with exact coordinates, vehicleType, and valid departureIso
    expect(tripRequests).toHaveLength(1);
    expect(tripRequests[0]).toEqual({
      origin: MUNICH_SUGGESTION.point,
      destination: HAMBURG_SUGGESTION.point,
      vehicleType: "diesel",
      departureIso: localDateTimeToIso(tripDeparture.value),
    });
  });

  it("reloads a saved Autobahn corridor in 1 click: switches mode, selects road and vehicle, clears stale validation errors, cancels in-flight requests, and dispatches GET /api/corridor/[roadId] with a valid departure", async () => {
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "ev",
          savedAtIso: "2026-11-15T10:00:00Z",
        },
      ]),
    );

    const tripDeferred = createDeferred<Response>();
    let tripSignal: AbortSignal | undefined;
    const corridorUrls: string[] = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return Promise.resolve(jsonResponse(["A1", "A3", "A7"]));
      }
      if (url.pathname === "/api/trip") {
        tripSignal = init?.signal ?? undefined;
        init?.signal?.addEventListener("abort", () => {
          tripDeferred.reject(new DOMException("Aborted", "AbortError"));
        });
        return tripDeferred.promise;
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        corridorUrls.push(getRequestUrl(input));
        return Promise.resolve(jsonResponse(createSampleCorridorResponse("A3", "ev")));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: MUNICH_SUGGESTION.label,
          originSuggestion: MUNICH_SUGGESTION,
          destinationText: HAMBURG_SUGGESTION.label,
          destinationSuggestion: HAMBURG_SUGGESTION,
        }}
      />,
    );

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tripPanel = getTabPanelForTab(harness.container, 0);
    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const savedSection = getSavedTripsSection(harness.container);

    // 1. Trigger stale validation error in Corridor Explorer (submit with no Autobahn selected)
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    act(() => {
      corridorPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    expect(corridorPanel.querySelectorAll('[role="alert"]')).toHaveLength(1);

    // 2. Switch to Trip Planner, start an in-flight trip request, and clear departure
    act(() => {
      tabs[0]?.click();
    });
    act(() => {
      tripPanel.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    expect(tripSignal?.aborted).toBe(false);

    const tripDeparture = tripPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    act(() => {
      setNativeInputValue(tripDeparture, "");
    });

    // 3. Click saved corridor reload button
    const reloadCorridorBtn = savedSection.querySelector<HTMLButtonElement>(
      'button[aria-label="Reload saved corridor: A3 (EV)"]',
    );
    expect(reloadCorridorBtn).not.toBeNull();

    await act(async () => {
      reloadCorridorBtn!.click();
      await Promise.resolve();
    });

    // Mode switched to Corridor Explorer
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(corridorPanel.hidden).toBe(false);
    expect(tripPanel.hidden).toBe(true);

    // Prior in-flight trip request aborted cleanly with zero error banner
    expect(tripSignal?.aborted).toBe(true);
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]'),
    ).toBeNull();

    // Autobahn A3 and vehicle EV selected; stale validation alerts cleared; departure restored
    expect(corridorPanel.querySelector<HTMLSelectElement>("select")?.value).toBe("A3");
    const corridorRadios = Array.from(
      corridorPanel.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(corridorRadios[3]?.getAttribute("aria-checked")).toBe("true"); // EV
    expect(corridorPanel.querySelectorAll('[role="alert"]')).toHaveLength(0);

    const corridorDeparture = corridorPanel.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const expectedIso = localDateTimeToIso(corridorDeparture.value);
    expect(expectedIso).not.toBeNull();

    // GET /api/corridor/A3 dispatched immediately with explicit vehicleType and departureIso
    expect(corridorUrls).toHaveLength(1);
    const parsedUrl = new URL(corridorUrls[0]!, "http://localhost");
    expect(parsedUrl.pathname).toBe("/api/corridor/A3");
    expect(parsedUrl.searchParams.get("vehicleType")).toBe("ev");
    expect(parsedUrl.searchParams.get("departureIso")).toBe(expectedIso);

    // Results reflect loaded corridor plan
    expect(harness.container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
      "Corridor overview",
    );
  });

  it("keeps remove buttons as accessible >=44px siblings of reload buttons so removing never triggers a reload, and syncs cross-tab storage events", () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "e10",
          savedAtIso: "2026-11-15T12:00:00Z",
        },
        {
          kind: "trip",
          origin: MUNICH_SUGGESTION,
          destination: HAMBURG_SUGGESTION,
          vehicleType: "diesel",
          savedAtIso: "2026-11-14T12:00:00Z",
        },
      ]),
    );

    harness.render(<AppShell />);

    const savedSection = getSavedTripsSection(harness.container);
    const firstRow = savedSection.querySelector<HTMLLIElement>("ul > li")!;
    const rowButtons = Array.from(firstRow.querySelectorAll<HTMLButtonElement>("button"));
    expect(rowButtons).toHaveLength(2);

    const [reloadBtn, removeBtn] = rowButtons;
    // Remove button is a direct sibling, NEVER nested inside reload button, with >= 44px target
    expect(reloadBtn!.parentElement).toBe(firstRow);
    expect(removeBtn!.parentElement).toBe(firstRow);
    expect(reloadBtn!.contains(removeBtn!)).toBe(false);
    expect(removeBtn!.className).toContain("min-h-[44px]");
    expect(removeBtn!.className).toContain("min-w-[44px]");
    expect(removeBtn!.getAttribute("aria-label")).toBe("Remove saved corridor: A3 (E10)");

    // Clicking remove deletes A3 from UI & localStorage without calling fetch (zero reload)
    act(() => {
      removeBtn!.click();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(savedSection.textContent).not.toContain("A3");
    expect(savedSection.textContent).toContain("München, Bayern → Hamburg");
    expect(parseSavedTripsJson(window.localStorage.getItem(SAVED_TRIPS_STORAGE_KEY)!)).toHaveLength(
      1,
    );

    // Cross-tab storage event updates the list live without remounting
    const crossTabPayload = JSON.stringify([
      {
        kind: "corridor",
        roadId: "A9",
        vehicleType: "ev",
        savedAtIso: "2026-11-16T08:00:00Z",
      },
    ]);
    act(() => {
      window.localStorage.setItem(SAVED_TRIPS_STORAGE_KEY, crossTabPayload);
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: SAVED_TRIPS_STORAGE_KEY,
          newValue: crossTabPayload,
        }),
      );
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(savedSection.textContent).toContain("A9");
    expect(savedSection.textContent).not.toContain("München, Bayern → Hamburg");

    // Cross-tab localStorage.clear() (event.key === null) returns cleanly to empty state
    act(() => {
      window.localStorage.clear();
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(0);
    expect(savedSection.textContent).toContain("No saved trips or corridors yet.");
  });

  it("silently discards corrupted JSON or malformed records without throwing and recovers cleanly on subsequent saves", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/trip") {
        return jsonResponse(createSampleTripResponse());
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Corrupted JSON string
    window.localStorage.setItem(SAVED_TRIPS_STORAGE_KEY, "{not-valid-json");
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: BERLIN_SUGGESTION.label,
          originSuggestion: BERLIN_SUGGESTION,
          destinationText: MUNICH_SUGGESTION.label,
          destinationSuggestion: MUNICH_SUGGESTION,
        }}
      />,
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    const savedSection = getSavedTripsSection(harness.container);
    expect(savedSection.textContent).toContain("No saved trips or corridors yet.");

    // User can still save a new trip and overwrite the corrupted storage cleanly
    act(() => {
      getButtonByText(savedSection, "Save trip")!.click();
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(savedSection.textContent).toContain("Berlin → München, Bayern");

    // 2. Mixed valid + malformed array silently drops invalid records and keeps valid ones
    harness.unmount();
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        { kind: "unknown", foo: "bar" },
        {
          kind: "corridor",
          roadId: "NOT_A_ROAD",
          vehicleType: "e10",
          savedAtIso: "2026-11-15T10:00:00Z",
        },
        { kind: "corridor", roadId: "A7", vehicleType: "e5", savedAtIso: "2026-11-15T10:00:00Z" },
      ]),
    );

    harness.render(<AppShell />);
    const freshSavedSection = getSavedTripsSection(harness.container);
    expect(freshSavedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(freshSavedSection.textContent).toContain("A7");
    expect(freshSavedSection.textContent).toContain("E5");
  });

  it("degrades transparently to in-memory state when localStorage.getItem or localStorage.setItem throws SecurityError / QuotaExceededError", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7"]);
      }
      if (url.pathname === "/api/trip") {
        return jsonResponse(createSampleTripResponse());
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        return jsonResponse(createSampleCorridorResponse("A3", "e10"));
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Case 1: Both getItem and setItem throw SecurityError (privacy-restricted browser)
    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: "Frankfurt am Main, Hessen",
          originSuggestion: {
            label: "Frankfurt am Main, Hessen",
            city: "Frankfurt am Main",
            state: "HE",
            point: { lat: 50.1109, lon: 8.6821 },
          },
          destinationText: "Köln, Nordrhein-Westfalen",
          destinationSuggestion: {
            label: "Köln, Nordrhein-Westfalen",
            city: "Köln",
            state: "NW",
            point: { lat: 50.9375, lon: 6.9603 },
          },
        }}
      />,
    );
    expect(getItemSpy).toHaveBeenCalled();

    const savedSection = getSavedTripsSection(harness.container);
    expect(savedSection.textContent).toContain("No saved trips or corridors yet.");

    // Save a trip in memory
    act(() => {
      getButtonByText(savedSection, "Save trip")!.click();
    });

    expect(setItemSpy).toHaveBeenCalled();
    expect(getButtonByText(savedSection, "Saved")?.getAttribute("aria-disabled")).toBe("true");
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(savedSection.textContent).toContain(
      "Frankfurt am Main, Hessen → Köln, Nordrhein-Westfalen",
    );

    // Deduplication still works in memory
    act(() => {
      getButtonByText(savedSection, "Saved")!.click();
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(1);

    // Removing works in memory too
    const removeBtn = savedSection.querySelectorAll<HTMLButtonElement>("ul > li button")[1]!;
    act(() => {
      removeBtn.click();
    });
    expect(savedSection.querySelectorAll("ul > li")).toHaveLength(0);
    expect(savedSection.textContent).toContain("No saved trips or corridors yet.");

    // Case 2: getItem succeeds (with existing saved corridor), setItem throws QuotaExceededError
    harness.unmount();
    vi.restoreAllMocks();
    resetSavedTripsStore();
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "e10",
          savedAtIso: "2026-11-10T10:00:00Z",
        },
      ]),
    );
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: BERLIN_SUGGESTION.label,
          originSuggestion: BERLIN_SUGGESTION,
          destinationText: MUNICH_SUGGESTION.label,
          destinationSuggestion: MUNICH_SUGGESTION,
        }}
      />,
    );
    const quotaSavedSection = getSavedTripsSection(harness.container);
    expect(quotaSavedSection.querySelectorAll("ul > li")).toHaveLength(1);

    // Saving a new trip keeps the pre-existing A3 AND prepends the new trip in memory
    act(() => {
      getButtonByText(quotaSavedSection, "Save trip")!.click();
    });

    const quotaRows = Array.from(quotaSavedSection.querySelectorAll("ul > li"));
    expect(quotaRows).toHaveLength(2);
    expect(quotaRows[0]?.textContent).toContain("Berlin → München, Bayern");
    expect(quotaRows[1]?.textContent).toContain("A3");

    // Removing the pre-existing A3 works in memory even though setItem throws
    const removeA3Btn = quotaRows[1]!.querySelectorAll<HTMLButtonElement>("button")[1]!;
    act(() => {
      removeA3Btn.click();
    });
    expect(quotaSavedSection.querySelectorAll("ul > li")).toHaveLength(1);
    expect(quotaSavedSection.textContent).not.toContain("A3");
    expect(quotaSavedSection.textContent).toContain("Berlin → München, Bayern");
  });

  it("hides the Save pill when origin and destination are identical and maps BFF errors on 1-click reload to localized copy", async () => {
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "trip",
          origin: MUNICH_SUGGESTION,
          destination: HAMBURG_SUGGESTION,
          vehicleType: "e10",
          savedAtIso: "2026-11-15T10:00:00Z",
        },
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "ev",
          savedAtIso: "2026-11-14T10:00:00Z",
        },
      ]),
    );

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/roads") {
        return jsonResponse(["A1", "A3", "A7"]);
      }
      if (url.pathname === "/api/trip") {
        return jsonResponse(
          { error: { code: "ROUTE_NOT_FOUND", message: "No route" } },
          { status: 404 },
        );
      }
      if (url.pathname.startsWith("/api/corridor/")) {
        return jsonResponse(
          { error: { code: "UPSTREAM_UNAVAILABLE", message: "Down" } },
          { status: 503 },
        );
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(
      <AppShell
        renderTripPanel={(controller) => (
          <button
            type="button"
            data-testid="set-identical-trip"
            onClick={() =>
              controller.setTripDraft({
                originText: MUNICH_SUGGESTION.label,
                originSuggestion: MUNICH_SUGGESTION,
                destinationText: MUNICH_SUGGESTION.label,
                destinationSuggestion: MUNICH_SUGGESTION,
              })
            }
          >
            Set identical
          </button>
        )}
      />,
    );

    const savedSection = getSavedTripsSection(harness.container);

    // Identical origin and destination must NOT expose the Save pill
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="set-identical-trip"]')
        ?.click();
    });
    expect(getButtonByText(savedSection, "Save trip")).toBeNull();
    expect(getButtonByText(savedSection, "Saved")).toBeNull();

    // Reload saved trip -> 404 ROUTE_NOT_FOUND renders localized error in Results surface
    await act(async () => {
      savedSection
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Reload saved trip: München, Bayern to Hamburg (E10)"]',
        )!
        .click();
      await Promise.resolve();
    });
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]')?.textContent,
    ).toContain("No driving route could be calculated between these points.");

    // Switch to DE and reload saved corridor -> 503 UPSTREAM_UNAVAILABLE renders German error
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    await act(async () => {
      savedSection
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Gespeicherten Korridor laden: A3 (Elektro (EV))"]',
        )!
        .click();
      await Promise.resolve();
    });
    expect(
      harness.container.querySelector('[aria-label="Routenergebnisse"] [role="alert"]')
        ?.textContent,
    ).toContain("Der Autobahn-Dienst ist vorübergehend nicht erreichbar. Bitte erneut versuchen.");
  });
});
