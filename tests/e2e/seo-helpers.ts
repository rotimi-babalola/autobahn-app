import { expect, type APIRequestContext } from "@playwright/test";
import { Window } from "happy-dom";
import type { Locale } from "@/i18n/types";
import { resolveSiteUrl } from "@/lib/site-url";

export const EXPECTED_OG_IMAGE_DIMENSIONS = { width: 1200, height: 630 } as const;

const HAPPY_DOM_SAFE_SETTINGS = {
  disableJavaScriptEvaluation: true,
  disableJavaScriptFileLoading: true,
  disableCSSFileLoading: true,
  disableIframePageLoading: true,
} as const;

export type ParsedDocument = Window["document"];

export interface QueryableHead {
  querySelectorAll(selector: string): ArrayLike<{ getAttribute(name: string): string | null }>;
}

export async function withParsedHtml<T>(
  html: string,
  callback: (document: ParsedDocument) => T | Promise<T>,
): Promise<T> {
  const domWindow = new Window({ settings: HAPPY_DOM_SAFE_SETTINGS });
  try {
    domWindow.document.write(html);
    return await callback(domWindow.document);
  } finally {
    await domWindow.close();
  }
}

export async function withParsedXml<T>(
  xml: string,
  callback: (
    xmlDoc: ReturnType<Window["DOMParser"]["prototype"]["parseFromString"]>,
  ) => T | Promise<T>,
): Promise<T> {
  const domWindow = new Window({ settings: HAPPY_DOM_SAFE_SETTINGS });
  try {
    const xmlDoc = new domWindow.DOMParser().parseFromString(xml, "application/xml");
    return await callback(xmlDoc);
  } finally {
    await domWindow.close();
  }
}

export function getUniqueHeadAttribute(
  head: QueryableHead,
  selector: string,
  attribute: string,
): string {
  const matches = head.querySelectorAll(selector);
  expect(matches.length, `Expected exactly one <head> element matching ${selector}`).toBe(1);
  const value = matches[0]?.getAttribute(attribute);
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Expected non-empty attribute "${attribute}" on ${selector}`);
  }
  return value;
}

export function getHreflangMap(head: QueryableHead): Record<string, string> {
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

export function assertHeadSocialImages(params: {
  readonly head: QueryableHead;
  readonly labelPrefix: string;
  readonly expectedOrigin: string;
  readonly expectedPathname?: string;
}): URL {
  const ogImageUrl = assertSocialImageContract({
    label: `${params.labelPrefix} og:image`,
    rawUrl: getUniqueHeadAttribute(params.head, 'meta[property="og:image"]', "content"),
    width: getUniqueHeadAttribute(params.head, 'meta[property="og:image:width"]', "content"),
    height: getUniqueHeadAttribute(params.head, 'meta[property="og:image:height"]', "content"),
    alt: getUniqueHeadAttribute(params.head, 'meta[property="og:image:alt"]', "content"),
    expectedOrigin: params.expectedOrigin,
    expectedPathname: params.expectedPathname,
  });
  expect(getUniqueHeadAttribute(params.head, 'meta[property="og:image:type"]', "content")).toBe(
    "image/png",
  );

  const twitterImageUrl = assertSocialImageContract({
    label: `${params.labelPrefix} twitter:image`,
    rawUrl: getUniqueHeadAttribute(params.head, 'meta[name="twitter:image"]', "content"),
    width: getUniqueHeadAttribute(params.head, 'meta[name="twitter:image:width"]', "content"),
    height: getUniqueHeadAttribute(params.head, 'meta[name="twitter:image:height"]', "content"),
    alt: getUniqueHeadAttribute(params.head, 'meta[name="twitter:image:alt"]', "content"),
    expectedOrigin: params.expectedOrigin,
    expectedPathname: params.expectedPathname,
  });
  expect(twitterImageUrl.href).toBe(ogImageUrl.href);

  return ogImageUrl;
}

export interface LocalizedIsrPageSeoAssertion {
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

export async function assertLocalizedIsrPageSeo(
  params: LocalizedIsrPageSeoAssertion,
): Promise<string> {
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
  await withParsedHtml(html, (document) => {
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
      assertHeadSocialImages({
        head,
        labelPrefix: params.path,
        expectedOrigin: new URL(expectedSiteUrl).origin,
        expectedPathname: params.expectedOgImagePathname,
      });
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
  });

  return html;
}

export async function assertStatusAndRedirectMatrix(params: {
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
