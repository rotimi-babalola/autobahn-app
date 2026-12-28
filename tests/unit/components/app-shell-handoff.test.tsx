// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/AppHeader";
import {
  AppShell,
  type AppShellController,
  type AppShellSlotProps,
  type MapFocusTarget,
} from "@/components/AppShell";
import { APP_SHELL_HANDOFF_TTL_MS } from "@/components/app-shell-handoff";
import { LOCALE_COOKIE_NAME, LOCALE_STORAGE_KEY, type Locale } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleCorridorResponse,
  createSampleTripResponse,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
} from "./test-helpers";

const SAMPLE_TRIP_PLAN: TripPlanResponse = createSampleTripResponse({
  route: {
    mode: "trip",
    departureIso: "2026-11-15T14:30:00Z",
    distanceKm: 118,
    durationMinutes: 95,
    geometry: [
      { lat: 50.05, lon: 8.57 },
      { lat: 49.768, lon: 9.94 },
    ],
    autobahnIds: ["A3", "A7"],
    waypoints: [],
    statesCrossed: ["HE", "BY"],
  },
  stops: {
    vehicleType: "ev",
    fuelStops: [],
    evStops: [],
    isDemoPrices: false,
    degradedSources: [],
  },
});

const SAMPLE_CORRIDOR_PLAN: TripPlanResponse = createSampleCorridorResponse();

interface LocalizedShellOptions {
  readonly strictMode?: boolean;
  readonly onLocaleChange?: (nextLocale: Locale) => void;
}

function createLocalizedShellHelper(getContainer: () => HTMLDivElement) {
  let root: Root | null = null;
  const observed: {
    controller: AppShellController | null;
    mapSlot: AppShellSlotProps | null;
  } = {
    controller: null,
    mapSlot: null,
  };

  const unmount = () => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    observed.controller = null;
    observed.mapSlot = null;
  };

  const mount = (locale: Locale, options: LocalizedShellOptions = {}) => {
    unmount();
    const { strictMode = false, onLocaleChange } = options;

    const shell = (
      <I18nProvider initialLocale={locale} onLocaleChange={onLocaleChange}>
        <AppShell
          renderTripPanel={(controller) => {
            observed.controller = controller;
            return (
              <div data-testid="trip-state-probe">
                {`${controller.mode}|${controller.vehicleType}|${controller.departureValue}|${controller.tripDraft.originText}|${controller.tripDraft.destinationText}|${controller.corridorDraft.roadId}`}
              </div>
            );
          }}
          renderCorridorPanel={(controller) => {
            observed.controller = controller;
            return (
              <div data-testid="corridor-state-probe">
                {`${controller.mode}|${controller.vehicleType}|${controller.departureValue}|${controller.corridorDraft.roadId}`}
              </div>
            );
          }}
          renderSavedTripsBar={() => null}
          renderMap={(slotProps) => {
            observed.mapSlot = slotProps;
            return (
              <output data-testid="map-focus-state">
                {slotProps.focusedItem
                  ? `${slotProps.focusedItem.kind}:${slotProps.focusedItem.id}`
                  : "none"}
              </output>
            );
          }}
        />
      </I18nProvider>
    );

    act(() => {
      root = createRoot(getContainer());
      root.render(strictMode ? <StrictMode>{shell}</StrictMode> : shell);
    });
  };

  return { observed, mount, unmount };
}

describe("AppShell locale handoff and authoritative hydration (#127)", () => {
  const harness = createComponentTestHarness();
  let container: HTMLDivElement;
  const shell = createLocalizedShellHelper(() => container);

  beforeEach(() => {
    harness.setup();
    container = harness.container;
  });

  afterEach(() => {
    shell.unmount();
    harness.teardown();
  });

  it("captures transient Trip Planner session state in memory before an in-app locale switch and restores it exactly once across unmount/remount without redundant fetches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const localStorageSetItemSpy = vi.spyOn(window.localStorage, "setItem");
    const sessionStorageSetItemSpy = vi.spyOn(window.sessionStorage, "setItem");
    const onLocaleChange = vi.fn();

    const focusedFuelStop: MapFocusTarget = {
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 49.78, lon: 9.95 },
    };

    shell.mount("en", { onLocaleChange });

    // Populate all transient Trip Planner session fields
    await act(async () => {
      shell.observed.controller?.setVehicleType("ev");
      shell.observed.controller?.setDepartureValue("2026-11-15T14:30");
      shell.observed.controller?.setTripDraft({
        originText: MUNICH_SUGGESTION.label,
        originSuggestion: MUNICH_SUGGESTION,
        destinationText: HAMBURG_SUGGESTION.label,
        destinationSuggestion: HAMBURG_SUGGESTION,
      });
      shell.observed.controller?.setCorridorDraft({ roadId: "A9" });
      await shell.observed.controller?.runPlanRequest("trip", async () => SAMPLE_TRIP_PLAN);
    });

    act(() => {
      shell.observed.mapSlot?.onFocusItem(focusedFuelStop);
      shell.observed.controller?.setMobileView("map");
    });

    expect(container.querySelector('[data-testid="map-focus-state"]')?.textContent).toBe(
      "fuel_stop:fuel-1",
    );
    expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");

    fetchSpy.mockClear();
    localStorageSetItemSpy.mockClear();
    sessionStorageSetItemSpy.mockClear();

    // Trigger in-app locale switch via AppHeader DE button
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(onLocaleChange).toHaveBeenCalledTimes(1);
    expect(onLocaleChange).toHaveBeenCalledWith("de");

    // Handoff must live strictly in JS memory (never written to sessionStorage or extra localStorage keys)
    expect(sessionStorageSetItemSpy).not.toHaveBeenCalled();
    expect(localStorageSetItemSpy).toHaveBeenCalledTimes(1);
    expect(localStorageSetItemSpy).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, "de");

    // Simulate Next.js [locale] route transition: unmount /en and mount /de
    shell.mount("de", { onLocaleChange });

    expect(document.documentElement.lang).toBe("de");
    expect(container.querySelector('[data-testid="trip-state-probe"]')?.textContent).toBe(
      `trip|ev|2026-11-15T14:30|${MUNICH_SUGGESTION.label}|${HAMBURG_SUGGESTION.label}|A9`,
    );
    expect(shell.observed.controller?.tripDraft.originSuggestion).toEqual(MUNICH_SUGGESTION);
    expect(shell.observed.controller?.tripDraft.destinationSuggestion).toEqual(HAMBURG_SUGGESTION);
    expect(shell.observed.controller?.requestState).toEqual({
      status: "ready",
      plan: SAMPLE_TRIP_PLAN,
    });
    expect(container.querySelector('[data-testid="map-focus-state"]')?.textContent).toBe(
      "fuel_stop:fuel-1",
    );
    expect(shell.observed.mapSlot?.focusedItem).toEqual(focusedFuelStop);
    expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");
    expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
      "Routenübersicht",
    );
    expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
      "118 km",
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Subsequent fresh mount without a locale switch (simulating reload) starts with clean defaults
    shell.mount("de", { onLocaleChange });

    expect(shell.observed.controller?.mode).toBe("trip");
    expect(shell.observed.controller?.vehicleType).toBe("e10");
    expect(shell.observed.controller?.tripDraft).toEqual({
      originText: "",
      originSuggestion: null,
      destinationText: "",
      destinationSuggestion: null,
    });
    expect(shell.observed.controller?.corridorDraft).toEqual({ roadId: "" });
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
    expect(shell.observed.mapSlot?.focusedItem).toBeNull();
    expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("list");
    expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
      "Bereit zur Planung",
    );
  });

  it("preserves active Corridor Explorer sessions across StrictMode unmount/remount round-trips (EN -> DE -> EN) and normalizes in-flight loading state on handoff", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onLocaleChange = vi.fn();

    const focusedClosure: MapFocusTarget = {
      kind: "closure",
      id: "cl-1",
      point: { lat: 50.1, lon: 8.7 },
    };

    shell.mount("en", { strictMode: true, onLocaleChange });

    await act(async () => {
      shell.observed.controller?.setMode("corridor");
      shell.observed.controller?.setVehicleType("diesel");
      shell.observed.controller?.setDepartureValue("2026-11-16T08:15");
      shell.observed.controller?.setCorridorDraft({ roadId: "A3" });
      await shell.observed.controller?.runPlanRequest("corridor", async () => SAMPLE_CORRIDOR_PLAN);
    });

    act(() => {
      shell.observed.mapSlot?.onFocusItem(focusedClosure);
      shell.observed.controller?.setMobileView("map");
    });

    fetchSpy.mockClear();

    // Clicking already-active EN is a no-op (does not trigger navigation)
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to English"]')
        ?.click();
    });
    expect(onLocaleChange).not.toHaveBeenCalled();

    // Switch EN -> DE under StrictMode
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    expect(onLocaleChange).toHaveBeenCalledWith("de");

    shell.mount("de", { strictMode: true, onLocaleChange });

    expect(container.querySelector('[data-testid="corridor-state-probe"]')?.textContent).toBe(
      "corridor|diesel|2026-11-16T08:15|A3",
    );
    expect(shell.observed.controller?.requestState).toEqual({
      status: "ready",
      plan: SAMPLE_CORRIDOR_PLAN,
    });
    expect(shell.observed.mapSlot?.focusedItem).toEqual(focusedClosure);
    expect(container.querySelector("aside")?.getAttribute("data-mobile-view")).toBe("map");
    expect(container.querySelector('[aria-label="Routenergebnisse"]')?.textContent).toContain(
      "Korridorübersicht",
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Round-trip DE -> EN preserves Corridor session again
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(onLocaleChange).toHaveBeenCalledWith("en");

    shell.mount("en", { strictMode: true, onLocaleChange });

    expect(container.querySelector('[data-testid="corridor-state-probe"]')?.textContent).toBe(
      "corridor|diesel|2026-11-16T08:15|A3",
    );
    expect(shell.observed.controller?.requestState).toEqual({
      status: "ready",
      plan: SAMPLE_CORRIDOR_PLAN,
    });
    expect(shell.observed.mapSlot?.focusedItem).toEqual(focusedClosure);
    expect(container.querySelector('[aria-label="Trip results"]')?.textContent).toContain(
      "Corridor overview",
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    // Start an in-flight loading request, then switch EN -> DE before it resolves:
    // the remounted shell must normalize loading -> idle and strip focusedItem.
    const pending = createDeferred<TripPlanResponse>();
    act(() => {
      void shell.observed.controller?.runPlanRequest("corridor", () => pending.promise);
    });
    expect(shell.observed.controller?.requestState).toEqual({
      status: "loading",
      requestMode: "corridor",
    });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    shell.mount("de", { strictMode: true, onLocaleChange });

    expect(shell.observed.controller?.mode).toBe("corridor");
    expect(shell.observed.controller?.corridorDraft).toEqual({ roadId: "A3" });
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
    expect(shell.observed.mapSlot?.focusedItem).toBeNull();
  });

  it("expires abandoned handoff records after the transition TTL window so failed navigations never leak stale state", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T12:00:00Z"));
    const onLocaleChange = vi.fn();

    shell.mount("en", { onLocaleChange });

    await act(async () => {
      shell.observed.controller?.setVehicleType("ev");
      shell.observed.controller?.setCorridorDraft({ roadId: "A7" });
      await shell.observed.controller?.runPlanRequest("trip", async () => SAMPLE_TRIP_PLAN);
    });

    // User clicks DE, capturing handoff, but navigation is abandoned/fails
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    shell.unmount();

    // Advance past the transition TTL window before the user later visits /de
    vi.advanceTimersByTime(APP_SHELL_HANDOFF_TTL_MS + 1);

    shell.mount("de", { onLocaleChange });

    expect(shell.observed.controller?.vehicleType).toBe("e10");
    expect(shell.observed.controller?.corridorDraft).toEqual({ roadId: "" });
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
  });

  it("discards stale handoff records when a different locale mounts instead of the captured target", async () => {
    const onLocaleChange = vi.fn();

    shell.mount("en", { onLocaleChange });

    await act(async () => {
      shell.observed.controller?.setVehicleType("diesel");
      shell.observed.controller?.setCorridorDraft({ roadId: "A8" });
      await shell.observed.controller?.runPlanRequest("trip", async () => SAMPLE_TRIP_PLAN);
    });

    // Capture handoff targeting "de"
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    // Instead of mounting "de", mount "en" (e.g. failed navigation or back to /en)
    shell.mount("en", { onLocaleChange });
    expect(shell.observed.controller?.vehicleType).toBe("e10");
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });

    // Mounting "de" afterwards must NOT resurrect the discarded handoff
    shell.mount("de", { onLocaleChange });
    expect(shell.observed.controller?.vehicleType).toBe("e10");
    expect(shell.observed.controller?.corridorDraft).toEqual({ roadId: "" });
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
  });

  it("clears captured handoff immediately after an in-place locale switch (when onLocaleChange is omitted)", async () => {
    shell.mount("en");

    await act(async () => {
      shell.observed.controller?.setVehicleType("ev");
      shell.observed.controller?.setCorridorDraft({ roadId: "A5" });
      await shell.observed.controller?.runPlanRequest("trip", async () => SAMPLE_TRIP_PLAN);
    });

    // Without onLocaleChange, AppShell updates locale in place without unmounting
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(document.documentElement.lang).toBe("de");
    expect(shell.observed.controller?.vehicleType).toBe("ev");
    expect(shell.observed.controller?.requestState).toEqual({
      status: "ready",
      plan: SAMPLE_TRIP_PLAN,
    });

    // A subsequent fresh mount of /de immediately after must NOT restore the already-handled switch
    shell.mount("de");
    expect(shell.observed.controller?.vehicleType).toBe("e10");
    expect(shell.observed.controller?.corridorDraft).toEqual({ roadId: "" });
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
  });

  it("normalizes error requestState to idle and strips focusedItem on locale handoff while preserving drafts", async () => {
    const onLocaleChange = vi.fn();

    shell.mount("en", { onLocaleChange });

    // First achieve a ready state with focused item, then trigger an error request
    await act(async () => {
      shell.observed.controller?.setVehicleType("e5");
      shell.observed.controller?.setTripDraft({
        originText: MUNICH_SUGGESTION.label,
        originSuggestion: MUNICH_SUGGESTION,
        destinationText: HAMBURG_SUGGESTION.label,
        destinationSuggestion: HAMBURG_SUGGESTION,
      });
      await shell.observed.controller?.runPlanRequest("trip", async () => {
        throw new Error("English error message from /en");
      });
    });

    expect(shell.observed.controller?.requestState).toEqual({
      status: "error",
      error: "English error message from /en",
    });

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    shell.mount("de", { onLocaleChange });

    expect(shell.observed.controller?.vehicleType).toBe("e5");
    expect(shell.observed.controller?.tripDraft.originSuggestion).toEqual(MUNICH_SUGGESTION);
    expect(shell.observed.controller?.tripDraft.destinationSuggestion).toEqual(HAMBURG_SUGGESTION);
    expect(shell.observed.controller?.requestState).toEqual({ status: "idle" });
    expect(shell.observed.mapSlot?.focusedItem).toBeNull();
    expect(container.textContent).not.toContain("English error message from /en");
  });

  it("still persists locale cookie, localStorage, and invokes onLocaleChange even if AppHeader onBeforeLocaleChange throws", () => {
    const onLocaleChange = vi.fn();
    const throwingHook = vi.fn(() => {
      throw new Error("Simulated handoff capture failure");
    });

    let root: Root | null = null;
    act(() => {
      root = createRoot(container);
      root.render(
        <I18nProvider initialLocale="en" onLocaleChange={onLocaleChange}>
          <AppHeader onBeforeLocaleChange={throwingHook} />
        </I18nProvider>,
      );
    });

    try {
      act(() => {
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
          ?.click();
      });

      expect(throwingHook).toHaveBeenCalledTimes(1);
      expect(throwingHook).toHaveBeenCalledWith("de");
      expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
      expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=de`);
      expect(onLocaleChange).toHaveBeenCalledTimes(1);
      expect(onLocaleChange).toHaveBeenCalledWith("de");
    } finally {
      if (root) {
        act(() => {
          root?.unmount();
        });
      }
    }
  });

  it("hydrates AppShell with authoritative initialLocale='de' and zero warnings even when localStorage holds conflicting 'en'", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");

    const element = (
      <I18nProvider initialLocale="de">
        <AppShell />
      </I18nProvider>
    );

    const ssrHtml = renderToString(element);
    expect(ssrHtml).toContain("Bereit zur Planung");
    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(document.documentElement.lang).toBe("de");
    expect(container.textContent).toContain("Bereit zur Planung");
    expect(
      container
        .querySelector('button[aria-label="Sprache auf Deutsch umstellen"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });
});
