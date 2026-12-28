import { expect, test } from "./fixtures";
import { gotoHydratedApp } from "./helpers";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function getExpectedSiteUrl(): string {
  const configured = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  return configured && configured.length > 0 ? configured : "http://localhost:3000";
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrType = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (ihdrType !== "IHDR") {
    throw new Error(`Expected PNG IHDR chunk at byte offset 12, got ${ihdrType}`);
  }
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

test.describe("Technical SEO & Open Graph smoke verification", () => {
  test("homepage <head> exposes canonical URL, Open Graph, Twitter card, and /opengraph-image tags", async ({
    page,
    request,
  }) => {
    const expectedSiteUrl = getExpectedSiteUrl();
    const expectedRootHref = new URL("/", expectedSiteUrl).href;

    await gotoHydratedApp(page);

    const headMetadata = await page.evaluate(() => {
      const getMeta = (selector: string): string | null =>
        document.head.querySelector(selector)?.getAttribute("content") ?? null;

      return {
        title: document.title,
        description: getMeta('meta[name="description"]'),
        canonical:
          document.head.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
        ogType: getMeta('meta[property="og:type"]'),
        ogSiteName: getMeta('meta[property="og:site_name"]'),
        ogTitle: getMeta('meta[property="og:title"]'),
        ogDescription: getMeta('meta[property="og:description"]'),
        ogUrl: getMeta('meta[property="og:url"]'),
        ogLocale: getMeta('meta[property="og:locale"]'),
        ogLocaleAlternate: getMeta('meta[property="og:locale:alternate"]'),
        ogImage: getMeta('meta[property="og:image"]'),
        ogImageType: getMeta('meta[property="og:image:type"]'),
        ogImageWidth: getMeta('meta[property="og:image:width"]'),
        ogImageHeight: getMeta('meta[property="og:image:height"]'),
        ogImageAlt: getMeta('meta[property="og:image:alt"]'),
        twitterCard: getMeta('meta[name="twitter:card"]'),
        twitterTitle: getMeta('meta[name="twitter:title"]'),
        twitterDescription: getMeta('meta[name="twitter:description"]'),
        twitterImage: getMeta('meta[name="twitter:image"]'),
        twitterImageWidth: getMeta('meta[name="twitter:image:width"]'),
        twitterImageHeight: getMeta('meta[name="twitter:image:height"]'),
        twitterImageAlt: getMeta('meta[name="twitter:image:alt"]'),
      };
    });

    expect(headMetadata.title).toContain("Autobahn Co-Pilot");
    expect(headMetadata.description).toBeTruthy();
    expect(headMetadata.canonical).not.toBeNull();
    expect(new URL(headMetadata.canonical!).href).toBe(expectedRootHref);

    expect(headMetadata.ogType).toBe("website");
    expect(headMetadata.ogSiteName).toBe("Autobahn Co-Pilot");
    expect(headMetadata.ogTitle).toBe(headMetadata.title);
    expect(headMetadata.ogDescription).toBe(headMetadata.description);
    expect(headMetadata.ogUrl).not.toBeNull();
    expect(new URL(headMetadata.ogUrl!).href).toBe(expectedRootHref);
    expect(headMetadata.ogLocale).toBe("en_US");
    expect(headMetadata.ogLocaleAlternate).toBe("de_DE");

    expect(headMetadata.ogImage).not.toBeNull();
    const ogImageUrl = new URL(headMetadata.ogImage!);
    expect(ogImageUrl.origin).toBe(new URL(expectedSiteUrl).origin);
    expect(ogImageUrl.pathname).toBe("/opengraph-image");
    expect(headMetadata.ogImageType).toBe("image/png");
    expect(headMetadata.ogImageWidth).toBe("1200");
    expect(headMetadata.ogImageHeight).toBe("630");
    expect(headMetadata.ogImageAlt).toContain("Autobahn Co-Pilot");

    expect(headMetadata.twitterCard).toBe("summary_large_image");
    expect(headMetadata.twitterTitle).toBe(headMetadata.title);
    expect(headMetadata.twitterDescription).toBe(headMetadata.description);
    expect(headMetadata.twitterImage).not.toBeNull();
    const twitterImageUrl = new URL(headMetadata.twitterImage!);
    expect(twitterImageUrl.origin).toBe(new URL(expectedSiteUrl).origin);
    expect(twitterImageUrl.pathname).toBe("/opengraph-image");
    expect(headMetadata.twitterImageWidth).toBe("1200");
    expect(headMetadata.twitterImageHeight).toBe("630");
    expect(headMetadata.twitterImageAlt).toContain("Autobahn Co-Pilot");

    // Verify the exact advertised /opengraph-image path+query resolves to a PNG on the running server.
    const advertisedImageResponse = await request.get(`${ogImageUrl.pathname}${ogImageUrl.search}`);
    expect(advertisedImageResponse.status()).toBe(200);
    expect(advertisedImageResponse.headers()["content-type"]).toMatch(/^image\/png\b/i);
  });

  test("/robots.txt, /sitemap.xml, and /opengraph-image return valid crawl and preview responses", async ({
    request,
  }) => {
    const expectedSiteUrl = getExpectedSiteUrl();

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

      const body = await response.body();
      const bytes = new Uint8Array(body);
      expect(bytes.byteLength).toBeGreaterThan(PNG_SIGNATURE.length + 16);
      expect(Array.from(bytes.slice(0, PNG_SIGNATURE.length))).toEqual([...PNG_SIGNATURE]);
      expect(readPngDimensions(bytes)).toEqual({ width: 1200, height: 630 });
    });
  });
});
