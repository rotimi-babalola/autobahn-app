import { expect, test } from "@playwright/test";
import { Window } from "happy-dom";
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
  expect(params.alt, `${params.label} alt`).toContain("Autobahn Co-Pilot");
  return parsedUrl;
}

test.describe("Technical SEO & Open Graph smoke verification", () => {
  test("raw SSR HTML <head> exposes canonical URL, Open Graph, Twitter card, and /opengraph-image tags", async ({
    request,
  }) => {
    const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
    const expectedOrigin = new URL(expectedSiteUrl).origin;
    const expectedRootHref = new URL("/", expectedSiteUrl).href;

    const response = await request.get("/");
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

      const title = document.title;
      const description = getUniqueHeadAttribute(head, 'meta[name="description"]', "content");
      const canonical = getUniqueHeadAttribute(head, 'link[rel="canonical"]', "href");

      expect(title).toContain("Autobahn Co-Pilot");
      expect(new URL(canonical).href).toBe(expectedRootHref);

      expect(getUniqueHeadAttribute(head, 'meta[property="og:type"]', "content")).toBe("website");
      expect(getUniqueHeadAttribute(head, 'meta[property="og:site_name"]', "content")).toBe(
        "Autobahn Co-Pilot",
      );
      expect(getUniqueHeadAttribute(head, 'meta[property="og:title"]', "content")).toBe(title);
      expect(getUniqueHeadAttribute(head, 'meta[property="og:description"]', "content")).toBe(
        description,
      );
      expect(new URL(getUniqueHeadAttribute(head, 'meta[property="og:url"]', "content")).href).toBe(
        expectedRootHref,
      );
      expect(getUniqueHeadAttribute(head, 'meta[property="og:locale"]', "content")).toBe("en_US");
      expect(getUniqueHeadAttribute(head, 'meta[property="og:locale:alternate"]', "content")).toBe(
        "de_DE",
      );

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
    } finally {
      await domWindow.close();
    }

    // Verify the exact advertised /opengraph-image path+query resolves to a valid 1200x630 PNG.
    const advertisedImageResponse = await request.get(`${ogImageUrl.pathname}${ogImageUrl.search}`);
    expect(advertisedImageResponse.status()).toBe(200);
    expect(advertisedImageResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);
    assertValidPng(
      new Uint8Array(await advertisedImageResponse.body()),
      EXPECTED_OG_IMAGE_DIMENSIONS,
    );
  });

  test("/robots.txt, /sitemap.xml, and /opengraph-image return valid crawl and preview responses", async ({
    request,
  }) => {
    const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);

    await test.step("Verify /robots.txt blocks /api/ and advertises the sitemap", async () => {
      const response = await request.get("/robots.txt");
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^text\/plain\b/i);

      const body = await response.text();
      expect(body).toMatch(/^User-Agent:\s*\*$/im);
      expect(body).toMatch(/^Allow:\s*\/$/im);
      expect(body).toMatch(/^Disallow:\s*\/api\/$/im);
      expect(body).toContain(`Sitemap: ${expectedSiteUrl}/sitemap.xml`);
    });

    await test.step("Verify /sitemap.xml returns valid XML with the absolute root URL", async () => {
      const response = await request.get("/sitemap.xml");
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/xml/i);

      const xml = await response.text();
      expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      expect(xml).toContain("<url>");
      expect(xml).toContain(`<loc>${expectedSiteUrl}</loc>`);
      expect(xml).toContain("</urlset>");
      expect(xml).not.toMatch(/(?<!:)\/\//);
    });

    await test.step("Verify /opengraph-image returns a valid 1200x630 PNG", async () => {
      const response = await request.get("/opengraph-image");
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toMatch(/^image\/png\b/i);

      assertValidPng(new Uint8Array(await response.body()), EXPECTED_OG_IMAGE_DIMENSIONS);
    });
  });
});
