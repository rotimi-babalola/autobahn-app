import { expect, test } from "@playwright/test";
import { translate } from "@/i18n/translate";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { listTripPresets } from "@/lib/trip-presets";
import {
  assertLocalizedIsrPageSeo,
  assertStatusAndRedirectMatrix,
  withParsedHtml,
} from "./seo-helpers";

test.describe("ISR Corridor, Popular Route & Autobahn Directory SEO Pages", () => {
  for (const corridorCase of [
    {
      locale: "de" as const,
      expectedOgLocale: "de_DE",
      expectedOgAlternateLocale: "en_US",
      expectedTemperatureFragment: "4,2",
      expectedSummaryHeading: "Korridorübersicht",
      expectedStopsHeading: "Günstige Tankstopps abseits der Autobahn",
    },
    {
      locale: "en" as const,
      expectedOgLocale: "en_US",
      expectedOgAlternateLocale: "de_DE",
      expectedTemperatureFragment: "4.2",
      expectedSummaryHeading: "Corridor overview",
      expectedStopsHeading: "Off-exit fuel stops",
    },
  ]) {
    test(`raw non-JS GET /${corridorCase.locale}/autobahn/a3 returns HTTP 200 ISR HTML with single localized h1, corridor SEO metadata, and real closures, roadworks, weather, and fuel stops`, async ({
      request,
    }) => {
      await assertLocalizedIsrPageSeo({
        request,
        locale: corridorCase.locale,
        path: `/${corridorCase.locale}/autobahn/a3`,
        expectedDePath: "/de/autobahn/a3",
        expectedEnPath: "/en/autobahn/a3",
        expectedTitle: `${translate(corridorCase.locale, "seo.corridorTitle", { roadId: "A3" })} | Bahnblick`,
        expectedDescription: translate(corridorCase.locale, "seo.corridorDescription", {
          roadId: "A3",
        }),
        expectedHeading: translate(corridorCase.locale, "corridorPage.heading", { roadId: "A3" }),
        expectedOgLocale: corridorCase.expectedOgLocale,
        expectedOgAlternateLocale: corridorCase.expectedOgAlternateLocale,
        expectedOgImagePathname: `/${corridorCase.locale}/autobahn/a3/opengraph-image`,
        expectedBodyFragments: [
          corridorCase.expectedSummaryHeading,
          corridorCase.expectedStopsHeading,
          "A3 | AS Aschaffenburg-West",
          "A3 | Würzburg-Heidingsfeld - Randersacker",
          "A3 | Seligenstädter Dreieck",
          corridorCase.expectedTemperatureFragment,
          "JET OFFENBACH SÜDRING",
        ],
        expectedLinkHrefs: [
          `/${corridorCase.locale}`,
          `/${corridorCase.locale}/autobahn`,
          `/${corridorCase.locale}/autobahn/a3`,
        ],
      });
    });
  }

  test("raw HTTP GET returns 404 for invalid/absent corridor IDs and permanent 308 redirect to HTTP 200 canonical pages for uppercase or spaced corridor IDs", async ({
    request,
    baseURL,
  }) => {
    await assertStatusAndRedirectMatrix({
      request,
      baseURL,
      notFoundPaths: [
        "/de/autobahn/invalid",
        "/en/autobahn/a999",
        "/en/autobahn/A999",
        "/fr/autobahn/a3",
      ],
      redirects: [
        { from: "/de/autobahn/A3", expectedPathname: "/de/autobahn/a3" },
        { from: "/en/autobahn/a%203", expectedPathname: "/en/autobahn/a3" },
        { from: "/de/autobahn/A%203", expectedPathname: "/de/autobahn/a3" },
        { from: "/de/autobahn/A4", expectedPathname: "/de/autobahn/a4" },
      ],
    });
  });

  for (const routeCase of [
    {
      locale: "de" as const,
      origin: "München",
      destination: "Hamburg",
      expectedOgLocale: "de_DE",
      expectedOgAlternateLocale: "en_US",
      expectedDuration: "7 Std. 12 Min.",
      expectedTemperatureFragment: "4,2",
      expectedSummaryHeading: "Routenübersicht",
      expectedStopsHeading: "Günstige Tankstopps abseits der Autobahn",
    },
    {
      locale: "en" as const,
      origin: "Munich",
      destination: "Hamburg",
      expectedOgLocale: "en_US",
      expectedOgAlternateLocale: "de_DE",
      expectedDuration: "7 h 12 min",
      expectedTemperatureFragment: "4.2",
      expectedSummaryHeading: "Route overview",
      expectedStopsHeading: "Off-exit fuel stops",
    },
  ]) {
    test(`raw non-JS GET /${routeCase.locale}/route/munich-hamburg returns HTTP 200 ISR HTML with single localized h1, route SEO metadata, and real route metrics, closures, roadworks, weather, and fuel stops`, async ({
      request,
    }) => {
      await assertLocalizedIsrPageSeo({
        request,
        locale: routeCase.locale,
        path: `/${routeCase.locale}/route/munich-hamburg`,
        expectedDePath: "/de/route/munich-hamburg",
        expectedEnPath: "/en/route/munich-hamburg",
        expectedTitle: `${translate(routeCase.locale, "seo.routeTitle", {
          origin: routeCase.origin,
          destination: routeCase.destination,
        })} | Bahnblick`,
        expectedDescription: translate(routeCase.locale, "seo.routeDescription", {
          origin: routeCase.origin,
          destination: routeCase.destination,
        }),
        expectedHeading: translate(routeCase.locale, "routePage.heading", {
          origin: routeCase.origin,
          destination: routeCase.destination,
        }),
        expectedOgLocale: routeCase.expectedOgLocale,
        expectedOgAlternateLocale: routeCase.expectedOgAlternateLocale,
        expectedOgImagePathname: "/opengraph-image",
        expectedBodyFragments: [
          routeCase.expectedSummaryHeading,
          routeCase.expectedStopsHeading,
          "756 km",
          routeCase.expectedDuration,
          "A7 | AS Fulda-Mitte",
          "A7 | Kasseler Berge - Hann. Münden",
          "A7 | Kreuz Hannover-Ost",
          routeCase.expectedTemperatureFragment,
          "JET Würzburg Heidingsfeld",
        ],
        expectedLinkHrefs: [
          `/${routeCase.locale}`,
          `/${routeCase.locale}/autobahn`,
          `/${routeCase.locale}/autobahn/a9`,
          `/${routeCase.locale}/autobahn/a3`,
          `/${routeCase.locale}/autobahn/a7`,
        ],
      });
    });
  }

  for (const directoryCase of [
    {
      locale: "de" as const,
      expectedOgLocale: "de_DE",
      expectedOgAlternateLocale: "en_US",
      expectedNationalHeading: "Fernautobahnen (A1–A9)",
      expectedRegionalHeading: "Regionale Autobahnen (A10–A99)",
      expectedUrbanHeading: "Stadt- & Verbindungsautobahnen (A100+)",
      expectedRoutesHeading: "Beliebte Routen in Deutschland",
      expectedSampleRoute: "München → Hamburg",
    },
    {
      locale: "en" as const,
      expectedOgLocale: "en_US",
      expectedOgAlternateLocale: "de_DE",
      expectedNationalHeading: "National Autobahnen (A1–A9)",
      expectedRegionalHeading: "Regional Autobahnen (A10–A99)",
      expectedUrbanHeading: "Urban & connector Autobahnen (A100+)",
      expectedRoutesHeading: "Popular German routes",
      expectedSampleRoute: "Munich → Hamburg",
    },
  ]) {
    test(`raw non-JS GET /${directoryCase.locale}/autobahn returns HTTP 200 ISR HTML with single localized h1, directory metadata, highlighted major motorways, numerically ordered groups, and all popular German routes`, async ({
      request,
    }) => {
      const allPresets = listTripPresets();

      const html = await assertLocalizedIsrPageSeo({
        request,
        locale: directoryCase.locale,
        path: `/${directoryCase.locale}/autobahn`,
        expectedDePath: "/de/autobahn",
        expectedEnPath: "/en/autobahn",
        expectedTitle: `${translate(directoryCase.locale, "seo.directoryTitle")} | Bahnblick`,
        expectedDescription: translate(directoryCase.locale, "seo.directoryDescription"),
        expectedHeading: translate(directoryCase.locale, "directoryPage.heading"),
        expectedOgLocale: directoryCase.expectedOgLocale,
        expectedOgAlternateLocale: directoryCase.expectedOgAlternateLocale,
        expectedOgImagePathname: "/opengraph-image",
        expectedRevalidateSeconds: 3600,
        expectedBodyFragments: [
          directoryCase.expectedNationalHeading,
          directoryCase.expectedRegionalHeading,
          directoryCase.expectedUrbanHeading,
          directoryCase.expectedRoutesHeading,
          directoryCase.expectedSampleRoute,
        ],
        expectedLinkHrefs: [
          `/${directoryCase.locale}`,
          ...MAJOR_AUTOBAHN_IDS.map(
            (id) => `/${directoryCase.locale}/autobahn/${toAutobahnSlug(id)}`,
          ),
          ...allPresets.map((preset) => `/${directoryCase.locale}/route/${preset.slug}`),
        ],
      });

      // Verify strict numeric ordering (A2 before A10, A99 before A100) in the network directory section
      await withParsedHtml(html, (document) => {
        const networkLinks = Array.from(
          document.querySelectorAll('[data-directory-section="network"] a[href]'),
        ).map((link) => link.getAttribute("href"));
        expect(networkLinks.length).toBeGreaterThanOrEqual(119);
        expect(networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a2`)).toBeLessThan(
          networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a10`),
        );
        expect(networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a99`)).toBeLessThan(
          networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a100`),
        );

        const routeLinks = document.querySelectorAll('[data-directory-section="routes"] a[href]');
        expect(routeLinks).toHaveLength(allPresets.length);
      });
    });
  }

  test("raw HTTP GET returns 404 for unknown route slugs and unsupported directory locales, and permanent 308 redirect to HTTP 200 canonical pages for mixed-case route slugs", async ({
    request,
    baseURL,
  }) => {
    await assertStatusAndRedirectMatrix({
      request,
      baseURL,
      notFoundPaths: [
        "/fr/autobahn",
        "/en/route/unknown-drive",
        "/de/route/unknown-drive",
        "/en/route/Unknown-Drive",
        "/fr/route/munich-hamburg",
      ],
      redirects: [
        { from: "/en/route/Munich-Hamburg", expectedPathname: "/en/route/munich-hamburg" },
        { from: "/de/route/FRANKFURT-COLOGNE", expectedPathname: "/de/route/frankfurt-cologne" },
      ],
    });
  });
});
