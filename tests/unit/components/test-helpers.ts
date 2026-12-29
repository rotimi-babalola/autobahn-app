import { act, createElement, type ReactElement } from "react";
import { createRoot, hydrateRoot, type HydrationOptions, type Root } from "react-dom/client";
import { vi } from "vitest";
import type { AppShellSlotProps } from "@/components/AppShell";
import { resetAppShellHandoff } from "@/components/app-shell-handoff";
import { resetSavedTripsStore } from "@/components/useSavedTrips";
import { LOCALE_COOKIE_NAME } from "@/i18n";
import { I18nProvider } from "@/i18n/provider";
import { createEmptyAutobahnFeed } from "@/modules/autobahn-feed/types";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanResponse } from "@/types/trip-plan";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

export const MUNICH_SUGGESTION: PlaceSuggestion = {
  label: "München, Bayern",
  city: "München",
  state: "BY",
  point: { lat: 48.1351, lon: 11.582 },
};

export const HAMBURG_SUGGESTION: PlaceSuggestion = {
  label: "Hamburg",
  city: "Hamburg",
  state: "HH",
  point: { lat: 53.5511, lon: 9.9937 },
};

export const BERLIN_SUGGESTION: PlaceSuggestion = {
  label: "Berlin",
  city: "Berlin",
  state: "BE",
  point: { lat: 52.52, lon: 13.405 },
};

export function createSampleTripResponse(
  overrides: Partial<TripPlanResponse> = {},
): TripPlanResponse {
  return {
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
    autobahn: createEmptyAutobahnFeed({ roadsQueried: ["A9", "A7"] }),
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
    ...overrides,
  };
}

export function createSampleCorridorResponse(
  overrides: Partial<TripPlanResponse> = {},
): TripPlanResponse {
  return createSampleTripResponse({
    route: {
      mode: "corridor",
      departureIso: "2026-11-15T14:30:00Z",
      distanceKm: 0,
      durationMinutes: 0,
      geometry: [],
      autobahnIds: ["A3"],
      waypoints: [],
      statesCrossed: [],
    },
    autobahn: {
      roadsQueried: ["A3"],
      closures: [
        {
          id: "cl-1",
          roadId: "A3",
          kind: "closure",
          title: "Overnight closure",
          description: [],
          point: { lat: 50.1, lon: 8.7 },
          isBlocked: true,
        },
      ],
      roadworks: [
        {
          id: "rw-1",
          roadId: "A3",
          kind: "roadwork",
          title: "Bridge repair",
          description: [],
          point: { lat: 49.9, lon: 9.2 },
          isBlocked: false,
        },
        {
          id: "rw-2",
          roadId: "A3",
          kind: "roadwork",
          title: "Resurfacing",
          description: [],
          point: { lat: 49.8, lon: 9.5 },
          isBlocked: false,
        },
      ],
      warnings: [
        {
          id: "wa-1",
          roadId: "A3",
          kind: "warning",
          title: "Congestion",
          description: [],
          point: { lat: 49.85, lon: 9.4 },
          isBlocked: false,
        },
        {
          id: "wa-2",
          roadId: "A3",
          kind: "warning",
          title: "Debris",
          description: [],
          point: { lat: 49.82, lon: 9.6 },
          isBlocked: false,
        },
        {
          id: "wa-3",
          roadId: "A3",
          kind: "warning",
          title: "Stalled car",
          description: [],
          point: { lat: 49.81, lon: 9.7 },
          isBlocked: false,
        },
      ],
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
        reasons: ["closures_active", "warnings_active"],
      },
      degradedSources: [],
    },
    ...overrides,
  });
}

export function createMapFocusProbe(testId = "map-focus-probe") {
  const observed: { mapSlot: AppShellSlotProps | null } = { mapSlot: null };
  const renderMap = (props: AppShellSlotProps) => {
    observed.mapSlot = props;
    return createElement(
      "output",
      { "data-testid": testId },
      props.focusedItem ? `${props.focusedItem.kind}:${props.focusedItem.id}` : "none",
    );
  };
  return { observed, renderMap };
}

export function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function setNativeSelectValue(select: HTMLSelectElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  descriptor?.set?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

export function getButtonByText(container: HTMLElement, text: string): HTMLButtonElement | null {
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
  return buttons.find((button) => button.textContent?.trim() === text) ?? null;
}

export function getInputByLabel(
  container: HTMLElement,
  labelText: string,
): HTMLInputElement | null {
  const labels = Array.from(container.querySelectorAll<HTMLLabelElement>("label"));
  const matchingLabel = labels.find((label) => label.textContent?.trim() === labelText);
  if (!matchingLabel?.htmlFor) {
    return null;
  }
  return container.querySelector<HTMLInputElement>(`#${CSS.escape(matchingLabel.htmlFor)}`);
}

export interface ComponentTestHarness {
  readonly container: HTMLDivElement;
  setup(): void;
  teardown(): void;
  render(element: ReactElement): void;
  hydrate(element: ReactElement, options?: HydrationOptions): void;
  unmount(): void;
}

export function createComponentTestHarness(): ComponentTestHarness {
  let currentContainer: HTMLDivElement | null = null;
  let activeRoot: Root | null = null;

  const unmount = () => {
    if (activeRoot) {
      act(() => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
  };

  return {
    get container(): HTMLDivElement {
      if (!currentContainer) {
        throw new Error("Test harness container accessed before setup().");
      }
      return currentContainer;
    },
    setup() {
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
      window.localStorage.clear();
      document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
      resetAppShellHandoff();
      resetSavedTripsStore();
      window.history.replaceState(null, "", "/");
      document.documentElement.lang = "en";
      currentContainer = document.createElement("div");
      document.body.appendChild(currentContainer);
    },
    teardown() {
      vi.useRealTimers();
      unmount();
      currentContainer?.remove();
      currentContainer = null;
      window.localStorage.clear();
      document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
      resetAppShellHandoff();
      resetSavedTripsStore();
      window.history.replaceState(null, "", "/");
      document.documentElement.lang = "en";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    },
    render(element: ReactElement) {
      const target = currentContainer;
      if (!target) {
        throw new Error("Test harness render() called before setup().");
      }
      act(() => {
        activeRoot = createRoot(target);
        activeRoot.render(createElement(I18nProvider, null, element));
      });
    },
    hydrate(element: ReactElement, options?: HydrationOptions) {
      const target = currentContainer;
      if (!target) {
        throw new Error("Test harness hydrate() called before setup().");
      }
      act(() => {
        activeRoot = hydrateRoot(target, element, options);
      });
    },
    unmount,
  };
}
