import { expect, test } from "@playwright/test";
import { LOCALE_COOKIE_NAME } from "@/i18n/types";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { resolveSiteUrl } from "@/lib/site-url";
import { listTripPresets } from "@/lib/trip-presets";
import { assertValidPng } from "../helpers/png";
import {
  assertHeadSocialImages,
  EXPECTED_OG_IMAGE_DIMENSIONS,
  withParsedHtml,
  withParsedXml,
} from "./seo-helpers";

test.describe("Dynamic Corridor Open Graph Images & Extended Async Sitemap", () => {
  test("/sitemap.xml returns valid localized XML covering home, directory, valid Autobahn corridors, and all curated routes with priority tiers and reciprocal hreflang alternates", async ({
    request,
  }) => {
    const expectedSiteUrl = resolveSiteUrl(process.env.SITE_URL);
    const allPresets = listTripPresets();
    const majorSlugs = new Set(MAJOR_AUTOBAHN_IDS.map((id) => toAutobahnSlug(id)));

    const response = await request.get("/sitemap.xml", {
      maxRedirects: 0,
      headers: {
        "Accept-Language": "de-DE,de;q=0.9",
        Cookie: `${LOCALE_COOKIE_NAME}=de`,
      },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/xml/i);

    const xml = await response.text();
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).not.toMatch(/(?<!:)\/\//);

    await withParsedXml(xml, (xmlDoc) => {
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

        const xhtmlLinks = children.filter((child) => child.tagName.toLowerCase() === "xhtml:link");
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
    });
  });

  test("corridor og:image and twitter:image URLs advertised on /de/autobahn/a3 and /en/autobahn/a7 serve valid 1200x630 PNGs while invalid or non-canonical corridor OG paths return HTTP 404", async ({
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

      const advertisedOgUrl = await withParsedHtml(html, (document) =>
        assertHeadSocialImages({
          head: document.head,
          labelPrefix: corridorOgCase.pagePath,
          expectedOrigin,
          expectedPathname: corridorOgCase.expectedOgPathname,
        }),
      );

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
    const [deA3Png, enA7Png] = pngPayloads;
    if (!deA3Png || !enA7Png) {
      throw new Error("Expected two distinct corridor OG PNG payloads");
    }
    expect(Buffer.compare(deA3Png, enA7Png)).not.toBe(0);

    // Invalid locales, unknown IDs, and non-canonical casing/whitespace variants all return HTTP 404 without redirect
    for (const invalidOgPath of [
      "/de/autobahn/invalid/opengraph-image",
      "/en/autobahn/a999/opengraph-image",
      "/en/autobahn/A999/opengraph-image",
      "/fr/autobahn/a3/opengraph-image",
      "/de/autobahn/A3/opengraph-image",
      "/en/autobahn/A7/opengraph-image",
      "/de/autobahn/a%203/opengraph-image",
      "/de/autobahn/%20a3/opengraph-image",
      "/en/autobahn/a03/opengraph-image",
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
