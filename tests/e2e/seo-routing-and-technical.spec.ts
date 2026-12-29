import { expect, test } from "@playwright/test";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { LOCALE_COOKIE_NAME, type Locale } from "@/i18n/types";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { resolveSiteUrl } from "@/lib/site-url";
import { FEATURED_ROUTE_PRESETS } from "@/lib/trip-presets";
import { assertValidPng } from "../helpers/png";
import {
  assertHeadSocialImages,
  EXPECTED_OG_IMAGE_DIMENSIONS,
  getHreflangMap,
  getUniqueHeadAttribute,
  withParsedHtml,
} from "./seo-helpers";

interface LocalizedHtmlExpectation {
  readonly locale: Locale;
  readonly expectedTitle: string;
  readonly expectedDescription: string;
  readonly expectedOgLocale: string;
  readonly expectedOgAlternateLocale: string;
  readonly expectedVisibleStrings: readonly string[];
}

const LOCALIZED_HTML_CASES: readonly LocalizedHtmlExpectation[] = [
  {
    locale: "de",
    expectedTitle: de.seo.title,
    expectedDescription: de.seo.description,
    expectedOgLocale: "de_DE",
    expectedOgAlternateLocale: "en_US",
    expectedVisibleStrings: [
      "Routenplaner",
      "Korridor-Explorer",
      "Route planen",
      "Gespeicherte Routen",
      "Bereit zur Planung",
    ],
  },
  {
    locale: "en",
    expectedTitle: en.seo.title,
    expectedDescription: en.seo.description,
    expectedOgLocale: "en_US",
    expectedOgAlternateLocale: "de_DE",
    expectedVisibleStrings: [
      "Trip Planner",
      "Corridor Explorer",
      "Plan trip",
      "Saved trips",
      "Ready to plan",
    ],
  },
];

test.describe("Localized Home SSR, Root Locale Middleware & Technical Endpoints", () => {
  for (const localeCase of LOCALIZED_HTML_CASES) {
    test(`raw non-JS GET /${localeCase.locale} returns localized HTML, canonical, reciprocal hreflang, Open Graph, and /opengraph-image tags`, async ({
      request,
    }) => {
      const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
      const expectedOrigin = new URL(expectedSiteUrl).origin;
      const expectedDeHref = new URL("/de", expectedSiteUrl).href;
      const expectedEnHref = new URL("/en", expectedSiteUrl).href;
      const expectedCanonicalHref = new URL(`/${localeCase.locale}`, expectedSiteUrl).href;

      const response = await request.get(`/${localeCase.locale}`, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^text\/html\b/i);

      const html = await response.text();
      const ogImageUrl = await withParsedHtml(html, (document) => {
        const { head } = document;

        expect(document.documentElement.getAttribute("lang")).toBe(localeCase.locale);

        const title = document.title;
        const description = getUniqueHeadAttribute(head, 'meta[name="description"]', "content");
        const canonical = getUniqueHeadAttribute(head, 'link[rel="canonical"]', "href");

        expect(title).toBe(localeCase.expectedTitle);
        expect(description).toBe(localeCase.expectedDescription);
        expect(new URL(canonical).href).toBe(expectedCanonicalHref);

        expect(getHreflangMap(head)).toEqual({
          de: expectedDeHref,
          en: expectedEnHref,
          "x-default": expectedEnHref,
        });

        expect(getUniqueHeadAttribute(head, 'meta[property="og:type"]', "content")).toBe("website");
        expect(getUniqueHeadAttribute(head, 'meta[property="og:site_name"]', "content")).toBe(
          "Bahnblick",
        );
        expect(getUniqueHeadAttribute(head, 'meta[property="og:title"]', "content")).toBe(title);
        expect(getUniqueHeadAttribute(head, 'meta[property="og:description"]', "content")).toBe(
          description,
        );
        expect(
          new URL(getUniqueHeadAttribute(head, 'meta[property="og:url"]', "content")).href,
        ).toBe(expectedCanonicalHref);
        expect(getUniqueHeadAttribute(head, 'meta[property="og:locale"]', "content")).toBe(
          localeCase.expectedOgLocale,
        );
        expect(
          getUniqueHeadAttribute(head, 'meta[property="og:locale:alternate"]', "content"),
        ).toBe(localeCase.expectedOgAlternateLocale);

        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:card"]', "content")).toBe(
          "summary_large_image",
        );
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:title"]', "content")).toBe(title);
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:description"]', "content")).toBe(
          description,
        );

        const parsedOgImageUrl = assertHeadSocialImages({
          head,
          labelPrefix: `/${localeCase.locale}`,
          expectedOrigin,
        });

        const bodyText = document.body.textContent ?? "";
        for (const visibleString of localeCase.expectedVisibleStrings) {
          expect(
            bodyText,
            `Expected /${localeCase.locale} SSR HTML to include "${visibleString}"`,
          ).toContain(visibleString);
        }

        // Verify raw non-JS HTML exposes crawlable links to directory, major corridors, and featured routes
        const renderedHrefs = new Set(
          Array.from(document.querySelectorAll("a[href]")).map((link) => link.getAttribute("href")),
        );
        expect(
          document.querySelector(`header nav a[href="/${localeCase.locale}/autobahn"]`),
          `Expected visible header nav link to /${localeCase.locale}/autobahn`,
        ).not.toBeNull();
        expect(renderedHrefs.has(`/${localeCase.locale}/autobahn`)).toBe(true);
        for (const majorRoadId of MAJOR_AUTOBAHN_IDS) {
          const expectedCorridorHref = `/${localeCase.locale}/autobahn/${toAutobahnSlug(majorRoadId)}`;
          expect(
            renderedHrefs.has(expectedCorridorHref),
            `Expected /${localeCase.locale} SSR HTML to link to ${expectedCorridorHref}`,
          ).toBe(true);
        }
        for (const preset of FEATURED_ROUTE_PRESETS) {
          const expectedRouteHref = `/${localeCase.locale}/route/${preset.slug}`;
          expect(
            renderedHrefs.has(expectedRouteHref),
            `Expected /${localeCase.locale} SSR HTML to link to ${expectedRouteHref}`,
          ).toBe(true);
        }

        return parsedOgImageUrl;
      });

      const advertisedImageResponse = await request.get(
        `${ogImageUrl.pathname}${ogImageUrl.search}`,
        { maxRedirects: 0 },
      );
      expect(advertisedImageResponse.status()).toBe(200);
      expect(advertisedImageResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);
      assertValidPng(
        new Uint8Array(await advertisedImageResponse.body()),
        EXPECTED_OG_IMAGE_DIMENSIONS,
      );
    });
  }

  test("GET / negotiates locale with HTTP 307, Vary: Accept-Language, Cookie, cookie precedence, weighted Accept-Language, and verbatim query preservation", async ({
    request,
    baseURL,
  }) => {
    const cases: ReadonlyArray<{
      readonly label: string;
      readonly path: string;
      readonly headers?: Record<string, string>;
      readonly expectedPathname: string;
      readonly expectedSearch?: string;
      readonly expectedEntries?: ReadonlyArray<readonly [string, string]>;
    }> = [
      {
        label: "NEXT_LOCALE=de cookie beats English Accept-Language",
        path: "/",
        headers: {
          Cookie: `${LOCALE_COOKIE_NAME}=de`,
          "Accept-Language": "en-US,en;q=0.9",
        },
        expectedPathname: "/de",
        expectedSearch: "",
      },
      {
        label: "NEXT_LOCALE=en cookie beats German Accept-Language",
        path: "/",
        headers: {
          Cookie: `${LOCALE_COOKIE_NAME}=en`,
          "Accept-Language": "de-DE,de;q=0.9",
        },
        expectedPathname: "/en",
        expectedSearch: "",
      },
      {
        label: "de-DE Accept-Language redirects to /de",
        path: "/",
        headers: { "Accept-Language": "de-DE,de;q=0.9,en;q=0.8" },
        expectedPathname: "/de",
        expectedSearch: "",
      },
      {
        label: "de-AT Accept-Language redirects to /de",
        path: "/",
        headers: { "Accept-Language": "de-AT" },
        expectedPathname: "/de",
        expectedSearch: "",
      },
      {
        label: "de-CH Accept-Language redirects to /de",
        path: "/",
        headers: { "Accept-Language": "de-CH,fr;q=0.8" },
        expectedPathname: "/de",
        expectedSearch: "",
      },
      {
        label: "weighted Accept-Language selects highest supported quality",
        path: "/",
        headers: { "Accept-Language": "fr-FR,fr;q=0.9,de-DE;q=0.8,en;q=0.7" },
        expectedPathname: "/de",
        expectedSearch: "",
      },
      {
        label: "ignores q=0 language entry",
        path: "/",
        headers: { "Accept-Language": "de;q=0,en;q=0.5" },
        expectedPathname: "/en",
        expectedSearch: "",
      },
      {
        label: "unsupported language defaults to /en",
        path: "/",
        headers: { "Accept-Language": "fr-FR,es-ES;q=0.9" },
        expectedPathname: "/en",
        expectedSearch: "",
      },
      {
        label: "missing Accept-Language defaults to /en",
        path: "/",
        headers: { "Accept-Language": "" },
        expectedPathname: "/en",
        expectedSearch: "",
      },
      {
        label: "preserves incoming query parameters verbatim",
        path: "/?utm_source=dach&ref=a3-live&tag=1&tag=2&empty=",
        headers: { "Accept-Language": "de-DE" },
        expectedPathname: "/de",
        expectedSearch: "?utm_source=dach&ref=a3-live&tag=1&tag=2&empty=",
      },
      {
        label: "preserves encoded query parameter values across redirect",
        path: "/?utm_source=dach&ref=a3%20live&tag=1&tag=2",
        headers: { "Accept-Language": "de-DE" },
        expectedPathname: "/de",
        expectedEntries: [
          ["utm_source", "dach"],
          ["ref", "a3 live"],
          ["tag", "1"],
          ["tag", "2"],
        ],
      },
    ];

    for (const testCase of cases) {
      const response = await request.get(testCase.path, {
        maxRedirects: 0,
        headers: testCase.headers,
      });
      expect(response.status(), testCase.label).toBe(307);

      const varyHeader = response.headers()["vary"] ?? "";
      const varyTokens = varyHeader
        .split(",")
        .map((token) => token.trim().toLowerCase())
        .filter((token) => token.length > 0);
      expect(varyTokens, `${testCase.label} Vary header`).toContain("accept-language");
      expect(varyTokens, `${testCase.label} Vary header`).toContain("cookie");

      const location = response.headers()["location"];
      expect(location, `${testCase.label} Location header`).toBeDefined();
      const resolvedLocation = new URL(location ?? "", baseURL);
      expect(resolvedLocation.pathname, testCase.label).toBe(testCase.expectedPathname);
      if (testCase.expectedSearch !== undefined) {
        expect(resolvedLocation.search, testCase.label).toBe(testCase.expectedSearch);
      }
      if (testCase.expectedEntries !== undefined) {
        expect(Array.from(resolvedLocation.searchParams.entries()), testCase.label).toEqual(
          testCase.expectedEntries,
        );
      }
    }
  });

  test("unsupported locale paths return HTTP 404 without redirecting into a loop", async ({
    request,
  }) => {
    for (const invalidPath of ["/fr", "/unknown"]) {
      const response = await request.get(invalidPath, {
        maxRedirects: 0,
        headers: {
          "Accept-Language": "de-DE",
          Cookie: `${LOCALE_COOKIE_NAME}=de`,
        },
      });
      expect(response.status(), `Expected 404 for ${invalidPath}`).toBe(404);
      expect(
        response.headers()["location"],
        `Expected no redirect for ${invalidPath}`,
      ).toBeUndefined();
    }
  });

  test("technical, metadata, static asset, and API routes stay unprefixed without locale redirection", async ({
    request,
  }) => {
    const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
    const germanHeaders = {
      "Accept-Language": "de-DE,de;q=0.9",
      Cookie: `${LOCALE_COOKIE_NAME}=de`,
    };

    await test.step("Verify /robots.txt blocks /api/ and advertises the sitemap without redirect", async () => {
      const response = await request.get("/robots.txt", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^text\/plain\b/i);

      const body = await response.text();
      expect(body).toMatch(/^User-Agent:\s*\*$/im);
      expect(body).toMatch(/^Allow:\s*\/$/im);
      expect(body).toMatch(/^Disallow:\s*\/api\/$/im);
      expect(body).toContain(`Sitemap: ${expectedSiteUrl}/sitemap.xml`);
    });

    await test.step("Verify /manifest.webmanifest returns 200 preserving start_url: '/'", async () => {
      const response = await request.get("/manifest.webmanifest", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/manifest\+json|application\/json/i);

      const manifest = (await response.json()) as { start_url?: string };
      expect(manifest.start_url).toBe("/");
    });

    await test.step("Verify /opengraph-image and public static assets return 200 without redirect", async () => {
      const ogResponse = await request.get("/opengraph-image", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(ogResponse.status()).toBe(200);
      expect(ogResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);
      assertValidPng(new Uint8Array(await ogResponse.body()), EXPECTED_OG_IMAGE_DIMENSIONS);

      const iconSvgResponse = await request.get("/icon.svg", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(iconSvgResponse.status()).toBe(200);
      expect(iconSvgResponse.headers()["content-type"]).toMatch(/^image\/svg\+xml\b/i);

      const iconPngResponse = await request.get("/icon-192.png", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(iconPngResponse.status()).toBe(200);
      expect(iconPngResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);
    });

    await test.step("Verify /api/* endpoints bypass locale redirection cleanly", async () => {
      const geocodeResponse = await request.get("/api/geocode", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(geocodeResponse.status()).toBe(400);
      expect(geocodeResponse.headers()["location"]).toBeUndefined();
      expect(geocodeResponse.headers()["content-type"]).toMatch(/^application\/json\b/i);
    });
  });
});
