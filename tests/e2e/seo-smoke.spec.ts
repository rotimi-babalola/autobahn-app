import { expect, test } from "@playwright/test";
import { Window } from "happy-dom";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { translate } from "@/i18n/translate";
import { LOCALE_COOKIE_NAME, type Locale } from "@/i18n/types";
import { resolveSiteUrl } from "@/lib/site-url";
import { assertValidPng } from "../helpers/png";

const EXPECTED_OG_IMAGE_DIMENSIONS = { width: 1200, height: 630 } as const;

interface QueryableHead {
  querySelectorAll(selector: string): ArrayLike<{ getAttribute(name: string): string | null }>;
}

function getUniqueHeadAttribute(head: QueryableHead, selector: string, attribute: string): string {
  const matches = head.querySelectorAll(selector);
  expect(matches.length, `Expected exactly one <head> element matching ${selector}`).toBe(1);
  const value = matches[0]?.getAttribute(attribute);
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Expected non-empty attribute "${attribute}" on ${selector}`);
  }
  return value;
}

function getHreflangMap(head: QueryableHead): Record<string, string> {
  const links = head.querySelectorAll('link[rel="alternate"][hreflang]');
  const result: Record<string, string> = {};
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const hreflang = link?.getAttribute("hreflang");
    const href = link?.getAttribute("href");
    if (typeof hreflang !== "string" || hreflang.length === 0) {
      throw new Error(`Expected non-empty "hreflang" attribute on alternate link #${i + 1}`);
    }
    if (typeof href !== "string" || href.length === 0) {
      throw new Error(`Expected non-empty "href" attribute on alternate link "${hreflang}"`);
    }
    expect(
      Object.prototype.hasOwnProperty.call(result, hreflang),
      `Expected unique hreflang="${hreflang}" link in <head>`,
    ).toBe(false);
    result[hreflang] = new URL(href).href;
  }
  return result;
}

function assertSocialImageContract(params: {
  readonly label: string;
  readonly rawUrl: string;
  readonly width: string;
  readonly height: string;
  readonly alt: string;
  readonly expectedOrigin: string;
}): URL {
  const parsedUrl = new URL(params.rawUrl);
  expect(parsedUrl.origin, `${params.label} origin`).toBe(params.expectedOrigin);
  expect(parsedUrl.pathname, `${params.label} pathname`).toBe("/opengraph-image");
  expect(params.width, `${params.label} width`).toBe(String(EXPECTED_OG_IMAGE_DIMENSIONS.width));
  expect(params.height, `${params.label} height`).toBe(String(EXPECTED_OG_IMAGE_DIMENSIONS.height));
  expect(params.alt, `${params.label} alt`).toContain("Bahnblick");
  return parsedUrl;
}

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

test.describe("Technical SEO, Localized SSR & Root Middleware Smoke Verification", () => {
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
      const domWindow = new Window({
        settings: {
          disableJavaScriptEvaluation: true,
          disableJavaScriptFileLoading: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true,
        },
      });

      let ogImageUrl: URL;
      try {
        domWindow.document.write(html);
        const { document } = domWindow;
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

        ogImageUrl = assertSocialImageContract({
          label: "og:image",
          rawUrl: getUniqueHeadAttribute(head, 'meta[property="og:image"]', "content"),
          width: getUniqueHeadAttribute(head, 'meta[property="og:image:width"]', "content"),
          height: getUniqueHeadAttribute(head, 'meta[property="og:image:height"]', "content"),
          alt: getUniqueHeadAttribute(head, 'meta[property="og:image:alt"]', "content"),
          expectedOrigin,
        });
        expect(getUniqueHeadAttribute(head, 'meta[property="og:image:type"]', "content")).toBe(
          "image/png",
        );

        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:card"]', "content")).toBe(
          "summary_large_image",
        );
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:title"]', "content")).toBe(title);
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:description"]', "content")).toBe(
          description,
        );

        const twitterImageUrl = assertSocialImageContract({
          label: "twitter:image",
          rawUrl: getUniqueHeadAttribute(head, 'meta[name="twitter:image"]', "content"),
          width: getUniqueHeadAttribute(head, 'meta[name="twitter:image:width"]', "content"),
          height: getUniqueHeadAttribute(head, 'meta[name="twitter:image:height"]', "content"),
          alt: getUniqueHeadAttribute(head, 'meta[name="twitter:image:alt"]', "content"),
          expectedOrigin,
        });
        expect(twitterImageUrl.href).toBe(ogImageUrl.href);

        const bodyText = document.body.textContent ?? "";
        for (const visibleString of localeCase.expectedVisibleStrings) {
          expect(
            bodyText,
            `Expected /${localeCase.locale} SSR HTML to include "${visibleString}"`,
          ).toContain(visibleString);
        }
      } finally {
        await domWindow.close();
      }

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

    await test.step("Verify /sitemap.xml returns valid localized XML with reciprocal hreflang alternates without redirect", async () => {
      const expectedDeUrl = `${expectedSiteUrl}/de`;
      const expectedEnUrl = `${expectedSiteUrl}/en`;
      const expectedAlternates = {
        de: expectedDeUrl,
        en: expectedEnUrl,
        "x-default": expectedEnUrl,
      };

      const response = await request.get("/sitemap.xml", {
        maxRedirects: 0,
        headers: germanHeaders,
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/xml/i);

      const xml = await response.text();
      expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(xml).not.toMatch(/(?<!:)\/\//);

      const domWindow = new Window({
        settings: {
          disableJavaScriptEvaluation: true,
          disableJavaScriptFileLoading: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true,
        },
      });

      try {
        const xmlDoc = new domWindow.DOMParser().parseFromString(xml, "application/xml");
        expect(xmlDoc.querySelector("parsererror")).toBeNull();

        const urlset = xmlDoc.documentElement;
        expect(urlset.tagName.toLowerCase()).toBe("urlset");
        expect(urlset.getAttribute("xmlns")).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
        expect(urlset.getAttribute("xmlns:xhtml")).toBe("http://www.w3.org/1999/xhtml");

        const urlElements = Array.from(urlset.children).filter(
          (child) => child.tagName.toLowerCase() === "url",
        );
        expect(urlElements).toHaveLength(2);

        const parsedEntries = urlElements.map((urlEl) => {
          const children = Array.from(urlEl.children);
          const locElements = children.filter((child) => child.tagName.toLowerCase() === "loc");
          expect(locElements).toHaveLength(1);
          const loc = locElements[0]?.textContent?.trim() ?? "";
          expect(loc).toMatch(/^https?:\/\//);
          expect(loc).not.toMatch(/\/$/);

          const xhtmlLinks = children.filter(
            (child) => child.tagName.toLowerCase() === "xhtml:link",
          );
          const alternates: Record<string, string> = {};
          for (const link of xhtmlLinks) {
            expect(link.getAttribute("rel")).toBe("alternate");
            const hreflang = link.getAttribute("hreflang") ?? "";
            const href = link.getAttribute("href") ?? "";
            expect(hreflang.length).toBeGreaterThan(0);
            expect(href).toMatch(/^https?:\/\//);
            expect(href).not.toMatch(/\/$/);
            expect(
              Object.prototype.hasOwnProperty.call(alternates, hreflang),
              `Expected unique xhtml:link hreflang="${hreflang}" inside <url> for ${loc}`,
            ).toBe(false);
            alternates[hreflang] = href;
          }

          return { loc, alternates };
        });

        expect(parsedEntries).toEqual([
          { loc: expectedDeUrl, alternates: expectedAlternates },
          { loc: expectedEnUrl, alternates: expectedAlternates },
        ]);
      } finally {
        await domWindow.close();
      }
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
      const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
      const expectedDeHref = new URL("/de/autobahn/a3", expectedSiteUrl).href;
      const expectedEnHref = new URL("/en/autobahn/a3", expectedSiteUrl).href;
      const expectedCanonicalHref = new URL(`/${corridorCase.locale}/autobahn/a3`, expectedSiteUrl)
        .href;
      const expectedTitle = `${translate(corridorCase.locale, "seo.corridorTitle", { roadId: "A3" })} | Bahnblick`;
      const expectedDescription = translate(corridorCase.locale, "seo.corridorDescription", {
        roadId: "A3",
      });
      const expectedHeading = translate(corridorCase.locale, "corridorPage.heading", {
        roadId: "A3",
      });

      const response = await request.get(`/${corridorCase.locale}/autobahn/a3`, {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^text\/html\b/i);
      expect(response.headers()["cache-control"]).toMatch(/s-maxage=300\b/i);

      const html = await response.text();
      const domWindow = new Window({
        settings: {
          disableJavaScriptEvaluation: true,
          disableJavaScriptFileLoading: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true,
        },
      });

      try {
        domWindow.document.write(html);
        const { document } = domWindow;
        const { head } = document;

        expect(document.documentElement.getAttribute("lang")).toBe(corridorCase.locale);

        const h1Elements = document.querySelectorAll("h1");
        expect(h1Elements).toHaveLength(1);
        expect(h1Elements[0]?.textContent?.trim()).toBe(expectedHeading);
        expect(document.querySelector("header h1")).toBeNull();

        expect(document.title).toBe(expectedTitle);
        expect(getUniqueHeadAttribute(head, 'meta[name="description"]', "content")).toBe(
          expectedDescription,
        );
        expect(new URL(getUniqueHeadAttribute(head, 'link[rel="canonical"]', "href")).href).toBe(
          expectedCanonicalHref,
        );

        expect(getHreflangMap(head)).toEqual({
          de: expectedDeHref,
          en: expectedEnHref,
          "x-default": expectedEnHref,
        });

        expect(getUniqueHeadAttribute(head, 'meta[property="og:title"]', "content")).toBe(
          expectedTitle,
        );
        expect(getUniqueHeadAttribute(head, 'meta[property="og:description"]', "content")).toBe(
          expectedDescription,
        );
        expect(
          new URL(getUniqueHeadAttribute(head, 'meta[property="og:url"]', "content")).href,
        ).toBe(expectedCanonicalHref);
        expect(getUniqueHeadAttribute(head, 'meta[property="og:locale"]', "content")).toBe(
          corridorCase.expectedOgLocale,
        );
        expect(
          getUniqueHeadAttribute(head, 'meta[property="og:locale:alternate"]', "content"),
        ).toBe(corridorCase.expectedOgAlternateLocale);
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:card"]', "content")).toBe(
          "summary_large_image",
        );
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:title"]', "content")).toBe(
          expectedTitle,
        );

        const bodyText = document.body.textContent ?? "";
        expect(bodyText).toContain(corridorCase.expectedSummaryHeading);
        expect(bodyText).toContain(corridorCase.expectedStopsHeading);
        // Real closures, roadworks, warnings, weather, and fuel stops present without JS
        expect(bodyText).toContain("A3 | AS Aschaffenburg-West");
        expect(bodyText).toContain("A3 | Würzburg-Heidingsfeld - Randersacker");
        expect(bodyText).toContain("A3 | Seligenstädter Dreieck");
        expect(bodyText).toContain(corridorCase.expectedTemperatureFragment);
        expect(bodyText).toContain("JET OFFENBACH SÜDRING");
      } finally {
        await domWindow.close();
      }
    });
  }

  test("raw HTTP GET returns 404 for invalid/absent corridor IDs and permanent 308 redirect to HTTP 200 canonical pages for uppercase or spaced corridor IDs", async ({
    request,
    baseURL,
  }) => {
    for (const invalidPath of [
      "/de/autobahn/invalid",
      "/en/autobahn/a999",
      "/en/autobahn/A999",
      "/fr/autobahn/a3",
    ]) {
      const response = await request.get(invalidPath, { maxRedirects: 0 });
      expect(response.status(), `Expected 404 for ${invalidPath}`).toBe(404);
      expect(
        response.headers()["location"],
        `Expected no redirect for ${invalidPath}`,
      ).toBeUndefined();
    }

    for (const redirectCase of [
      { from: "/de/autobahn/A3", expectedPathname: "/de/autobahn/a3" },
      { from: "/en/autobahn/a%203", expectedPathname: "/en/autobahn/a3" },
      { from: "/de/autobahn/A%203", expectedPathname: "/de/autobahn/a3" },
      { from: "/de/autobahn/A4", expectedPathname: "/de/autobahn/a4" },
    ]) {
      const response = await request.get(redirectCase.from, { maxRedirects: 0 });
      expect(response.status(), `Expected 308 permanent redirect for ${redirectCase.from}`).toBe(
        308,
      );
      const location = response.headers()["location"];
      expect(location, `Expected Location header for ${redirectCase.from}`).toBeDefined();
      const resolved = new URL(location ?? "", baseURL);
      expect(resolved.pathname, `Expected canonical redirect target for ${redirectCase.from}`).toBe(
        redirectCase.expectedPathname,
      );

      const targetResponse = await request.get(redirectCase.expectedPathname, { maxRedirects: 0 });
      expect(
        targetResponse.status(),
        `Expected canonical target ${redirectCase.expectedPathname} to return HTTP 200 (never 404)`,
      ).toBe(200);
    }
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
      const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
      const expectedDeHref = new URL("/de/route/munich-hamburg", expectedSiteUrl).href;
      const expectedEnHref = new URL("/en/route/munich-hamburg", expectedSiteUrl).href;
      const expectedCanonicalHref = new URL(
        `/${routeCase.locale}/route/munich-hamburg`,
        expectedSiteUrl,
      ).href;
      const expectedTitle = `${translate(routeCase.locale, "seo.routeTitle", {
        origin: routeCase.origin,
        destination: routeCase.destination,
      })} | Bahnblick`;
      const expectedDescription = translate(routeCase.locale, "seo.routeDescription", {
        origin: routeCase.origin,
        destination: routeCase.destination,
      });
      const expectedHeading = translate(routeCase.locale, "routePage.heading", {
        origin: routeCase.origin,
        destination: routeCase.destination,
      });

      const response = await request.get(`/${routeCase.locale}/route/munich-hamburg`, {
        maxRedirects: 0,
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^text\/html\b/i);
      expect(response.headers()["cache-control"]).toMatch(/s-maxage=300\b/i);

      const html = await response.text();
      const domWindow = new Window({
        settings: {
          disableJavaScriptEvaluation: true,
          disableJavaScriptFileLoading: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true,
        },
      });

      try {
        domWindow.document.write(html);
        const { document } = domWindow;
        const { head } = document;

        expect(document.documentElement.getAttribute("lang")).toBe(routeCase.locale);

        const h1Elements = document.querySelectorAll("h1");
        expect(h1Elements).toHaveLength(1);
        expect(h1Elements[0]?.textContent?.trim()).toBe(expectedHeading);
        expect(document.querySelector("header h1")).toBeNull();

        expect(document.title).toBe(expectedTitle);
        expect(getUniqueHeadAttribute(head, 'meta[name="description"]', "content")).toBe(
          expectedDescription,
        );
        expect(new URL(getUniqueHeadAttribute(head, 'link[rel="canonical"]', "href")).href).toBe(
          expectedCanonicalHref,
        );

        expect(getHreflangMap(head)).toEqual({
          de: expectedDeHref,
          en: expectedEnHref,
          "x-default": expectedEnHref,
        });

        expect(getUniqueHeadAttribute(head, 'meta[property="og:title"]', "content")).toBe(
          expectedTitle,
        );
        expect(getUniqueHeadAttribute(head, 'meta[property="og:description"]', "content")).toBe(
          expectedDescription,
        );
        expect(
          new URL(getUniqueHeadAttribute(head, 'meta[property="og:url"]', "content")).href,
        ).toBe(expectedCanonicalHref);
        expect(getUniqueHeadAttribute(head, 'meta[property="og:locale"]', "content")).toBe(
          routeCase.expectedOgLocale,
        );
        expect(
          getUniqueHeadAttribute(head, 'meta[property="og:locale:alternate"]', "content"),
        ).toBe(routeCase.expectedOgAlternateLocale);
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:card"]', "content")).toBe(
          "summary_large_image",
        );
        expect(getUniqueHeadAttribute(head, 'meta[name="twitter:title"]', "content")).toBe(
          expectedTitle,
        );

        const bodyText = document.body.textContent ?? "";
        expect(bodyText).toContain(routeCase.expectedSummaryHeading);
        expect(bodyText).toContain(routeCase.expectedStopsHeading);
        // Real route metrics, closures, roadworks, warnings, weather, and fuel stops without JS
        expect(bodyText).toContain("756 km");
        expect(bodyText).toContain(routeCase.expectedDuration);
        expect(bodyText).toContain("A7 | AS Fulda-Mitte");
        expect(bodyText).toContain("A7 | Kasseler Berge - Hann. Münden");
        expect(bodyText).toContain("A7 | Kreuz Hannover-Ost");
        expect(bodyText).toContain(routeCase.expectedTemperatureFragment);
        expect(bodyText).toContain("JET Würzburg Heidingsfeld");
      } finally {
        await domWindow.close();
      }
    });
  }

  test("raw HTTP GET returns 404 for unknown route slugs and permanent 308 redirect to HTTP 200 canonical pages for mixed-case route slugs", async ({
    request,
    baseURL,
  }) => {
    for (const invalidPath of [
      "/en/route/unknown-drive",
      "/de/route/unknown-drive",
      "/en/route/Unknown-Drive",
      "/fr/route/munich-hamburg",
    ]) {
      const response = await request.get(invalidPath, { maxRedirects: 0 });
      expect(response.status(), `Expected 404 for ${invalidPath}`).toBe(404);
      expect(
        response.headers()["location"],
        `Expected no redirect for ${invalidPath}`,
      ).toBeUndefined();
    }

    for (const redirectCase of [
      { from: "/en/route/Munich-Hamburg", expectedPathname: "/en/route/munich-hamburg" },
      { from: "/de/route/FRANKFURT-COLOGNE", expectedPathname: "/de/route/frankfurt-cologne" },
    ]) {
      const response = await request.get(redirectCase.from, { maxRedirects: 0 });
      expect(response.status(), `Expected 308 permanent redirect for ${redirectCase.from}`).toBe(
        308,
      );
      const location = response.headers()["location"];
      expect(location, `Expected Location header for ${redirectCase.from}`).toBeDefined();
      const resolved = new URL(location ?? "", baseURL);
      expect(resolved.pathname, `Expected canonical redirect target for ${redirectCase.from}`).toBe(
        redirectCase.expectedPathname,
      );

      const targetResponse = await request.get(redirectCase.expectedPathname, { maxRedirects: 0 });
      expect(
        targetResponse.status(),
        `Expected canonical target ${redirectCase.expectedPathname} to return HTTP 200 (never 404)`,
      ).toBe(200);
    }
  });
});
