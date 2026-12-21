// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { MAX_EV_DESCRIPTION_LINES } from "@/components/StopCardList";
import type { EvStop, FuelStop } from "@/modules/fuel-ev-stops/types";
import {
  createComponentTestHarness,
  createMapFocusProbe,
  createSampleCorridorResponse,
  createSampleTripResponse,
} from "./test-helpers";

function createFuelStop(overrides: Partial<FuelStop> = {}): FuelStop {
  return {
    id: "fuel-1",
    name: "JET Offenbach Südring",
    brand: "JET",
    street: "Südring 14",
    postCode: "63069",
    place: "Offenbach",
    point: { lat: 50.052, lon: 8.765 },
    priceEur: 1.729,
    fuelType: "e10",
    isOpen: true,
    distanceFromRouteKm: 1.4,
    routeProgressKm: 210,
    savingsVsRouteAvgCents: 14,
    ...overrides,
  };
}

function createEvStop(overrides: Partial<EvStop> = {}): EvStop {
  return {
    id: "ev-wuerzburg",
    roadId: "A3",
    title: "Raststätte Würzburg Nord",
    subtitle: "Ionity / EnBW Schnellladepark",
    description: ["Betreiber: EnBW mobility+ AG", "Ladepunkt 1: CCS 300 kW", "   "],
    point: { lat: 49.765, lon: 9.935 },
    maxPowerKw: 300,
    distanceFromRouteKm: 0.3,
    routeProgressKm: 245,
    ...overrides,
  };
}

function clickLinksWithoutNavigating(
  container: HTMLElement,
  links: Array<HTMLAnchorElement | null | undefined>,
) {
  const preventOfflineNavigation = (event: Event) => {
    event.preventDefault();
  };
  container.addEventListener("click", preventOfflineNavigation);
  try {
    act(() => {
      for (const link of links) {
        link?.click();
      }
    });
  } finally {
    container.removeEventListener("click", preventOfflineNavigation);
  }
}

describe("Demo Price Transparency Badge (#79)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    harness.teardown();
  });

  it.each(["e10", "e5", "diesel"] as const)(
    "renders the monochrome role=note badge with setup hint in development when isDemoPrices is true in %s mode",
    (fuelType) => {
      vi.stubEnv("NODE_ENV", "development");
      const demoPlan = createSampleTripResponse({
        stops: {
          vehicleType: fuelType,
          isDemoPrices: true,
          fuelStops: [],
          evStops: [],
          degradedSources: [],
        },
      });

      harness.render(<AppShell initialRequestState={{ status: "ready", plan: demoPlan }} />);

      const badge = harness.container.querySelector<HTMLElement>("[data-demo-prices-badge]");
      expect(badge).not.toBeNull();
      expect(badge?.tagName).toBe("DIV");
      expect(badge?.getAttribute("role")).toBe("note");
      expect(badge?.getAttribute("aria-label")).toBe("Tankerkönig demo prices active");
      expect(badge?.textContent).toContain("Demo prices");
      expect(badge?.textContent).toContain("Tankerkönig demo prices active");
      expect(badge?.textContent).toContain("TANKERKOENIG_API_KEY");
      expect(badge?.textContent).toContain(".env.local");

      // Strict Uber monochrome tokens (no chromatic status classes anywhere inside the badge)
      const pill = badge?.querySelector<HTMLElement>("[data-demo-prices-pill]");
      expect(pill?.textContent?.trim()).toBe("Demo prices");
      expect(pill?.className).toContain("rounded-pill");
      expect(pill?.className).toContain("bg-surface-soft");
      expect(pill?.className).toContain("border-surface-pressed");
      expect(pill?.className).toContain("text-ink");
      expect(pill?.className).toContain("font-medium");
      expect(badge?.innerHTML).not.toMatch(/status-(closure|warning|roadwork|go)/);
      expect(badge?.className).not.toMatch(/status-(closure|warning|roadwork|go)/);
    },
  );

  it.each(["production", "test"] as const)(
    "hides the local TANKERKOENIG_API_KEY setup hint outside development (NODE_ENV=%s)",
    (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      const demoPlan = createSampleTripResponse({
        stops: {
          vehicleType: "e10",
          isDemoPrices: true,
          fuelStops: [],
          evStops: [],
          degradedSources: [],
        },
      });

      harness.render(<AppShell initialRequestState={{ status: "ready", plan: demoPlan }} />);

      const badge = harness.container.querySelector<HTMLElement>("[data-demo-prices-badge]");
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toContain("Demo prices");
      expect(badge?.textContent).toContain("Tankerkönig demo prices active");
      expect(badge?.textContent).toContain("official demo key");
      expect(badge?.textContent).not.toContain("TANKERKOENIG_API_KEY");
      expect(badge?.textContent).not.toContain(".env.local");
    },
  );

  it("omits the Demo Price Transparency Badge when live fuel prices are active", () => {
    const liveFuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: liveFuelPlan }} />);

    expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();
    expect(harness.container.textContent).not.toContain("Demo prices");
    expect(harness.container.textContent).not.toContain("TANKERKOENIG_API_KEY");
  });

  it.each([false, true])("omits the Demo Price badge in EV mode (isDemoPrices=%s)", (isDemo) => {
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: isDemo,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: evPlan }} />);

    expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();
    expect(harness.container.textContent).not.toContain("Demo prices");
    expect(harness.container.textContent).not.toContain("TANKERKOENIG_API_KEY");
  });
});

describe("Fuel Stop Cards (#79)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders route average, distinct brand, formatted price, positive emerald savings, and trip metadata", () => {
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        routeAveragePriceEur: 1.869,
        fuelStops: [createFuelStop({ id: "fuel-savings" })],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: fuelPlan }} />);

    const stopsSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Off-exit fuel stops"]',
    );
    expect(stopsSection).not.toBeNull();
    expect(stopsSection?.textContent).toContain("Off-exit fuel stops");
    expect(stopsSection?.textContent).toContain("E10");
    expect(stopsSection?.textContent).toContain("Route avg 1.869 €/L");
    expect(
      Array.from(stopsSection?.querySelectorAll(".tabular-nums") ?? []).some((el) =>
        el.textContent?.includes("1.869 €/L"),
      ),
    ).toBe(true);

    const card = stopsSection?.querySelector<HTMLElement>('[data-stop-card="fuel_stop"]');
    expect(card).not.toBeNull();
    expect(card?.className).toContain("rounded-card");
    expect(card?.className).toContain("bg-canvas");
    expect(card?.className).toContain("border-surface-pressed");
    expect(card?.textContent).toContain("JET Offenbach Südring");
    expect(card?.querySelector("[data-stop-brand]")?.textContent?.trim()).toBe("JET");
    expect(card?.textContent).toContain("Südring 14, 63069 Offenbach");
    expect(card?.textContent).toContain("Open");
    expect(card?.textContent).toContain("1.729 €/L");
    expect(
      Array.from(card?.querySelectorAll(".tabular-nums") ?? []).some((el) =>
        el.textContent?.includes("1.729 €/L"),
      ),
    ).toBe(true);
    expect(card?.textContent).toContain("1.4 km off route");
    expect(card?.textContent).toContain("At 210 km");

    const savingsBadge = card?.querySelector<HTMLElement>("[data-savings-badge]");
    expect(savingsBadge?.textContent?.trim()).toBe("-14 ct/L vs avg");
    expect(savingsBadge?.className).toContain("bg-status-go-bg");
    expect(savingsBadge?.className).toContain("text-status-go-text");
    expect(savingsBadge?.className).toContain("tabular-nums");
  });

  it("omits redundant or blank brands, non-positive savings, zero progress, and negative off-route distance", () => {
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        routeAveragePriceEur: 1.869,
        fuelStops: [
          createFuelStop({
            id: "fuel-zero-savings",
            name: "ARAL",
            brand: "aral",
            isOpen: false,
            distanceFromRouteKm: 0.4,
            routeProgressKm: 0,
            savingsVsRouteAvgCents: 0,
          }),
          createFuelStop({
            id: "fuel-negative-savings",
            name: "Shell Autohof",
            brand: "Shell",
            distanceFromRouteKm: -0.5,
            routeProgressKm: 320,
            savingsVsRouteAvgCents: -6.5,
          }),
          createFuelStop({
            id: "fuel-undefined-savings",
            name: "HEM Hanau",
            brand: "   ",
            savingsVsRouteAvgCents: undefined,
          }),
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: fuelPlan }} />);

    const cards = Array.from(
      harness.container.querySelectorAll<HTMLElement>('[data-stop-card="fuel_stop"]'),
    );
    expect(cards).toHaveLength(3);

    // Card 1: redundant brand omitted, closed badge, routeProgressKm === 0 omitted, savings === 0 omitted
    expect(cards[0]?.querySelector("[data-stop-brand]")).toBeNull();
    expect(cards[0]?.textContent).toContain("Closed");
    expect(cards[0]?.textContent).not.toContain("At 0 km");
    expect(cards[0]?.querySelector("[data-savings-badge]")).toBeNull();
    expect(cards[0]?.textContent).not.toContain("vs avg");

    // Card 2: negative savings and negative distanceFromRouteKm omitted
    expect(cards[1]?.querySelector("[data-savings-badge]")).toBeNull();
    expect(cards[1]?.textContent).not.toContain("vs avg");
    expect(cards[1]?.textContent).not.toContain("off route");

    // Card 3: blank brand and undefined savings omitted
    expect(cards[2]?.querySelector("[data-stop-brand]")).toBeNull();
    expect(cards[2]?.querySelector("[data-savings-badge]")).toBeNull();
  });

  it("updates fuel prices, route average, savings, distances, and open/closed copy live on EN -> DE switch", () => {
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        routeAveragePriceEur: 1.869,
        fuelStops: [
          createFuelStop({ id: "open-stop", isOpen: true }),
          createFuelStop({ id: "closed-stop", isOpen: false, savingsVsRouteAvgCents: 0 }),
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: fuelPlan }} />);

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const deStopsSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Günstige Tankstopps abseits der Autobahn"]',
    );
    expect(deStopsSection).not.toBeNull();
    expect(deStopsSection?.textContent).toContain("Routen-Ø 1,869 €/L");
    expect(deStopsSection?.textContent).toContain("1,729 €/L");
    expect(deStopsSection?.textContent).toContain("-14 ct/L vs. Routen-Ø");
    expect(deStopsSection?.textContent).toContain("1,4 km abseits der Route");
    expect(deStopsSection?.textContent).toContain("Bei 210 km");
    expect(deStopsSection?.textContent).toContain("Geöffnet");
    expect(deStopsSection?.textContent).toContain("Geschlossen");
  });

  it("renders the fuel empty state in EN and DE and omits route average when unavailable", () => {
    const emptyFuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "diesel",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyFuelPlan }} />);

    const enEmptySection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Off-exit fuel stops"]',
    );
    expect(enEmptySection?.textContent).toContain("No open petrol stations found near this route.");
    expect(enEmptySection?.textContent).not.toContain("Route avg");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    const deEmptySection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Günstige Tankstopps abseits der Autobahn"]',
    );
    expect(deEmptySection?.textContent).toContain(
      "Keine geöffneten Tankstellen entlang dieser Route gefunden.",
    );
    expect(deEmptySection?.textContent).not.toContain("Routen-Ø");
  });
});

describe("EV Stop Cards (#79)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders Autobahn roadId badge, tabular maxPowerKw, subtitle, description lines, and trip metadata", () => {
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          createEvStop(),
          createEvStop({
            id: "ev-no-power",
            roadId: "A7",
            title: "Autohof Marktheidenfeld",
            subtitle: undefined,
            description: [],
            maxPowerKw: undefined,
            distanceFromRouteKm: 1.2,
            routeProgressKm: 0,
          }),
        ],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: evPlan }} />);

    const evSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Motorway EV charging stops"]',
    );
    expect(evSection).not.toBeNull();
    expect(harness.container.querySelector("[data-demo-prices-badge]")).toBeNull();

    const cards = Array.from(
      evSection?.querySelectorAll<HTMLElement>('[data-stop-card="ev_stop"]') ?? [],
    );
    expect(cards).toHaveLength(2);

    const card1 = cards[0]!;
    expect(card1.className).toContain("rounded-card");
    expect(card1.className).toContain("bg-canvas");
    expect(card1.querySelector('[data-ev-road-badge="A3"]')?.textContent?.trim()).toBe("A3");
    expect(card1.textContent).toContain("Raststätte Würzburg Nord");
    expect(card1.textContent).toContain("Ionity / EnBW Schnellladepark");
    expect(card1.textContent).toContain("Betreiber: EnBW mobility+ AG");
    expect(card1.textContent).toContain("Ladepunkt 1: CCS 300 kW");
    expect(card1.textContent).toContain("Max power");
    expect(card1.textContent).toContain("300 kW");
    expect(
      Array.from(card1.querySelectorAll(".tabular-nums")).some((el) =>
        el.textContent?.includes("300 kW"),
      ),
    ).toBe(true);
    expect(card1.textContent).toContain("0.3 km off route");
    expect(card1.textContent).toContain("At 245 km");

    const card2 = cards[1]!;
    expect(card2.querySelector('[data-ev-road-badge="A7"]')?.textContent?.trim()).toBe("A7");
    expect(card2.textContent).toContain("Autohof Marktheidenfeld");
    expect(card2.textContent).not.toContain("Max power");
    expect(card2.textContent).not.toContain("kW");
    expect(card2.textContent).toContain("1.2 km off route");
    expect(card2.textContent).not.toContain("At 0 km");
  });

  it("caps verbose upstream EV description arrays to concise lines while skipping blank entries", () => {
    const verboseDescriptions = [
      "   ",
      "Betreiber: IONITY GmbH",
      "",
      "Standort: Rastanlage Spessart Süd",
      "Ladepunkt 1: CCS 350 kW",
      "Ladepunkt 2: CCS 350 kW",
      "Ladepunkt 3: CCS 350 kW",
      "Ladepunkt 4: CCS 350 kW",
      "Ladepunkt 5: CCS 350 kW",
      "Ladepunkt 6: CCS 350 kW",
      "Inbetriebnahme: 2024-05-01",
    ];
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [createEvStop({ id: "ev-verbose", description: verboseDescriptions })],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: evPlan }} />);

    const renderedItems = Array.from(
      harness.container.querySelectorAll<HTMLLIElement>("[data-ev-description] li"),
    ).map((li) => li.textContent);

    expect(renderedItems).toHaveLength(MAX_EV_DESCRIPTION_LINES);
    expect(renderedItems).toEqual([
      "Betreiber: IONITY GmbH",
      "Standort: Rastanlage Spessart Süd",
      "Ladepunkt 1: CCS 350 kW",
    ]);
    expect(harness.container.textContent).not.toContain("Ladepunkt 2: CCS 350 kW");
    expect(harness.container.textContent).not.toContain("Inbetriebnahme: 2024-05-01");
  });

  it("omits misleading 0 km off-route and route progress placeholders in Corridor Mode", () => {
    const corridorEvPlan = createSampleCorridorResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [
          createEvStop({
            id: "ev-corridor",
            title: "Raststätte Spessart",
            description: ["CCS 150 kW"],
            maxPowerKw: 150,
            distanceFromRouteKm: 0,
            routeProgressKm: 0,
          }),
        ],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: corridorEvPlan }} />);

    const corridorCard = harness.container.querySelector<HTMLElement>('[data-stop-card="ev_stop"]');
    expect(corridorCard?.textContent).toContain("Raststätte Spessart");
    expect(corridorCard?.textContent).toContain("150 kW");
    expect(corridorCard?.textContent).not.toContain("0 km");
  });

  it("renders the EV empty state in EN and DE", () => {
    const emptyEvPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: emptyEvPlan }} />);

    expect(
      harness.container.querySelector('section[aria-label="Motorway EV charging stops"]')
        ?.textContent,
    ).toContain("No Autobahn EV charging hubs found along this route.");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(
      harness.container.querySelector('section[aria-label="Schnellladestopps an der Autobahn"]')
        ?.textContent,
    ).toContain("Keine Autobahn-Ladestationen entlang dieser Route gefunden.");
  });
});

describe("External Navigation Links & Map-Focus Sync (#79)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("renders Google Maps and Apple Maps links as non-nested siblings of click-to-focus and keeps link clicks isolated from map focus", () => {
    const probe = createMapFocusProbe();
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "diesel",
        isDemoPrices: true,
        routeAveragePriceEur: 1.759,
        fuelStops: [
          createFuelStop({
            id: "fuel-1",
            name: "JET Offenbach",
            fuelType: "diesel",
            priceEur: 1.689,
            point: { lat: 50.052, lon: 8.765 },
          }),
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: fuelPlan }}
        renderMap={probe.renderMap}
      />,
    );

    const card = harness.container.querySelector<HTMLElement>('[data-stop-id="fuel-1"]');
    const googleLink = card?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to JET Offenbach with Google Maps"]',
    );
    const appleLink = card?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to JET Offenbach with Apple Maps"]',
    );
    const focusButton = card?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: JET Offenbach"]',
    );

    expect(googleLink?.href).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=50.052,8.765",
    );
    expect(appleLink?.href).toBe("https://maps.apple.com/?daddr=50.052,8.765&dirflg=d");
    for (const link of [googleLink!, appleLink!]) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.className).toContain("rounded-pill");
      expect(link.className).toContain("min-h-[44px]");
    }

    // Strict non-nested sibling structure
    expect(focusButton?.contains(googleLink!)).toBe(false);
    expect(focusButton?.contains(appleLink!)).toBe(false);
    expect(googleLink?.contains(focusButton!)).toBe(false);
    expect(appleLink?.contains(focusButton!)).toBe(false);
    expect(focusButton?.parentElement).toBe(googleLink?.parentElement);
    expect(focusButton?.parentElement).toBe(appleLink?.parentElement);
    expect(focusButton?.className).toContain("min-h-[44px]");
    expect(focusButton?.getAttribute("aria-pressed")).toBe("false");

    clickLinksWithoutNavigating(harness.container, [googleLink, appleLink]);

    expect(harness.container.querySelector('[data-testid="map-focus-probe"]')?.textContent).toBe(
      "none",
    );
    expect(focusButton?.getAttribute("aria-pressed")).toBe("false");
  });

  it("omits external navigation links when stop coordinates are invalid", () => {
    const invalidCoordPlan = createSampleTripResponse({
      stops: {
        vehicleType: "e10",
        isDemoPrices: false,
        fuelStops: [
          createFuelStop({
            id: "fuel-invalid-point",
            name: "Broken Coord Station",
            point: { lat: Number.NaN, lon: 8.765 },
          }),
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(<AppShell initialRequestState={{ status: "ready", plan: invalidCoordPlan }} />);

    const card = harness.container.querySelector<HTMLElement>(
      '[data-stop-id="fuel-invalid-point"]',
    );
    expect(card).not.toBeNull();
    expect(card?.querySelectorAll("a")).toHaveLength(0);
    expect(
      card?.querySelector('button[aria-label="Show on map: Broken Coord Station"]'),
    ).not.toBeNull();
  });

  it("synchronizes bidirectional map focus for fuel stops and translates labels live on EN -> DE switch", () => {
    const probe = createMapFocusProbe();
    const fuelPlan = createSampleTripResponse({
      stops: {
        vehicleType: "diesel",
        isDemoPrices: true,
        routeAveragePriceEur: 1.759,
        fuelStops: [
          createFuelStop({
            id: "fuel-1",
            name: "JET Offenbach",
            fuelType: "diesel",
            point: { lat: 50.052, lon: 8.765 },
          }),
          createFuelStop({
            id: "fuel-2",
            name: "HEM Hanau",
            brand: "HEM",
            fuelType: "diesel",
            point: { lat: 50.13, lon: 8.91 },
          }),
        ],
        evStops: [],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: fuelPlan }}
        renderMap={probe.renderMap}
      />,
    );

    const card1 = harness.container.querySelector<HTMLElement>('[data-stop-id="fuel-1"]');
    const card2 = harness.container.querySelector<HTMLElement>('[data-stop-id="fuel-2"]');
    const focusButton1 = card1?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: JET Offenbach"]',
    );
    const focusButton2 = card2?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: HEM Hanau"]',
    );

    act(() => {
      focusButton1?.click();
    });

    expect(harness.container.querySelector('[data-testid="map-focus-probe"]')?.textContent).toBe(
      "fuel_stop:fuel-1",
    );
    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "fuel_stop",
      id: "fuel-1",
      point: { lat: 50.052, lon: 8.765 },
    });
    expect(focusButton1?.getAttribute("aria-pressed")).toBe("true");
    expect(card1?.getAttribute("data-focused")).toBe("true");
    expect(card1?.className).toContain("border-ink");
    expect(focusButton2?.getAttribute("aria-pressed")).toBe("false");
    expect(card2?.getAttribute("data-focused")).toBe("false");
    expect(card2?.className).toContain("border-surface-pressed");

    // Live EN -> DE switch updates badge, nav aria-labels, and focus button labels while preserving focus
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(harness.container.querySelector("[data-demo-prices-badge]")?.textContent).toContain(
      "Demopreise",
    );
    expect(
      card1?.querySelector('a[aria-label="Zu JET Offenbach mit Google Maps navigieren"]'),
    ).not.toBeNull();
    expect(
      card1?.querySelector('a[aria-label="Zu JET Offenbach mit Apple Maps navigieren"]'),
    ).not.toBeNull();
    const deFocusButton1 = card1?.querySelector<HTMLButtonElement>(
      'button[aria-label="Auf Karte zeigen: JET Offenbach"]',
    );
    expect(deFocusButton1?.getAttribute("aria-pressed")).toBe("true");

    // Bidirectional sync from map slot highlights card 2
    act(() => {
      probe.observed.mapSlot?.onFocusItem({
        kind: "fuel_stop",
        id: "fuel-2",
        point: { lat: 50.13, lon: 8.91 },
      });
    });

    expect(card1?.getAttribute("data-focused")).toBe("false");
    expect(card2?.getAttribute("data-focused")).toBe("true");
  });

  it("renders EV stop navigation links as non-nested siblings and emits ev_stop map focus targets", () => {
    const probe = createMapFocusProbe();
    const evPlan = createSampleTripResponse({
      stops: {
        vehicleType: "ev",
        isDemoPrices: false,
        fuelStops: [],
        evStops: [createEvStop({ id: "ev-1", description: [] })],
        degradedSources: [],
      },
    });

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: evPlan }}
        renderMap={probe.renderMap}
      />,
    );

    const evCard = harness.container.querySelector<HTMLElement>('[data-stop-id="ev-1"]');
    const evGoogleLink = evCard?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to Raststätte Würzburg Nord with Google Maps"]',
    );
    const evAppleLink = evCard?.querySelector<HTMLAnchorElement>(
      'a[aria-label="Navigate to Raststätte Würzburg Nord with Apple Maps"]',
    );
    const evFocusButton = evCard?.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Raststätte Würzburg Nord"]',
    );

    expect(evGoogleLink?.href).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=49.765,9.935",
    );
    expect(evAppleLink?.href).toBe("https://maps.apple.com/?daddr=49.765,9.935&dirflg=d");
    expect(evFocusButton?.contains(evGoogleLink!)).toBe(false);
    expect(evFocusButton?.parentElement).toBe(evGoogleLink?.parentElement);

    clickLinksWithoutNavigating(harness.container, [evGoogleLink, evAppleLink]);
    expect(probe.observed.mapSlot?.focusedItem).toBeNull();

    act(() => {
      evFocusButton?.click();
    });

    expect(probe.observed.mapSlot?.focusedItem).toEqual({
      kind: "ev_stop",
      id: "ev-1",
      point: { lat: 49.765, lon: 9.935 },
    });
    expect(evFocusButton?.getAttribute("aria-pressed")).toBe("true");
    expect(evCard?.getAttribute("data-focused")).toBe("true");
    expect(evCard?.className).toContain("border-ink");
  });
});
