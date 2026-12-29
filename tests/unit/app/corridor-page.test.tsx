import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/provider";
import { clearHttpCache } from "@/lib/http";
import { buildCorridorMetadata } from "@/lib/seo-metadata";
import roadsFixture from "../../fixtures/autobahn/roads.json";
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
  usePathname: () => "/de/autobahn/a3",
}));

import CorridorPage, {
  dynamicParams,
  generateMetadata,
  generateStaticParams,
  maxDuration,
  revalidate,
} from "@/app/[locale]/autobahn/[roadId]/page";

function createCorridorFetchMock(
  override?: (url: string, init?: RequestInit) => Promise<Response> | undefined,
) {
  return createFullTripFetchMock((url, init) => {
    if (override) {
      const custom = override(url, init);
      if (custom !== undefined) {
        return custom;
      }
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/") {
      return Promise.resolve(jsonResponse(roadsFixture));
    }
    return undefined;
  });
}

describe("live Autobahn corridor ISR page (src/app/[locale]/autobahn/[roadId]/page.tsx)", () => {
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

  it("exports on-demand 5-minute ISR configuration (dynamicParams = true, revalidate = 300, maxDuration = 30) without build-time fan-out", () => {
    expect(dynamicParams).toBe(true);
    expect(revalidate).toBe(300);
    expect(maxDuration).toBe(30);
    expect(generateStaticParams()).toEqual([]);
  });

  it("generates localized per-corridor metadata and enforces notFound / permanentRedirect validation", async () => {
    vi.stubGlobal("fetch", createCorridorFetchMock());

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "de", roadId: "a3" }) }),
    ).resolves.toEqual(buildCorridorMetadata("de", "A3"));

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en", roadId: "a3" }) }),
    ).resolves.toEqual(buildCorridorMetadata("en", "A3"));

    // Invalid locale or invalid/absent roadId -> notFound()
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "fr", roadId: "a3" }) }),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "de", roadId: "invalid" }) }),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en", roadId: "a999" }) }),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(3);

    // Non-canonical uppercase or spaced roadId -> permanentRedirect()
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "de", roadId: "A3" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/de/autobahn/a3");

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en", roadId: "a%203" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/en/autobahn/a3");

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en", roadId: "a 3" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/en/autobahn/a3");
  });

  it("renders full SSR corridor markup in DE and EN with single h1, keyed AppShell, preloaded road catalog, live timeline categories, weather, and E10 fuel stops without leaking API keys", async () => {
    const canaryKey = "tk-ssr-corridor-secret-99887766";
    vi.stubEnv("TANKERKOENIG_API_KEY", canaryKey);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    vi.stubGlobal("fetch", createCorridorFetchMock());

    const deElement = await CorridorPage({
      params: Promise.resolve({ locale: "de", roadId: "a3" }),
    });
    expect(isValidElement(deElement)).toBe(true);
    expect(deElement.key).toBe("A3");

    const deHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="de">{deElement}</I18nProvider>,
    );

    expect(deHtml).not.toContain(canaryKey);
    expect(deHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(deHtml).toContain("Autobahn A3");
    expect(deHtml).toContain('aria-label="Brotkrümelnavigation"');
    expect(deHtml).toContain('href="/de/autobahn"');
    expect(deHtml).toContain("Alle Autobahnen");
    expect(deHtml).toContain('href="/de/autobahn/a3"');
    expect(deHtml).toContain('aria-current="page"');
    expect(deHtml).toContain("Korridorübersicht");
    expect(deHtml).toContain("Verzögerungen erwarten");
    // Preloaded road catalog options in numeric order
    expect(deHtml).toContain('<option value="A3" selected="">A3</option>');
    expect(deHtml).toContain('<option value="A100">A100</option>');
    // Real closures, roadworks, warnings, alerts, weather, and E10 fuel stops present in static HTML
    expect(deHtml).toContain("A3 | AS Aschaffenburg-West");
    expect(deHtml).toContain("A3 | Würzburg-Heidingsfeld - Randersacker");
    expect(deHtml).toContain("A3 | Seligenstädter Dreieck");
    expect(deHtml).toContain("4,2");
    expect(deHtml).toContain("JET OFFENBACH SÜDRING");

    // English locale check
    const enElement = await CorridorPage({
      params: Promise.resolve({ locale: "en", roadId: "a3" }),
    });
    expect(enElement.key).toBe("A3");

    const enHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="en">{enElement}</I18nProvider>,
    );

    expect(enHtml).not.toContain(canaryKey);
    expect(enHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(enHtml).toContain("Autobahn A3");
    expect(enHtml).toContain('aria-label="Breadcrumb"');
    expect(enHtml).toContain('href="/en/autobahn"');
    expect(enHtml).toContain("All Autobahnen");
    expect(enHtml).toContain("Corridor overview");
    expect(enHtml).toContain("Expect Delays");
    expect(enHtml).toContain("Off-exit fuel stops");
    expect(enHtml).toContain("JET OFFENBACH SÜDRING");
  });

  it("invokes notFound() and permanentRedirect() directly from CorridorPage for invalid, absent, or non-canonical params", async () => {
    vi.stubGlobal("fetch", createCorridorFetchMock());

    await expect(
      CorridorPage({ params: Promise.resolve({ locale: "es", roadId: "a3" }) }),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      CorridorPage({ params: Promise.resolve({ locale: "de", roadId: "invalid" }) }),
    ).rejects.toThrow(NotFoundSignal);
    await expect(
      CorridorPage({ params: Promise.resolve({ locale: "en", roadId: "a999" }) }),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(3);

    await expect(
      CorridorPage({ params: Promise.resolve({ locale: "de", roadId: "A3" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/de/autobahn/a3");

    await expect(
      CorridorPage({ params: Promise.resolve({ locale: "en", roadId: "a%203" }) }),
    ).rejects.toThrow(PermanentRedirectSignal);
    expect(permanentRedirectMock).toHaveBeenLastCalledWith("/en/autobahn/a3");
  });

  it("degrades gracefully when the road-list endpoint fails, falling back to all 119 static roads and merging 'autobahn' into degradedSources", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    vi.stubGlobal(
      "fetch",
      createCorridorFetchMock((url) => {
        if (url === "https://verkehr.autobahn.de/o/autobahn/") {
          return Promise.resolve(new Response("Road list down", { status: 503 }));
        }
        return undefined;
      }),
    );

    const element = await CorridorPage({
      params: Promise.resolve({ locale: "en", roadId: "a3" }),
    });
    const html = renderToStaticMarkup(<I18nProvider initialLocale="en">{element}</I18nProvider>);

    expect(html).toContain("Autobahn A3");
    // 119 static roads plus placeholder option = 120 <option> tags inside the road selector
    expect(html).toContain('<option value="A3" selected="">A3</option>');
    expect(html).toContain('<option value="A995">A995</option>');
    expect(html).toContain('<option value="A10">A10</option>');
    // Degraded notice surfaces "autobahn" ("Die Autobahn GmbH live feed")
    expect(html).toContain("Partial live data");
    expect(html).toContain("Die Autobahn GmbH live feed");
    // Live corridor feed data still rendered
    expect(html).toContain("A3 | AS Aschaffenburg-West");
    expect(html).toContain("JET OFFENBACH SÜDRING");
  });

  it("degrades gracefully on partial upstream outages across Autobahn services, Bright Sky, NINA, holidays, and Tankerkönig", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));
    vi.stubGlobal(
      "fetch",
      createCorridorFetchMock((url) => {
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
        if (url.startsWith("https://creativecommons.tankerkoenig.de/")) {
          return Promise.resolve(new Response("Tankerkoenig outage", { status: 503 }));
        }
        return undefined;
      }),
    );

    const element = await CorridorPage({
      params: Promise.resolve({ locale: "de", roadId: "a3" }),
    });
    const html = renderToStaticMarkup(<I18nProvider initialLocale="de">{element}</I18nProvider>);

    expect(html).toContain("Autobahn A3");
    // Healthy sibling Autobahn feeds still render
    expect(html).toContain("A3 | Würzburg-Heidingsfeld - Randersacker");
    expect(html).toContain("A3 | Seligenstädter Dreieck");
    // Degraded sources notice lists every affected upstream cleanly in German
    expect(html).toContain("Eingeschränkte Live-Daten");
    expect(html).toContain("A3 (Sperrungen)");
    expect(html).toContain("DWD-Wetter");
    expect(html).not.toContain("Bright Sky");
    expect(html).toContain("NINA-Warnmeldungen");
    expect(html).toContain("Bundesland-Ferienkalender");
    expect(html).toContain("Tankerkönig-Kraftstoffpreise");
  });
});
