import { Window } from "happy-dom";
import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnDemandLink } from "@/components/OnDemandLink";
import { I18nProvider } from "@/i18n/provider";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { clearHttpCache } from "@/lib/http";
import { buildDirectoryMetadata } from "@/lib/seo-metadata";
import { STATIC_AUTOBAHN_ROADS } from "@/lib/static-autobahn-roads";
import { listTripPresets } from "@/lib/trip-presets";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import { jsonResponse } from "../helpers/http";
import { createResolvingMetadata, ROOT_OG_IMAGES_FIXTURE } from "../helpers/metadata";

class NotFoundSignal extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

const notFoundMock = vi.fn(() => {
  throw new NotFoundSignal();
});

const mockedPathname = { current: "/de/autobahn" };

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => mockedPathname.current,
}));

import AutobahnDirectoryPage, {
  dynamicParams,
  generateMetadata,
  revalidate,
} from "@/app/[locale]/autobahn/page";

function parseStaticHtml(html: string) {
  const domWindow = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  domWindow.document.write(html);
  return { window: domWindow, document: domWindow.document };
}

describe("bilingual Autobahn & Popular Routes directory page (src/app/[locale]/autobahn/page.tsx)", () => {
  beforeEach(() => {
    clearHttpCache();
    notFoundMock.mockClear();
    mockedPathname.current = "/de/autobahn";
    vi.stubEnv("SITE_URL", "https://bahnblick.de");
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("exports time-based ISR configuration scoped strictly to supported locales", () => {
    expect(dynamicParams).toBe(false);
    expect(revalidate).toBe(3600);
  });

  it("generates localized directory metadata for DE and EN, inherits parent social images, and rejects invalid locales with notFound()", async () => {
    const emptyParent = createResolvingMetadata();

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "de" }) }, emptyParent),
    ).resolves.toEqual(buildDirectoryMetadata("de"));

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en" }) }, emptyParent),
    ).resolves.toEqual(buildDirectoryMetadata("en"));

    const parentWithRootOg = createResolvingMetadata({
      openGraphImages: ROOT_OG_IMAGES_FIXTURE,
      twitterImages: ROOT_OG_IMAGES_FIXTURE,
    });

    const inheritedEn = await generateMetadata(
      { params: Promise.resolve({ locale: "en" }) },
      parentWithRootOg,
    );
    expect(inheritedEn.openGraph?.images).toEqual(ROOT_OG_IMAGES_FIXTURE);
    expect(inheritedEn.twitter?.images).toEqual(ROOT_OG_IMAGES_FIXTURE);

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "fr" }) }, emptyParent),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("renders healthy DE and EN directory pages with single h1, highlighted major motorways, numerically ordered groups, all curated routes, and >=44px monochrome link targets", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(roadsFixture)));

    const allPresets = listTripPresets();

    for (const localeCase of [
      {
        locale: "de" as const,
        expectedHeading: "Deutsche Autobahnen & beliebte Routen",
        expectedMajorHeading: "Wichtige Autobahnen",
        expectedNetworkHeading: "Alle deutschen Autobahnen",
        expectedNationalHeading: "Fernautobahnen (A1–A9)",
        expectedRegionalHeading: "Regionale Autobahnen (A10–A99)",
        expectedUrbanHeading: "Stadt- & Verbindungsautobahnen (A100+)",
        expectedRoutesHeading: "Beliebte Routen in Deutschland",
        expectedRouteSample: "München → Hamburg",
        expectedCologneRoute: "Frankfurt → Köln",
      },
      {
        locale: "en" as const,
        expectedHeading: "German Autobahnen & popular routes",
        expectedMajorHeading: "Major Autobahnen",
        expectedNetworkHeading: "All German Autobahnen",
        expectedNationalHeading: "National Autobahnen (A1–A9)",
        expectedRegionalHeading: "Regional Autobahnen (A10–A99)",
        expectedUrbanHeading: "Urban & connector Autobahnen (A100+)",
        expectedRoutesHeading: "Popular German routes",
        expectedRouteSample: "Munich → Hamburg",
        expectedCologneRoute: "Frankfurt → Cologne",
      },
    ]) {
      mockedPathname.current = `/${localeCase.locale}/autobahn`;

      const element = await AutobahnDirectoryPage({
        params: Promise.resolve({ locale: localeCase.locale }),
      });
      const html = renderToStaticMarkup(
        <I18nProvider initialLocale={localeCase.locale}>{element}</I18nProvider>,
      );

      const { window: domWindow, document } = parseStaticHtml(html);
      try {
        // Exactly one <h1> inside <main>, never inside <header>
        const h1s = document.querySelectorAll("h1");
        expect(h1s).toHaveLength(1);
        expect(h1s[0]?.textContent?.trim()).toBe(localeCase.expectedHeading);
        expect(document.querySelector("header h1")).toBeNull();
        expect(document.querySelector(`header a[href="/${localeCase.locale}"]`)?.textContent).toBe(
          "Bahnblick",
        );

        // No degraded notice when live road list succeeds
        expect(document.querySelector('[data-directory-degraded-notice="true"]')).toBeNull();

        // Highlighted Major Autobahnen section
        const majorSection = document.querySelector('[data-directory-section="major"]');
        expect(majorSection?.textContent).toContain(localeCase.expectedMajorHeading);
        const majorHrefs = Array.from(majorSection?.querySelectorAll("a[href]") ?? []).map((link) =>
          link.getAttribute("href"),
        );
        expect(majorHrefs).toEqual(
          MAJOR_AUTOBAHN_IDS.map((id) => `/${localeCase.locale}/autobahn/${toAutobahnSlug(id)}`),
        );

        // Numerically ordered network sections: national (A1–A9), regional (A10–A99), urban (A100+)
        const networkSection = document.querySelector('[data-directory-section="network"]');
        expect(networkSection?.textContent).toContain(localeCase.expectedNetworkHeading);
        expect(networkSection?.textContent).toContain(localeCase.expectedNationalHeading);
        expect(networkSection?.textContent).toContain(localeCase.expectedRegionalHeading);
        expect(networkSection?.textContent).toContain(localeCase.expectedUrbanHeading);

        const networkLinks = Array.from(networkSection?.querySelectorAll("a[href]") ?? []);
        const networkHrefs = networkLinks.map((link) => link.getAttribute("href"));
        expect(networkHrefs).toEqual(
          STATIC_AUTOBAHN_ROADS.map((id) => `/${localeCase.locale}/autobahn/${toAutobahnSlug(id)}`),
        );
        expect(networkHrefs.indexOf(`/${localeCase.locale}/autobahn/a2`)).toBeLessThan(
          networkHrefs.indexOf(`/${localeCase.locale}/autobahn/a10`),
        );
        expect(networkHrefs.indexOf(`/${localeCase.locale}/autobahn/a99`)).toBeLessThan(
          networkHrefs.indexOf(`/${localeCase.locale}/autobahn/a100`),
        );

        // All curated German routes linked with localized city names
        const routesSection = document.querySelector('[data-directory-section="routes"]');
        expect(routesSection?.textContent).toContain(localeCase.expectedRoutesHeading);
        expect(routesSection?.textContent).toContain(localeCase.expectedRouteSample);
        expect(routesSection?.textContent).toContain(localeCase.expectedCologneRoute);

        const routeLinks = Array.from(routesSection?.querySelectorAll("a[href]") ?? []);
        expect(routeLinks).toHaveLength(allPresets.length);
        expect(routeLinks.map((link) => link.getAttribute("href"))).toEqual(
          allPresets.map((preset) => `/${localeCase.locale}/route/${preset.slug}`),
        );

        // Every directory link enforces >= 44x44px touch targets
        const allLinks = Array.from(document.querySelectorAll("main a[href]"));
        expect(allLinks.length).toBeGreaterThan(140);
        for (const link of allLinks) {
          expect(link.className).toContain("min-h-[44px]");
          expect(link.className.includes("min-w-[44px]") || link.className.includes("w-full")).toBe(
            true,
          );
        }
      } finally {
        await domWindow.close();
      }
    }
  });

  it("falls back seamlessly to all 119 bundled static Autobahnen and shows a calm monochrome partial-data notice when upstream road list fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(new Response("Road list down", { status: 503 })),
    );

    mockedPathname.current = "/en/autobahn";
    const enElement = await AutobahnDirectoryPage({
      params: Promise.resolve({ locale: "en" }),
    });
    const enHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="en">{enElement}</I18nProvider>,
    );

    const { window: enWin, document: enDoc } = parseStaticHtml(enHtml);
    try {
      const notice = enDoc.querySelector('[data-directory-degraded-notice="true"]');
      expect(notice).not.toBeNull();
      expect(notice?.getAttribute("role")).toBe("status");
      expect(notice?.getAttribute("aria-live")).toBe("polite");
      expect(notice?.className).toContain("border-surface-pressed");
      expect(notice?.className).not.toContain("status-closure");
      expect(notice?.textContent).toContain("Partial live data");
      expect(notice?.textContent).toContain("Die Autobahn GmbH live feed");

      const networkLinks = enDoc.querySelectorAll('[data-directory-section="network"] a[href]');
      expect(networkLinks).toHaveLength(119);
      expect(enDoc.querySelector('a[href="/en/autobahn/a1"]')).not.toBeNull();
      expect(enDoc.querySelector('a[href="/en/autobahn/a995"]')).not.toBeNull();
    } finally {
      await enWin.close();
    }

    // German degraded notice check
    clearHttpCache();
    mockedPathname.current = "/de/autobahn";
    const deElement = await AutobahnDirectoryPage({
      params: Promise.resolve({ locale: "de" }),
    });
    const deHtml = renderToStaticMarkup(
      <I18nProvider initialLocale="de">{deElement}</I18nProvider>,
    );
    expect(deHtml).toContain("Eingeschränkte Live-Daten");
    expect(deHtml).toContain("Die Autobahn GmbH Live-Daten");
  });

  it("routes all corridor and popular route detail links through OnDemandLink instead of raw Link", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(roadsFixture)));

    const element = await AutobahnDirectoryPage({
      params: Promise.resolve({ locale: "en" }),
    });

    const onDemandDetailLinks: string[] = [];
    const rawDetailLinks: string[] = [];
    const visit = (node: ReactNode): void => {
      if (Array.isArray(node)) {
        for (const item of node) {
          visit(item);
        }
        return;
      }
      if (!isValidElement<{ href?: unknown; children?: ReactNode }>(node)) {
        return;
      }
      if (
        typeof node.props.href === "string" &&
        /^\/en\/(autobahn|route)\//.test(node.props.href)
      ) {
        if (node.type === OnDemandLink) {
          onDemandDetailLinks.push(node.props.href);
        } else if (node.type === Link) {
          rawDetailLinks.push(node.props.href);
        }
      }
      visit(node.props.children);
    };

    visit(element);

    expect(onDemandDetailLinks.length).toBeGreaterThanOrEqual(150);
    expect(rawDetailLinks).toEqual([]);
  });

  it("invokes notFound() for unsupported locales", async () => {
    await expect(
      AutobahnDirectoryPage({ params: Promise.resolve({ locale: "es" }) }),
    ).rejects.toThrow(NotFoundSignal);
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });
});
