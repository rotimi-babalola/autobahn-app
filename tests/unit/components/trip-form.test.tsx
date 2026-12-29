// @vitest-environment happy-dom
import { act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { LOCALE_STORAGE_KEY } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { GERMAN_ROUTE_PRESETS } from "@/lib/trip-presets";
import type { TripPlanRequest } from "@/types/trip-plan";
import { getRequestUrl, jsonResponse } from "../helpers/http";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  getButtonByText,
  getInputByLabel,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
  setNativeInputValue,
} from "./test-helpers";

const mockedPathname = vi.hoisted(() => ({ current: "/en" }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockedPathname.current,
}));

describe("TripPlannerForm, VehicleSelector, DeparturePicker & Presets (#70)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    mockedPathname.current = "/en";
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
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

    harness.container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();

    const departureInput = harness.container.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    );
    expect(departureInput).not.toBeNull();
    expect(departureInput?.value).toBeTruthy();
    expect(localDateTimeToIso(departureInput!.value)).not.toBeNull();
    expect(harness.container.textContent).toContain("Route planen");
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
        return jsonResponse(createSampleTripResponse());
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);

    const originInput = getInputByLabel(harness.container, "Origin")!;
    const destinationInput = getInputByLabel(harness.container, "Destination")!;
    const departureInput = harness.container.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    const submitBtn = () => getButtonByText(harness.container, "Plan trip")!;

    // 1. Empty form blocks POST /api/trip and displays originRequired + destinationRequired alerts
    act(() => {
      submitBtn().click();
    });
    expect(tripBodies).toHaveLength(0);
    expect(originInput.getAttribute("aria-invalid")).toBe("true");
    expect(destinationInput.getAttribute("aria-invalid")).toBe("true");
    const originErrId = originInput.getAttribute("aria-describedby")!;
    const destErrId = destinationInput.getAttribute("aria-describedby")!;
    expect(
      harness.container.querySelector(`#${CSS.escape(originErrId)}`)?.getAttribute("role"),
    ).toBe("alert");
    expect(harness.container.querySelector(`#${CSS.escape(originErrId)}`)?.textContent).toBe(
      "Select an origin in Germany.",
    );
    expect(harness.container.querySelector(`#${CSS.escape(destErrId)}`)?.textContent).toBe(
      "Select a destination in Germany.",
    );

    // Toggling to DE immediately translates active validation alerts
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(harness.container.querySelector(`#${CSS.escape(originErrId)}`)?.textContent).toBe(
      "Bitte einen Startort in Deutschland wählen.",
    );
    expect(harness.container.querySelector(`#${CSS.escape(destErrId)}`)?.textContent).toBe(
      "Bitte einen Zielort in Deutschland wählen.",
    );

    // Switch back to EN
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });

    const selectPlace = async (input: HTMLInputElement, query: string) => {
      act(() => {
        setNativeInputValue(input, query);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      const lbId = input.getAttribute("aria-controls")!;
      const option = harness.container.querySelector<HTMLElement>(
        `#${CSS.escape(lbId)} [role="option"]`,
      )!;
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
      harness.container.querySelector(
        `#${CSS.escape(destinationInput.getAttribute("aria-describedby")!)}`,
      )?.textContent,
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
      harness.container.querySelector(
        `#${CSS.escape(originInput.getAttribute("aria-describedby")!)}`,
      )?.textContent,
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
    expect(harness.container.querySelector(`#${CSS.escape(depErrId)}`)?.textContent).toBe(
      "Choose a valid departure date and time.",
    );

    const nowButton = getButtonByText(harness.container, "Now")!;
    act(() => {
      nowButton.click();
    });
    expect(localDateTimeToIso(departureInput.value)).not.toBeNull();
    expect(departureInput.getAttribute("aria-invalid")).toBeNull();

    // 6. Click Swap button -> exchanges both display labels and bound coordinates
    const swapBtn = harness.container.querySelector<HTMLButtonElement>(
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

  it("supports full VehicleSelector keyboard navigation matrix, modifier pass-through, and state preservation across EN/DE, mode, and mobile toggles", async () => {
    const tripBodies: TripPlanRequest[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/trip") {
        tripBodies.push(JSON.parse(String(init?.body)) as TripPlanRequest);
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

    const radioGroup = harness.container.querySelector('[role="radiogroup"]');
    expect(radioGroup).not.toBeNull();
    const radios = Array.from(radioGroup!.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    expect(radios).toHaveLength(4);
    expect(radios.map((r) => r.textContent?.trim())).toEqual(["E10", "E5", "Diesel", "EV"]);
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");

    // Modifier keys pass through without changing selection or calling preventDefault
    for (const modifier of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      const event = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
        ...modifier,
      });
      act(() => {
        radios[0]?.focus();
        radios[0]?.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
      expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    }

    // ArrowRight: E10 -> E5
    act(() => {
      radios[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(radios[1]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[1]);

    // ArrowDown: E5 -> Diesel
    act(() => {
      radios[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(radios[2]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[2]);

    // End: Diesel -> EV
    act(() => {
      radios[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[3]);

    // ArrowRight wrap-around: EV -> E10
    act(() => {
      radios[3]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[0]);

    // ArrowLeft wrap-around: E10 -> EV
    act(() => {
      radios[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[3]);

    // ArrowUp: EV -> Diesel
    act(() => {
      radios[3]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(radios[2]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[2]);

    // Home: Diesel -> E10, then End back to EV
    act(() => {
      radios[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[0]);

    act(() => {
      radios[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Switch to DE -> label becomes "Elektro (EV)" and stays selected
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(radios[3]?.textContent?.trim()).toBe("Elektro (EV)");
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Switch mode to Corridor Explorer and back -> EV preserved
    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    act(() => {
      tabs[1]?.click();
    });
    act(() => {
      tabs[0]?.click();
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Toggle mobile Map -> List -> EV preserved
    act(() => {
      getButtonByText(harness.container, "Karte")!.click();
    });
    act(() => {
      getButtonByText(harness.container, "Liste")!.click();
    });
    expect(radios[3]?.getAttribute("aria-checked")).toBe("true");

    // Submit form -> sends vehicleType: "ev"
    await act(async () => {
      harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await Promise.resolve();
    });
    expect(tripBodies).toHaveLength(1);
    expect(tripBodies[0]?.vehicleType).toBe("ev");
  });

  it("renders featured German route presets as crawlable localized links in SSR HTML with >=44px touch targets and aria-current='page' on the active route, while keeping form submission and request cancellation intact", async () => {
    // 1. SSR HTML in EN and DE contains crawlable localized <a href> links and aria-current="page"
    mockedPathname.current = "/en/route/munich-hamburg";
    const enSsrHtml = renderToString(
      <I18nProvider initialLocale="en">
        <AppShell />
      </I18nProvider>,
    );
    expect(enSsrHtml).toContain('href="/en/route/munich-hamburg"');
    expect(enSsrHtml).toContain('href="/en/route/frankfurt-cologne"');
    expect(enSsrHtml).toContain('href="/en/route/berlin-munich"');
    expect(enSsrHtml).toContain('aria-current="page"');

    harness.render(<AppShell />);

    const presetGroup = harness.container.querySelector<HTMLElement>(
      '[role="group"][aria-labelledby]',
    );
    expect(presetGroup).not.toBeNull();
    const presetLinks = Array.from(presetGroup!.querySelectorAll<HTMLAnchorElement>("a[href]"));
    expect(presetLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/en/route/munich-hamburg",
      "/en/route/frankfurt-cologne",
      "/en/route/berlin-munich",
    ]);
    expect(presetLinks.map((link) => link.textContent?.trim())).toEqual([
      "München → Hamburg",
      "Frankfurt → Köln",
      "Berlin → München",
    ]);
    expect(presetLinks[0]?.getAttribute("aria-current")).toBe("page");
    expect(presetLinks[1]?.getAttribute("aria-current")).toBeNull();
    expect(presetLinks[2]?.getAttribute("aria-current")).toBeNull();
    for (const link of presetLinks) {
      expect(link.className).toContain("min-h-[44px]");
      expect(link.className).toContain("min-w-[44px]");
      expect(link.className).toContain("rounded-pill");
    }

    // Switching to DE updates localized preset hrefs to /de/route/* while keeping aria-current="page"
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(presetLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/de/route/munich-hamburg",
      "/de/route/frankfurt-cologne",
      "/de/route/berlin-munich",
    ]);
    expect(presetLinks[0]?.getAttribute("aria-current")).toBe("page");

    // 2. Form submission cancels superseded in-flight trip requests cleanly and updates results
    harness.unmount();
    window.localStorage.clear();
    mockedPathname.current = "/en";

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

    harness.render(
      <AppShell
        initialTripDraft={{
          originText: GERMAN_ROUTE_PRESETS[0]!.origin.label,
          originSuggestion: GERMAN_ROUTE_PRESETS[0]!.origin,
          destinationText: GERMAN_ROUTE_PRESETS[0]!.destination.label,
          destinationSuggestion: GERMAN_ROUTE_PRESETS[0]!.destination,
        }}
      />,
    );

    const ctaBtn = harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    // Submit first trip
    act(() => {
      ctaBtn.click();
    });
    expect(tripBodies).toHaveLength(1);
    expect(tripBodies[0]?.origin).toEqual(GERMAN_ROUTE_PRESETS[0]!.origin.point);
    expect(tripBodies[0]?.destination).toEqual(GERMAN_ROUTE_PRESETS[0]!.destination.point);
    expect(ctaBtn.textContent?.trim()).toBe("Planning trip…");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("true");

    // Swap endpoints and supersede in-flight request
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Swap origin and destination"]')!
        .click();
    });
    await act(async () => {
      ctaBtn.click();
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(
      harness.container.querySelector('[aria-label="Trip results"] [role="alert"]'),
    ).toBeNull();
    expect(tripBodies[1]?.origin).toEqual(GERMAN_ROUTE_PRESETS[0]!.destination.point);
    expect(tripBodies[1]?.destination).toEqual(GERMAN_ROUTE_PRESETS[0]!.origin.point);

    await act(async () => {
      deferreds[1]!.resolve(jsonResponse(createSampleTripResponse()));
      await Promise.resolve();
    });
    expect(ctaBtn.textContent?.trim()).toBe("Plan trip");
    expect(ctaBtn.getAttribute("aria-busy")).toBe("false");
    const resultsText =
      harness.container.querySelector('[aria-label="Trip results"]')?.textContent ?? "";
    expect(resultsText).toContain("775 km");
    expect(resultsText).toContain("A9, A7");
  });

  it("maps non-2xx ApiErrorResponse codes, malformed 200 payloads, non-JSON 502s, and network failures to localized EN/DE errors while preserving entered form fields", async () => {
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
        response: async () => new Response("<html>Bad Gateway</html>", { status: 502 }),
        expectedEn: "Unable to plan this trip right now. Please try again.",
        expectedDe: "Diese Route kann derzeit nicht geplant werden. Bitte erneut versuchen.",
      },
      {
        response: async () => jsonResponse({ route: { mode: "trip" } }),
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

    const originInput = getInputByLabel(harness.container, "Origin")!;
    const destinationInput = getInputByLabel(harness.container, "Destination")!;

    for (const testCase of cases) {
      activeCase = testCase;

      await act(async () => {
        harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await Promise.resolve();
      });

      const enAlert = harness.container.querySelector('[aria-label="Trip results"] [role="alert"]');
      expect(enAlert?.textContent).toContain(testCase.expectedEn);
      expect(originInput.value).toBe("München, Bayern");
      expect(destinationInput.value).toBe("Hamburg");

      act(() => {
        harness.container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });
      await act(async () => {
        harness.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await Promise.resolve();
      });

      const deAlert = harness.container.querySelector(
        '[aria-label="Routenergebnisse"] [role="alert"]',
      );
      expect(deAlert?.textContent).toContain(testCase.expectedDe);
      expect(originInput.value).toBe("München, Bayern");
      expect(destinationInput.value).toBe("Hamburg");

      act(() => {
        harness.container
          .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
          ?.click();
      });
    }
  });
});
