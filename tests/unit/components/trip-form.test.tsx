// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { LOCALE_STORAGE_KEY } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { GERMAN_ROUTE_PRESETS } from "@/lib/trip-presets";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";
import { getRequestUrl, jsonResponse } from "../helpers/http";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const MUNICH_SUGGESTION: PlaceSuggestion = {
  label: "München, Bayern",
  city: "München",
  state: "BY",
  point: { lat: 48.1351, lon: 11.582 },
};

const HAMBURG_SUGGESTION: PlaceSuggestion = {
  label: "Hamburg",
  city: "Hamburg",
  state: "HH",
  point: { lat: 53.5511, lon: 9.9937 },
};

const BERLIN_SUGGESTION: PlaceSuggestion = {
  label: "Berlin",
  city: "Berlin",
  state: "BE",
  point: { lat: 52.52, lon: 13.405 },
};

const SAMPLE_TRIP_RESPONSE: TripPlanResponse = {
  route: {
    mode: "trip",
    departureIso: "2026-11-15T14:30:00+01:00",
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
  autobahn: {
    roadsQueried: ["A9", "A7"],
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
      overallRisk: "low",
      reasons: ["clear_conditions"],
    },
    degradedSources: [],
  },
  stops: {
    vehicleType: "diesel",
    fuelStops: [],
    evStops: [],
    isDemoPrices: false,
    degradedSources: [],
  },
  degradedSources: [],
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function getButtonByText(container: HTMLElement, text: string): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
  return buttons.find((button) => button.textContent?.trim() === text) ?? null;
}

describe("Trip Planner form & Place Autocomplete (#70)", () => {
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;

  function renderApp(element: ReactElement = <AppShell />) {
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
    vi.useRealTimers();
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

  it("hydrates the default AppShell + TripPlannerForm with empty SSR departure input and zero mismatches, then populates departure post-mount", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");

    const element = (
      <I18nProvider>
        <AppShell />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(ssrHtml).toMatch(/type="datetime-local"[^>]*value=""/);

    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    act(() => {
      activeRoot = hydrateRoot(container, element, { onRecoverableError });
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();

    const departureInput = container.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    );
    expect(departureInput).not.toBeNull();
    expect(departureInput?.value).toBeTruthy();
    expect(localDateTimeToIso(departureInput!.value)).not.toBeNull();
    expect(container.textContent).toContain("Route planen");
  });

  it("debounces geocode lookups, skips < 2 / > 200 / unchanged queries, and renders loading, results, empty, and error states", async () => {
    vi.useFakeTimers();

    const pendingGeocode = createDeferred<Response>();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        const q = url.searchParams.get("q");
        if (q === "Mün") {
          return pendingGeocode.promise;
        }
        if (q === "Zzz") {
          return jsonResponse([]);
        }
        if (q === "Err") {
          return jsonResponse(
            { error: { code: "UPSTREAM_UNAVAILABLE", message: "Upstream down" } },
            { status: 503 },
          );
        }
        if (q === "Net") {
          throw new TypeError("Failed to fetch");
        }
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    );
    expect(originInput).not.toBeNull();
    expect(originInput?.getAttribute("aria-autocomplete")).toBe("list");
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");

    // 1-character query is skipped
    act(() => {
      setNativeInputValue(originInput!, "M");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // >200-character query is skipped
    act(() => {
      setNativeInputValue(originInput!, "a".repeat(201));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Rapid typing debounces into a single geocode request and displays loading state first
    act(() => {
      setNativeInputValue(originInput!, "Mü");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    act(() => {
      setNativeInputValue(originInput!, "Mün");
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(getRequestUrl(fetchMock.mock.calls[0]![0]), "http://localhost");
    expect(calledUrl.pathname).toBe("/api/geocode");
    expect(calledUrl.searchParams.get("q")).toBe("Mün");
    expect(calledUrl.searchParams.get("lang")).toBe("en");
    expect(originInput?.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("Searching places in Germany…");

    // Resolve results
    await act(async () => {
      pendingGeocode.resolve(jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION]));
      await Promise.resolve();
    });

    const listboxId = originInput?.getAttribute("aria-controls");
    expect(listboxId).toBeTruthy();
    const listbox = container.querySelector(`#${CSS.escape(listboxId!)}`);
    expect(listbox?.getAttribute("role")).toBe("listbox");
    const options = Array.from(listbox?.querySelectorAll('[role="option"]') ?? []);
    expect(options).toHaveLength(2);
    expect(options[0]?.textContent).toContain("München, Bayern");

    // Select first suggestion -> firing identical input value skips geocode
    act(() => {
      options[0]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(originInput?.value).toBe("München, Bayern");
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      setNativeInputValue(originInput!, "München, Bayern");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Empty 200 [] state
    act(() => {
      setNativeInputValue(originInput!, "Zzz");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(container.textContent).toContain("No matching places found in Germany.");

    // Non-2xx error state
    act(() => {
      setNativeInputValue(originInput!, "Err");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(container.textContent).toContain("Place lookup failed. Try again shortly.");

    // Network error state
    act(() => {
      setNativeInputValue(originInput!, "Net");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(container.textContent).toContain("Place lookup failed. Try again shortly.");

    // Switching to DE queries /api/geocode with lang=de and localizes empty state
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deOriginInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Start"]',
    )!;
    act(() => {
      setNativeInputValue(deOriginInput, "Zzz");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    const lastUrl = new URL(
      getRequestUrl(fetchMock.mock.calls[fetchMock.mock.calls.length - 1]![0]),
      "http://localhost",
    );
    expect(lastUrl.searchParams.get("lang")).toBe("de");
    expect(container.textContent).toContain("Keine passenden Orte in Deutschland gefunden.");

    // Blurring before debounce expires cancels the pending geocode lookup
    const callsBeforeBlur = fetchMock.mock.calls.length;
    act(() => {
      deOriginInput.focus();
      setNativeInputValue(deOriginInput, "Frank");
      deOriginInput.blur();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeBlur);
  });

  it("cancels stale autocomplete requests via AbortController and ignores out-of-order responses via sequence counter", async () => {
    vi.useFakeTimers();

    const firstResponse = createDeferred<Response>();
    const secondResponse = createDeferred<Response>();
    const signals: Array<AbortSignal | undefined> = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      signals.push(init?.signal ?? undefined);
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.searchParams.get("q") === "Mün") {
        return firstResponse.promise;
      }
      return secondResponse.promise;
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    )!;

    // Trigger first request ("Mün")
    act(() => {
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);

    // Type newer query ("Ber") -> immediately aborts first controller
    act(() => {
      setNativeInputValue(originInput, "Ber");
    });
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    // Newer response resolves first
    await act(async () => {
      secondResponse.resolve(jsonResponse([BERLIN_SUGGESTION]));
      await Promise.resolve();
    });

    const listboxId = originInput.getAttribute("aria-controls")!;
    expect(container.querySelector(`#${CSS.escape(listboxId)}`)?.textContent).toContain("Berlin");

    // Stale response resolves out-of-order (even though mock ignored signal) -> must NOT overwrite Berlin
    await act(async () => {
      firstResponse.resolve(jsonResponse([MUNICH_SUGGESTION]));
      await Promise.resolve();
    });

    const listboxText = container.querySelector(`#${CSS.escape(listboxId)}`)?.textContent ?? "";
    expect(listboxText).toContain("Berlin");
    expect(listboxText).not.toContain("München");
  });

  it("supports full WAI-ARIA keyboard navigation (ArrowDown, ArrowUp, Enter, Escape), pointer-down selection prior to blur, and outside-pointer dismissal", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        return jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION, BERLIN_SUGGESTION]);
      }
      return jsonResponse(SAMPLE_TRIP_RESPONSE);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    )!;
    const destinationInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Destination"]',
    )!;

    // Open Origin suggestions
    act(() => {
      originInput.focus();
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    const originListboxId = originInput.getAttribute("aria-controls")!;
    const getOriginOptions = () =>
      Array.from(
        container.querySelectorAll<HTMLElement>(`#${CSS.escape(originListboxId)} [role="option"]`),
      );

    expect(getOriginOptions()).toHaveLength(3);
    expect(originInput.getAttribute("aria-activedescendant")).toBeNull();

    // ArrowDown -> index 0, ArrowDown -> index 1
    act(() => {
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-activedescendant")).toBe(`${originListboxId}-option-0`);
    expect(getOriginOptions()[0]?.getAttribute("aria-selected")).toBe("true");
    expect(getOriginOptions()[1]?.getAttribute("aria-selected")).toBe("false");

    act(() => {
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-activedescendant")).toBe(`${originListboxId}-option-1`);
    expect(getOriginOptions()[1]?.getAttribute("aria-selected")).toBe("true");

    // ArrowUp -> back to index 0
    act(() => {
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-activedescendant")).toBe(`${originListboxId}-option-0`);

    // Escape closes without selecting
    act(() => {
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(originInput.value).toBe("Mün");

    // ArrowUp reopens at last option (Berlin), Enter selects it without submitting the form
    act(() => {
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("true");
    expect(originInput.getAttribute("aria-activedescendant")).toBe(`${originListboxId}-option-2`);

    act(() => {
      originInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(originInput.value).toBe("Berlin");
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(fetchMock).toHaveBeenCalledTimes(1); // No /api/trip submit triggered by Enter

    // Open Destination suggestions and test outside-pointer dismissal
    act(() => {
      destinationInput.focus();
      setNativeInputValue(destinationInput, "Ham");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(destinationInput.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(destinationInput.getAttribute("aria-expanded")).toBe("false");

    // Reopen and test pointer-down selection prior to blur
    act(() => {
      destinationInput.focus();
      setNativeInputValue(destinationInput, "Hamb");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    const destListboxId = destinationInput.getAttribute("aria-controls")!;
    const destOption = container.querySelectorAll<HTMLElement>(
      `#${CSS.escape(destListboxId)} [role="option"]`,
    )[1]!;

    const pointerDownEvent = new Event("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      destOption.dispatchEvent(pointerDownEvent);
      destinationInput.dispatchEvent(new FocusEvent("blur"));
    });
    expect(pointerDownEvent.defaultPrevented).toBe(true);
    expect(destinationInput.value).toBe("Hamburg");
    expect(destinationInput.getAttribute("aria-expanded")).toBe("false");
  });

  it("clears bound coordinates on text edit after selection, supports swap and clear controls, and validates all invalid states inline with role='alert' and aria links", async () => {
    vi.useFakeTimers();

    const tripBodies: TripPlanRequest[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        const q = url.searchParams.get("q");
        if (q?.startsWith("Mün")) {
          return jsonResponse([MUNICH_SUGGESTION]);
        }
        return jsonResponse([HAMBURG_SUGGESTION]);
      }
      if (url.pathname === "/api/trip") {
        tripBodies.push(JSON.parse(String(init?.body)) as TripPlanRequest);
        return jsonResponse(SAMPLE_TRIP_RESPONSE);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    )!;
    const destinationInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Destination"]',
    )!;
    const departureInput = container.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const submitBtn = () => getButtonByText(container, "Plan trip")!;

    // 1. Submitting empty form blocks POST /api/trip and displays originRequired + destinationRequired alerts
    act(() => {
      submitBtn().click();
    });
    expect(tripBodies).toHaveLength(0);
    expect(originInput.getAttribute("aria-invalid")).toBe("true");
    expect(destinationInput.getAttribute("aria-invalid")).toBe("true");
    const originErrId = originInput.getAttribute("aria-describedby")!;
    const destErrId = destinationInput.getAttribute("aria-describedby")!;
    expect(container.querySelector(`#${CSS.escape(originErrId)}`)?.getAttribute("role")).toBe(
      "alert",
    );
    expect(container.querySelector(`#${CSS.escape(originErrId)}`)?.textContent).toBe(
      "Select an origin in Germany.",
    );
    expect(container.querySelector(`#${CSS.escape(destErrId)}`)?.textContent).toBe(
      "Select a destination in Germany.",
    );

    // Toggling to DE immediately translates active validation alerts without losing draft state
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(container.querySelector(`#${CSS.escape(originErrId)}`)?.textContent).toBe(
      "Bitte einen Startort in Deutschland wählen.",
    );
    expect(container.querySelector(`#${CSS.escape(destErrId)}`)?.textContent).toBe(
      "Bitte einen Zielort in Deutschland wählen.",
    );

    // Switch back to EN
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });

    // Helper to pick a suggestion in a combobox
    const selectPlace = async (input: HTMLInputElement, query: string) => {
      act(() => {
        setNativeInputValue(input, query);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      const lbId = input.getAttribute("aria-controls")!;
      const option = container.querySelector<HTMLElement>(`#${CSS.escape(lbId)} [role="option"]`)!;
      act(() => {
        option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      });
    };

    // 2. Identical Origin and Destination coordinates blocked with sameOriginDestination
    await selectPlace(originInput, "Mün");
    await selectPlace(destinationInput, "Mün");
    act(() => {
      submitBtn().click();
    });
    expect(tripBodies).toHaveLength(0);
    expect(destinationInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      container.querySelector(`#${CSS.escape(destinationInput.getAttribute("aria-describedby")!)}`)
        ?.textContent,
    ).toBe("Origin and destination must be different places.");

    // 3. Pick Hamburg as Destination, then edit Origin text -> invalidates bound Origin coordinates
    await selectPlace(destinationInput, "Ham");
    act(() => {
      setNativeInputValue(originInput, "München, Bayer");
    });
    act(() => {
      submitBtn().click();
    });
    expect(tripBodies).toHaveLength(0);
    expect(originInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      container.querySelector(`#${CSS.escape(originInput.getAttribute("aria-describedby")!)}`)
        ?.textContent,
    ).toBe("Select an origin in Germany.");

    // 4. Re-select Munich, test clear button on Origin
    await selectPlace(originInput, "Mün");
    const originClearBtn = originInput.parentElement?.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear field"]',
    );
    expect(originClearBtn).not.toBeNull();
    act(() => {
      originClearBtn!.click();
    });
    expect(originInput.value).toBe("");
    expect(originInput.parentElement?.querySelector('button[aria-label="Clear field"]')).toBeNull();

    // 5. Re-select Munich, clear departure -> blocks submit with departureRequired, then click "Now"
    await selectPlace(originInput, "Mün");
    act(() => {
      setNativeInputValue(departureInput, "");
    });
    act(() => {
      submitBtn().click();
    });
    expect(tripBodies).toHaveLength(0);
    expect(departureInput.getAttribute("aria-invalid")).toBe("true");
    const depErrId = departureInput.getAttribute("aria-describedby")!;
    expect(container.querySelector(`#${CSS.escape(depErrId)}`)?.textContent).toBe(
      "Choose a valid departure date and time.",
    );

    const nowButton = getButtonByText(container, "Now")!;
    act(() => {
      nowButton.click();
    });
    expect(localDateTimeToIso(departureInput.value)).not.toBeNull();
    expect(departureInput.getAttribute("aria-invalid")).toBeNull();

    // 6. Click Swap button -> exchanges both display labels and bound coordinates
    const swapBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Swap origin and destination"]',
    )!;
    act(() => {
      swapBtn.click();
    });
    expect(originInput.value).toBe("Hamburg");
    expect(destinationInput.value).toBe("München, Bayern");

    // 7. Submit swapped route -> sends Hamburg as origin and Munich as destination
    await act(async () => {
      submitBtn().click();
      await Promise.resolve();
    });
    expect(tripBodies).toHaveLength(1);
    expect(tripBodies[0]?.origin).toEqual(HAMBURG_SUGGESTION.point);
    expect(tripBodies[0]?.destination).toEqual(MUNICH_SUGGESTION.point);
    expect(tripBodies[0]?.vehicleType).toBe("e10");
    expect(localDateTimeToIso(departureInput.value)).toBe(tripBodies[0]?.departureIso);
  });

  it("supports accessible vehicle radiogroup pills preserved across EN/DE, mode switches, and mobile view toggles, and submits selected vehicle", async () => {
    const tripBodies: TripPlanRequest[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/trip") {
        tripBodies.push(JSON.parse(String(init?.body)) as TripPlanRequest);
        return jsonResponse(SAMPLE_TRIP_RESPONSE);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const radioGroup = container.querySelector('[role="radiogroup"]');
    expect(radioGroup).not.toBeNull();
    const radios = Array.from(radioGroup!.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(radios).toHaveLength(4);
    expect(radios.map((r) => r.textContent?.trim())).toEqual(["E10", "E5", "Diesel", "EV"]);
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");

    // Keyboard End jumps to EV and selects it
    act(() => {
      radios[0]?.focus();
      radios[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[3]);

    // Switch to DE -> label becomes "Elektro (EV)" and stays selected
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(radios[3]?.textContent?.trim()).toBe("Elektro (EV)");
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Switch mode to Corridor Explorer and back -> EV preserved
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    act(() => {
      tabs[1]?.click();
    });
    act(() => {
      tabs[0]?.click();
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Toggle mobile Map -> List -> EV preserved
    const mapBtn = getButtonByText(container, "Karte")!;
    const listBtn = getButtonByText(container, "Liste")!;
    act(() => {
      mapBtn.click();
    });
    act(() => {
      listBtn.click();
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Trigger preset -> sends vehicleType: "ev"
    await act(async () => {
      getButtonByText(container, "München → Hamburg")!.click();
      await Promise.resolve();
    });
    expect(tripBodies).toHaveLength(1);
    expect(tripBodies[0]?.vehicleType).toBe("ev");
  });

  it("launches all 3 German route presets with fallback departure time, clears prior errors, updates results, and cancels superseded requests cleanly", async () => {
    const deferreds: Array<ReturnType<typeof createDeferred<Response>>> = [];
    const signals: Array<AbortSignal | undefined> = [];
    const tripBodies: TripPlanRequest[] = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/trip") {
        signals.push(init?.signal ?? undefined);
        tripBodies.push(JSON.parse(String(init?.body)) as TripPlanRequest);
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

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    )!;
    const destinationInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Destination"]',
    )!;
    const departureInput = container.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;

    // Trigger validation errors & empty departure before clicking preset #1
    act(() => {
      setNativeInputValue(departureInput, "");
      getButtonByText(container, "Plan trip")!.click();
    });
    expect(container.querySelectorAll('[role="alert"]').length).toBeGreaterThan(0);

    // 1. Click München → Hamburg (while departure was empty -> auto-populates valid departure, clears validation errors)
    act(() => {
      getButtonByText(container, "München → Hamburg")!.click();
    });
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(originInput.value).toBe(GERMAN_ROUTE_PRESETS[0]!.origin.label);
    expect(destinationInput.value).toBe(GERMAN_ROUTE_PRESETS[0]!.destination.label);
    expect(localDateTimeToIso(departureInput.value)).not.toBeNull();
    expect(tripBodies).toHaveLength(1);
    expect(tripBodies[0]?.origin).toEqual(GERMAN_ROUTE_PRESETS[0]!.origin.point);
    expect(tripBodies[0]?.destination).toEqual(GERMAN_ROUTE_PRESETS[0]!.destination.point);

    // Primary CTA pill shows localized loading state while in flight
    const ctaBtn = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(ctaBtn.textContent?.trim()).toBe("Planning trip…");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("true");

    // 2. While #1 is still in flight, click Frankfurt → Köln -> aborts #1 cleanly without surfacing an error banner
    await act(async () => {
      getButtonByText(container, "Frankfurt → Köln")!.click();
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(container.querySelector('[aria-label="Trip results"] [role="alert"]')).toBeNull();
    expect(originInput.value).toBe(GERMAN_ROUTE_PRESETS[1]!.origin.label);
    expect(destinationInput.value).toBe(GERMAN_ROUTE_PRESETS[1]!.destination.label);
    expect(tripBodies[1]?.origin).toEqual(GERMAN_ROUTE_PRESETS[1]!.origin.point);
    expect(tripBodies[1]?.destination).toEqual(GERMAN_ROUTE_PRESETS[1]!.destination.point);

    // Resolve #2 -> results update with TripPlanResponse
    await act(async () => {
      deferreds[1]!.resolve(jsonResponse(SAMPLE_TRIP_RESPONSE));
      await Promise.resolve();
    });
    expect(ctaBtn.textContent?.trim()).toBe("Plan trip");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("false");
    const resultsText = container.querySelector('[aria-label="Trip results"]')?.textContent ?? "";
    expect(resultsText).toContain("775 km");
    expect(resultsText).toContain("A9, A7");

    // 3. Click Berlin → München preset
    act(() => {
      getButtonByText(container, "Berlin → München")!.click();
    });
    expect(originInput.value).toBe(GERMAN_ROUTE_PRESETS[2]!.origin.label);
    expect(destinationInput.value).toBe(GERMAN_ROUTE_PRESETS[2]!.destination.label);
    expect(tripBodies[2]?.origin).toEqual(GERMAN_ROUTE_PRESETS[2]!.origin.point);
    expect(tripBodies[2]?.destination).toEqual(GERMAN_ROUTE_PRESETS[2]!.destination.point);

    await act(async () => {
      deferreds[2]!.resolve(jsonResponse(SAMPLE_TRIP_RESPONSE));
      await Promise.resolve();
    });
  });

  it("maps non-2xx ApiErrorResponse codes and network failures to localized EN/DE errors while preserving entered form fields", async () => {
    type MockCase = {
      readonly response: () => Promise<Response>;
      readonly expectedEn: string;
      readonly expectedDe: string;
    };

    const cases: readonly MockCase[] = [
      {
        response: async () =>
          jsonResponse(
            { error: { code: "ROUTE_NOT_FOUND", message: "No route" } },
            { status: 404 },
          ),
        expectedEn: "No driving route could be calculated between these points.",
        expectedDe: "Zwischen diesen Punkten konnte keine Fahrroute berechnet werden.",
      },
      {
        response: async () =>
          jsonResponse(
            { error: { code: "UPSTREAM_UNAVAILABLE", message: "OSRM down" } },
            { status: 503 },
          ),
        expectedEn: "Routing service is temporarily unavailable. Please try again.",
        expectedDe: "Der Routing-Dienst ist vorübergehend nicht erreichbar.",
      },
      {
        response: async () =>
          jsonResponse({ error: { code: "GEOCODE_EMPTY", message: "No places" } }, { status: 400 }),
        expectedEn: "No matching locations were found in Germany.",
        expectedDe: "Keine passenden Orte in Deutschland gefunden.",
      },
      {
        response: async () =>
          jsonResponse({ error: { code: "INTERNAL_ERROR", message: "Boom" } }, { status: 500 }),
        expectedEn: "Unable to plan this trip right now. Please try again.",
        expectedDe: "Diese Route kann derzeit nicht geplant werden. Bitte erneut versuchen.",
      },
      {
        response: async () => {
          throw new TypeError("Failed to fetch");
        },
        expectedEn: "Unable to plan this trip right now. Please try again.",
        expectedDe: "Diese Route kann derzeit nicht geplant werden. Bitte erneut versuchen.",
      },
    ];

    let activeCase: MockCase = cases[0]!;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(() => activeCase.response());
    vi.stubGlobal("fetch", fetchMock);

    renderApp();

    const originInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Origin"]',
    )!;
    const destinationInput = container.querySelector<HTMLInputElement>(
      'input[role="combobox"][aria-label="Destination"]',
    )!;

    for (const testCase of cases) {
      activeCase = testCase;

      // Test in EN
      await act(async () => {
        getButtonByText(container, "München → Hamburg")!.click();
        await Promise.resolve();
      });

      const enAlert = container.querySelector('[aria-label="Trip results"] [role="alert"]');
      expect(enAlert?.textContent).toContain(testCase.expectedEn);
      expect(originInput.value).toBe("München, Bayern");
      expect(destinationInput.value).toBe("Hamburg");

      // Switch to DE and re-submit preserving form fields
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await Promise.resolve();
      });

      const deAlert = container.querySelector('[aria-label="Routenergebnisse"] [role="alert"]');
      expect(deAlert?.textContent).toContain(testCase.expectedDe);
      expect(originInput.value).toBe("München, Bayern");
      expect(destinationInput.value).toBe("Hamburg");

      // Switch back to EN for next iteration
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
          ?.click();
      });
    }
  });
});
