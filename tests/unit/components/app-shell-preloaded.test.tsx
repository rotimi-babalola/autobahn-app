// @vitest-environment happy-dom
import Link from "next/link";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/AppHeader";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createSampleCorridorResponse,
  createSampleTripResponse,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
} from "./test-helpers";

const mockedPathname = vi.hoisted(() => ({ current: "/en" }));

vi.mock("next/navigation", () => ({
  usePathname: () => mockedPathname.current,
}));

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
});

const SAMPLE_CORRIDOR_PLAN: TripPlanResponse = createSampleCorridorResponse();

describe("AppHeader home link and AppShell preloaded ISR hydration (#135)", () => {
  const harness = createComponentTestHarness();
  let container: HTMLDivElement;

  beforeEach(() => {
    mockedPathname.current = "/en";
    harness.setup();
    container = harness.container;
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders the AppHeader brand mark as a crawlable /[locale] home link with h1 by default and switches to a non-heading element when brandAsHeading is false", () => {
    harness.render(<AppHeader />);

    const header = container.querySelector("header");
    expect(header).not.toBeNull();

    const homeH1s = header?.querySelectorAll("h1") ?? [];
    expect(homeH1s).toHaveLength(1);
    expect(homeH1s[0]?.textContent).toBe("Bahnblick");
    expect(homeH1s[0]?.className).toContain("flex");
    expect(homeH1s[0]?.className).toContain("items-center");

    const enLink = header?.querySelector<HTMLAnchorElement>('a[href="/en"]');
    expect(enLink).not.toBeNull();
    expect(enLink?.textContent).toBe("Bahnblick");
    expect(enLink?.className).toContain("min-h-[44px]");
    expect(enLink?.className).toContain("min-w-[44px]");
    expect(homeH1s[0]?.contains(enLink!)).toBe(true);

    // Compact crawlable Autobahn directory link in visible navigation chrome
    const enNav = header?.querySelector<HTMLElement>('nav[aria-label="Primary navigation"]');
    expect(enNav).not.toBeNull();
    const enDirectoryLink = enNav?.querySelector<HTMLAnchorElement>('a[href="/en/autobahn"]');
    expect(enDirectoryLink).not.toBeNull();
    expect(enDirectoryLink?.textContent?.trim()).toBe("Autobahnen");
    expect(enDirectoryLink?.getAttribute("aria-current")).toBeNull();
    expect(enDirectoryLink?.className).toContain("min-h-[44px]");
    expect(enDirectoryLink?.className).toContain("min-w-[44px]");

    // Switching to German updates both brand and directory links to /de and /de/autobahn
    act(() => {
      header
        ?.querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deLink = header?.querySelector<HTMLAnchorElement>('a[href="/de"]');
    expect(deLink).not.toBeNull();
    expect(deLink?.textContent).toBe("Bahnblick");
    const deDirectoryLink = header?.querySelector<HTMLAnchorElement>('a[href="/de/autobahn"]');
    expect(deDirectoryLink).not.toBeNull();
    expect(deDirectoryLink?.textContent?.trim()).toBe("Autobahnen");

    // Child pages that supply their own <h1> render the brand mark as a non-heading element
    // and mark the directory link aria-current="page" on /[locale]/autobahn
    mockedPathname.current = "/de/autobahn";
    harness.unmount();
    harness.render(<AppHeader brandAsHeading={false} />);

    const subpageHeader = container.querySelector("header");
    expect(subpageHeader?.querySelectorAll("h1")).toHaveLength(0);
    const subpageLink = subpageHeader?.querySelector<HTMLAnchorElement>('a[href="/de"]');
    expect(subpageLink).not.toBeNull();
    expect(subpageLink?.textContent).toBe("Bahnblick");
    expect(subpageLink?.className).toContain("min-h-[44px]");
    expect(subpageLink?.className).toContain("min-w-[44px]");
    const activeDirectoryLink =
      subpageHeader?.querySelector<HTMLAnchorElement>('a[href="/de/autobahn"]');
    expect(activeDirectoryLink?.getAttribute("aria-current")).toBe("page");
  });

  it("renders optional pageHeader with a single semantic h1 and breadcrumb slot above planning controls, and hydrates preloaded corridor and trip states with zero mismatches", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 1. Preloaded Corridor page state in DE
    const corridorElement = (
      <I18nProvider initialLocale="de">
        <AppShell
          initialMode="corridor"
          initialVehicleType="e10"
          initialCorridorDraft={{ roadId: "A3" }}
          initialRoads={["A1", "A3", "A7"]}
          initialRequestState={{ status: "ready", plan: SAMPLE_CORRIDOR_PLAN }}
          pageHeader={{
            title: "A3 Live-Bedingungen",
            subtitle: "Aktuelle Sperrungen, Baustellen und Wetter entlang der A3.",
            breadcrumb: (
              <nav aria-label="Breadcrumb">
                <Link
                  href="/de/autobahn"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center"
                >
                  Alle Autobahnen
                </Link>
              </nav>
            ),
          }}
        />
      </I18nProvider>
    );

    const corridorSsrHtml = renderToString(corridorElement);
    expect(corridorSsrHtml).toContain("A3 Live-Bedingungen");
    expect(corridorSsrHtml).toContain("Alle Autobahnen");
    expect(corridorSsrHtml).toContain('href="/de"');
    expect(fetchSpy).not.toHaveBeenCalled();

    container.innerHTML = corridorSsrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(corridorElement, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Exactly one <h1> on the page, located inside the page-context header (not in <header>)
    const corridorH1s = container.querySelectorAll("h1");
    expect(corridorH1s).toHaveLength(1);
    expect(corridorH1s[0]?.textContent).toBe("A3 Live-Bedingungen");
    expect(container.querySelector("header h1")).toBeNull();
    expect(container.querySelector('header a[href="/de"]')?.textContent).toBe("Bahnblick");

    const pageHeaderEl = container.querySelector<HTMLElement>('[data-page-context-header="true"]');
    const modeTablist = container.querySelector<HTMLElement>('[role="tablist"]');
    expect(pageHeaderEl).not.toBeNull();
    expect(modeTablist).not.toBeNull();
    expect(
      Boolean(
        pageHeaderEl!.compareDocumentPosition(modeTablist!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(pageHeaderEl?.querySelector('a[href="/de/autobahn"]')?.textContent).toBe(
      "Alle Autobahnen",
    );
    expect(pageHeaderEl?.textContent).toContain(
      "Aktuelle Sperrungen, Baustellen und Wetter entlang der A3.",
    );

    // 2. Preloaded Trip Planner page state in EN
    harness.unmount();
    container.innerHTML = "";
    fetchSpy.mockClear();
    consoleErrorSpy.mockClear();
    onRecoverableError.mockClear();

    const tripElement = (
      <I18nProvider initialLocale="en">
        <AppShell
          initialMode="trip"
          initialVehicleType="e10"
          initialTripDraft={{
            originText: MUNICH_SUGGESTION.label,
            originSuggestion: MUNICH_SUGGESTION,
            destinationText: HAMBURG_SUGGESTION.label,
            destinationSuggestion: HAMBURG_SUGGESTION,
          }}
          initialRequestState={{ status: "ready", plan: SAMPLE_TRIP_PLAN }}
          pageHeader={{
            title: "Munich to Hamburg Autobahn Conditions",
            breadcrumb: (
              <nav aria-label="Breadcrumb">
                <Link
                  href="/en/autobahn"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center"
                >
                  All Autobahnen
                </Link>
              </nav>
            ),
          }}
        />
      </I18nProvider>
    );

    const tripSsrHtml = renderToString(tripElement);
    expect(tripSsrHtml).toContain("Munich to Hamburg Autobahn Conditions");
    expect(tripSsrHtml).toContain(MUNICH_SUGGESTION.label);
    expect(tripSsrHtml).toContain(HAMBURG_SUGGESTION.label);
    expect(tripSsrHtml).toContain("118 km");
    expect(fetchSpy).not.toHaveBeenCalled();

    container.innerHTML = tripSsrHtml;
    harness.hydrate(tripElement, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const tripH1s = container.querySelectorAll("h1");
    expect(tripH1s).toHaveLength(1);
    expect(tripH1s[0]?.textContent).toBe("Munich to Hamburg Autobahn Conditions");
    expect(container.querySelector("header h1")).toBeNull();
    expect(container.querySelector('header a[href="/en"]')?.textContent).toBe("Bahnblick");

    const originInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="Start city, address, or postcode"]',
    );
    const destInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="Destination city, address, or postcode"]',
    );
    expect(originInput?.value).toBe(MUNICH_SUGGESTION.label);
    expect(destInput?.value).toBe(HAMBURG_SUGGESTION.label);
  });
});
