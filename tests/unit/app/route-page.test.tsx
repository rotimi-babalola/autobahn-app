import type { ResolvedMetadata, ResolvingMetadata } from "next";
import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/provider";
import { clearHttpCache } from "@/lib/http";
import { buildRouteMetadata } from "@/lib/seo-metadata";
import { buildFallbackTripRoute, getTripPresetBySlug } from "@/lib/trip-presets";
import munichHamburgOsrmFixture from "../../fixtures/osrm/munich-hamburg-750km.json";
import { createFullTripFetchMock } from "../api/trip-fixtures";
import { jsonResponse } from "../helpers/http";

class NotFoundSignal extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

class PermanentRedirectSignal extends Error {
  constructor(readonly target: string) {
    super(`NEXT_PERMANENT_REDIRECT:${target}`);
  }
}

const notFoundMock = vi.fn(() => {
  throw new NotFoundSignal();
});

const permanentRedirectMock = vi.fn((target: string) => {
  throw new PermanentRedirectSignal(target);
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  permanentRedirect: (target: string) => permanentRedirectMock(target),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/de/route/munich-hamburg",
}));

import PopularRoutePage, {
  dynamicParams,
  generateMetadata,
  generateStaticParams,
  revalidate,
} from "@/app/[locale]/route/[slug]/page";

const A7_ROUTE_FIXTURES: Readonly<Record<string, unknown>> = {
  closure: {
    closure: [
      {
        identifier: "cl-a7-fulda",
        title: "A7 | AS Fulda-Mitte",
        subtitle: "Sperrung Ausfahrt Richtung Kassel",
        description: ["Umleitung über Fulda-Süd"],
        coordinate: { lat: "50.5558", long: "9.6808" },
        isBlocked: "true",
        startTimestamp: "2026-11-15T20:00:00.000+0100",
      },
    ],
  },
  roadworks: {
    roadworks: [
      {
        identifier: "rw-a7-kassel",
        title: "A7 | Kasseler Berge - Hann. Münden",
        subtitle: "Fahrbahnerneuerung",
        description: ["Verengte Fahrstreifen Richtung Norden"],
        coordinate: { lat: "51.4180", long: "9.6920" },
        isBlocked: "false",
        startTimestamp: "2026-11-15T06:00:00.000+0100",
      },
    ],
  },
  warning: {
    warning: [
      {
        identifier: "warn-a7-hannover",
        title: "A7 | Kreuz Hannover-Ost",
        subtitle: "Stau 4 km",
        description: ["Hohes Verkehrsaufkommen Richtung Hamburg"],
        coordinate: { lat: "52.4200", long: "9.7800" },
        isBlocked: "false",
      },
    ],
  },
  parking_lorry: { parking_lorry: [] },
  electric_charging_station: { electric_charging_station: [] },
};

function createPopularRouteFetchMock(
  override?: (url: string, init?: RequestInit) => Promise<Response> | undefined,
) {
  return createFullTripFetchMock((url, init) => {
    if (override) {
      const custom = override(url, init);
      if (custom !== undefined) {
        return custom;
      }
    }

    if (url.startsWith("https://router.project-osrm.org/route/v1/driving/")) {
      return Promise.resolve(jsonResponse(munichHamburgOsrmFixture));
    }

    const autobahnServiceMatch =
      /^https:\/\/verkehr\.autobahn\.de\/o\/autobahn\/([^/]+)\/services\/([^/]+)$/.exec(url);
    if (autobahnServiceMatch) {
      const roadId = decodeURIComponent(autobahnServiceMatch[1] ?? "");
      const service = decodeURIComponent(autobahnServiceMatch[2] ?? "");
      if (roadId === "A7" && Object.hasOwn(A7_ROUTE_FIXTURES, service)) {
        return Promise.resolve(jsonResponse(A7_ROUTE_FIXTURES[service]));
      }
      if (roadId !== "A3") {
        return Promise.resolve(jsonResponse({ [service]: [] }));
      }
    }

    return undefined;
  });
}

describe("live popular route ISR page (src/app/[locale]/route/[slug]/page.tsx)", () => {
  beforeEach(() => {
    clearHttpCache();
    notFoundMock.mockClear();
    permanentRedirectMock.mockClear();
    vi.stubEnv("SITE_URL", "https://bahnblick.de");
    vi.stubEnv("TANKERKOENIG_API_KEY", "");
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("exports on-demand 5-minute ISR configuration (dynamicParams = true, revalidate = 300) without build-time fan-out", () => {
    expect(dynamicParams).toBe(true);
    expect(revalidate).toBe(300);
    expect(generateStaticParams()).toEqual([]);
  });

  it("generates localized popular route metadata, inherits parent social images, and enforces notFound / permanentRedirect validation", async () => {
    const munichHamburg = getTripPresetBySlug("munich-hamburg")!;
    const emptyParent = Promise.resolve({}) as unknown as ResolvingMetadata;

    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "de", slug: "munich-hamburg" }) },
        emptyParent,
      ),
    ).resolves.toEqual(buildRouteMetadata("de", munichHamburg));

    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "en", slug: "munich-hamburg" }) },
        emptyParent,
      ),
    ).resolves.toEqual(buildRouteMetadata("en", munichHamburg));

    const rootOgImages = [
      {
        url: new URL("https://bahnblick.de/opengraph-image"),
        width: 1200,
        height: 630,
        alt: "Bahnblick — Live German Autobahn conditions",
        type: "image/png",
      },
    ];
    const parentWithRootOg = Promise.resolve({
      openGraph: { images: rootOgImages },
      twitter: { images: rootOgImages },
    } as unknown as ResolvedMetadata) as ResolvingMetadata;

    const inheritedRoute = await generateMetadata(
      { params: Promise.resolve({ locale: "en", slug: "munich-hamburg" }) },
      parentWithRootOg,
    );
    expect(inheritedRoute.openGraph?.images).toEqual(rootOgImages);
    expect(inheritedRoute.twitter?.images).toEqual(rootOgImages);

    // Invalid locale or unknown slug -> notFound()
    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "fr", slug: "munich-hamburg" }) },
        emptyParent,
      ),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "en", slug: "unknown-drive" }) },
        emptyParent,
      ),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "de", slug: "munich%20hamburg" }) },
        emptyParent,
      ),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(3);

    // Mixed-case valid slug -> permanentRedirect() to canonical lowercase slug
    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "en", slug: "Munich-Hamburg" }) },
        emptyParent,
      ),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/en/route/munich-hamburg");

    await expect(
      generateMetadata(
        { params: Promise.resolve({ locale: "de", slug: "FRANKFURT-COLOGNE" }) },
        emptyParent,
      ),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/de/route/frankfurt-cologne");
  });

  it("renders full SSR route markup in DE and EN with single h1, keyed AppShell, pre-filled inputs, 3 featured presets only, route metrics, live advisories, weather, and E10 stops without leaking API keys", async () => {
    const canaryKey = "tk-ssr-route-secret-11223344";
    vi.stubEnv("TANKERKOENIG_API_KEY", canaryKey);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    vi.stubGlobal("fetch", createPopularRouteFetchMock());

    const deElement = await PopularRoutePage({
      params: Promise.resolve({ locale: "de", slug: "munich-hamburg" }),
    });
    expect(isValidElement(deElement)).toBe(true);
    expect(deElement.key).toBe("munich-hamburg");

    const deHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="de">{deElement}</I18nProvider>,
    );

    expect(deHtml).not.toContain(canaryKey);
    expect(deHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(deHtml).toContain("München nach Hamburg — Aktuelle Autobahn-Lage");
    expect(deHtml).toContain('aria-label="Brotkrümelnavigation"');
    expect(deHtml).toContain('href="/de/autobahn"');
    expect(deHtml).toContain("Alle Autobahnen");
    expect(deHtml).toContain('href="/de/route/munich-hamburg"');
    expect(deHtml).toContain('aria-current="page"');
    expect(deHtml).toContain('href="/de/autobahn/a9"');
    expect(deHtml).toContain('href="/de/autobahn/a3"');
    expect(deHtml).toContain('href="/de/autobahn/a7"');
    expect(deHtml).toContain("Routenübersicht");
    // Pre-filled origin and destination inputs
    expect(deHtml).toContain('value="München, Bayern"');
    expect(deHtml).toContain('value="Hamburg"');
    // Compact sidebar preserves only the 3 featured presets
    expect(deHtml).toContain("München → Hamburg");
    expect(deHtml).toContain("Frankfurt → Köln");
    expect(deHtml).toContain("Berlin → München");
    expect(deHtml).not.toContain("Leipzig → Dresden");
    // Live route metrics, Autobahnen, events, weather, and E10 fuel stops in static HTML
    expect(deHtml).toContain("756 km");
    expect(deHtml).toContain("7 Std. 12 Min.");
    expect(deHtml).toContain('data-autobahn-pill="A9"');
    expect(deHtml).toContain('data-autobahn-pill="A3"');
    expect(deHtml).toContain('data-autobahn-pill="A7"');
    expect(deHtml).toContain("A7 | AS Fulda-Mitte");
    expect(deHtml).toContain("A7 | Kasseler Berge - Hann. Münden");
    expect(deHtml).toContain("A7 | Kreuz Hannover-Ost");
    expect(deHtml).toContain("4,2");
    expect(deHtml).toContain("JET Würzburg Heidingsfeld");

    // English locale check
    const enElement = await PopularRoutePage({
      params: Promise.resolve({ locale: "en", slug: "munich-hamburg" }),
    });
    expect(enElement.key).toBe("munich-hamburg");

    const enHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="en">{enElement}</I18nProvider>,
    );

    expect(enHtml).not.toContain(canaryKey);
    expect(enHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(enHtml).toContain("Munich to Hamburg — Live Autobahn Conditions");
    expect(enHtml).toContain('aria-label="Breadcrumb"');
    expect(enHtml).toContain('href="/en/autobahn"');
    expect(enHtml).toContain("All Autobahnen");
    expect(enHtml).toContain('href="/en/autobahn/a9"');
    expect(enHtml).toContain('href="/en/autobahn/a3"');
    expect(enHtml).toContain('href="/en/autobahn/a7"');
    expect(enHtml).toContain("Route overview");
    expect(enHtml).toContain('value="München, Bayern"');
    expect(enHtml).toContain('value="Hamburg"');
    expect(enHtml).toContain("756 km");
    expect(enHtml).toContain("7 h 12 min");
    expect(enHtml).toContain("A7 | AS Fulda-Mitte");
    expect(enHtml).toContain("A7 | Kasseler Berge - Hann. Münden");
    expect(enHtml).toContain("Off-exit fuel stops");
    expect(enHtml).toContain("JET Würzburg Heidingsfeld");
  });

  it("invokes notFound() and permanentRedirect() directly from PopularRoutePage for invalid, unknown, or non-canonical slugs", async () => {
    vi.stubGlobal("fetch", createPopularRouteFetchMock());

    await expect(
      PopularRoutePage({ params: Promise.resolve({ locale: "es", slug: "munich-hamburg" }) }),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      PopularRoutePage({ params: Promise.resolve({ locale: "en", slug: "unknown-drive" }) }),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(2);

    await expect(
      PopularRoutePage({ params: Promise.resolve({ locale: "en", slug: "Munich-Hamburg" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/en/route/munich-hamburg");
  });

  it("constructs deterministic fallback trip route contexts with distinct origin/destination Bundesländer and fallbackAutobahnIds", () => {
    const munichHamburg = getTripPresetBySlug("munich-hamburg")!;
    const crossStateFallback = buildFallbackTripRoute(munichHamburg, "2026-11-15T22:00:00.000Z");

    expect(crossStateFallback.mode).toBe("trip");
    expect(crossStateFallback.origin).toEqual(munichHamburg.origin);
    expect(crossStateFallback.destination).toEqual(munichHamburg.destination);
    expect(crossStateFallback.departureIso).toBe("2026-11-15T22:00:00.000Z");
    expect(crossStateFallback.distanceKm).toBe(0);
    expect(crossStateFallback.durationMinutes).toBe(0);
    expect(crossStateFallback.geometry).toEqual([]);
    expect(crossStateFallback.autobahnIds).toEqual(munichHamburg.fallbackAutobahnIds);
    expect(crossStateFallback.statesCrossed).toEqual(["BY", "HH"]);
    expect(crossStateFallback.waypoints).toHaveLength(2);
    expect(crossStateFallback.waypoints[0]?.point).toEqual(munichHamburg.origin.point);
    expect(crossStateFallback.waypoints[1]?.point).toEqual(munichHamburg.destination.point);

    // Same-state preset deduplicates statesCrossed cleanly
    const leipzigDresden = getTripPresetBySlug("leipzig-dresden")!;
    const sameStateFallback = buildFallbackTripRoute(leipzigDresden, "2026-11-15T22:00:00.000Z");
    expect(sameStateFallback.statesCrossed).toEqual(["SN"]);
    expect(sameStateFallback.autobahnIds).toEqual(["A14", "A4"]);
  });

  it("degrades gracefully when OSRM fails or times out, rendering unavailable metrics, skipping straight-line Tankerkönig queries, and merging 'route' into degradedSources", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    const fetchedUrls: string[] = [];
    const baseFetch = createPopularRouteFetchMock((url) => {
      fetchedUrls.push(url);
      if (url.startsWith("https://router.project-osrm.org/route/v1/driving/")) {
        return Promise.resolve(new Response("OSRM unavailable", { status: 503 }));
      }
      return undefined;
    });
    vi.stubGlobal("fetch", baseFetch);

    const element = await PopularRoutePage({
      params: Promise.resolve({ locale: "en", slug: "munich-hamburg" }),
    });
    const html = renderToStaticMarkup(<I18nProvider initialLocale="en">{element}</I18nProvider>);

    expect(html).toContain("Munich to Hamburg — Live Autobahn Conditions");
    // Must never render bogus 0 km / 0 min metrics or query Tankerkönig along a straight-line chord
    expect(html).not.toMatch(/>0 km</);
    expect(html).not.toMatch(/>0 min</);
    expect(html).not.toContain("Active route loaded: 0 km");
    expect(html).toContain(
      '<dt class="text-xs text-ink-body">Distance</dt><dd class="font-display tabular-nums mt-1 text-base font-bold text-ink">—</dd>',
    );
    expect(html).toContain(
      '<dt class="text-xs text-ink-body">Duration</dt><dd class="font-display tabular-nums mt-1 text-base font-bold text-ink">—</dd>',
    );
    expect(html).toContain("Live corridor conditions loaded for A9, A3, A7");
    expect(
      fetchedUrls.filter((url) => url.startsWith("https://creativecommons.tankerkoenig.de/")),
    ).toEqual([]);
    // Preset fallbackAutobahnIds & statesCrossed rendered in summary
    expect(html).toContain('data-autobahn-pill="A9"');
    expect(html).toContain('data-autobahn-pill="A3"');
    expect(html).toContain('data-autobahn-pill="A7"');
    expect(html).toContain("Bavaria, Hamburg");
    // Live Autobahn advisories from fallbackAutobahnIds and weather still rendered
    expect(html).toContain("A3 | AS Aschaffenburg-West");
    expect(html).toContain("A3 | Würzburg-Heidingsfeld - Randersacker");
    expect(html).toContain("4.2");
    // Partial live data banner surfaces "route" ("OSRM routing")
    expect(html).toContain("Partial live data");
    expect(html).toContain("OSRM routing");
  });

  it("merges 'route' alongside partial upstream feed failures in German without throwing or querying Tankerkönig", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      createPopularRouteFetchMock((url) => {
        fetchedUrls.push(url);
        if (url.startsWith("https://router.project-osrm.org/route/v1/driving/")) {
          return Promise.reject(new TypeError("OSRM network timeout"));
        }
        if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/closure") {
          return Promise.resolve(new Response("Closure outage", { status: 500 }));
        }
        if (url.startsWith("https://api.brightsky.dev/")) {
          return Promise.resolve(new Response("Bright Sky outage", { status: 503 }));
        }
        if (url.startsWith("https://warnung.bund.de/")) {
          return Promise.resolve(new Response("NINA outage", { status: 503 }));
        }
        if (
          url.startsWith("https://feiertage-api.de/") ||
          url.startsWith("https://www.mehr-schulferien.de/")
        ) {
          return Promise.resolve(new Response("Holidays outage", { status: 503 }));
        }
        return undefined;
      }),
    );

    const element = await PopularRoutePage({
      params: Promise.resolve({ locale: "de", slug: "munich-hamburg" }),
    });
    const html = renderToStaticMarkup(<I18nProvider initialLocale="de">{element}</I18nProvider>);

    expect(html).toContain("München nach Hamburg — Aktuelle Autobahn-Lage");
    expect(html).not.toMatch(/>0 km</);
    expect(html).not.toMatch(/>0 Min\.</);
    expect(
      fetchedUrls.filter((url) => url.startsWith("https://creativecommons.tankerkoenig.de/")),
    ).toEqual([]);
    // Healthy sibling Autobahn feeds still render from fallbackAutobahnIds
    expect(html).toContain("A3 | Würzburg-Heidingsfeld - Randersacker");
    // Degraded banner lists OSRM-Routing alongside all other affected upstreams (Tankerkönig was skipped)
    expect(html).toContain("Eingeschränkte Live-Daten");
    expect(html).toContain("OSRM-Routing");
    expect(html).toContain("A3 (Sperrungen)");
    expect(html).toContain("DWD-Wetter (Bright Sky)");
    expect(html).toContain("NINA-Warnmeldungen");
    expect(html).toContain("Bundesland-Ferienkalender");
    expect(html).not.toContain("Tankerkönig-Kraftstoffpreise");
  });
});
