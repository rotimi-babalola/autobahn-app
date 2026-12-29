import { expect, test, type APIRequestContext } from "@playwright/test";
import { Window } from "happy-dom";
import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { translate } from "@/i18n/translate";
import { LOCALE_COOKIE_NAME, type Locale } from "@/i18n/types";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { resolveSiteUrl } from "@/lib/site-url";
import { FEATURED_ROUTE_PRESETS, listTripPresets } from "@/lib/trip-presets";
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
  readonly expectedPathname?: string;
}): URL {
  const parsedUrl = new URL(params.rawUrl);
  expect(parsedUrl.origin, `${params.label} origin`).toBe(params.expectedOrigin);
  expect(parsedUrl.pathname, `${params.label} pathname`).toBe(
    params.expectedPathname ?? "/opengraph-image",
  );
  expect(params.width, `${params.label} width`).toBe(String(EXPECTED_OG_IMAGE_DIMENSIONS.width));
  expect(params.height, `${params.label} height`).toBe(String(EXPECTED_OG_IMAGE_DIMENSIONS.height));
  expect(params.alt, `${params.label} alt`).toContain("Bahnblick");
  return parsedUrl;
}

interface LocalizedIsrPageSeoAssertion {
  readonly request: APIRequestContext;
  readonly locale: Locale;
  readonly path: string;
  readonly expectedDePath: string;
  readonly expectedEnPath: string;
  readonly expectedTitle: string;
  readonly expectedDescription: string;
  readonly expectedHeading: string;
  readonly expectedOgLocale: string;
  readonly expectedOgAlternateLocale: string;
  readonly expectedOgImagePathname?: string;
  readonly expectedRevalidateSeconds?: number;
  readonly expectedBodyFragments: readonly string[];
  readonly expectedLinkHrefs?: readonly string[];
}

async function assertLocalizedIsrPageSeo(params: LocalizedIsrPageSeoAssertion): Promise<void> {
  const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
  const expectedDeHref = new URL(params.expectedDePath, expectedSiteUrl).href;
  const expectedEnHref = new URL(params.expectedEnPath, expectedSiteUrl).href;
  const expectedCanonicalHref = new URL(params.path, expectedSiteUrl).href;
  const expectedRevalidateSeconds = params.expectedRevalidateSeconds ?? 300;

  const response = await params.request.get(params.path, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^text\/html\b/i);
  expect(response.headers()["cache-control"]).toMatch(
    new RegExp(`s-maxage=${expectedRevalidateSeconds}\\b`, "i"),
  );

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

    expect(document.documentElement.getAttribute("lang")).toBe(params.locale);

    const h1Elements = document.querySelectorAll("h1");
    expect(h1Elements).toHaveLength(1);
    expect(h1Elements[0]?.textContent?.trim()).toBe(params.expectedHeading);
    expect(document.querySelector("header h1")).toBeNull();

    expect(document.title).toBe(params.expectedTitle);
    expect(getUniqueHeadAttribute(head, 'meta[name="description"]', "content")).toBe(
      params.expectedDescription,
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
      params.expectedTitle,
    );
    expect(getUniqueHeadAttribute(head, 'meta[property="og:description"]', "content")).toBe(
      params.expectedDescription,
    );
    expect(new URL(getUniqueHeadAttribute(head, 'meta[property="og:url"]', "content")).href).toBe(
      expectedCanonicalHref,
    );
    expect(getUniqueHeadAttribute(head, 'meta[property="og:locale"]', "content")).toBe(
      params.expectedOgLocale,
    );
    expect(getUniqueHeadAttribute(head, 'meta[property="og:locale:alternate"]', "content")).toBe(
      params.expectedOgAlternateLocale,
    );
    expect(getUniqueHeadAttribute(head, 'meta[name="twitter:card"]', "content")).toBe(
      "summary_large_image",
    );
    expect(getUniqueHeadAttribute(head, 'meta[name="twitter:title"]', "content")).toBe(
      params.expectedTitle,
    );

    if (params.expectedOgImagePathname !== undefined) {
      const expectedOrigin = new URL(expectedSiteUrl).origin;
      const ogImageUrl = assertSocialImageContract({
        label: `${params.path} og:image`,
        rawUrl: getUniqueHeadAttribute(head, 'meta[property="og:image"]', "content"),
        width: getUniqueHeadAttribute(head, 'meta[property="og:image:width"]', "content"),
        height: getUniqueHeadAttribute(head, 'meta[property="og:image:height"]', "content"),
        alt: getUniqueHeadAttribute(head, 'meta[property="og:image:alt"]', "content"),
        expectedOrigin,
        expectedPathname: params.expectedOgImagePathname,
      });
      expect(getUniqueHeadAttribute(head, 'meta[property="og:image:type"]', "content")).toBe(
        "image/png",
      );

      const twitterImageUrl = assertSocialImageContract({
        label: `${params.path} twitter:image`,
        rawUrl: getUniqueHeadAttribute(head, 'meta[name="twitter:image"]', "content"),
        width: getUniqueHeadAttribute(head, 'meta[name="twitter:image:width"]', "content"),
        height: getUniqueHeadAttribute(head, 'meta[name="twitter:image:height"]', "content"),
        alt: getUniqueHeadAttribute(head, 'meta[name="twitter:image:alt"]', "content"),
        expectedOrigin,
        expectedPathname: params.expectedOgImagePathname,
      });
      expect(twitterImageUrl.href).toBe(ogImageUrl.href);
    }

    const bodyText = document.body.textContent ?? "";
    for (const fragment of params.expectedBodyFragments) {
      expect(bodyText, `Expected ${params.path} SSR HTML to include "${fragment}"`).toContain(
        fragment,
      );
    }

    if (params.expectedLinkHrefs) {
      const renderedHrefs = new Set(
        Array.from(document.querySelectorAll("a[href]")).map((link) => link.getAttribute("href")),
      );
      for (const expectedHref of params.expectedLinkHrefs) {
        expect(
          renderedHrefs.has(expectedHref),
          `Expected ${params.path} SSR HTML to contain crawlable link <a href="${expectedHref}">`,
        ).toBe(true);
      }
    }
  } finally {
    await domWindow.close();
  }
}

async function assertStatusAndRedirectMatrix(params: {
  readonly request: APIRequestContext;
  readonly baseURL: string | undefined;
  readonly notFoundPaths: readonly string[];
  readonly redirects: ReadonlyArray<{ readonly from: string; readonly expectedPathname: string }>;
}): Promise<void> {
  for (const invalidPath of params.notFoundPaths) {
    const response = await params.request.get(invalidPath, { maxRedirects: 0 });
    expect(response.status(), `Expected 404 for ${invalidPath}`).toBe(404);
    expect(
      response.headers()["location"],
      `Expected no redirect for ${invalidPath}`,
    ).toBeUndefined();
  }

  for (const redirectCase of params.redirects) {
    const response = await params.request.get(redirectCase.from, { maxRedirects: 0 });
    expect(response.status(), `Expected 308 permanent redirect for ${redirectCase.from}`).toBe(308);
    const location = response.headers()["location"];
    expect(location, `Expected Location header for ${redirectCase.from}`).toBeDefined();
    const resolved = new URL(location ?? "", params.baseURL);
    expect(resolved.pathname, `Expected canonical redirect target for ${redirectCase.from}`).toBe(
      redirectCase.expectedPathname,
    );

    const targetResponse = await params.request.get(redirectCase.expectedPathname, {
      maxRedirects: 0,
    });
    expect(
      targetResponse.status(),
      `Expected canonical target ${redirectCase.expectedPathname} to return HTTP 200 (never 404)`,
    ).toBe(200);
  }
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

    await test.step("Verify /sitemap.xml returns valid localized XML covering home, directory, valid Autobahn corridors, and all curated routes with priority tiers and reciprocal hreflang alternates", async () => {
      const allPresets = listTripPresets();
      const majorSlugs = new Set(MAJOR_AUTOBAHN_IDS.map((id) => toAutobahnSlug(id)));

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
        expect(urlElements.length).toBeGreaterThanOrEqual((1 + 1 + 119 + allPresets.length) * 2);

        const byLoc = new Map<
          string,
          {
            readonly loc: string;
            readonly changefreq: string;
            readonly priority: number;
            readonly alternates: Record<string, string>;
          }
        >();

        for (const urlEl of urlElements) {
          const children = Array.from(urlEl.children);
          const locElements = children.filter((child) => child.tagName.toLowerCase() === "loc");
          expect(locElements).toHaveLength(1);
          const loc = locElements[0]?.textContent?.trim() ?? "";
          expect(loc).toMatch(/^https?:\/\//);
          expect(loc).not.toMatch(/\/$/);
          expect(byLoc.has(loc), `Expected unique <loc> URL in /sitemap.xml: ${loc}`).toBe(false);

          const changefreq =
            children
              .find((child) => child.tagName.toLowerCase() === "changefreq")
              ?.textContent?.trim() ?? "";
          const priorityText =
            children
              .find((child) => child.tagName.toLowerCase() === "priority")
              ?.textContent?.trim() ?? "";
          const priority = Number(priorityText);
          expect(Number.isFinite(priority), `Expected numeric <priority> for ${loc}`).toBe(true);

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

          const parsedLoc = new URL(loc);
          const subPath = parsedLoc.pathname.replace(/^\/(de|en)/, "");
          const expectedDe = `${expectedSiteUrl}/de${subPath}`;
          const expectedEn = `${expectedSiteUrl}/en${subPath}`;
          expect(alternates, `Expected reciprocal alternates for ${loc}`).toEqual({
            de: expectedDe,
            en: expectedEn,
            "x-default": expectedEn,
          });

          byLoc.set(loc, { loc, changefreq, priority, alternates });
        }

        // Home entries: priority 1.0, daily
        for (const locale of ["de", "en"] as const) {
          expect(byLoc.get(`${expectedSiteUrl}/${locale}`)).toMatchObject({
            changefreq: "daily",
            priority: 1,
          });
        }

        // Directory entries: priority 0.9, daily
        for (const locale of ["de", "en"] as const) {
          expect(byLoc.get(`${expectedSiteUrl}/${locale}/autobahn`)).toMatchObject({
            changefreq: "daily",
            priority: 0.9,
          });
        }

        // Major motorways (A1, A2, A3, A5, A7, A9): priority 0.9, hourly
        for (const majorRoadId of MAJOR_AUTOBAHN_IDS) {
          const slug = toAutobahnSlug(majorRoadId);
          for (const locale of ["de", "en"] as const) {
            expect(byLoc.get(`${expectedSiteUrl}/${locale}/autobahn/${slug}`)).toMatchObject({
              changefreq: "hourly",
              priority: 0.9,
            });
          }
        }

        // Remaining valid motorways across national/regional/urban groups: priority 0.7, hourly
        const corridorSlugsDe = new Set<string>();
        for (const [loc, entry] of byLoc) {
          const match = /^\/de\/autobahn\/(a\d{1,3})$/.exec(new URL(loc).pathname);
          if (!match) {
            continue;
          }
          const slug = match[1] ?? "";
          corridorSlugsDe.add(slug);
          expect(entry.changefreq).toBe("hourly");
          expect(entry.priority).toBe(majorSlugs.has(slug) ? 0.9 : 0.7);
          expect(byLoc.get(`${expectedSiteUrl}/en/autobahn/${slug}`)).toMatchObject({
            changefreq: "hourly",
            priority: majorSlugs.has(slug) ? 0.9 : 0.7,
          });
        }
        expect(corridorSlugsDe.size).toBeGreaterThanOrEqual(119);
        for (const sampleRemainingSlug of ["a4", "a10", "a99", "a100", "a995"]) {
          expect(corridorSlugsDe.has(sampleRemainingSlug)).toBe(true);
        }

        // All curated popular German city-pair routes: priority 0.8, hourly
        for (const preset of allPresets) {
          for (const locale of ["de", "en"] as const) {
            expect(byLoc.get(`${expectedSiteUrl}/${locale}/route/${preset.slug}`)).toMatchObject({
              changefreq: "hourly",
              priority: 0.8,
            });
          }
        }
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
      expectedNationalHeading: "National trunks (A1–A9)",
      expectedRegionalHeading: "Regional motorways (A10–A99)",
      expectedUrbanHeading: "Urban & connector motorways (A100+)",
      expectedRoutesHeading: "Popular German routes",
      expectedSampleRoute: "Munich → Hamburg",
    },
  ]) {
    test(`raw non-JS GET /${directoryCase.locale}/autobahn returns HTTP 200 ISR HTML with single localized h1, directory metadata, highlighted major motorways, numerically ordered groups, and all popular German routes`, async ({
      request,
    }) => {
      const allPresets = listTripPresets();

      await assertLocalizedIsrPageSeo({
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
      const response = await request.get(`/${directoryCase.locale}/autobahn`, { maxRedirects: 0 });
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
        const networkLinks = Array.from(
          domWindow.document.querySelectorAll('[data-directory-section="network"] a[href]'),
        ).map((link) => link.getAttribute("href"));
        expect(networkLinks.length).toBeGreaterThanOrEqual(119);
        expect(networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a2`)).toBeLessThan(
          networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a10`),
        );
        expect(networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a99`)).toBeLessThan(
          networkLinks.indexOf(`/${directoryCase.locale}/autobahn/a100`),
        );

        const routeLinks = domWindow.document.querySelectorAll(
          '[data-directory-section="routes"] a[href]',
        );
        expect(routeLinks).toHaveLength(allPresets.length);
      } finally {
        await domWindow.close();
      }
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

  test("corridor og:image and twitter:image URLs advertised on /de/autobahn/a3 and /en/autobahn/a7 serve valid 1200x630 PNGs while invalid corridor OG paths return HTTP 404", async ({
    request,
  }) => {
    const expectedOrigin = new URL(resolveSiteUrl(process.env.SITE_URL)).origin;
    const pngPayloads: Uint8Array[] = [];

    for (const corridorOgCase of [
      {
        pagePath: "/de/autobahn/a3",
        expectedOgPathname: "/de/autobahn/a3/opengraph-image",
      },
      {
        pagePath: "/en/autobahn/a7",
        expectedOgPathname: "/en/autobahn/a7/opengraph-image",
      },
    ]) {
      const pageResponse = await request.get(corridorOgCase.pagePath, { maxRedirects: 0 });
      expect(pageResponse.status()).toBe(200);
      const html = await pageResponse.text();

      const domWindow = new Window({
        settings: {
          disableJavaScriptEvaluation: true,
          disableJavaScriptFileLoading: true,
          disableCSSFileLoading: true,
          disableIframePageLoading: true,
        },
      });

      let advertisedOgUrl: URL;
      try {
        domWindow.document.write(html);
        const { head } = domWindow.document;

        advertisedOgUrl = assertSocialImageContract({
          label: `${corridorOgCase.pagePath} og:image`,
          rawUrl: getUniqueHeadAttribute(head, 'meta[property="og:image"]', "content"),
          width: getUniqueHeadAttribute(head, 'meta[property="og:image:width"]', "content"),
          height: getUniqueHeadAttribute(head, 'meta[property="og:image:height"]', "content"),
          alt: getUniqueHeadAttribute(head, 'meta[property="og:image:alt"]', "content"),
          expectedOrigin,
          expectedPathname: corridorOgCase.expectedOgPathname,
        });
        expect(getUniqueHeadAttribute(head, 'meta[property="og:image:type"]', "content")).toBe(
          "image/png",
        );

        const advertisedTwitterUrl = assertSocialImageContract({
          label: `${corridorOgCase.pagePath} twitter:image`,
          rawUrl: getUniqueHeadAttribute(head, 'meta[name="twitter:image"]', "content"),
          width: getUniqueHeadAttribute(head, 'meta[name="twitter:image:width"]', "content"),
          height: getUniqueHeadAttribute(head, 'meta[name="twitter:image:height"]', "content"),
          alt: getUniqueHeadAttribute(head, 'meta[name="twitter:image:alt"]', "content"),
          expectedOrigin,
          expectedPathname: corridorOgCase.expectedOgPathname,
        });
        expect(advertisedTwitterUrl.href).toBe(advertisedOgUrl.href);
      } finally {
        await domWindow.close();
      }

      const imageResponse = await request.get(
        `${advertisedOgUrl.pathname}${advertisedOgUrl.search}`,
        { maxRedirects: 0 },
      );
      expect(imageResponse.status(), `Expected 200 for ${advertisedOgUrl.pathname}`).toBe(200);
      expect(imageResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);

      const bytes = new Uint8Array(await imageResponse.body());
      assertValidPng(bytes, EXPECTED_OG_IMAGE_DIMENSIONS);
      pngPayloads.push(bytes);
    }

    expect(pngPayloads).toHaveLength(2);
    expect(Buffer.compare(pngPayloads[0]!, pngPayloads[1]!)).not.toBe(0);

    // Invalid locales or invalid/unknown corridor IDs return HTTP 404 without redirect
    for (const invalidOgPath of [
      "/de/autobahn/invalid/opengraph-image",
      "/en/autobahn/a999/opengraph-image",
      "/en/autobahn/A999/opengraph-image",
      "/fr/autobahn/a3/opengraph-image",
    ]) {
      const invalidResponse = await request.get(invalidOgPath, { maxRedirects: 0 });
      expect(invalidResponse.status(), `Expected 404 for ${invalidOgPath}`).toBe(404);
      expect(
        invalidResponse.headers()["location"],
        `Expected no redirect for ${invalidOgPath}`,
      ).toBeUndefined();
    }
  });
});
